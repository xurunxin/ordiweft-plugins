package modelpricing

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type publicCache struct {
	InputVersion int                                   `json:"inputVersion,omitempty"`
	Data         map[string]provider                   `json:"data"`
	Checked      time.Time                             `json:"checked"`
	ETag         string                                `json:"etag"`
	Official     map[string]OfficialSnapshot           `json:"official"`
	Lite         map[string]map[string]json.RawMessage `json:"lite"`
	LiteChecked  time.Time                             `json:"liteChecked"`
	LiteETag     string                                `json:"liteETag"`
}

// NewPersistent stores only public tariffs, independently of frozen job prices.
func NewPersistent(path string) *Catalog {
	c := New()
	c.cachePath = path
	f, err := os.Open(path)
	if err != nil {
		return c
	}
	defer f.Close()
	var cache publicCache
	if json.NewDecoder(io.LimitReader(f, 40<<20)).Decode(&cache) == nil && !cache.Checked.After(time.Now().Add(time.Minute)) {
		c.models.data, c.models.checked, c.models.etag = cache.Data, cache.Checked, cache.ETag
		// Old snapshots dropped modalities. A 304 would keep that omission
		// forever, so the next scheduled fetch must download a complete feed.
		if cache.InputVersion == 0 {
			c.models.etag = ""
		}
		if cache.Official != nil {
			c.official = cache.Official
		}
		if !cache.LiteChecked.After(time.Now().Add(time.Minute)) {
			c.lite.data, c.lite.checked, c.lite.etag = cache.Lite, cache.LiteChecked, cache.LiteETag
		}
	}
	c.publishOfficialRates()
	return c
}

func (c *Catalog) saveCache() {
	if c.cachePath == "" {
		return
	}
	c.cacheMu.Lock()
	defer c.cacheMu.Unlock()
	c.mu.Lock()
	snapshot := publicCache{InputVersion: 1, Data: c.models.data, Checked: c.models.checked, ETag: c.models.etag, Official: maps.Clone(c.official), Lite: c.lite.data, LiteChecked: c.lite.checked, LiteETag: c.lite.etag}
	c.mu.Unlock()
	data, err := json.Marshal(snapshot)
	if err != nil {
		return
	}
	f, err := os.CreateTemp(filepath.Dir(c.cachePath), ".public-pricing-*")
	if err != nil {
		return
	}
	name := f.Name()
	defer os.Remove(name)
	if _, err = f.Write(data); err != nil {
		f.Close()
		return
	}
	if f.Close() != nil {
		return
	}
	_ = os.Rename(name, c.cachePath)
}

// Refresh has a five-minute metadata backoff, including manual refreshes.
// Each official source validates independently; a failure never clears good data.
func (c *Catalog) Refresh(ctx context.Context) error {
	result := errors.Join(c.refreshAPIMart(ctx), c.refreshModels(ctx, true), c.refreshSupplement(ctx, true))
	now := time.Now()
	c.mu.Lock()
	for _, source := range officialSources {
		old := c.official[source.id]
		if now.Sub(old.Checked) < 24*time.Hour || now.Sub(old.Attempted) < 5*time.Minute {
			continue
		}
		old.Attempted = now
		c.official[source.id] = old
		// Official pages are independent of LLM lookup. Do not hold the catalog
		// lock across these reads; the attempt stamp coalesces each source.
		c.mu.Unlock()
		rates, err := c.readOfficial(ctx, source)
		c.mu.Lock()
		if !c.official[source.id].Attempted.Equal(now) {
			continue
		}
		old.Failed = err != nil
		if err == nil {
			old.Rates, old.Checked = rates, now
		}
		c.official[source.id] = old
		result = errors.Join(result, err)
	}
	c.publishOfficialRates()
	c.mu.Unlock()
	c.saveCache()
	return result
}

func (c *Catalog) Maintain(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		_ = c.Refresh(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (c *Catalog) Sources() []SourceStatus {
	c.mu.Lock()
	defer c.mu.Unlock()
	count := 0
	for _, p := range c.models.data {
		count += len(p.Models)
	}
	stamp := func(t time.Time) int64 {
		if t.IsZero() {
			return 0
		}
		return t.UnixMilli()
	}
	out := []SourceStatus{{ID: "models.dev", URL: SourceURL, CheckedAt: stamp(c.models.checked), Stale: time.Since(c.models.checked) >= 24*time.Hour, Failed: c.models.failed, Entries: count}}
	out = append(out, SourceStatus{ID: "litellm", URL: LiteLLMURL, CheckedAt: stamp(c.lite.checked), Stale: time.Since(c.lite.checked) >= 24*time.Hour, Failed: c.lite.failed, Entries: len(c.lite.data)})
	for _, source := range officialSources {
		s := c.official[source.id]
		out = append(out, SourceStatus{ID: source.id, URL: source.url, CheckedAt: stamp(s.Checked), Stale: time.Since(s.Checked) >= 24*time.Hour, Failed: s.Failed, Entries: len(s.Rates)})
	}
	return out
}

// OfficialRates is a nonblocking read suitable for freezing inside a transaction.
func (c *Catalog) OfficialRates() map[string]string {
	data, _ := c.officialRates.Load().(map[string]string)
	out := make(map[string]string, len(data))
	for key, value := range data {
		out[key] = value
	}
	return out
}

func (c *Catalog) publishOfficialRates() {
	out := map[string]string{}
	for _, s := range c.official {
		if s.Checked.IsZero() || time.Since(s.Checked) > 7*24*time.Hour {
			continue
		}
		for key, value := range s.Rates {
			out[key] = value
			parts := strings.SplitN(key, "/", 3)
			if len(parts) == 3 {
				out["_checked/"+parts[0]+"/"+parts[1]] = s.Checked.UTC().Format("2006-01-02")
			}
		}
	}
	c.officialRates.Store(out)
}

func (c *Catalog) readOfficial(ctx context.Context, source officialSource) (map[string]string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, source.url, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, errors.New("official_pricing_http")
	}
	limit := int64(2 << 20)
	if source.id == "dashscope" || strings.HasPrefix(source.id, "dashscope-") {
		limit = 8 << 20
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, errors.New("official_pricing_size")
	}
	return source.parse(string(data))
}
