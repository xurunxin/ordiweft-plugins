// Package mediahistory contains immutable pre-SDK media receipt and unit names.
// These aliases do not install a provider or authorize any generation.
package mediahistory

import "regexp"

const LegacyPreviewDirectory = "tapnow-preview-v1"

// CreditUnitsPattern is embedded in the host's case-insensitive cost parser.
// Keep it free of capturing groups to preserve the parser's match offsets.
const CreditUnitsPattern = `TapNow\s*积分|tapies\b`

var creditUnit = regexp.MustCompile(`(?i)^(?:` + CreditUnitsPattern + `)$`)

func CreditCurrency(unit string) string {
	if creditUnit.MatchString(unit) {
		return "tapies"
	}
	return ""
}

// DraftTarget supplies the contract only for receipts predating draftTarget.
func DraftTarget(provider, model string) string {
	if provider != "tapnow-web" || model != "seedance-2.5-draft" {
		return ""
	}
	return `{
        "sourceModel":"seedance-2.5-draft", "finalModel":"seedance-2.5-final",
        "finalMode":"draft_to_final", "parameter":"sourceJob",
        "releaseId":"2db596ecc1e3963e98af441d920fa3bda02057589afaf65bcb5c5b897bb7f94c",
        "defaults":{"resolution":"1080p"}
    }`
}
