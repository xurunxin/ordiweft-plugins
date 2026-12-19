package tapnow

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestNativeVersionAssociation(t *testing.T) {
	for _, tc := range []struct {
		name, id, explicit string
		ids                []string
		want               string
		bad                bool
	}{
		{"single legacy", "old", "", []string{"a"}, "a", false}, {"ordered multi", "legacy-job-1", "", []string{"a", "b"}, "b", false}, {"explicit multi", "new-version", "b", []string{"a", "b"}, "b", false}, {"ambiguous multi", "old", "", []string{"a", "b"}, "", true}, {"forged explicit", "legacy-job-1", "z", []string{"a", "b"}, "", true}, {"wrong index binding", "legacy-job-1", "a", []string{"a", "b"}, "", true}, {"duplicate ticket", "old", "", []string{"a", "a"}, "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := fmt.Sprintf(`{"id":%q,"providerNodeId":%q,"endpoint":"tapnow","ticket":{"project_id":"p","node_ids":%s}}`, tc.id, tc.explicit, mustNativeJSON(tc.ids))
			var v map[string]any
			_ = json.Unmarshal([]byte(raw), &v)
			n, e := NativeImageOfVersion(v)
			if tc.bad {
				if e == nil {
					t.Fatal("ambiguous binding accepted")
				}
			} else if e != nil || n.NodeID != tc.want {
				t.Fatalf("%+v %v", n, e)
			}
		})
	}
}

func mustNativeJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
