package dashscope

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func (s *ManagedExecutor) validateRequest(ctx context.Context, in contract.BailianRequest, body []byte) (slot, uri string, err error) {
	deny := func() (string, string, error) { return "", "", contract.ErrUnavailable }
	guest := contract.BailianBridgeWorkspace + "." + s.env.Region + ".maas.aliyuncs.com"
	origin := strings.TrimSuffix(s.env.Endpoint, "/api/v1")
	if s.model.Capability == "speech.generate" || s.model.Capability == "voice.design" {
		slot, uri, valid := s.speechPolicy().Authorize(in, body, guest, origin)
		if !valid {
			return deny()
		}
		return slot, uri, nil
	}
	if in.Host != guest {
		return deny()
	}
	switch in.Method {
	case http.MethodGet:
		if in.Async || in.Resolve || len(body) != 0 || in.Host != guest || s.env.TaskID == "" ||
			in.Path != "/api/v1/tasks/"+s.env.TaskID {
			return deny()
		}
		return "", origin + in.Path, nil
	case http.MethodPost:
	default:
		return deny()
	}
	var request struct {
		Model      string         `json:"model"`
		Input      map[string]any `json:"input"`
		Parameters map[string]any `json:"parameters"`
	}
	if s.model.ID == Qwen4ASR {
		if in.Path != bailianImagePath || in.Async || in.Resolve || s.model.Capability != "speech.transcribe" || modelPricing(Qwen4ASR, s.env.Region) == nil {
			return deny()
		}
		params, err := aigc.NormalizeParameters(s.model, s.generation.Parameters)
		if err != nil {
			return deny()
		}
		expected, err := asrRequest(params, s.original)
		if err != nil {
			return deny()
		}
		want, err := json.Marshal(expected)
		if err != nil || !bytes.Equal(body, want) {
			return deny()
		}
		return "submit", origin + in.Path, nil
	}
	if IsHappyWan(s.model.ID) {
		if in.Path != bailianVideoPath || !in.Async || in.Resolve != (len(s.original) > 0) {
			return deny()
		}
		expected, err := HappyWanRequest(s.model, s.generation, s.original, func(index int, _ aigc.Input) (string, error) {
			return HappyWanBoundReference(index), nil
		})
		if err != nil {
			return deny()
		}
		want, err := json.Marshal(expected)
		if err != nil || !bytes.Equal(want, body) {
			return deny()
		}
		return "submit", origin + in.Path, nil
	}
	if IsKlingV4(s.model.ID) {
		if in.Path != bailianVideoPath || !in.Async || in.Resolve || s.env.Region != "cn-beijing" {
			return deny()
		}
		expected, err := KlingV4Request(s.model, s.generation, s.original, func(index int, _ aigc.Input) (string, error) {
			return KlingV4BoundReference(index), nil
		})
		want, marshalErr := json.Marshal(expected)
		if err != nil || marshalErr != nil || !bytes.Equal(want, body) {
			return deny()
		}
		return "submit", origin + in.Path, nil
	}
	if bailianInput(body, &request) != nil || request.Input == nil || in.Async != (in.Path == bailianVideoPath) ||
		in.Resolve != (s.uploadURL != "" && request.Input["url"] == s.uploadURL) {
		return deny()
	}
	switch in.Path {
	case bailianImagePath:
		if request.Model != s.model.ID || s.model.Capability != "image.generate" {
			return deny()
		}
		if !s.checkCostFields(request.Parameters) || !s.checkVisualInputs(request.Input) {
			return deny()
		}
	case bailianVideoPath:
		if request.Model != s.model.ID || s.model.Capability != "video.generate" || !s.checkCostFields(request.Parameters) || !s.checkVisualInputs(request.Input) {
			return deny()
		}
	default:
		return deny()
	}
	return "submit", origin + in.Path, nil
}

func (s *ManagedExecutor) checkCostFields(sent map[string]any) bool {
	fixed, err := aigc.NormalizeParameters(s.model, s.generation.Parameters)
	if err != nil {
		return false
	}
	for key, value := range sent {
		expected, known := fixed[key]
		if !known || !equalBailianField(expected, value) {
			return false
		}
	}
	for _, key := range []string{"n", "size", "duration", "resolution", "enable_sequential", "generate_audio", "audio", "watermark"} {
		expected, known := fixed[key]
		if !known || key == "size" && expected == "auto" {
			continue
		}
		if !equalBailianField(expected, sent[key]) {
			return false
		}
	}
	return true
}

func equalBailianField(left, right any) bool {
	a, leftErr := json.Marshal(left)
	b, rightErr := json.Marshal(right)
	return leftErr == nil && rightErr == nil && slices.Equal(a, b)
}

func (s *ManagedExecutor) checkVisualInputs(input map[string]any) bool {
	prompt := bailianImageMarker.ReplaceAllString(s.generation.Prompt, "图${1}")
	if s.model.Capability == "video.generate" {
		media, ok := input["media"].([]any)
		if input["prompt"] != prompt || len(input) > 2 || (!ok && len(s.original) > 0) || len(media) != len(s.original) {
			return false
		}
		params, err := aigc.NormalizeParameters(s.model, s.generation.Parameters)
		if err != nil {
			return false
		}
		for i, encoded := range media {
			ref, ok := encoded.(map[string]any)
			kind := "reference_image"
			if params["input_mode"] == "first_frame" || params["input_mode"] == "first_last_frame" {
				kind = "first_frame"
				if i == 1 {
					kind = "last_frame"
				}
			}
			if !ok || len(ref) != 2 || ref["type"] != kind || !bailianInlineImage(ref["url"], s.original[i].Data) {
				return false
			}
		}
		return true
	}
	messages, ok := input["messages"].([]any)
	if !ok || len(messages) != 1 || len(input) != 1 {
		return false
	}
	message, ok := messages[0].(map[string]any)
	if !ok || len(message) != 2 || message["role"] != "user" {
		return false
	}
	content, ok := message["content"].([]any)
	if !ok || len(content) != len(s.original)+1 {
		return false
	}
	for i, raw := range content {
		item, ok := raw.(map[string]any)
		if !ok || len(item) != 1 {
			return false
		}
		if i == len(s.original) {
			return item["text"] == prompt
		}
		if !bailianInlineImage(item["image"], s.original[i].Data) {
			return false
		}
	}
	return false
}

var bailianImageMarker = regexp.MustCompile(`\{\{Image ([0-9]+)\}\}`)

func bailianInlineImage(raw any, expected []byte) bool {
	value, ok := raw.(string)
	if !ok || len(expected) == 0 || len(expected) > 20<<20 {
		return false
	}
	mime := http.DetectContentType(expected)
	encoded, ok := strings.CutPrefix(value, "data:"+mime+";base64,")
	if !ok || len(encoded) != base64.StdEncoding.EncodedLen(len(expected)) {
		return false
	}
	index := 0
	reader := base64.NewDecoder(base64.StdEncoding.Strict(), strings.NewReader(encoded))
	var chunk [4096]byte
	for {
		n, err := reader.Read(chunk[:])
		if index+n > len(expected) || !bytes.Equal(chunk[:n], expected[index:index+n]) {
			return false
		}
		index += n
		if err == io.EOF {
			return index == len(expected)
		}
		if err != nil {
			return false
		}
	}
}
