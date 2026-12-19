package modelpricing

import "testing"

func TestPriceSuggestionsApplyOnlyExactPublishedRates(t *testing.T) {
	updates := map[string]string{RateKey("fish-audio", "drama-3", "", "utf8_byte"): "60", "_checked/fish-audio/drama-3": "2026-12-01", RateKey("minimax", "speech-2.8-turbo", "", "utf8_byte"): "999"}
	items := PriceSuggestions(updates)
	if len(items) != 7 || items[0].Rate != "60" || items[0].CheckedAt != "2026-12-01" || items[1].Rate != "15" || items[2].Unit != "job" || items[2].Rate != "0.01" || items[4].Rate != "2.00" || items[4].Per != "10000" {
		t.Fatal(items)
	}
	if PriceSuggestions(nil)[0].Rate != "50" {
		t.Fatal("mutable defaults")
	}
	sources := New().PublicTariffs()
	if len(sources) != 1 || sources[0].Provider != "apimart" || sources[0].Tier != "gold" || sources[0].Currency != "USD" || sources[0].Read == nil {
		t.Fatal("legacy public price lookup missing")
	}
	if SubscriptionCatalog().CreditLabels["MINIMAX_CREDIT"] != "MiniMax 积分" {
		t.Fatal("credit label missing")
	}
}
