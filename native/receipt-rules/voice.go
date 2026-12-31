package receipts

import (
	profiles "github.com/xurunxin/ordiweft-plugins/native/receipt-rules/controllers"
	"slices"
)

// VoiceCatalogSupplement is a required part of the original pinned snapshot.
const VoiceCatalogSupplement = "doubao.json"

// VoiceProfile describes the immutable pre-SDK catalog and voice creation
// effects. A package cannot claim one of these entries by publishing metadata.
type VoiceProfile struct {
	CatalogPackage, CatalogCapability string
	SnapshotDate                      string
	CatalogSecret                     string
	ModelAliasSuffix                  string
	PublicCatalogProvider             string
	PersistentReference               bool
}

func Voice(provider string) VoiceProfile {
	switch provider {
	case "dashscope":
		return VoiceProfile{SnapshotDate: "2026-12-31", PersistentReference: true}
	case "minimax-design", "minimax-api":
		return VoiceProfile{SnapshotDate: "2026-10-17", PublicCatalogProvider: "minimax"}
	case "minimax":
		return VoiceProfile{SnapshotDate: "2026-10-17", CatalogSecret: "API_KEY", ModelAliasSuffix: "-auto"}
	case profiles.LegacySpeechProvider:
		return VoiceProfile{SnapshotDate: "2026-10-17", CatalogPackage: "ordiweft-migrations/fish-audio", CatalogCapability: profiles.LegacySpeechCapability}
	case "", "doubao-speech":
		return VoiceProfile{SnapshotDate: "2026-10-20"}
	}
	return VoiceProfile{}
}

// LegacyCloneRole restores the input role exposed by the original recording
// protocol, independently of whether the recording creates a durable voice.
func LegacyCloneRole(pkg, provider, version, model, capability string, authorizedCatalog bool) string {
	if authorizedCatalog && version == "1.1.0" && slices.Contains([]string{"drama-3", "s2.1-pro", "s2.1-pro-free"}, model) ||
		pkg == "ordiweft-examples/indextts" && provider == "indextts" && version == "1.0.0" && capability == "speech.generate" {
		return "speaker"
	}
	return ""
}

type RecognitionTariff struct{ Rate, Checked, Unit, SourceURL, Currency string }

// RecognitionPrice is the audit-only tariff for receipts from the former
// unversioned gateway. A rate update requires the corresponding review date.
func RecognitionPrice(provider, model string, rates map[string]string) (RecognitionTariff, bool) {
	if provider != "dashscope-asr" || model != "paraformer-realtime-v2" {
		return RecognitionTariff{}, false
	}
	t := RecognitionTariff{Rate: "0.00024", Checked: "2026-11-30", Unit: "audio_second", Currency: "CNY", SourceURL: "https://help.aliyun.com/zh/model-studio/paraformer-realtime-v2"}
	rate, checked := rates["dashscope/"+model+"/cn-beijing/"+t.Unit], rates["_checked/dashscope/"+model]
	if rate != "" && checked != "" {
		t.Rate, t.Checked = rate, checked
	}
	return t, true
}
