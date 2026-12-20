package receipts

import (
	"encoding/json"
	profiles "github.com/xurunxin/ordiweft-plugins/native/receipt-rules/controllers"
)

const LegacyVoiceCatalogPath = "/api/providers/" + profiles.LegacySpeechProvider + "/voices"

// LegacySpeechRejection interprets only the historical failed receipt envelope.
// The host has already checked the owner, job identity and failed phase.
func LegacySpeechRejection(provider string, result []byte) bool {
	if provider != profiles.LegacySpeechProvider {
		return false
	}
	var value struct {
		Failure *struct {
			Uncertain bool `json:"uncertain"`
			Status    int  `json:"status"`
		} `json:"failure"`
	}
	return json.Unmarshal(result, &value) == nil && value.Failure != nil && !value.Failure.Uncertain && value.Failure.Status >= 400 && value.Failure.Status < 500
}
