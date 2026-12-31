package dashscope

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func TestManagedSpeechProcessAndCustodianAgree(t *testing.T) {
	for _, target := range []string{"qwen-audio-3.1-tts-flash", Qwen4TTS} {
		t.Run(target, func(t *testing.T) { testManagedSpeech(t, target) })
	}
}
func testManagedSpeech(t *testing.T, target string) {
	const region = "ap-southeast-1"
	const guest = contract.BailianBridgeWorkspace + "." + region + ".maas.aliyuncs.com"
	const origin = "https://fixture." + region + ".maas.aliyuncs.com"
	sample := sampleWAV()
	var calls []string
	s := ManagedSpeech{Region: region, Inputs: []aigc.Input{{Kind: "audio", Role: "speaker", Data: sample}}}
	p, err := NewManagedRuntime(region, ManagedRuntime{
		UploadAudio: func(_ context.Context, model string, got []byte) (string, error) {
			if !s.AcceptsUpload(model) || !bytes.Equal(got, sample) || s.UploadURL != "" {
				t.Fatal("unexpected upload")
			}
			s.UploadURL = "oss://fixture/sample.wav"
			return s.UploadURL, nil
		},
		LookupClone: func(_ context.Context, model string) (*aigc.Voice, error) {
			if model != target {
				t.Fatal("wrong cache lookup target")
			}
			return nil, nil
		},
		RememberClone: func(_ context.Context, model string, voice aigc.Voice) error {
			if model != target || voice.ID != "fixture-id" || s.Clone != nil {
				t.Fatal("wrong cached voice")
			}
			s.Clone = &voice
			return nil
		},
		Transport: transportFunc(func(req *http.Request) (*http.Response, error) {
			body, err := io.ReadAll(req.Body)
			if err != nil {
				t.Fatal(err)
			}
			in := contract.BailianRequest{Host: req.URL.Hostname(), Path: req.URL.RequestURI(), Method: req.Method,
				Resolve: req.Header.Get("X-DashScope-OssResourceResolve") == "enable", Async: req.Header.Get("X-DashScope-Async") == "enable"}
			slot, uri, ok := s.Authorize(in, body, guest, origin)
			if !ok || uri != origin+in.Path {
				t.Fatalf("trusted policy rejected native step %d", len(calls))
			}
			calls = append(calls, slot)
			var response string
			switch slot {
			case "create-voice":
				if target == Qwen4TTS {
					if !bytes.Contains(body, []byte("data:audio/wav;base64,")) || s.UploadURL != "" {
						t.Fatal("missing bound inline reference")
					}
					if _, _, ok := s.Authorize(in, bytes.Replace(body, []byte("UklG"), []byte("VklG"), 1), guest, origin); ok {
						t.Fatal("changed reference accepted")
					}
				}
				response = `{"output":{"voice_id":"fixture-id","target_model":"` + target + `"}}`
			case "":
				response = `{"output":{"status":"OK","target_model":"` + target + `"}}`
			case "submit":
				altered := bytes.Replace(body, []byte("fixture-style"), []byte("changed-style"), 1)
				if bytes.Equal(body, altered) {
					t.Fatal("instruction not forwarded")
				}
				if _, _, ok := s.Authorize(in, altered, guest, origin); ok {
					t.Fatal("changed instruction accepted")
				}
				response = `{"output":{"audio":{"url":"https://example.test/fixture.wav"}}}`
			default:
				t.Fatal("unexpected slot", slot)
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(response)), Request: req}, nil
		}),
	})
	if err != nil {
		t.Fatal(err)
	}
	r := fixture(t, p, target, map[string]any{"instruction": "fixture-style"}, 0)
	r.Secrets["WORKSPACE_ID"] = contract.BailianBridgeWorkspace
	r.Inputs = s.Inputs
	if err = json.Unmarshal(r.Payload, &s.Generation); err != nil {
		t.Fatal(err)
	}
	for _, model := range p.Manifest().Models {
		if model.ID == target {
			s.Model = model
		}
	}
	out, err := p.Execute(t.Context(), r, nil)
	if err != nil || len(out.Media) != 1 || out.Media[0].Voice == nil || out.Media[0].Voice.ID != "fixture-id" || strings.Join(calls, ",") != "create-voice,,submit" {
		t.Fatal("request sequence, claim slots or voice changed", calls, err)
	}
}
