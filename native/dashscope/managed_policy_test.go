package dashscope

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

const bailianSpeechPath = "/api/v1" + speechPath
const bailianVoicePath = "/api/v1" + customizationPath

func TestBailianSpeechBoundCalls(t *testing.T) {
	const region = "ap-southeast-1"
	const guest = contract.BailianBridgeWorkspace + "." + region + ".maas.aliyuncs.com"
	const origin = "https://fixture." + region + ".maas.aliyuncs.com"
	const target = "qwen-audio-3.1-tts-flash"
	t.Setenv("DASHSCOPE_REGION", region)
	native := New()
	makeService := func(id string) *ManagedExecutor {
		t.Helper()
		for _, model := range native.Manifest().Models {
			if model.ID == id {
				return &ManagedExecutor{env: contract.BailianExecutionContext{Region: region, Endpoint: origin + "/api/v1"},
					model: model, generation: aigc.Generation{Model: id, Capability: model.Capability, Prompt: "处理{{Image 1}}"}}
			}
		}
		t.Fatalf("missing synthetic model %s", id)
		return nil
	}
	s := makeService(target)
	in := contract.BailianRequest{Method: http.MethodPost, Host: guest, Path: bailianSpeechPath}
	check := func(body, slot, expected string) {
		t.Helper()
		got, uri, err := s.validateRequest(t.Context(), in, []byte(body))
		if expected == "" {
			if err == nil {
				t.Fatalf("unauthorized request accepted as %q", got)
			}
			return
		}
		if err != nil || got != slot || uri != expected {
			t.Fatalf("wanted %q @ %s, got %q @ %s (%v)", slot, expected, got, uri, err)
		}
	}
	s.original = []aigc.Input{{Kind: "audio", Data: []byte("fixture")}}
	speech := `{"model":"qwen-audio-3.1-tts-flash","input":{"text":"处理图1","voice":"fixture-id","sample_rate":24000,"format":"wav"},"parameters":{}}`
	check(speech, "", "")
	in.Path = bailianVoicePath
	in.Resolve = true
	clone := `{"model":"voice-enrollment","input":{"action":"create_voice","target_model":"qwen-audio-3.1-tts-flash","prefix":"cvf16d05ec","url":"oss://fixture/sample"},"parameters":{}}`
	check(clone, "", "")
	s.uploadURL = "oss://fixture/sample"
	check(clone, "create-voice", origin+in.Path)
	check(strings.Replace(clone, "sample", "other", 1), "", "")
	check(strings.Replace(clone, target, "other", 1), "", "")
	in.Resolve = false
	check(clone, "", "")
	if _, err := s.recordResponse("create-voice", http.StatusOK, []byte(`{"output":{"voice_id":"fixture-id","voice":"old-id"}}`)); err != nil || s.createdVoice != "fixture-id" {
		t.Fatal("voice id receipt lost", err)
	}
	s.clone = &aigc.Voice{ID: s.createdVoice, Kind: "clone", CompatibleModels: []string{target}}
	query := `{"model":"voice-enrollment","input":{"action":"query_voice","voice_id":"fixture-id"}}`
	check(query, "", origin+in.Path)
	check(strings.Replace(query, "fixture-id", "foreign", 1), "", "")
	in.Path = bailianSpeechPath
	check(speech, "submit", origin+in.Path)
	for _, bad := range []string{strings.Replace(speech, "fixture-id", "foreign", 1), strings.Replace(speech, "处理", "改写", 1), strings.Replace(speech, "24000", "48000", 1), speech + "{}"} {
		check(bad, "", "")
	}
	in.Host = "dashscope-intl.aliyuncs.com"
	check(speech, "", "")
	s = makeService("qwen3-tts-flash")
	in.Path = bailianImagePath
	legacy := `{"model":"qwen3-tts-flash","input":{"text":"处理图1","voice":"Cherry","language_type":"Auto"},"parameters":{}}`
	check(legacy, "submit", "https://dashscope-intl.aliyuncs.com"+in.Path)
	in.Host = "dashscope.aliyuncs.com"
	check(legacy, "", "")
	in.Host = guest
	s = makeService("voice-enrollment")
	in.Path = bailianVoicePath
	params, err := aigc.NormalizeParameters(s.model, nil)
	if err != nil {
		t.Fatal(err)
	}
	design, _ := json.Marshal(map[string]any{"model": s.model.ID, "input": map[string]any{"action": "create_voice", "prefix": params["prefix"], "voice_prompt": "处理图1", "target_model": params["target_model"], "preview_text": params["preview_text"], "language_hints": []string{"zh"}}, "parameters": map[string]any{"sample_rate": 24000, "response_format": "wav"}})
	check(string(design), "create-voice", origin+in.Path)
	check(strings.Replace(string(design), "24000", "8000", 1), "", "")
	check(strings.Replace(string(design), `"prefix":`, `"url":"extra","prefix":`, 1), "", "")
	check(strings.Replace(string(design), "处理", "改写", 1), "", "")
}

func TestBailianSpeechCacheRetainsOriginalReceiptIdentity(t *testing.T) {
	secrets := map[string]string{"API_KEY": "fixture-token", "WORKSPACE_ID": "work-a"}
	sample := []byte("fixture-only")
	digest := sha256.Sum256(sample)
	sum := sha256.Sum256([]byte(strings.Join([]string{"fixture-token", "work-a", "region", "owner", "target", hex.EncodeToString(digest[:])}, "\x00")))
	original := hex.EncodeToString(sum[:])
	key := func() string { return ManagedCloneKey(secrets, "region", "owner", "target", sample) }
	if key() != original || ManagedCloneKey(secrets, "region", "other", "target", sample) == original {
		t.Fatal("cache identity changed or lost user binding")
	}
	secrets["WORKSPACE_ID"] = "work-b"
	if key() == original {
		t.Fatal("workspace not bound")
	}
	secrets["WORKSPACE_ID"] = "work-a"
	secrets["API_KEY"] = "rotated"
	if key() == original {
		t.Fatal("account not bound")
	}
}
