// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"fmt"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"reflect"
	"testing"
)

func TestMusicTools(t *testing.T) {
	p, e := loadPlugin()
	if e != nil {
		t.Fatal(e)
	}
	for op, path := range sunoFollowUpPaths {
		t.Run(op, func(t *testing.T) {
			args := map[string]any{"operation": op}
			switch op {
			case "crop", "remove_section", "sample", "replace":
				args["start_s"] = 1
				args["end_s"] = 3
			case "extend":
				args["continue_at"] = 10
			}
			switch op {
			case "sample", "extend", "cover", "add_stem":
				args["prompt"] = "song"
			}
			req := generation(t, "suno-follow-up", "music.generate", "", args, nil)
			req.SourceTask = &aigc.SourceTask{Ticket: "task_original", ItemIndex: 1}
			spec, b, _, e := p.prepare(req)
			if e != nil || spec.Endpoint != "/v1/music/generations/"+path || b["task_id"] != "task_original" || b["audio_index"] != 2 || b["operation"] != nil {
				t.Fatal(b, e)
			}
			if op == "download" && (!reflect.DeepEqual(b["formats"], []any{"mp3"}) || b["audio_format"] != nil) {
				t.Fatal(b)
			}
			if (op == "fade_in" || op == "fade_out") && (b["duration_s"] != float64(2) || b["fade_seconds"] != nil) {
				t.Fatal(b)
			}
			if op == "stems" {
				limit, e := aigc.GenerationOutputLimit(spec.Model, args, 1)
				if e != nil || limit < 24 {
					t.Fatal(limit, e)
				}
			}
		})
	}
	for id, key := range map[string]string{"suno-lyrics": "prompt", "suno-tags": "tags"} {
		req := generation(t, id, "music.generate", "test", nil, nil)
		spec, body, _, e := p.prepare(req)
		if e != nil || body[key] != "test" {
			t.Error(id, body, e)
		}
		raw := json.RawMessage(`{"lyrics":[{"title":"A","text":"B"}]}`)
		if id == "suno-tags" {
			raw = json.RawMessage(`{"upsampled_tags":"trance"}`)
		}
		m, e := decodeTaskMedia(spec, body, raw)
		if e != nil || len(m) != 1 || m[0].Kind != "text" {
			t.Error(id, e)
		}
	}
}

func TestRecordedStemShape(t *testing.T) {
	var rows []musicTrack
	for i := 0; i < 24; i++ {
		rows = append(rows, musicTrack{Title: fmt.Sprintf("Song (Part %d)", i%12), AudioURL: fmt.Sprintf("https://example.org/%d.mp3", i)})
	}
	raw, _ := json.Marshal(map[string]any{"music": rows})
	m, e := decodeMusicResult(modelSpec{Endpoint: "/v1/music/generations/stemsAll"}, raw)
	if e != nil || len(m) != 24 || m[12].TrackName != "Part 0 · 2" {
		t.Fatal(len(m), e)
	}
	for _, s := range []string{`{"music":[{"file_url":"https://example.org/S.ZIP?a=2"}]}`, `{"music":[{"file_url":"https://example.org/download","mime_type":"application/octet-stream"}]}`, `{"music":[{"audio_url":"https://example.org/a","mime_type":"application/x-zip-compressed"}]}`} {
		m, e := decodeFlowStems(json.RawMessage(s))
		if e != nil || len(m) != 1 || m[0].Kind != "audio-archive" {
			t.Fatal(s, e)
		}
	}
	if _, e := decodeFlowStems(json.RawMessage(`{"music":[{"file_url":"http://example.org/a.zip"}]}`)); e == nil {
		t.Fatal("accepted insecure archive")
	}
	for op, s := range map[string]string{"generateMp4": `{"videoUrl":"https://example.org/a.mp4"}`, "download": `{"files":[{"format":"wav","url":"https://example.org/a.wav"}]}`} {
		m, e := decodeMusicResult(modelSpec{Endpoint: "/v1/music/generations/" + op}, json.RawMessage(s))
		if e != nil || len(m) != 1 {
			t.Error(op, e)
		}
	}
}
