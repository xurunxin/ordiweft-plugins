package codexbridge

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type profileFixture struct {
	connected, pending, closed bool
	err                        error
	starts, logouts            int
}

func (f *profileFixture) Status(context.Context) (Status, error) {
	return Status{Enabled: true, Connected: f.connected, Pending: f.pending}, f.err
}
func (f *profileFixture) Start(context.Context) (DeviceCode, error) {
	f.starts++
	return DeviceCode{}, nil
}
func (f *profileFixture) Cancel(context.Context, string) error { return nil }
func (f *profileFixture) Logout(context.Context) error         { f.logouts++; return nil }
func (f *profileFixture) Refresh(context.Context) error        { return nil }
func (f *profileFixture) Close()                               { f.closed = true }
func (f *profileFixture) Pending() bool                        { return f.pending }
func profileTestSetup(t *testing.T) (*Profiles, *profileFixture, *profileFixture) {
	t.Helper()
	dir := t.TempDir()
	p, e := NewProfiles("fixture", filepath.Join(dir, "dedicated"), t.TempDir(), filepath.Join(dir, "work"), filepath.Join(dir, "mode.json"), "dedicated")
	if e != nil {
		t.Fatal(e)
	}
	a, b := &profileFixture{}, &profileFixture{connected: true}
	p.current = a
	p.factory = func(mode string) Controller {
		if mode == "existing" {
			return b
		}
		return a
	}
	return p, a, b
}
func TestProfileSelectionPersistsWithoutGrantOrLogout(t *testing.T) {
	p, a, b := profileTestSetup(t)
	home, e := p.SelectProfile(context.Background(), "existing")
	if e != nil || home != p.existing {
		t.Fatal(e)
	}
	if !a.closed || b.closed || a.logouts+b.logouts+a.starts+b.starts != 0 {
		t.Fatal("selection mutated account")
	}
	s, e := p.Status(context.Background())
	if e != nil || !s.Connected || !s.ExistingAvailable || !s.CanSelectProfile || s.ProfileMode != "existing" {
		t.Fatal("status", e)
	}
	raw, _ := os.ReadFile(p.path)
	if string(raw) != `{"mode":"existing"}` || strings.Contains(string(raw), p.existing) {
		t.Fatal("record not mode-only")
	}
	reloaded, e := NewProfiles("fixture", p.dedicated, p.existing, filepath.Join(t.TempDir(), "work"), p.path, "dedicated")
	if e != nil || reloaded.ProfileHome() != p.existing {
		t.Fatal("selection not restored", e)
	}
	reloaded.Close()
}
func TestProfileSelectionPreservesOldModeOnFailures(t *testing.T) {
	p, a, b := profileTestSetup(t)
	b.err = errors.New("probe failed")
	if _, e := p.SelectProfile(context.Background(), "existing"); e == nil || p.ProfileHome() != p.dedicated || a.closed || !b.closed {
		t.Fatal("failed probe replaced mode")
	}
	b.err = nil
	b.closed = false
	a.pending = true
	if _, e := p.SelectProfile(context.Background(), "existing"); !errors.Is(e, ErrConflict) {
		t.Fatal("pending login switched")
	}
	a.pending = false
	file := filepath.Join(t.TempDir(), "file")
	os.WriteFile(file, []byte("fixture"), 0600)
	p.path = filepath.Join(file, "mode.json")
	if _, e := p.SelectProfile(context.Background(), "existing"); e == nil || p.ProfileHome() != p.dedicated || a.closed {
		t.Fatal("failed persistence replaced mode")
	}
}
func TestProfileSelectionRequiresOperatorPermission(t *testing.T) {
	dir := t.TempDir()
	p, e := NewProfiles("fixture", filepath.Join(dir, "dedicated"), "", filepath.Join(dir, "work"), filepath.Join(dir, "mode.json"), "dedicated")
	if e != nil {
		t.Fatal(e)
	}
	p.current = &profileFixture{}
	if _, e = p.SelectProfile(context.Background(), "existing"); !errors.Is(e, ErrDisabled) {
		t.Fatal("unapproved profile used")
	}
	if _, e = p.SelectProfile(context.Background(), `C:\arbitrary`); !errors.Is(e, ErrDisabled) {
		t.Fatal("arbitrary path used")
	}
	os.WriteFile(p.path, []byte(`{"mode":"existing"}`), 0600)
	if _, e = NewProfiles("fixture", p.dedicated, "", filepath.Join(dir, "work"), p.path, "dedicated"); e == nil {
		t.Fatal("saved mode overrode revoked permission")
	}
}
