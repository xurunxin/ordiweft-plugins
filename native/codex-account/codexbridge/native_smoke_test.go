package codexbridge

import (
	"context"
	"os"
	"testing"
	"time"
)

// Opt-in metadata-only interoperability check. No login/start or model request.
func TestNativeAnonymousAccountProtocol(t *testing.T) {
	binary := os.Getenv("ORDIWEFT_OFFICIAL_CODEX_BIN")
	if binary == "" {
		t.Skip("NOT_RUN: explicit official native executable is required")
	}
	manager := New(binary, t.TempDir())
	defer manager.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	status, err := manager.Status(ctx)
	if err != nil {
		t.Fatalf("anonymous official account protocol unavailable: %v", err)
	}
	if !status.Enabled || status.Connected || status.Pending {
		t.Fatal("fresh isolated profile is not anonymous")
	}
}

// Owner-authorized metadata-only reuse check. No secret file is opened by this test.
func TestNativeExistingAccountProtocol(t *testing.T) {
	binary, profile := os.Getenv("ORDIWEFT_OFFICIAL_CODEX_BIN"), os.Getenv("ORDIWEFT_EXISTING_CODEX_PROFILE")
	if binary == "" || profile == "" {
		t.Skip("NOT_RUN: explicit owner profile and official executable required")
	}
	manager := NewExisting(binary, profile, t.TempDir())
	defer manager.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	status, err := manager.Status(ctx)
	if err != nil {
		t.Fatalf("official existing-profile metadata unavailable: %v", err)
	}
	if status.ProfileMode != "existing" || !status.Enabled || status.Pending {
		t.Fatal("unexpected existing-profile state")
	}
	t.Logf("safe official status: connected=%t plan=%s pending=%t", status.Connected, status.PlanType, status.Pending)
}
