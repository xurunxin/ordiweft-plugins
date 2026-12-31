package modelpricing

import (
	"testing"

	sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugintariff"
)

func TestReferenceAmountsCannotBecomeConfirmedUsage(t *testing.T) {
	estimator := MediaEstimator{}
	input := sdk.MediaInput{
		Model: "subscription-image", Capability: "image.generate", ImagePricingModel: "gpt-image-2.6-flare", Prompt: "Hi", Count: 1,
		Parameters:           map[string]any{"size": "1024x1024", "quality": "low", "stream": true},
		AccountingParameters: map[string]string{"partial_images": "3"},
	}
	usage := estimator.Estimate(input)
	if usage.EstimateOutputTokens == nil || *usage.EstimateOutputTokens != 1123 || *usage.EstimateInputTokens != 2 {
		t.Fatal(usage)
	}
	input.References = []sdk.Reference{{Kind: "image"}}
	usage = estimator.Estimate(input)
	if usage.EstimateOutputTokens != nil || estimator.Preview(input, usage).EstimateOutputTokens != nil {
		t.Fatal("unreadable input was quoted as text only")
	}
	input.References[0].Dimensions = func() (int64, int64, bool) { return 1024, 1024, true }
	preview := estimator.Preview(input, usage)
	if preview.EstimateOutputTokens == nil || *preview.EstimateOutputTokens != 1123 || preview.EstimateInputImageTokens == nil || *preview.EstimateInputImageTokens <= 0 || usage.EstimateOutputTokens != nil {
		t.Fatal(preview, usage)
	}
	input.ImagePricingModel = ""
	input.Model = "MiniMax-H3-Image"
	input.Profile.PatchImage = true
	preview = estimator.Preview(input, usage)
	if preview.EstimateOutputTokens == nil || *preview.EstimateOutputTokens != 1024 || preview.EstimateInputTokens == nil || *preview.EstimateInputTokens != 13117 {
		t.Fatal(preview)
	}
}

func TestVideoPreviewRequiresOriginalInputMeasurements(t *testing.T) {
	estimator := MediaEstimator{}
	input := sdk.MediaInput{Model: "seedance-2.5-auto", Capability: "video.generate", Count: 1,
		Quantities:           plugintariff.Quantities{Video: map[string]plugintariff.VideoQuantity{"*": {FrameTokens: true, FromDraft: true, Reference: "capped-30s"}}},
		Profile:              sdk.PreviewProfile{FrameTokens: true},
		AccountingParameters: map[string]string{"input_mode": "edit", "resolution": "480p", "ratio": "adaptive", "reference_video_count": "1"},
		Video: func() (sdk.Measurement, bool) {
			return sdk.Measurement{DurationMS: 7500, Width: 1024, Height: 768}, true
		},
	}
	usage := estimator.Estimate(input)
	if usage.AccountingParameters["reference_video_ratio"] != "4:3" || input.AccountingParameters["reference_video_ratio"] != "" || usage.EstimateOutputTokens != nil {
		t.Fatal(usage)
	}
	preview := estimator.Preview(input, usage)
	if preview.EstimateVideoMS != 7500 || preview.EstimateOutputTokens == nil || *preview.EstimateOutputTokens != 148050 || usage.EstimateVideoMS != 0 {
		t.Fatal(preview, usage)
	}
	input.Draft = func() (sdk.Draft, bool) { return sdk.Draft{}, false }
	usage = estimator.Estimate(input)
	if usage.AccountingParameters["draft_source_unmeasured"] != "true" || estimator.Preview(input, usage).EstimateOutputTokens != nil {
		t.Fatal("missing source became an estimate")
	}
}

func TestSpeechQuantitiesAndReferenceUnits(t *testing.T) {
	estimator := MediaEstimator{}
	input := sdk.MediaInput{Capability: "speech.generate", Prompt: "<speak>中<break/>A文123</speak>", Quantities: plugintariff.Quantities{DoubleHan: true, SpeechXML: true}}
	if got := estimator.Estimate(input); got.EstimateCharacters == nil || *got.EstimateCharacters != 8 {
		t.Fatal(got)
	}
	input.Prompt = "<speak>中"
	if got := estimator.Estimate(input); got.EstimateCharacters != nil {
		t.Fatal(got)
	}
	rule := plugintariff.SpeechReference{Units: 67, Milliseconds: 10000}
	if units, ok := estimator.ReferenceSpeech(rule, 10001); !ok || units != 68 {
		t.Fatal(units, ok)
	}
	if _, ok := estimator.ReferenceSpeech(rule, 0); ok {
		t.Fatal("unknown duration")
	}
}

func TestQwenSpeechEstimateCountsHanAndSkipsSSML(t *testing.T) {
	input := sdk.MediaInput{Model: "qwen-audio-4-tts", Capability: "speech.generate", Prompt: "<speak>你Aあ</speak>",
		Parameters: map[string]any{"enable_ssml": true}, Quantities: plugintariff.Quantities{WeightedUnits: map[string]string{"qwen-audio-4-tts": "prompt"}}}
	estimate := (MediaEstimator{}).Estimate(input)
	if estimate.BillableUnits == nil || *estimate.BillableUnits != 4 {
		t.Fatal(estimate)
	}
}
