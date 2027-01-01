package modelpricing

import (
	"math"
	"slices"

	"gitea.nkit.top/xurx/Ordiweft/pkg/gptimage"
	sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"
)

// Coverage fields are finite public dimensions. Arbitrary prompt fields and
// credentials are never witnesses for an administrator's tariff report.
func (MediaEstimator) Coverage(provider, model, alias string, kinds []string) sdk.Coverage {
	var out sdk.Coverage
	switch provider {
	case "apimart":
		if t, ok := goldTables()[model]; ok {
			out.Axes = []string{"resolution"}
			if t.Sizes != nil {
				out.Axes = append(out.Axes, "quality", "size")
				// The 2.6 models also offer GIF and SVG with separate meters.
				if model == "gpt-image-2.6-flare" || model == "gpt-image-2.6-sunburst" {
					out.Axes = append(out.Axes, "output_format")
				}
			}
		}
	case "volcengine":
		out.Axes = []string{"resolution", "size", "layer_decomposition", "web_search"}
		if model == ArkSeedAudio15 {
			out.Axes = append(out.Axes, "input_mode")
		}
	case "minimax":
		out.Axes = []string{"resolution", "mode", "sound"}
	case "remotion-code":
		out.TokenMetered = true
	}
	if provider == "gpt-image" || alias == "gpt-image" {
		out.Axes = append(out.Axes, "output_format")
	}
	if provider == "volcengine" || provider == "minimax" || provider == "dashscope" {
		for _, kind := range []string{"video", "image"} {
			if slices.Contains(kinds, kind) {
				out.Axes = append(out.Axes, "reference_"+kind+"_count")
			}
		}
	}
	return out
}

func (MediaEstimator) UnitLabel(unit string) string {
	switch unit {
	case "seedream_low_image":
		return "张低分辨率图"
	case "seedream_high_image":
		return "张高分辨率图"
	}
	return ""
}

func (MediaEstimator) ImageTier(model string, pixels int64) (bool, bool) {
	return SeedreamImageTier(model, pixels)
}

func (MediaEstimator) FrameTokens(w, h, frames int) (int64, bool) {
	if w <= 0 || w > 4398 || h <= 0 || h > 3840 || frames <= 0 || frames > 3600 {
		return 0, false
	}
	return (int64(frames)*int64(w)*int64(h) + 1023) / 1024, true
}

func (MediaEstimator) VideoDurations(input, output float64) (int64, int64, bool) {
	if !(input >= 0 && input <= 45 && output > 0 && output <= 45) {
		return 0, 0, false
	}
	return int64(math.Round(input * 1000)), int64(math.Round(output * 1000)), true
}

func (MediaEstimator) ImageCostMicros(model string, usage []byte, format string) *int64 {
	return gptimage.CostMicros(model, usage, format)
}
