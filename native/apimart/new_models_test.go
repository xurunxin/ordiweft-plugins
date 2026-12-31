// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestNewAPIMartTaskContracts(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	audio := aigc.Input{Kind: "audio", URL: "https://example.com/input.mp3"}
	video := aigc.Input{Kind: "video", URL: "https://example.com/input.mp4"}
	image := aigc.Input{Kind: "image", URL: "https://example.com/input.png"}
	first := image
	first.Role = "first_frame"
	const sound = `{"characters":4,"audios":[{"url":["https://example.com/out.mp3"]}]}`
	const clip = `{"videos":[{"url":["https://example.com/out.mp4"]}]}`
	const still = `{"images":[{"url":["https://example.com/out.png"]}]}`
	for _, tc := range []struct {
		model, endpoint, prompt string
		params                  map[string]any
		inputs                  []aigc.Input
		want, result            string
		count                   int
	}{
		{"qwen-audio-4-tts", "audios", "你好", map[string]any{"language": "zh"}, nil, `"language_hints":["zh"]`, sound, 1},
		{"qwen-audio-4-asr", "audios", "", map[string]any{"diarization_enabled": true, "vocabulary": []any{map[string]any{"word": "示例", "weight": 50}}}, []aigc.Input{audio},
			`"vocabulary":{"示例":50}`, `{"duration_seconds":1.5,"transcription":{"text":"你好","sentences":[{"speaker_id":0,"begin_time":50,"end_time":1200,"text":"你好"}]}}`, 0},
		{"acemusic", "music", "fixture", map[string]any{"format": "flac"}, nil, `"formats":["flac"]`, `{"music":[{"audio_url":"https://example.com/a.mp3","flac_url":"https://example.com/a.flac"}]}`, 1},
		{"acemusic-song-describe", "music/generations/songDescribeAceMusic", "", nil, []aigc.Input{audio}, `"audio_url":"https://example.com/input.mp3"`, `{"caption":"fixture"}`, 1},
		{"acemusic-score-transcribe", "music/generations/scoreTranscribeAceMusic", "", nil, []aigc.Input{audio}, `"model":"acemusic"`, `{"bpm":98,"unknown":"private"}`, 1},
		{"seed-audio-1.5-dubbing", "audios", "", nil, []aigc.Input{video}, `"dubbing_config":{`, `{"audios":[{"url":["https://example.com/out.mp3"]}],"dubbed_video":{"url":"https://example.com/out.mp4"}}`, 2},
		{"seed-audio-1.5-separate", "audios", "fixture", nil, []aigc.Input{audio}, `"task_type":"separate"`, sound, 1},
		{"magi-2.5-frames", "videos", "fixture", nil, []aigc.Input{first}, `"image_urls":["https://example.com/input.png"]`, clip, 1},
		{"magi-2.5-reference", "videos", "fixture", nil, []aigc.Input{audio}, `"omni_reference_task_type":"reference"`, clip, 1},
		{"Bach-1.0-Pro-Film-edit", "videos", "fixture", nil, []aigc.Input{video}, `"task_mode":"edit"`, clip, 1},
		{"Bach-1.0-Pro-Ads-reference", "videos", "fixture", nil, []aigc.Input{image}, `"task":"r2v"`, clip, 1},
		{"seedance-2-6-flash", "videos", "fixture", nil, []aigc.Input{audio}, `"omni_reference_task_type":"reference"`, clip, 1},
		{"flux-3.1-video", "videos", "fixture", nil, []aigc.Input{video}, `"mode":"quality"`, clip, 1},
		{"MiniMax-H3-Lite", "videos", "fixture", nil, nil, `"resolution":"768P"`, clip, 1},
		{"MiniMax-H3-Highspeed", "videos", "fixture", nil, nil, `"resolution":"768P"`, clip, 1},
		{"qwen-image-3.5", "images", "fixture", map[string]any{"consistent_edit": true}, []aigc.Input{image}, `"prompt_extend_mode":"agent"`, still, 1},
		{"hy-image-v3.5", "images", "fixture", map[string]any{"generation_mode": "multi", "n": 2}, nil, `"n":2`, still, 1},
		{"flux-3.1-image", "images", "fixture", nil, nil, `"resolution":"1MP"`, still, 1},
		{"nano-banana-3-ext-upscale", "images", "", nil, []aigc.Input{image}, `"generation_type":"upscale"`, still, 1},
	} {
		t.Run(tc.model, func(t *testing.T) {
			spec := p.models[tc.model]
			path := "/v1/" + tc.endpoint
			if !strings.Contains(tc.endpoint, "/") {
				path += "/generations"
			}
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.Method + " " + r.URL.Path {
				case "POST " + path:
					var body map[string]any
					if json.NewDecoder(r.Body).Decode(&body) != nil {
						t.Error("invalid JSON")
					}
					raw, _ := json.Marshal(body)
					if body["model"] != spec.Upstream || !strings.Contains(string(raw), tc.want) {
						t.Errorf("wrong request %s", raw)
					}
					fmt.Fprint(w, `{"code":200,"data":[{"task_id":"task_mock"}]}`)
				case "GET /v1/tasks/task_mock":
					fmt.Fprintf(w, `{"code":200,"data":{"id":"task_mock","status":"completed","cost":0.05,"result":%s}}`, tc.result)
				default:
					t.Error("unexpected request", r.URL.Path)
					http.Error(w, "unexpected", 400)
				}
			}))
			defer srv.Close()
			p.base = srv.URL
			var checkpoint string
			result, err := p.Execute(t.Context(), generation(t, tc.model, spec.Model.Capability, tc.prompt, tc.params, tc.inputs), func(r aigc.Result) { checkpoint = string(r.Metadata) })
			if err != nil || len(result.Media) != tc.count || !strings.Contains(checkpoint, `"taskQueryPath":"/v1/tasks/"`) || !strings.Contains(string(result.Metadata), `"usd":0.05`) {
				t.Fatalf("task: %v, result: %+v", err, result)
			}
			if tc.model == "qwen-audio-4-tts" && !strings.Contains(string(result.Metadata), `"billable_units":4`) {
				t.Error("missing speech units")
			}
			if tc.model == "acemusic" && !strings.HasSuffix(result.Media[0].URL, ".flac") {
				t.Error("wrong audio format")
			}
			if tc.model == "qwen-audio-4-asr" {
				tr := result.Transcription
				if tr == nil || tr.DurationMS != 1500 || len(tr.Segments) != 1 || tr.Segments[0].Speaker != "0" || tr.Segments[0].StartMS != 50 {
					t.Fatalf("transcript=%+v", tr)
				}
			}
		})
	}
}

func TestAPIMartRejectInvalidInputBeforeDispatch(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	images := make([]aigc.Input, 10)
	for i := range images {
		images[i] = aigc.Input{Kind: "image", URL: "https://example.com/input.png"}
	}
	for _, tc := range []struct {
		id      string
		options map[string]any
		files   []aigc.Input
	}{
		{"qwen-image-3.5", map[string]any{"consistent_edit": true}, nil},
		{"qwen-image-3.5", map[string]any{"consistent_edit": true, "force_rgba": true}, images},
		{"Bach-1.0-Pro-Ads-reference", map[string]any{"duration": 16}, images},
		{"flux-3.1-image", map[string]any{"aspect_ratio": "match_first_image"}, nil},
		{"hy-image-v3.5", map[string]any{"generation_mode": "single_local_edit"}, nil},
		{"acemusic", map[string]any{"with_timestamps": true}, nil},
		{"qwen-audio-4-tts", map[string]any{"output_format": "opus", "audio_config": map[string]any{"sample_rate": 44100}}, nil},
	} {
		if _, _, _, err := p.prepare(generation(t, tc.id, p.models[tc.id].Model.Capability, "fixture", tc.options, tc.files)); err == nil {
			t.Errorf("accepted %s %+v", tc.id, tc.options)
		}
	}
}

func TestAPIMartModerationUsesDedicatedEndpoint(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		if r.Method != "POST" || r.URL.Path != "/v1/moderations" || json.NewDecoder(r.Body).Decode(&payload) != nil || payload["model"] != "omni-moderation-latest" || payload["stream"] != false {
			t.Error("unexpected moderation request")
		}
		fmt.Fprint(w, `{"results":[{"flagged":false,"categories":{"violence":false}}],"extra":"private"}`)
	}))
	defer srv.Close()
	p := plugin{base: srv.URL, client: srv.Client()}
	var out strings.Builder
	if err := p.moderate(t.Context(), "fixture", strings.NewReader(`{"input":[{"type":"text","text":"test"},{"type":"image_url","image_url":{"url":"https://example.com/test.png"}}]}`), &out); err != nil || strings.Contains(out.String(), "private") || !strings.Contains(out.String(), `"flagged":false`) {
		t.Fatalf("response=%s err=%v", out.String(), err)
	}
	if err := p.moderate(t.Context(), "fixture", strings.NewReader(`{"input":["hello",123]}`), &out); err == nil {
		t.Error("invalid array accepted")
	}
}
