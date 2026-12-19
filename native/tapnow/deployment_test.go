package tapnow

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestDeploymentUsesExistingAccountPath(t *testing.T) {
	dir := t.TempDir()
	p := NewDeployment(dir, func(k string) string {
		if k != "TAPNOW_ENDPOINT" {
			t.Fatalf("unexpected setting %s", k)
		}
		return "https://fixture.invalid"
	}, 1)
	client := p.(*Controller).Client
	if client.dir != filepath.Join(dir, "tapnow-account") || client.endpoint != "https://fixture.invalid" {
		t.Fatal("MCP account location or endpoint changed")
	}
	raw, err := p.Manifest()
	var manifest struct{ ID string }
	if err != nil || json.Unmarshal(raw, &manifest) != nil || manifest.ID != "tapnow" {
		t.Fatal("deployment identity changed")
	}
}
