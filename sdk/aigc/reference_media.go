package aigc

import (
	"fmt"
	"math"
	"mime"
	"slices"
	"strings"
)

// ReferenceMediaLimits describes original files submitted to one model.
// Zero values leave a limit unspecified. Duration is in milliseconds.
type ReferenceMediaLimits struct {
	MIMETypes          []string `json:"mimeTypes,omitempty"`
	MaxBytes           int64    `json:"maxBytes,omitempty"`
	MinDurationMS      int64    `json:"minDurationMs,omitempty"`
	MaxDurationMS      int64    `json:"maxDurationMs,omitempty"`
	MaxTotalDurationMS int64    `json:"maxTotalDurationMs,omitempty"`
	MinSidePixels      int      `json:"minSidePixels,omitempty"`
	MaxSidePixels      int      `json:"maxSidePixels,omitempty"`
	MinPixels          int64    `json:"minPixels,omitempty"`
	MaxPixels          int64    `json:"maxPixels,omitempty"`
	MinAspectRatio     float64  `json:"minAspectRatio,omitempty"`
	MaxAspectRatio     float64  `json:"maxAspectRatio,omitempty"`
}

func validateReferenceMedia(model Model) error {
	for kind, limits := range model.ReferenceMedia {
		invalid := fmt.Errorf("invalid %s reference media limits for model %q", kind, model.ID)
		if model.MaxInputs == 0 || kind != "image" && kind != "video" && kind != "audio" || !slices.Contains(model.InputKinds, kind) {
			return invalid
		}
		if len(limits.MIMETypes) > 32 || limits.MaxBytes < 0 || limits.MinDurationMS < 0 || limits.MaxDurationMS < 0 ||
			limits.MaxTotalDurationMS < 0 || limits.MinSidePixels < 0 || limits.MaxSidePixels < 0 ||
			limits.MinPixels < 0 || limits.MaxPixels < 0 || !validAspectRatioLimit(limits.MinAspectRatio) || !validAspectRatioLimit(limits.MaxAspectRatio) {
			return invalid
		}
		if limits.MaxDurationMS > 0 && limits.MinDurationMS > limits.MaxDurationMS ||
			limits.MaxTotalDurationMS > 0 && limits.MinDurationMS > limits.MaxTotalDurationMS ||
			limits.MaxSidePixels > 0 && limits.MinSidePixels > limits.MaxSidePixels ||
			limits.MaxPixels > 0 && limits.MinPixels > limits.MaxPixels ||
			limits.MaxAspectRatio > 0 && limits.MinAspectRatio > limits.MaxAspectRatio {
			return invalid
		}
		if kind == "image" && (limits.MinDurationMS > 0 || limits.MaxDurationMS > 0 || limits.MaxTotalDurationMS > 0) ||
			kind == "audio" && (limits.MinSidePixels > 0 || limits.MaxSidePixels > 0 || limits.MinPixels > 0 || limits.MaxPixels > 0 || limits.MinAspectRatio > 0 || limits.MaxAspectRatio > 0) {
			return invalid
		}
		for i, value := range limits.MIMETypes {
			mediaType, params, err := mime.ParseMediaType(value)
			if err != nil || len(params) != 0 || mediaType != value || !strings.HasPrefix(value, kind+"/") ||
				strings.ContainsRune(value, '*') || slices.Contains(limits.MIMETypes[:i], value) {
				return invalid
			}
		}
	}
	return nil
}

func validAspectRatioLimit(value float64) bool {
	return value >= 0 && !math.IsInf(value, 0)
}
