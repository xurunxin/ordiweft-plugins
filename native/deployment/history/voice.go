package history

import (
	"context"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	profiles "github.com/xurunxin/ordiweft-plugins/native/receipt-rules/controllers"
)

// SpeechSupport is the reviewed extension required by old speech packages.
// The core build must reject those packages rather than send unencoded data.
type SpeechSupport struct {
	SingleVoiceID     func(aigc.Request, map[string]any) string
	MissingVoice      func(context.Context, string, string) bool
	Validate          func(aigc.Manifest, aigc.Request) error
	InvalidInput      string
	ReadCredits       func(context.Context, string, string) (float64, bool)
	SupportsWire      func(string, string, string, []contract.RequestInput) bool
	WireBody          func([]byte) ([]byte, string, error)
	DesignModelHeader func(string, string, string) string
}

func RequiresSpeech(id string) bool { return id == profiles.LegacySpeechProvider }
