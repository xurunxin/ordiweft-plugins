package modelpricing

import (
	_ "embed"
	"encoding/json"
	"strings"
	"time"
)

//go:embed openai_releases.json
var openAIReleases []byte

// Allow newly released models to use their documented API prices while the
// public aggregators catch up. Apply the same freshness cutoff as the catalog.
func openAIReleaseQuote(provider, model string, now time.Time) (Quote, bool) {
	if provider != "openai" {
		return Quote{}, false
	}
	q, ok := openAIReleaseQuotes(now)[strings.TrimPrefix(model, "openai/")]
	return q, ok
}

func openAIReleaseQuotes(now time.Time) map[string]Quote {
	var releases struct {
		CheckedAt time.Time `json:"checkedAt"`
		Models    []struct {
			CheckedAt time.Time `json:"checkedAt"`
			ID        string    `json:"id"`
			Doc       string    `json:"doc"`
			Cost      Cost      `json:"cost"`
		} `json:"models"`
	}
	if json.Unmarshal(openAIReleases, &releases) != nil {
		return nil
	}
	quotes := make(map[string]Quote, len(releases.Models))
	for _, release := range releases.Models {
		checked := release.CheckedAt
		if checked.IsZero() {
			checked = releases.CheckedAt
		}
		if checked.After(now) || now.Sub(checked) > 7*24*time.Hour {
			continue
		}
		if normalizeCost(&release.Cost) {
			quotes[release.ID] = Quote{Provider: "openai", Model: release.ID, Source: "openai.release", SourceURL: release.Doc,
				Cost: &release.Cost, CheckedAt: checked.UnixMilli(), Stale: now.Sub(checked) >= 24*time.Hour}
		}
	}
	return quotes
}
