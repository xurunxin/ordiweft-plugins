package codexauth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestIdentityBoundAcrossRefresh(t *testing.T) {
	dir := t.TempDir()
	write := func(id string, ttl time.Duration) {
		b, err := json.Marshal(authFile{Tokens: tokens{AccountID: id, AccessToken: syntheticJWT(time.Now().Add(ttl).Unix())}})
		if err != nil || os.WriteFile(filepath.Join(dir, "auth.json"), b, 0600) != nil {
			t.Fatal("invalid fixture")
		}
	}
	write("original", -time.Minute)
	calls := 0
	s := NewManagedStore(dir, func(context.Context) error {
		calls++
		write("changed", time.Hour)
		return nil
	})
	identity, err := s.Identity()
	previous := sha256.Sum256([]byte(filepath.Clean(dir) + "\x00original"))
	if err != nil || identity != hex.EncodeToString(previous[:]) {
		t.Fatal("receipt identity changed during migration")
	}
	if h, err := s.Headers(t.Context(), identity); err == nil || h != nil || calls != 1 {
		t.Fatal("changed account returned headers")
	}
	write("changed", -time.Minute)
	if h, err := s.Headers(t.Context(), identity); err == nil || h != nil || calls != 1 {
		t.Fatal("foreign account refreshed")
	}
	write("original", time.Hour)
	if h, err := s.Headers(t.Context(), identity); err != nil || h.Get("Chatgpt-Account-Id") != "original" || h.Get("Authorization") == "" {
		t.Fatal("original identity rejected")
	}
}

func TestDeploymentRequiresOwnerApprovedProfile(t *testing.T) {
	dedicated := t.TempDir()
	existing := t.TempDir()
	t.Setenv("CODEX_HOME", t.TempDir())
	var options Options
	flags := flag.NewFlagSet("fixture", flag.ContinueOnError)
	options.Flags(flags)
	if err := flags.Parse([]string{"-codex-reuse-login", "-codex-home", "relative"}); err != nil {
		t.Fatal(err)
	}
	if store, c, err := options.Open(dedicated); err == nil || c != nil || store != nil {
		t.Fatal("accepted relative profile")
	}
	options.Home = existing
	store, c, err := options.Open(dedicated)
	if err != nil || c == nil || store.Home() != existing {
		t.Fatal("existing profile changed")
	}
	c.Close()
	options.reuse = false
	options.allowReuse = true
	store, c, err = options.Open(dedicated)
	if err != nil || c == nil || store.Home() != filepath.Join(dedicated, "codex-account") {
		t.Fatal("dedicated profile changed")
	}
	c.Close()
}
