package tapnowweb

import (
	"crypto/sha256"
	"fmt"
	"math"
	"testing"
)

func TestWalletCapBindsQueuedGenerationToQuotedWallet(t *testing.T) {
	identity := Identity{User: "synthetic", Org: "team"}
	meta := map[string]any{"walletMaxCost": 6.5, "walletScope": fmt.Sprintf("%x", sha256.Sum256([]byte(`{"user_id":"synthetic","org_id":"team"}`)))}
	request := Request{UseEstimatedCost: true}
	if err := walletCap(&request, meta); err != nil || !request.matchesWallet(identity) || request.UseEstimatedCost || request.MaxCost != 6.5 {
		t.Fatalf("missing native cap: %+v %v", request, err)
	}
	request.MaxCost = 3
	if err := walletCap(&request, meta); err != nil || request.MaxCost != 3 {
		t.Fatal("wallet cap widened prior approval")
	}
	if request.matchesWallet(Identity{User: "other", Org: "team"}) {
		t.Fatal("changed account accepted")
	}
	for _, cost := range []any{nil, 0.0, -1.0, math.NaN(), math.Inf(1)} {
		meta["walletMaxCost"] = cost
		if walletCap(&request, meta) == nil {
			t.Fatal("invalid wallet cap accepted")
		}
	}
}
