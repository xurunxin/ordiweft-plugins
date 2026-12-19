package modelpricing

import (
	"testing"
	"time"
)

func TestOpenAIReleaseQuoteUsesOfficialLongContextRates(t *testing.T) {
	now := time.Date(2026, 11, 21, 7, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		id, input, longOutput string
	}{{"gpt-6.2-astra", "8", "60"}, {"gpt-6.2-sol", "2", "15"}} {
		q, ok := openAIReleaseQuote("openai", tc.id, now)
		if !ok || q.Model != tc.id || q.Cost == nil || q.Cost.Input.String() != tc.input ||
			len(q.Cost.Tiers) != 1 || q.Cost.Tiers[0].Tier.Size != 272000 || q.Cost.Tiers[0].Output.String() != tc.longOutput {
			t.Fatalf("unexpected official quote for %s: %+v", tc.id, q)
		}
		if _, ok := openAIReleaseQuote("azure", tc.id, now); ok {
			t.Fatalf("OpenAI quote was attributed to Azure for %s", tc.id)
		}
		if _, ok := openAIReleaseQuote("openai", tc.id, now.Add(7*24*time.Hour)); ok {
			t.Fatalf("expired release quote remained eligible for %s", tc.id)
		}
	}
}

func TestAstra63ReleaseHasIndependentFreshness(t *testing.T) {
	checked := time.Date(2026, 12, 11, 16, 0, 0, 0, time.UTC)
	q, ok := openAIReleaseQuote("openai", "openai/gpt-6.3-astra", checked)
	if !ok || q.Stale || q.CheckedAt != checked.UnixMilli() || q.Cost == nil ||
		q.Cost.Input.String() != "8" || q.Cost.Output.String() != "40" ||
		len(q.Cost.Tiers) != 1 || q.Cost.Tiers[0].Tier.Size != 272000 || q.Cost.Tiers[0].Output.String() != "60" {
		t.Fatalf("unexpected 6.3 quote: %+v", q)
	}
	if _, ok := openAIReleaseQuote("openai", "gpt-6.2-astra", checked); ok {
		t.Fatal("refreshing 6.3 must not renew old quotes")
	}
	for _, at := range []time.Time{checked.Add(-time.Second), checked.Add(7*24*time.Hour + time.Second)} {
		if _, ok := openAIReleaseQuote("openai", "gpt-6.3-astra", at); ok {
			t.Fatalf("accepted out-of-date quote at %v", at)
		}
	}
}
