package transport

import (
	"testing"
	"time"
)

func TestConnectionPrivilegesRequireBothIdentities(t *testing.T) {
	for _, tc := range []struct {
		pkg, id, capability  string
		recovery             bool
		hosts                int
		renew, tasks, status bool
	}{
		{"volcengine", "volcengine", "video.generate", false, 2, false, true, false},
		{"volcengine", "volcengine", "image.generate", false, 2, false, true, false},
		{"minimax", "minimax", "video.generate", false, 1, true, true, true},
		{"minimax", "minimax", "video.generate", true, 1, false, true, true},
		{"minimax", "minimax", "music.generate", false, 1, false, false, false},
		{"other", "minimax", "video.generate", false, 0, false, false, false},
		{"minimax", "volcengine", "video.generate", false, 0, false, false, false},
		{"volcengine", "other", "video.generate", false, 0, false, false, false},
	} {
		p := TaskPolicy("ordiweft-migrations/"+tc.pkg, tc.id, tc.capability, tc.recovery)
		if len(p.SystemDNSHosts) != tc.hosts || p.RenewReferences != tc.renew {
			t.Fatalf("transport scope changed %+v", tc)
		}
		if (p.Timeout("POST", "/v1/tasks", "submit", time.Second) == 2*time.Minute) != tc.tasks ||
			(p.Timeout("GET", "/v1/tasks", "query", time.Second) == 150*time.Second) != tc.tasks ||
			(p.Timeout("GET", "/v1/status", "query", time.Second) == 150*time.Second) != tc.status ||
			p.Timeout("POST", "/v1/tasks", "query", time.Second) != time.Second ||
			p.Timeout("GET", "/v1/tasks", "query", time.Hour) != time.Hour {
			t.Fatalf("operation scope changed %+v", tc)
		}
	}
}
func TestSlotAuthorizationAndReview(t *testing.T) {
	if _, ok := ChannelPolicy("other"); ok {
		t.Fatal("unknown channel")
	}
	m, ok := ChannelPolicy("minimax")
	if !ok || m.RouteField != "access" || m.SubscriptionRoute != "subscription" || len(m.Slots) != 2 ||
		m.Slots[0].Allows("video.generate", true) || !m.Slots[0].Allows("music.generate", true) ||
		!m.Slots[1].Allows("video.generate", true) || m.Slots[1].Allows("music.generate", true) || m.Slots[0].Allows("", false) {
		t.Fatal("credential purpose widened")
	}
	p := map[string]any{"channel": "auto"}
	if review, ok := ReferenceReview("volcengine", "video.generate", p, false, ""); !ok || !review.Optional {
		t.Fatal("automatic review")
	}
	if review, ok := ReferenceReview("volcengine", "video.generate", p, false, "ark-api"); !ok || review.Optional {
		t.Fatal("API review became optional")
	}
	if _, ok := ReferenceReview("volcengine", "video.generate", p, true, ""); ok {
		t.Fatal("subscription received API review")
	}
}
func TestPaidLimitRejectsAnUnboundGrant(t *testing.T) {
	source := "https://api-docs.deepseek.com/quick_start/pricing/"
	grant := func(endpoint, currency string) (int64, bool) {
		return PaidLimit("deepseek", "deepseek-flash", endpoint, currency, source)
	}
	endpoint := "https://api.deepseek.com/v1/chat/completions"
	if limit, ok := grant(endpoint, "USD"); !ok || limit != 10_000_000 {
		t.Fatal("old grant rejected")
	}
	if _, ok := grant(endpoint, "CNY"); ok {
		t.Fatal("mismatched price source")
	}
	if _, ok := grant(endpoint+"?other", "USD"); ok {
		t.Fatal("changed endpoint")
	}
	if _, ok := PaidLimit("other", "deepseek-flash", endpoint, "USD", source); ok {
		t.Fatal("changed provider")
	}
}

func TestPCMVoiceSample(t *testing.T) {
	if !PCMVoiceSample("breeze-tts-api", "breeze-tts-2", "speaker") || !PCMVoiceSample("breeze-tts-local", "breeze-tts-2-local", "speaker") || PCMVoiceSample("breeze-tts-api", "breeze-tts-2", "voice_preview") || PCMVoiceSample("other", "breeze-tts-2", "speaker") {
		t.Fatal("unexpected voice transport")
	}
}
