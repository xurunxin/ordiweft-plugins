package apimart140

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func checkpoint(model, endpoint string, ids ...string) []byte {
	p := profiles[model]
	path := "/v1/tasks/"
	if musicPaths[model] {
		path = "/v1/music/tasks/"
	}
	if endpoint == "" {
		endpoint = p.endpoint
	}
	raw, _ := json.Marshal(map[string]any{"taskIds": ids, "taskQueryPath": path, "endpoint": endpoint, "upstreamModel": p.upstream})
	return raw
}

func TestAllAsyncProfiles(t *testing.T) {
	if len(profiles) != 252+len(added160)+len(added170) || len(added160) == 0 {
		t.Fatal(len(profiles))
	}
	for name, p := range profiles {
		t.Run(name, func(t *testing.T) {
			endpoint := strings.Replace(p.endpoint, "{task_id}", "task_source", 1)
			switch name {
			case "flowmusic-follow-up":
				endpoint += "/extendFlowMusic"
			case "suno-follow-up":
				endpoint += "/coverSong"
			}
			result := map[string]string{"image.generate": `{"images":[{"url":["https://example.org/i"]}]}`, "video.generate": `{"videos":[{"url":"https://example.org/v"}]}`, "music.generate": `{"music":[{"audio_url":"https://example.org/a"}]}`}[p.capability]
			want := 1
			if Recognizes("apimart", apimartRelease160, name) == added170[name] {
				t.Fatal("1.6 receipt scope changed")
			}
			if !Recognizes("apimart", apimartRelease170, name) {
				t.Fatal("new digest missing async profile")
			}
			if added160[name] && Recognizes("apimart", apimartRelease152, name) {
				t.Fatal("old digest accepted future profile")
			}
			switch name {
			case "qwen-audio-4-tts":
				result = `{"audios":[{"url":["https://example.org/a"]}]}`
			case "qwen-audio-4-asr":
				result = `{"duration_seconds":1,"transcription":{"text":"fixture","sentences":[{"begin_time":0,"end_time":900,"text":"fixture"}]}}`
				want = 0
			case "acemusic-song-describe":
				result = `{"caption":"fixture"}`
			case "acemusic-score-transcribe":
				result = `{"bpm":100}`
			case "seed-audio-1.5-dubbing":
				result = `{"audios":[{"url":["https://example.org/a"]}],"dubbed_video":{"url":"https://example.org/v"}}`
				want = 2
			}
			if p.upstream == "MiniMax-H3-Context-IR" {
				result = `{"prompt":"fixture"}`
			}
			if name == "suno-tags" {
				result = `{"upsampled_tags":"rock"}`
			}
			if name == "flowmusic-lyrics" || name == "suno-lyrics" {
				result = `{"lyrics":[{"lyrics":"line"}]}`
			}
			calls := 0
			out, state, err := Resolve(name, checkpoint(name, endpoint, "task_original"), nil, func(id string) ([]byte, error) {
				calls++
				if id != "task_original" {
					t.Fatal("wrong lookup")
				}
				return []byte(`{"id":"task_original","status":"completed","result":` + result + `}`), nil
			})
			if calls != 1 || err != nil || state != "completed" || len(out.Media) != want || want == 0 && out.Transcription == nil {
				t.Fatal(calls, state, err)
			}
		})
	}
}

func TestBatchOriginalOnly(t *testing.T) {
	raw := checkpoint("suno", "", "task_first", "task_second")
	for _, state := range []string{"completed", "processing", "failed", "bogus"} {
		var queried []string
		o, s, e := Resolve("suno", raw, nil, func(id string) ([]byte, error) {
			queried = append(queried, id)
			st := "completed"
			if id == "task_second" {
				st = state
			}
			return []byte(fmt.Sprintf(`{"id":%q,"status":%q,"created":1700000000,"cost":0.1,"usage":{"input_tokens":2,"output_tokens":5},"result":{"music":[{"audio_url":"https://example.org/%s"}]}}`, id, st, id)), nil
		})
		if strings.Join(queried, ",") != "task_first,task_second" {
			t.Fatal(queried)
		}
		if state != "completed" {
			if len(o.Media) > 0 || len(o.Metadata) > 0 || s == "completed" || state == "bogus" && e == nil {
				t.Fatal(state, s, e)
			}
			continue
		}
		if e != nil || len(o.Media) != 2 || len(o.TaskOrigins) != 2 || o.TaskOrigins[1].OutputIndex != 1 || !strings.HasSuffix(o.Media[1].URL, "task_second") || !strings.Contains(string(o.Metadata), `"completion_tokens":10`) || strings.Count(string(o.Metadata), `"usd":0.1`) != 2 {
			t.Fatal(o, s, e)
		}
	}
	for _, bad := range []string{strings.Replace(string(raw), "music/tasks", "tasks", 1), strings.Replace(string(raw), "task_second", "task_first", 1), strings.Replace(string(raw), "task_first", "../task_other", 1), strings.Replace(string(raw), "suno", "flowmusic", 1), strings.Replace(string(raw), "generations", "other", 1)} {
		if _, _, err := Resolve("suno", []byte(bad), nil, func(string) ([]byte, error) { t.Fatal("queried invalid receipt"); return nil, nil }); err == nil {
			t.Fatal(bad)
		}
	}
}

func TestSpecialOutputs(t *testing.T) {
	for _, c := range []struct {
		model, path, result, kind string
		count                     int
	}{
		{"flowmusic-lyria-4", "", `{"music":[{"audio_url":"https://example.org/a","wav_url":"https://example.org/b","clip_id":"11111111-2222-3333-4444-555555555555"},{"audio_url":"https://example.org/c"}]}`, "audio", 2},
		{"flowmusic-follow-up", "/v1/music/generations/stemsFlowMusic", `{"music":[{"file_url":"https://example.org/stems","mime_type":"application/zip"}]}`, "audio-archive", 1},
		{"flowmusic-follow-up", "/v1/music/generations/videoClipFlowMusic", `{"music":[{"video_url":"https://example.org/v"}]}`, "video", 1},
		{"midjourney", "", `{"grid_image_url":"https://example.org/grid"}`, "image", 1},
		{"happywan", "", `{"videos":[{"url":"https://example.org/v"}],"last_frame_url":"https://example.org/frame"}`, "video", 2},
		{"gemini-nano-banana-2.1", "", `{"images":[{"url":["https://example.org/a","https://example.org/b"]}]}`, "image", 2},
	} {
		o, s, e := Resolve(c.model, checkpoint(c.model, c.path, "task_abc"), map[string]any{"return_last_frame": true}, func(string) ([]byte, error) {
			return []byte(`{"id":"task_abc","created":1700000000,"status":"success","result":` + c.result + `}`), nil
		})
		if e != nil || s != "completed" || len(o.Media) != c.count || o.Media[0].Kind != c.kind {
			t.Fatal(c.model, s, e, o)
		}
		if c.model == "flowmusic-lyria-4" && (o.Media[0].URL != "https://example.org/b" || len(o.TaskOrigins) != 1 || o.TaskOrigins[0].Ticket != "11111111-2222-3333-4444-555555555555") {
			t.Fatal(o)
		}
	}
}

func TestOriginalStemBatch(t *testing.T) {
	meta := checkpoint("suno-follow-up", "/v1/music/generations/stemsAll", "task_original")
	var tracks []string
	for i := 0; i < 24; i++ {
		tracks = append(tracks, fmt.Sprintf(`{"title":"song (Stem %d)","audio_url":"https://example.org/%d.mp3"}`, i%12, i))
	}
	calls := 0
	out, state, err := Resolve("suno-follow-up", meta, nil, func(id string) ([]byte, error) {
		calls++
		if id != "task_original" {
			t.Fatal(id)
		}
		return []byte(`{"id":"task_original","status":"completed","result":{"music":[` + strings.Join(tracks, ",") + `]}}`), nil
	})
	if err != nil || state != "completed" || calls != 1 || len(out.Media) != 24 || out.Media[12].TrackName != "Stem 0 · 2" {
		t.Fatal(state, err, calls, len(out.Media))
	}
	meta = checkpoint("flowmusic-follow-up", "/v1/music/generations/stemsFlowMusic", "task_pending")
	out, state, err = Resolve("flowmusic-follow-up", meta, nil, func(id string) ([]byte, error) {
		return []byte(`{"id":"task_pending","status":"processing","progress":99,"credits_cost":0.6,"billing_status":"settled"}`), nil
	})
	if err != nil || state == "completed" || len(out.Media) != 0 {
		t.Fatal(state, err)
	}
}
