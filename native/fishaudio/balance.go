package fishaudio

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"
)

func ReadCredits(ctx context.Context, provider, key string) (float64, bool) {
	if key == "" {
		return 0, false
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	switch provider {
	case "fish-audio":

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.fish.audio/wallet/self/api-credit", nil)
		if err != nil {
			return 0, false
		}
		req.Header.Set("Authorization", "Bearer "+key)
		client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := client.Do(req)
		if err != nil {
			return 0, false
		}
		defer resp.Body.Close()
		var reply struct {
			Credit *json.Number `json:"available_credit"`
		}
		if resp.StatusCode != 200 || readBalance(resp.Body, &reply) != nil || reply.Credit == nil {
			return 0, false
		}
		n, err := reply.Credit.Float64()
		return n, err == nil
	}
	return 0, false
}
func readBalance(r io.Reader, v any) error {
	data, err := io.ReadAll(io.LimitReader(r, 65537))
	if err != nil {
		return err
	}
	if len(data) > 65536 {
		return io.ErrShortBuffer
	}
	return json.Unmarshal(data, v)
}
