package codexauth

import (
	"context"
	"encoding/base64"
	"fmt"
	"testing"
	"testing/synctest"
	"time"
)

func TestCreationAuthorizationNaturalExpiry(t *testing.T) {
	s := NewManagedStore(t.TempDir(), func(context.Context) error { t.Fatal("unexpected refresh"); return nil })
	synctest.Test(t, func(t *testing.T) {
		exp := time.Now().Add(time.Minute)
		jwt := "local." + base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf(`{"exp":%d}`, exp.Unix()))) + ".fixture"
		original := authFile{Tokens: tokens{AccessToken: jwt, AccountID: "test", RefreshToken: "never-use"}}
		if err := s.write(original); err != nil {
			t.Fatal(err)
		}
		id, err := s.Identity()
		if err != nil {
			t.Fatal(err)
		}
		a := s.CreationAuthorization()
		if !a.AvailableAt(time.Now()) || a.ExpiresAt != exp.UnixMilli() {
			t.Fatal("valid login hidden")
		}
		time.Sleep(time.Minute)
		if s.CreationAuthorization().AvailableAt(time.Now()) || a.AvailableAt(time.Now()) {
			t.Fatal("expired login visible")
		}
		after, err := s.read()
		if err != nil || after.Tokens != original.Tokens {
			t.Fatal("credentials changed")
		}
		if next, e := s.Identity(); e != nil || next != id {
			t.Fatal("receipt identity changed")
		}
		original.Tokens.AccessToken = "opaque"
		if err := s.write(original); err != nil {
			t.Fatal(err)
		}
		if s.CreationAuthorization().Ready {
			t.Fatal("unknown expiry")
		}
	})
}
