package deployment

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"net/url"
)

// Only reviewed deployments supply process arguments. Descriptors cannot
// change the invocation or select the account or model behind a local URL.
type ProcessTarget struct {
	Manifest  aigc.Manifest
	Release   string
	SecretEnv map[string]string
	Arguments func(func(string) string) ([]string, bool)
}

func ProcessTargets() []ProcessTarget {
	return []ProcessTarget{{
		Manifest: aigc.Manifest{APIVersion: 2, ID: "breeze-tts-local", Name: "Breeze TTS 2 · 本地研究",
			Version: "1.0.0", Runtime: "process", Auth: "api-key", Secrets: []string{"API_KEY"}},
		Release:   "9f6fbdb6c9ede036a0ec784084c260f2b66ccb139a8310db674e42c92e590c8e",
		SecretEnv: map[string]string{"API_KEY": "BREEZE_TTS_SERVICE_KEY"},
		Arguments: localSpeechArgs,
	}}
}

func localSpeechArgs(env func(string) string) ([]string, bool) {
	raw := env("BREEZE_TTS_LOCAL_URL")
	upstream, err := url.Parse(raw)
	model := env("BREEZE_TTS_LOCAL_MODEL_DIGEST")
	if err != nil || upstream.Hostname() == "" || upstream.User != nil || upstream.RawQuery != "" || upstream.ForceQuery ||
		upstream.Fragment != "" || (upstream.Scheme != "https" && upstream.Scheme != "http") || !pluginhost.ValidDigest(model) {
		return nil, false
	}
	return []string{"-channel", "local", "-url", raw, "-model-digest", model}, true
}

func MatchesProcessCommand(id string, cmd []string) bool {
	return id == "breeze-tts-api" && len(cmd) == 3 && cmd[1] == "-channel" && cmd[2] == "api"
}
