package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope"
)

// Run the guest over the actual line protocol. Only the custodian receives
// synthetic credentials. No exchange reaches an HTTP transport.
// Voice creation lists workspace inventory directly through the controller.
// Keep that preflight in the fixture too, before the broker's submit call.
type inventoryTransport struct{}

func (inventoryTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	var request struct{ Input struct{ Action string } }
	if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&request) != nil || request.Input.Action != "list_voice" {
		return nil, contract.ErrUnavailable
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"output":{"voice_list":[]}}`))}, nil
}

type speechHost struct {
	contract.ManagedHost
	calls []string
}

func (h *speechHost) Authorize(context.Context) error                            { return nil }
func (h *speechHost) Claim(context.Context, contract.ManagedCall) error          { return nil }
func (h *speechHost) Finish(context.Context, contract.ManagedCall, []byte) error { return nil }
func (h *speechHost) Checkpoint(context.Context, json.RawMessage) error          { return nil }
func (h *speechHost) HoldCache(context.Context, string) (func() error, error) {
	return func() error { return nil }, nil
}
func (h *speechHost) Stage(_ context.Context, _ string, m aigc.Media) (aigc.Media, error) {
	return m, nil
}
func (h *speechHost) ExchangeHTTP(_ context.Context, a contract.ManagedCall, _ *http.Client, r *http.Request, b []byte) (int, []byte, error) {
	h.calls = append(h.calls, a.Slot)
	if r.Header.Get("Authorization") != "Bearer fixture" {
		return 0, nil, contract.ErrUnavailable
	}
	if r.Header.Get("X-DashScope-SSE") == "disable" {
		return 200, []byte(`{"request_id":"fixture","text":"Hello","sentence":{"text":"Hello","begin_time":0,"end_time":750,"speaker_id":0}}`), nil
	}
	switch a.Slot {
	case "create-voice":
		return 200, []byte(`{"output":{"voice_id":"qwen-audio-4-tts-canvas-test","target_model":"qwen-audio-4-tts"}}`), nil
	case "":
		return 200, []byte(`{"output":{"status":"OK","target_model":"qwen-audio-4-tts"}}`), nil
	case "submit":
		var image struct {
			Model      string
			Parameters map[string]any
		}
		if json.Unmarshal(b, &image) == nil && image.Model == "qwen-image-3.5" {
			if image.Parameters["force_rgba"] != true || image.Parameters["prompt_extend_mode"] != "agent" || image.Parameters["size"] != "2048*1152" {
				return 0, nil, contract.ErrUnavailable
			}
			return 200, []byte(`{"request_id":"fixture","output":{"choices":[{"message":{"content":[{"image":"https://media.example/result.png"}]}}]}}`), nil
		}
		return 200, []byte(`{"output":{"audio":{"url":"https://media.example/voice.wav"}},"usage":{"characters":5}}`), nil
	}
	return 0, nil, contract.ErrUnavailable
}
func TestSpeechGuest(t *testing.T) {
	if os.Getenv("DASHSCOPE_TEST_GUEST") == "1" {
		if err := run(t.Context()); err != nil {
			t.Fatal(err)
		}
		os.Exit(0)
	}
}

func TestQwen4Process(t *testing.T) {
	t.Setenv("DASHSCOPE_REGION", "cn-beijing")
	for _, tc := range []struct {
		id, role, kind, calls string
		params                map[string]any
	}{
		{"qwen-image-3.5", "", "image", "submit", map[string]any{"force_rgba": true, "size": "2048*1152"}},
		{dashscope.Qwen4ASR, "source_audio", "transcript", "submit", map[string]any{"language": "en", "source_duration_ms": float64(1000)}},
		{"voice-enrollment-clone", "", "audio", "create-voice", map[string]any{"target_model": dashscope.Qwen4TTS}},
		{dashscope.Qwen4TTS, "speaker", "audio", "create-voice,,submit", map[string]any{"speech_mode": "similarity", "duration": 1.5}},
	} {
		t.Run(tc.id, func(t *testing.T) {
			p := dashscope.New()
			p.Client.Transport = inventoryTransport{}
			var m aigc.Model
			for _, model := range p.Manifest().Models {
				if model.ID == tc.id {
					m = model
				}
			}
			wav := make([]byte, 32044)
			copy(wav, "RIFF\x24\x7d\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x00\x7d\x00\x00")
			hash := sha256.Sum256(wav)
			inputs := []contract.TaskInput{{Kind: "audio", Role: tc.role, Asset: contract.AssetHandle{ID: "reference-0", Mime: "audio/wav", Bytes: int64(len(wav)), SHA256: hex.EncodeToString(hash[:])}}}
			g := aigc.Generation{Provider: "dashscope", Model: tc.id, Capability: m.Capability, Parameters: tc.params}
			assets := []aigc.Input{{Kind: "audio", Role: tc.role, Data: wav}}
			if tc.kind == "image" {
				inputs = nil
				assets = nil
				g.Prompt = "fixture"
			}
			if tc.id == dashscope.Qwen4TTS {
				g.Prompt = "Hello"
			}
			raw, _ := json.Marshal(g)
			host := &speechHost{}
			s, err := p.NewManagedTask(contract.ManagedTask{Host: host, Generation: g, Model: m, Inputs: inputs, OutputCount: 1, OutputKind: tc.kind, CacheDir: t.TempDir()}, aigc.Request{
				Payload: raw, Inputs: assets, Secrets: map[string]string{"API_KEY": "fixture", "WORKSPACE_ID": "fixture"}})
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
			defer cancel()
			exe, err := os.Executable()
			if err != nil {
				t.Fatal(err)
			}
			cmd := exec.CommandContext(ctx, exe, "-test.run=^TestSpeechGuest$")
			cmd.Env = append(os.Environ(), "DASHSCOPE_TEST_GUEST=1")
			cmd.Stderr = os.Stderr
			in, err := cmd.StdinPipe()
			if err != nil {
				t.Fatal(err)
			}
			out, err := cmd.StdoutPipe()
			if err != nil {
				t.Fatal(err)
			}
			if err = cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer func() { in.Close(); cancel(); cmd.Wait() }()
			if err = json.NewEncoder(in).Encode(contract.TaskStart{HostProtocol: 1, APIVersion: 2, Generation: g, Inputs: inputs}); err != nil {
				t.Fatal(err)
			}
			scanner := bufio.NewScanner(out)
			scanner.Buffer(make([]byte, 4096), contract.MaxControlBytes)
			for scanner.Scan() {
				line := scanner.Bytes()
				if completion, err := contract.DecodeTaskCompletion(line); err == nil {
					result, err := s.Complete(ctx, completion)
					if err != nil || strings.Join(host.calls, ",") != tc.calls {
						t.Fatal("completion", err, host.calls)
					}
					if tc.kind == "transcript" {
						if result.Transcription == nil || result.Transcription.Text != "Hello" || len(result.Media) != 0 {
							t.Fatal("transcript missing")
						}
					} else if tc.kind == "image" {
						if len(result.Media) != 1 || result.Media[0].URL != "https://media.example/result.png" {
							t.Fatal("image missing")
						}
					} else if len(result.Media) != 1 || result.Media[0].Voice == nil || result.Media[0].Voice.ID != "qwen-audio-4-tts-canvas-test" {
						t.Fatal("voice binding missing")
					}
					return
				}
				call, err := contract.DecodeCall(line)
				if err != nil {
					t.Fatal("unexpected frame", err)
				}
				reply, err := s.Exchange(ctx, call)
				if err != nil || strings.Contains(string(reply), `"error":`) {
					t.Fatal("refused", call.Operation, err)
				}
				if _, err = in.Write(append(reply, '\n')); err != nil {
					t.Fatal(err)
				}
			}
			t.Fatal("guest exited without completion", scanner.Err(), host.calls)
		})
	}
}
