// SPDX-License-Identifier: Apache-2.0
package modelpricing

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type walletTransport func(*http.Request) (*http.Response, error)

func (f walletTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestMiniMaxAdminBalance(t *testing.T) {
	const key = "synthetic-management-credential"
	const signed = `{"group_id":"123","available_amount":"-7.30","cash_balance":"0.00","currency":"CNY","balance_as_of":1793548800}`
	now := time.Unix(1793548801, 0)
	for _, tc := range []struct {
		name, key, body string
		status          int
		want            float64
		ok              bool
	}{
		{"debt", key, signed, 200, -7.3, true},
		{"zero", key, strings.Replace(signed, "-7.30", "0", 1), 200, 0, true},
		{"available", key, strings.Replace(signed, "-7.30", "152.35", 1), 200, 152.35, true},
		{"inference", "sk-api-synthetic-fixture", signed, 200, 0, false},
		{"redirect", key, signed, 302, 0, false},
		{"forbidden", key, signed, 403, 0, false},
		{"throttled", key, signed, 429, 0, false},
		{"missing", key, strings.Replace(signed, "available_amount", "other", 1), 200, 0, false},
		{"wrong currency", key, strings.Replace(signed, "CNY", "USD", 1), 200, 0, false},
		{"stale", key, strings.Replace(signed, "1793548800", "1693548800", 1), 200, 0, false},
		{"nonfinite", key, strings.Replace(signed, "-7.30", "NaN", 1), 200, 0, false},
		{"error", key, strings.Replace(signed, "{", `{"error":{},`, 1), 200, 0, false},
		{"oversize", key, signed + strings.Repeat(" ", 1<<15), 200, 0, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			tr := walletTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.Method != "GET" || r.URL.String() != "https://api.minimax.cn/v1/admin/balance" || r.Header.Get("Authorization") != "Bearer "+key || r.Body != nil {
					t.Fatal("unexpected balance request")
				}
				return &http.Response{StatusCode: tc.status, Header: http.Header{"Location": []string{"https://invalid.example/"}}, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})
			amount, at, ok := miniMaxBalance(t.Context(), tc.key, tr, now)
			if ok != tc.ok || amount != tc.want || ok && at != 1793548800000 || !ok && at != 0 || calls > 1 || tc.key != key && calls != 0 {
				t.Fatalf("amount=%g at=%d ok=%v calls=%d", amount, at, ok, calls)
			}
		})
	}
}
