package imageformats

import "testing"

func TestSavedEditDrafts(t *testing.T) {
	policy, ok := ImageEdit("gpt-image")
	if !ok || !policy.HiddenPromptRole("mask") || !policy.HiddenPromptRole("markup") || policy.HiddenPromptRole("image01") {
		t.Fatal("incorrect prompt roles")
	}
	if _, ok := ImageEdit("another-image"); ok {
		t.Fatal("unrelated provider inherited saved bindings")
	}
	node := []byte(`{"settings":{"gptImageEdit":{"drafts":{"mask":{"baseSrc":"/files/original"}}}}}`)
	if base, ok, err := policy.DraftBase(node, "mask"); err != nil || !ok || base != "/files/original" {
		t.Fatal(base, ok, err)
	}
	if _, ok, err := policy.DraftBase(node, "markup"); err != nil || ok {
		t.Fatal("another mode supplied the draft")
	}
	if _, _, err := policy.DraftBase([]byte(`{"settings":{"gptImageEdit":{"drafts":[]}}}`), "mask"); err == nil {
		t.Fatal("malformed draft accepted")
	}
}
