package dashscope

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

var safeBailianTicket = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

const bailianImagePath = "/api/v1/services/aigc/multimodal-generation/generation"
const bailianVideoPath = "/api/v1/services/aigc/video-generation/video-synthesis"

type ManagedExecutor struct {
	releaseVoice        func() error
	readyID             string
	enrollmentAttempted bool
	releaseClone        func() error
	task                contract.ManagedTask
	generation          aigc.Generation
	env                 contract.BailianExecutionContext
	native              *Plugin
	secrets             map[string]string
	inputs              []contract.TaskInput
	original            []aigc.Input
	model               aigc.Model
	outputCount         int
	queryCount          int
	body                bytes.Buffer
	response            []byte
	responseStatus      int
	media               map[string]aigc.Media
	verifiedURLs        map[string]bool
	happyWanFrame       string
	happyWanVideo       string
	videoUsage          json.RawMessage
	referenceURLs       []string
	createdVoice        string
	clone               *aigc.Voice
	uploadURL           string
}

func ManagedInputID(index int) string { return fmt.Sprintf("bailian-input-%d", index) }

// NewManagedTask is called by the trusted integration only. The process side
// never receives the account, credential set, cache path, or original URLs.
func (p *Plugin) NewManagedTask(task contract.ManagedTask, request aigc.Request) (*ManagedExecutor, error) {
	if task.Host == nil || len(task.Inputs) != len(request.Inputs) || task.JobID != request.JobID || task.Owner != request.Identity.User ||
		task.Model.ID == "" || task.Model.ID != task.Generation.Model || task.Model.Capability != task.Generation.Capability || task.OutputCount < 1 {
		return nil, contract.ErrUnavailable
	}
	service := &ManagedExecutor{native: p, task: task, original: request.Inputs, inputs: task.Inputs, model: task.Model, generation: task.Generation,
		outputCount: task.OutputCount, secrets: request.Secrets, media: map[string]aigc.Media{}, verifiedURLs: map[string]bool{}}
	authority, err := service.native.ReconciliationAuthority(service.secrets)
	if err != nil {
		return nil, contract.ErrUnavailable
	}
	u, err := url.Parse(authority)
	if err != nil {
		return nil, contract.ErrUnavailable
	}
	parts := strings.Split(u.Hostname(), ".")
	if len(parts) != 5 || !strings.HasSuffix(u.Hostname(), ".maas.aliyuncs.com") {
		return nil, contract.ErrUnavailable
	}
	service.env.Region = parts[1]
	service.env.Endpoint = authority
	service.env.Voice = copyBailianVoice(request.Voice)
	if task.RecoveryID == "" && (task.Model.ID == "qwen3-tts-flash" || (request.Voice != nil && request.Voice.Kind == "official")) {
		params, err := aigc.NormalizeParameters(task.Model, task.Generation.Parameters)
		if err != nil || validateVoice(task.Generation, params, request) != nil {
			return nil, contract.ErrUnavailable
		}
		if service.env.Voice == nil {
			service.env.Voice = &aigc.Voice{ID: text(params["voice"]), Provider: "dashscope", Kind: "official", CompatibleModels: []string{task.Model.ID}}
		}
	}

	if IsKlingV4(task.Model.ID) {
		if len(task.PublicURLs) != len(task.Inputs) {
			return nil, contract.ErrUnavailable
		}
		for _, raw := range task.PublicURLs {
			if raw == "" || !contract.ValidInputPublicURL(raw) {
				return nil, contract.ErrUnavailable
			}
			service.referenceURLs = append(service.referenceURLs, raw)
		}
	}
	return service, nil
}

func copyBailianVoice(voice *aigc.Voice) *aigc.Voice {
	if voice == nil {
		return nil
	}
	v := *voice
	v.Account, v.Channel = "", ""
	return &v
}

func (s *ManagedExecutor) Inputs() []contract.TaskInput { return s.inputs }
func (s *ManagedExecutor) RuntimeLimit() time.Duration  { return 15 * time.Minute }
func (s *ManagedExecutor) Close() error {
	var err error
	if s.releaseVoice != nil {
		err = s.releaseVoice()
	}
	if s.releaseClone != nil {
		err = errors.Join(err, s.releaseClone())
	}
	return err
}

func (s *ManagedExecutor) Exchange(ctx context.Context, call contract.Call) ([]byte, error) {
	if err := s.task.Host.Authorize(ctx); err != nil {
		return nil, err
	}
	result, err := s.dispatch(ctx, call)
	if err != nil {
		slog.Debug("plugin.bailian.service.unavailable", "jobId", s.task.JobID, "operation", call.Operation, "errorType", fmt.Sprintf("%T", err))
		return json.Marshal(contract.Reply{Version: contract.Version, ID: call.ID, Error: &contract.Failure{Code: "service_unavailable", Stage: "prepare", Submission: "unknown"}})
	}
	body, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	return json.Marshal(contract.Reply{Version: contract.Version, ID: call.ID, Result: body})
}

func bailianInput(data json.RawMessage, value any) error {
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(value) != nil || d.Decode(new(any)) != io.EOF {
		return contract.ErrUnavailable
	}
	return nil
}

func (s *ManagedExecutor) dispatch(ctx context.Context, call contract.Call) (any, error) {
	empty := struct{}{}
	switch call.Service + "." + call.Operation {
	case "bailian.context":
		return s.contextReply(ctx)
	case "assets.read":
		var input struct {
			ID            string
			Offset, Limit int64
		}
		if bailianInput(call.Input, &input) != nil {
			return nil, contract.ErrUnavailable
		}
		for i, handle := range s.inputs {
			if handle.Asset.ID == input.ID {
				if input.Offset < 0 || input.Offset >= handle.Asset.Bytes || input.Limit < 1 || input.Limit > contract.MaxChunkBytes {
					return nil, contract.ErrUnavailable
				}
				end := min(handle.Asset.Bytes, input.Offset+input.Limit)
				return map[string]any{"data": s.original[i].Data[input.Offset:end], "nextOffset": end, "eof": end == handle.Asset.Bytes}, nil
			}
		}
	case "bailian.write":
		var block contract.BailianBlock
		if bailianInput(call.Input, &block) == nil && len(block.Data) > 0 && len(block.Data) <= contract.BailianBlockBytes &&
			block.Offset == s.body.Len() && s.body.Len()+len(block.Data) <= contract.BailianMaxRequestBytes {
			_, _ = s.body.Write(block.Data)
			return empty, nil
		}
	case "bailian.request":
		var request contract.BailianRequest
		if bailianInput(call.Input, &request) == nil {
			return s.request(ctx, request)
		}
	case "bailian.read":
		var input struct{ Offset int }
		if bailianInput(call.Input, &input) == nil && input.Offset >= 0 && input.Offset < len(s.response) {
			end := min(len(s.response), input.Offset+contract.BailianBlockBytes)
			return contract.BailianBlock{Offset: input.Offset, Data: s.response[input.Offset:end]}, nil
		}
	case "bailian.upload-audio":
		var input struct{ Model string }
		if bailianInput(call.Input, &input) == nil && s.speechPolicy().AcceptsUpload(input.Model) {
			return s.upload(ctx)
		}
	case "bailian.clone-get", "bailian.clone-put":
		var input struct {
			Model string
			Voice *aigc.Voice
		}
		if bailianInput(call.Input, &input) == nil && input.Model == s.model.ID && (call.Operation == "clone-put") == (input.Voice != nil) {
			return s.cloneCache(ctx, input.Voice)
		}
	case "bailian.checkpoint":
		var input struct{ Metadata json.RawMessage }
		if bailianInput(call.Input, &input) == nil && len(input.Metadata) < 64<<10 {
			return empty, s.task.Host.Checkpoint(ctx, input.Metadata)
		}
	case "bailian.stage":
		var item aigc.Media
		if bailianInput(call.Input, &item) == nil && item.Data == nil {
			return s.stage(ctx, item)
		}
	}
	return nil, contract.ErrUnavailable
}

func (s *ManagedExecutor) Complete(ctx context.Context, result contract.TaskCompletion) (aigc.Result, error) {
	out := aigc.Result{Metadata: result.Metadata}
	if len(result.Outputs) == 0 || len(result.Outputs) > s.outputCount {
		return out, contract.ErrUnavailable
	}
	if err := s.task.Host.Authorize(ctx); err != nil {
		return out, err
	}
	if s.model.ID == Qwen4ASR {
		// A transcript is private, structured output. Reconstruct it from the
		// custodian's HTTP receipt; never accept guest-supplied text or media.
		var reply response
		if s.task.OutputKind != "transcript" || !slices.Equal(result.Outputs, []string{TranscriptOutput}) ||
			s.responseStatus < 200 || s.responseStatus >= 300 || json.Unmarshal(s.response, &reply) != nil {
			return aigc.Result{}, contract.ErrUnavailable
		}
		return asrResult(reply, s.generation.Parameters)
	}
	if IsHappyWan(s.model.ID) {
		if len(result.Outputs) != s.outputCount || !slices.Equal(result.Outputs, s.happyWanOutputIDs()) {
			return out, contract.ErrUnavailable
		}
	}
	if IsHappyWan(s.model.ID) || IsKlingV4(s.model.ID) {
		var meta map[string]any
		if json.Unmarshal(result.Metadata, &meta) != nil || meta == nil {
			return out, contract.ErrUnavailable
		}
		meta["usage"] = s.videoUsage
		out.Metadata, _ = json.Marshal(meta)
	}
	for _, id := range result.Outputs {
		item, ok := s.media[id]
		if !ok {
			return aigc.Result{}, contract.ErrUnavailable
		}
		out.Media = append(out.Media, item)
	}
	return out, nil
}

func (s *ManagedExecutor) stage(ctx context.Context, item aigc.Media) (any, error) {
	data := s.body.Bytes()
	defer s.body.Reset()
	kind := s.task.OutputKind
	if s.model.ID == Qwen4ASR {
		return nil, contract.ErrUnavailable
	}
	var err error
	if IsHappyWan(s.model.ID) {
		kind, err = s.happyWanStageKind(item)
	}
	if err != nil || kind == "" || (item.Kind != "" && item.Kind != kind) || len(s.media) >= s.outputCount ||
		(item.URL == "" && len(data) == 0) || (item.URL != "" && (!s.verifiedURLs[item.URL] || len(data) > 0)) ||
		len(data) > contract.BailianMaxResponseBytes {
		return nil, contract.ErrUnavailable
	}
	if s.model.ID == "voice-enrollment-clone" || s.model.ID == "voice-enrollment" {
		params, err := aigc.NormalizeParameters(s.model, s.generation.Parameters)
		if err != nil || item.Voice == nil || !slices.Equal(item.Voice.CompatibleModels, []string{text(params["target_model"])}) ||
			(s.model.ID == "voice-enrollment-clone") != (item.Voice.Kind == "clone") {
			return nil, contract.ErrUnavailable
		}
	} else if s.model.ID == Qwen4TTS && item.Voice != nil && (item.Voice.Kind != "clone" || !slices.Equal(item.Voice.CompatibleModels, []string{Qwen4TTS})) {
		return nil, contract.ErrUnavailable
	}
	if item.Voice != nil {
		expected := s.createdVoice
		if s.clone != nil {
			expected = s.clone.ID
		}
		if expected == "" || item.Voice.ID != expected || item.Voice.Provider != "dashscope" || len(item.Voice.CompatibleModels) != 1 ||
			(item.Voice.Kind != "design" && item.Voice.Kind != "clone") || item.Voice.Account != "" || item.Voice.Channel != "" {
			return nil, contract.ErrUnavailable
		}
	}
	item.Data = data
	item, err = s.task.Host.Stage(ctx, kind, item)
	if err != nil {
		return nil, err
	}
	id := fmt.Sprintf("bailian-result-%d", len(s.media))
	s.media[id] = item
	return map[string]string{"id": id}, nil
}

func (s *ManagedExecutor) request(ctx context.Context, input contract.BailianRequest) (any, error) {
	body := bytes.Clone(s.body.Bytes())
	s.body.Reset()
	mode, uri, err := s.validateRequest(ctx, input, body)
	if err != nil {
		return nil, err
	}
	hash := sha256.New()
	hash.Write([]byte(input.Method + " " + uri + "\x00" + s.secrets["API_KEY"] + "\x00"))
	hash.Write(body)
	auth := contract.ManagedCall{Query: true}
	auth.RequestDigest = hex.EncodeToString(hash.Sum(nil))
	auth.Slot = mode
	auth.Query = mode == ""
	auth.CallID = "bailian-" + mode
	if auth.Query {
		s.queryCount++
		if s.queryCount > 300 {
			return nil, contract.ErrUnavailable
		}
		auth.CallID = fmt.Sprintf("bailian-query-%s-%d", s.task.RecoveryID, s.queryCount)
	}
	if s.task.RecoveryID != "" && !auth.Query {
		status, response, err := s.task.Host.ReadResponse(ctx, auth)
		if err != nil {
			return nil, err
		}
		return s.recordResponse(mode, status, response)
	}
	if s.task.RecoveryID == "" && mode == "create-voice" {
		if s.enrollmentAttempted {
			return nil, contract.ErrUnavailable
		}
		s.enrollmentAttempted = true
		// The API exposes workspace, not the parent account. Serialize enrollments
		// across the installation so distinct keys cannot race for the last slot.
		release, err := s.task.Host.HoldCache(ctx, voiceLockKey("enrollment"))
		if err != nil {
			return nil, err
		}
		defer release()
		if err = s.makeRoom(ctx); err != nil {
			return nil, err
		}
		if err = s.native.waitSubmission(ctx, ManagedUploadModel); err != nil {
			return nil, err
		}
	}
	if s.readyID != "" && auth.Query && input.Path == "/api/v1"+customizationPath {
		var r struct{ Input map[string]any }
		if json.Unmarshal(body, &r) == nil && r.Input["action"] == "query_voice" && r.Input["voice_id"] == s.readyID {
			saved, _ := json.Marshal(map[string]any{"output": map[string]any{"voice_id": s.readyID, "status": "OK", "target_model": s.model.ID}})
			s.readyID = ""
			return s.recordResponse(mode, http.StatusOK, saved)
		}
	}
	if IsHappyWan(s.model.ID) && !auth.Query && len(s.original) > 0 {
		// Bind the receipt to the original private references above. Uploads
		// are preparation and are skipped when observing an existing submit.
		body, err = s.happyWanUploadBody(ctx)
		if err != nil {
			return nil, err
		}
	}
	if IsKlingV4(s.model.ID) && !auth.Query && len(s.original) > 0 {
		request, err := KlingV4Request(s.model, s.generation, s.original, func(index int, _ aigc.Input) (string, error) {
			return s.referenceURLs[index], nil
		})
		if err != nil {
			return nil, err
		}
		body, err = json.Marshal(request)
		if err != nil {
			return nil, err
		}
	}
	req, err := http.NewRequestWithContext(ctx, input.Method, uri, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.GetBody = nil
	req.Header.Set("Authorization", "Bearer "+s.secrets["API_KEY"])
	req.Header.Set("Content-Type", "application/json")
	if s.model.ID == Qwen4ASR {
		req.Header.Set("X-DashScope-SSE", "disable")
	}
	if input.Async {
		req.Header.Set("X-DashScope-Async", "enable")
	}
	if input.Resolve {
		req.Header.Set("X-DashScope-OssResourceResolve", "enable")
	}
	status, response, err := s.task.Host.ExchangeHTTP(ctx, auth, s.native.Client, req, body)
	if err != nil {
		return nil, err
	}
	return s.recordResponse(mode, status, response)
}

func (s *ManagedExecutor) recordResponse(mode string, status int, body []byte) (any, error) {
	s.response = body
	s.responseStatus = status
	var observation struct {
		Usage  json.RawMessage
		Output struct {
			ManagedAudioOutput
			TaskID       string `json:"task_id"`
			TaskStatus   string `json:"task_status"`
			VideoURL     string `json:"video_url"`
			LastFrameURL string `json:"last_frame_url"`
			WatermarkURL string `json:"watermark_video_url"`
			Choices      []struct {
				Message struct{ Content []struct{ Image string } }
			}
		}
	}
	if status >= 200 && status < 300 && json.Unmarshal(body, &observation) == nil {
		if safeBailianTicket.MatchString(observation.Output.TaskID) && (s.env.TaskID == "" || s.env.TaskID == observation.Output.TaskID) {
			s.env.TaskID = observation.Output.TaskID
		}
		if IsKlingV4(s.model.ID) {
			params, err := aigc.NormalizeParameters(s.model, s.generation.Parameters)
			if err != nil {
				return nil, err
			}
			video := observation.Output.VideoURL
			if params["watermark"] == true {
				video = observation.Output.WatermarkURL
			}
			s.noteOutputURL(video)
		} else {
			s.noteOutputURL(observation.Output.VideoURL)
			s.noteOutputURL(observation.Output.Audio.URL)
		}
		if IsHappyWan(s.model.ID) {
			s.happyWanVideo = s.noteOutputURL(observation.Output.VideoURL)
			s.happyWanFrame = s.noteOutputURL(observation.Output.LastFrameURL)
		}
		if IsHappyWan(s.model.ID) || IsKlingV4(s.model.ID) {
			if observation.Output.TaskStatus == "SUCCEEDED" {
				var usage struct {
					Input  *float64 `json:"input_video_duration"`
					Output *float64 `json:"output_video_duration"`
				}
				if json.Unmarshal(observation.Usage, &usage) == nil {
					s.videoUsage, _ = json.Marshal(usage)
				}
			}
		}
		for _, choice := range observation.Output.Choices {
			for _, content := range choice.Message.Content {
				s.noteOutputURL(content.Image)
			}
		}
		if id := observation.Output.CreatedVoice(); id != "" && mode == "create-voice" {
			s.createdVoice = id
		}
	}
	return contract.BailianResponse{Status: status, Bytes: len(body)}, nil
}

func (s *ManagedExecutor) speechPolicy() ManagedSpeech {
	return ManagedSpeech{Model: s.model, Generation: s.generation, Region: s.env.Region, Voice: s.env.Voice, Clone: s.clone, UploadURL: s.uploadURL, Inputs: s.original}
}

func (s *ManagedExecutor) cacheKey() (string, error) {
	if len(s.original) != 1 || s.original[0].Kind != "audio" || s.model.Capability != "speech.generate" {
		return "", contract.ErrUnavailable
	}
	return ManagedCloneKey(s.secrets, s.env.Region, s.task.Owner, s.model.ID, s.original[0].Data), nil
}

func (s *ManagedExecutor) cloneCache(ctx context.Context, created *aigc.Voice) (any, error) {
	key, err := s.cacheKey()
	if err != nil {
		return nil, err
	}
	dir := s.cacheDir()
	file := filepath.Join(dir, key+".json")
	valid := func(v aigc.Voice) bool {
		return v.Provider == "dashscope" && v.Kind == "clone" && voiceID.MatchString(v.ID) &&
			slices.Equal(v.CompatibleModels, []string{s.model.ID}) && v.Account == "" && v.Channel == ""
	}
	if created == nil {
		auth := contract.ManagedCall{Query: true}
		auth.CallID, auth.RequestDigest = "bailian-clone-cache", key
		var result struct {
			Voice *aigc.Voice `json:"voice"`
		}
		if s.task.RecoveryID != "" {
			receipt, err := s.task.Host.ReadReceipt(ctx, auth)
			if err != nil || json.Unmarshal(receipt, &result) != nil || (result.Voice != nil && !valid(*result.Voice)) {
				return nil, contract.ErrUnconfirmed
			}
			s.clone = result.Voice
			return result, nil
		}
		if s.releaseClone != nil {
			return nil, contract.ErrUnavailable
		}
		s.releaseClone, err = s.task.Host.HoldCache(ctx, key)
		if err != nil {
			return nil, err
		}
		data, err := os.ReadFile(file)
		if !errors.Is(err, os.ErrNotExist) {
			var old aigc.Voice
			if err != nil || len(data) > 16<<10 || json.Unmarshal(data, &old) != nil || !valid(old) {
				return nil, contract.ErrUnavailable
			}
			missing, err := s.pin(ctx, old.ID)
			if err != nil {
				return nil, err
			}
			if !missing {
				result.Voice = &old
			}
		}
		if err = s.task.Host.Claim(ctx, auth); err != nil {
			return nil, err
		}
		record, _ := json.Marshal(result)
		if err = s.task.Host.Finish(ctx, auth, record); err != nil {
			return nil, err
		}
		s.clone = result.Voice
		return result, nil
	}
	if !valid(*created) || created.ID != s.createdVoice || s.clone != nil {
		return nil, contract.ErrUnavailable
	}
	if s.task.RecoveryID != "" {
		s.clone = created
		return struct{}{}, nil
	}
	if s.releaseClone == nil {
		return nil, contract.ErrUnavailable
	}
	if h, ok := s.task.Host.(voiceHost); ok {
		s.releaseVoice, err = h.HoldVoice(ctx, voiceLockKey(created.ID), false)
		if err != nil || s.releaseVoice == nil {
			return nil, contract.ErrUnavailable
		}
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	temporary, err := os.CreateTemp(dir, ".voice-")
	if err != nil {
		return nil, err
	}
	defer os.Remove(temporary.Name())
	err = json.NewEncoder(temporary).Encode(created)
	if closeErr := temporary.Close(); err != nil || closeErr != nil {
		return nil, errors.Join(err, closeErr)
	}
	if err = os.Rename(temporary.Name(), file); err != nil {
		return nil, err
	}
	s.clone = created
	return struct{}{}, nil
}

func (s *ManagedExecutor) upload(ctx context.Context) (any, error) {
	if len(s.original) != 1 || s.original[0].Kind != "audio" || s.uploadURL != "" ||
		!s.speechPolicy().AcceptsUpload(ManagedUploadModel) {
		return nil, contract.ErrUnavailable
	}
	auth := contract.ManagedCall{Query: true}
	auth.Slot, auth.CallID, auth.Query = "upload", "bailian-upload", false
	hash := sha256.New()
	hash.Write([]byte(s.env.Endpoint + "\x00" + s.secrets["API_KEY"] + "\x00"))
	hash.Write(s.original[0].Data)
	auth.RequestDigest = hex.EncodeToString(hash.Sum(nil))
	if s.task.RecoveryID != "" {
		receipt, err := s.task.Host.ReadReceipt(ctx, auth)
		var saved struct{ Object string }
		if err != nil || json.Unmarshal(receipt, &saved) != nil || !ValidManagedUpload(saved.Object) {
			return nil, contract.ErrUnconfirmed
		}
		s.uploadURL = saved.Object
		return saved, nil
	}
	if err := s.task.Host.Claim(ctx, auth); err != nil {
		return nil, err
	}
	value, err := s.native.UploadReference(ctx, s.secrets, ManagedUploadModel, s.original[0].Data)
	if err != nil {
		return nil, err
	}
	s.uploadURL = value
	body, _ := json.Marshal(map[string]string{"object": value})
	persist, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer stop()
	if err = s.task.Host.Finish(persist, auth, body); err != nil {
		return nil, err
	}
	return map[string]string{"object": value}, nil
}

// contextReply preserves the original bound voice and region for observation
// even when the current canvas or active provider version has changed.
func (s *ManagedExecutor) contextReply(ctx context.Context) (any, error) {
	visible := s.env
	visible.Endpoint = ""
	sum := sha256.Sum256([]byte(strings.Join([]string{s.task.JobID, s.env.Endpoint, s.secrets["API_KEY"]}, "\x00")))
	auth := contract.ManagedCall{Query: true}
	auth.CallID, auth.RequestDigest = "bailian-context", hex.EncodeToString(sum[:])
	if s.task.RecoveryID != "" {
		receipt, err := s.task.Host.ReadReceipt(ctx, auth)
		if err != nil || json.Unmarshal(receipt, &visible) != nil || visible.Region != s.env.Region || visible.Endpoint != "" {
			return nil, contract.ErrUnconfirmed
		}
		s.env.Voice = visible.Voice
		return visible, nil
	}
	if err := s.task.Host.Claim(ctx, auth); err != nil {
		return nil, err
	}
	if err := s.prepareVoice(ctx); err != nil {
		return nil, err
	}
	visible.Voice = s.env.Voice
	serialized, _ := json.Marshal(visible)
	if err := s.task.Host.Finish(ctx, auth, serialized); err != nil {
		return nil, err
	}
	return visible, nil
}

func (s *ManagedExecutor) noteOutputURL(raw string) string {
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Hostname() == "" {
		return ""
	}
	if u.Scheme == "http" && strings.HasSuffix(u.Hostname(), ".aliyuncs.com") {
		u.Scheme = "https"
	}
	if u.Scheme == "https" {
		value := u.String()
		s.verifiedURLs[value] = true
		return value
	}
	return ""
}
