package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestHistoricalData(t *testing.T) {
	styles := []byte(`[{"id":"ink","text":"ink style"}]`)
	src := []byte(`{"nodes":[{"type":"gen","styleId":"ink","settings":{"modelId":"gpt-image-2","parameters":{"styleName":"old"}}},{"type":"tapnow-video","settings":{"x":123456789123456789}},{"type":"video","settings":{"tool":"v"}},{"type":"gen","settings":{"provider":"unknown","credentialRef":"opaque"}},{"type":"gen","settings":{"provider":"codex","parameters":{"stylePrompt":"new"},"legacyFields":{"stylePrompt":"old"}}}],"edges":[{"x":"edge"}],"future":true}`)
	out, n, err := project(src, styles)
	if err != nil || n != 3 {
		t.Fatal(n, err)
	}
	for _, value := range []string{`"style":"ink style"`, `"provider":"tapnow-web"`, `"provider":"tapnow"`, `"legacyFields":{"styleName":"old"}`, `123456789123456789`, `"future":true`, `"x":"edge"`, `"credentialRef":"opaque"`, `"stylePrompt":"old"`, `"stylePrompt":"new"`} {
		if !bytes.Contains(out, []byte(value)) {
			t.Fatal(value)
		}
	}
	again, n, err := project(out, styles)
	if err != nil || n != 0 || !bytes.Equal(again, out) {
		t.Fatal("non-idempotent", err)
	}
	file := filepath.Join(t.TempDir(), "original.json")
	if save(file, src) != nil || save(file, out) == nil {
		t.Fatal("overwrite")
	}
	b, err := os.ReadFile(file)
	if err != nil || !bytes.Equal(src, b) {
		t.Fatal("original lost")
	}
	if _, _, err = project([]byte(`{"nodes":[],"nodes":[],"edges":[]}`), styles); err == nil {
		t.Fatal("ambiguous export")
	}
}

func TestNoFormatOnlyMigration(t *testing.T) {
	src := []byte(`{"nodes": [ { "type": "gen", "settings": {"provider": "codex", "mode":"new", "parameters":{}} } ],"edges":[]}`)
	got, n, err := project(src, []byte(`[{"id":"ink","text":"test"}]`))
	if n != 0 || err != nil || !bytes.Equal(src, got) {
		t.Fatal(n, err)
	}
}
