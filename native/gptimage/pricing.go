// Package gptimage calculates host-side estimates and reads provider usage receipts.
package gptimage

import (
	"encoding/json"
	"math"
)

// Usage is the Images API usage contract. Pointers preserve missing metrics.
type Usage struct {
	InputTokens  *int64 `json:"input_tokens"`
	OutputTokens *int64 `json:"output_tokens"`
	InputDetails struct {
		Text  *int64 `json:"text_tokens"`
		Image *int64 `json:"image_tokens"`
	} `json:"input_tokens_details"`
}

// CostMicros estimates standard USD list cost from actual usage, never requested
// size or n. Direct Images API calls do not receive Responses-only cache discounts.
// Sources: official model pricing pages, checked 2026-11-05.
func CostMicros(model string, raw json.RawMessage, formats ...string) *int64 {
	// SVG includes a separately billed authoring model; Images usage alone
	// cannot establish its complete cost without a documented breakdown.
	if len(formats) > 0 && formats[0] == "svg" {
		return nil
	}
	var u Usage
	if json.Unmarshal(raw, &u) != nil || u.InputTokens == nil || u.OutputTokens == nil || u.InputDetails.Text == nil || u.InputDetails.Image == nil {
		return nil
	}
	text, image, output := *u.InputDetails.Text, *u.InputDetails.Image, *u.OutputTokens
	if text < 0 || image < 0 || output <= 0 || text > 100000000 || image > 100000000 || output > 100000000 || text+image != *u.InputTokens {
		return nil
	}
	var tr, ir, or float64
	switch model {
	case "gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
		tr, ir, or = 5, 8, 30
	case "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare-2026-09-08", "gpt-image-2.5-sunburst-2026-09-08":
		tr, ir, or = 5, 8, 30
	case "gpt-image-2", "gpt-image-2-2026-04-21":
		tr, ir, or = 5, 8, 30
	case "gpt-image-1.5", "chatgpt-image-latest":
		tr, ir, or = 5, 8, 32
	case "gpt-image-1-mini":
		tr, ir, or = 2, 2.5, 8
	default:
		return nil // Unknown models have no independently established tariff.
	}
	amount := int64(math.Ceil(float64(text)*tr + float64(image)*ir + float64(output)*or))
	return &amount
}
