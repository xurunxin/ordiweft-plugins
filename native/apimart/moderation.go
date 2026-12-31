// SPDX-License-Identifier: Apache-2.0
package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

// Moderation is synchronous and returns classifications, not generation tasks.
// Read the content on stdin so it never appears in the process arguments.
func (p *plugin) moderate(ctx context.Context, key string, in io.Reader, out io.Writer) error {
	if key == "" || strings.ContainsAny(key, " \r\n\t") {
		return errors.New("invalid APIMart API key")
	}
	raw, err := io.ReadAll(io.LimitReader(in, maxReply+1))
	var input struct {
		Input any `json:"input"`
	}
	if err != nil || len(raw) > maxReply || json.Unmarshal(raw, &input) != nil || !validModerationInput(input.Input) {
		return errors.New("expected moderation input text, text array or text/image blocks")
	}
	payload, err := json.Marshal(map[string]any{"model": "omni-moderation-latest", "input": input.Input, "stream": false})
	if err != nil {
		return err
	}
	raw, err = p.request(ctx, http.MethodPost, "/v1/moderations", key, "application/json", payload)
	if err != nil {
		return err
	}
	var result struct {
		Results []struct {
			Flagged    *bool               `json:"flagged"`
			Categories map[string]bool     `json:"categories,omitempty"`
			Scores     map[string]float64  `json:"category_scores,omitempty"`
			Types      map[string][]string `json:"category_applied_input_types,omitempty"`
		} `json:"results"`
	}
	invalid := errors.New("invalid APIMart moderation response")
	if json.Unmarshal(raw, &result) != nil || len(result.Results) == 0 {
		return invalid
	}
	for _, row := range result.Results {
		if row.Flagged == nil {
			return invalid
		}
	}
	return json.NewEncoder(out).Encode(result)
}

func validModerationInput(value any) bool {
	if text, ok := value.(string); ok {
		return strings.TrimSpace(text) != ""
	}
	items, ok := value.([]any)
	if !ok || len(items) == 0 {
		return false
	}
	_, batch := items[0].(string)
	for _, item := range items {
		if batch {
			text, ok := item.(string)
			if !ok || strings.TrimSpace(text) == "" {
				return false
			}
			continue
		}
		block, ok := item.(map[string]any)
		if !ok || len(block) != 2 {
			return false
		}
		switch block["type"] {
		case "text":
			text, _ := block["text"].(string)
			if strings.TrimSpace(text) == "" {
				return false
			}
		case "image_url":
			image, _ := block["image_url"].(map[string]any)
			url, _ := image["url"].(string)
			if len(image) != 1 || !(publicHTTPURL(url) || strings.HasPrefix(url, "data:image/") && strings.Contains(url, ";base64,")) {
				return false
			}
		default:
			return false
		}
	}
	return true
}
