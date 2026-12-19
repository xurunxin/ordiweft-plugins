package modelpricing

import (
	"fmt"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/gptimage"
	sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"
)

// Preview applies display-only defaults. No side effect or network request
// is allowed and none of these inferred values are provider receipts.
func (MediaEstimator) Preview(p sdk.MediaInput, usage sdk.MediaUsage) sdk.MediaUsage {
	job := &usage
	policy := p.Profile
	pricingModel := p.ImagePricingModel
	switch {
	case p.Capability == "image.generate" && pricingModel != "":
		p.Model = pricingModel
		estimateGPTImageQuote(p, job)
	case p.Capability == "image.generate" && policy.PatchImage:
		estimatePatchImageQuote(p, job)
	case p.Capability == "image.generate" && policy.ImageTiers:
		estimateSeedreamQuote(p, job)
	case p.Capability == "video.generate" && policy.FrameTokens && SeedanceBillingModel(p.Model) != "":
		estimateSeedanceQuote(p, job)
	case p.Video != nil && p.Model != "" && p.Model == policy.VideoDubbing && p.Parameters["input_mode"] == "dubbing":
		if input, ok := p.Video(); ok && input.DurationMS >= 4000 && input.DurationMS <= 360000 {
			job.EstimateAudioMS = input.DurationMS
		}
	case p.AudioMS != nil && p.Model != "" && p.Model == policy.SampleUnits:
		if ms, ok := p.AudioMS(5 << 20); ok {
			// Online cloning derives its own script. Model weighted units from
			// the sample's speaking time for the preview.
			units := (ms*5 + 999) / 1000
			job.BillableUnits = &units
		}
	case p.AudioMS != nil && p.Model != "" && p.Model == policy.AudioDuration:
		if ms, ok := p.AudioMS(50_000_000); ok {
			job.EstimateAudioMS = ms
		}
	}
	return usage
}

func estimateGPTImageQuote(p sdk.MediaInput, job *sdk.MediaUsage) {
	if job.EstimateOutputTokens != nil || job.EstimateImageCount <= 0 {
		return
	}
	size, quality := gptImageSizeQuality(p)
	format := job.AccountingParameters["output_format"]
	if size == "" || size == "auto" {
		size = "1024x1024"
		if format == "gif" {
			size = "512x512"
		} else if strings.HasPrefix(p.Model, "gpt-image-2") && p.Parameters["custom_resolution"] != true {
			if tier, _ := p.Parameters["resolution_tier"].(string); tier != "" {
				if preset, err := gptimage.PresetSize(tier, "1:1"); err == nil {
					size = preset
				}
			}
		}
	}
	if quality == "" || quality == "auto" {
		quality = "medium"
	}
	count := job.EstimateImageCount
	var output int64
	var ok bool
	switch {
	case format == "gif":
		frames := int64(9)
		if value := job.AccountingParameters["frame_count"]; value != "" {
			frames, _ = strconv.ParseInt(value, 10, 64)
		}
		if frames < 2 || frames > 64 {
			return
		}
		output, ok = ImageFramePreviewTokens(p.Model, quality, size)
		count *= frames
	case p.Model == "gpt-image-1-mini":
		output, ok = ImageMiniOutputTokens(quality, size)
	default:
		output, ok = ImageOutputTokens(p.Model, quality, size)
	}
	if !ok {
		return
	}
	imageInput, ok := gptReferenceQuoteTokens(p)
	if !ok {
		return
	}
	output *= count
	if n, _ := strconv.ParseInt(job.AccountingParameters["partial_images"], 10, 64); p.Parameters["stream"] == true && n > 0 && n <= 3 {
		output += 100 * n
	}
	input := int64(len(p.Prompt)) + imageInput
	job.EstimateInputTokens, job.EstimateInputImageTokens, job.EstimateOutputTokens = &input, &imageInput, &output
	if author := p.Profile.SVGAuthor; format == "svg" && author != "" {
		// Preview uses a standard GPT-6.2 Sol authoring pass over the prompt and
		// reference image. Settlement requires the independent SVG receipt.
		authorInput, authorOutput, authorReasoning := input+output, int64(4096), int64(0)
		authorTotal := authorInput + authorOutput
		job.Author = &sdk.AuthorEstimate{Model: author, Input: authorInput, Output: authorOutput, Reasoning: authorReasoning, Total: authorTotal}
	}
}

func estimateSeedanceQuote(p sdk.MediaInput, job *sdk.MediaUsage) {
	params := job.AccountingParameters
	if job.EstimateOutputTokens != nil || params["draft_source_unmeasured"] == "true" {
		return
	}
	resolution, ratio := seedanceGeometry(params)
	if resolution == "" {
		resolution = "720p"
	}
	duration := job.EstimateVideoMS
	if duration <= 0 {
		duration = 5000
	}
	if ratio == "" || ratio == "adaptive" || ratio == "auto" {
		ratio = params["reference_video_ratio"]
		if params["input_mode"] == "first_frame" || params["input_mode"] == "first_last_frame" {
			for _, ref := range p.References {
				if ref.Kind != "image" {
					continue
				}
				if ref.Dimensions == nil {
					return
				}
				width, height, ok := ref.Dimensions()
				if !ok {
					return
				}
				ratio = closestSeedanceRatio(int(width), int(height))
				break
			}
		}
		if ratio == "" {
			ratio = "16:9"
		}
	}
	if params["reference_video_count"] != "0" {
		input, _ := strconv.ParseInt(params["reference_video_ms"], 10, 64)
		if job.EstimateVideoMS <= 0 && params["input_mode"] == "edit" && params["reference_video_count"] == "1" && input >= 4000 {
			duration = input
		}
		if output, ok := SeedanceReferencePreviewTokens(p.Model, resolution, ratio, duration, input); ok {
			job.EstimateVideoMS, job.EstimateOutputTokens = duration, &output
		}
		return
	}
	if output, ok := SeedanceVideoTokens(p.Model, resolution, ratio, duration); ok {
		job.EstimateVideoMS, job.EstimateOutputTokens = duration, &output
	}
}

func estimateSeedreamQuote(p sdk.MediaInput, job *sdk.MediaUsage) {
	params := job.AccountingParameters
	if params["layer_decomposition"] == "true" {
		count := p.Count
		if count < 2 {
			return
		}
		job.EstimateImageCount = int64(count)
		job.Tiers = &sdk.ImageTiers{High: int64(count)}
		return
	}
	if params["sequential_image_generation"] == "auto" {
		if count := p.Count; count > 0 {
			job.EstimateImageCount = int64(count)
		}
	}
	if job.EstimateImageCount > 0 && params["size"] == "custom" {
		if w, h, ok := Dimensions(fmt.Sprintf("%vx%v", p.Parameters["width"], p.Parameters["height"])); ok {
			if high, known := SeedreamImageTier(p.Model, w*h); known {
				job.Tiers = &sdk.ImageTiers{Low: job.EstimateImageCount}
				if high {
					job.Tiers.Low, job.Tiers.High = 0, job.EstimateImageCount
				}
			}
		}
	}
}

func estimatePatchImageQuote(p sdk.MediaInput, job *sdk.MediaUsage) {
	if job.EstimateImageCount <= 0 || len(p.Images) != 0 {
		return
	}
	size, _ := p.Parameters["size"].(string)
	w, h, ok := Dimensions(size)
	if !ok && (size == "" || size == "auto") {
		// Area presets target a fixed pixel budget regardless of the chosen ratio.
		area, _ := p.Parameters["area"].(string)
		edge := map[string]int64{"1K": 1024, "2K": 2048, "4K": 4096, "": 4096}[area]
		w, h = edge, edge
	}
	if w*h < 655360 || w*h > 20_000_000 {
		return
	}
	var imageInput int64
	for _, ref := range p.References {
		if ref.Dimensions == nil {
			return
		}
		width, height, ok := ref.Dimensions()
		if ref.Kind != "image" || !ok {
			return
		}
		imageInput += h3ImagePatches(width, height)
	}
	// MiniMax's 2720×1536 example reports 4080 output tokens, consistent with
	// the published model's 32×32 patches. Actual input resizing may differ.
	output := h3ImagePatches(w, h) * job.EstimateImageCount
	textInput := int64(len(p.Prompt))
	if imageInput > 0 {
		// Edits always enhance the prompt. Use the edit example's text usage.
		textInput = max(textInput, 12093)
	} else if p.Parameters["disable_prompt_enhanced"] != true {
		// The generation example provides input usage for an enhanced prompt.
		textInput = max(textInput, 3174)
	}
	totalInput := textInput + imageInput
	job.EstimateInputTokens, job.EstimateInputImageTokens, job.EstimateOutputTokens = &totalInput, &imageInput, &output
}

func h3ImagePatches(width, height int64) int64 {
	return ((width + 31) / 32) * ((height + 31) / 32)
}

func gptReferenceQuoteTokens(p sdk.MediaInput) (int64, bool) {
	highFidelity := strings.HasPrefix(p.Model, "gpt-image-2") || p.Parameters["input_fidelity"] == "high"
	total := int64(0)
	for _, ref := range p.References {
		if ref.Role == "mask" || ref.Role == "markup" {
			continue
		}
		if ref.Dimensions == nil {
			return 0, false
		}
		w, h, known := ref.Dimensions()
		if ref.Kind != "image" || !known || w <= 0 || h <= 0 {
			return 0, false
		}
		total += ImageInputPreviewTokens(w, h, highFidelity)
	}
	for _, ref := range p.Images {
		if ref == nil {
			return 0, false
		}
		w, h, known := ref()
		if !known || w <= 0 || h <= 0 {
			return 0, false
		}
		total += ImageInputPreviewTokens(w, h, highFidelity)
	}
	return total, true
}
