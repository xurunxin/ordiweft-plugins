package mediahistory

import (
	"encoding/json"
	"testing"
)

func TestLegacyCreditUnits(t *testing.T) {
	if creditUnit.NumSubexp() != 0 {
		t.Fatal("unexpected capture in cost parser")
	}
	for _, unit := range []string{"TapNow积分", "tapNOW 积分", "TAPIES"} {
		if CreditCurrency(unit) != "tapies" {
			t.Fatalf("lost unit %q", unit)
		}
	}
	for _, unit := range []string{"积分", "tap", "tapies2", "USD", "fakeTapnow积分"} {
		if CreditCurrency(unit) != "" {
			t.Fatalf("accepted %q", unit)
		}
	}
}

func TestDraftTargetScope(t *testing.T) {
	const model = "seedance-2.5-draft"
	if !json.Valid([]byte(DraftTarget("tapnow-web", model))) ||
		DraftTarget("tapnow", model) != "" || DraftTarget("tapnow-web", "new") != "" {
		t.Fatal("changed legacy draft fallback scope")
	}
}
