package deployment

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"strings"
	"testing"
)

func TestTrustedProcessInvocation(t *testing.T) {
	p := ProcessTargets()[0]
	if !pluginhost.RetiredProcess(p.Manifest.ID) || !pluginhost.ValidDigest(p.Release) {
		t.Fatal("invalid reservation")
	}
	model := strings.Repeat("a", 64)
	raw := "http://127.0.0.1:29123"
	env := func(k string) string {
		if k == "BREEZE_TTS_LOCAL_URL" {
			return raw
		}
		if k == "BREEZE_TTS_LOCAL_MODEL_DIGEST" {
			return model
		}
		return ""
	}
	args, ok := p.Arguments(env)
	if !ok || len(args) != 6 || args[3] != raw || args[5] != model {
		t.Fatal(args)
	}
	for _, raw = range []string{"", "file:///local", "http://user@localhost", "http://localhost?key=value", "http://localhost#x"} {
		if _, ok = p.Arguments(env); ok {
			t.Fatal(raw)
		}
	}
	raw = "https://example.invalid"
	model = "missing"
	if _, ok = p.Arguments(env); ok {
		t.Fatal("model not pinned")
	}
	cmd := []string{"exe", "-channel", "api"}
	if !MatchesProcessCommand("breeze-tts-api", cmd) || MatchesProcessCommand("unknown", cmd) || MatchesProcessCommand("breeze-tts-api", append(cmd, "-url")) {
		t.Fatal("command validation")
	}
}
