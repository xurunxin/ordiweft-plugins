package tapnowweb

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestDeploymentUsesExistingAccountPath(t *testing.T) {
	dir := t.TempDir()
	values := map[string]string{"TAPNOW_WEB_ORIGIN": "https://app.tapnow.ai", "TAPNOW_WEB_TOKEN": "synthetic-only", "TAPNOW_WEB_ORG": "fixture-org", "TAPNOW_CATALOG_SCRIPT": "fixture-script"}
	p := NewDeployment(dir, func(k string) string {
		v, ok := values[k]
		if !ok {
			t.Fatalf("unexpected setting %s", k)
		}
		return v
	}, 12345)
	client := p.(*Controller).Client
	if client.dir != filepath.Join(dir, "tapnow-web") || client.origin != values["TAPNOW_WEB_ORIGIN"] || client.token != "synthetic-only" || client.org != "fixture-org" || client.refreshScript != "fixture-script" || client.MaxReferenceBytes != 12345 {
		t.Fatal("Web account location, configuration or upload limit changed")
	}
	raw, err := p.Manifest()
	var manifest struct{ ID string }
	if err != nil || json.Unmarshal(raw, &manifest) != nil || manifest.ID != "tapnow-web" {
		t.Fatal("deployment identity changed")
	}
}
