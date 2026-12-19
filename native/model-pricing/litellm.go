package modelpricing

import (
	"context"
	"encoding/json"
	"math/big"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const LiteLLMURL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"

func (c *Catalog) refreshSupplement(ctx context.Context, wait bool) error {
	return refreshFeed(ctx, c, &c.lite, c.liteURL, wait, nil)
}
func liteString(m map[string]json.RawMessage, key string) string {
	var s string
	_ = json.Unmarshal(m[key], &s)
	return s
}
func liteRate(m map[string]json.RawMessage, key string) *json.Number {
	var n json.Number
	if json.Unmarshal(m[key], &n) != nil || len(n) > 64 {
		return nil
	}
	r, ok := new(big.Rat).SetString(string(n))
	if !ok || r.Sign() < 0 {
		return nil
	}
	r.Mul(r, big.NewRat(1000000, 1))
	if r.Cmp(big.NewRat(1e12, 1)) >= 0 {
		return nil
	}
	if !new(big.Rat).Mul(r, big.NewRat(1000000000, 1)).IsInt() {
		return nil
	}
	value := json.Number(strings.TrimRight(strings.TrimRight(r.FloatString(9), "0"), "."))
	return &value
}
func liteRates(m map[string]json.RawMessage, suffix string) Rates {
	return Rates{Input: liteRate(m, "input_cost_per_token"+suffix), Output: liteRate(m, "output_cost_per_token"+suffix), Reasoning: liteRate(m, "output_cost_per_reasoning_token"+suffix), CacheRead: liteRate(m, "cache_read_input_token_cost"+suffix), CacheWrite: liteRate(m, "cache_creation_input_token_cost"+suffix)}
}
func sameRate(a, b *json.Number) bool {
	if a == nil || b == nil {
		return false
	}
	x, ok := new(big.Rat).SetString(string(*a))
	y, ok2 := new(big.Rat).SetString(string(*b))
	return ok && ok2 && x.Cmp(y) == 0
}
func supplementRates(base *Rates, extra Rates) bool {
	if !sameRate(base.Input, extra.Input) || !sameRate(base.Output, extra.Output) {
		return false
	}
	added := false
	if base.Sources == nil {
		base.Sources = map[string]string{}
	}
	for _, part := range []struct {
		dst   **json.Number
		value *json.Number
		key   string
	}{{&base.CacheRead, extra.CacheRead, "cache_read"}, {&base.CacheWrite, extra.CacheWrite, "cache_write"}} {
		if *part.dst == nil && part.value != nil {
			*part.dst = part.value
			base.Sources[part.key] = "litellm"
			added = true
		}
	}
	return added
}

var liteThreshold = regexp.MustCompile(`^input_cost_per_token_above_([0-9]+)k_tokens$`)

func (c *Catalog) supplementLite(q Quote, providerID, modelID string) Quote {
	if c.lite.checked.IsZero() || time.Since(c.lite.checked) > 7*24*time.Hour {
		return q
	}
	p, id := q.Provider, q.Model
	if p == "" {
		p, id = providerID, modelID
		if prefix, rest, ok := strings.Cut(id, "/"); ok {
			if _, exists := c.lite.data[p+"/"+id]; !exists {
				p, id = prefix, rest
			}
		}
	}
	if !officialTariffProvider(p) {
		return q
	}
	aliases := map[string]string{"openai-codex": "openai", "google": "gemini", "google-vertex": "vertex_ai", "alibaba-cn": "dashscope", "alibaba": "dashscope", "minimax-cn": "minimax"}
	expected := p
	if aliases[p] != "" {
		expected = aliases[p]
	}
	var entry map[string]json.RawMessage
	regional := strings.HasSuffix(p, "-cn")
	keys := []string{p + "/" + id}
	if !regional {
		keys = append(keys, expected+"/"+id, id)
	}
	if prefix, canonical, ok := strings.Cut(q.Canonical, "/"); ok && prefix == p {
		keys = append(keys, p+"/"+canonical)
		if !regional {
			keys = append(keys, canonical)
		}
	}
	for _, key := range keys {
		m := c.lite.data[key]
		actual := liteString(m, "litellm_provider")
		if actual != p && actual != expected {
			continue
		}
		if mode := liteString(m, "mode"); mode != "chat" && mode != "completion" {
			continue
		}
		entry = m
		break
	}
	if entry == nil {
		return q
	}
	official, _ := url.Parse(liteString(entry, "source"))
	if official == nil || official.Scheme != "https" || !officialPriceHost(p, official.Hostname()) {
		return q
	}
	extra := Cost{Rates: liteRates(entry, "")}
	for key := range entry {
		m := liteThreshold.FindStringSubmatch(key)
		if m == nil {
			continue
		}
		size, err := strconv.ParseInt(m[1], 10, 64)
		if err != nil || size > 1000000 {
			continue
		}
		tier := Tier{Rates: liteRates(entry, "_above_"+m[1]+"k_tokens")}
		tier.Tier.Size, tier.Tier.Type = size*1000, "context"
		extra.Tiers = append(extra.Tiers, tier)
	}
	if q.Cost == nil {
		// A fallback must identify an official price page, never an unattributed reseller.
		if !normalizeCost(&extra) {
			return q
		}
		q = Quote{Provider: p, Model: id, Cost: &extra, CheckedAt: c.lite.checked.UnixMilli(), Source: "litellm", SourceURL: official.String(), Reason: ""}
		rates := []*Rates{&q.Cost.Rates}
		for i := range q.Cost.Tiers {
			rates = append(rates, &q.Cost.Tiers[i].Rates)
		}
		for _, r := range rates {
			r.Sources = map[string]string{"input": "litellm", "output": "litellm", "cache_read": "litellm", "cache_write": "litellm"}
		}
	} else {
		if !compatibleContextTiers(*q.Cost, extra) {
			return q
		}
		added := supplementRates(&q.Cost.Rates, extra.Rates)
		if q.Cost.Over200K != nil {
			for _, tier := range extra.Tiers {
				if tier.Tier.Size == 200000 {
					added = supplementRates(q.Cost.Over200K, tier.Rates) || added
				}
			}
		}
		for i := range q.Cost.Tiers {
			for _, tier := range extra.Tiers {
				if q.Cost.Tiers[i].Tier.Size == tier.Tier.Size {
					added = supplementRates(&q.Cost.Tiers[i].Rates, tier.Rates) || added
				}
			}
		}
		if added {
			q.Source = "models.dev+litellm"
			q.SourceURL = official.String()
			q.CheckedAt = min(q.CheckedAt, c.lite.checked.UnixMilli())
		} else {
			return q
		}
	}
	q.Stale = q.Stale || time.Since(c.lite.checked) >= 24*time.Hour
	return q
}

func compatibleContextTiers(primary, other Cost) bool {
	thresholds := func(c Cost) map[int64]bool {
		out := map[int64]bool{}
		if c.Over200K != nil {
			out[200000] = true
		}
		for _, tier := range c.Tiers {
			out[tier.Tier.Size] = true
		}
		return out
	}
	a, b := thresholds(primary), thresholds(other)
	if len(a) != len(b) {
		return false
	}
	for size := range a {
		if !b[size] {
			return false
		}
	}
	return true
}

func officialPriceHost(provider, host string) bool {
	domains := map[string][]string{"openai": {"openai.com"}, "anthropic": {"anthropic.com", "claude.com"}, "google": {"google.com", "google.dev"}, "google-vertex": {"google.com"}, "minimax": {"minimax.io", "minimax.cn", "minimaxi.com"}, "minimax-cn": {"minimax.io", "minimax.cn", "minimaxi.com"}, "deepseek": {"deepseek.com"}, "alibaba": {"aliyun.com", "alibabacloud.com"}, "alibaba-cn": {"aliyun.com"}, "volcengine": {"volcengine.com"}, "moonshotai": {"moonshot.ai", "moonshot.cn"}, "moonshotai-cn": {"moonshot.cn"}, "zhipuai": {"bigmodel.cn"}, "zai": {"z.ai"}, "xai": {"x.ai"}, "mistral": {"mistral.ai"}, "openrouter": {"openrouter.ai"}}
	for _, domain := range domains[provider] {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			return true
		}
	}
	return false
}
