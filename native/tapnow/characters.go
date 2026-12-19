package tapnow

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"sort"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/contentpack"
)

const characterCapturedAt = "2026-10-17"

var characterBaselineCatalog contentpack.Cache[*characterCatalog]

type characterRow map[string]string

type characterCatalog struct {
	rows          []characterRow
	byID          map[string]characterRow
	searchText    map[string]string
	facets        map[string][]string
	attributeKeys map[string]string
}

func characterBaseline() (*characterCatalog, error) {
	return characterBaselineCatalog.Get(contentpack.BaselineDirectory("characters"), openCharacterCatalog)
}

func openCharacterCatalog(src fs.FS) (*characterCatalog, error) {
	raw, e := fs.ReadFile(src, "catalog.json.gz")
	if e != nil {
		return nil, e
	}
	return decodeCharacterCatalog(raw)
}
func decodeCharacterCatalog(snapshot []byte) (*characterCatalog, error) {
	c := new(characterCatalog)
	z, e := gzip.NewReader(bytes.NewReader(snapshot))
	if e != nil {
		return nil, e
	}
	defer z.Close()
	b, e := io.ReadAll(io.LimitReader(z, 40<<20))
	if e != nil {
		return nil, e
	}
	if e = json.Unmarshal(b, &c.rows); e != nil {
		return nil, e
	}
	c.byID = map[string]characterRow{}
	c.searchText = map[string]string{}
	c.facets = map[string][]string{}
	c.attributeKeys = map[string]string{}
	sets := map[string]map[string]bool{}
	for _, f := range characterFields {
		c.attributeKeys[f[1]] = f[0]
		sets[f[1]] = map[string]bool{}
	}
	for _, r := range c.rows {
		if r["id"] == "" || c.byID[r["id"]] != nil {
			return nil, fmt.Errorf("duplicate or empty character ID")
		}
		c.byID[r["id"]] = r
		text, _ := json.Marshal(r)
		c.searchText[r["id"]] = strings.ToLower(string(text))
		for _, f := range characterFields {
			if v := r[f[0]]; v != "" {
				sets[f[1]][v] = true
			}
		}
	}
	for k, set := range sets {
		for v := range set {
			c.facets[k] = append(c.facets[k], v)
		}
		sort.Strings(c.facets[k])
	}
	if len(c.rows) == 0 {
		return nil, fmt.Errorf("empty catalog")
	}
	return c, nil
}

func (c *characterCatalog) getCharacter(id string) (characterRow, bool) {
	r, ok := c.byID[id]
	return r, ok
}

var characterFields = [][2]string{{"era", "大类"}, {"cultural_region", "文化区域"}, {"genre", "题材"}, {"time_period", "时代"}, {"appearance_background", "出场背景"}, {"scene", "场景"}, {"gender", "性别"}, {"age_group", "年龄段"}, {"species", "物种"}, {"physique", "体格"}, {"height_level", "身高"}, {"skin_color", "肤色"}, {"hair_length", "发长"}, {"hair_color", "发色"}, {"temperament", "气质"}, {"filter_theme", "主题"}, {"filter_scene", "场景分类"}, {"group_number", "组编号"}}
var characterSlots = [][3]string{{"full_body_image_url", "full-body", "角色立绘"}, {"closeup_image_url", "portrait", "肖像特写"}, {"expression_image_url", "expressions", "表情九宫格"}, {"three_view_image_url", "turnaround", "三视图"}}

func characterImageURL(raw string) bool {
	u, e := url.Parse(raw)
	return e == nil && u.Scheme == "https" && u.Host == "app.tapnow.ai" && u.User == nil && u.RawQuery == "" && u.Fragment == "" && strings.HasPrefix(u.Path, "/api/conversation/storage/uploads/") && !strings.Contains(u.Path, "..")
}
func characterResource(r characterRow) plugincontrol.Resource {
	c := &plugincontrol.CharacterSpec{Category: r["filter_worldview"], Attributes: map[string]string{}, Features: r["distinctive_features"], Outfit: r["outfit"], Description: r["appearance_background"], Source: &plugincontrol.CharacterSource{Provider: "tapnow", ID: r["id"], CharacterID: r["character_id"], CapturedAt: characterCapturedAt}}
	for _, f := range characterFields {
		c.Attributes[f[1]] = r[f[0]]
	}
	b := &plugincontrol.ResourceBundle{SchemaVersion: 1, Character: c, Items: []plugincontrol.BundleItem{}}
	for _, slot := range characterSlots {
		if characterImageURL(r[slot[0]]) {
			b.Items = append(b.Items, plugincontrol.BundleItem{Name: r["identity_hint"] + " · " + slot[2], Kind: "image", Slot: slot[1], URL: r[slot[0]]})
		}
	}
	return plugincontrol.Resource{ID: "tapnow:" + r["id"], Name: r["identity_hint"], Kind: "character", Scope: "personal", Owner: "TapNow 实际角色", Content: r["filter_theme"], Bundle: b, Rev: 1}
}

type characterPage struct {
	Items      []plugincontrol.Resource `json:"items"`
	Total      int                      `json:"total"`
	NextOffset *int                     `json:"nextOffset"`
	CapturedAt string                   `json:"capturedAt"`
	Facets     map[string][]string      `json:"facets"`
}

func characterQuery(offset, limit int, category, q string, attributes map[string]string) (characterPage, error) {
	c, e := characterBaseline()
	if e != nil {
		return characterPage{}, e
	}
	return c.queryCharacters(offset, limit, category, q, attributes)
}
func (c *characterCatalog) queryCharacters(offset, limit int, category, q string, attributes map[string]string) (characterPage, error) {
	out := characterPage{Items: []plugincontrol.Resource{}, CapturedAt: characterCapturedAt, Facets: c.facets}
	if offset < 0 || offset > 100000 || limit < 1 || limit > 100 || len([]rune(q)) > 100 || len(attributes) > 32 {
		return out, plugincontrol.ErrBadRequest
	}
	q = strings.ToLower(strings.TrimSpace(q))
	for _, r := range c.rows {
		if category != "" && r["filter_worldview"] != category {
			continue
		}
		if q != "" {
			if !strings.Contains(c.searchText[r["id"]], q) {
				continue
			}
		}
		match := true
		for k, val := range attributes {
			if val != "" && r[c.attributeKeys[k]] != val {
				match = false
				break
			}
		}
		if !match {
			continue
		}
		if out.Total >= offset && len(out.Items) < limit {
			out.Items = append(out.Items, characterResource(r))
		}
		out.Total++
	}
	if offset+len(out.Items) < out.Total {
		next := offset + len(out.Items)
		out.NextOffset = &next
	}
	return out, nil
}

func init() {
	contentpack.RegisterValidator("characters", func(src fs.FS) error {
		_, err := openCharacterCatalog(src)
		return err
	})
}
