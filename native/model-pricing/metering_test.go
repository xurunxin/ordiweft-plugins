package modelpricing

import (
	"math"
	"slices"
	"testing"
)

func TestCoverageScopesAndInvalidReceipts(t *testing.T) {
	e := MediaEstimator{}
	axes := e.Coverage("volcengine", ArkSeedAudio15, "", []string{"image", "audio"}).Axes
	if !slices.Contains(axes, "input_mode") || !slices.Contains(axes, "reference_image_count") || slices.Contains(axes, "reference_video_count") {
		t.Fatal(axes)
	}
	if len(e.Coverage("unknown", ArkSeedAudio15, "", []string{"image"}).Axes) != 0 {
		t.Fatal("provider-specific dimensions leaked")
	}
	if !slices.Contains(e.Coverage("subscription", "alias", "gpt-image", nil).Axes, "output_format") {
		t.Fatal("pricing alias lost its format")
	}
	if n, ok := e.FrameTokens(1024, 768, 30); !ok || n != 23040 {
		t.Fatal(n, ok)
	}
	for _, invalid := range [][3]int{{0, 1024, 1}, {1024, 0, 1}, {1024, 1024, 3601}} {
		if _, ok := e.FrameTokens(invalid[0], invalid[1], invalid[2]); ok {
			t.Fatal(invalid)
		}
	}
	if in, out, ok := e.VideoDurations(1.5, 4.25); !ok || in != 1500 || out != 4250 {
		t.Fatal(in, out, ok)
	}
	for _, invalid := range []float64{-1, 0, 46, math.NaN()} {
		if _, _, ok := e.VideoDurations(0, invalid); ok {
			t.Fatal(invalid)
		}
	}
	if got := e.ImageCostMicros("gpt-image-2", []byte("{}"), "svg"); got != nil {
		t.Fatal("incomplete receipt charged")
	}
}

func TestSubscriptionMetadataRetainsStatusTopicAndLegacyEndpoint(t *testing.T) {
	c := SubscriptionCatalog()
	if !c.IsStatusTopic("chatgpt") || c.IsStatusTopic("low") || c.IsStatusTopic("") {
		t.Fatal("unexpected status topic")
	}
	p := c.Plans["chatgpt"]
	if p.StatusNotices["limited"] == "" || p.StatusNotices["review"] == "" {
		t.Fatal("missing warnings")
	}
	if _, ok := p.StatusNotices["recovery_required"]; ok {
		t.Fatal("unconfirmed status marked resolved")
	}
	if v, ok := p.StatusNotices["stored"]; !ok || v != "" {
		t.Fatal("verified recovery was lost")
	}
	if len(c.LegacyPlans) != 1 || c.LegacyPlans[0].Name != "minimax-plan" || !c.Plans["opencode-go"].MonthlyRequired {
		t.Fatal(c)
	}
}
