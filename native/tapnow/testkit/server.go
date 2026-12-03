// Package tapnowtest supplies synthetic localhost-only media and MCP fixtures to integration tests.
package tapnowtest

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"sync"

	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow"
)

//go:embed testdata/tools.json
var live []byte

//go:embed testdata/video.mp4
var Video []byte

type Fake struct {
	Mu                               sync.Mutex
	URL                              string
	Tools                            []tapnow.Tool
	Calls                            map[string]int
	Args                             map[string]map[string]any
	Mode                             string
	SSE, Extended, Pagination, Multi bool
	Methods                          []string
	Authorization                    []string
	poll                             int
}

func New() *Fake {
	var snapshot struct{ Tools []tapnow.Tool }
	_ = json.Unmarshal(live, &snapshot)
	return &Fake{Tools: snapshot.Tools, Calls: map[string]int{}, Args: map[string]map[string]any{}}
}
func (f *Fake) Count(name string) int { f.Mu.Lock(); defer f.Mu.Unlock(); return f.Calls[name] }
func (f *Fake) Argument(name string) map[string]any {
	f.Mu.Lock()
	defer f.Mu.Unlock()
	return f.Args[name]
}
func (f *Fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/fixture/mode" {
		f.Mu.Lock()
		f.Mode = r.URL.Query().Get("value")
		f.Mu.Unlock()
		w.WriteHeader(204)
		return
	}
	if r.URL.Path == "/media/video.mp4" {
		w.Header().Set("Content-Type", "video/mp4")
		_, _ = w.Write(Video)
		return
	}
	if r.URL.Path == "/media/image.png" {
		var b bytes.Buffer
		im := image.NewRGBA(image.Rect(0, 0, 160, 96))
		im.Set(0, 0, color.RGBA{R: 255, A: 255})
		_ = png.Encode(&b, im)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(b.Bytes())
		return
	}
	if r.Method == "GET" && r.URL.Path == "/mcp" {
		w.Header().Set("WWW-Authenticate", `Bearer resource_metadata="`+f.URL+`/protected"`)
		w.WriteHeader(401)
		return
	}
	if r.URL.Path == "/protected" {
		_ = json.NewEncoder(w).Encode(map[string]any{"authorization_servers": []string{f.URL}})
		return
	}
	if r.URL.Path == "/.well-known/oauth-authorization-server" {
		_ = json.NewEncoder(w).Encode(map[string]any{"authorization_endpoint": f.URL + "/authorize", "token_endpoint": f.URL + "/token", "registration_endpoint": f.URL + "/register", "code_challenge_methods_supported": []string{"S256"}})
		return
	}
	if r.URL.Path == "/register" {
		w.WriteHeader(201)
		_ = json.NewEncoder(w).Encode(map[string]any{"client_id": "fixture-client"})
		return
	}
	if r.URL.Path == "/token" {
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "fixture-access", "refresh_token": "fixture-refresh", "expires_in": 3600})
		return
	}
	if r.URL.Path != "/mcp" {
		w.WriteHeader(404)
		return
	}
	var req struct {
		ID     string         `json:"id"`
		Method string         `json:"method"`
		Params map[string]any `json:"params"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	f.Mu.Lock()
	defer f.Mu.Unlock()
	f.Methods = append(f.Methods, req.Method)
	f.Authorization = append(f.Authorization, r.Header.Get("Authorization"))
	var result any
	switch req.Method {
	case "initialize":
		w.Header().Set("Mcp-Session-Id", "fixture-session")
		result = map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{"tools": map[string]any{}}, "serverInfo": map[string]string{"name": "fixture-tapnow", "version": "1"}}
	case "notifications/initialized":
		w.WriteHeader(202)
		return
	case "tools/list":
		tools := f.Tools
		if f.Extended {
			b, _ := json.Marshal(tools)
			_ = json.Unmarshal(b, &tools)
			for i, t := range tools {
				if t.Name == "create_hero_video" {
					t.InputSchema["properties"].(map[string]any)["video_urls"] = map[string]any{"type": "array", "minItems": float64(1), "maxItems": float64(3), "items": map[string]any{"type": "string"}}
					tools[i] = t
				}
			}
		}
		result = map[string]any{"tools": tools}
		if f.Pagination {
			if req.Params["cursor"] == nil {
				result = map[string]any{"tools": tools[:7], "nextCursor": "fixture-next"}
			} else {
				result = map[string]any{"tools": tools[7:]}
			}
		}
	case "tools/call":
		name, _ := req.Params["name"].(string)
		args, _ := req.Params["arguments"].(map[string]any)
		f.Calls[name]++
		f.Args[name] = args
		var value any
		switch name {
		case "upload_image":
			value = map[string]any{"image_id": "fixture-image", "project_id": "fixture-project", "project_url": f.URL + "/project"}
		case "create_hero_image", "create_hero_video", "create_product_shots", "create_deck_visuals":
			f.poll = 0
			value = map[string]any{"node_ids": []string{"fixture-node"}, "project_id": "fixture-project", "project_url": f.URL + "/project"}
			if f.Multi {
				value.(map[string]any)["node_ids"] = []string{"fixture-a", "fixture-b"}
			}
			if f.Mode == "ambiguous" {
				w.WriteHeader(503)
				return
			}
		case "get_production_result":
			f.poll++
			status := "generating"
			items := []any{}
			if f.Mode == "failed" || f.Mode == "not_found" {
				status = f.Mode
			} else if f.Mode != "pending" && f.poll > 1 {
				status = "done"
				kind := "image"
				url := f.URL + "/media/image.png"
				if f.Calls["create_hero_video"] > 0 {
					kind = "video"
					url = f.URL + "/media/video.mp4"
				}
				items = append(items, map[string]any{"node_id": "fixture-node", "status": "done", "media_url": url, "media_type": kind})
				if f.Multi {
					items = []any{map[string]any{"node_id": "fixture-b", "status": "done", "media_url": url, "media_type": kind}, map[string]any{"node_id": "fixture-a", "status": "done", "media_url": url, "media_type": kind}}
				}
			}
			value = map[string]any{"status": status, "items": items}
		default:
			value = map[string]any{"status": "ok"}
		}
		if f.Mode == "isError" {
			result = map[string]any{"isError": true, "content": []any{map[string]any{"type": "text", "text": "private-provider-secret"}}}
		} else {
			result = map[string]any{"content": []any{map[string]any{"type": "text", "text": mustJSON(value)}}}
		}
	default:
		w.WriteHeader(400)
		return
	}
	envelope := map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": result}
	if f.SSE {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte("event: message\ndata: " + mustJSON(envelope) + "\n\n"))
	} else {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(envelope)
	}
}
func mustJSON(v any) string { b, _ := json.Marshal(v); return string(b) }
