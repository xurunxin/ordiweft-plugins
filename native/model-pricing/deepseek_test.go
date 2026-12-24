package modelpricing

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func numRate(s string) *json.Number {
	n := json.Number(s)
	return &n
}

func testCost(input, output, cacheRead string) *Cost {
	return &Cost{Rates: Rates{Input: numRate(input), Output: numRate(output), CacheRead: numRate(cacheRead)}}
}

func deepSeekFeedFixture() map[string]provider {
	// Mirrors live models.dev: official deepseek lists deepseek-flash with an
	// off-peak cost while channel canonical IDs point at dated release IDs that
	// do not exist under deepseek on models.dev.
	return map[string]provider{
		"deepseek": {
			Models: map[string]model{
				"deepseek-flash":  {ID: "deepseek-flash", Cost: testCost("0.15", "0.6", "0.003")},
				"deepseek-v4-pro": {ID: "deepseek-v4-pro", Cost: testCost("0.66", "1.98", "0.022")},
			},
		},
		"opencode-go": {
			Models: map[string]model{
				"deepseek-v4.1-flash": {ID: "deepseek-v4.1-flash", Canonical: "deepseek/deepseek-v4.1-flash-1214", Cost: testCost("0.15", "0.6", "0.003")},
				"deepseek-v4-pro":     {ID: "deepseek-v4-pro", Canonical: "deepseek/deepseek-v4-pro", Cost: testCost("0.66", "1.98", "0.022")},
			},
		},
		"other": {
			Models: map[string]model{
				"unknown-dated": {ID: "unknown-dated", Canonical: "deepseek/deepseek-unknown-20990101", Cost: testCost("0.2", "0.8", "0.002")},
			},
		},
	}
}

func assertFlashStandardQuote(t *testing.T, q Quote, wantModel string) {
	t.Helper()
	if q.Cost == nil || q.Cost.Input == nil || q.Cost.Output == nil || q.Cost.CacheRead == nil {
		t.Fatalf("expected non-pending standard tariff quote, got %+v", q)
	}
	if *q.Cost.Input != "0.30" || *q.Cost.Output != "1.20" || *q.Cost.CacheRead != "0.006" {
		t.Fatalf("discounted or wrong tariff used: input=%s output=%s cacheRead=%s", *q.Cost.Input, *q.Cost.Output, *q.Cost.CacheRead)
	}
	if q.Source != "deepseek.standard" || q.Reason != "" {
		t.Fatalf("unexpected quote source or reason: %+v", q)
	}
	if wantModel != "" && (q.Provider != "deepseek" || q.Model != wantModel) {
		t.Fatalf("canonical target mismatch: got provider=%s model=%s want model=%s", q.Provider, q.Model, wantModel)
	}
}

func TestDeepSeekV41FlashStandardTariffAcrossChannelAndCanonical(t *testing.T) {
	c := New()
	c.models.data = deepSeekFeedFixture()
	c.models.checked = time.Now()

	// Channel call (the production failure shape: opencode-go/deepseek-v4.1-flash).
	assertFlashStandardQuote(t, c.LookupCached("opencode-go", "deepseek-v4.1-flash"), "deepseek-v4.1-flash-1214")

	// Direct official and canonical aliases.
	assertFlashStandardQuote(t, c.LookupCached("deepseek", "deepseek-flash"), "deepseek-flash")
	assertFlashStandardQuote(t, c.LookupCached("deepseek", "deepseek-v4.1-flash"), "deepseek-v4.1-flash")
	assertFlashStandardQuote(t, c.LookupCached("deepseek", "deepseek-v4.1-flash-1214"), "deepseek-v4.1-flash-1214")
	assertFlashStandardQuote(t, c.LookupCached("deepseek", "deepseek/deepseek-v4.1-flash-1214"), "deepseek-v4.1-flash-1214")

	// Existing official model resolution still works.
	if q := c.LookupCached("opencode-go", "deepseek-v4-pro"); q.Cost == nil {
		t.Fatalf("deepseek-v4-pro lost its quote: %+v", q)
	}

	// Never invent tariffs for unknown canonical releases or unknown models.
	if q := c.LookupCached("other", "unknown-dated"); q.Cost != nil {
		t.Fatalf("invented a price for an unknown canonical model: %+v", q)
	}
	if q := c.LookupCached("opencode-go", "nonexistent"); q.Cost != nil {
		t.Fatalf("invented a price for a missing model: %+v", q)
	}
}

func TestDeepSeekV41FlashHTTPFeedLookup(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(deepSeekFeedFixture())
	}))
	defer server.Close()
	c := New()
	c.url = server.URL
	c.lite.attempted = time.Now()
	ctx := context.Background()
	assertFlashStandardQuote(t, c.Lookup(ctx, "opencode-go", "deepseek-v4.1-flash"), "deepseek-v4.1-flash-1214")
	assertFlashStandardQuote(t, c.LookupCached("opencode-go", "deepseek-v4.1-flash"), "deepseek-v4.1-flash-1214")
}
