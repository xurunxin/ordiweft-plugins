package breezetts

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestConcurrentDesignRotatesOnlyRecoverableVoices(t *testing.T) {
	t.Setenv("ORDIWEFT_PLUGIN_STATE_DIR", t.TempDir())
	var mu sync.Mutex
	sample := base64.StdEncoding.EncodeToString(pcmWAV(make([]byte, 48000*4)))
	voices := []personalVoice{
		{ID: "external", Origin: "designed", Created: 1, Type: "personal"},
		{ID: "old", Origin: "cloned", Created: 5, Type: "personal"},
		{ID: "pinned", Origin: "designed", Created: 2, Type: "personal"},
		{ID: "first", Origin: "designed", Created: 4, Type: "personal"},
		{ID: "manual", Origin: "cloned", Created: 3, Type: "personal"},
	}
	var deleted []string
	var saves, designs int
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		switch {
		case r.URL.Path == "/v1/voice-previews/design":
			designs++
			fmt.Fprintf(w, `{"previews":[{"generated_voice_id":"preview%d","audio_base_64":%q}]}`, designs, sample)
		case r.URL.Path == "/v1/entitlements":
			fmt.Fprint(w, `{"saved_voice_limit":20}`)
		case r.URL.Path == "/v1/voices":
			if r.URL.Query().Get("voice_type") != "personal" || r.URL.Query().Get("language_code") != "" {
				t.Error("unsafe listing filter")
			}
			json.NewEncoder(w).Encode(map[string]any{"page": 1, "total": len(voices), "voices": voices})
		case r.Method == "DELETE":
			id := strings.TrimPrefix(r.URL.Path, "/v1/voices/")
			deleted = append(deleted, id)
			for i, v := range voices {
				if v.ID == id {
					voices = append(voices[:i], voices[i+1:]...)
					fmt.Fprint(w, `{"status":"ok"}`)
					return
				}
			}
			t.Error("duplicate delete")
		case strings.HasSuffix(r.URL.Path, "/save"):
			if len(voices) != 4 {
				t.Error("save without reservation")
			}
			saves++
			id := fmt.Sprintf("new%d", saves)
			voices = append(voices, personalVoice{ID: id, Origin: "designed", Type: "personal", Created: 10})
			fmt.Fprintf(w, `{"voice_id":%q}`, id)
		default:
			t.Error(r.URL.Path)
		}
	}))
	defer s.Close()
	p := Plugin{Online: true, URL: s.URL}
	r := requestFor(&p, "breeze-voice-design", "温柔的声音", map[string]any{"voice_name": "新音色"})
	r.Options = map[string]any{"recoverableDesignIds": []string{"pinned", "manual", "first"}, "recoverableCloneIds": []string{"old"}}
	pool, err := p.pool(r, r.Secrets["API_KEY"])
	if err != nil {
		t.Fatal(err)
	}
	pin, err := pool.lock(t.Context(), "pinned", false, true)
	if err != nil {
		t.Fatal(err)
	}
	defer pin.Close()
	var wg sync.WaitGroup
	for i := range 2 {
		wg.Go(func() {
			job := r
			job.JobID = fmt.Sprint(i)
			job.Options = map[string]any{"recoverableDesignIds": r.Options["recoverableDesignIds"], "recoverableCloneIds": r.Options["recoverableCloneIds"], "caller": fmt.Sprintf("user-%d", i)}
			out, err := p.Execute(t.Context(), job, nil)
			if bytes.Contains(out.Metadata, []byte(`"old"`)) || bytes.Contains(out.Metadata, []byte(`"first"`)) {
				t.Error("foreign ID in receipt")
			}
			if err != nil || len(out.Media) != 1 || !strings.HasPrefix(out.Media[0].Voice.ID, "new") {
				t.Errorf("design %v %s", err, out.Metadata)
			}
		})
	}
	wg.Wait()
	if strings.Join(deleted, ",") != "first,old" || saves != 2 || designs != 2 {
		t.Fatalf("deleted=%v saves=%d designs=%d", deleted, saves, designs)
	}
}

func TestPreviewSurvivesProtectedSlotsAndUnconfirmedSave(t *testing.T) {
	t.Setenv("ORDIWEFT_PLUGIN_STATE_DIR", t.TempDir())
	for _, full := range []bool{true, false} {
		sample := pcmWAV(make([]byte, 48000*4))
		var saves atomic.Int32
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/v1/voice-previews/design":
				fmt.Fprintf(w, `{"previews":[{"generated_voice_id":"preview","audio_base_64":%q}]}`, base64.StdEncoding.EncodeToString(sample))
			case "/v1/entitlements":
				fmt.Fprint(w, `{"saved_voice_limit":1}`)
			case "/v1/voices":
				if full {
					fmt.Fprint(w, `{"page":1,"total":1,"voices":[{"voice_id":"unrelated","voice_type":"personal","origin":"designed","created_at_unix":1}]}`)
				} else {
					fmt.Fprint(w, `{"page":1,"total":0,"voices":[]}`)
				}
			case "/v1/voice-previews/preview/save":
				saves.Add(1)
				w.WriteHeader(503)
			default:
				t.Errorf("unsafe %s %s", r.Method, r.URL.Path)
			}
		}))
		p := Plugin{Online: true, URL: s.URL}
		r := requestFor(&p, "breeze-voice-design", "温柔的声音", map[string]any{"voice_name": "新音色"})
		out, err := p.Execute(t.Context(), r, nil)
		s.Close()
		if err != nil || !bytes.Equal(sample, out.Media[0].Data) || !strings.HasPrefix(out.Media[0].Voice.ID, "ow_preview_") || !strings.Contains(string(out.Metadata), "preview_only") || full && saves.Load() != 0 || !full && saves.Load() != 1 {
			t.Fatalf("preview lost: %v %s", err, out.Metadata)
		}
	}
}

func TestConcurrentMissingIDClonesOnceAndMetersOnce(t *testing.T) {
	t.Setenv("ORDIWEFT_PLUGIN_STATE_DIR", t.TempDir())
	var clones, saves, posts, lookups atomic.Int32
	wav := pcmWAV(make([]byte, 48000*4))
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/voices/gone":
			lookups.Add(1)
			w.WriteHeader(404)
		case "/v1/entitlements":
			fmt.Fprint(w, `{"saved_voice_limit":1}`)
		case "/v1/voices":
			if saves.Load() == 0 {
				fmt.Fprint(w, `{"page":1,"total":0,"voices":[]}`)
			} else {
				fmt.Fprint(w, `{"page":1,"total":1,"voices":[{"voice_id":"replacement","voice_type":"personal","origin":"cloned","created_at_unix":5}]}`)
			}
		case "/v1/voice-previews/clone":
			clones.Add(1)
			file, _, err := r.FormFile("files")
			if err != nil {
				t.Error(err)
				return
			}
			defer file.Close()
			data, _ := io.ReadAll(file)
			if !bytes.Equal(wav, data) {
				t.Error("wrong clone sample")
			}
			w.Header().Set("X-Request-ID", "clone_req")
			fmt.Fprint(w, `{"generated_voice_id":"generated"}`)
		case "/v1/voice-previews/generated/save":
			saves.Add(1)
			fmt.Fprint(w, `{"voice_id":"replacement"}`)
		case "/v1/voices/replacement":
			fmt.Fprint(w, `{"voice_id":"replacement"}`)
		case "/v1/usage":
			fmt.Fprint(w, `{"items":[{"request_id":"clone_req","endpoint":"/v1/voice-previews/clone","method":"POST","status":200,"billable_units":23}]}`)
		case "/v1/text-to-speech/replacement":
			posts.Add(1)
			fmt.Fprint(w, `{"generation_job_id":"job","history_item_id":"hist","status":"queued"}`)
		case "/v1/generation-jobs/job":
			fmt.Fprint(w, `{"generation_job_id":"job","history_item_id":"hist","state":"ready"}`)
		case "/v1/generation-jobs/job/audio":
			w.Write(wav)
		default:
			t.Errorf("unexpected %s %s", r.Method, r.URL.Path)
		}
	}))
	defer s.Close()
	var wg sync.WaitGroup
	var metered atomic.Int32
	for i := range 6 {
		wg.Go(func() {
			p := Plugin{Online: true, URL: s.URL}
			r := requestFor(&p, "breeze-tts-2", "你好", map[string]any{"voice_id": "gone"})
			if i%2 == 0 {
				r.Voice = &aigc.Voice{Provider: "breeze-tts-api", ID: "gone", Kind: "design"}
			}
			r.JobID = fmt.Sprint(i)
			r.Inputs = []aigc.Input{{Kind: "audio", Role: "voice_preview", Data: wav}}
			out, err := p.Execute(t.Context(), r, nil)
			if err != nil || !bytes.Equal(wav, out.Media[0].Data) {
				t.Errorf("TTS: %v", err)
				return
			}
			if strings.Contains(string(out.Metadata), `"billable_units":27`) {
				metered.Add(1)
			} else if !strings.Contains(string(out.Metadata), `"billable_units":4`) {
				t.Error(string(out.Metadata))
			}
		})
	}
	wg.Wait()
	if clones.Load() != 1 || saves.Load() != 1 || posts.Load() != 6 || lookups.Load() != 6 || metered.Load() != 1 {
		t.Fatalf("clones=%d saves=%d speech=%d lookup=%d metered=%d", clones.Load(), saves.Load(), posts.Load(), lookups.Load(), metered.Load())
	}
}

func TestPreflightNeverGuessesOrReplays(t *testing.T) {
	t.Setenv("ORDIWEFT_PLUGIN_STATE_DIR", t.TempDir())
	for _, status := range []int{200, 401, 403, 404, 429, 503} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" || r.URL.Path != "/v1/voices/original" {
				t.Error("unexpected submission")
			}
			w.WriteHeader(status)
			fmt.Fprint(w, `{"voice_id":"other"}`)
		}))
		p := Plugin{Online: true, URL: s.URL}
		r := requestFor(&p, "breeze-tts-2", "你好", map[string]any{"voice_id": "original"})
		if status != 404 {
			r.Inputs = []aigc.Input{{Kind: "audio", Role: "voice_preview", Data: pcmWAV(make([]byte, 48000*4))}}
		}
		_, err := p.Execute(t.Context(), r, nil)
		s.Close()
		if err == nil {
			t.Fatal("expected error")
		}
	}
}

func TestBusySlotWaitCanBeCancelled(t *testing.T) {
	v := &voicePool{dir: t.TempDir(), recoverable: map[string]bool{"busy": true}}
	pin, err := v.lock(t.Context(), "busy", false, true)
	if err != nil {
		t.Fatal(err)
	}
	defer pin.Close()
	c := catalog{limit: 1, voices: []personalVoice{{ID: "busy", Origin: "designed", Created: 1}}}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	if _, _, err := c.reserve(ctx, v); err != context.DeadlineExceeded {
		t.Fatalf("busy slot %v", err)
	}
}
