// Package transport contains reviewed, in-process rules for existing
// installations. No plugin archive, model parameters or URL can extend them.
package transport

import (
	"net/http"
	"time"
)

// Tasks grants only the reviewed package and provider pairs the historical
// DNS exceptions, signed URL renewal and minimum operation deadlines.
type Tasks struct {
	SystemDNSHosts               []string
	RenewReferences              bool
	taskDeadline, statusDeadline bool
}

func TaskPolicy(packageID, provider, capability string, recovery bool) Tasks {
	switch {
	case packageID == "ordiweft-migrations/volcengine" && provider == "volcengine",
		packageID == "ordiweft-migrations/jimeng" && provider == "jimeng":
		return Tasks{SystemDNSHosts: []string{"v5-octo-download.jianying.com", "v11-octo-download.jianying.com"}, taskDeadline: true}
	case packageID == "ordiweft-migrations/volcengine-ark" && provider == "volcengine-ark":
		return Tasks{taskDeadline: true}
	case packageID == "ordiweft-migrations/minimax-api" && provider == "minimax-api":
		video := capability == "video.generate"
		return Tasks{RenewReferences: video && !recovery, taskDeadline: video, statusDeadline: video}
	case packageID == "ordiweft-migrations/minimax" && provider == "minimax",
		packageID == "ordiweft-migrations/minimax-design" && provider == "minimax-design":
		video := capability == "video.generate"
		return Tasks{SystemDNSHosts: []string{"cdn.hailuoai.com"}, RenewReferences: video && !recovery, taskDeadline: video, statusDeadline: video}
	}
	return Tasks{}
}

func (t Tasks) Timeout(method, path, effect string, timeout time.Duration) time.Duration {
	if !t.taskDeadline {
		return timeout
	}
	switch {
	case path == SubmissionPath && method == http.MethodPost && effect == "submit":
		return max(timeout, 2*time.Minute)
	case (path == SubmissionPath || t.statusDeadline && path == "/v1/status") && method == http.MethodGet && effect == "query":
		return max(timeout, 150*time.Second)
	}
	return timeout
}

type Channel struct {
	Slots             []CredentialSlot
	ImageReview       bool
	VerifyBalance     bool
	Currency          string
	RouteField        string `json:"-"`
	SubscriptionRoute string `json:"-"`
}

type CredentialSlot struct {
	Purpose    string
	capability string
	exclude    bool
}

// Capabilities are private authorization constraints, not display metadata.
func (s CredentialSlot) Allows(capability string, found bool) bool {
	return s.capability == "" || found && (capability == s.capability) != s.exclude
}

// DedicatedRoute is the immutable transport selected by a split plugin.
// It does not confer the legacy provider's grants or task history.
func DedicatedRoute(provider string) string {
	switch provider {
	case "jimeng":
		return "cli"
	case "minimax-design":
		return "subscription"
	case "volcengine-ark", "minimax-api", "minimax-asr":
		return "api"
	}
	return ""
}

func ChannelPolicy(provider string) (Channel, bool) {
	switch provider {
	case "jimeng":
		return Channel{Currency: "JIMENG_CREDIT", RouteField: "channel", SubscriptionRoute: "cli", ImageReview: true}, true
	case "volcengine-ark":
		return Channel{RouteField: "channel", ImageReview: true, Slots: []CredentialSlot{{Purpose: ReviewPurpose}}}, true
	case "minimax-design":
		return Channel{Currency: "MINIMAX_CREDIT", RouteField: "access", SubscriptionRoute: "subscription", VerifyBalance: true}, true
	case "minimax-asr":
		return Channel{RouteField: "access", Slots: []CredentialSlot{{Purpose: "minimax-asr", capability: "speech.transcribe"}}}, true
	case "minimax-api":
		return Channel{RouteField: "access", Slots: miniMaxSlots()}, true
	}
	return legacyChannelPolicy(provider)
}
func miniMaxSlots() []CredentialSlot {
	return []CredentialSlot{
		{Purpose: "minimax-image-audio", capability: "video.generate", exclude: true},
		{Purpose: "minimax-video", capability: "video.generate"},
	}
}
func legacyChannelPolicy(provider string) (Channel, bool) {
	switch provider {
	case "minimax":
		return Channel{Currency: "MINIMAX_CREDIT", RouteField: "access", SubscriptionRoute: "subscription", VerifyBalance: true, Slots: miniMaxSlots()}, true
	case "volcengine":
		return Channel{Currency: "JIMENG_CREDIT", RouteField: "channel", SubscriptionRoute: "cli", ImageReview: true, Slots: []CredentialSlot{{Purpose: ReviewPurpose}}}, true
	}
	return Channel{}, false
}

type Review struct {
	Optional bool
	Message  string
}

// ReferenceReview never requests a second submission. It selects the
// pre-existing review ledger for the admitted channel and capability.
func ReferenceReview(provider, capability string, parameters map[string]any, namedSubscription bool, purpose string) (Review, bool) {
	if !ArkReview(provider) || capability != "video.generate" || parameters["channel"] == "cli" || namedSubscription {
		return Review{}, false
	}
	return Review{Optional: provider == ReviewProvider && parameters["channel"] != "api" && purpose != ReviewPurpose, Message: "方舟参考图片的审核已到期或暂时无法确认。请从上游图片右键执行方舟素材入库与审核。"}, true
}

// PaidLimit binds a historical grant to an exact model, endpoint and
// currency-specific price source. Unknown issuers have no implicit authority.
func PaidLimit(provider, model, endpoint, currency, source string) (int64, bool) {
	if provider != "deepseek" || model != "deepseek-flash" || (endpoint != "https://api.deepseek.com/chat/completions" && endpoint != "https://api.deepseek.com/v1/chat/completions") {
		return 0, false
	}
	switch {
	case currency == "USD" && source == "https://api-docs.deepseek.com/quick_start/pricing/":
		return 10_000_000, true
	case currency == "CNY" && source == "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/":
		return 60_000_000, true
	}
	return 0, false
}

// PCMVoiceSample is limited to the two linked Breeze speech adapters. Their
// original input contract accepts only PCM WAV, including for design previews.
func PCMVoiceSample(provider, model, role string) bool {
	return role == "speaker" && (provider == "breeze-tts-api" && model == "breeze-tts-2" || provider == "breeze-tts-local" && model == "breeze-tts-2-local")
}
