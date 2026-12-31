// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import (
	"reflect"
	"testing"
)

func TestGPTImagePinnedProjection(t *testing.T) {
	n := 0
	for _, m := range Catalog() {
		if m.Provider != "gpt-image" {
			continue
		}
		n++
		if Established(m) || PackageID(m.Provider) != "ordiweft-examples/gpt-image" {
			t.Fatal(m)
		}
		if _, err := Translate(m, m, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if n != 11 {
		t.Fatal(n)
	}
	src := route("gpt-image", "gpt-image-2.6-sunburst", "api")
	alt := route("apimart", src.Model, "api")
	if PricingMode(src) != alt.Model || PricingMode(alt) != alt.Model {
		t.Fatal("existing tariff binding changed")
	}
	p := map[string]any{"n": 1, "partial_images": 0, "stream": false, "edit_overlay": "mask"}
	imgs := []string{"image", "image"}
	got, err := Translate(src, src, p, imgs)
	if err != nil || !reflect.DeepEqual(got, p) {
		t.Fatal(got, err)
	}
	if _, err = Translate(src, alt, p, imgs); err == nil {
		t.Fatal("lost overlay")
	}
	if _, err = Translate(src, src, p, imgs[:1]); err == nil {
		t.Fatal("missing overlay")
	}
	if _, err = Translate(src, alt, map[string]any{"n": 1}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = Translate(alt, src, map[string]any{"size": "1:1"}, nil); err == nil {
		t.Fatal("ambiguous ratio")
	}
	if _, err = Translate(src, src, map[string]any{"output_format": "gif"}, imgs); err == nil {
		t.Fatal("gif references")
	}
}

func TestDefaultImageFallbacks(t *testing.T) {
	for _, id := range []string{"gpt-image-2.6-flare", "gpt-image-2.6-sunburst"} {
		g, a := route("gpt-image", id, "api"), route("apimart", id, "api")
		direct := map[string]any{"n": 1, "resolution_tier": "1k", "aspect_ratio": "auto", "stream": false, "custom_resolution": false, "edit_overlay": "none", "complexity": "high", "partial_images": 0}
		if got, err := Translate(g, a, direct, nil); err != nil || !reflect.DeepEqual(got, map[string]any{"n": 1, "complexity": "high"}) {
			t.Fatal(id, got, err)
		}
		if got, err := Translate(a, g, map[string]any{"resolution": "1k", "n": 1}, nil); err != nil || !reflect.DeepEqual(got, map[string]any{"n": 1}) {
			t.Fatal(id, got, err)
		}
		for field, v := range map[string]any{"stream": true, "partial_images": 1, "aspect_ratio": "360", "resolution_tier": "4k", "custom_resolution": true, "edit_overlay": "markup", "user": "test"} {
			old, exists := direct[field]
			direct[field] = v
			if _, err := Translate(g, a, direct, nil); err == nil {
				t.Fatal(id, field)
			}
			if exists {
				direct[field] = old
			} else {
				delete(direct, field)
			}
		}
		if _, err := Translate(a, g, map[string]any{"resolution": "2k"}, nil); err == nil {
			t.Fatal("lost 2k")
		}
	}
}
