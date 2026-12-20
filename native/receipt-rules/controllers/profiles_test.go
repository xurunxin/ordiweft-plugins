package pluginhost

import "testing"

func TestChannelPrivileges(t *testing.T) {
	for id, want := range map[string]ChannelPolicy{
		"apimart": {Pinned: true, PrivateState: true}, "higgsfield": {Pinned: true},
		"comfyui": {Workflow: true}, "breeze-tts-api": {LinkedProcess: true},
		"unknown": {}, "tapnow": {},
	} {
		if got := ReviewedChannel(ReservedChannelProfile(id)); got != want {
			t.Fatal(id, got)
		}
	}
	if RetiredProcess("breeze-tts-api") || RetiredProcess("") || !RetiredProcess("breeze-tts-local") {
		t.Fatal("process reservation")
	}
}
