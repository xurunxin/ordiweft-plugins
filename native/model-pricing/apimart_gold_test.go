package modelpricing

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestGoldSupplement(t *testing.T) {
	for _, tc := range []struct{ id, upstream, res, size, quality, format, tier, want string }{
		{"mai-image-2.7", "", "2K", "", "", "", "", "0.112"},
		{"mai-image-2.7-flash", "", "1K", "", "", "", "", "0.0088"},
		{"mai-image-2.7", "", "4K", "", "", "", "", ""},
		{"gemini-nano-banana-3-mask", "gemini-nano-banana-3", "2K", "", "", "", "1K", "0.02688"},
		{"gemini-nano-banana-3-mask", "gemini-nano-banana-3", "2K", "", "", "", "", ""},
		{"gemini-nano-banana-3-svg", "gemini-nano-banana-3", "2K", "", "", "", "", ""},
		{"gpt-image-2.6-flare", "", "1k", "1:1", "low", "png", "", "0.019776"},
		{"gpt-image-2.5-flare", "", "1k", "1:1", "low", "png", "", "0.004704"},
		{"gpt-image-2.6-sunburst", "", "4k", "", "auto", "webp", "", "0.569256"},
		{"gpt-image-2.6-flare", "", "1k", "1:1", "low", "svg", "", ""},
		{"gpt-image-2.6-flare", "", "1k", "1:1@4k", "low", "png", "", ""},
		{"wan2.7-extend", "wan2.7", "720P", "", "", "", "", "0.0664"},
		{"wan2.6-template", "wan2.6", "720p", "", "", "", "", ""},
		{"MiniMax-Hailuo-2.3", "", "768p", "", "", "", "", "0.0488"},
	} {
		id := tc.upstream
		if id == "" {
			id = tc.id
		}
		spec := &aigc.PricingSpec{Provider: "apimart", Model: id, Currency: "USD"}
		p := map[string]string{"resolution": tc.res, "size": tc.size, "quality": tc.quality, "output_format": tc.format, "input_image_tier": tc.tier}
		got := SupplementalPrice("apimart", tc.id, spec, p, nil)
		if tc.want == "" {
			if got != nil {
				t.Errorf("unexpected price %s %v", tc.id, got)
			}
			continue
		}
		if got == nil || got.Rules[0].Components[0].Rate != tc.want {
			t.Errorf("%s %v: %v", tc.id, p, got)
			continue
		}
		if strings.HasPrefix(id, "gpt-image-2.") && got.Rules[0].Components[1].Rate != "0.0098304" {
			t.Fatal(got)
		}
		if SupplementalPrice("other", tc.id, spec, p, nil) != nil {
			t.Fatal("leaked provider rate")
		}
	}
}

func TestGoldRefreshEmptyManifestAndFixedCounts(t *testing.T) {
	c := New()
	c.SetAPIMartModels(func() []*aigc.PricingSpec {
		return []*aigc.PricingSpec{{Model: "mai-image-2.7", Provider: "apimart", Currency: "USD"}}
	})
	c.http.Transport = apimartTransport(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"success":true,"data":{"model_name":"mai-image-2.7","resolution_paid_prices":{"1K":0.028,"2K":0.123}}}`))}, nil
	})
	if err := c.refreshAPIMart(context.Background()); err != nil {
		t.Fatal(err)
	}
	c.publishOfficialRates()
	if r := c.OfficialRates()[RateKey("apimart", "mai-image-2.7", "apimart:resolution_paid_prices:2K", "image")]; r != "0.123" {
		t.Fatal(r)
	}
	record := map[string]any{"model_name": "midjourney", "action_paid_prices": map[string]any{"video": map[string]any{"720p": json.Number("0.4")}}}
	path := "apimart:action_paid_prices:video:720p:*"
	if r, ok := apimartRate(record, path+"4"); !ok || r != "1.6" {
		t.Fatal(r)
	}
	if _, ok := apimartRate(record, path+"3"); ok {
		t.Fatal("unsupported quantity")
	}
	record["model_name"] = "unknown"
	if _, ok := apimartRate(record, path+"4"); ok {
		t.Fatal("unknown tariff")
	}
}

func TestHyFlashOfficialOrigin(t *testing.T) {
	c := New()
	c.models.checked = time.Now()
	c.models.data = map[string]provider{
		"opencode-go":      {Models: map[string]model{"hy4-flash": {Canonical: "tencent/hy4-flash", Cost: testCost("7", "8", "0")}}},
		"tencent-tokenhub": {Models: map[string]model{"hy4-flash": {ID: "hy4-flash", Cost: testCost("0.07", "0.281", "0.003")}}},
	}
	q := c.LookupCached("opencode-go", "hy4-flash")
	if q.Provider != "tencent-tokenhub" || q.Cost == nil || *q.Cost.Input != "0.07" {
		t.Fatalf("%+v", q)
	}
	delete(c.models.data, "tencent-tokenhub")
	if c.LookupCached("opencode-go", "hy4-flash").Cost != nil {
		t.Fatal("reseller price substituted")
	}
}
