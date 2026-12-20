package deployment

import (
	"encoding/json"
	"testing"
)

func TestControllersDeclareDistinctTargets(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range Controllers(t.TempDir(), func(string) string { return "" }, 4096) {
		b, err := p.Manifest()
		var m struct{ ID string }
		if err != nil || json.Unmarshal(b, &m) != nil || m.ID == "" || seen[m.ID] {
			t.Fatal("invalid deployment manifest", err)
		}
		seen[m.ID] = true
	}
	if len(seen) != 2 || !seen["tapnow"] || !seen["tapnow-web"] {
		t.Fatal("unexpected controller set", seen)
	}
}
