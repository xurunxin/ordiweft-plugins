package modelpricing

import (
	"strconv"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugintariff"
)

// Reference calculations are estimates for audit displays, never the basis
// of an authorization or a charge.
func (MediaEstimator) ReferenceImage(model string) (int64, string, bool) {
	tokens, ok := ImageOutputTokens(model, "low", "1024x1024")
	if !ok {
		return 0, "", false
	}
	return tokens, "按官方 1K 低质量图像输出价及产出张数折算", true
}

func (MediaEstimator) ReferenceVideo(model string, params map[string]string, durationMS int64) (int64, string, bool) {
	resolution, ratio := params["resolution"], params["ratio"]
	if params["draft"] == "true" {
		resolution = "480p"
	}
	var tokens int64
	var ok bool
	switch params["reference_video_count"] {
	case "0":
		if ratio == "adaptive" {
			tokens, ok = SeedanceAdaptiveTextTokens(model, resolution, durationMS)
		} else {
			tokens, ok = SeedanceVideoTokens(model, resolution, ratio, durationMS)
		}
	case "1":
		if inputMS, err := strconv.ParseInt(params["reference_video_ms"], 10, 64); err == nil {
			tokens, ok = SeedanceReferencePreviewTokens(model, resolution, ratio, durationMS, inputMS)
		}
	}
	if !ok {
		return 0, "", false
	}

	if ratio == "adaptive" {
		return tokens, "按已验证成片时长与自适应比例的最高档估算视频 Token", true
	}
	return tokens, "按已验证视频时长与冻结规格估算视频 Token", true
}

func (MediaEstimator) ReferenceSpeech(rule plugintariff.SpeechReference, ms int64) (int64, bool) {
	if ms <= 0 || ms > 1000000000 || rule.Units <= 0 || rule.Units > 1000000 || rule.Milliseconds <= 0 || rule.Milliseconds > 1000000 {
		return 0, false
	}
	return (ms*rule.Units + rule.Milliseconds - 1) / rule.Milliseconds, true
}
