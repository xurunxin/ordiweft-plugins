// SPDX-License-Identifier: Apache-2.0
package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestReadOnlyAccountBalance(t *testing.T) {
	for _, c := range []struct {
		body string
		ok   bool
		n    float64
	}{
		{`{"success":true,"remain_credits":0}`, true, 0},
		{`{"success":true,"remain_credits":"42.5","remain_balance":5}`, true, 42.5},
		{`{"success":true,"used_credits":12}`, false, 0},
		{`{"success":false,"remain_credits":0}`, false, 0},
		{`{"success":true,"remain_credits":1e999}`, false, 0},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" || r.URL.RequestURI() != "/v1/user/balance" || r.Header.Get("Authorization") != "Bearer fixture" {
				t.Error("unexpected request")
			}
			io.WriteString(w, c.body)
		}))
		p := plugin{client: srv.Client(), base: srv.URL}
		b, e := p.balance(t.Context(), "fixture")
		srv.Close()
		if (e == nil) != c.ok || b.Credits != c.n || c.ok && (b.Unit != "APIMART_CREDIT" || b.Version != 1) {
			t.Fatal(c, b, e)
		}
	}
}
