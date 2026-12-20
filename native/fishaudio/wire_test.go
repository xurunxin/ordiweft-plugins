package fishaudio

import (
	"bytes"
	"encoding/json"
	"testing"

	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"github.com/tinylib/msgp/msgp"
)

func TestFishAudioWireIsScopedToOriginalOperation(t *testing.T) {
	audio := []contract.RequestInput{{Kind: "audio"}}
	if !SupportsWire(Provider, "drama-3", "speech", nil) || !SupportsWire(Provider, "s2.1-pro-free", "zero-shot", audio) {
		t.Fatal("lost declared speech operation")
	}
	if SupportsWire("other", "drama-3", "speech", nil) || SupportsWire(Provider, "voice-design-1", "speech", nil) ||
		SupportsWire(Provider, "drama-3", "speech", audio) || SupportsWire(Provider, "drama-3", "zero-shot", nil) ||
		SupportsWire(Provider, "drama-3", "zero-shot", []contract.RequestInput{{Kind: "image"}}) || SupportsWire(Provider, "drama-3", "other", nil) {
		t.Fatal("broadened speech operation")
	}
	if DesignModelHeader(Provider, "https://api.fish.audio", "voice-design-1") != "voice-design-1" ||
		DesignModelHeader(Provider, "https://api.fish.audio.example", "voice-design-1") != "" ||
		DesignModelHeader("other", "https://api.fish.audio", "voice-design-1") != "" {
		t.Fatal("model header origin changed")
	}
}

func TestFishAudioWireUsesOriginalVoiceOrderAndBinarySamples(t *testing.T) {
	captured := []byte(`{"text":"Original","voice_id":"unused","speakers":["unused"],"captured_voices":[{"id":"first","provider":"fish-audio"},{"id":"second","provider":"fish-audio"}]}`)
	wire, kind, err := WireBody(captured)
	var body struct {
		Voices []string `json:"reference_id"`
	}
	if err != nil || kind != "application/json" || json.Unmarshal(wire, &body) != nil ||
		len(body.Voices) != 2 || body.Voices[0] != "first" || body.Voices[1] != "second" || bytes.Contains(wire, []byte("unused")) {
		t.Fatalf("voice order or scope changed: %s %v", wire, err)
	}
	zeroShot := []byte(`{"text":"Original","voice_id":"unused","chunk_length":200,"references":[{"audio":"AAECAw==","text":"Sample"}]}`)
	wire, kind, err = WireBody(zeroShot)
	decoded, rest, decodeErr := msgp.ReadIntfBytes(wire)
	if err != nil || kind != "application/msgpack" || decodeErr != nil || len(rest) != 0 {
		t.Fatalf("zero-shot message pack: %q %v %v", kind, err, decodeErr)
	}
	value := decoded.(map[string]any)
	audio := value["references"].([]any)[0].(map[string]any)["audio"].([]byte)
	_, floatEncoding := value["chunk_length"].(float64)
	if !bytes.Equal(audio, []byte{0, 1, 2, 3}) || value["reference_id"] != nil || floatEncoding {
		t.Fatalf("zero-shot fields changed type or included draft voice: %+v", value)
	}
}
