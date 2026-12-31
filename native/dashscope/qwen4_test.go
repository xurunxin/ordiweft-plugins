package dashscope

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

const asrFixture = `{"request_id":"asr-test","text":"早！好。","usage":{"duration":1},
 "sentence":{"text":"早！好。","begin_time":0,"end_time":950,"words":[
 {"begin_time":0,"end_time":360,"text":"早","punctuation":"！","speaker_id":0},
 {"begin_time":490,"end_time":950,"text":"好","punctuation":"。","speaker_id":1}]},
 "sentences":[{"text":"早！","begin_time":0,"end_time":360,"speaker_id":0},{"text":"好。","begin_time":490,"end_time":950,"speaker_id":1}]}`

func TestQwen4TranscriptionReceipt(t *testing.T) {
	t.Setenv("DASHSCOPE_REGION", "cn-beijing")
	p := New()
	wav, err := pcmPreviewWAV(make([]byte, 32000), 16000)
	if err != nil {
		t.Fatal(err)
	}
	params := map[string]any{"language": "zh", "source_duration_ms": float64(1000)}
	m := qwen4ASRModel()
	g := aigc.Generation{Provider: "dashscope", Model: m.ID, Capability: m.Capability, Parameters: params}
	raw, _ := json.Marshal(g)
	r := aigc.Request{Payload: raw, Inputs: []aigc.Input{{Kind: "audio", Role: "source_audio", Data: wav}}, Secrets: map[string]string{"API_KEY": "fixture", "WORKSPACE_ID": "fixture"}}
	host := &observationHost{}
	s, err := p.NewManagedTask(contract.ManagedTask{Host: host, Generation: g, Model: m, Inputs: []contract.TaskInput{{}}, OutputKind: "transcript", OutputCount: 1}, r)
	if err != nil {
		t.Fatal(err)
	}
	if s.speechPolicy().AcceptsUpload(ManagedUploadModel) {
		t.Fatal("ASR received enrollment authority")
	}
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		calls++
		body, _ := io.ReadAll(req.Body)
		if req.Header.Get("X-DashScope-SSE") != "disable" || req.URL.Path != multimodalPath ||
			!bytes.Contains(body, []byte("data:audio/wav;base64,"+base64.StdEncoding.EncodeToString(wav))) ||
			!bytes.Contains(body, []byte(`"language_hints":["zh"]`)) || !bytes.Contains(body, []byte(`"diarization_enabled":true`)) {
			t.Error("wire mismatch")
		}
		in := contract.BailianRequest{Host: contract.BailianBridgeWorkspace + ".cn-beijing.maas.aliyuncs.com", Path: "/api/v1" + req.URL.Path, Method: req.Method}
		slot, _, err := s.validateRequest(t.Context(), in, body)
		if err != nil || slot != "submit" {
			t.Error("missing original authority", err)
		}
		for _, bad := range [][]byte{bytes.Replace(body, []byte("UklG"), []byte("xxxx"), 1), bytes.Replace(body, []byte(`"zh"`), []byte(`"en"`), 1)} {
			if _, _, err := s.validateRequest(t.Context(), in, bad); err == nil {
				t.Error("accepted modified ASR submission")
			}
		}
		io.WriteString(w, asrFixture)
	}))
	defer srv.Close()
	local(p, srv)
	out, err := p.Execute(t.Context(), r, nil)
	check := func(out aigc.Result, err error) {
		t.Helper()
		v := out.Transcription
		if err != nil || v == nil || len(out.Media) > 0 || v.RequestID != "asr-test" || v.Text != "早！好。" || len(v.Segments) != 2 || v.Segments[0].Speaker != "0" || v.Segments[1].StartMS != 490 || len(v.Words) != 2 || v.Words[1].Text != "好。" || v.Words[1].Speaker != "1" || v.DurationMS != 1000 || v.Granularity != "word" {
			t.Fatalf("unexpected ASR result %+v %v", v, err)
		}
	}
	check(out, err)
	completion := contract.TaskCompletion{Outputs: []string{TranscriptOutput}, Metadata: json.RawMessage(`{"text":"forged"}`)}
	if _, err := s.Complete(t.Context(), completion); err == nil {
		t.Fatal("completion without original receipt")
	}
	s.recordResponse("submit", 200, []byte(asrFixture))
	check(s.Complete(t.Context(), completion))
	for _, bad := range []string{`{}`, `{"text":"no timestamps"}`, strings.ReplaceAll(asrFixture, "950", "1001"), strings.Replace(asrFixture, "490", "null", 1)} {
		s.recordResponse("submit", 200, []byte(bad))
		if _, err := s.Complete(t.Context(), completion); err == nil {
			t.Fatal("accepted malformed receipt")
		}
	}
	r.Inputs[0].Data = sampleWAV()
	if _, err := p.Execute(t.Context(), r, nil); err == nil || calls != 1 {
		t.Fatal("invalid WAV submitted")
	}
}

func TestQwen4PreservesWordBoundaries(t *testing.T) {
	var resp response
	if err := json.Unmarshal([]byte(`{"text":"Hello world.","sentences":[{"begin_time":0,"end_time":300,"text":"Hello"},{"begin_time":300,"end_time":800,"text":"world."}]}`), &resp); err != nil {
		t.Fatal(err)
	}
	result, err := asrResult(resp, map[string]any{"source_duration_ms": float64(800)})
	if err != nil || result.Transcription.Text != "Hello world." || result.Transcription.Segments[0].Text != "Hello " {
		t.Fatal("lost inter-segment space", err)
	}
}

func TestQwen4VoiceCreationAndSynthesis(t *testing.T) {
	t.Setenv("DASHSCOPE_REGION", "cn-beijing")
	p := New()
	calls := 0
	sample := sampleWAV()
	const id = "qwen-audio-4-tts-canvas-test"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var b struct {
			Model string
			Input map[string]any
		}
		if json.NewDecoder(r.Body).Decode(&b) != nil {
			t.Error("wire")
		}
		switch calls {
		case 1:
			if b.Model != "voice-enrollment" || r.URL.Path != customizationPath || b.Input["target_model"] != Qwen4TTS || b.Input["action"] != "create_voice" || b.Input["audio"] != "data:audio/wav;base64,"+base64.StdEncoding.EncodeToString(sample) {
				t.Error("incorrect enrollment")
			}
			io.WriteString(w, `{"output":{"voice_id":"`+id+`","target_model":"qwen-audio-4-tts"}}`)
		case 2:
			if b.Input["action"] != "query_voice" || b.Input["voice_id"] != id {
				t.Error("incorrect readiness check")
			}
			io.WriteString(w, `{"output":{"status":"OK","target_model":"qwen-audio-4-tts"}}`)
		case 3, 4:
			if b.Model != Qwen4TTS || r.URL.Path != speechPath || calls == 3 && (b.Input["voice"] != id || b.Input["speech_mode"] != "similarity" || b.Input["duration"] != 2.5) || calls == 4 && b.Input["voice"] != "longanhuan_v4" {
				t.Error("incorrect TTS request", b)
			}
			io.WriteString(w, `{"output":{"audio":{"url":"https://media.example/voice.wav"}},"usage":{"characters":5}}`)
		default:
			t.Error("unexpected call")
		}
	}))
	defer srv.Close()
	local(p, srv)
	r := fixture(t, p, "voice-enrollment-clone", map[string]any{"target_model": Qwen4TTS}, 0)
	r.Inputs = []aigc.Input{{Kind: "audio", Data: sample}}
	out, err := p.Execute(t.Context(), r, nil)
	if err != nil || len(out.Media) != 1 || !bytes.Equal(out.Media[0].Data, sample) || out.Media[0].Voice == nil || !slices.Equal(out.Media[0].Voice.CompatibleModels, []string{Qwen4TTS}) {
		t.Fatal("clone", err)
	}
	r = fixture(t, p, Qwen4TTS, map[string]any{"duration": 2.5, "speech_mode": "similarity"}, 0)
	r.Voice = out.Media[0].Voice
	if _, err := p.Execute(t.Context(), r, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := p.Execute(t.Context(), fixture(t, p, Qwen4TTS, nil, 0), nil); err != nil {
		t.Fatal(err)
	}
	r.Voice = nil
	for _, bad := range []aigc.Request{r, fixture(t, p, Qwen4TTS, map[string]any{"voice": "longanhuan_v3.1"}, 0), fixture(t, p, "voice-enrollment", map[string]any{"target_model": Qwen4TTS}, 0), fixture(t, p, Qwen4TTS, map[string]any{"duration": 61}, 0)} {
		if p.Validate(context.Background(), bad) == nil {
			t.Fatal("unsupported synthesis or design admitted")
		}
	}
	if calls != 4 {
		t.Fatal(calls)
	}
}
