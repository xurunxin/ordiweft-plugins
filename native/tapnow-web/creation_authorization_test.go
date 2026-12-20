package tapnowweb

import (
	"context"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
	"testing"
	"testing/synctest"
	"time"
)

func TestCreationAuthorizationNaturalExpiry(t *testing.T) {
	baseline := Baseline()
	synctest.Test(t, func(t *testing.T) {
		c := &Client{token: "local", verified: true, expiresAt: time.Now().Add(time.Minute).UnixMilli(), catalog: baseline}
		ctl := NewController(c)
		for _, want := range []bool{true, false} {
			r, err := ctl.Serve(context.Background(), plugincontrol.Route{Name: "status"}, plugincontrol.Request{}, nil)
			a := ctl.CreationAuthorization()
			if err != nil || r.Body.(map[string]any)["available"] != want || c.AuthStatus().Connected != want || c.Status().Connected != want || a.AvailableAt(time.Now()) != want || a.ExpiresAt != c.expiresAt {
				t.Fatal("inconsistent catalog or login", want)
			}
			if len(c.Status().Catalog.Models) == 0 || !c.verified || c.token != "local" {
				t.Fatal("history or credentials changed")
			}
			time.Sleep(time.Minute)
		}
	})
}
