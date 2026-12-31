// SPDX-License-Identifier: Apache-2.0
package main

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"testing"
)

func TestFixedExtAndNanoInputs(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	for _, base := range []string{"gpt-image-2.5-ext", "gpt-image-2.6-ext"} {
		for _, version := range []string{"sunburst", "flare"} {
			id := base + "-" + version
			_, body, _, err := p.prepare(generation(t, id, "image.generate", "test", nil, nil))
			if err != nil || body["version"] != version || body["model"] != base {
				t.Fatal(id, err, body)
			}
			if _, _, _, err = p.prepare(generation(t, id, "image.generate", "test", map[string]any{"version": "other"}, nil)); err == nil {
				t.Fatal("accepted version override")
			}
		}
	}
	type P = map[string]any
	const nano = "gemini-nano-banana-3"
	docs := []any{"https://example.com/story.txt"}
	video := []aigc.Input{{Kind: "video", URL: "https://example.com/ref.mp4"}}
	_, body, files, err := p.prepare(generation(t, nano, "image.generate", "test", P{"document_urls": docs, "system_instruction": "ink"}, video))
	if err != nil || body["system_instruction"] != "ink" || len(files) != 1 || files[0].ref.Field != "video_urls" {
		t.Fatal(body, files, err)
	}
	_, body, _, err = p.prepare(generation(t, nano, "image.generate", "test", P{"google_image_search": true}, nil))
	if err != nil || body["google_search"] != true {
		t.Fatal(body, err)
	}
	for _, params := range []P{{"google_search": true}, {"layer_decomposition": true}, {"n": 2}} {
		if _, _, _, err := p.prepare(generation(t, nano, "image.generate", "test", params, video)); err == nil {
			t.Fatal(params)
		}
	}
	if _, _, _, err := p.prepare(generation(t, "nano-banana-3-ext", "image.generate", "test", P{"document_urls": docs}, nil)); err == nil {
		t.Fatal("Ext TXT")
	}
}
