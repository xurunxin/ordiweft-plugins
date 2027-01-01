// Package modelpricing reads public API tariffs; it never invokes a model.
package modelpricing

import (
	"context"
	"encoding/json"
	"math/big"
	"net/http"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

const SourceURL = "https://models.dev/api.json"

type model struct {
	ID         string `json:"id"`
	Canonical  string `json:"canonical_model_id"`
	Cost       *Cost  `json:"cost"`
	Attachment *bool  `json:"attachment,omitempty"`
	ToolCall   *bool  `json:"tool_call,omitempty"`
	Modalities *struct {
		Input []string `json:"input"`
	} `json:"modalities,omitempty"`
}

type provider struct {
	Doc    string           `json:"doc"`
	Models map[string]model `json:"models"`
}

// InputsCached shares the models.dev download, expiry and ETag with tariffs.
// A reseller can expose fewer modalities than its upstream model. In particular
// do not strip namespaces, resolve canonical IDs or search other providers.
func (c *Catalog) InputsCached(providerID, modelID string) InputCapabilities {
	if c == nil || providerID == "" || modelID == "" {
		return InputCapabilities{}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.models.checked.IsZero() || time.Since(c.models.checked) > 7*24*time.Hour {
		return InputCapabilities{}
	}
	m, ok := c.models.data[providerID].Models[modelID]
	if !ok || m.ID != "" && m.ID != modelID {
		return InputCapabilities{}
	}
	var inputs InputCapabilities
	if m.Attachment != nil {
		v := *m.Attachment
		inputs.Attachment = &v
	}
	if m.ToolCall != nil {
		v := *m.ToolCall
		inputs.ToolCall = &v
	}
	if m.Modalities == nil || m.Modalities.Input == nil {
		return inputs
	}
	inputs.Modalities = make([]string, 0, len(m.Modalities.Input))
	for _, input := range m.Modalities.Input {
		switch input {
		case "text", "image", "audio", "video", "pdf":
			inputs.Modalities = append(inputs.Modalities, input)
		}
	}
	return inputs
}

// Catalog coalesces refreshes, backs off failed metadata reads, and retains the
// last successful catalog for at most seven days. Each caller receives a copy.
type Catalog struct {
	mu        sync.Mutex
	http      http.Client
	url       string
	cacheMu   sync.Mutex
	models    priceFeed[provider]
	lite      priceFeed[map[string]json.RawMessage]
	cachePath string

	official      map[string]OfficialSnapshot
	officialRates atomic.Value
	liteURL       string
	apimartModels func() []*aigc.PricingSpec
}

// SetPricingManifests reads only activated, trusted model price manifests.
func (c *Catalog) SetPricingManifests(lookup func(string) []*aigc.PricingSpec) {
	c.apimartModels = func() []*aigc.PricingSpec { return lookup("apimart") }
}

// SetAPIMartModels supplies the trusted active manifest before maintenance starts.
func (c *Catalog) SetAPIMartModels(models func() []*aigc.PricingSpec) {
	c.apimartModels = models
}

func New() *Catalog {
	c := &Catalog{url: SourceURL, liteURL: LiteLLMURL, official: map[string]OfficialSnapshot{}, http: http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	c.officialRates.Store(map[string]string{})
	return c
}
func (c *Catalog) Lookup(ctx context.Context, providerID, modelID string) Quote {
	if published, ok := deepSeekStandardQuote(providerID, modelID); ok {
		return published
	}
	_ = c.refreshModels(ctx, false)
	_ = c.refreshSupplement(ctx, false)
	return c.LookupCached(providerID, modelID)
}

// LookupCached reads published rates and loaded feeds without network I/O.
// It is safe to use during a usage settlement or backfill transaction.
func (c *Catalog) LookupCached(providerID, modelID string) Quote {
	if published, ok := deepSeekStandardQuote(providerID, modelID); ok {
		return published
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	q := c.supplementLite(c.lookupModelsDev(providerID, modelID), providerID, modelID)
	if published, ok := c.miniMaxChinaQuote(providerID, modelID); ok {
		return published
	}
	if published, ok := openAIReleaseQuote(providerID, modelID, time.Now()); ok {
		return published
	}
	return q
}

// AuthorPrices freezes exact OpenAI model tariffs for an Images response
// whose provider-selected SVG author is only identified in the usage receipt.
func (c *Catalog) AuthorPrices() map[string]Quote {
	now := time.Now()
	quotes := openAIReleaseQuotes(now)
	if quotes == nil {
		quotes = make(map[string]Quote)
	}
	if c == nil {
		return quotes
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for id := range c.models.data["openai"].Models {
		if !strings.HasPrefix(id, "gpt-") || strings.HasPrefix(id, "gpt-image-") {
			continue
		}
		if _, exists := quotes[id]; !exists {
			q := c.supplementLite(c.lookupModelsDev("openai", id), "openai", id)
			if q.Cost != nil && q.Cost.Input != nil && q.Cost.Output != nil {
				quotes[id] = q
			}
		}
	}
	return quotes
}

func (c *Catalog) lookupModelsDev(providerID, modelID string) Quote {
	now := time.Now()
	q := Quote{Source: "models.dev", SourceURL: SourceURL, Reason: "模型 API 价格未匹配"}
	if officialTariffProvider(providerID) {
		q.Provider, q.Model = providerID, strings.TrimPrefix(modelID, providerID+"/")
	}
	if c.models.checked.IsZero() || now.Sub(c.models.checked) > 7*24*time.Hour {
		q.Reason = "模型价格目录暂不可用"
		return q
	}
	q.CheckedAt = c.models.checked.UnixMilli()
	q.Stale = now.Sub(c.models.checked) >= 24*time.Hour
	set := func(p, id string, m model) Quote {
		q.Provider = p
		q.Model = id
		q.Canonical = m.Canonical
		if c.models.data[p].Doc != "" {
			q.SourceURL = c.models.data[p].Doc
		}
		q.Cost = m.Cost
		q.Reason = ""
		if m.Cost == nil {
			q.Reason = "模型 API 价格未提供"
		}
		raw, _ := json.Marshal(q)
		var copy Quote
		_ = json.Unmarshal(raw, &copy)
		if copy.Cost != nil && !normalizeCost(copy.Cost) {
			copy.Cost = nil
			copy.Reason = "模型 API 单价无效或精度不支持"
		}
		removeDuplicateContextAlias(p, id, copy.Cost)
		return copy
	}
	resolveCanonical := func(m model) (Quote, bool) {
		p, id, ok := strings.Cut(m.Canonical, "/")
		if !ok {
			return Quote{}, false
		}
		// Tencent publishes this exact API id under TokenHub. Its rolling
		// canonical version can differ from the channel's release label.
		if p == "tencent" && id == "hy4-flash" && providerID == "opencode-go" && modelID == id {
			if api, exists := c.models.data["tencent-tokenhub"].Models[id]; exists && api.ID == id && api.Cost != nil {
				return set("tencent-tokenhub", id, api), true
			}
		}
		origin, ok := c.models.data[p].Models[id]
		if !ok || origin.Cost == nil {
			// models.dev keys current Flash releases under deepseek-flash, leaving
			// canonical dated IDs (deepseek-v4.1-flash-1214) without an entry. Use
			// the reviewed official standard tariff before declaring no price.
			if published, hit := deepSeekStandardQuote(p, id); hit {
				return published, true
			}
		}
		if !ok || origin.Cost == nil || !officialTariffProvider(p) {
			return Quote{Provider: p, Model: id, Canonical: m.Canonical, CheckedAt: q.CheckedAt, Stale: q.Stale, Source: "models.dev", SourceURL: SourceURL, Reason: "原厂 API 价格未提供"}, true
		}
		return set(p, id, origin), true
	}
	if p, id, ok := strings.Cut(modelID, "/"); ok && p != providerID && !officialTariffProvider(providerID) {
		if m, found := c.models.data[p].Models[id]; found {
			if q, matched := resolveCanonical(m); matched && !officialTariffProvider(providerID) {
				return q
			}
			if officialTariffProvider(p) {
				return set(p, id, m)
			}
			return q
		}
	}
	if p, ok := c.models.data[providerID]; ok {
		if m, ok := p.Models[modelID]; ok {
			if q, matched := resolveCanonical(m); matched && !officialTariffProvider(providerID) {
				return q
			}
			if officialTariffProvider(providerID) {
				return set(providerID, modelID, m)
			}
			q.Reason = "原厂 API 价格未提供"
			return q
		}
		if m, ok := p.Models[strings.TrimPrefix(modelID, providerID+"/")]; ok {
			if q, matched := resolveCanonical(m); matched && !officialTariffProvider(providerID) {
				return q
			}
			if officialTariffProvider(providerID) {
				return set(providerID, strings.TrimPrefix(modelID, providerID+"/"), m)
			}
			q.Reason = "原厂 API 价格未提供"
			return q
		}
	}
	// A qualified model ID identifies its canonical provider. Never pick the
	// cheapest reseller, strip arbitrary prefixes, or guess a model version.
	if officialTariffProvider(providerID) {
		return q
	}
	if p, id, ok := strings.Cut(modelID, "/"); ok {
		if m, ok := c.models.data[p].Models[id]; ok && officialTariffProvider(p) {
			return set(p, id, m)
		}
	}
	type candidate struct {
		p, id string
		m     model
	}
	matches := []candidate{}
	for p, v := range c.models.data {
		if !officialTariffProvider(p) {
			continue
		}
		for id, m := range v.Models {
			if id == modelID {
				matches = append(matches, candidate{p, id, m})
			}
		}
	}
	if len(matches) == 0 {
		return q
	}
	var canonical *candidate
	for i := range matches {
		m := &matches[i]
		if m.m.Canonical == m.p+"/"+m.id {
			if canonical != nil {
				canonical = nil
				break
			}
			canonical = m
		}
	}
	if canonical != nil {
		return set(canonical.p, canonical.id, canonical.m)
	}
	sort.Slice(matches, func(i, j int) bool { return matches[i].p < matches[j].p })
	first, _ := json.Marshal(matches[0].m.Cost)
	for _, m := range matches[1:] {
		other, _ := json.Marshal(m.m.Cost)
		if string(first) != string(other) {
			q.Reason = "模型价格存在多个渠道，请核对供应商 ID"
			return q
		}
	}
	m := matches[0]
	return set(m.p, m.id, m.m)
}

// Official regional and cloud endpoints have their own published tariffs. A
// model's lab identity must not replace a Beijing, Azure or Bedrock price.
func officialTariffProvider(id string) bool {
	switch id {
	case "openai", "anthropic", "google", "google-vertex", "google-vertex-anthropic", "alibaba", "alibaba-cn", "minimax", "minimax-cn", "volcengine", "byteplus", "deepseek", "moonshotai", "moonshotai-cn", "zhipuai", "zai", "xai", "mistral", "azure", "amazon-bedrock", "cohere":
		return true
	}
	return false
}

func normalizeRates(rates *Rates) bool {
	if rates.Input == nil || rates.Output == nil {
		return false
	}
	for _, number := range []*json.Number{rates.Input, rates.Output, rates.Reasoning, rates.CacheRead, rates.CacheWrite} {
		if number == nil {
			continue
		}
		if len(string(*number)) > 64 {
			return false
		}
		rate, ok := new(big.Rat).SetString(string(*number))
		if !ok || rate.Sign() < 0 || rate.Cmp(big.NewRat(1e12, 1)) >= 0 || !new(big.Rat).Mul(rate, big.NewRat(1e9, 1)).IsInt() {
			return false
		}
		*number = json.Number(strings.TrimRight(strings.TrimRight(rate.FloatString(9), "0"), "."))
	}
	return true
}

func normalizeCost(cost *Cost) bool {
	if !normalizeRates(&cost.Rates) {
		return false
	}
	if cost.Over200K != nil && !normalizeRates(cost.Over200K) {
		return false
	}
	thresholds := map[int64]bool{}
	for i := range cost.Tiers {
		tier := &cost.Tiers[i]
		if tier.Tier.Size < 0 || thresholds[tier.Tier.Size] || tier.Tier.Type != "" && tier.Tier.Type != "context" || !normalizeRates(&tier.Rates) {
			return false
		}
		thresholds[tier.Tier.Size] = true
	}
	return true
}

// These providers publish explicit thresholds for these exact catalog models.
func removeDuplicateContextAlias(provider, model string, cost *Cost) {
	if cost == nil || cost.Over200K == nil {
		return
	}
	var threshold int64
	switch {
	case (provider == "minimax" || provider == "minimax-cn") && model == "MiniMax-M3":
		threshold = 512000
	case provider == "openai" && (model == "gpt-6.3-astra" || model == "gpt-6.2-astra" || model == "gpt-6.2-sol"):
		threshold = 272000
	default:
		return
	}
	for _, tier := range cost.Tiers {
		if tier.Tier.Size == threshold && sameTokenRates(*cost.Over200K, tier.Rates) {
			cost.Over200K = nil
			return
		}
	}
}

func sameTokenRates(a, b Rates) bool {
	for _, pair := range [][2]*json.Number{{a.Input, b.Input}, {a.Output, b.Output}, {a.Reasoning, b.Reasoning}, {a.CacheRead, b.CacheRead}, {a.CacheWrite, b.CacheWrite}} {
		left, right := pair[0], pair[1]
		if (left == nil) != (right == nil) || left != nil && *left != *right {
			return false
		}
	}
	return true
}
func (c *Catalog) refreshModels(ctx context.Context, wait bool) error {
	return refreshFeed(ctx, c, &c.models, c.url, wait, func(data map[string]provider) bool {
		for _, p := range data {
			if len(p.Models) > 0 {
				return true
			}
		}
		return false
	})
}
