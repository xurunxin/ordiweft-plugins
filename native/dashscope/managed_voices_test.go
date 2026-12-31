package dashscope

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

const testVoiceModel = "qwen-audio-3.1-tts-flash"

type voiceFixture struct {
	contract.ManagedHost
	mu      sync.Mutex
	locks   sync.Map
	all     []voiceEntry
	calls   []string
	busy    string
	denied  bool
	localID string
}

func (h *voiceFixture) Authorize(context.Context) error                            { return nil }
func (h *voiceFixture) Claim(context.Context, contract.ManagedCall) error          { return nil }
func (h *voiceFixture) Finish(context.Context, contract.ManagedCall, []byte) error { return nil }
func (h *voiceFixture) HoldCache(_ context.Context, key string) (func() error, error) {
	v, _ := h.locks.LoadOrStore(key, &sync.Mutex{})
	l := v.(*sync.Mutex)
	l.Lock()
	return func() error { l.Unlock(); return nil }, nil
}
func (h *voiceFixture) HoldVoice(ctx context.Context, key string, remove bool) (func() error, error) {
	if remove && key == voiceLockKey(h.busy) {
		return nil, nil
	}
	return h.HoldCache(ctx, key)
}
func (h *voiceFixture) OwnedVoiceIDs(context.Context) (map[string]bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.localID != "" {
		return map[string]bool{h.localID: true}, nil
	}
	ids := map[string]bool{}
	for _, v := range h.all {
		if !strings.HasSuffix(v.ID, "-foreign") {
			ids[v.ID] = true
		}
	}
	return ids, nil
}
func (h *voiceFixture) VoicePreview(_ context.Context, id, model string, owned bool) ([]byte, string, string, error) {
	if strings.HasSuffix(id, "-manual") {
		return sampleWAV(), "clone", "voice-enrollment-clone", nil
	}
	if strings.HasSuffix(id, "-foreign") {
		return nil, "", "", nil
	}
	return sampleWAV(), "design", ManagedUploadModel, nil
}
func (h *voiceFixture) serve(req *http.Request) (*http.Response, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if req.Method == "GET" && req.URL.Path == "/api/v1/uploads" {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"data":{"upload_host":"https://fixture.oss-cn-beijing.aliyuncs.com","upload_dir":"private","oss_access_key_id":"temporary","policy":"synthetic","signature":"synthetic"}}`))}, nil
	}
	if req.URL.Host == "fixture.oss-cn-beijing.aliyuncs.com" && req.Header.Get("Authorization") == "" {
		return &http.Response{StatusCode: 204, Body: io.NopCloser(strings.NewReader(""))}, nil
	}
	var r struct {
		Input struct {
			Action string
			ID     string `json:"voice_id"`
			Page   int    `json:"page_index"`
			Size   int    `json:"page_size"`
		}
	}
	if err := json.NewDecoder(req.Body).Decode(&r); err != nil {
		return nil, err
	}
	var out any
	status := 200
	switch r.Input.Action {
	case "list_voice":
		first := min(r.Input.Page*r.Input.Size, len(h.all))
		out = map[string]any{"voice_list": h.all[first:min(first+r.Input.Size, len(h.all))]}
	case "query_voice":
		status = 404
		for _, v := range h.all {
			if v.ID == r.Input.ID {
				status = 200
				out = v
			}
		}
		if h.denied {
			status = 403
		}
	default:
		return nil, fmt.Errorf("unexpected unjournaled effect %s", r.Input.Action)
	}
	b, _ := json.Marshal(map[string]any{"output": out})
	if status != 200 {
		b = []byte(`{"code":"VoiceNotFound"}`)
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(b))}, nil
}
func (h *voiceFixture) ExchangeHTTP(_ context.Context, c contract.ManagedCall, _ *http.Client, _ *http.Request, b []byte) (int, []byte, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if c.Query || c.RequestDigest == "" {
		return 0, nil, fmt.Errorf("effect without receipt")
	}
	var r struct{ Input map[string]any }
	if err := json.Unmarshal(b, &r); err != nil {
		return 0, nil, err
	}
	switch c.Slot {
	case "retire-voice":
		id := text(r.Input["voice_id"])
		for i, v := range h.all {
			if v.ID == id && r.Input["action"] == "delete_voice" {
				h.all = append(h.all[:i], h.all[i+1:]...)
				h.calls = append(h.calls, id)
				return 200, []byte(`{"output":{}}`), nil
			}
		}
	case "create-voice":
		if len(h.all) >= voiceLimit {
			return 400, nil, fmt.Errorf("no space")
		}
		target := text(r.Input["target_model"])
		id := fmt.Sprintf("%s-cv-%d", target, len(h.calls))
		h.all = append(h.all, voiceEntry{ID: id, Target: target, Status: "OK", Created: "2026-12-31 12:00:00"})
		h.calls = append(h.calls, "create")
		return 200, []byte(fmt.Sprintf(`{"output":{"voice_id":%q,"target_model":%q}}`, id, target)), nil
	}
	return 0, nil, fmt.Errorf("invalid operation %s", c.Slot)
}
func (h *voiceFixture) task(t *testing.T, model, dir string, params map[string]any) *ManagedExecutor {
	p := New()
	p.region = "cn-beijing"
	p.Client.Transport = transportFunc(h.serve)
	r := fixture(t, p, model, params, 0)
	task := contract.ManagedTask{Host: h, OutputKind: "audio", OutputCount: 1, CacheDir: dir, JobID: r.JobID, Owner: r.Identity.User}
	if err := json.Unmarshal(r.Payload, &task.Generation); err != nil {
		t.Fatal(err)
	}
	for _, m := range p.Manifest().Models {
		if m.ID == model {
			task.Model = m
		}
	}
	s, err := p.NewManagedTask(task, r)
	if err != nil {
		t.Fatal(err)
	}
	return s
}
func TestConcurrentEnrollmentReclaimsOnlyRecoverableIdleVoices(t *testing.T) {
	h := &voiceFixture{}
	for i := 0; i < voiceLimit; i++ {
		h.all = append(h.all, voiceEntry{ID: fmt.Sprintf("external-%d", i), Status: "OK"})
	}
	for i, name := range []string{"foreign", "manual", "busy", "old", "next"} {
		id := testVoiceModel + "-vd-" + name
		h.all[999-i] = voiceEntry{ID: id, Status: "OK", Target: testVoiceModel, Created: fmt.Sprintf("2026-01-0%d 00:00:00", i+1)}
		if name == "busy" {
			h.busy = id
		}
	}
	var wg sync.WaitGroup
	for range 2 {
		s := h.task(t, ManagedUploadModel, t.TempDir(), nil)
		wg.Go(func() {
			defer s.Close()
			params, _ := aigc.NormalizeParameters(s.model, s.generation.Parameters)
			data, _ := json.Marshal(map[string]any{"model": ManagedUploadModel, "input": map[string]any{"action": "create_voice", "target_model": testVoiceModel, "voice_prompt": "处理图1", "preview_text": params["preview_text"], "prefix": params["prefix"], "language_hints": []string{text(params["language"])}}, "parameters": map[string]any{"sample_rate": 24000, "response_format": "wav"}})
			s.body.Write(data)
			req := contract.BailianRequest{Host: contract.BailianBridgeWorkspace + "." + s.env.Region + ".maas.aliyuncs.com", Path: "/api/v1" + customizationPath, Method: "POST"}
			if _, err := s.request(t.Context(), req); err != nil {
				t.Error(err)
			}
			s.body.Write(data)
			if _, err := s.request(t.Context(), req); err == nil {
				t.Error("repeated enrollment")
			}
		})
	}
	wg.Wait()
	if got := strings.Join(h.calls, ","); got != testVoiceModel+"-vd-old,create,"+testVoiceModel+"-vd-next,create" {
		t.Fatal(got)
	}
}
func TestRestoreMissingVoiceAndInvalidateCache(t *testing.T) {
	h := &voiceFixture{all: []voiceEntry{}}
	dir := t.TempDir()
	for i := 0; i < 4; i++ {
		s := h.task(t, Qwen4TTS, dir, map[string]any{"voice": Qwen4TTS + "-missing"})
		if i == 2 {
			h.all = []voiceEntry{}
		}
		if i == 3 {
			h.denied = true
		}
		_, err := s.contextReply(t.Context())
		if i == 3 {
			if err == nil {
				t.Fatal("permission error cloned")
			}
		} else if err != nil || s.env.Voice == nil || s.env.Voice.ID != h.all[0].ID || len(s.Inputs()) != 0 {
			t.Fatalf("attempt %d %v", i, err)
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
	}
	if strings.Join(h.calls, ",") != "create,create" {
		t.Fatalf("unexpected effects %v", h.calls)
	}
}
func TestVoiceInspectionRefusesModeratedOrIncompleteInventory(t *testing.T) {
	h := &voiceFixture{all: []voiceEntry{{ID: Qwen4TTS + "-blocked", Status: "UNDEPLOYED", Target: Qwen4TTS}}}
	s := h.task(t, Qwen4TTS, t.TempDir(), map[string]any{"voice": h.all[0].ID})
	defer s.Close()
	if _, err := s.contextReply(t.Context()); err == nil {
		t.Fatal("moderated voice was used")
	}
	h.all = append(h.all, h.all[0])
	if err := s.makeRoom(t.Context()); err == nil || len(h.calls) != 0 {
		t.Fatal("ambiguous inventory")
	}
}

func TestRestoreBoundDesignThroughPrivateUpload(t *testing.T) {
	h := &voiceFixture{all: []voiceEntry{}}
	s := h.task(t, testVoiceModel, t.TempDir(), nil)
	defer s.Close()
	s.env.Voice = &aigc.Voice{ID: testVoiceModel + "-vd-lost", Provider: "dashscope", Kind: "design", CompatibleModels: []string{testVoiceModel}}
	if _, err := s.contextReply(t.Context()); err != nil {
		t.Fatal(err)
	}
	if len(h.calls) != 1 || h.calls[0] != "create" || !strings.HasPrefix(s.uploadURL, "oss://private/") || s.env.Voice.Kind != "clone" {
		t.Fatal("missing clone")
	}
	in := contract.BailianRequest{Host: contract.BailianBridgeWorkspace + "." + s.env.Region + ".maas.aliyuncs.com", Method: "POST", Path: "/api/v1" + speechPath}
	params, _ := aigc.NormalizeParameters(s.model, s.generation.Parameters)
	g := s.generation
	g.Prompt = "处理图1"
	_, input := speechRequest(g, params, s.env.Voice)
	wire, _ := json.Marshal(map[string]any{"model": g.Model, "input": input, "parameters": map[string]any{}})
	if slot, _, err := s.validateRequest(t.Context(), in, wire); err != nil || slot != "submit" {
		t.Fatal("recovered ID rejected", err)
	}
	if _, _, err := s.validateRequest(t.Context(), in, bytes.Replace(wire, []byte(s.env.Voice.ID), []byte("other"), 1)); err == nil {
		t.Fatal("unbound ID accepted")
	}
}

func TestRestoredVoiceReclamationNeedsOriginalAndMatchingCache(t *testing.T) {
	h := &voiceFixture{all: []voiceEntry{}, localID: Qwen4TTS + "-vd-original"}
	dir := t.TempDir()
	s := h.task(t, Qwen4TTS, dir, map[string]any{"voice": h.localID})
	if _, err := s.contextReply(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	restored := h.all[0].ID
	for i := 1; i < voiceLimit; i++ {
		h.all = append(h.all, voiceEntry{ID: fmt.Sprintf("external-%d", i), Status: "OK"})
	}
	for _, cache := range []string{t.TempDir(), dir} {
		next := h.task(t, ManagedUploadModel, cache, nil)
		err := next.makeRoom(t.Context())
		if cache != dir && (err == nil || len(h.calls) != 1) {
			t.Fatal("deleted without a verified cache entry")
		}
		if cache == dir && (err != nil || len(h.calls) != 2 || h.calls[1] != restored) {
			t.Fatal("restored clone was not recycled", h.calls, err)
		}
		if err := next.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
