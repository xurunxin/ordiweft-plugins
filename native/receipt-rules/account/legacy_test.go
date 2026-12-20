package account

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestLegacyReceiptNamespaceAndConnectionKey(t *testing.T) {
	b, _ := json.Marshal(map[string]string{LegacyConnectionKey: "saved"})
	var saved LegacySettings
	if json.Unmarshal(b, &saved) != nil || saved.LegacyConnection != "saved" {
		t.Fatal("serialized account key changed")
	}
	ref := strings.Repeat("b", 64)
	id, ok := LegacyID("codex", ref)
	if !ok || id != "openai-images-"+ref {
		t.Fatal("legacy namespace changed")
	}
	if _, ok = LegacyID("other", ref); ok {
		t.Fatal("foreign account acquired historical prefix")
	}
	if owner, value, ok := LegacyReference(id); !ok || owner != "codex" || value != ref {
		t.Fatal("receipt owner changed")
	}
	if _, _, ok := LegacyReference("openai-images-"); !ok {
		t.Fatal("malformed receipt bypassed namespace guard")
	}
	if _, _, ok := LegacyReference("credential-other-" + ref); ok {
		t.Fatal("ordinary account reclassified")
	}
}
