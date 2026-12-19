package tapnowweb

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/internal/assets"
	"gitea.nkit.top/xurx/Ordiweft/internal/assets/assetstore"
	"gitea.nkit.top/xurx/Ordiweft/internal/canvas"
	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/internal/store"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow"
)

// Controller owns the generic HTTP control-plane routes for this linked
// provider. The host supplies actor context, generic services and transport.
type Controller struct {
	Client    *Client
	recoverMu sync.Mutex
}

func NewController(client *Client) *Controller {
	return &Controller{Client: client}
}

func hostStore(host plugincontrol.Host) *store.Store { return host.Store().(*store.Store) }
func hostAssets(host plugincontrol.Host) *assetstore.Manager {
	return host.Assets().(*assetstore.Manager)
}
func actorIdentity(actor plugincontrol.Actor) store.Identity {
	return store.Identity{Label: actor.Label, Team: actor.Team, Role: actor.Role}
}

func (c *Controller) Routes() []plugincontrol.Route {
	return []plugincontrol.Route{
		{Name: "status", Method: http.MethodGet, Prefix: "providers", Path: ""},
		{Name: "login_sync", Method: http.MethodGet, Prefix: "providers", Path: "/login-sync"},
		{Name: "catalog_view", Method: http.MethodGet, Prefix: "admin", Path: "/catalog-view", Admin: true, RequirePlugin: true},
		{Name: "account_view", Method: http.MethodGet, Prefix: "admin", Path: "/account-view", Admin: true, RequirePlugin: true},
		{Name: "probe", Method: http.MethodPost, Prefix: "admin", Path: "/probe", Admin: true, RequirePlugin: true},
		{Name: "refresh", Method: http.MethodPost, Prefix: "admin", Path: "/refresh", Admin: true, RequirePlugin: true, AuditAction: "provider.catalog_refresh"},
		{Name: "auth", Method: http.MethodGet, Prefix: "admin", Path: "/auth", Admin: true},
		{Name: "auth_import", Method: http.MethodPut, Prefix: "admin", Path: "/auth", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.auth_import"},
		{Name: "auth_disconnect", Method: http.MethodDelete, Prefix: "admin", Path: "/auth", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.disconnect"},
		{Name: "auth_refresh", Method: http.MethodPost, Prefix: "admin", Path: "/auth/refresh", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.refresh"},
		{Name: "auth_login", Method: http.MethodPost, Prefix: "admin", Path: "/auth/login", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.login"},
		{Name: "auth_forget", Method: http.MethodDelete, Prefix: "admin", Path: "/auth/credentials", Admin: true, Lock: plugincontrol.LockBusy, AuditAction: "provider.credentials_forget"},
		{Name: "usage", Method: http.MethodGet, Prefix: "admin", Path: "/usage", Admin: true, RequirePlugin: true},
		{Name: "usage_sync", Method: http.MethodPost, Prefix: "admin", Path: "/usage/sync", Admin: true, RequirePlugin: true, Lock: plugincontrol.LockAdmission},
		{Name: "usage_view", Method: http.MethodGet, Prefix: "admin", Path: "/usage-view", Admin: true, RequirePlugin: true},
		{Name: "usage_sync_view", Method: http.MethodPost, Prefix: "admin", Path: "/usage-sync-view", Admin: true, RequirePlugin: true, Lock: plugincontrol.LockAdmission},
		{Name: "wallet", Method: http.MethodGet, Prefix: "providers", Path: "/wallet", Admin: true, RequirePlugin: true},
		{Name: "camera", Method: http.MethodGet, Prefix: "providers", Path: "/camera", RequirePlugin: true},
		{Name: "subjects", Method: http.MethodGet, Prefix: "providers", Path: "/subjects", Admin: true, RequirePlugin: true, AccountRead: true},
		{Name: "subjects_create", Method: http.MethodPost, Prefix: "providers", Path: "/subjects", Admin: true, RequirePlugin: true, AccountRead: true, MaxBodyBytes: 1 << 20},
		{Name: "subject", Method: http.MethodGet, Prefix: "providers", Path: "/subjects/{subjectID}", Admin: true, RequirePlugin: true, AccountRead: true},
		{Name: "subject_import", Method: http.MethodPost, Prefix: "providers", Path: "/subjects/{subjectID}/import", Admin: true, RequirePlugin: true, AccountRead: true},
		{Name: "transcribe", Method: http.MethodPost, Prefix: "providers", Path: "/transcribe", RequirePlugin: true, AccountRead: true, Multipart: true, MaxBodyBytes: 20<<20 + 1024},
		{Name: "estimate", Method: http.MethodPost, Prefix: "providers", Path: "/estimate", Admin: true, RequirePlugin: true, AccountRead: true, MaxBodyBytes: 1 << 20},
		{Name: "references_prepare", Method: http.MethodPost, Prefix: "providers", Path: "/references/prepare", RequirePlugin: true, AccountRead: true, MaxBodyBytes: 1 << 20},
		{Name: "image_review", Method: http.MethodGet, Prefix: "providers", Path: "/image-review", RequirePlugin: true, AccountRead: true},
		{Name: "image_review_submit", Method: http.MethodPost, Prefix: "providers", Path: "/image-review", RequirePlugin: true, AccountRead: true, MaxBodyBytes: 1024},
	}
}

func (c *Controller) Serve(ctx context.Context, route plugincontrol.Route, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	if route.Name == "login_sync" {
		return plugincontrol.Response{Status: 200, Body: loginSyncView()}, nil
	}
	if c.Client == nil {
		switch route.Name {
		case "status":
			if !req.Actor.Admin {
				return plugincontrol.Response{Status: 200, Body: map[string]any{"available": false, "catalog": Baseline(), "labels": catalogLabels()}}, nil
			}
			return plugincontrol.Response{Status: 200, Body: Status{Reason: "TapNow Web not configured", Catalog: Baseline(), Labels: catalogLabels()}}, nil
		case "account_view":
			return plugincontrol.Response{Status: 200, Body: renderAccountView(AuthStatus{}, req.PublicOrigin)}, nil
		case "catalog_view":
			return plugincontrol.Response{Status: 200, Body: renderCatalogView(Status{Catalog: Baseline()})}, nil
		case "usage_view":
			if req.Query.Get("load") == "" {
				return plugincontrol.Response{Status: 200, Body: renderUsageView(nil, false, 1, 50, UsageFilter{}, false)}, nil
			}
		}
		return plugincontrol.Response{}, plugincontrol.Err(503, "provider_missing", "Web channel not configured")
	}
	switch route.Name {
	case "account_view":
		status := AuthStatus{}
		if c.Client != nil {
			status = c.Client.AuthStatus()
		}
		return plugincontrol.Response{Status: 200, Body: renderAccountView(status, req.PublicOrigin)}, nil
	case "catalog_view":
		if c.Client == nil {
			return plugincontrol.Response{Status: 200, Body: renderCatalogView(Status{Catalog: Baseline()})}, nil
		}
		return plugincontrol.Response{Status: 200, Body: renderCatalogView(c.Client.Status())}, nil
	case "status":
		if !req.Actor.Admin {
			status := c.Client.Status()
			return plugincontrol.Response{Status: 200, Body: map[string]any{"available": status.Connected, "catalog": status.Catalog, "labels": status.Labels}}, nil
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.Status()}, nil
	case "probe":
		if err := c.Client.Probe(ctx); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.Status()}, nil
	case "refresh":
		return c.refresh(ctx, req, host)
	case "auth":
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "auth_import":
		var login Login
		if err := decodeStrict(req.Body, &login); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid login body")
		}
		if err := c.Client.ImportLogin(ctx, login); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "auth_disconnect":
		if err := c.Client.Disconnect(); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "auth_refresh":
		if err := c.Client.RefreshAuth(ctx); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "auth_login":
		var login PasswordLogin
		if err := decodeStrict(req.Body, &login); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid account body")
		}
		if err := c.Client.LoginPassword(ctx, login); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "auth_forget":
		if err := c.Client.ForgetPassword(); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: c.Client.AuthStatus()}, nil
	case "usage":
		return c.usage(ctx, req, host, false)
	case "usage_sync":
		return c.usage(ctx, req, host, true)
	case "usage_view":
		return c.usageView(ctx, req)
	case "usage_sync_view":
		return c.usageSyncView(ctx, req, host)
	case "wallet":
		v, err := c.Client.Wallet(ctx)
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: v}, nil
	case "camera":
		return plugincontrol.Response{Status: 200, Body: CameraOptions()}, nil
	case "subjects":
		return c.subjects(ctx, req, host)
	case "subjects_create":
		return c.createSubject(ctx, req, host)
	case "subject":
		v, err := c.Client.Subject(ctx, req.Params["subjectID"])
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: v}, nil
	case "subject_import":
		return c.importSubject(ctx, req, host)
	case "transcribe":
		return c.transcribe(ctx, req, host)
	case "estimate":
		return c.estimateOrPrepare(ctx, req, host, false)
	case "references_prepare":
		return c.estimateOrPrepare(ctx, req, host, true)
	case "image_review":
		return c.imageReview(ctx, req, host, false)
	case "image_review_submit":
		return c.imageReview(ctx, req, host, true)
	}
	return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "unknown control operation")
}

var errRecordingTooLarge = errors.New("recording too large")

func multipartFile(contentType string, body []byte, field string, max int64) ([]byte, error) {
	mediaType, params, err := mime.ParseMediaType(contentType)
	if err != nil || mediaType != "multipart/form-data" || params["boundary"] == "" {
		return nil, errors.New("multipart boundary missing")
	}
	reader := multipart.NewReader(bytes.NewReader(body), params["boundary"])
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			return nil, errors.New("missing file field")
		}
		if err != nil {
			return nil, err
		}
		if part.FormName() != field {
			_ = part.Close()
			continue
		}
		data, err := io.ReadAll(io.LimitReader(part, max+1))
		_ = part.Close()
		if err != nil {
			return nil, err
		}
		if int64(len(data)) > max {
			return nil, errRecordingTooLarge
		}
		return data, nil
	}
}

func decodeStrict(raw []byte, out any) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return err
	}
	if d.Decode(new(any)) != io.EOF {
		return errors.New("unexpected trailing data")
	}
	return nil
}

func (c *Controller) refresh(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	unlock := host.LockAdmission()
	if host.PluginBusy(req.PluginID) {
		unlock()
		return plugincontrol.Response{}, plugincontrol.Err(409, "plugin_busy", "wait for active Web jobs before refreshing the catalog")
	}
	previous := c.Client.Status().Catalog
	unlock()
	b, err := c.Client.FetchCatalog(ctx)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	unlock = host.LockAdmission()
	defer unlock()
	current := c.Client.Status().Catalog
	if host.PluginBusy(req.PluginID) || previous.ObservedAt != current.ObservedAt || previous.SHA256 != current.SHA256 {
		return plugincontrol.Response{}, plugincontrol.Err(409, "catalog_changed", "catalog changed while refreshing; fetch it again")
	}
	if err = c.Client.ApplyCatalog(b); err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: c.Client.Status()}, nil
}

func (c *Controller) usage(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host, sync bool) (plugincontrol.Response, *plugincontrol.Error) {
	var p UsagePage
	var err error
	if sync {
		p, err = c.Client.SyncUsage(ctx)
		if err == nil {
			if failure := c.importBilling(ctx, req, host); failure != nil {
				return plugincontrol.Response{}, failure
			}
		}
	} else {
		page, size := 1, 50
		q := req.Query
		if q.Has("page") {
			page, err = strconv.Atoi(q.Get("page"))
		}
		if err == nil && q.Has("pageSize") {
			size, err = strconv.Atoi(q.Get("pageSize"))
		}
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid pagination")
		}
		p, err = c.Client.Usage(ctx, page, size, q.Get("cached") == "true", UsageFilter{From: q.Get("from"), To: q.Get("to"), Model: q.Get("model"), Operator: q.Get("operator")})
	}
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: p}, nil
}

func (c *Controller) importBilling(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) *plugincontrol.Error {
	entries, stamp, complete, e := c.Client.CachedBillingSnapshot(ctx)
	if e != nil {
		return plugincontrol.Err(500, "billing_import_failed", "billing snapshot import failed")
	}
	billing := make([]plugincontrol.BillingEntry, 0, len(entries))
	for _, v := range entries {
		if math.IsNaN(v.Amount) || math.IsInf(v.Amount, 0) || math.Abs(v.Amount) > 1e9 {
			return plugincontrol.Err(502, "billing_invalid", "invalid billing amount")
		}
		bucket := "main"
		if strings.Contains(v.Type, "QUOTA") {
			bucket = "quota"
		}
		kind := "other"
		if strings.Contains(v.Type, "CONSUME") {
			kind = "consume"
		} else if strings.Contains(v.Type, "DEPOSIT") {
			kind = "deposit"
		}
		status := "pending"
		if v.Status == "COMPLETED" || v.Status == "TAPIES_TRANSACTION_STATUS_COMPLETED" {
			status = "completed"
		}
		if strings.Contains(v.Type, "REFUND") {
			kind = "refund"
		}
		exact := v.AmountDecimal
		if exact == "" {
			exact = strconv.FormatFloat(v.Amount, 'f', 6, 64)
		}
		amount, e := store.AccountingMicros(exact)
		if e != nil {
			return plugincontrol.Err(502, "billing_invalid", "invalid billing amount")
		}
		if amount < 0 {
			amount = -amount
		}
		billing = append(billing, plugincontrol.BillingEntry{TaskID: v.TaskID, TransactionID: v.ID, At: v.At, Model: v.Model, Kind: v.Kind, Bucket: bucket, Type: kind, Status: status, AmountMicros: amount})
	}
	if e := host.ImportProviderBilling(ctx, req.Actor, req.PluginID, billing, stamp, complete); e != nil {
		return plugincontrol.Err(500, "internal", "billing import failed")
	}
	return nil
}

type requestPayload struct {
	Provider         string             `json:"provider,omitempty"`
	Capability       string             `json:"capability,omitempty"`
	Tool             string             `json:"tool,omitempty"`
	Model            string             `json:"model"`
	Prompt           string             `json:"prompt"`
	Parameters       map[string]any     `json:"parameters,omitempty"`
	References       []tapnow.Reference `json:"references,omitempty"`
	VideoConsent     bool               `json:"videoConsent,omitempty"`
	UploadConsent    bool               `json:"uploadConsent,omitempty"`
	AutoUpload       bool               `json:"autoUpload,omitempty"`
	MaxCost          float64            `json:"maxCost,omitempty"`
	UseEstimatedCost bool               `json:"useEstimatedCost,omitempty"`
	CameraControl    *CameraControl     `json:"cameraControl,omitempty"`
	N                int                `json:"n"`
}

func (p requestPayload) draftFinal() bool {
	return p.Provider == "tapnow-web" && p.Model == FinalModel
}

func (p requestPayload) webRequest() Request {
	kind := "image"
	if p.Capability == "video.generate" {
		kind = "video"
	}
	return Request{Model: p.Model, Mode: p.Tool, Kind: kind, Prompt: p.Prompt, Parameters: p.Parameters, References: p.References, VideoConsent: p.VideoConsent, UploadConsent: p.UploadConsent, MaxCost: p.MaxCost, UseEstimatedCost: p.UseEstimatedCost, CameraControl: p.CameraControl}
}

func (c *Controller) authorizeCanvas(ctx context.Context, host plugincontrol.Host, actor plugincontrol.Actor, canvasID, nodeID string, editNode bool) (store.Canvas, error) {
	who := actorIdentity(actor)
	item, err := hostStore(host).GetCanvas(ctx, canvasID, who)
	if err != nil {
		return item, err
	}
	policy := canvas.ComposePolicy(item.Doc.PolicySources)
	if !policy.Upload || !policy.Edit || (!editNode && !policy.Create) {
		return item, errors.New("canvas policy forbids importing or editing")
	}
	if editNode {
		found := false
		for _, raw := range item.Doc.Nodes {
			var n map[string]any
			_ = json.Unmarshal(raw, &n)
			typ, _ := n["type"].(string)
			if n["id"] == nodeID && n["deletedAt"] == nil && canvas.GenerationType(typ) {
				found = true
				break
			}
		}
		if !found {
			return item, store.ErrNotFound
		}
	}
	return item, nil
}

func validateConfiguration(doc canvas.Doc, nodeID string, p requestPayload) error {
	if p.AutoUpload && (!p.UseEstimatedCost || !p.UploadConsent || p.Provider != "tapnow-web") {
		return errors.New("automatic upload configuration is invalid")
	}
	for _, raw := range doc.Nodes {
		var n struct {
			ID       string `json:"id"`
			Settings struct {
				Provider      string         `json:"provider"`
				Model         string         `json:"modelId"`
				Mode          string         `json:"tool"`
				Parameters    map[string]any `json:"parameters"`
				MaxCost       float64        `json:"webMaxCost"`
				Upload        bool           `json:"webUploadConsent"`
				CameraControl *CameraControl `json:"cameraControl"`
			} `json:"settings"`
		}
		if json.Unmarshal(raw, &n) != nil || n.ID != nodeID {
			continue
		}
		s := n.Settings
		if s.Provider != "tapnow-web" || s.Model != p.Model || s.Mode != p.Tool || (!p.draftFinal() && !p.UseEstimatedCost && s.MaxCost != p.MaxCost) || (!p.AutoUpload && s.Upload != p.UploadConsent) {
			return errors.New("request does not match saved node configuration")
		}
		a, _ := json.Marshal(s.Parameters)
		b, _ := json.Marshal(p.Parameters)
		if string(a) != string(b) {
			return errors.New("parameters do not match saved node")
		}
		a, _ = json.Marshal(s.CameraControl)
		b, _ = json.Marshal(p.CameraControl)
		if string(a) != string(b) {
			return errors.New("camera configuration does not match saved node")
		}
		return nil
	}
	return errors.New("node not found")
}

func validateExecution(doc canvas.Doc, nodeID string, p requestPayload) error {
	outputs, err := store.GenerationOutputCount(p.Parameters, p.N)
	if err != nil {
		return err
	}
	return canvas.ValidateModelExecution(doc, nodeID, p.Capability, len(p.References), outputs)
}

func webAssetResolver(manager *assetstore.Manager, st *store.Store, who store.Identity) Resolve {
	return materialResolver(manager, st, who, false)
}

func webGenerationResolver(manager *assetstore.Manager, st *store.Store, who store.Identity) Resolve {
	return materialResolver(manager, st, who, true)
}

func materialResolver(manager *assetstore.Manager, st *store.Store, who store.Identity, scaleImages bool) Resolve {
	return func(ctx context.Context, u string) (Material, error) {
		if !strings.HasPrefix(u, "/files/") {
			return Material{}, errors.New("invalid material source")
		}
		id := strings.TrimPrefix(u, "/files/")
		if st.CanReadAsset(ctx, who, id) != nil {
			return Material{}, errors.New("reference asset unavailable")
		}
		if scaleImages {
			a, err := st.GetAsset(ctx, id)
			if err != nil {
				return Material{}, err
			}
			if assetstore.LargeImage(a) {
				b, err := manager.GenerationImage(ctx, a, aigc.ReferenceMediaLimits{})
				if err != nil {
					return Material{}, err
				}
				if b != nil {
					format, ok := assets.Sniff(b)
					if !ok || int64(len(b)) > manager.MaxBytes {
						return Material{}, errors.New("resized image exceeds limit")
					}
					return Material{Bytes: b, Mime: format.Mime}, nil
				}
			}
		}
		f, a, e := manager.Open(ctx, id)
		if e != nil {
			return Material{}, e
		}
		defer f.Close()
		b, e := io.ReadAll(io.LimitReader(f, manager.MaxBytes+1))
		if e != nil || int64(len(b)) > manager.MaxBytes {
			return Material{}, errors.New("material too large")
		}
		return Material{Bytes: b, Mime: a.Mime}, nil
	}
}

func (c *Controller) subjects(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	page := 1
	if v := req.Query.Get("page"); v != "" {
		parsed, err := strconv.Atoi(v)
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid page")
		}
		page = parsed
	}
	v, err := c.Client.Subjects(ctx, req.Query.Get("space"), req.Query.Get("keyword"), page)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: v}, nil
}

func (c *Controller) createSubject(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	if _, err := c.authorizeCanvas(ctx, host, req.Actor, req.Query.Get("canvasId"), req.Query.Get("nodeId"), true); err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "canvas edit node unavailable")
	}
	var err error
	var body struct {
		Name        string         `json:"name"`
		Description string         `json:"description"`
		Key         string         `json:"idempotencyKey"`
		Payload     requestPayload `json:"payload"`
	}
	if json.Unmarshal(req.Body, &body) != nil {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid body")
	}
	raw, err := host.GenerationDoc(ctx, req.Query.Get("canvasId"), req.Query.Get("nodeId"), req.Actor)
	var doc canvas.Doc
	if err == nil {
		err = json.Unmarshal(raw, &doc)
	}
	if err == nil {
		if err = validateConfiguration(doc, req.Query.Get("nodeId"), body.Payload); err == nil {
			err = validateReferences(doc, req.Query.Get("nodeId"), body.Payload)
		}
	}
	if err != nil || body.Payload.Provider != "tapnow-web" {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "configuration does not match saved node")
	}
	v, err := c.Client.CreateSubject(ctx, body.Name, body.Description, body.Key, body.Payload.webRequest(), webAssetResolver(hostAssets(host), hostStore(host), actorIdentity(req.Actor)))
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: v}, nil
}

func (c *Controller) importSubject(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	_, err := c.authorizeCanvas(ctx, host, req.Actor, req.Query.Get("canvasId"), req.Query.Get("nodeId"), false)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "canvas unavailable")
	}
	subject, err := c.Client.Subject(ctx, req.Params["subjectID"])
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	type imported struct {
		Kind    string `json:"kind"`
		Name    string `json:"name"`
		Content string `json:"content,omitempty"`
		Asset   any    `json:"asset,omitempty"`
	}
	result := []imported{}
	materials := []Material{}
	for _, item := range subject.Assets {
		kind := map[string]string{"ASSET_TYPE_IMAGE": "image", "ASSET_TYPE_VIDEO": "video", "ASSET_TYPE_AUDIO": "audio", "ASSET_TYPE_TEXT": "text"}[item.Type]
		if kind == "" {
			return plugincontrol.Response{}, plugincontrol.Err(400, "unsupported_media", "unsupported material kind")
		}
		result = append(result, imported{Kind: kind, Name: item.Name, Content: item.Content})
		m := Material{}
		if kind != "text" {
			m.Bytes, err = c.Client.Download(ctx, item.URL, hostAssets(host).MaxBytes)
			if err == nil {
				switch kind {
				case "image":
					f, ok := assets.Sniff(m.Bytes)
					if !ok || f.Mime == "image/gif" {
						err = assets.ErrUnsupported
					}
				case "video":
					_, _, err = assets.MP4Info(m.Bytes)
				case "audio":
					_, err = assets.WAVDuration(m.Bytes)
				}
			}
			if err != nil {
				return plugincontrol.Response{}, plugincontrol.Err(422, "unsupported_media", "material cannot be imported")
			}
		}
		materials = append(materials, m)
	}
	who := actorIdentity(req.Actor)
	for i, item := range result {
		if item.Kind == "text" {
			continue
		}
		var a store.Asset
		switch item.Kind {
		case "image":
			a, err = hostAssets(host).Save(ctx, materials[i].Bytes, who.Label)
		case "video":
			a, err = hostAssets(host).SaveVideo(ctx, materials[i].Bytes, who.Label)
		case "audio":
			a, err = hostAssets(host).SaveAudio(ctx, materials[i].Bytes, who.Label)
		}
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "asset_error", "material save failed")
		}
		result[i].Asset = map[string]any{"id": a.ID, "url": "/files/" + a.ID, "w": a.Width, "h": a.Height, "mime": a.Mime, "size": a.Size}
	}
	return plugincontrol.Response{Status: 200, Body: map[string]any{"id": subject.ID, "name": subject.Name, "description": subject.Description, "assets": result}}, nil
}

func (c *Controller) transcribe(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host) (plugincontrol.Response, *plugincontrol.Error) {
	item, err := c.authorizeCanvas(ctx, host, req.Actor, req.Query.Get("canvasId"), req.Query.Get("nodeId"), true)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "recording canvas unavailable")
	}
	data, err := multipartFile(req.ContentType, req.Body, "file", 20<<20)
	if err != nil {
		if errors.Is(err, errRecordingTooLarge) {
			return plugincontrol.Response{}, plugincontrol.Err(413, "payload_too_large", "recording too large")
		}
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid recording upload")
	}
	seconds, probeErr := assets.WAVDuration(data)
	if probeErr != nil || seconds > 120 {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "recording must be a WAV under 120 seconds")
	}
	var text string
	var providerErr error
	meterErr := host.Recognition(ctx, req.Actor, plugincontrol.Recognition{ID: "tap-asr-" + req.RequestID, Provider: "tapnow-web", Source: "canvas", CanvasID: item.ID, RequestID: req.RequestID, AudioMS: int64(seconds * 1000)}, func() error {
		text, providerErr = c.Client.Transcribe(ctx, Material{Bytes: data, Mime: "audio/wav"})
		return providerErr
	})
	if providerErr != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", providerErr.Error())
	}
	if meterErr != nil {
		return plugincontrol.Response{}, plugincontrol.Err(500, "internal", "recognition metering failed")
	}
	return plugincontrol.Response{Status: 200, Body: map[string]string{"text": strings.TrimSpace(text)}}, nil
}

func (c *Controller) estimateOrPrepare(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host, prepare bool) (plugincontrol.Response, *plugincontrol.Error) {
	var p requestPayload
	if json.Unmarshal(req.Body, &p) != nil || p.Provider != "tapnow-web" {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", "invalid estimate request")
	}
	who := actorIdentity(req.Actor)
	canvasID, nodeID := req.Query.Get("canvasId"), req.Query.Get("nodeId")
	item, err := hostStore(host).GetCanvas(ctx, canvasID, who)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "canvas not found")
	}
	rawDoc, err := host.GenerationDoc(ctx, canvasID, nodeID, req.Actor)
	var doc canvas.Doc
	if err == nil {
		err = json.Unmarshal(rawDoc, &doc)
	}
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(400, "storyboard_input_unavailable", err.Error())
	}
	if prepare && !canvas.ComposePolicy(doc.PolicySources).Upload {
		return plugincontrol.Response{}, plugincontrol.Err(403, "policy_denied", "canvas policy forbids uploading references")
	}
	if err = validateConfiguration(doc, nodeID, p); err == nil {
		err = validateReferences(doc, nodeID, p)
	}
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(400, "bad_request", err.Error())
	}
	request := p.webRequest()
	if p.draftFinal() {
		request.Draft, err = bindDraft(ctx, hostStore(host), c.Client, item, nodeID, who, p)
		if err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(409, "draft_source_unavailable", "original draft source is unavailable")
		}
	}
	resolve := webGenerationResolver(hostAssets(host), hostStore(host), who)
	if prepare {
		if err = c.Client.PrepareReferences(ctx, request, resolve); err != nil {
			return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
		}
		return plugincontrol.Response{Status: 200, Body: map[string]bool{"prepared": true}}, nil
	}
	q, err := c.Client.PreviewQuote(ctx, request, resolve, req.Query.Get("refresh") == "1")
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "provider_error", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: q}, nil
}

func (c *Controller) imageReview(ctx context.Context, req plugincontrol.Request, host plugincontrol.Host, submit bool) (plugincontrol.Response, *plugincontrol.Error) {
	who := actorIdentity(req.Actor)
	cid, nid, aid := req.Query.Get("canvasId"), req.Query.Get("nodeId"), req.Query.Get("assetId")
	item, err := hostStore(host).GetCanvas(ctx, cid, who)
	if err != nil || aid == "" || strings.ContainsAny(aid, "/\\") || hostStore(host).CanReadAsset(ctx, who, aid) != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "review image unavailable")
	}
	found := false
	for _, raw := range item.Doc.Nodes {
		var n struct {
			ID        string `json:"id"`
			Type      string `json:"type"`
			DeletedAt *int64 `json:"deletedAt"`
			Src       string `json:"src"`
			Versions  []struct {
				Src string `json:"src"`
			} `json:"versions"`
			Resources []struct {
				Src string `json:"src"`
			} `json:"resourceVersions"`
		}
		if json.Unmarshal(raw, &n) != nil || n.ID != nid || n.DeletedAt != nil || (n.Type != "image" && !canvas.GenerationType(n.Type)) {
			continue
		}
		source := "/files/" + aid
		found = n.Src == source
		for _, v := range n.Versions {
			found = found || v.Src == source
		}
		for _, v := range n.Resources {
			found = found || v.Src == source
		}
	}
	if !found {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "image not attached to node")
	}
	if submit {
		policy := canvas.ComposePolicy(item.Doc.PolicySources)
		if !policy.Edit || !policy.Upload {
			return plugincontrol.Response{}, plugincontrol.Err(403, "policy_denied", "canvas policy forbids uploading references")
		}
		var body struct {
			UploadConsent bool `json:"uploadConsent"`
		}
		if len(req.Body) == 0 || json.Unmarshal(req.Body, &body) != nil {
			return plugincontrol.Response{}, plugincontrol.Err(400, "invalid_json", "invalid request body")
		}
		if !body.UploadConsent {
			return plugincontrol.Response{}, plugincontrol.Err(400, "upload_consent_required", "upload consent required")
		}
	}
	reviewCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	material, err := webAssetResolver(hostAssets(host), hostStore(host), who)(reviewCtx, "/files/"+aid)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(404, "not_found", "review image unavailable")
	}
	result, err := c.Client.ImageReview(reviewCtx, material, submit)
	if err != nil {
		return plugincontrol.Response{}, plugincontrol.Err(502, "review_unconfirmed", err.Error())
	}
	return plugincontrol.Response{Status: 200, Body: result}, nil
}

func (p requestPayload) tapNowDraftFinal() bool { return p.draftFinal() }

func bindDraft(ctx context.Context, st *store.Store, provider *Client, c store.Canvas, nodeID string, who store.Identity, p requestPayload) (*DraftContinuation, error) {
	job, _ := p.Parameters["sourceJob"].(string)
	for _, raw := range c.Doc.Nodes {
		var n struct {
			ID        string                 `json:"id"`
			Draft     store.VideoDraftOrigin `json:"draftSource"`
			DeletedAt *int64                 `json:"deletedAt"`
		}
		if json.Unmarshal(raw, &n) != nil || n.ID != nodeID || n.DeletedAt != nil {
			continue
		}
		if n.Draft.Provider != "tapnow-web" || n.Draft.FinalModel != p.Model || n.Draft.JobID != job ||
			n.Draft.VersionID == "" || n.Draft.ReleaseID != DraftRelease || n.Draft.CommandID == "" {
			break
		}
		cmd, err := st.GetPluginNodeUpdateCommand(ctx, c.ID, n.Draft.CommandID, who)
		if err != nil {
			return nil, err
		}
		if cmd.State != "applied" || cmd.ResultNodeID != nodeID || cmd.Request.Mode != "draft-copy" ||
			cmd.Request.SourceJob != job || cmd.Request.SourceVersion != n.Draft.VersionID ||
			cmd.Request.SourceDigest != n.Draft.SourceDigest || cmd.Request.ReleaseID != n.Draft.ReleaseID {
			return nil, store.ErrConflict
		}
		source, err := st.VideoDraftVersion(ctx, c.ID, job, n.Draft.VersionID, who)
		if err != nil {
			return nil, err
		}
		if source.SourceDigest != n.Draft.SourceDigest {
			return nil, store.ErrConflict
		}
		return resolveDraft(ctx, provider, c.ID, who, source)
	}
	return nil, store.ErrNotFound
}

func resolveDraft(ctx context.Context, provider *Client, canvasID string, who store.Identity, source store.VideoDraftOrigin) (*DraftContinuation, error) {
	if provider == nil || source.ProviderData == nil {
		return nil, store.ErrNotFound
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	m := source.ProviderData
	var ticket Ticket
	if json.Unmarshal(m.Ticket, &ticket) != nil {
		return nil, store.ErrNotFound
	}
	return provider.ResolveDraft(ctx, DraftSourceRecord{JobID: source.JobID, Owner: who.Label, CanvasID: canvasID,
		TaskID: m.TaskID, FileID: m.FileID, TaskIndex: m.TaskIndex, TaskOutputs: m.TaskOutputs, Ticket: ticket})
}

// validateReferences checks saved graph edges against the ordered provider
// references. It mirrors the host's generic reference ordering contract using
// the provider package's declared request shape.
func validateReferences(doc canvas.Doc, nodeID string, p requestPayload) error {
	nodes := map[string]map[string]any{}
	for _, raw := range doc.Nodes {
		var n map[string]any
		_ = json.Unmarshal(raw, &n)
		id, _ := n["id"].(string)
		nodes[id] = n
	}
	refs := []tapnow.Reference{}
	var editCount int
	edit, err := canvas.ResolveVariantEdit(nodes, nodeID)
	if err != nil {
		return err
	}
	if edit.Source != "" {
		if p.Capability != "video.generate" || edit.Kind != "video" || edit.Guide != "" || p.draftFinal() {
			return errors.New("current mode cannot use video edit draft")
		}
		refs = append(refs, tapnow.Reference{Kind: edit.Kind, Role: edit.Kind, URL: edit.Source})
		editCount = 1
	}
	for _, edge := range canvas.EffectiveInputEdges(doc, nodeID) {
		if edge["purpose"] != "generation-input" {
			continue
		}
		if edge["toPort"] == "text-in" || edge["toPort"] == "voice-in" {
			continue
		}
		id, _ := edge["from"].(string)
		n := nodes[id]
		kind := "image"
		if edge["toPort"] == "video-in" {
			kind = "video"
		} else if edge["toPort"] == "audio-in" {
			kind = "audio"
		}
		src, _ := n["src"].(string)
		if edge["fromPort"] == "mask-out" && n["type"] == "image-edit" {
			mask, _ := n["imageEditMask"].(map[string]any)
			src, _ = mask["src"].(string)
		}
		if canvas.GenerationType(fmt.Sprint(n["type"])) || n["type"] == "voice-input" {
			versions, _ := n["versions"].([]any)
			active, _ := n["activeVersion"].(float64)
			if int(active) >= 0 && int(active) < len(versions) {
				v, _ := versions[int(active)].(map[string]any)
				src, _ = v["src"].(string)
			}
		}
		order, _ := edge["order"].(float64)
		role, _ := edge["referenceRole"].(string)
		refs = append(refs, tapnow.Reference{Kind: kind, URL: src, Order: int(order) + editCount, Role: role})
	}
	if len(refs) != len(p.References) {
		return errors.New("references do not match saved canvas edges")
	}
	used := map[int]bool{}
	for _, r := range p.References {
		found := false
		for i, expected := range refs {
			if !used[i] && expected.Kind == r.Kind && expected.URL == r.URL && expected.Order == r.Order && (expected.Role == "" || expected.Role == r.Role) {
				found = true
				used[i] = true
				break
			}
		}
		if !found {
			return errors.New("reference kind, role, order or source does not match canvas")
		}
	}
	return nil
}
