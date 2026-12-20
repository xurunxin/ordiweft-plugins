package modelpricing

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCatalogProviderIdentityAndRefreshFailure(t *testing.T) {
	var requests atomic.Int32
	var fail atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if fail.Load() {
			w.WriteHeader(503)
			return
		}
		w.Header().Set("ETag", "tariff-v1")
		if r.Header.Get("If-None-Match") == "tariff-v1" {
			w.WriteHeader(304)
			return
		}
		_, _ = w.Write([]byte(`{"openai":{"models":{"tiny-model":{"cost":{"input":1e-3,"output":0}},"only-model":{"cost":{"input":0,"output":0}},"gpt-5":{"cost":{"input":1.25,"output":10,"cache_read":0.125}},"origin-model":{"canonical_model_id":"openai/origin-model","cost":{"input":1,"output":2}}}},"azure":{"models":{"regional-model":{"canonical_model_id":"openai/origin-model","cost":{"input":6,"output":7}}}},"reseller":{"models":{"orphan-model":{"cost":{"input":1,"output":2}},"gpt-5":{"cost":{"input":2,"output":20}},"origin-model":{"canonical_model_id":"openai/origin-model","cost":{"input":3,"output":4}},"tiny-model":{"cost":{"input":1e-3,"output":0}},"only-model":{"cost":{"input":0,"output":0}}}}}`))
	}))
	defer server.Close()
	c := New()
	c.url = server.URL
	c.lite.attempted = time.Now()
	q := c.Lookup(context.Background(), "openai", "gpt-5")
	if q.Provider != "openai" || q.Cost == nil || string(*q.Cost.Input) != "1.25" {
		t.Fatal(q)
	}
	*q.Cost.Input = "999" // The returned snapshot cannot mutate the cached catalog.
	if got := c.Lookup(context.Background(), "openai", "gpt-5"); string(*got.Cost.Input) != "1.25" {
		t.Fatal(got)
	}
	if got := c.Lookup(context.Background(), "custom", "gpt-5"); got.Cost == nil || got.Provider != "openai" || string(*got.Cost.Input) != "1.25" {
		t.Fatal("exact original API tariff not selected", got)
	}
	if got := c.Lookup(context.Background(), "custom", "openai/gpt-5"); got.Provider != "openai" {
		t.Fatal(got)
	}
	if got := c.Lookup(context.Background(), "custom", "origin-model"); got.Provider != "openai" || string(*got.Cost.Input) != "1" {
		t.Fatal("canonical API tariff not selected", got)
	}
	if got := c.Lookup(context.Background(), "reseller", "origin-model"); got.Provider != "openai" || string(*got.Cost.Input) != "1" {
		t.Fatal("reseller tariff replaced official model tariff", got)
	}
	if got := c.Lookup(context.Background(), "azure", "azure/regional-model"); got.Provider != "azure" || string(*got.Cost.Input) != "6" {
		t.Fatal("official cloud tariff replaced by the lab's regional price", got)
	}
	if got := c.Lookup(context.Background(), "azure", "openai/gpt-5"); got.Cost != nil || got.Provider != "azure" {
		t.Fatal("missing cloud tariff borrowed a lab price", got)
	}
	if got := c.Lookup(context.Background(), "custom", "tiny-model"); got.Cost == nil || string(*got.Cost.Input) != "0.001" {
		t.Fatal("scientific rate lost precision", got)
	}
	if got := c.Lookup(context.Background(), "custom", "only-model"); got.Cost == nil || string(*got.Cost.Input) != "0" {
		t.Fatal("explicit free tariff lost", got)
	}
	if got := c.Lookup(context.Background(), "reseller", "orphan-model"); got.Cost != nil {
		t.Fatal("unattributed reseller price became official", got)
	}
	if got := c.Lookup(context.Background(), "openai", "gpt-5-future"); got.Cost != nil {
		t.Fatal("guessed a model version", got)
	}
	if requests.Load() != 1 {
		t.Fatal("metadata fetched per model", requests.Load())
	}
	c.models.checked = time.Now().Add(-25 * time.Hour)
	c.models.attempted = time.Time{}
	fail.Store(true)
	if got := c.Lookup(context.Background(), "openai", "gpt-5"); !got.Stale || got.Cost == nil {
		t.Fatal("last good tariff lost", got)
	}
	// Join the stale lookup's refresh before advancing the fixture clock.
	_ = c.refreshModels(context.Background(), true)
	c.models.checked = time.Now().Add(-8 * 24 * time.Hour)
	if got := c.Lookup(context.Background(), "openai", "gpt-5"); got.Cost != nil {
		t.Fatal("expired tariff used", got)
	}
	fail.Store(false)
	c.models.attempted = time.Time{}
	if got := c.Lookup(context.Background(), "openai", "gpt-5"); got.Stale || got.Cost == nil {
		t.Fatal("304 did not revalidate catalog", got)
	}
}

func TestCatalogUsesDeepSeekStandardPriceAndExplicitContextTier(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		const cost = `{"input":0.3,"output":1.2,"context_over_200k":{"input":0.6,"output":2.4},"tiers":[{"input":0.6,"output":2.4,"tier":{"size":512000,"type":"context"}}]}`
		_, _ = w.Write([]byte(`{"deepseek":{"models":{"deepseek-flash":{"cost":{"input":0.15,"output":0.6,"cache_read":0.003}}}},"minimax":{"models":{"MiniMax-M3":{"cost":` + cost + `},"other-model":{"cost":` + cost + `}}}}`))
	}))
	defer server.Close()
	c := New()
	c.url = server.URL
	c.lite.attempted = time.Now()
	q := c.Lookup(context.Background(), "deepseek", "deepseek-flash")
	if q.Cost == nil || *q.Cost.Input != "0.30" || *q.Cost.Output != "1.20" || *q.Cost.CacheRead != "0.006" {
		t.Fatal("a discounted rate replaced the standard tariff", q)
	}
	q = c.Lookup(context.Background(), "minimax", "MiniMax-M3")
	if q.Cost == nil || q.Cost.Over200K != nil || len(q.Cost.Tiers) != 1 || q.Cost.Tiers[0].Tier.Size != 512000 {
		t.Fatal("compatibility field duplicated the explicitly published threshold", q)
	}
	if q := c.Lookup(context.Background(), "minimax", "other-model"); q.Cost == nil || q.Cost.Over200K == nil {
		t.Fatal("unrelated model lost its published 200k tier", q)
	}
}

func TestCatalogRejectsMalformedOrEmptyRefresh(t *testing.T) {
	for _, body := range []string{`null`, `{}`, `{"x":{"models":{}}}`, `{"x":{"models":{"m":{"cost":{"input":"free","output":1}}}}}`, `{"x":{"models":{"m":{"cost":{"input":-1,"output":1}}}}}`, `{"x":{"models":{"m":{"cost":{"input":1}}}}}`} {
		t.Run(body, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(body)) }))
			defer server.Close()
			c := New()
			c.url = server.URL
			c.lite.attempted = time.Now()
			if q := c.Lookup(context.Background(), "x", "m"); q.Cost != nil || q.Reason == "" {
				t.Fatal(q)
			}
		})
	}
}

func TestSlowPriceRefreshServesLastVerifiedQuote(t *testing.T) {
	entered, release := make(chan struct{}), make(chan struct{})
	unblock := sync.OnceFunc(func() { close(release) })
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		price := "1"
		if requests.Add(1) == 2 {
			close(entered)
			<-release
			price = "2"
		}
		_, _ = w.Write([]byte(`{"openai":{"models":{"sample":{"cost":{"input":` + price + `,"output":5}}}}}`))
	}))
	defer server.Close()
	defer unblock()
	path := filepath.Join(t.TempDir(), "public.json")
	c := NewPersistent(path)
	c.url = server.URL
	c.lite.checked = time.Now()
	first := c.Lookup(t.Context(), "openai", "sample")
	if first.Cost == nil || *first.Cost.Input != "1" {
		t.Fatal(first)
	}
	ts := time.Now().Add(-25 * time.Hour)
	c.models.checked, c.models.attempted = ts, ts
	completed := make(chan error, 1)
	go func() { completed <- c.refreshModels(t.Context(), true) }()
	select {
	case <-entered:
	case <-time.After(time.Second):
		t.Fatal("refresh never fetched")
	}
	observed := make(chan Quote, 1)
	go func() {
		_ = c.Sources()
		observed <- c.Lookup(t.Context(), "openai", "sample")
	}()
	select {
	case q := <-observed:
		if q.Cost == nil || *q.Cost.Input != "1" || !q.Stale || q.CheckedAt != ts.UnixMilli() || q.Source != "models.dev" {
			t.Fatal(q)
		}
	case <-time.After(time.Second):
		t.Fatal("cached quote blocked on the upstream response")
	}
	unblock()
	if err := <-completed; err != nil {
		t.Fatal(err)
	}
	next := NewPersistent(path).Lookup(t.Context(), "openai", "sample")
	if requests.Load() != 2 || next.Stale || next.Cost == nil || *next.Cost.Input != "2" || *first.Cost.Input != "1" {
		t.Fatal(requests.Load(), next, first)
	}
}
