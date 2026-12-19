package tapnowweb

import (
	"net/http"
	"strings"
	"testing"
)

func TestAccountAndLoginSyncViewsDescribeGenericPanels(t *testing.T) {
	view := renderAccountView(AuthStatus{
		Configured: true, Connected: true, Refreshable: true, CredentialsSaved: true,
		ExpiresAt: 1791936000000, LastRefreshAt: 1791935000000, RetryAt: 1791937000000, Storage: "fixture-storage",
	}, "https://canvas.example.com")
	if view.Title == "" || view.Badge != "连接已验证" || len(view.Facts) != 5 || len(view.Actions) != 3 || len(view.Forms) != 2 || len(view.Scripts) != 1 {
		t.Fatalf("account view = %+v", view)
	}
	login := view.Forms[0]
	if login.ID != "login" || login.Method != http.MethodPost || login.Path != "/auth/login" || len(login.Fields) != 5 {
		t.Fatalf("login form = %+v", login)
	}
	if login.Fields[0].Key != "_accountType" || login.Fields[0].Type != "select" || len(login.Fields[0].Options) != 2 {
		t.Fatalf("account type selector = %+v", login.Fields[0])
	}
	if view.Forms[1].Method != http.MethodPut || view.Forms[1].Path != "/auth" {
		t.Fatalf("import form = %+v", view.Forms[1])
	}
	script := view.Scripts[0]
	if script.ID != "sync" || !strings.Contains(script.Text, "providerSync=") || !strings.Contains(script.Text, "syncNonce=") || strings.Contains(script.Text, "tapnowSync=") {
		t.Fatalf("sync script = %q", script.Text)
	}
	if got := syncScriptForOrigin("http://127.0.0.1:5199"); got == "" {
		t.Fatal("local origin refused")
	}
	if got := syncScriptForOrigin("http://remote.example"); got != "" {
		t.Fatal("remote insecure origin accepted")
	}
	bridge := loginSyncView()
	if bridge.Title == "" || bridge.PayloadField != "login" || len(bridge.AllowedOrigins) != 2 || bridge.SaveAction.Prefix != "admin" || bridge.SaveAction.Path != "/auth" || bridge.ReadyMessage == "" || bridge.SyncMessage == "" {
		t.Fatalf("login sync view = %+v", bridge)
	}
}

func TestUsageViewRendersCardsGroupsTableAndPagination(t *testing.T) {
	usage := 6.5
	balance := 12.0
	page := &UsagePage{
		Page: 2, PageSize: 50, Total: 101, Complete: true, SyncedAt: 1791936000000,
		Summary: UsageSummary{
			Scope: "fixture", Count: 101, Main: Totals{Consumed: 12, Deposited: 100, Net: 88}, Quota: Totals{Consumed: 4, Deposited: 10, Net: 6},
			ImageCount: 2, VideoSeconds: 6.5,
			ByModel:    []Aggregate{{Name: "model-a", Consumed: 12, Deposited: 0, Count: 1}},
			ByOperator: []Aggregate{{Name: "", Consumed: 1, Deposited: 2, Count: 3}},
			ByDay:      []Aggregate{{Name: "2026-10-14", Consumed: 1, Deposited: 2, Count: 3}},
		},
		Transactions: []Transaction{{
			ID: "t1", At: 1791936000000, Operator: "operator", Model: "Foo Image", Kind: "image", Category: "agent",
			Amount: 12, Type: "CONSUME", Status: "COMPLETED", Description: "detail text", Usage: &usage, Balance: &balance,
		}},
	}
	filter := UsageFilter{From: "2026-10-14", To: "2026-10-14", Model: "Foo Image", Operator: "operator"}
	view := renderUsageView(page, true, 2, 50, filter, true)
	if view.Title == "" || view.Status == "" || len(view.Actions) != 3 || !view.FiltersVisible || view.FilterAction == nil {
		t.Fatalf("usage view = %+v", view)
	}
	if len(view.Cards) != 3 || len(view.Groups) != 3 || view.Table == nil || len(view.Table.Columns) != 7 || len(view.Table.Rows) != 1 {
		t.Fatalf("usage view content = %+v", view)
	}
	row := view.Table.Rows[0]
	if len(row.Cells) != 7 || row.Cells[0].Format != "datetime" || row.Cells[1].Text != "operator" || row.Cells[2].Sub != "Agent · image" || row.Detail != "detail text" || row.Cells[4].Format != "number" {
		t.Fatalf("usage row = %+v", row)
	}
	if view.Pagination == nil || view.Pagination.Previous == nil || view.Pagination.Previous.Disabled || view.Pagination.Next == nil || view.Pagination.Next.Disabled {
		t.Fatalf("pagination = %+v", view.Pagination)
	}
	if !strings.Contains(view.Pagination.Previous.Path, "model=Foo+Image") || !strings.Contains(view.Pagination.Previous.Path, "page=1") {
		t.Fatalf("previous path = %q", view.Pagination.Previous.Path)
	}
	empty := renderUsageView(nil, false, 1, 50, UsageFilter{}, false)
	if empty.Cards != nil || empty.Table != nil || empty.FiltersVisible || !empty.Actions[0].Disabled {
		t.Fatalf("empty usage view = %+v", empty)
	}
}

func TestDynamicAccountingModelsUseGenericKind(t *testing.T) {
	controller := NewController(New("", "", "", t.TempDir(), ""))
	models := controller.DynamicAccountingModels()
	if len(models) == 0 {
		t.Fatal("missing baseline accounting models")
	}
	for _, model := range models {
		if model.Kind != "credits" || model.Acquisition != "quote_and_invoice" {
			t.Fatalf("accounting model = %+v", model)
		}
	}
}
