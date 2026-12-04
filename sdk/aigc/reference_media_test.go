package aigc

import "testing"

func TestManifestReferenceMediaLimits(t *testing.T) {
	each := ReferenceMediaLimits{MIMETypes: []string{"audio/wav", "audio/mpeg"}, MinDurationMS: 2000, MaxDurationMS: 15000, MaxTotalDurationMS: 15000}
	model := Model{ID: "example-video", Capability: "video.generate", InputKinds: []string{"audio"}, MaxInputs: 3}
	manifest := Manifest{APIVersion: 2, ID: "example", Name: "Example", Version: "1", Runtime: "process", Scheduling: Scheduling{Concurrency: 1, MaxQueued: 1}}
	for _, scenario := range []struct {
		name   string
		limits map[string]ReferenceMediaLimits
		valid  bool
	}{
		{"legacy", nil, true},
		{"declared audio", map[string]ReferenceMediaLimits{"audio": each}, true},
		{"undeclared reference kind", map[string]ReferenceMediaLimits{"video": {MaxDurationMS: 15000}}, false},
		{"wrong MIME kind", map[string]ReferenceMediaLimits{"audio": {MIMETypes: []string{"video/mp4"}}}, false},
		{"contradictory duration", map[string]ReferenceMediaLimits{"audio": {MinDurationMS: 16000, MaxTotalDurationMS: 15000}}, false},
		{"canvas dimensions on audio", map[string]ReferenceMediaLimits{"audio": {MinSidePixels: 300}}, false},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			model.ReferenceMedia = scenario.limits
			manifest.Models = []Model{model}
			if err := manifest.Validate(); (err == nil) != scenario.valid {
				t.Fatalf("model declaration validation returned %v", err)
			}
		})
	}
}
