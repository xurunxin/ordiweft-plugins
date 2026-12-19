package modelpricing

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"time"
)

func TestInputsCachedUsesExactProviderAndModelWithoutTariffFallback(t *testing.T) {
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.Header().Set("ETag", "media-v1")
		_, _ = w.Write([]byte(`{"openai":{"models":{"astra":{"id":"astra","attachment":true,"tool_call":false,"modalities":{"input":["text","image","audio","pdf"],"output":["video"]}}}},"gateway":{"models":{"openai/astra":{"canonical_model_id":"openai/astra","modalities":{"input":["text","image"]}},"alias":{"canonical_model_id":"openai/astra"}}}}`))
	}))
	defer server.Close()
	path := filepath.Join(t.TempDir(), "public-prices.json")
	c := NewPersistent(path)
	c.url = server.URL
	if err := c.refreshModels(t.Context(), true); err != nil {
		t.Fatal(err)
	}
	for _, catalog := range []*Catalog{c, NewPersistent(path)} {
		claims := catalog.InputsCached("openai", "astra")
		if claims.Attachment == nil || !*claims.Attachment || claims.ToolCall == nil || *claims.ToolCall {
			t.Fatalf("missing flags %+v", claims)
		}
		clear(claims.Modalities)
		*claims.ToolCall = true
		*claims.Attachment = false
		again := catalog.InputsCached("openai", "astra")
		if *again.ToolCall || !*again.Attachment {
			t.Fatal("a caller mutated the cache")
		}
		for _, tc := range []struct {
			provider, model string
			want            []string
		}{
			{"openai", "astra", []string{"text", "image", "audio", "pdf"}},
			{"gateway", "openai/astra", []string{"text", "image"}},
			{"gateway", "astra", nil}, {"gateway", "alias", nil}, {"gateway", "OpenAI/astra", nil}, {"openai", "openai/astra", nil},
		} {
			if got := catalog.InputsCached(tc.provider, tc.model).Modalities; !slices.Equal(got, tc.want) {
				t.Errorf("%s %s = %v", tc.provider, tc.model, got)
			}
		}
		catalog.models.checked = time.Now().Add(-8 * 24 * time.Hour)
		if got := catalog.InputsCached("openai", "astra"); got.Modalities != nil || got.ToolCall != nil || got.Attachment != nil {
			t.Fatal("expired", got)
		}
	}
	if requests.Load() != 1 {
		t.Fatal("unexpected metadata request")
	}
}
