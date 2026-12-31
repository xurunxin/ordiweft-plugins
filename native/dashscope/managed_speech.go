package dashscope

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

// ManagedSpeech binds a sandbox request to the trusted original task. Only
// the native adapter sees the job inputs. No authority comes from the guest.
type ManagedSpeech struct {
	Model        aigc.Model
	Generation   aigc.Generation
	Region       string
	Voice, Clone *aigc.Voice
	UploadURL    string
	Inputs       []aigc.Input
}

type ManagedAudioOutput struct {
	Voice   string
	VoiceID string `json:"voice_id"`
	Audio   struct{ URL string }
}

func (out ManagedAudioOutput) CreatedVoice() string {
	if out.VoiceID != "" {
		return out.VoiceID
	}
	return out.Voice
}

const ManagedUploadModel = "voice-enrollment"
const ManagedCacheDir = "dashscope-voice-cache"

func ValidManagedUpload(value string) bool { return strings.HasPrefix(value, "oss://") }

func (s ManagedSpeech) AcceptsUpload(model string) bool {
	if s.Model.ID == Qwen4TTS || s.Generation.Parameters["target_model"] == Qwen4TTS {
		return false
	}
	return model == ManagedUploadModel && (s.Model.ID == "voice-enrollment-clone" || s.Model.Capability == "speech.generate" && strings.HasPrefix(s.Model.ID, "qwen-audio-"))
}

func ManagedCloneKey(secrets map[string]string, region, owner, model string, sample []byte) string {
	digest := sha256.Sum256(sample)
	return cloneKeyFromDigest(secrets, region, owner, model, hex.EncodeToString(digest[:]))
}

func cloneKeyFromDigest(secrets map[string]string, region, owner, model, digest string) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{secrets["API_KEY"], secrets["WORKSPACE_ID"], region, owner, model, digest}, "\x00")))
	return hex.EncodeToString(sum[:])
}

// ApplyManagedVoiceProfile preserves the original descriptor check for older releases.
func ApplyManagedVoiceProfile(version string, model aigc.Model, expected, regional *aigc.Model) {
	switch expected.ID {
	case "qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus":
		// Published 1.0/1.1 packages already implement audio enrollment. Keep
		// their immutable descriptors usable while exposing that capability.
		if version == "1.0.0" || version == "1.1.0" {
			if model.VoiceCloneInput == "" {
				expected.VoiceCloneInput = ""
			}
			regional.VoiceCloneInput = "speaker"
		}
	}
}

const speechPath = "/services/audio/tts/SpeechSynthesizer"

func speechRequest(g aigc.Generation, params map[string]any, voice *aigc.Voice) (string, map[string]any) {
	path := multimodalPath
	input := map[string]any{"text": g.Prompt, "voice": params["voice"], "language_type": params["language_type"]}
	if voice != nil {
		input["voice"] = voice.ID
	}
	if strings.HasPrefix(g.Model, "qwen-audio-") {
		path = speechPath
		input = map[string]any{"text": g.Prompt, "voice": input["voice"], "format": "wav", "sample_rate": 24000}
		if g.Model == Qwen4TTS {
			for _, k := range []string{"duration", "speech_mode"} {
				if v, ok := params[k]; ok {
					input[k] = v
				}
			}
		}
		if v, ok := params["instruction"]; ok {
			input["instruction"] = v
		}
	}

	return path, input
}

// Authorize validates a process call against the task, including the resolved
// voice, reference and fixed regional route. The original bytes are retained
// by the custodian for the versioned receipt digest.
func (s ManagedSpeech) Authorize(in contract.BailianRequest, body []byte, guest, origin string) (slot, uri string, ok bool) {
	if in.Method != http.MethodPost || in.Async || s.Generation.Model != s.Model.ID || s.Generation.Capability != s.Model.Capability {
		return "", "", false
	}
	if in.Host != guest {
		legacy := (&Plugin{region: s.Region}).qwenBase("")
		if legacy == "" || s.Model.ID != "qwen3-tts-flash" || in.Path != "/api/v1"+multimodalPath ||
			"https://"+in.Host+"/api/v1" != legacy {
			return "", "", false
		}
		origin = strings.TrimSuffix(legacy, "/api/v1")
	}
	var request struct {
		Model             string
		Input, Parameters map[string]any
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&request) != nil || decoder.Decode(new(any)) != io.EOF || request.Input == nil {
		return "", "", false
	}
	params, err := aigc.NormalizeParameters(s.Model, s.Generation.Parameters)
	if err != nil {
		return "", "", false
	}
	g := s.Generation
	g.Prompt = imageMarker.ReplaceAllString(g.Prompt, "图${1}")
	voice := s.Voice
	if s.Clone != nil {
		voice = s.Clone
	}
	if in.Path == "/api/v1"+customizationPath {
		if request.Model != ManagedUploadModel {
			return "", "", false
		}
		switch request.Input["action"] {
		case "query_voice":
			if in.Resolve || voice == nil || voice.Kind == "official" || voice.ID == "" || request.Input["voice_id"] != voice.ID ||
				len(request.Input) != 2 || len(request.Parameters) != 0 || !strings.HasPrefix(g.Model, "qwen-audio-") {
				return "", "", false
			}
			return "", origin + in.Path, true
		case "create_voice":
			if g.Model == Qwen4TTS || g.Model == "voice-enrollment-clone" && params["target_model"] == Qwen4TTS {
				if in.Resolve || len(s.Inputs) != 1 || s.Inputs[0].Kind != "audio" || modelPricing(Qwen4TTS, s.Region) == nil {
					return "", "", false
				}
				prefix := text(params["prefix"])
				if g.Model == Qwen4TTS {
					digest := sha256.Sum256(s.Inputs[0].Data)
					prefix = "cv" + hex.EncodeToString(digest[:4])
				}
				expected, err := qwen4CloneInput(s.Inputs[0].Data, prefix)
				want, marshalErr := json.Marshal(map[string]any{"model": ManagedUploadModel, "input": expected, "parameters": map[string]any{}})
				if err != nil || marshalErr != nil || !bytes.Equal(body, want) {
					return "", "", false
				}
			} else if g.Model == ManagedUploadModel {
				hints, ok := request.Input["language_hints"].([]any)
				if in.Resolve || len(request.Input) != 6 || request.Input["prefix"] != params["prefix"] || !ok || len(hints) != 1 || hints[0] != params["language"] ||
					len(request.Parameters) != 2 || request.Parameters["sample_rate"] != float64(24000) || request.Parameters["response_format"] != "wav" ||
					request.Input["target_model"] != params["target_model"] || request.Input["voice_prompt"] != g.Prompt || request.Input["preview_text"] != params["preview_text"] {
					return "", "", false
				}
			} else {
				if !s.AcceptsUpload(request.Model) || !in.Resolve || !ValidManagedUpload(s.UploadURL) || request.Input["url"] != s.UploadURL ||
					len(s.Inputs) != 1 || s.Inputs[0].Kind != "audio" {
					return "", "", false
				}
				target := params["target_model"]
				if g.Capability == "speech.generate" {
					target = g.Model
				}
				prefix := params["prefix"]
				if g.Capability == "speech.generate" {
					digest := sha256.Sum256(s.Inputs[0].Data)
					prefix = "cv" + hex.EncodeToString(digest[:4])
				}
				if target == nil || request.Input["target_model"] != target || len(request.Input) != 4 || request.Input["prefix"] != prefix || len(request.Parameters) != 0 {
					return "", "", false
				}
			}
			return "create-voice", origin + in.Path, true
		}
		return "", "", false
	}
	if g.Capability != "speech.generate" || request.Model != g.Model || in.Resolve || len(request.Parameters) != 0 ||
		(g.Model != "qwen3-tts-flash" && !strings.HasPrefix(g.Model, "qwen-audio-")) ||
		(len(s.Inputs) > 0 && s.Clone == nil) {
		return "", "", false
	}
	path, expected := speechRequest(g, params, voice)
	want, err := json.Marshal(expected)
	got, decodeErr := json.Marshal(request.Input)
	if in.Path != "/api/v1"+path || err != nil || decodeErr != nil || !bytes.Equal(want, got) {
		return "", "", false
	}
	return "submit", origin + in.Path, true
}
