package codexauth

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

type directoryReply struct{ code string }

func (e directoryReply) Error() string   { return e.code }
func (e directoryReply) HTTPStatus() int { return http.StatusConflict }

type syntheticDirectory struct {
	t              *testing.T
	runtime, reply string
	err            error
	requests       int
	forwarded      int
}

func (f *syntheticDirectory) DirectoryRuntime() string { return f.runtime }
func (f *syntheticDirectory) LookupAccount(_ context.Context, path string, out any) error {
	f.requests++
	u, err := url.ParseRequestURI(path)
	if err != nil || path != "/model-directory" && (u.Path != "/model-openai-images/binding" || u.Query().Get("connectionId") != "shared-fixture") {
		f.t.Fatalf("unexpected directory request %s", path)
	}
	if f.err != nil {
		return f.err
	}
	return json.Unmarshal([]byte(f.reply), out)
}

func (f *syntheticDirectory) DispatchAccount(_ context.Context, path, stamp string, body io.Reader, limit int64) (int, []byte, error) {
	f.forwarded++
	u, err := url.ParseRequestURI(path)
	if err != nil || u.Path != "/model-openai-images/dispatch" || u.Query().Get("connectionId") != "shared-fixture" || u.Query().Get("operation") != "edit" ||
		stamp != strings.Repeat("a", 64) || body == nil || limit != 4096 {
		f.t.Fatal("unexpected dispatch")
	}
	return 200, []byte("{}"), nil
}

func TestOpenAIImageBindingKeepsOAuthUnsupportedReason(t *testing.T) {
	broker := Policy().Broker
	d := &syntheticDirectory{t: t, runtime: "morpheus-code", err: directoryReply{code: "openai_image_oauth_unsupported"}}
	_, err := broker.Binding(t.Context(), d, "shared-fixture")
	if !errors.Is(err, errImageOAuthUnsupported) || d.requests != 1 {
		t.Fatal("shared OAuth restriction was lost", err)
	}
	code, message, status := broker.BindingFailure(err)
	if status != http.StatusConflict || code != "openai_image_oauth_unsupported" || message == "" {
		t.Fatal("browser contract changed")
	}
	d.err = directoryReply{code: "unknown"}
	if _, err = broker.Binding(t.Context(), d, "shared-fixture"); err == nil || errors.Is(err, errImageOAuthUnsupported) {
		t.Fatal("unexpected error mapping")
	}
}

func TestBrokerChecksDirectoryIdentityAndScope(t *testing.T) {
	broker := Policy().Broker
	d := &syntheticDirectory{t: t, runtime: "other"}
	stamp := strings.Repeat("a", 64)
	if _, err := broker.Binding(t.Context(), d, "shared-fixture"); err == nil {
		t.Fatal("wrong runtime")
	}
	if _, err := broker.Connections(t.Context(), d); err == nil || d.requests != 0 {
		t.Fatal("unexpected provider lookup")
	}
	d.runtime = "morpheus-code"
	d.reply = `{"connections":[{"id":"shared-fixture","provider":"openai","auth":"oauth"},{"id":"foreign","provider":"other","auth":"oauth"},{"id":"key","provider":"openai","auth":"key"}]}`
	items, err := broker.Connections(t.Context(), d)
	if err != nil || len(items) != 1 || items[0].ID != "shared-fixture" {
		t.Fatal("unrelated connections exposed")
	}
	good := pluginhost.AccountBinding{ConnectionID: "shared-fixture", Label: "Synthetic", Stamp: stamp, AccountReference: strings.Repeat("b", 64)}
	for _, field := range []string{"id", "label", "stamp", "account", "ok"} {
		b := good
		switch field {
		case "id":
			b.ConnectionID = "wrong"
		case "label":
			b.Label = "private\nheader"
		case "stamp":
			b.Stamp = "invalid"
		case "account":
			b.AccountReference = "invalid"
		}
		raw, _ := json.Marshal(b)
		d.reply = string(raw)
		got, err := broker.Binding(t.Context(), d, "shared-fixture")
		if (field == "ok") != (err == nil) || err == nil && got != good {
			t.Fatalf("binding %s: %v", field, err)
		}
	}
	for _, operation := range []string{"other", "edit"} {
		_, _, err := broker.Dispatch(t.Context(), d, "shared-fixture", stamp, operation, strings.NewReader("{}"), 4096)
		if (operation == "edit") != (err == nil) {
			t.Fatalf("dispatch %s: %v", operation, err)
		}
	}
	if d.forwarded != 1 {
		t.Fatal("unexpected dispatch count")
	}
}
