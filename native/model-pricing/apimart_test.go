package modelpricing

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

type apimartTransport func(*http.Request) (*http.Response, error)

func (transport apimartTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return transport(r)
}

func TestAPIMartRefreshKeepsLastValidGoldPrice(t *testing.T) {
	c := New()
	const model, dimension = "fixture-image", "apimart:size_quality_paid_prices:1%3A1:high"
	c.SetAPIMartModels(func() []*aigc.PricingSpec {
		return []*aigc.PricingSpec{{Provider: "apimart", Model: model, Currency: "USD",
			Rules: []aigc.PricingRule{{Components: []aigc.PricingComponent{{Unit: "image", Dimension: dimension, CatalogPer: "1"}}}},
		}}
	})
	var valid = true
	c.http.Transport = apimartTransport(func(r *http.Request) (*http.Response, error) {
		if r.Method != http.MethodGet || r.URL.Hostname() != "api.apimart.ai" || r.URL.Path != "/api/pricing/model" ||
			r.URL.Query().Get("model") != model || r.Header.Get("Authorization") != "" {
			t.Errorf("unexpected public tariff request: %s %s", r.Method, r.URL)
		}
		body := `{"success":true,"data":{"model_name":"fixture-image","size_quality_paid_prices":{"1:1":{"high":0.0521}}}}`
		if !valid {
			body = `{"success":true,"data":{"model_name":"fixture-image","size_quality_prices":{"1:1":{"high":0.065125}}}}`
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	if err := c.refreshAPIMart(context.Background()); err != nil {
		t.Fatal(err)
	}
	key := RateKey("apimart", model, dimension, "image")
	c.publishOfficialRates()
	if got := c.OfficialRates()[key]; got != "0.0521" {
		t.Fatalf("Gold tariff = %q", got)
	}
	id := apimartSourcePrefix + model
	previous := c.official[id]
	previous.Attempted, previous.Checked = time.Time{}, time.Now().Add(-25*time.Hour)
	c.official[id] = previous
	valid = false
	if err := c.refreshAPIMart(context.Background()); err == nil {
		t.Fatal("public list price was accepted as Gold")
	}
	c.publishOfficialRates()
	if got := c.OfficialRates()[key]; got != "0.0521" || !c.official[id].Failed {
		t.Fatalf("last valid tariff unavailable: %q", got)
	}
}
