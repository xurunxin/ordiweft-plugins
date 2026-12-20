package gptimage

import (
	"encoding/json"
	"testing"
)

const usageJSON = `{"input_tokens":100,"output_tokens":200,"input_tokens_details":{"text_tokens":60,"image_tokens":40}}`

func TestPricingSeparatesActualTextAndImageUsage(t *testing.T) {
	for _, tc := range []struct {
		model string
		want  int64
	}{{"gpt-image-2.5-flare", 6620}, {"gpt-image-2", 6620}, {"gpt-image-1.5", 7020}, {"chatgpt-image-latest", 7020}, {"gpt-image-1-mini", 1820}} {
		got := CostMicros(tc.model, json.RawMessage(usageJSON))
		if got == nil || *got != tc.want {
			t.Fatal(tc, got)
		}
	}
	for _, raw := range []string{`{}`, `{"input_tokens":100,"output_tokens":200}`, `{"input_tokens":101,"output_tokens":200,"input_tokens_details":{"text_tokens":60,"image_tokens":40}}`} {
		if CostMicros("gpt-image-2", json.RawMessage(raw)) != nil {
			t.Fatal("incomplete usage priced", raw)
		}
	}
	if CostMicros("unknown-model", json.RawMessage(usageJSON)) != nil {
		t.Fatal("unknown model silently priced")
	}
}
