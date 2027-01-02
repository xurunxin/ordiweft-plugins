// SPDX-License-Identifier: Apache-2.0
package modelpricing

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// MiniMaxBalance reads the workspace's pay-as-you-go wallet. The key is
// reserved for this fixed admin endpoint and never passed to a model.
func MiniMaxBalance(ctx context.Context, key string) (float64, int64, bool) {
	transport, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		return 0, 0, false
	}
	t := transport.Clone()
	t.Proxy = nil
	defer t.CloseIdleConnections()
	return miniMaxBalance(ctx, key, t, time.Now())
}

var amountCNY = regexp.MustCompile(`^-?[0-9]{1,13}(\.[0-9]{1,12})?$`)

func miniMaxBalance(ctx context.Context, key string, transport http.RoundTripper, now time.Time) (float64, int64, bool) {
	if len(key) < 16 || len(key) > 4096 || strings.HasPrefix(key, "sk-api-") || strings.HasPrefix(key, "sk-cp-") || strings.ContainsAny(key, " \r\n\t") {
		return 0, 0, false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.minimax.cn/v1/admin/balance", nil)
	if err != nil {
		return 0, 0, false
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Accept", "application/json")
	client := http.Client{Transport: transport, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return 0, 0, false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 0, 0, false
	}
	const max = 16 << 10
	raw, err := io.ReadAll(io.LimitReader(res.Body, max+1))
	var v struct {
		Group     string          `json:"group_id"`
		Available string          `json:"available_amount"`
		Currency  string          `json:"currency"`
		At        int64           `json:"balance_as_of"`
		Error     json.RawMessage `json:"error"`
	}
	if err != nil || len(raw) > max || json.Unmarshal(raw, &v) != nil || len(v.Error) != 0 || v.Group == "" || v.Currency != "CNY" || !amountCNY.MatchString(v.Available) || v.At < now.Add(-5*time.Minute).Unix() || v.At > now.Add(time.Minute).Unix() {
		return 0, 0, false
	}
	amount, err := strconv.ParseFloat(v.Available, 64)
	if err != nil {
		return 0, 0, false
	}
	return amount, v.At * 1000, true
}
