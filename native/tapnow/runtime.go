package tapnow

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	canvas "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/graph"
	queue "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/job"
)

var _ plugincontrol.Provider = (*Controller)(nil)

type runtimePayload struct {
	Provider      string         `json:"provider,omitempty"`
	Capability    string         `json:"capability,omitempty"`
	Tool          string         `json:"tool,omitempty"`
	Model         string         `json:"model"`
	Prompt        string         `json:"prompt"`
	Parameters    map[string]any `json:"parameters,omitempty"`
	References    []Reference    `json:"references,omitempty"`
	VideoConsent  bool           `json:"videoConsent,omitempty"`
	UploadConsent bool           `json:"uploadConsent,omitempty"`
	MaxCost       float64        `json:"maxCost,omitempty"`
}

func (p runtimePayload) request() Request {
	kind := "image"
	if p.Capability == "video.generate" {
		kind = "video"
	}
	return Request{Tool: p.Tool, Model: p.Model, Prompt: p.Prompt, Parameters: p.Parameters, References: p.References, Kind: kind, VideoConsent: p.VideoConsent}
}

type runtimeImageOut struct {
	Src            string `json:"src"`
	W              int    `json:"w"`
	H              int    `json:"h"`
	AssetID        string `json:"assetId"`
	Kind           string `json:"kind,omitempty"`
	Mime           string `json:"mime,omitempty"`
	ProviderNodeID string `json:"providerNodeId,omitempty"`
	DurationMs     int64  `json:"durationMs,omitempty"`
}

type runtimeResult struct {
	RequestPrompt   string            `json:"requestPrompt,omitempty"`
	PromptBlocks    json.RawMessage   `json:"promptBlocks,omitempty"`
	Provider        string            `json:"provider,omitempty"`
	Ticket          *Ticket           `json:"ticket,omitempty"`
	Recoverable     bool              `json:"recoverable,omitempty"`
	CanvasWriteBack string            `json:"canvasWriteBack,omitempty"`
	Src             string            `json:"src"`
	W               int               `json:"w"`
	H               int               `json:"h"`
	ElapsedMs       int64             `json:"elapsedMs"`
	Endpoint        string            `json:"endpoint"`
	ImageCount      int               `json:"imageCount"`
	Images          []runtimeImageOut `json:"images"`
}

func (c *Controller) Manifest() (json.RawMessage, error) {
	return json.RawMessage(append([]byte(nil), pluginManifest...)), nil
}

func (c *Controller) Prepare(ctx context.Context, payload json.RawMessage, _ plugincontrol.Host) error {
	if c.Client == nil {
		return plugincontrol.Err(503, "provider_missing", "TapNow is not configured")
	}
	var raw struct {
		runtimePayload
		UseEstimatedCost bool              `json:"useEstimatedCost,omitempty"`
		AutoUpload       bool              `json:"autoUpload,omitempty"`
		Background       string            `json:"background"`
		Quality          string            `json:"quality"`
		Size             string            `json:"size"`
		N                int               `json:"n"`
		Images           []json.RawMessage `json:"images"`
		VoiceSource      json.RawMessage   `json:"voiceSource,omitempty"`
		VoiceSources     []json.RawMessage `json:"voiceSources,omitempty"`
		CameraControl    json.RawMessage   `json:"cameraControl,omitempty"`
	}
	if err := json.Unmarshal(payload, &raw); err != nil {
		return err
	}
	p := raw.runtimePayload
	if p.Provider != "tapnow" {
		return plugincontrol.Err(400, "bad_request", "provider does not match TapNow adapter")
	}
	hasVoice := len(raw.VoiceSources) > 0 || len(raw.VoiceSource) > 0 && string(raw.VoiceSource) != "null"
	hasCamera := len(raw.CameraControl) > 0 && string(raw.CameraControl) != "null"
	if raw.UseEstimatedCost || raw.AutoUpload || hasVoice || p.Capability != "image.generate" && p.Capability != "video.generate" ||
		len(p.References) > 20 || utf8.RuneCountInString(p.Prompt) > plugincontrol.MaxGenerationPromptChars || len(raw.Images) > 0 ||
		raw.Background != "" || raw.Quality != "" || raw.Size != "" || raw.N != 0 || p.UploadConsent || p.MaxCost != 0 || hasCamera {
		return plugincontrol.Err(400, "bad_request", "invalid TapNow generation payload: use typed references and parameters only")
	}
	_, _, err := c.Client.Prepare(ctx, p.request())
	return err
}

func (c *Controller) Admission(ctx context.Context, req plugincontrol.AdmissionRequest, host plugincontrol.Host) (plugincontrol.AdmissionResult, *plugincontrol.Error) {
	if c.Client == nil {
		return plugincontrol.AdmissionResult{}, plugincontrol.Err(503, "provider_missing", "TapNow is not configured")
	}
	var p runtimePayload
	if err := json.Unmarshal(req.Payload, &p); err != nil {
		return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "invalid generation payload")
	}
	var doc canvas.Doc
	if len(req.Doc) > 0 {
		if err := json.Unmarshal(req.Doc, &doc); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "invalid generation document")
		}
		if err := canvas.ValidateExecution(doc, req.NodeID, p.Capability, len(p.References), host.Services().ExecutionCapability); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(403, "policy_denied", err.Error())
		}
		if err := validateReferences(host.Services(), doc, req.NodeID, p); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", err.Error())
		}
	}
	if host != nil && host.Services() != nil && len(p.References) > 0 {
		st := host.Services()
		who := plugincontrol.Actor{Label: req.Actor.Label, Team: req.Actor.Team, Role: req.Actor.Role}
		for _, ref := range p.References {
			if ref.Native == nil {
				continue
			}
			assetID := strings.TrimPrefix(ref.URL, "/files/")
			asset, err := st.ReadAsset(ctx, who, assetID)
			if err != nil {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(404, "not_found", "original reference asset not found")
			}
			if !strings.HasPrefix(asset.Mime, ref.Kind+"/") {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "original reference must point to an asset of the matching media kind")
			}
		}
	}
	if !req.SavedTerminal {
		if receipt, ok := c.Client.Receipt(req.JobID); ok && !req.QueueHasJob {
			if receipt.Owner != req.Actor.Label {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(404, "not_found", "job not found")
			}
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(409, "conflict", "this job already has a provider ticket; repeated submission is forbidden")
		}
	}
	return plugincontrol.AdmissionResult{ReferencesValidated: true}, nil
}

func (c *Controller) Run(ctx context.Context, job plugincontrol.RuntimeJob, host plugincontrol.Host) (json.RawMessage, error) {
	if c.Client == nil {
		return nil, errors.New("TapNow is not configured")
	}
	var p runtimePayload
	if err := json.Unmarshal(job.Payload, &p); err != nil {
		return nil, err
	}
	started := time.Now()
	owner := "system"
	if value, ok := job.Meta["by"].(string); ok && value != "" {
		owner = value
	}
	media, ticket, err := c.Client.Produce(ctx, job.ID, owner, p.request(), func(t Ticket) {
		if job.Checkpoint == nil {
			return
		}
		raw, _ := json.Marshal(runtimeResult{Provider: "tapnow", Ticket: &t, Images: []runtimeImageOut{}})
		job.Checkpoint(raw)
	})
	if err != nil {
		if receipt, ok := c.Client.Receipt(job.ID); ok && receipt.Owner == owner && submissionUnconfirmed(receipt) && ctx.Err() != context.Canceled {
			return nil, &queue.UnconfirmedError{Message: "TapNow MCP submission receipt is unconfirmed; keep the original job and billing record"}
		}
		return nil, err
	}
	out := runtimeResult{RequestPrompt: p.Prompt, PromptBlocks: job.PromptBlocks, Provider: "tapnow", Ticket: &ticket, Endpoint: "tapnow", ElapsedMs: time.Since(started).Milliseconds(), Images: []runtimeImageOut{}}
	for _, m := range media {
		b, err := c.Client.Download(ctx, m.URL, host.MaxAssetBytes())
		if err != nil {
			return nil, err
		}
		a, err := host.SaveMedia(ctx, owner, m.Kind, b, false)
		if err != nil {
			return nil, fmt.Errorf("save TapNow output: %w", err)
		}
		if source := canonicalPreviewSource(m.URL); source != "" {
			if err := host.RememberPreview(ctx, a.ID, source); err != nil {
				slog.Debug("TapNow preview association unavailable; original retained")
			}
		}
		out.Images = append(out.Images, runtimeImageOut{Src: "/files/" + a.ID, W: a.Width, H: a.Height, AssetID: a.ID, Kind: m.Kind, Mime: a.Mime, ProviderNodeID: m.NodeID})
	}
	if len(out.Images) == 0 {
		return nil, errors.New("TapNow returned no available outputs")
	}
	out.Src, out.W, out.H, out.ImageCount = out.Images[0].Src, out.Images[0].W, out.Images[0].H, len(out.Images)
	if metaString(job.Meta, "mcpPlanId") != "" {
		out.CanvasWriteBack = "mcp-pending"
	} else if metaString(job.Meta, "agentRunId") != "" || metaString(job.Meta, "executionRunId") != "" {
		out.CanvasWriteBack = "agent-pending"
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	if out.CanvasWriteBack != "" {
		persist, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer stop()
		if err := host.Services().SavePluginReceipt(persist, plugincontrol.PluginReceipt{JobID: job.ID, Provider: "tapnow", Owner: owner, Phase: "done", Result: raw}); err != nil {
			return nil, errors.New("result generated but the original receipt could not be saved; regenerate is forbidden")
		}
	}
	return raw, nil
}

var tapnowPreviewPath = regexp.MustCompile(`^/api/conversation/storage/uploads/[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`)

func canonicalPreviewSource(source string) string {
	u, err := url.Parse(source)
	if err != nil || u.Scheme != "https" || u.Host != "files.tapnow.media" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !tapnowPreviewPath.MatchString(u.EscapedPath()) {
		return ""
	}
	return u.String()
}

func (c *Controller) Startup(ctx context.Context, _ plugincontrol.Host) error {
	if c.Client == nil || !c.Client.Status().Connected {
		return nil
	}
	return c.Client.Discover(ctx)
}

func (c *Controller) Maintain(context.Context, plugincontrol.Host, func(func()) bool, func() bool) {}

func (c *Controller) ReadReceipt(_ context.Context, actor plugincontrol.Actor, id string, _ plugincontrol.Host) (plugincontrol.Response, bool) {
	if c.Client == nil {
		return plugincontrol.Response{}, false
	}
	receipt, ok := c.Client.Receipt(id)
	if !ok || !actor.Admin && receipt.Owner != actor.Label {
		return plugincontrol.Response{}, false
	}
	status, message := queue.StateError, "server restarted; the original ticket is retained and automatic resubmission is forbidden. Verify it in TapNow."
	unconfirmed := submissionUnconfirmed(receipt)
	if receipt.Phase == "canceled" {
		status, message = queue.StateCanceled, ""
	} else if unconfirmed {
		message = "TapNow MCP submission receipt is unconfirmed; keep the original job and billing record and verify it upstream."
	}
	return plugincontrol.Response{Status: 200, Body: queue.View{
		JobID: id, Status: status, Error: message, UpstreamUnconfirmed: unconfirmed,
		Meta:   map[string]any{"by": receipt.Owner},
		Result: map[string]any{"provider": "tapnow", "ticket": receipt.Ticket, "images": []any{}},
	}}, true
}

func submissionUnconfirmed(receipt Receipt) bool {
	return receipt.Phase == "submitting" || receipt.Phase == "unknown"
}

func metaString(meta map[string]any, key string) string {
	value, _ := meta[key].(string)
	return value
}

func validateReferences(graph canvas.Projector, doc canvas.Doc, nodeID string, p runtimePayload) error {
	refs, editCount, err := savedReferenceEdges(graph, doc, nodeID, p)
	if err != nil {
		return err
	}
	if len(refs) != len(p.References) {
		if editCount > 0 {
			return errors.New("references must match the saved edit draft and canvas inputs")
		}
		return errors.New("references must match the saved canvas input edges; duplicated inputs are forbidden")
	}
	used := map[int]bool{}
	for _, r := range p.References {
		found := false
		for i, expected := range refs {
			nativeMatches := expected.Native == nil && r.Native == nil || expected.Native != nil && r.Native != nil && *expected.Native == *r.Native
			if !used[i] && expected.Kind == r.Kind && expected.URL == r.URL && expected.Order == r.Order && (expected.Role == "" || expected.Role == r.Role) && nativeMatches {
				found = true
				used[i] = true
				break
			}
		}
		if !found {
			return errors.New("reference kind, role, order or source does not match the saved canvas")
		}
	}
	return nil
}

func savedReferenceEdges(graph canvas.Projector, doc canvas.Doc, nodeID string, p runtimePayload) ([]Reference, int, error) {
	nodes := map[string]map[string]any{}
	for _, raw := range doc.Nodes {
		var n map[string]any
		_ = json.Unmarshal(raw, &n)
		id, _ := n["id"].(string)
		nodes[id] = n
	}
	for _, edge := range graph.InputEdges(doc, nodeID) {
		if edge["fromPort"] != "mask-out" {
			continue
		}
		return nil, 0, errors.New("current model does not support linked masks")
	}
	edit, err := graph.ResolveVariantEdit(nodes, nodeID)
	if err != nil {
		return nil, 0, err
	}
	if edit.Source != "" {
		return nil, 0, errors.New("current model cannot use an edit draft")
	}
	var refs []Reference
	editCount := 0
	for _, edge := range graph.EffectiveInputEdges(doc, nodeID) {
		if edge["to"] != nodeID || edge["purpose"] != "generation-input" {
			continue
		}
		if edge["toPort"] == "text-in" && p.Provider == "tapnow" && p.Tool != "create_hero_image" && p.Tool != "create_hero_video" {
			return nil, 0, errors.New("this service does not accept text edges; use parameters instead")
		}
		if edge["toPort"] == "voice-in" || edge["toPort"] == "text-in" {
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
		var native *NativeImage
		if graph.ExecutionCapability(fmt.Sprint(n["type"])) != "" || n["type"] == "voice-input" {
			versions, _ := n["versions"].([]any)
			active, _ := n["activeVersion"].(float64)
			if int(active) >= 0 && int(active) < len(versions) {
				v, _ := versions[int(active)].(map[string]any)
				src, _ = v["src"].(string)
				if n["type"] == "gen" && kind == "image" && p.Provider == "tapnow" {
					native, err = NativeImageOfVersion(v)
					if err != nil {
						return nil, 0, err
					}
				}
			}
		}
		order, _ := edge["order"].(float64)
		role, _ := edge["referenceRole"].(string)
		refs = append(refs, Reference{Kind: kind, URL: src, Order: int(order) + editCount, Role: role, Native: native})
	}
	return refs, editCount, nil
}
