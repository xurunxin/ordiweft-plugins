package tapnow

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"sync"

	"gitea.nkit.top/xurx/Ordiweft/internal/assets"
	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/internal/store"
)

var characterImportMu sync.Mutex

func characterStoreError(err error) *plugincontrol.Error {
	switch {
	case errors.Is(err, store.ErrBadRequest):
		return plugincontrol.Err(400, "bad_request", "invalid request")
	case errors.Is(err, store.ErrNotFound):
		return plugincontrol.Err(404, "not_found", "resource not found")
	case errors.Is(err, store.ErrConflict):
		return plugincontrol.Err(409, "conflict", "resource conflict")
	case errors.Is(err, store.ErrForbidden):
		return plugincontrol.Err(403, "forbidden", "forbidden")
	default:
		return plugincontrol.Err(500, "internal", "character operation failed")
	}
}

func (c *Controller) characters(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	offset, limit := 0, 60
	var err error
	if req.Query.Has("offset") {
		offset, err = strconv.Atoi(req.Query.Get("offset"))
	}
	if err == nil && req.Query.Has("limit") {
		limit, err = strconv.Atoi(req.Query.Get("limit"))
	}
	attributes := map[string]string{}
	if err == nil && req.Query.Get("attributes") != "" {
		err = json.Unmarshal([]byte(req.Query.Get("attributes")), &attributes)
	}
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid character query")
	}
	_ = ctx
	page, err := characterQuery(offset, limit, req.Query.Get("category"), req.Query.Get("q"), attributes)
	if err != nil {
		return plugincontrol.Response{}, characterStoreError(err)
	}
	return plugincontrol.Response{Status: 200, Body: page}, nil
}

func (c *Controller) importCharacter(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	var in struct {
		Scope    string `json:"scope"`
		FolderID string `json:"folderId"`
	}
	decoder := json.NewDecoder(bytes.NewReader(req.Body))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid import body")
	}
	who := store.Identity{Label: req.Actor.Label, Team: req.Actor.Team, Role: req.Actor.Role}
	if in.Scope != "personal" && in.Scope != "team" || in.Scope == "team" && who.Team == "" {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid import scope")
	}
	st, ok := host.Store().(*store.Store)
	if !ok || st == nil {
		return plugincontrol.Response{}, plugincontrol.Err(503, "storage_unavailable", "storage unavailable")
	}
	row, found := openCharacterCatalogRow(req.Params["id"])
	if !found {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "character not found")
	}
	if !characterImportMu.TryLock() {
		return plugincontrol.Response{}, &plugincontrol.Error{Status: 429, Code: "import_busy", Message: "character import already in progress", Headers: map[string]string{"Retry-After": "3"}}
	}
	defer characterImportMu.Unlock()
	id := characterResourceID(who, in.Scope, row["id"])
	if v, err := st.GetResource(ctx, who, id); err == nil {
		return plugincontrol.Response{Status: 200, Body: v}, nil
	} else if !errors.Is(err, store.ErrNotFound) {
		return plugincontrol.Response{}, characterStoreError(err)
	}
	if exists, err := st.ResourceIDExists(ctx, id); err != nil {
		return plugincontrol.Response{}, characterStoreError(err)
	} else if exists {
		return plugincontrol.Response{}, plugincontrol.Err(409, "character_unavailable", "character already exists but is unavailable")
	}
	folders, err := st.ResourceFolders(ctx, who, in.Scope)
	if err != nil {
		return plugincontrol.Response{}, characterStoreError(err)
	}
	if in.FolderID != "" {
		match := false
		for _, folder := range folders {
			if folder.ID == in.FolderID {
				match = true
			}
		}
		if !match {
			return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "folder not found")
		}
	}
	v := characterResource(row)
	if len(v.Bundle.Items) != 4 {
		return plugincontrol.Response{}, plugincontrol.Err(422, "incomplete_character", "source character is missing required views")
	}
	data := make([][]byte, 4)
	download := c.CharacterDownload
	if download == nil {
		client := c.Client
		if client == nil {
			client = &Client{}
		}
		download = client.Download
	}
	maxBytes := host.MaxAssetBytes()
	if maxBytes <= 0 {
		return plugincontrol.Response{}, plugincontrol.Err(503, "storage_unavailable", "asset storage unavailable")
	}
	for i, item := range v.Bundle.Items {
		data[i], err = download(ctx, item.URL, maxBytes)
		if err == nil {
			format, sniffed := assets.Sniff(data[i])
			width, height, _ := assets.Dimensions(data[i], format.Mime)
			if !sniffed || width <= 0 || height <= 0 {
				err = assets.ErrUnsupported
			}
		}
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "character_media_error", "character media download or validation failed")
		}
	}
	for i := range v.Bundle.Items {
		info, err := host.SaveMedia(ctx, who.Label, "image", data[i], false)
		if err != nil {
			return plugincontrol.Response{}, characterStoreError(err)
		}
		v.Bundle.Items[i].AssetID = info.ID
		v.Bundle.Items[i].URL = ""
		data[i] = nil
	}
	v, err = st.CreateResource(ctx, who, id, store.ResourceInput{Name: v.Name, Kind: "character", Scope: in.Scope, FolderID: in.FolderID, Content: v.Content, Bundle: v.Bundle})
	if err != nil {
		return plugincontrol.Response{}, characterStoreError(err)
	}
	return plugincontrol.Response{Status: 201, Body: v}, nil
}

func openCharacterCatalogRow(id string) (characterRow, bool) {
	catalog, err := characterBaseline()
	if err != nil {
		return nil, false
	}
	return catalog.getCharacter(id)
}

func characterResourceID(who store.Identity, scope, id string) string {
	owner := who.Label
	if scope == "team" {
		owner = who.Team
	}
	sum := sha256.Sum256([]byte("tapnow-character\x00" + scope + "\x00" + owner + "\x00" + id))
	return "character-" + hex.EncodeToString(sum[:16])
}
