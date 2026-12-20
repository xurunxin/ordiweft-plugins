package modelpricing

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLiteLLMSupplementsExactCompatibleTariffAndPersists(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/lite" {
			_, _ = w.Write([]byte(`{"model":{"litellm_provider":"anthropic","mode":"chat","input_cost_per_token":0.000003,"output_cost_per_token":0.000015,"cache_read_input_token_cost":0.0000003,"cache_creation_input_token_cost":0.00000375,"source":"https://platform.claude.com/docs/en/about-claude/pricing"},"wrong":{"litellm_provider":"openai","mode":"chat","input_cost_per_token":0.000003,"output_cost_per_token":0.000015,"cache_read_input_token_cost":0,"source":"https://developers.openai.com/api/docs/pricing"},"conflict":{"litellm_provider":"anthropic","mode":"chat","input_cost_per_token":0.000004,"output_cost_per_token":0.000015,"cache_read_input_token_cost":0,"source":"https://platform.claude.com/docs/en/about-claude/pricing"}}`))
			return
		}
		_, _ = w.Write([]byte(`{"anthropic":{"models":{"model":{"cost":{"input":3,"output":15}},"wrong":{"cost":{"input":3,"output":15}},"conflict":{"cost":{"input":3,"output":15}}}}}`))
	}))
	defer server.Close()
	path := filepath.Join(t.TempDir(), "prices.json")
	c := NewPersistent(path)
	c.url, c.liteURL = server.URL, server.URL+"/lite"
	q := c.Lookup(context.Background(), "anthropic", "model")
	if q.Cost == nil || q.Cost.CacheRead == nil || q.Cost.CacheWrite == nil || string(*q.Cost.CacheRead) != "0.3" || string(*q.Cost.CacheWrite) != "3.75" || q.Cost.Sources["cache_read"] != "litellm" {
		t.Fatalf("missing exact compatible cache prices: %+v", q)
	}
	for _, model := range []string{"wrong", "conflict"} {
		got := c.Lookup(context.Background(), "anthropic", model)
		if got.Cost == nil || got.Cost.CacheRead != nil {
			t.Fatalf("cross-provider or incompatible tariff mixed: %+v", got)
		}
	}
	restored := NewPersistent(path)
	got := restored.Lookup(context.Background(), "anthropic", "model")
	if got.Cost == nil || got.Cost.CacheWrite == nil || string(*got.Cost.CacheWrite) != "3.75" {
		t.Fatal("public cache did not survive restart", got)
	}
	// Returned supplementation cannot mutate the primary or secondary catalogs.
	*got.Cost.CacheWrite = json.Number("99")
	if next := restored.Lookup(context.Background(), "anthropic", "model"); string(*next.Cost.CacheWrite) != "3.75" {
		t.Fatal("lookup changed frozen/cache data", next)
	}
	restored.lite.checked = time.Now().Add(-8 * 24 * time.Hour)
	restored.lite.attempted = time.Now()
	if expired := restored.Lookup(context.Background(), "anthropic", "model"); expired.Cost.CacheRead != nil {
		t.Fatal("expired supplementary cache price accepted", expired)
	}
}

func TestImageAndVideoOfficialEstimates(t *testing.T) {
	for _, tc := range []struct {
		model, quality, size string
		tokens               int64
	}{
		{"gpt-image-2.6-flare", "low", "1024x1024", 823},
		{"gpt-image-2.5-flare", "medium", "1024x1024", 439},
		{"gpt-image-2", "high", "1024x1024", 7024},
		{"gpt-image-1.5", "high", "1536x1024", 6208},
	} {
		got, ok := ImageOutputTokens(tc.model, tc.quality, tc.size)
		if !ok || got != tc.tokens {
			t.Fatalf("official calculator %s %s %s: %d, want %d", tc.model, tc.quality, tc.size, got, tc.tokens)
		}
	}
	if _, ok := ImageOutputTokens("gpt-image-2.6-flare", "auto", "1024x1024"); ok {
		t.Fatal("auto quality became a complete total")
	}
	if _, ok := ImageOutputTokens("gpt-image-2.6-flare", "low", "auto"); ok {
		t.Fatal("auto geometry became a complete total")
	}
	for _, model := range []string{"gpt-image-future", "gpt-image-2.6-future", "gpt-image-2.5-flare-future", "gpt-image-1-mini"} {
		if _, ok := ImageOutputTokens(model, "low", "1024x1024"); ok {
			t.Fatalf("%s inherited an unverified token formula", model)
		}
	}
	for _, tc := range []struct {
		model, resolution, ratio string
		output, input, tokens    int64
	}{
		{"seedance-2.5-auto", "720p", "16:9", 5000, 0, 108000},
		{"seedance-2.5-auto", "480p", "16:9", 5000, 0, 48038},
		{"doubao-seedance-2-0-260128", "480p", "9:16", 5000, 0, 50220},
		{"seedance-2.5-auto", "4k", "21:9", 5000, 0, 972027},
		{"seedance-2.5-auto", "720p", "16:9", 5000, 2000, 194400},
		{"seedance-2.5-auto", "720p", "16:9", 5000, 5000, 216000},
		{"seedance-2.5-auto", "720p", "16:9", 10000, 2000, 259200},
	} {
		got, ok := SeedanceVideoTokens(tc.model, tc.resolution, tc.ratio, tc.output)
		if tc.input != 0 {
			got, ok = SeedanceReferencePreviewTokens(tc.model, tc.resolution, tc.ratio, tc.output, tc.input)
		}
		if !ok || got != tc.tokens {
			t.Fatalf("%s %s %s output=%d input=%d: got %d, want %d", tc.model, tc.resolution, tc.ratio, tc.output, tc.input, got, tc.tokens)
		}
	}
}

func TestPublicPricingSourcesLive(t *testing.T) {
	if os.Getenv("ORDIWEFT_PRICING_LIVE") != "1" {
		t.Skip("explicit public metadata-only verification required")
	}
	c := New()
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	if err := c.Refresh(ctx); err != nil {
		t.Log(err)
	}
	for _, source := range c.Sources() {
		if source.Entries == 0 || source.Failed {
			t.Fatalf("public source did not validate: %+v", source)
		}
		t.Logf("%s: %d validated entries", source.ID, source.Entries)
	}
}
