// SPDX-License-Identifier: Apache-2.0
package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

type accountBalance struct {
	Version int     `json:"version"`
	Unit    string  `json:"unit"`
	Credits float64 `json:"credits"`
}

func (p *plugin) balance(ctx context.Context, key string) (accountBalance, error) {
	invalid := errors.New("APIMart balance unavailable")
	if key == "" || strings.ContainsAny(key, " \t\r\n") {
		return accountBalance{}, invalid
	}
	ctx, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	raw, err := p.request(ctx, http.MethodGet, "/v1/user/balance", key, "", nil)
	var reply struct {
		Success bool         `json:"success"`
		Credits *json.Number `json:"remain_credits"`
	}
	if err != nil || json.Unmarshal(raw, &reply) != nil || !reply.Success || reply.Credits == nil {
		return accountBalance{}, invalid
	}
	n, err := reply.Credits.Float64()
	if err != nil {
		return accountBalance{}, invalid
	}
	return accountBalance{Version: 1, Unit: "APIMART_CREDIT", Credits: n}, nil
}
