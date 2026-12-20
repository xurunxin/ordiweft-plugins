package transport

import (
	"encoding/json"
	"testing"
)

func TestOriginalVideoCompletion(t *testing.T) {
	recorded := VideoCompletion{ID: "job", Model: "original", State: "done", Submission: "accepted", Route: "api", CommandDigest: "command", ReceiptDigest: "receipt", MediaURL: "https://example.invalid/original"}
	for _, tc := range []struct {
		field, value string
		valid        bool
	}{
		{"Route", "api", true}, {"Route", "cli", true}, {"Route", "other", false},
		{"ID", "swapped", false}, {"Model", "swapped", false}, {"State", "error", false},
		{"Submission", "unknown", false}, {"MediaURL", "", false},
	} {
		raw, _ := json.Marshal(recorded)
		var fields map[string]string
		if err := json.Unmarshal(raw, &fields); err != nil {
			t.Fatal(err)
		}
		fields[tc.field] = tc.value
		raw, _ = json.Marshal(fields)
		value, ok := DecodeCompletion(raw, recorded.ID, recorded.Model)
		if ok != tc.valid || !ok && value != (VideoCompletion{}) || ok && (value.CommandDigest != recorded.CommandDigest || value.ReceiptDigest != recorded.ReceiptDigest) {
			t.Fatalf("%s = %q: accepted=%t", tc.field, tc.value, ok)
		}
	}
}

func TestPortraitAndLayerRulesStayScoped(t *testing.T) {
	for _, tc := range []struct {
		job, route, code string
		valid            bool
	}{
		{"job", "api", "portrait_review_required", true}, {"job", "api", "portrait_input_restricted", true},
		{"job", "cli", "portrait_review_required", false}, {"other", "api", "portrait_review_required", false}, {"job", "api", "unknown", false},
	} {
		raw, _ := json.Marshal(map[string]string{"id": tc.job, "route": tc.route, "errorCode": tc.code})
		if RequiresPortraitReview(raw, "job") != tc.valid {
			t.Fatalf("wrong review diagnosis: %+v", tc)
		}
	}
	layers := map[string]any{"layer_decomposition": true}
	if AdditionalLimits("volcengine", layers) != (ResultLimits{Outputs: 100, Frames: 3600}) ||
		AdditionalLimits("volcengine", nil).Outputs != 0 ||
		AdditionalLimits("unrelated", layers) != (ResultLimits{}) ||
		!VideoReferenceURL("volcengine", "video") || VideoReferenceURL("volcengine", "image") || VideoReferenceURL("unrelated", "video") {
		t.Fatal("unexpected result limits or video reference grant")
	}
}
