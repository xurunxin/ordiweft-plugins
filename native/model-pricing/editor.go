package modelpricing

import sdk "gitea.nkit.top/xurx/Ordiweft/pkg/pluginpricing"

func (c *Catalog) PublicTariffs() []sdk.PublicTariff {
	if c == nil {
		return nil
	}
	return []sdk.PublicTariff{{Provider: "apimart", Label: "APIMart", Tier: "gold", TierLabel: "黄金价", Currency: "USD", Read: c.APIMartPrice}}
}

func PriceSuggestions(updates map[string]string) []sdk.PriceSuggestion {
	const fish = "https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits"
	const speech = "https://platform.minimax.cn/docs/pricing/overview"
	var out []sdk.PriceSuggestion
	add := func(provider, model, currency, unit, rate, per, url, note string) {
		date := updates["_checked/"+provider+"/"+model]
		if date == "" {
			date = "2026-11-03"
		}
		if value, ok := updates[RateKey(provider, model, "", unit)]; ok {
			rate = value
		}
		out = append(out, sdk.PriceSuggestion{Provider: provider, Model: model, Currency: currency, Unit: unit, Rate: rate, Per: per, SourceURL: url, CheckedAt: date, Note: note})
	}
	for _, m := range []struct{ model, rate string }{{"drama-3", "50"}, {"s2.1-pro", "15"}} {
		add("fish-audio", m.model, "USD", "utf8_byte", m.rate, "1000000", fish, "官方常规定价，按实际输入文本 UTF-8 字节估算；不含限时促销与免费层")
	}
	add("fish-audio", "voice-design-1", "USD", "job", "0.01", "1", fish, "每次成功的声音设计请求计费一次，候选数量不重复计费")
	for _, m := range []struct{ model, rate string }{{"speech-2.8-hd", "3.50"}, {"speech-2.8-turbo", "2.00"}, {"speech-2.6-hd", "3.50"}, {"speech-2.6-turbo", "2.00"}} {
		add("minimax", m.model, "CNY", "character", m.rate, "10000", speech, "国内 API 按量标价，国际渠道须另配价格；使用上游 usage_characters（汉字计双字符），不含音色首次使用费用与账户优惠")
	}
	return out
}
