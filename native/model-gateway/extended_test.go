// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import (
	"strings"
	"testing"
)

func TestAPIMartReviewedPairs(t *testing.T) {
	for _, key := range strings.Fields("gpt-image-2.5-flare gpt-image-2.5-sunburst gpt-image-2.6-flare gpt-image-2.6-sunburst gemini-nano-banana-3 grok-imagine-image-2.0 grok-imagine-video-1.5 gemini-omni-1.1-flash gemini-omni-1.2-flash gemini-2.5-flash-image-preview gemini-3-pro-image-preview gemini-3.1-flash-image-preview gemini-3.1-flash-lite-image gemini-nano-banana-2.1 gpt-image-2 veo3.1-fast veo3.1-quality") {
		t.Run(key, func(t *testing.T) {
			var regular, extended Mapping
			for _, m := range Catalog() {
				if m.Provider != "apimart" || m.Key != key || len(modeInputs(m)) != 0 {
					continue
				}
				if m.Route == "api-extended" {
					extended = m
				} else {
					regular = m
				}
			}
			if regular.Model == "" || extended.Model == "" {
				t.Fatal("missing variants", regular, extended)
			}
			for _, pair := range [][2]Mapping{{regular, extended}, {extended, regular}} {
				p, e := Translate(pair[0], pair[1], nil, nil)
				if e != nil || p["official_fallback"] == true {
					t.Fatal(pair, p, e)
				}
			}
		})
	}
}
func TestAPIMartVariantBoundaries(t *testing.T) {
	type P = map[string]any
	for _, c := range []struct {
		src, dst string
		params   P
		inputs   []string
		ok       bool
	}{
		{"gpt-image-2.6-sunburst", "gpt-image-2.6-ext-sunburst", P{"background": "transparent"}, nil, false},
		{"gpt-image-2.6-sunburst", "gpt-image-2.6-ext-flare", nil, nil, false},
		{"gpt-image-2.6-flare", "gpt-image-2.6-ext-flare", P{"n": 2}, nil, false},
		{"gpt-image-2.6-flare", "gpt-image-2.6-ext-flare", P{"output_format": "svg"}, nil, false},
		{"gpt-image-2.5-sunburst", "gpt-image-2.5-ext-sunburst", P{"n": 4, "resolution": "1k"}, nil, true},
		{"gemini-nano-banana-3", "nano-banana-3-ext", P{"size": "16:9", "n": 1}, []string{"video"}, true},
		{"gemini-nano-banana-3", "nano-banana-3-ext", P{"size": "16:9", "aspect_ratio": "1:1"}, nil, false},
		{"gemini-nano-banana-3", "nano-banana-3-ext", P{"document_urls": []any{"https://example.com/a.txt?x=1"}}, nil, false},
		{"gemini-nano-banana-3", "nano-banana-3-ext", P{"google_image_search": true}, nil, true},
		{"grok-imagine-image-2.0", "grok-imagine-2.0-ext", P{"resolution": "2k"}, nil, false},
		{"grok-imagine-image-2.0-reference", "grok-imagine-2.0-ext", P{"n": 2}, []string{"image"}, false},
		{"grok-imagine-video-1.5", "grok-imagine-1.5-video-apimart-frames", nil, []string{"image"}, false},
		{"grok-imagine-video-1.5", "grok-imagine-1.5-video-apimart-reference", P{"aspect_ratio": "16:9"}, []string{"image"}, true},
		{"gemini-omni-1.1-flash", "Omni-Flash-Ext", P{"duration": 6}, nil, true},
		{"gemini-omni-1.1-flash", "Omni-Flash-Ext", P{"duration": 5}, nil, false},
		{"gemini-omni-1.1-flash", "Omni-Flash-Ext", P{"resolution": "360p"}, nil, false},
		{"gemini-omni-1.2-flash", "gemini-omni-1.2-flash-ext", P{"negative_prompt": "text"}, nil, true},
		{"gemini-omni-1.2-flash-edit", "gemini-omni-1.2-flash-ext-extend", nil, []string{"video"}, false},
	} {
		got, e := Translate(route("apimart", c.src, "api"), route("apimart", c.dst, "api-extended"), c.params, c.inputs)
		if (e == nil) != c.ok {
			t.Error(c, got, e)
		}
		if c.params["google_image_search"] == true && (got["google_search"] != true || got["image_search"] != true) {
			t.Error(got)
		}
	}
}
