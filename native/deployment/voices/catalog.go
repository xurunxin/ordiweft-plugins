//go:build !ordiweft_core

package voices

import "github.com/xurunxin/ordiweft-plugins/native/deployment/history"
import adapter "github.com/xurunxin/ordiweft-plugins/native/fishaudio"

type VoiceSource = adapter.VoiceSource

const Provider = adapter.Provider
const CatalogKey = adapter.CatalogKey

var ParseCatalogRequest = adapter.ParseCatalogRequest
var NewCatalog = adapter.NewCatalog
var Support = &history.SpeechSupport{
	SingleVoiceID:     adapter.SingleVoiceID,
	MissingVoice:      adapter.NewCatalog().MissingVoice,
	Validate:          adapter.Validate,
	InvalidInput:      adapter.InvalidInput,
	ReadCredits:       adapter.ReadCredits,
	SupportsWire:      adapter.SupportsWire,
	WireBody:          adapter.WireBody,
	DesignModelHeader: adapter.DesignModelHeader,
}
