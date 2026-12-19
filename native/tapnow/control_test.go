package tapnow

import (
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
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
