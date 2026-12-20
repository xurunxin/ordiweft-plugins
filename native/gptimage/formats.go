package gptimage

import "github.com/xurunxin/ordiweft-plugins/native/receipt-rules/imageformats"

// Preserve the existing adapter API while sharing receipt-only validation
// with offline readers. Pricing remains in this package.
const Provider = imageformats.Provider

type SVGUsage = imageformats.SVGUsage

func PresetSize(tier, ratio string) (string, error) {
	return imageformats.PresetSize(tier, ratio)
}

func MatchesPreset(raw, aspect string, width, height int) bool {
	return imageformats.MatchesPreset(raw, aspect, width, height)
}

func EffectiveSize(provider, model string, p map[string]any, size string) string {
	return imageformats.EffectiveSize(provider, model, p, size)
}
