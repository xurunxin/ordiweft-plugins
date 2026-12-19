package fishaudio

import (
	"encoding/base64"
	"encoding/json"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/fishspeech"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"github.com/tinylib/msgp/msgp"
)

// SupportsWire checks the exact admitted operation and original ordered inputs.
func SupportsWire(provider, model, operation string, inputs []contract.RequestInput) bool {
	if !fishspeech.HasScript(provider, model) {
		return false
	}
	switch operation {
	case "speech":
		return len(inputs) == 0
	case "zero-shot":
		return len(inputs) == 1 && inputs[0].Kind == "audio"
	}
	return false
}

func DesignModelHeader(provider, origin, model string) string {
	if provider == fishspeech.Provider && origin == "https://api.fish.audio" && model == "voice-design-1" {
		return model
	}
	return ""
}

// WireBody operates on the canonical host-validated mapping immediately before
// dispatch. Original receipts retain the canonical input, with the codec
// choice covered by the stored connection policy digest.
func WireBody(approved []byte) ([]byte, string, error) {
	var body map[string]any
	if json.Unmarshal(approved, &body) != nil || body == nil {
		return nil, "", contract.ErrUnavailable
	}
	captured, _ := body["captured_voices"].([]any)
	speakers, _ := body["speakers"].([]any)
	manual, _ := body["voice_id"].(string)
	delete(body, "captured_voices")
	delete(body, "speakers")
	delete(body, "voice_id")
	if original, exists := body["references"]; exists {
		references, ok := original.([]any)
		if !ok || len(references) != 1 {
			return nil, "", contract.ErrUnavailable
		}
		ref, ok := references[0].(map[string]any)
		if !ok {
			return nil, "", contract.ErrUnavailable
		}
		encoded, ok := ref["audio"].(string)
		if !ok || len(encoded) > base64.StdEncoding.EncodedLen(40<<20) {
			return nil, "", contract.ErrUnavailable
		}
		audio, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil || len(audio) == 0 || len(audio) > 40<<20 {
			return nil, "", contract.ErrUnavailable
		}
		ref["audio"] = audio
		for _, field := range []string{"chunk_length", "mp3_bitrate"} {
			if value, ok := body[field].(float64); ok {
				if value != float64(int(value)) {
					return nil, "", contract.ErrUnavailable
				}
				body[field] = int(value)
			}
		}
		wire, err := msgp.AppendIntf(nil, body)
		return wire, "application/msgpack", err
	}
	ids := make([]string, 0, len(captured)+len(speakers))
	if len(captured) > 0 {
		for _, entry := range captured {
			voice, ok := entry.(map[string]any)
			id, _ := voice["id"].(string)
			if !ok || voice["provider"] != fishspeech.Provider || !ValidVoiceID(id) {
				return nil, "", contract.ErrUnavailable
			}
			ids = append(ids, id)
		}
	} else if len(speakers) > 0 {
		for _, entry := range speakers {
			id, _ := entry.(string)
			if !ValidVoiceID(id) {
				return nil, "", contract.ErrUnavailable
			}
			ids = append(ids, id)
		}
	} else if id := strings.TrimSpace(manual); id != "" {
		if !ValidVoiceID(id) {
			return nil, "", contract.ErrUnavailable
		}
		ids = append(ids, id)
	}
	switch len(ids) {
	case 0:
	case 1:
		body["reference_id"] = ids[0]
	default:
		if len(ids) > 16 {
			return nil, "", contract.ErrUnavailable
		}
		body["reference_id"] = ids
	}
	wire, err := json.Marshal(body)
	return wire, "application/json", err
}
