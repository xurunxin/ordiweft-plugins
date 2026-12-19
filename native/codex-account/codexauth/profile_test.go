package codexauth

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestSelectedProfileControlsCredentialResolutionAndOfficialRefresh(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	os.WriteFile(filepath.Join(a, "auth.json"), []byte(`{"tokens":{"access_token":"synthetic-a"}}`), 0600)
	os.WriteFile(filepath.Join(b, "auth.json"), []byte(`{"tokens":{"access_token":"synthetic-b"}}`), 0600)
	oldCalls, newCalls := 0, 0
	st := NewManagedStore(a, func(context.Context) error { oldCalls++; return nil })
	first, e := st.Resolve(context.Background(), false)
	if e != nil || first.AccessToken != "synthetic-a" {
		t.Fatal("initial source")
	}
	st.SetManagedProfile(b, func(context.Context) error { newCalls++; return nil })
	next, e := st.ForceRefresh(context.Background())
	if e != nil || next.AccessToken != "synthetic-b" || oldCalls != 0 || newCalls != 1 || !st.Check().OK {
		t.Fatal("old credential or refresh controller retained", e)
	}
}
