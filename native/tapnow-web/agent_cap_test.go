package tapnowweb

import (
	"math"
	"testing"
)

func TestAgentWebBudgetCannotExpandToSavedNodeBudget(t *testing.T) {
	p := requestPayload{MaxCost: 100}
	for _, bad := range []any{nil, "2", -1.0, math.NaN(), math.Inf(1)} {
		r := Request{MaxCost: p.MaxCost}
		if e := agentCap(&r, p, map[string]any{"agentRunId": "run", "agentMaxCost": bad}); e == nil {
			t.Fatal("unapproved cap accepted", bad)
		}
	}
	for _, cap := range []float64{0, 2, 500} {
		r := Request{MaxCost: p.MaxCost}
		e := agentCap(&r, p, map[string]any{"agentRunId": "run", "agentMaxCost": cap})
		if e != nil || r.MaxCost > cap || r.MaxCost > p.MaxCost {
			t.Fatal("budget expanded", r, e)
		}
	}
	r := Request{MaxCost: p.MaxCost}
	if e := agentCap(&r, p, map[string]any{"agentMaxCost": 2.0}); e != nil || r.MaxCost != 100 {
		t.Fatal("manual node budget changed", r, e)
	}
	for _, cap := range []float64{0, 2, 500} {
		r := Request{MaxCost: p.MaxCost}
		if e := agentCap(&r, p, map[string]any{"mcpPlanId": "plan", "agentMaxCost": cap}); e != nil || r.MaxCost > cap || r.MaxCost > p.MaxCost {
			t.Fatal("MCP approved cap expanded", r, e)
		}
	}
	r = Request{MaxCost: p.MaxCost}
	if e := agentCap(&r, p, map[string]any{"mcpPlanId": "plan"}); e == nil {
		t.Fatal("MCP missing cap accepted")
	}
}

func TestExternalWebBudgetRequiresReservedCap(t *testing.T) {
	p := requestPayload{MaxCost: 100}
	r := Request{MaxCost: p.MaxCost}
	if e := agentCap(&r, p, map[string]any{"executionRunId": "external"}); e == nil {
		t.Fatal("external job inherited an unreserved node budget")
	}
	r = Request{MaxCost: p.MaxCost}
	if e := agentCap(&r, p, map[string]any{"executionRunId": "external", "agentMaxCost": 2.0}); e != nil || r.MaxCost != 2 {
		t.Fatal("external reservation not enforced", r)
	}
}

func TestAgentEstimateModeIsBoundToApprovedBudget(t *testing.T) {
	p := requestPayload{Provider: "tapnow-web", UseEstimatedCost: true}
	for _, key := range []string{"agentRunId", "mcpPlanId", "executionRunId"} {
		r := Request{UseEstimatedCost: true}
		if err := agentCap(&r, p, map[string]any{key: "run"}); err == nil {
			t.Fatal("unapproved estimate accepted", key)
		}
		r = Request{UseEstimatedCost: true}
		if err := agentCap(&r, p, map[string]any{key: "run", "agentMaxCost": 2.0}); err != nil || r.UseEstimatedCost || r.MaxCost != 2 {
			t.Fatal("approved budget not enforced", key, r, err)
		}
		p.AutoUpload, p.UploadConsent = true, true
		r = Request{MaxCost: 2}
		if err := agentCap(&r, p, map[string]any{key: "run", "agentMaxCost": 2.0}); err == nil {
			t.Fatal("automatic manual upload accepted for agent", key)
		}
		p.AutoUpload, p.UploadConsent = false, false
	}
}
