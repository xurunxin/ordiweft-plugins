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
