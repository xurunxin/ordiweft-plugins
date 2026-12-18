package main

import (
	"strings"
	"testing"
)

func TestPromptPolicyOwnsRatioStyleAndCanonicalReferences(t *testing.T) {
	got := applyPromptPolicy("use {{Image 1}}", map[string]any{"ratio": "360", "style": "ink"})
	if !strings.HasPrefix(got, "use image 1\n\n") {
		t.Fatalf("canonical reference was not projected: %q", got)
	}
	if strings.Count(got, "2:1") != 1 || !strings.Contains(got, "ink") {
		t.Fatalf("declared ratio or style missing: %q", got)
	}
	if plain := applyPromptPolicy("use {{Image 1}}", map[string]any{"ratio": "auto"}); plain != "use image 1" {
		t.Fatalf("auto ratio changed prompt: %q", plain)
	}
}
