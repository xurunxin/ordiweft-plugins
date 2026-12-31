package modelpricing

import (
	"encoding/xml"
	"io"
	"maps"
	"math"
	"strconv"
	"strings"
	"unicode"

	"gitea.nkit.top/xurx/Ordiweft/pkg/gptimage"
	sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugintariff"
)

type MediaEstimator struct{}

var _ sdk.Estimator = MediaEstimator{}

func (MediaEstimator) Estimate(payload sdk.MediaInput) sdk.MediaUsage {
	estimate := sdk.MediaUsage{AccountingParameters: maps.Clone(payload.AccountingParameters)}
	if estimate.AccountingParameters == nil {
		estimate.AccountingParameters = map[string]string{}
	}
	count := payload.Count
	quantities := payload.Quantities
	switch payload.Capability {
	case "image.generate":
		estimate.EstimateImageCount = int64(count)
		if quantities.VariableImageCount {
			group, _ := payload.Parameters["sequential_image_generation"].(string)
			if group != "" && group != "disabled" || payload.Parameters["layer_decomposition"] == true {
				estimate.EstimateImageCount = 0
			}
		}
		if pricingModel := payload.ImagePricingModel; pricingModel != "" && len(payload.References) == 0 && len(payload.Images) == 0 && payload.Parameters["output_format"] != "gif" && payload.Parameters["output_format"] != "svg" {
			pricingPayload := payload
			pricingPayload.Model = pricingModel
			size, quality := gptImageSizeQuality(pricingPayload)
			if output, ok := ImageOutputTokens(pricingModel, quality, size); ok {
				output *= int64(count)
				partial := estimate.AccountingParameters["partial_images"]
				n, _ := strconv.ParseInt(partial, 10, 64)
				if payload.Parameters["stream"] == true && n > 0 && n <= 3 {
					output += 100 * n
				}
				estimate.EstimateOutputTokens = &output
				// UTF-8 bytes give a conservative text-token estimate. The quote is
				// explicitly an estimate; this is never recorded as reported usage.
				input := int64(len([]byte(payload.Prompt)))
				estimate.EstimateInputTokens = &input
				zero := int64(0)
				estimate.EstimateInputImageTokens = &zero
			}
		}
	case "video.generate":
		estimate.EstimateVideoMS = payload.DurationMS
		rule := quantities.Clip(payload.Model)
		if rule.Duration == "edit-45s" {
			seconds, _ := strconv.ParseInt(estimate.AccountingParameters["duration"], 10, 64)
			switch {
			case estimate.AccountingParameters["input_mode"] == "edit" || seconds == -1:
				estimate.EstimateVideoMS = 45000
			case seconds >= 2 && seconds <= 45:
				estimate.EstimateVideoMS = seconds * 1000
			}
		}
		if n := rule.SubjectCount(payload.Parameters); n > 0 {
			count, _ := strconv.Atoi(estimate.AccountingParameters["reference_video_count"])
			estimate.AccountingParameters["reference_video_count"] = strconv.Itoa(count + n)
		}
		if rule.Duration == "fixed-30s" || rule.Duration == "auto-30s" && estimate.AccountingParameters["duration"] == "-1" {
			estimate.EstimateVideoMS = 30000
		}
		if rule.FrameTokens {
			estimate.AccountingParameters["seedance_output_estimation"] = "media-v1"
			if estimate.AccountingParameters["reference_video_count"] == "0" {
				estimate.EstimateOutputTokens = estimateSeedanceTokens(payload.Model, estimate.AccountingParameters, estimate.EstimateVideoMS)
			}
			resolution, ratio := seedanceGeometry(estimate.AccountingParameters)
			if ratio == "adaptive" && count == 1 && payload.Parameters["channel"] == "api" &&
				payload.Parameters["input_mode"] == "text" && len(payload.References) == 0 && len(payload.Images) == 0 {
				if tokens, ok := SeedanceAdaptiveTextTokens(payload.Model, resolution, estimate.EstimateVideoMS); ok {
					estimate.EstimateOutputTokens = &tokens
				}
			}
		}
	case "speech.generate", "music.generate":
		estimate.EstimateAudioMS = payload.DurationMS
		if payload.Capability == "speech.generate" && strings.TrimSpace(payload.Prompt) != "" {
			if characters, ok := speechBillingCharacters(payload.Quantities, payload.Prompt); ok {
				estimate.EstimateCharacters = &characters
			}
			bytes := int64(len([]byte(payload.Prompt)))
			estimate.UTF8Bytes = &bytes
		}
	case "voice.design":
		if quantities.PreviewCharacters {
			text, _ := payload.Parameters["preview_text"].(string)
			characters, _ := speechBillingCharacters(payload.Quantities, text)
			estimate.AccountingParameters["voice_preview_character_count"] = strconv.FormatInt(characters, 10)
		}
	}
	if source := quantities.WeightedUnits[payload.Model]; source != "" {
		text := payload.Prompt
		if source != "prompt" {
			text, _ = payload.Parameters[source].(string)
		}
		if payload.Model == "qwen-audio-4-tts" {
			policy := plugintariff.Quantities{DoubleHan: true, SpeechXML: payload.Parameters["enable_ssml"] == true}
			if units, ok := speechBillingCharacters(policy, text); ok {
				estimate.BillableUnits = &units
			}
		} else if text != "" {
			// The weighted text policy counts CJK script characters twice.
			var units int64
			for _, r := range text {
				units++
				if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
					units++
				}
			}
			estimate.BillableUnits = &units
		}
	}
	if payload.Video == nil {
		return estimate
	}
	rule := payload.Quantities.Clip(payload.Model)
	if rule.Reference == "measured" {
		if estimate.AccountingParameters["reference_video_count"] != "0" {
			if input, ok := payload.Video(); ok && input.DurationMS > 0 {
				estimate.AccountingParameters["reference_video_ms"] = strconv.FormatInt(input.DurationMS, 10)
			}
		}
		if rule.SubjectCount(payload.Parameters) > 0 {
			// The duration of a provider-owned video subject is unknown
			// before the call. Reserve against the documented input maximum.
			estimate.AccountingParameters["reference_video_ms"] = strconv.FormatInt(rule.Subject.MaxMS, 10)
		}
		return estimate
	}
	if payload.Continuation != nil {
		if payload.Continuation.Verified {
			estimateTaskContinuation(payload, &estimate)
		}
		return estimate
	}
	if rule.Reference == "output" || rule.Reference == "output-if-unknown" && estimate.EstimateVideoMS == 0 {
		if input, ok := payload.Video(); ok && input.DurationMS > 0 {
			estimate.EstimateVideoMS = input.DurationMS
			estimate.AccountingParameters["reference_video_ms"] = strconv.FormatInt(input.DurationMS, 10)
		}
		return estimate
	}
	if payload.Capability != "video.generate" || !rule.FromDraft {
		return estimate
	}
	if payload.Draft != nil {
		estimateDraft(payload, &estimate)
		return estimate
	}
	if rule.Reference == "" {
		return estimate
	}
	if estimate.AccountingParameters["reference_video_count"] == "0" {
		return estimate
	}
	if input, ok := payload.Video(); ok && input.DurationMS > 0 {
		if rule.Reference == "two-thirds" {
			setTwoThirdsMinimum(&estimate, input.DurationMS)
			return estimate
		}
		if rule.Reference == "capped-30s" {
			input.DurationMS = min(input.DurationMS, 30000)
		}
		estimate.AccountingParameters["reference_video_ms"] = strconv.FormatInt(input.DurationMS, 10)
		if rule.FrameTokens && estimate.AccountingParameters["reference_video_count"] == "1" &&
			(estimate.AccountingParameters["input_mode"] == "edit" || estimate.AccountingParameters["input_mode"] == "extend") {
			estimate.AccountingParameters["reference_video_ratio"] = closestSeedanceRatio(input.Width, input.Height)
		}
	}
	return estimate
}

func estimateTaskContinuation(payload sdk.MediaInput, estimate *sdk.MediaUsage) {
	source := payload.Continuation
	if source == nil {
		return
	}
	input := source
	params := estimate.AccountingParameters
	params["reference_image_count"] = strconv.Itoa(input.Images)
	params["reference_video_count"] = strconv.Itoa(input.Videos)
	if input.VideoMS != nil {
		params["reference_video_ms"] = strconv.FormatInt(*input.VideoMS, 10)
	}
	estimate.EstimateVideoMS = source.DurationMS
	continuation := payload.Quantities.Clip(payload.Model).Continuation
	if continuation == "two-thirds" && input.Videos > 0 && input.VideoMS != nil {
		setTwoThirdsMinimum(estimate, *input.VideoMS)
	}
	if continuation == "draft-frame-tokens" && input.VideoMS != nil {
		ratio := closestSeedanceRatio(source.Width, source.Height)
		resolution := params["resolution"]
		if resolution == "" {
			resolution = "1080p"
		}
		if tokens, ok := APIMartSeedanceFinalTokens(resolution, ratio, source.DurationMS, *input.VideoMS); ok {
			estimate.EstimateOutputTokens = &tokens
		}
	}
}

func setTwoThirdsMinimum(estimate *sdk.MediaUsage, inputMS int64) {
	if estimate.EstimateVideoMS <= 0 {
		return
	}
	outputSeconds := (estimate.EstimateVideoMS + 500) / 1000
	minimumSeconds := (2*outputSeconds + 2) / 3
	estimate.AccountingParameters["reference_video_ms"] = strconv.FormatInt(1000*max(minimumSeconds, inputMS/1000), 10)
}

func closestSeedanceRatio(width, height int) string {
	if width <= 0 || height <= 0 {
		return ""
	}
	aspect := float64(width) / float64(height)
	choice, distance := "", math.Inf(1)
	for _, option := range []struct {
		label string
		ratio float64
	}{{"16:9", 16.0 / 9}, {"4:3", 4.0 / 3}, {"1:1", 1}, {"3:4", 3.0 / 4}, {"9:16", 9.0 / 16}, {"21:9", 21.0 / 9}} {
		if delta := math.Abs(math.Log(aspect / option.ratio)); delta < distance {
			choice, distance = option.label, delta
		}
	}
	return choice
}

func estimateDraft(payload sdk.MediaInput, estimate *sdk.MediaUsage) {
	params := estimate.AccountingParameters
	params["draft_source_unmeasured"] = "true"
	source, ok := payload.Draft()
	if !ok {
		return
	}
	delete(params, "draft_source_unmeasured")
	for _, key := range []string{"reference_image_count", "reference_video_count", "reference_video_ms", "ratio"} {
		params[key] = source.Parameters[key]
	}
	estimate.EstimateVideoMS = source.DurationMS
	if resolution := payload.Quantities.Clip(payload.Model).DraftResolution; resolution != "" {
		params["resolution"] = resolution
		if ratio := closestSeedanceRatio(source.Width, source.Height); ratio != "" {
			params["ratio"] = ratio
		}
		if params["reference_video_count"] == "0" {
			estimate.EstimateOutputTokens = estimateSeedanceTokens(payload.Model, params, source.DurationMS)
		}
	}
}

func estimateSeedanceTokens(model string, parameters map[string]string, durationMS int64) *int64 {
	resolution, ratio := seedanceGeometry(parameters)
	if tokens, ok := SeedanceVideoTokens(model, resolution, ratio, durationMS); ok {
		return &tokens
	}
	return nil
}

func seedanceGeometry(parameters map[string]string) (string, string) {
	resolution := parameters["resolution"]
	if parameters["draft"] == "true" {
		resolution = "480p"
	}
	ratio := parameters["ratio"]
	if ratio == "" {
		ratio = parameters["aspect_ratio"]
	}
	return resolution, ratio
}

func gptImageSizeQuality(p sdk.MediaInput) (string, string) {
	size, _ := p.Parameters["size"].(string)
	quality, _ := p.Parameters["quality"].(string)
	if strings.HasPrefix(p.Model, "gpt-image-2") && p.Parameters["custom_resolution"] != true {
		tier, _ := p.Parameters["resolution_tier"].(string)
		ratio, _ := p.Parameters["aspect_ratio"].(string)
		if tier != "" || ratio != "" {
			size, _ = gptimage.PresetSize(tier, ratio)
		}
	}
	return size, quality
}

func speechBillingCharacters(policy plugintariff.Quantities, text string) (int64, bool) {
	if policy.SpeechXML && (strings.HasPrefix(strings.TrimSpace(text), "<speak") || strings.HasPrefix(strings.TrimSpace(text), "<?xml")) {
		decoder := xml.NewDecoder(strings.NewReader(text))
		var plain strings.Builder
		for {
			token, e := decoder.Token()
			if e == io.EOF {
				break
			}
			if e != nil {
				return 0, false
			}
			if chars, ok := token.(xml.CharData); ok {
				plain.Write(chars)
			}
		}
		text = plain.String()
	}
	count := int64(0)
	for _, r := range text {
		count++
		if policy.DoubleHan && unicode.Is(unicode.Han, r) {
			count++
		}
	}
	return count, true
}

// Only a fixed, single text-to-video output is covered by this reviewed
// subscription tariff. Unknown input duration or prompt expansion is excluded.
func (MediaEstimator) FixedVideo(parameters map[string]any, count, refs int) bool {
	return count == 1 && refs == 0 && parameters["input_mode"] == "text" && parameters["regeneration_draft"] != true && parameters["prompt_expansion_mode"] == nil
}
