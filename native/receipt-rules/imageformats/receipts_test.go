package imageformats

import (
	"encoding/json"
	"testing"
)

func TestPresetReceiptRequiresExactResolutionAndRatio(t *testing.T) {
	const payload = `{"model":"gpt-image-2","size":"1360x768","parameters":{"custom_resolution":false,"aspect_ratio":"16:9","resolution_tier":"1k"}}`
	if !MatchesPreset(payload, "16:9", 1360, 768) || MatchesPreset(payload, "16:9", 1359, 768) || MatchesPreset(payload, "1:1", 1360, 768) {
		t.Fatal("incorrect preset evidence")
	}
	params := map[string]any{"resolution_tier": "1k", "aspect_ratio": "16:9"}
	if EffectiveSize(Provider, "gpt-image-2", params, "auto") != "1360x768" || EffectiveSize("other", "gpt-image-2", params, "auto") != "auto" {
		t.Fatal("changed provider scoping")
	}
	params["custom_resolution"] = true
	if EffectiveSize(Provider, "gpt-image-2", params, "auto") != "auto" {
		t.Fatal("overrode custom size")
	}
}

func TestSVGReceiptRejectsMissingOrMismatchedTokens(t *testing.T) {
	const payload = `{"model":"gpt-example","input_tokens":1,"output_tokens":2,"reasoning_tokens":1,"total_tokens":3}`
	var receipt SVGUsage
	if json.Unmarshal([]byte(payload), &receipt) != nil || !receipt.Valid() {
		t.Fatal("valid author rejected")
	}
	*receipt.Total = 4
	if receipt.Valid() {
		t.Fatal("wrong total accepted")
	}
	*receipt.Total = 3
	receipt.Input = nil
	if receipt.Valid() {
		t.Fatal("missing input accepted")
	}
}
