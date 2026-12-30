// Package agentpolicy contains the compatibility rules for managed model profiles.
package agentpolicy

import "math"

const (
	BrowserProvider = "openai"
	BrowserProtocol = "openai-responses"
)

func FixedContext(provider string) bool { return provider == "openai-codex" }
func TaskMemory(provider string) bool   { return provider == "openai-compatible" }
func ManualVideo(provider string) bool  { return provider == "apimart" }
func PricingProvider(provider, profile string, managed bool) string {
	if FixedContext(provider) || (managed && profile == BrowserProvider) {
		return BrowserProvider
	}
	return provider
}

// MiniMax Messages samples round(duration * fps / 2) * 2 frames. Check
// the actual silent MP4 at the wire format's 2 fps, including cuts at EOF.
// Reject the rounding tie at half a second rather than submit an empty read.
func ValidMessageClip(audio bool, duration float64, frameCount, width, height int) bool {
	samples := int(math.Round(duration)) * 2
	return !audio && duration > 0.5 && duration <= 30 && samples >= 2 && samples <= frameCount &&
		width <= 960 && height <= 960 &&
		width > 0 && height > 0 && max(width, height) <= 200*min(width, height)
}

const SampleNote = "MiniMax 按每秒 2 帧采样。检查更短的动作可用 focus=frames。"
const MinimumNote = "MiniMax 片段须超过半秒，检查更短的动作可用 focus=frames。"

func ExtendedVideoWait(provider string) bool {
	return provider == "volcengine" || provider == "minimax" || provider == "jimeng" || provider == "volcengine-ark" || provider == "minimax-design" || provider == "minimax-api"
}

const (
	ResponsesProtocol      = BrowserProtocol
	MessagesProtocol       = "anthropic-messages"
	CompletionsProtocol    = "openai-completions"
	LegacyDocumentProvider = "dashscope-ocr"
)

func RefreshSubscription(provider string) bool {
	return provider == "opencode-go" || provider == "minimax-cn"
}
func StudioMedia(provider, model, transport, protocol string) bool {
	return protocol == ResponsesProtocol && transport == BrowserProvider && provider == BrowserProvider && model == "gpt-6.3-astra"
}
func SubscriptionAuthorization(provider string) bool {
	return provider == "minimax" || provider == "volcengine" || provider == "minimax-design" || provider == "jimeng"
}
