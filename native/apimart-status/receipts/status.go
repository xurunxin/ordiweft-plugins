// Package apimart140 interprets status replies from pinned APIMart CLI releases.
// It cannot submit jobs, obtain credentials or make network requests.
package apimart140

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

type profile struct{ capability, upstream, endpoint string }
type modelSpec struct {
	Model              aigc.Model
	Upstream, Endpoint string
}

var ticket = regexp.MustCompile("^task_[A-Za-z0-9_-]{1,150}$")
var invalid = errors.New("invalid APIMart original task receipt")

func Capability(model string) string { return profiles[model].capability }

func endpointOK(model, endpoint string) bool {
	p := profiles[model]
	switch model {
	case "midjourney-follow-up":
		switch endpoint {
		case "/v1/midjourney/generations/upscale", "/v1/midjourney/generations/variation", "/v1/midjourney/generations/reroll":
			return true
		}
		return false
	case "flowmusic-follow-up", "suno-follow-up":
		paths := flowFollowUpPaths
		if model == "suno-follow-up" {
			paths = sunoFollowUpPaths
		}
		for _, suffix := range paths {
			if endpoint == "/v1/music/generations/"+suffix {
				return true
			}
		}
		return false
	}
	if before, after, ok := strings.Cut(p.endpoint, "{task_id}"); ok {
		id := strings.TrimSuffix(strings.TrimPrefix(endpoint, before), after)
		return ticket.MatchString(id) && endpoint == before+id+after
	}
	return p.endpoint == endpoint
}

type receipt struct {
	TaskIDs                                []string
	TaskQueryPath, Endpoint, UpstreamModel string
}

func Tickets(model string, metadata []byte) []string {
	var m receipt
	p, ok := profiles[model]
	if !ok || json.Unmarshal(metadata, &m) != nil || len(m.TaskIDs) == 0 || len(m.TaskIDs) > 16 || m.UpstreamModel != p.upstream || !endpointOK(model, m.Endpoint) {
		return nil
	}
	path := "/v1/tasks/"
	if musicPaths[model] {
		path = "/v1/music/tasks/"
	}
	if m.TaskQueryPath != path {
		return nil
	}
	seen := map[string]bool{}
	for _, id := range m.TaskIDs {
		if !ticket.MatchString(id) || seen[id] {
			return nil
		}
		seen[id] = true
	}
	return m.TaskIDs
}

// Resolve buffers a whole submission in receipt order. No media is exposed
// until every original ID has a verified successful response.
func Resolve(model string, metadata []byte, options map[string]any, query func(string) ([]byte, error)) (aigc.Result, string, error) {
	var empty, out aigc.Result
	ids := Tickets(model, metadata)
	if len(ids) == 0 {
		return empty, "", invalid
	}
	var fields map[string]any
	if json.Unmarshal(metadata, &fields) != nil {
		return empty, "", invalid
	}
	p := profiles[model]
	endpoint, _ := fields["endpoint"].(string)
	if !endpointOK(model, endpoint) {
		return empty, "", invalid
	}
	spec := modelSpec{Model: aigc.Model{ID: model, Capability: p.capability}, Endpoint: endpoint, Upstream: p.upstream}
	receipts := make([]map[string]any, 0, len(ids))
	tokens := map[string]int64{"prompt_tokens": 0, "completion_tokens": 0}
	add := func(key string, primary, alternate *int64) {
		if _, ok := tokens[key]; !ok {
			return
		}
		if primary == nil {
			primary = alternate
		}
		if primary == nil || *primary < 0 || *primary > 1e9 {
			delete(tokens, key)
			return
		}
		tokens[key] += *primary
	}
	for _, id := range ids {
		raw, err := query(id)
		if err != nil {
			return empty, "", err
		}
		var t remoteTask
		if json.Unmarshal(raw, &t) != nil || t.ID != id || t.TaskID != "" && t.TaskID != id {
			return empty, "", invalid
		}
		switch state := strings.ToLower(t.Status); state {
		case "submitted", "pending", "queued", "processing", "running", "in_progress", "not_start", "unknown", "modal":
			return empty, state, nil
		case "failed", "failure", "cancelled", "canceled":
			return empty, "failed", nil
		case "completed", "success":
		default:
			return empty, "", invalid
		}
		var media []aigc.Media
		if p.capability == "speech.transcribe" {
			if len(ids) != 1 {
				return empty, "", invalid
			}
			out.Transcription, err = decodeQwenTranscript(t.Result)
			if err != nil {
				return empty, "", invalid
			}
		} else {
			media, err = decodeTaskMedia(spec, options, t.Result)
			if err != nil || len(media) == 0 || len(out.Media)+len(media) > 100 {
				return empty, "", invalid
			}
		}
		if t.Created > 0 && t.Created <= time.Now().Add(5*time.Minute).Unix() {
			out.TaskOrigins = append(out.TaskOrigins, taskOrigins(spec, t, media, len(out.Media))...)
		}
		out.Media = append(out.Media, media...)
		receipts = append(receipts, map[string]any{"taskId": id, "usd": t.Cost, "credits": t.CreditsCost})
		if model == "qwen-audio-4-tts" && len(ids) == 1 {
			if n := qwenBilledCharacters(t.Result); n > 0 {
				tokens["billable_units"] = n
			}
		}
		add("prompt_tokens", t.Usage.PromptTokens, t.Usage.InputTokens)
		add("completion_tokens", t.Usage.CompletionTokens, t.Usage.OutputTokens)
	}
	fields["receipts"] = receipts
	if len(tokens) > 0 {
		fields["usage"] = tokens
	}
	var err error
	out.Metadata, err = json.Marshal(fields)
	if err != nil {
		return empty, "", invalid
	}
	return out, "completed", nil
}
