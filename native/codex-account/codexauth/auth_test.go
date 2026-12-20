package codexauth

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type noNetwork func(*http.Request) (*http.Response, error)

func (f noNetwork) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func syntheticJWT(exp int64) string {
	raw, _ := json.Marshal(map[string]int64{"exp": exp})
	return "fixture." + base64.RawURLEncoding.EncodeToString(raw) + ".fixture"
}
func TestManagedRefreshUsesOfficialControllerWithoutDirectOAuth(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, "auth.json")
	write := func(token string) {
		raw, _ := json.Marshal(authFile{Tokens: tokens{AccessToken: token, RefreshToken: "synthetic-private-refresh"}})
		if err := os.WriteFile(path, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(syntheticJWT(1))
	fresh := syntheticJWT(time.Now().Add(time.Hour).Unix())
	calls := 0
	st := NewManagedStore(home, func(context.Context) error { calls++; write(fresh); return nil })
	st.httpClient = &http.Client{Transport: noNetwork(func(*http.Request) (*http.Response, error) {
		t.Error("direct OAuth must not run")
		return nil, errors.New("forbidden")
	})}
	creds, err := st.Resolve(context.Background(), true)
	if err != nil || creds.AccessToken != fresh || calls != 1 {
		t.Fatal("managed refresh failed")
	}
	if _, err := st.ForceRefresh(context.Background()); err != nil || calls != 2 {
		t.Fatal("managed force refresh failed")
	}
	st.managedRefresh = func(context.Context) error { return errors.New("synthetic-private-refresh") }
	_, err = st.ForceRefresh(context.Background())
	if err == nil || strings.Contains(err.Error(), "synthetic-private-refresh") {
		t.Fatal("refresh error leaked private content")
	}
}
