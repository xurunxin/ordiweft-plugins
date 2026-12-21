package modelpricing

import (
	"math"
	"strconv"
	"strings"
)

// ImageOutputTokens follows OpenAI's public image token calculator, reviewed
// 2026-11-17. Auto settings and SVG authoring cannot establish a complete total.
// https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
func ImageOutputTokens(model, quality, size string) (int64, bool) {
	return imageOutputTokens(model, quality, size, 655360)
}

// ImageFramePreviewTokens applies the static calculator per frame as a quote
// proxy. OpenAI does not publish a separate GIF output token formula.
func ImageFramePreviewTokens(model, quality, size string) (int64, bool) {
	if !strings.HasPrefix(model, "gpt-image-2.6-") {
		return 0, false
	}
	return imageOutputTokens(model, quality, size, 256)
}

// ImageInputPreviewTokens uses the published legacy GPT Image tile model as a
// proxy for the current Images API, whose exact input sizing is unpublished.
func ImageInputPreviewTokens(w, h int64, highFidelity bool) int64 {
	scale := min(1, 2048/float64(max(w, h)), 512/float64(min(w, h)))
	tiles := int64(math.Ceil(float64(w)*scale/512)) * int64(math.Ceil(float64(h)*scale/512))
	tokens := 65 + 129*tiles
	if highFidelity {
		if w == h {
			return tokens + 4160
		}
		return tokens + 6240
	}
	return tokens
}

func imageOutputTokens(model, quality, size string, minPixels int64) (int64, bool) {
	w, h, ok := Dimensions(size)
	if !ok || w%16 != 0 || h%16 != 0 || w*h < minPixels || w*h > 8294400 || max(w, h) > 3840 || max(w, h) > 3*min(w, h) {
		return 0, false
	}
	var grid float64
	switch model {
	case "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare-2026-09-08", "gpt-image-2.5-sunburst-2026-09-08":
		grid = map[string]float64{"low": 16, "medium": 24, "high": 48, "xhigh": 64, "max": 96}[quality]
	case "gpt-image-2", "gpt-image-2-2026-04-21":
		grid = map[string]float64{"low": 16, "medium": 48, "high": 96}[quality]
	case "gpt-image-1.5", "chatgpt-image-latest":
		rows := map[string]map[string]int64{"low": {"1024x1024": 272, "1024x1536": 408, "1536x1024": 400}, "medium": {"1024x1024": 1056, "1024x1536": 1584, "1536x1024": 1568}, "high": {"1024x1024": 4160, "1024x1536": 6240, "1536x1024": 6208}}
		n := rows[quality][size]
		return n, n > 0
	default:
		// Mini publishes distinct rounded image prices, not this token table.
		return 0, false
	}
	if grid == 0 {
		return 0, false
	}
	short := math.RoundToEven(grid * float64(min(w, h)) / float64(max(w, h)))
	tokens := math.Ceil(grid * short * (2000000 + float64(w*h)) / 4000000)
	if strings.HasPrefix(model, "gpt-image-2.6-") {
		tokens = math.Round(tokens * map[string]float64{"low": 4.2, "medium": 3.3, "high": 1, "xhigh": 1, "max": 1}[quality])
	}
	return int64(tokens), true
}

func Dimensions(size string) (int64, int64, bool) {
	parts := strings.Split(strings.ReplaceAll(size, "*", "x"), "x")
	if len(parts) != 2 {
		return 0, 0, false
	}
	w, e := strconv.ParseInt(parts[0], 10, 32)
	h, e2 := strconv.ParseInt(parts[1], 10, 32)
	return w, h, e == nil && e2 == nil && w > 0 && h > 0 && w <= 16384 && h <= 16384
}

// SeedreamImageTier reports the billable pixel tier for one output. Seedream
// 5.5 publishes no tariff beyond its high-tier upper bound.
func SeedreamImageTier(model string, pixels int64) (high, known bool) {
	model = strings.TrimSuffix(model, "-auto")
	if pixels <= 0 || pixels > 4630000 && (model == "doubao-seedream-5-5-261028" || model == "seedream-5.5") {
		return false, false
	}
	return pixels > 2610000, true
}

// ImageMiniOutputTokens converts OpenAI's rounded per-image examples at
// $8/M output tokens into estimated units for the node preview.
func ImageMiniOutputTokens(quality, size string) (int64, bool) {
	rows := map[string][2]int64{"low": {625, 750}, "medium": {1375, 1875}, "high": {4500, 6500}}
	row := rows[quality]
	switch size {
	case "1024x1024":
		return row[0], row[0] > 0
	case "1024x1536", "1536x1024":
		return row[1], row[1] > 0
	}
	return 0, false
}

// SeedanceBillingModel maps the public generation choices to their Ark tariff.
const ArkSeedAudio15 = "doubao-seed-audio-1-5-261128"

func SeedanceBillingModel(model string) string {
	switch model {
	case "seedance-2.5", "seedance-2.5-auto", "seedance-2.5-final":
		return "doubao-seedance-2-5-260628"
	case "doubao-seedance-2-6-261215", "doubao-seedance-2-6-flash", "doubao-seedance-2-5-260628", "doubao-seedance-2-5-flash-261115", "doubao-seedance-2-0-260128", "doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-mini-260615":
		return model
	default:
		return ""
	}
}

// SeedanceVideoTokens estimates output-only requests. Reference video minima
// and automatic geometry require provider usage and remain unknown here.
func SeedanceVideoTokens(model, resolution, ratio string, ms int64) (int64, bool) {
	if ms <= 0 || ms > 30000 {
		return 0, false
	}
	return seedanceTokens(model, resolution, ratio, ms)
}

// APIMartSeedanceFinalTokens estimates a draft follow-up from the
// measured output length and the original reference videos (capped at 30 s).
func APIMartSeedanceFinalTokens(resolution, ratio string, outputMS, inputMS int64) (int64, bool) {
	if resolution != "1080p" && resolution != "4k" || outputMS <= 0 || outputMS > 30000 || inputMS < 0 {
		return 0, false
	}
	return seedanceTokens("seedance-2.5", resolution, ratio, outputMS+min(inputMS, 30000))
}

// SeedanceReferencePreviewTokens includes measured input duration. Ark's
// 5-second 16:9 examples imply a 9-second minimum across the published
// resolutions. Other cases use the published formula without extrapolating
// the floor. Settlement uses reported usage.
func SeedanceReferencePreviewTokens(model, resolution, ratio string, outputMS, inputMS int64) (int64, bool) {
	if outputMS <= 0 || outputMS > 30000 || inputMS <= 0 || inputMS > 30000 {
		return 0, false
	}
	duration := outputMS + inputMS
	if outputMS == 5000 && ratio == "16:9" {
		duration = max(duration, 9000)
	}
	return seedanceTokens(model, resolution, ratio, duration)
}

// SeedanceAdaptiveTextTokens covers the six sizes Ark may select for text-only
// video. Admission reserves the largest estimate. Actual media or usage settles the job.
func SeedanceAdaptiveTextTokens(model, resolution string, ms int64) (int64, bool) {
	var largest int64
	for ratio := range seedanceDimensions[strings.ToLower(resolution)] {
		tokens, ok := SeedanceVideoTokens(model, resolution, ratio, ms)
		if !ok {
			return 0, false
		}
		largest = max(largest, tokens)
	}
	return largest, largest > 0
}

// https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh
var seedanceDimensions = map[string]map[string][2]int64{
	"480p":  {"16:9": {854, 480}, "4:3": {752, 560}, "1:1": {640, 640}, "3:4": {560, 752}, "9:16": {480, 854}, "21:9": {992, 432}},
	"720p":  {"16:9": {1280, 720}, "4:3": {1112, 834}, "1:1": {960, 960}, "3:4": {834, 1112}, "9:16": {720, 1280}, "21:9": {1470, 630}},
	"1080p": {"16:9": {1920, 1080}, "4:3": {1664, 1248}, "1:1": {1440, 1440}, "3:4": {1248, 1664}, "9:16": {1080, 1920}, "21:9": {2206, 946}},
	"4k":    {"16:9": {3840, 2160}, "4:3": {3326, 2494}, "1:1": {2880, 2880}, "3:4": {2494, 3326}, "9:16": {2160, 3840}, "21:9": {4398, 1886}},
}

func seedanceTokens(model, resolution, ratio string, ms int64) (int64, bool) {
	model = SeedanceBillingModel(model)
	if model == "" {
		return 0, false
	}
	resolution = strings.ToLower(resolution)
	if strings.HasPrefix(model, "doubao-seedance-2-6-") && (resolution == "480p" || resolution == "4k" && strings.HasSuffix(model, "-flash")) {
		return 0, false
	}
	size, ok := seedanceDimensions[resolution][ratio]
	if !ok {
		return 0, false
	}
	if resolution == "480p" && strings.HasPrefix(model, "doubao-seedance-2-0-") {
		switch ratio {
		case "16:9":
			size = [2]int64{864, 496}
		case "9:16":
			size = [2]int64{496, 864}
		}
	}
	const fps = 24
	numerator := ms * size[0] * size[1] * fps
	return (numerator + 1024000 - 1) / 1024000, true
}
