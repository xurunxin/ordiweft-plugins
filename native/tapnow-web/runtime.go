package tapnowweb

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/assets"
	canvas "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/graph"
	queue "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/job"
)

var _ plugincontrol.Provider = (*Controller)(nil)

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

type runtimeFailure struct {
	Code         string `json:"code"`
	Stage        string `json:"stage"`
	Summary      string `json:"summary"`
	Action       string `json:"action"`
	UpstreamCode string `json:"upstreamCode,omitempty"`
}

type runtimeResult struct {
	RequestPrompt   string            `json:"requestPrompt,omitempty"`
	PromptBlocks    json.RawMessage   `json:"promptBlocks,omitempty"`
	Provider        string            `json:"provider,omitempty"`
	WebTicket       *Ticket           `json:"webTicket,omitempty"`
	Diagnostic      *runtimeFailure   `json:"diagnostic,omitempty"`
	Recoverable     bool              `json:"recoverable,omitempty"`
	CanvasWriteBack string            `json:"canvasWriteBack,omitempty"`
	WriteBackError  string            `json:"writeBackError,omitempty"`
	EstimatedCost   *float64          `json:"estimatedCost,omitempty"`
	Src             string            `json:"src"`
	W               int               `json:"w"`
	H               int               `json:"h"`
	ElapsedMs       int64             `json:"elapsedMs"`
	Endpoint        string            `json:"endpoint"`
	ImageCount      int               `json:"imageCount"`
	Images          []runtimeImageOut `json:"images"`
}

type draftTarget struct {
	SourceModel string         `json:"sourceModel,omitempty"`
	FinalModel  string         `json:"finalModel,omitempty"`
	FinalMode   string         `json:"finalMode,omitempty"`
	Parameter   string         `json:"parameter,omitempty"`
	ReleaseID   string         `json:"releaseId,omitempty"`
	Defaults    map[string]any `json:"defaults,omitempty"`
}

type privateWebReceipt struct {
	runtimeResult
	DraftFiles  []string     `json:"draftFiles,omitempty"`
	DraftTarget *draftTarget `json:"draftTarget,omitempty"`
}

func (c *Controller) Manifest() (json.RawMessage, error) {
	return json.RawMessage(append([]byte(nil), pluginManifest...)), nil
}

func (c *Controller) Prepare(ctx context.Context, payload json.RawMessage, _ plugincontrol.Host) error {
	if c.Client == nil || !c.Client.Status().Connected {
		return plugincontrol.Err(503, "provider_missing", "TapNow Web is not configured")
	}
	var raw struct {
		requestPayload
		Background   string            `json:"background"`
		Quality      string            `json:"quality"`
		Size         string            `json:"size"`
		Images       []json.RawMessage `json:"images"`
		VoiceSource  json.RawMessage   `json:"voiceSource,omitempty"`
		VoiceSources []json.RawMessage `json:"voiceSources,omitempty"`
	}
	if err := json.Unmarshal(payload, &raw); err != nil {
		return err
	}
	p := raw.requestPayload
	if p.Provider != "tapnow-web" {
		return plugincontrol.Err(400, "bad_request", "provider does not match TapNow Web adapter")
	}
	hasVoice := len(raw.VoiceSources) > 0 || len(raw.VoiceSource) > 0 && string(raw.VoiceSource) != "null"
	if p.UseEstimatedCost && p.MaxCost != 0 || p.AutoUpload && (!p.UseEstimatedCost || !p.UploadConsent) || hasVoice ||
		p.Capability != "image.generate" && p.Capability != "video.generate" || len(p.References) > 80 ||
		utf8.RuneCountInString(p.Prompt) > plugincontrol.MaxGenerationPromptChars || len(raw.Images) > 0 ||
		raw.Background != "" || raw.Quality != "" || raw.Size != "" || p.N != 0 {
		return plugincontrol.Err(400, "bad_request", "invalid TapNow Web generation payload: use typed references and parameters only")
	}
	_, _, err := c.Client.Prepare(p.webRequest())
	return err
}

func (c *Controller) Admission(ctx context.Context, req plugincontrol.AdmissionRequest, host plugincontrol.Host) (plugincontrol.AdmissionResult, *plugincontrol.Error) {
	if c.Client == nil {
		return plugincontrol.AdmissionResult{}, plugincontrol.Err(503, "provider_missing", "TapNow Web is not configured")
	}
	var p requestPayload
	if err := json.Unmarshal(req.Payload, &p); err != nil {
		return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "invalid generation payload")
	}
	var doc canvas.Doc
	var saved canvas.Doc
	if len(req.Doc) > 0 {
		if err := json.Unmarshal(req.Doc, &doc); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "invalid generation document")
		}
		if len(req.SavedDoc) > 0 {
			_ = json.Unmarshal(req.SavedDoc, &saved)
		} else {
			saved = doc
		}
		if err := validateConfiguration(doc, req.NodeID, p); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", err.Error())
		}
		if err := validateExecution(doc, req.NodeID, p, host.Services().ExecutionCapability); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(403, "policy_denied", err.Error())
		}
		if !uploadAllowed(doc, p) {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(403, "policy_denied", "canvas policy forbids uploading reference media")
		}
		if err := validateReferences(host.Services(), doc, req.NodeID, p); err != nil {
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", err.Error())
		}
		st := host.Services()
		who := req.Actor
		for _, ref := range p.References {
			if !strings.HasPrefix(ref.URL, "/files/") {
				continue
			}
			id := strings.TrimPrefix(ref.URL, "/files/")
			asset, err := st.ReadAsset(ctx, who, id)
			if err != nil {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(404, "not_found", "original reference asset not found")
			}
			if !strings.HasPrefix(asset.Mime, ref.Kind+"/") {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "reference asset type does not match its port")
			}
		}
	}
	var state any
	if !req.SavedTerminal {
		if receipt, ok := c.Client.Receipt(req.JobID); ok && !req.QueueHasJob {
			if receipt.Owner != req.Actor.Label {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(404, "not_found", "job not found")
			}
			return plugincontrol.AdmissionResult{}, plugincontrol.Err(409, "conflict", "this job already has a Web ticket; repeated submission is forbidden")
		}
		if p.draftFinal() {
			if p.UseEstimatedCost && !req.QuoteOnly && !req.WalletPoints {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(400, "bad_request", "final draft video requires a confirmed Tapies budget")
			}
			who := req.Actor
			draft, err := bindDraft(ctx, host.Services(), c.Client, plugincontrol.Canvas{ID: req.CanvasID, Doc: saved}, req.NodeID, who, p)
			if err != nil {
				return plugincontrol.AdmissionResult{}, plugincontrol.Err(409, "draft_source_unavailable", "original draft source is unavailable at this node")
			}
			state = draft
		}
	}
	return plugincontrol.AdmissionResult{State: state, ReferencesValidated: true}, nil
}

func uploadAllowed(doc canvas.Doc, p requestPayload) bool {
	if canvas.ComposePolicy(doc.PolicySources).Upload {
		return true
	}
	for _, ref := range p.References {
		if strings.HasPrefix(ref.URL, "/files/") {
			return false
		}
	}
	return true
}

func (c *Controller) Run(ctx context.Context, job plugincontrol.RuntimeJob, host plugincontrol.Host) (json.RawMessage, error) {
	if c.Client == nil {
		return nil, errors.New("TapNow Web channel is not configured")
	}
	var p requestPayload
	if err := json.Unmarshal(job.Payload, &p); err != nil {
		return nil, err
	}
	owner := metaString(job.Meta, "by")
	who := plugincontrol.Actor{Label: owner, Team: metaString(job.Meta, "team"), Role: metaString(job.Meta, "role")}
	started := time.Now()

	st := host.Services()
	request := p.webRequest()
	if draft, ok := job.State.(*DraftContinuation); ok && draft != nil {
		request.Draft = draft
	}
	if err := agentCap(&request, p, job.Meta); err != nil {
		return nil, err
	}
	if _, guarded := job.Meta["walletMaxCost"]; guarded || metaString(job.Meta, "walletScope") != "" {
		if walletCap(&request, job.Meta) != nil {
			return nil, errors.New("TapNow Web wallet reservation no longer matches")
		}
	}
	canvasID := metaString(job.Meta, "canvasId")
	if p.draftFinal() {
		nodeID := metaString(job.Meta, "nodeId")
		saved, err := st.GetCanvas(ctx, canvasID, who)
		savedDoc := canvas.Doc{}
		if err == nil {
			savedDoc = saved.Doc
		}
		if err != nil || request.UseEstimatedCost || validateConfiguration(savedDoc, nodeID, p) != nil || validateExecution(savedDoc, nodeID, p, host.Services().ExecutionCapability) != nil {
			return nil, &queue.UnconfirmedError{Message: "original draft source is unavailable"}
		}
		if request.Draft == nil {
			request.Draft, err = bindDraft(ctx, st, c.Client, saved, nodeID, who, p)
			if err != nil {
				return nil, errors.New("original draft source is unavailable")
			}
		}
	}
	request.PromptBlocks = job.PromptBlocks
	base := materialResolver(st, who, true)
	resolver := func(ctx context.Context, u string) (Material, error) {
		m, err := base(ctx, u)
		if err != nil {
			return m, err
		}
		if strings.HasPrefix(m.Mime, "video/") {
			m.Duration, err = assets.MP4Duration(m.Bytes)
			if err != nil {
				return m, err
			}
		} else if strings.HasPrefix(m.Mime, "audio/") {
			m.Duration, err = assets.WAVDuration(m.Bytes)
			if err != nil {
				return m, err
			}
		} else {
			format, ok := assets.Sniff(m.Bytes)
			if !ok || format.Mime != m.Mime {
				return m, errors.New("image format does not match recorded asset")
			}
		}
		return m, nil
	}
	media, ticket, err := c.Client.Produce(ctx, job.ID, owner, canvasID, request, resolver, func(t Ticket) {
		checkpointResult(job.Checkpoint, runtimeResult{Provider: "tapnow-web", WebTicket: &t, Images: []runtimeImageOut{}})
	})
	if err != nil {
		var failed *TaskFailedError
		terminal := errors.As(err, &failed)
		if _, _, known := KnownFailure(err); (terminal || known) && job.Checkpoint != nil {
			diagnostic := taskFailure(err)
			checkpointResult(job.Checkpoint, runtimeResult{Provider: "tapnow-web", WebTicket: &ticket, Diagnostic: &diagnostic, Images: []runtimeImageOut{}})
		}
		if !terminal && ctx.Err() != context.Canceled {
			if errors.Is(err, ErrSubmissionUnconfirmed) {
				checkpointResult(job.Checkpoint, runtimeResult{Provider: "tapnow-web", WebTicket: &ticket, Images: []runtimeImageOut{}})
				return nil, &queue.UnconfirmedError{Message: "TapNow Web submission receipt is unconfirmed; verify the original node and billing"}
			}
			if len(ticket.TaskIDs) > 0 {
				checkpointResult(job.Checkpoint, runtimeResult{Provider: "tapnow-web", WebTicket: &ticket, Recoverable: true, Images: []runtimeImageOut{}})
				return nil, &queue.UnconfirmedError{}
			}
		}
		return nil, err
	}
	out, err := c.saveResult(ctx, host, st, job, p, owner, who, media, ticket, started)
	if err != nil && job.Checkpoint != nil {
		out.Recoverable = true
		checkpointResult(job.Checkpoint, out)
	}
	if err != nil {
		return nil, err
	}
	return json.Marshal(out)
}

func checkpointResult(checkpoint func(json.RawMessage), out runtimeResult) {
	if checkpoint == nil {
		return
	}
	raw, _ := json.Marshal(out)
	checkpoint(raw)
}

// The host freezes a digest of AccountScope's JSON, never a credential. A
// queued request must not be paid by a different user or organization.
func (request Request) matchesWallet(identity Identity) bool {
	if request.walletScope == "" {
		return true
	}
	raw, err := json.Marshal(identity)
	return err == nil && identity.User != "" && identity.Org != "" && request.walletScope == fmt.Sprintf("%x", sha256.Sum256(raw))
}

func walletCap(request *Request, meta map[string]any) error {
	scope := metaString(meta, "walletScope")
	cap, ok := meta["walletMaxCost"].(float64)
	if len(scope) != 64 || !ok || cap <= 0 || math.IsNaN(cap) || math.IsInf(cap, 0) {
		return errors.New("invalid wallet reservation")
	}
	if !request.UseEstimatedCost {
		cap = math.Min(request.MaxCost, cap)
	}
	request.MaxCost, request.UseEstimatedCost, request.walletScope = cap, false, scope
	return nil
}

func agentCap(request *Request, p requestPayload, meta map[string]any) error {
	if metaString(meta, "agentRunId") == "" && metaString(meta, "mcpPlanId") == "" && metaString(meta, "executionRunId") == "" {
		return nil
	}
	if p.AutoUpload {
		return errors.New("Agent generation cannot use automatic reference upload")
	}
	cap, ok := meta["agentMaxCost"].(float64)
	if !ok || cap < 0 || math.IsNaN(cap) || math.IsInf(cap, 0) {
		return errors.New("Agent request is missing a valid approved cost cap")
	}
	if request.UseEstimatedCost {
		request.MaxCost, request.UseEstimatedCost = cap, false
	} else {
		request.MaxCost = math.Min(request.MaxCost, cap)
	}
	return nil
}

func metaString(meta map[string]any, key string) string {
	value, _ := meta[key].(string)
	return value
}

func (c *Controller) saveResult(ctx context.Context, host plugincontrol.Host, st plugincontrol.Services, job plugincontrol.RuntimeJob, p requestPayload, owner string, who plugincontrol.Actor, media []tapnow.Media, ticket Ticket, started time.Time) (runtimeResult, error) {
	out := runtimeResult{Provider: "tapnow-web", WebTicket: &ticket, Endpoint: "tapnow-web", ElapsedMs: time.Since(started).Milliseconds(), Images: []runtimeImageOut{}}
	var draftFiles []string
	out.RequestPrompt, out.PromptBlocks = p.Prompt, job.PromptBlocks
	if receipt, ok := c.Client.Receipt(job.ID); ok {
		cost := receipt.Cost
		out.EstimatedCost = &cost
		if receipt.RequestPrompt != "" {
			out.RequestPrompt = receipt.RequestPrompt
		}
		if len(receipt.PromptBlocks) > 0 {
			out.PromptBlocks = receipt.PromptBlocks
		}
	}
	draftOutput := p.Model == DraftModel
	for _, m := range media {
		limit := host.MaxAssetBytes()
		if m.Kind == "video" {
			limit = st.GeneratedVideoMaxBytes()
		}
		var b []byte
		var e error
		for attempt := 0; attempt < 3; attempt++ {
			b, e = c.Client.Download(ctx, m.URL, limit)
			if e == nil || ctx.Err() != nil {
				break
			}
			if attempt < 2 {
				select {
				case <-ctx.Done():
					return out, ctx.Err()
				case <-time.After(time.Second * time.Duration(attempt+1)):
				}
			}
		}
		if e != nil {
			checkpointResult(job.Checkpoint, runtimeResult{Provider: "tapnow-web", WebTicket: &ticket, Recoverable: true, Images: []runtimeImageOut{}})
			return out, e
		}
		a, e := host.SaveMedia(ctx, owner, m.Kind, b, m.Kind == "video")
		if e != nil {
			return out, fmt.Errorf("save TapNow Web output: %w", e)
		}
		if source := canonicalPreviewSource(m.URL); source != "" {
			if err := host.RememberPreview(ctx, a.ID, source); err != nil {
				slog.Debug("TapNow preview association unavailable; original retained")
			}
		}
		img := runtimeImageOut{Src: "/files/" + a.ID, W: a.Width, H: a.Height, AssetID: a.ID, Kind: m.Kind, Mime: a.Mime, ProviderNodeID: m.NodeID}
		if m.Kind == "video" {
			if d, err := assets.MP4Duration(b); err == nil {
				img.DurationMs = int64(d * 1000)
			}
		}
		out.Images = append(out.Images, img)
		if draftOutput {
			draftFiles = append(draftFiles, DraftFileID(m.URL))
		}
	}
	if len(out.Images) == 0 {
		return out, errors.New("TapNow Web returned no available outputs")
	}
	out.Src, out.W, out.H, out.ImageCount = out.Images[0].Src, out.Images[0].W, out.Images[0].H, len(out.Images)
	out.ElapsedMs = time.Since(started).Milliseconds()
	if metaString(job.Meta, "mcpPlanId") != "" {
		out.CanvasWriteBack = "mcp-pending"
	} else if metaString(job.Meta, "agentRunId") != "" || metaString(job.Meta, "executionRunId") != "" {
		out.CanvasWriteBack = "agent-pending"
	} else {
		cid, nid := metaString(job.Meta, "canvasId"), metaString(job.Meta, "nodeId")
		versions := []json.RawMessage{}
		for i, img := range out.Images {
			raw, _ := json.Marshal(map[string]any{"id": fmt.Sprintf("%s-%d", job.ID, i), "jobId": job.ID, "src": img.Src, "w": img.W, "h": img.H, "kind": img.Kind, "mime": img.Mime, "durationMs": img.DurationMs, "providerNodeId": img.ProviderNodeID, "webTicket": ticket, "promptBlocks": out.PromptBlocks, "requestPrompt": out.RequestPrompt, "endpoint": "tapnow-web", "elapsedMs": out.ElapsedMs, "createdAt": time.Now().UnixMilli()})
			versions = append(versions, raw)
		}
		res, err := st.AppendGenerationVersions(ctx, job.ID, cid, nid, versions, who)
		if err != nil {
			out.CanvasWriteBack = "failed"
			out.WriteBackError = "result generated but the original node could not be updated; inspect and retry write-back without regenerating"
		} else {
			out.CanvasWriteBack = "saved"
			host.Broadcast(cid, "canvas", map[string]any{"rev": res.Rev, "by": "provider-result", "at": res.UpdatedAt.UnixMilli(), "merged": false})
		}
	}
	var target *draftTarget
	if draftOutput {
		target = &draftTarget{SourceModel: p.Model, FinalModel: FinalModel, FinalMode: FinalMode, Parameter: "sourceJob", ReleaseID: DraftRelease, Defaults: map[string]any{"resolution": "1080p"}}
	}
	if err := persistResult(ctx, st, job.ID, owner, out, draftFiles, target); err != nil {
		return out, err
	}
	return out, nil
}

func persistResult(ctx context.Context, st plugincontrol.Services, id, owner string, out runtimeResult, draftFiles []string, target *draftTarget) error {
	raw, err := json.Marshal(privateWebReceipt{runtimeResult: out, DraftFiles: draftFiles, DraftTarget: target})
	if err != nil {
		return err
	}
	return st.SavePluginReceipt(ctx, plugincontrol.PluginReceipt{JobID: id, Provider: "tapnow-web", Owner: owner, Phase: "done", Result: raw})
}

func taskFailure(err error) runtimeFailure {
	if reason, info, ok := KnownFailure(err); ok {
		var failed *TaskFailedError
		if errors.As(err, &failed) {
			reason = failed.Safe().Reason
		}
		return runtimeFailure{Code: info.Code, Stage: info.Stage, Summary: info.Summary, Action: info.Action, UpstreamCode: reason}
	}
	return runtimeFailure{Code: "generation_error", Stage: "execution", Summary: "generation execution failed", Action: "inspect the original job and execution"}
}

func (c *Controller) DefiniteRejection(err error) bool {
	var failed *TaskFailedError
	if _, _, ok := KnownFailure(err); ok {
		return true
	}
	return errors.As(err, &failed)
}

func (c *Controller) WaitsForUpstream() bool { return true }

var previewPath = regexp.MustCompile(`^/api/conversation/storage/uploads/[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`)

func canonicalPreviewSource(source string) string {
	u, err := url.Parse(source)
	if err != nil || u.Scheme != "https" || u.Host != "files.tapnow.media" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !previewPath.MatchString(u.EscapedPath()) {
		return ""
	}
	return u.String()
}

func (c *Controller) PreviewURL(ctx context.Context, request plugincontrol.MediaPreviewRequest, host plugincontrol.Host) string {
	source, mime, ok := host.Services().PreviewSource(ctx, request.AssetID)
	if !ok || source == "" {
		return ""
	}
	switch request.Variant {
	case "original":
		if !strings.HasPrefix(mime, "image/") && !assets.IsVideo(mime) {
			return ""
		}
		return source
	case "thumbnail":
		if !strings.HasPrefix(mime, "image/") || !host.Services().ThumbnailSize(request.Size) {
			return ""
		}
		switch {
		case request.Size <= 256:
			return source + "?variant_name=thumbnail"
		case request.Size <= 512:
			return source + "?variant_name=small"
		default:
			return source + "?variant_name=display_hd"
		}
	case "poster":
		if !assets.IsVideo(mime) {
			return ""
		}
		return source + "?variant_name=display_hd"
	default:
		return ""
	}
}

func (c *Controller) Startup(ctx context.Context, _ plugincontrol.Host) error {
	if c.Client == nil || !c.Client.AuthStatus().Configured {
		return nil
	}
	return c.Client.Probe(ctx)
}

func (c *Controller) Maintain(ctx context.Context, _ plugincontrol.Host, gate func(func()) bool, enabled func() bool) {
	if c.Client == nil {
		<-ctx.Done()
		return
	}
	if enabled == nil {
		c.Client.MaintainAuth(ctx, gate)
		return
	}
	c.Client.MaintainAuth(ctx, gate, enabled)
}

func (c *Controller) ReadFailure(ctx context.Context, actor plugincontrol.Actor, id string, host plugincontrol.Host) (plugincontrol.Response, bool) {
	if c.Client == nil {
		return plugincontrol.Response{}, false
	}
	receipt, ok := c.Client.Receipt(id)
	if !ok || receipt.Phase != "failed" || receipt.Failure == nil || !actor.Admin && receipt.Owner != actor.Label {
		return plugincontrol.Response{}, false
	}
	st := host.Services()
	usage, err := st.UsageJob(ctx, id)
	if err != nil || usage.Owner != receipt.Owner || usage.Provider != "tapnow-web" || usage.State != "error" || usage.Uncertain {
		return plugincontrol.Response{}, false
	}
	failure := receipt.Failure.Safe()
	diagnostic := taskFailure(failure)
	out := runtimeResult{Provider: "tapnow-web", WebTicket: &receipt.Ticket, Diagnostic: &diagnostic, Images: []runtimeImageOut{}}
	return plugincontrol.Response{Status: 200, Body: queue.View{JobID: id, Status: queue.StateError, Error: failure.Error(), Result: out, Meta: map[string]any{"by": usage.Owner, "team": usage.Team, "provider": usage.Provider, "canvasId": usage.CanvasID, "nodeId": usage.NodeID, "model": usage.Model, "requestId": usage.RequestID}, QueuedAt: usage.AdmittedAt, StartedAt: &usage.StartedAt, FinishedAt: &usage.FinishedAt}}, true
}

func (c *Controller) ReadReceipt(_ context.Context, actor plugincontrol.Actor, id string, _ plugincontrol.Host) (plugincontrol.Response, bool) {
	if c.Client == nil {
		return plugincontrol.Response{}, false
	}
	receipt, ok := c.Client.Receipt(id)
	if !ok || !actor.Admin && receipt.Owner != actor.Label {
		return plugincontrol.Response{}, false
	}
	status, message := "error", "server restarted; the Web ticket is retained and automatic resubmission is forbidden. Verify it in TapNow."
	if receipt.Phase == "canceled" {
		status, message = "canceled", ""
	}
	recoverable := status != "canceled" && len(receipt.Ticket.TaskIDs) > 0 && receipt.Phase != "failed"
	return plugincontrol.Response{Status: 200, Body: map[string]any{"jobId": id, "status": status, "position": 0, "error": message, "meta": map[string]any{"by": receipt.Owner, "provider": "tapnow-web"}, "result": map[string]any{"provider": "tapnow-web", "webTicket": receipt.Ticket, "recoverable": recoverable, "images": []any{}}, "queuedAt": 0, "startedAt": nil, "finishedAt": nil}}, true
}

func (c *Controller) ReviewImage(ctx context.Context, req plugincontrol.ImageReviewRequest, _ plugincontrol.Host) (plugincontrol.ImageReviewResult, *plugincontrol.Error) {
	if c.Client == nil {
		return plugincontrol.ImageReviewResult{}, plugincontrol.Err(409, "review_unavailable", "review channel is not configured")
	}
	if req.Material.Mime == "" && len(req.Material.Bytes) == 0 {
		return plugincontrol.ImageReviewResult{}, plugincontrol.Err(404, "not_found", "review image unavailable")
	}
	result, err := c.Client.ImageReview(ctx, Material{Bytes: req.Material.Bytes, Mime: req.Material.Mime}, req.Submit)
	if err != nil {
		return plugincontrol.ImageReviewResult{}, plugincontrol.Err(502, "review_unconfirmed", err.Error())
	}
	return plugincontrol.ImageReviewResult{Status: result.Status, Message: result.Message, Label: "TapNow 素材审核"}, nil
}

func (c *Controller) PrepareCandidate(ctx context.Context, req plugincontrol.CandidateRequest, host plugincontrol.Host) (plugincontrol.CandidateResult, *plugincontrol.Error) {
	if c.Client == nil {
		return plugincontrol.CandidateResult{}, plugincontrol.Err(400, "bad_request", "catalog unavailable")
	}
	var model Model
	if json.Unmarshal(req.NativeSchema, &model) != nil {
		return plugincontrol.CandidateResult{}, plugincontrol.Err(400, "bad_request", "catalog unavailable")
	}
	var refs []struct {
		Kind string `json:"kind"`
	}
	if len(req.References) > 0 {
		if err := json.Unmarshal(req.References, &refs); err != nil {
			return plugincontrol.CandidateResult{}, plugincontrol.Err(400, "bad_request", "invalid references")
		}
	}
	return prepareCandidate(ctx, c.Client, model, req, refs, host.Services())
}

func prepareCandidate(ctx context.Context, client *Client, model Model, req plugincontrol.CandidateRequest, refs []struct {
	Kind string `json:"kind"`
}, services plugincontrol.Services) (plugincontrol.CandidateResult, *plugincontrol.Error) {
	_ = ctx
	lastReason := "current model modes do not support the requested input, aspect ratio or duration"
	for _, mode := range model.Modes {
		if req.Mode != "" && req.Mode != mode.ID {
			continue
		}
		if mode.Reason != "" {
			continue
		}
		params := map[string]any{}
		for k, v := range mode.Defaults {
			if _, declared := mode.Fields[k]; declared {
				params[k] = v
			}
		}
		for k, field := range mode.Fields {
			if _, ok := params[k]; !ok && field.Default != nil {
				params[k] = field.Default
			}
		}
		for k, v := range req.Parameters {
			params[k] = v
		}
		if err := services.NormalizeDraftMode(req.Provider, model.ID, req.NativeSchema, mode.ID, params); err != nil {
			lastReason = err.Error()
			continue
		}
		if req.AspectRatio != "" {
			if value, ok := req.Parameters["aspectRatio"]; ok && value != req.AspectRatio {
				return plugincontrol.CandidateResult{Reason: "aspect ratio conflicts with the requested value"}, nil
			}
			if _, ok := mode.Fields["aspectRatio"]; !ok {
				continue
			}
			params["aspectRatio"] = req.AspectRatio
		}
		if req.DurationSeconds > 0 {
			if value, ok := req.Parameters["duration"]; ok && fmt.Sprint(value) != fmt.Sprint(req.DurationSeconds) {
				return plugincontrol.CandidateResult{Reason: "duration conflicts with the requested value"}, nil
			}
			if _, ok := mode.Fields["duration"]; !ok {
				continue
			}
			params["duration"] = req.DurationSeconds
		}
		if _, ok := mode.Fields["times"]; ok {
			if value, ok := req.Parameters["times"]; ok && fmt.Sprint(value) != "1" {
				return plugincontrol.CandidateResult{Reason: "output count conflicts with this single-output request"}, nil
			}
			params["times"] = float64(1)
		}
		if len(req.Roles) > 0 && len(req.Roles) != len(refs) {
			return plugincontrol.CandidateResult{Reason: "reference role count does not match actual references"}, nil
		}
		request := Request{Model: model.ID, Mode: mode.ID, Kind: model.Kind, Prompt: req.Goal, Parameters: params, UploadConsent: true, VideoConsent: true}
		for index, ref := range refs {
			role := ""
			if index < len(req.Roles) {
				role = req.Roles[index]
			}
			request.References = append(request.References, tapnow.Reference{Kind: ref.Kind, Role: role, URL: fmt.Sprintf("/files/intent-%d", index), Order: index})
		}
		body, _, err := client.Prepare(request)
		if err != nil {
			lastReason = err.Error()
			continue
		}
		if times, ok := body["times"]; ok && fmt.Sprint(times) != "1" {
			continue
		}
		digestBody, _ := json.Marshal([]any{request, json.RawMessage(req.References)})
		return plugincontrol.CandidateResult{Mode: mode.ID, Parameters: params, PayloadDigest: fmt.Sprintf("%x", sha256.Sum256(digestBody)), Reasons: []string{"verified reference count, aspect ratio or duration and generation mode"}}, nil
	}
	return plugincontrol.CandidateResult{Reason: lastReason}, nil
}
