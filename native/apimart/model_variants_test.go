// SPDX-License-Identifier: Apache-2.0
package main

import (
	"strings"
	"testing"
)

func TestVisibleExtRoutesKeepLabelsAndNotes(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	for _, spec := range p.models {
		variant, annotated := modelVariants[spec.Upstream]
		if spec.Model.Hidden || !annotated {
			continue
		}
		label, note := spec.Model.Label, spec.Model.UsageNote
		if mode := spec.Model.GenerationMode; mode != nil {
			label, note = mode.FamilyLabel, mode.FamilyNote
		}
		if label != variant.label || note != variant.note {
			t.Errorf("%s lost its route presentation: %q, %q", spec.Model.ID, label, note)
		}
	}
}

func TestGenerationModesShareOneManagementFamily(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	// Check the whole public catalog, including future additions without a fixture.
	type familyKey struct{ capability, upstream string }
	groups := map[familyKey][]string{}
	for id, spec := range p.models {
		if spec.Model.Hidden || spec.Model.TaskContinuation != nil {
			continue
		}
		key := familyKey{spec.Model.Capability, spec.Upstream}
		groups[key] = append(groups[key], id)
	}
	for key, ids := range groups {
		if len(ids) < 2 {
			continue
		}
		label := ""
		for _, id := range ids {
			mode := p.models[id].Model.GenerationMode
			if mode == nil || mode.Family != key.upstream || mode.FamilyLabel == "" || label != "" && mode.FamilyLabel != label {
				t.Fatalf("inconsistent family for %s: %+v", id, mode)
			}
			label = mode.FamilyLabel
		}
	}
	for _, ids := range [][]string{
		{"magi-2", "magi-2-frames", "magi-2-reference"},
		{"seedance-2.5", "seedance-2.5-frames", "seedance-2.5-edit", "seedance-2.5-extend", "seedance-2.5-draft", "seedance-2.5-draft-frames"},
		{"kling-v4", "kling-v4-frames", "kling-v4-reference", "kling-v4-edit", "kling-v4-extend"},
		{"muse-video-ext", "muse-video-2-ext", "muse-video-2-ext-reference"},
	} {
		family := ""
		seen := map[string]bool{}
		for _, id := range ids {
			spec, ok := p.models[id]
			if !ok || seen[id] || spec.Model.ID != id {
				t.Fatalf("missing or duplicate execution model %s", id)
			}
			seen[id] = true
			mode := spec.Model.GenerationMode
			if mode == nil {
				t.Fatalf("%s lost its generation mode", id)
			}
			if family == "" {
				family = mode.Family
			}
			if family != mode.Family || family != spec.Upstream {
				t.Fatalf("%s uses family %q, want %q for upstream %q", id, mode.Family, family, spec.Upstream)
			}
		}
	}
}

func TestVeoRemixRequiresConfirmedExtSource(t *testing.T) {
	p, err := loadPlugin()
	if err != nil {
		t.Fatal(err)
	}
	for _, model := range []string{"veo3.1-fast", "veo3.1-quality"} {
		t.Run(model, func(t *testing.T) {
			for _, source := range []struct {
				id       string
				fallback bool
				want     bool
			}{
				{model, false, true},
				{model, true, false},
				{model + "-official", false, false},
			} {
				var params map[string]any
				if !strings.HasSuffix(source.id, "-official") {
					params = map[string]any{"official_fallback": source.fallback}
				}
				request := generation(t, source.id, "video.generate", "A short scene", params, nil)
				if got := p.canProduceTaskSource(p.models[source.id], request); got != source.want {
					t.Errorf("%s with fallback=%t eligible=%t, want %t", source.id, source.fallback, got, source.want)
				}
			}
			if p.models[model+"-remix"].Model.TaskContinuation.Accepts(model, nil) {
				t.Fatal("a historical receipt without route proof became eligible")
			}
		})
	}
}
