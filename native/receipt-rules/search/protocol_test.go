package search

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
)

func TestPreparedSearchHasFixedEndpointAndSchema(t *testing.T) {
	op, issue := Prepare("web_search", []byte(`{"query":"solid","url":"https://other.invalid/"}`))
	if issue != nil || op.URL != "https://api.deepseek.com/v1/tools/search" ||
		!bytes.Contains(op.Body, []byte(`"count":5`)) || bytes.Contains(op.Body, []byte("other.invalid")) {
		t.Fatal("search endpoint or request changed")
	}
	if _, ok := op.Result([]byte(`{"results":[]}`)); !ok {
		t.Fatal("valid empty results discarded")
	}
	if _, ok := op.Result([]byte(`{"content":"wrong operation"}`)); ok {
		t.Fatal("accepted response for another operation")
	}
	for _, tc := range []struct{ tool, body string }{
		{"web_search", `{"query":" " }`}, {"web_search", `{"query":"x","localization":"country"}`},
		{"web_fetch", `{"url":"http://localhost/"}`}, {"web_fetch", `{"url":"http://[::1]"}`},
		{"web_fetch", `{"url":"http://192.168.0.1/"}`}, {"unregistered", `{}`},
	} {
		if req, invalid := Prepare(tc.tool, []byte(tc.body)); invalid == nil || invalid.Dispatch != "not_submitted" || !invalid.AllowCorrection || req.URL != "" {
			t.Fatalf("bad request reached transport: %s", tc.tool)
		}
	}
	req, issue := Prepare("web_fetch", []byte(`{"url":"https://example.com/doc"}`))
	got, ok := req.Result([]byte(`{"content":"ok","url":"https://wrong.invalid/"}`))
	if issue != nil || !ok || got["url"] != "https://example.com/doc" {
		t.Fatal("source identity was overwritten")
	}
}

func TestRejectionsStayDistinctFromUnknownOutcomes(t *testing.T) {
	if Rejection(http.StatusBadGateway, nil, nil) != nil {
		t.Fatal("gateway error treated as a definite rejection")
	}
	denied := Rejection(http.StatusUnauthorized, []byte(`{"error":{"message":"synthetic-value"}}`), func(string) string { return "[redacted]" })
	if denied == nil || denied.Dispatch != "rejected" || denied.AllowCorrection || !denied.RequiresUser || strings.Contains(denied.Message, "synthetic-value") {
		t.Fatal("credential recovery leaked details")
	}
	invalid := Rejection(http.StatusBadRequest, nil, nil)
	if invalid == nil || !invalid.AllowCorrection || invalid.RequiresUser {
		t.Fatal("parameter correction disabled")
	}
}
