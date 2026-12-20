package modelpricing

import (
	"encoding/json"
	"errors"
	"math/big"
	"strings"
	"time"
)

var referenceRatesReviewedAt = time.Date(2026, 11, 29, 0, 0, 0, 0, time.UTC)

// ReferenceQuote reads published standard tariffs without network I/O.
func (c *Catalog) ReferenceQuote(provider, model string) Quote {
	if provider == "openai" && strings.TrimPrefix(model, "openai/") == "gpt-6.1-sol" {
		return c.openAISolReferenceQuote()
	}
	if provider == "alibaba" && strings.TrimPrefix(model, "alibaba/") == "qwen3.8-flash" {
		input, output, read, write := json.Number("0.8"), json.Number("2.7"), json.Number("0.1"), json.Number("1.25")
		checked := referenceRatesReviewedAt
		rates := c.OfficialRates()
		if at, err := time.Parse(time.DateOnly, rates["_checked/alibaba/qwen3.8-flash"]); err == nil && !at.Before(checked) && !at.After(time.Now()) {
			checked = at
			input = json.Number(rates[qwenFlashRateKey("input_token")])
			output = json.Number(rates[qwenFlashRateKey("output_token")])
			read = json.Number(rates[qwenFlashRateKey("cache_read_token")])
			write = json.Number(rates[qwenFlashRateKey("cache_write_token")])
		}
		return Quote{Provider: provider, Model: "qwen3.8-flash", Source: "alibaba.standard", Currency: "CNY",
			SourceURL: "https://help.aliyun.com/zh/model-studio/qwen3-8-flash",
			CheckedAt: checked.UnixMilli(), Stale: time.Since(checked) >= 24*time.Hour,
			Cost: &Cost{Rates: Rates{Input: &input, Output: &output, CacheRead: &read, CacheWrite: &write}}}
	}
	return c.LookupCached(provider, model)
}

// qwenFlashRateKey binds the comparison tariff to the Beijing standard API.
func qwenFlashRateKey(unit string) string {
	return RateKey("alibaba", "qwen3.8-flash", "cn-beijing", unit)
}

func parseQwenFlashPrice(text string) (map[string]string, error) {
	_, priceSection, ok := strings.Cut(text, "## 模型价格")
	if !ok || !strings.HasPrefix(text, "# qwen3.8-flash\n") {
		return nil, errors.New("official_pricing_structure")
	}
	units := map[string]string{"输入": "input_token", "输出": "output_token", "输入（缓存命中）": "cache_read_token", "显式缓存创建": "cache_write_token"}
	for _, tab := range pricingTabRE.FindAllStringSubmatch(priceSection, -1) {
		if tab[1] != "华北2（北京）" {
			continue
		}
		rates := make(map[string]string, len(units))
		for _, row := range pricingTableRows(tab[2]) {
			if len(row) != 3 || units[row[0]] == "" {
				continue
			}
			key := qwenFlashRateKey(units[row[0]])
			rate, valid := publicNumber(row[1])
			if !valid || row[2] != "每百万tokens" || rates[key] != "" {
				return nil, errors.New("official_pricing_units")
			}
			rates[key] = rate
		}
		if len(rates) == len(units) {
			return rates, nil
		}
		break
	}
	return nil, errors.New("official_pricing_structure")
}

func (c *Catalog) openAISolReferenceQuote() Quote {
	const model = "gpt-6.1-sol"
	const source = "https://developers.openai.com/api/docs/models/gpt-6.1-sol"
	rates := c.OfficialRates()
	checked := referenceRatesReviewedAt
	if at, err := time.Parse(time.DateOnly, rates["_checked/openai/"+model]); err == nil && !at.Before(checked) && !at.After(time.Now()) {
		checked = at
	} else {
		rates = nil
	}
	read := func(dimension, unit, fallback string) *json.Number {
		if value := rates[RateKey("openai", model, dimension, unit)]; value != "" {
			fallback = value
		}
		number := json.Number(fallback)
		return &number
	}
	short := Rates{Input: read("", "input_token", "2"), Output: read("", "output_token", "10"),
		CacheRead: read("", "cache_read_token", "0.1"), CacheWrite: read("", "cache_write_token", "2.5")}
	long := Tier{Rates: Rates{Input: read("long", "input_token", "4"), Output: read("long", "output_token", "15"),
		CacheRead: read("long", "cache_read_token", "0.2"), CacheWrite: read("long", "cache_write_token", "5")}}
	long.Tier.Size, long.Tier.Type = 272000, "context"
	return Quote{Provider: "openai", Model: model, Source: "openai.standard", SourceURL: source, Currency: "USD",
		CheckedAt: checked.UnixMilli(), Stale: time.Since(checked) >= 24*time.Hour, Cost: &Cost{Rates: short, Tiers: []Tier{long}}}
}

func parseOpenAISolReferencePrice(text string) (map[string]string, error) {
	const tierRule = "more than 272K input tokens are priced at 2x input and cache rates and 1.5x output"
	if !strings.Contains(text, "Model ID: "+"`gpt-6.1-sol`") || !strings.Contains(text, tierRule) {
		return nil, errors.New("official_pricing_structure")
	}
	_, section, ok := strings.Cut(text, "### Text tokens")
	if !ok {
		return nil, errors.New("official_pricing_structure")
	}
	section, _, _ = strings.Cut(section, "\n##")
	units := map[string]string{"Input": "input_token", "Output": "output_token", "Cached input": "cache_read_token", "Cache writes": "cache_write_token"}
	rates := make(map[string]string, len(units)*2)
	for _, line := range strings.Split(section, "\n") {
		cells := strings.Split(line, "|")
		if len(cells) != 5 || units[strings.TrimSpace(cells[1])] == "" {
			continue
		}
		unit := units[strings.TrimSpace(cells[1])]
		key := RateKey("openai", "gpt-6.1-sol", "", unit)
		value := strings.TrimSpace(cells[2])
		if !strings.HasPrefix(value, "$") || strings.TrimSpace(cells[3]) != "1M tokens" || rates[key] != "" {
			return nil, errors.New("official_pricing_units")
		}
		rate, valid := publicNumber(strings.TrimPrefix(value, "$"))
		if !valid {
			return nil, errors.New("official_pricing_units")
		}
		amount, _ := new(big.Rat).SetString(rate)
		factor := big.NewRat(2, 1)
		if unit == "output_token" {
			factor = big.NewRat(3, 2)
		}
		rates[key] = rate
		rates[RateKey("openai", "gpt-6.1-sol", "long", unit)] = amount.Mul(amount, factor).FloatString(9)
	}
	if len(rates) != len(units)*2 {
		return nil, errors.New("official_pricing_structure")
	}
	return rates, nil
}
