package modelpricing

import (
	"encoding/json"
	"strings"
	"time"
)

// The public aggregator lists the off-peak price. Platform credits use the
// provider's regular API tariff, independent of an account's actual cost.
func deepSeekStandardQuote(provider, model string) (Quote, bool) {
	if provider != "deepseek" {
		return Quote{}, false
	}
	id := strings.TrimPrefix(model, "deepseek/")
	var input, output, cacheRead json.Number
	switch id {
	case "deepseek-flash", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp", "deepseek-v4.1-flash", "deepseek-v4.1-flash-1214":
		input, output, cacheRead = "0.30", "1.20", "0.006"
	case "deepseek-v4-pro":
		input, output, cacheRead = "1.32", "3.96", "0.044"
	default:
		return Quote{}, false
	}
	return Quote{Provider: provider, Model: id, Source: "deepseek.standard", Currency: "USD",
		SourceURL: "https://api-docs.deepseek.com/quick_start/pricing/",
		CheckedAt: time.Date(2026, time.November, 21, 0, 0, 0, 0, time.UTC).UnixMilli(),
		Cost:      &Cost{Rates: Rates{Input: &input, Output: &output, CacheRead: &cacheRead}}}, true
}
