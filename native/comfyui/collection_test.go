package comfyui

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/xurunxin/ordiweft-plugins/sdk/aigc"
)

func TestCollectionAtomicLoadPreservesLegacyPolicy(t *testing.T) {
	d, err := Compile("fixture", "http://localhost:8000", json.RawMessage(fixtureGraph), fixtureInfo())
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	id := d.Manifest.ID
	var library Collection
	definitions := map[string]json.RawMessage{id: raw}
	apply := func(source string, model aigc.Model) (aigc.Model, bool) {
		if source != id || model.ID != d.Manifest.Models[0].ID {
			t.Fatal("lost source identity")
		}
		model.Label = "legacy label"
		return model, true
	}
	if changed, err := library.Load(definitions, apply); err != nil || !changed {
		t.Fatal("initial load", changed, err)
	}
	if changed, err := library.Load(definitions, apply); err != nil || changed {
		t.Fatal("revision churn", changed, err)
	}
	if _, err := library.Load(map[string]json.RawMessage{"wrong": raw}, apply); err == nil {
		t.Fatal("invalid import accepted")
	}
	models := library.Models("1.0.0")
	if len(models) != 1 || models[0].ID != id || models[0].Label != "legacy label" || !models[0].DefaultDisabled {
		t.Fatal("invalid import replaced working collection", models)
	}
	if _, ok := library.Worker("1.0.0", "foreign"); ok {
		t.Fatal("unknown workflow resolved")
	}
	worker, ok := library.Worker("1.1.0", id)
	if !ok || worker.Manifest().Version != "1.1.0" || worker.Manifest().ID != Provider {
		t.Fatal("worker identity lost")
	}
	if guide, md := library.Guide(id); guide != Provider || md == "" {
		t.Fatal("missing historical workflow guide")
	}
	if _, md := library.Guide("foreign"); md != "" {
		t.Fatal("unrelated provider received workflow guide")
	}
}

func TestCollectionPreviewRejectsUnknownOrTrailingInput(t *testing.T) {
	var library Collection
	for _, body := range []string{`{"extra":true}`, `{} {}`} {
		if _, raw, _, _, code, err := library.Preview(t.Context(), strings.NewReader(body)); err == nil || raw != nil || code != "bad_request" {
			t.Fatal("invalid request reached import", code, err)
		}
	}
}
