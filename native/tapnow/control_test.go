package tapnow

import (
	"testing"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

func TestConnectionViewOwnsMessagesAndAdminActions(t *testing.T) {
	c := NewController(nil)
	admin := c.connectionView(plugincontrol.Request{Actor: plugincontrol.Actor{Label: "root", Admin: true}})
	if admin.Title == "" || len(admin.Messages) == 0 || len(admin.Actions) != 3 {
		t.Fatalf("admin view = %+v", admin)
	}
	if admin.Actions[0].RedirectField != "authorizationUrl" || admin.Actions[0].Path != "/connect" || admin.Actions[0].Prefix != "admin" {
		t.Fatalf("connect action = %+v", admin.Actions[0])
	}
	member := c.connectionView(plugincontrol.Request{Actor: plugincontrol.Actor{Label: "alice"}})
	if len(member.Actions) != 0 || len(member.Messages) == 0 {
		t.Fatalf("member view = %+v", member)
	}
}

func TestCreationCatalogNeverRenewsExpiredAccount(t *testing.T) {
	c := &Client{account: account{Access: "fixture", Refresh: "synthetic", Expires: time.Now().Unix() - 1}}
	before := c.account
	if s := c.catalogStatus(); s.Connected || len(s.Services) != 0 || s.Reason == "" || c.account != before {
		t.Fatal("expired catalog or changed credentials")
	}
	if NewController(c).CreationAuthorization().Ready {
		t.Fatal("expired SDK status")
	}
	if !c.Status().Connected {
		t.Fatal("lost account management")
	}
	c.account.Expires = time.Now().Unix() + 600
	if !c.catalogStatus().Connected {
		t.Fatal("valid account hidden")
	}
}
