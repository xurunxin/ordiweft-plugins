// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestMediaInputBoundaries(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	image := aigc.Input{Kind: "image", URL: "https://example.com/a.png"}
	audio := aigc.Input{Kind: "audio", URL: "https://example.com/a.wav"}
	video := aigc.Input{Kind: "video", URL: "https://example.com/a.mp4"}
	for _, c := range []struct {
		id, prompt string
		params     map[string]any
		inputs     []aigc.Input
		valid      bool
	}{
		{"pixverse-v7-reference", "", nil, []aigc.Input{audio}, true},
		{"pixverse-v7-reference", "", nil, []aigc.Input{video}, false},
		{"pixverse-v7-reference", "", map[string]any{"aspect_ratio": "auto"}, []aigc.Input{audio}, false},
		{"pixverse-v7-frames", "", nil, []aigc.Input{image}, true},
		{"pixverse-v7", "go", map[string]any{"duration": 60, "resolution": "2k"}, nil, true},
		{"kling-v4.5-preview", "go", map[string]any{"resolution": "720p"}, nil, false},
		{"kling-v4.5-preview-frames", "go", nil, []aigc.Input{{Kind: "image", Role: "last_frame", URL: image.URL}}, false},
		{"happywan-extend", "go", nil, []aigc.Input{video, audio}, false},
		{"happywan-reference", "go", nil, nil, false},
		{"muse-video-2-ext", "go", nil, []aigc.Input{{Kind: "image", Data: make([]byte, 6<<20)}, {Kind: "image", Data: make([]byte, 6<<20)}}, false},
	} {
		err = p.Validate(t.Context(), generation(t, c.id, "video.generate", c.prompt, c.params, c.inputs))
		if (err == nil) != c.valid {
			t.Errorf("%s expected valid=%t got %v", c.id, c.valid, err)
		}
	}
}

func TestMusicRoutesAndResults(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	const clip = "e5c1d19e-c022-427b-92b5-d529510249e5"
	const song = `{"music":[{"audio_url":"https://example.com/a.wav"}]}`
	for _, c := range []struct {
		id, prompt, path string
		params, want     map[string]any
		result, kind     string
	}{
		{"suno", "idea", "", map[string]any{"version": "v6.1-wild"}, map[string]any{"model": "ai-music", "version": "v6.1-wild", "custom": false}, song, "audio"},
		{"flowmusic-lyria-4", "piano", "", map[string]any{"length": 300}, map[string]any{"model": "flowmusic", "version": "lyria-4", "length": float64(300), "sound_prompt": "piano", "bpm": "120"}, song, "audio"},
		{"flowmusic-lyrics", "rain", "/lyricsFlowMusic", nil, map[string]any{"prompt": "rain"}, `{"lyrics":[{"lyrics":"rain song"}]}`, "text"},
		{"flowmusic-upload", "", "/uploadAudioFlowMusic", nil, map[string]any{"audio_url": "https://example.com/in.mp3"}, song, "audio"},
		{"flowmusic-follow-up", "", "/coverFlowMusic", map[string]any{"operation": "cover", "strength": 0.5, "instruction": "jazz", "version": "lyria-4"}, map[string]any{"clip_id": clip, "version": "lyria-4"}, song, "audio"},
		{"flowmusic-follow-up", "", "/downloadAudioFlowMusic", map[string]any{"operation": "download_audio"}, map[string]any{"clip_id": clip, "format": "wav", "version": nil}, song, "audio"},
		{"flowmusic-follow-up", "", "/videoClipFlowMusic", map[string]any{"operation": "video_clip", "preset": "modern"}, map[string]any{"clip_id": clip, "preset": "modern", "version": nil}, `{"music":[{"video_url":"https://example.com/clip.mp4"}]}`, "video"},
	} {
		t.Run(c.id+c.path, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.Method + " " + r.URL.Path {
				case "POST /v1/music/generations" + c.path:
					var body map[string]any
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Error(err)
					}
					for k, v := range c.want {
						if body[k] != v {
							t.Errorf("%s expected %v got %v", k, v, body)
						}
					}
					fmt.Fprint(w, `{"code":200,"data":[{"task_id":"task_music"}]}`)
				case "GET /v1/music/tasks/task_music":
					fmt.Fprintf(w, `{"code":200,"data":{"id":"task_music","status":"completed","result":%s}}`, c.result)
				default:
					t.Error(r.URL)
					w.WriteHeader(400)
				}
			}))
			defer server.Close()
			p.base = server.URL
			var inputs []aigc.Input
			if c.id == "flowmusic-upload" {
				inputs = []aigc.Input{{Kind: "audio", Role: "source_audio", URL: "https://example.com/in.mp3"}}
			}
			req := generation(t, c.id, "music.generate", c.prompt, c.params, inputs)
			if c.id == "flowmusic-follow-up" {
				req.SourceTask = &aigc.SourceTask{Ticket: clip}
			}
			out, err := p.Execute(t.Context(), req, nil)
			if err != nil || len(out.Media) != 1 || out.Media[0].Kind != c.kind || c.kind == "text" && string(out.Media[0].Data) != "rain song" {
				t.Fatalf("%v %+v", err, out.Media)
			}
		})
	}
}
