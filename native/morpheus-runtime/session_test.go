package session

import (
	"context"
	"errors"
	"io"
	"net/url"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/modelruntime"
)

type syntheticPort struct {
	calls  int
	stream string
	err    error
}

func (*syntheticPort) Scope() string { return "bound" }
func (p *syntheticPort) OpenWatch(context.Context, string, string) (io.ReadCloser, error) {
	return io.NopCloser(strings.NewReader(p.stream)), nil
}
func (p *syntheticPort) Request(_ context.Context, method, path string, _ url.Values, body, out any) error {
	p.calls++
	if method != "POST" || path != "commands" {
		return modelruntime.ErrProtocol
	}
	cmd := body.(modelruntime.Command)
	*out.(*modelruntime.Receipt) = modelruntime.Receipt{TaskID: cmd.TaskID, SessionID: cmd.SessionID, CommandID: "different", Operation: cmd.Operation, Status: "accepted"}
	return p.err
}
func TestCommandIsNeverReplayedOrRebound(t *testing.T) {
	p := &syntheticPort{err: errors.New("response lost")}
	c := New(p)
	cmd := modelruntime.Command{TaskID: "task", SessionID: "session", CommandID: "cmd", Operation: "task.prompt", Prompt: "hello"}
	if _, e := c.Execute(context.Background(), cmd); e != p.err || p.calls != 1 {
		t.Fatal(e, p.calls)
	}
	p.err = nil
	cmd.CommandID = "second"
	if _, e := c.Execute(context.Background(), cmd); e != modelruntime.ErrProtocol || p.calls != 2 {
		t.Fatal(e, p.calls)
	}
	cmd.SessionID = ""
	if _, e := c.Execute(context.Background(), cmd); e != modelruntime.ErrProtocol || p.calls != 2 {
		t.Fatal(e, p.calls)
	}
}
func TestStreamPreservesScopeAndOriginalAttempt(t *testing.T) {
	const line = `{"task":{"scope":"bound","id":"task","sessionId":"session","state":"unknown","operationId":"op"},"configuration":{"provider":"minimax-cn"},"recentCalls":[{"kind":"model","id":"attempt","operationId":"op","status":"unknown"}],"modelFailure":{"code":"minimax_prompt_content_filter","operationId":"op","invocationId":"attempt"}}`
	for _, tc := range []struct {
		body, code string
		denied     bool
	}{
		{line, "prompt_content_filter", false},
		{strings.Replace(line, "attempt", "previous", 1), "", false},
		{strings.Replace(line, "minimax-cn", "other", 1), "", false},
		{strings.Replace(line, "bound", "other", 1), "", true},
	} {
		seen := 0
		err := New(&syntheticPort{stream: tc.body}).Watch(context.Background(), "task", "session", func(s modelruntime.Snapshot) bool {
			seen++
			got := ""
			if s.ModelFailure != nil {
				got = s.ModelFailure.Code
			}
			if got != tc.code {
				t.Fatal(got)
			}
			return true
		})
		if tc.denied && (err != modelruntime.ErrProtocol || seen != 0) || !tc.denied && (err != nil || seen != 1) {
			t.Fatal(err, seen)
		}
	}
}
