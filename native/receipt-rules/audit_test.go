package receipts

import "testing"

func TestHistoricalRouteAndAccessFailure(t *testing.T) {
	if p := HistoricalAudit("openai-codex"); !p.ExcludeAPI || !p.ExcludeAgent {
		t.Fatal(p)
	}
	if !HistoricalAudit("codex").ExcludeAgent || HistoricalAudit("other").ImplicitAPI || !HistoricalAudit("dashscope").ImplicitAPI {
		t.Fatal("unexpected historical route inference")
	}
	for _, code := range []string{"2153", "2061", "ModelNotOpen", "ModelIDAccessDisabled", "InvalidEndpointOrModel.NotFound"} {
		if f, ok := MatchAdmission(code + " private"); !ok || f.UpstreamCode != code || f.Code != "model_access" {
			t.Fatal(f, ok)
		}
	}
	if f, ok := MatchAdmission("未通过审核 2153"); !ok || f.UpstreamCode != "" || f.Code != "content_review" {
		t.Fatal(f, ok)
	}
	if _, ok := MatchAdmission("unknown"); ok {
		t.Fatal("invented failure")
	}
}
