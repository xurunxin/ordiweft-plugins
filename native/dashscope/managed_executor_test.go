package dashscope

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

// Unimplemented methods panic if recovery ever attempts a write or a new
// network exchange. No transport or account is connected to this fixture.
type observationHost struct {
	contract.ManagedHost
	denied  bool
	receipt contract.ManagedCall
	status  int
	reads   int
}

func (h *observationHost) Authorize(context.Context) error {
	if h.denied {
		return contract.ErrUnavailable
	}
	return nil
}

func (h *observationHost) ReadResponse(_ context.Context, call contract.ManagedCall) (int, []byte, error) {
	h.reads++
	if call != h.receipt {
		return 0, nil, contract.ErrUnconfirmed
	}
	return h.status, []byte(`{"output":{"audio":{"url":"https://media.example/voice.wav"}}}`), nil
}

func TestManagedExecutorObservationUsesOnlyOriginalReceipt(t *testing.T) {
	const model = "qwen-audio-3.1-tts-flash"
	const path = "/api/v1/services/audio/tts/SpeechSynthesizer"
	const region = "ap-southeast-1"
	t.Setenv("DASHSCOPE_REGION", region)
	p := New()
	req := fixture(t, p, model, nil, 0)
	req.JobID = "fixture-job"
	req.Identity.User = "fixture-owner"
	host := &observationHost{status: 200}
	task := contract.ManagedTask{JobID: req.JobID, Owner: req.Identity.User, RecoveryID: "fixture-read", Host: host, OutputKind: "audio", OutputCount: 1}
	if err := json.Unmarshal(req.Payload, &task.Generation); err != nil {
		t.Fatal(err)
	}
	for _, candidate := range p.Manifest().Models {
		if candidate.ID == model {
			task.Model = candidate
		}
	}
	s, err := p.NewManagedTask(task, req)
	if err != nil {
		t.Fatal(err)
	}
	body := []byte(`{"model":"qwen-audio-3.1-tts-flash","input":{"text":"处理图1","voice":"longanhuan_v3.1","format":"wav","sample_rate":24000},"parameters":{}}`)
	digest := sha256.Sum256(append([]byte("POST https://fixture-workspace."+region+".maas.aliyuncs.com"+path+"\x00fixture-only-secret\x00"), body...))
	host.receipt = contract.ManagedCall{CallID: "bailian-submit", Slot: "submit", RequestDigest: hex.EncodeToString(digest[:])}
	exchange := func(op string, value any) (contract.Reply, error) {
		t.Helper()
		input, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		data, err := s.Exchange(t.Context(), contract.Call{ID: "test", Service: "bailian", Operation: op, Input: input})
		var reply contract.Reply
		if err == nil && (json.Unmarshal(data, &reply) != nil || bytes.Contains(data, []byte("fixture-only-secret"))) {
			t.Fatal("invalid or unredacted reply")
		}
		return reply, err
	}
	submit := func() contract.Reply {
		t.Helper()
		if reply, err := exchange("write", contract.BailianBlock{Data: body}); err != nil || reply.Error != nil {
			t.Fatal(err, reply.Error)
		}
		reply, err := exchange("request", contract.BailianRequest{Method: http.MethodPost, Path: path, Host: contract.BailianBridgeWorkspace + "." + region + ".maas.aliyuncs.com"})
		if err != nil {
			t.Fatal(err)
		}
		return reply
	}
	host.denied = true
	if _, err = exchange("write", contract.BailianBlock{Data: body}); !errors.Is(err, contract.ErrUnavailable) || s.body.Len() != 0 {
		t.Fatal("revoked grant could write")
	}
	host.denied = false
	if reply := submit(); reply.Error != nil || host.reads != 1 || !s.verifiedURLs["https://media.example/voice.wav"] {
		t.Fatal("original receipt not restored", reply.Error, host.reads)
	}
	host.receipt.RequestDigest = "different"
	if reply := submit(); reply.Error == nil || host.reads != 2 {
		t.Fatal("mismatched receipt accepted")
	}
	task.Owner = "different-owner"
	if _, err := p.NewManagedTask(task, req); !errors.Is(err, contract.ErrUnavailable) {
		t.Fatal("wrong owner accepted")
	}
}
