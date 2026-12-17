package aigc

import "testing"

func TestMusicTextOutput(t *testing.T) {
	m := Manifest{APIVersion: 2, ID: "example", Name: "Example", Version: "1", Runtime: "process", Scheduling: Scheduling{Concurrency: 1, MaxQueued: 1}}
	for _, tc := range []struct {
		capability string
		outputs    []string
		valid      bool
	}{
		{"music.generate", []string{"text"}, true},
		{"music.generate", []string{"text", "audio"}, false},
		{"video.generate", []string{"text"}, true},
		{"image.generate", []string{"text"}, false},
	} {
		m.Models = []Model{{ID: "example", Capability: tc.capability, OutputKinds: tc.outputs}}
		if err := m.Validate(); (err == nil) != tc.valid {
			t.Errorf("%s %v: %v", tc.capability, tc.outputs, err)
		}
	}
}
