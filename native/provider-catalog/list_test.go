package providermodels

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCompletePaginationAndNoCredentialRedirect(t *testing.T) {
	for _, mode := range []string{"complete", "missing-page", "redirect", "duplicate"} {
		t.Run(mode, func(t *testing.T) {
			redirected := false
			target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { redirected = true }))
			defer target.Close()
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer synthetic" {
					t.Error("metadata request contract")
				}
				if mode == "redirect" {
					http.Redirect(w, r, target.URL, 302)
					return
				}
				page := r.URL.Query().Get("page_no")
				if page == "1" {
					fmt.Fprint(w, `{"output":{"total":2,"models":[{"model":"first"}]}}`)
					return
				}
				switch mode {
				case "missing-page":
					http.Error(w, "synthetic secret must not escape", 503)
				case "duplicate":
					fmt.Fprint(w, `{"output":{"total":2,"models":[{"model":"first"}]}}`)
				default:
					fmt.Fprint(w, `{"output":{"total":2,"models":[{"model":"second"}]}}`)
				}
			}))
			defer srv.Close()
			ids, e := List(context.Background(), srv.Client(), srv.URL, "synthetic", true)
			if mode == "complete" {
				if e != nil || len(ids) != 2 || ids[1] != "second" || calls != 2 {
					t.Fatal(ids, e, calls)
				}
			} else if e == nil || ids != nil {
				t.Fatal("partial/untrusted catalog accepted", ids, e)
			}
			if redirected {
				t.Fatal("credential redirect followed")
			}
		})
	}
}
