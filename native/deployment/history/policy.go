// Package history has no executable adapters or credential access.
package history

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/speech"
	receipt "github.com/xurunxin/ordiweft-plugins/native/apimart-status/receipts"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope/asrlegacy"
)

type ReceiptPolicy struct {
	Recognizes          func(string, string, string) bool
	Tickets             func(string, []byte) []string
	ProcessError        func(string, string, aigc.WireReply, bool) error
	OutputLimit         func(string, string, []byte, int) int
	AllowsPromptRewrite func(string, string, string, []byte, map[string]aigc.Field) bool
}

var policies = map[string]ReceiptPolicy{
	receipt.Provider: {receipt.Recognizes, receipt.Tickets, receipt.ProcessError, receipt.OutputLimit, receipt.AllowsPromptRewrite},
}

func Receipt(provider string) (ReceiptPolicy, bool) { p, ok := policies[provider]; return p, ok }
func SpeechProtocol() *speech.Protocol              { return asrlegacy.Protocol() }
func SpeechModel() string                           { return asrlegacy.Model() }

const SpeechReviewLabel = asrlegacy.ReviewLabel
