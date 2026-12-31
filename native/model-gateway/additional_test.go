// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import (
	"maps"
	"reflect"
	"slices"
	"testing"
)

func TestAdditionalOperations(t *testing.T) {
	ids := map[[4]string]string{}
	for _, m := range Catalog() {
		if m.Provider == "higgsfield" {
			t.Fatal("disabled provider in catalog")
		}
		if !Additional(m) {
			continue
		}
		if Established(m) {
			t.Fatalf("new route implicitly approved: %+v", m)
		}
		id := [4]string{m.Provider, m.Key, m.Route, m.Mode}
		if prev := ids[id]; prev != "" {
			t.Fatalf("ambiguous actions %s and %s", prev, m.Model)
		}
		ids[id] = m.Model
		d := additionalByMapping[m]
		if _, err := Translate(m, m, nil, slices.Repeat([]string{"image"}, d.maxInputs+1)); err == nil {
			t.Fatalf("oversize input for %s", m.Model)
		}
		for _, dest := range Catalog() {
			if dest.Key != m.Key || m == dest || PricingMode(m) == "" {
				continue
			}
			if m.Key == "grok-imagine-image-2.0" && m.Route != dest.Route && (m.Mode == "reference" && dest.Mode == "reference") {
				continue
			}
			if op, ok := sharedOperation(m); ok && op == PricingMode(dest) && (m.Route == "api-extended" || dest.Route == "api-extended") {
				if m.Mode != dest.Mode && m.Key != "grok-imagine-video-1.5" && m.Key != "grok-imagine-image-2.0" && m.Key != "gemini-omni-1.1-flash" && m.Provider == dest.Provider {
					t.Fatal("unreviewed mode", m, dest)
				}
				continue
			}
			// The standalone GPT plugin shares the standard tariff.
			switch m.Key {
			case "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
				if m.Model == m.Key && dest.Model == m.Model && m.Route == "api" && dest.Route == "api" &&
					(m.Provider == "gpt-image" && dest.Provider == "apimart" || dest.Provider == "gpt-image" && m.Provider == "apimart") {
					if _, err := Translate(m, dest, nil, nil); err != nil || PricingMode(m) != m.Model || PricingMode(dest) != m.Model {
						t.Errorf("broken shared product %v -> %v: %v", m, dest, err)
					}
					continue
				}
			}
			if PricingMode(m) == PricingMode(dest) {
				t.Errorf("%s and %s share an incompatible pricing mode", m.Model, dest.Model)
			}
			if _, err := Translate(m, dest, nil, modeInputs(dest)); err == nil {
				t.Errorf("unreviewed pair: %s -> %s", m.Model, dest.Model)
			}
		}
	}
	for _, op := range []string{"nano-banana-3-ext-upscale", "nano-banana-3-ext-svg", "acemusic-score-transcribe", "acemusic-song-describe", "seed-audio-1.5-separate", "seed-audio-1.5-dubbing", "suno-lyrics", "suno-tags", "suno-sounds", "flowmusic-upload", "flowmusic-lyrics", "wan3.0-video-document", "skyreels-v4-fast-grid", "wan2.6-template", "seedance-2.5-draft"} {
		m := route("apimart", op, "api")
		if m.Key != op || PricingMode(m) != op {
			t.Errorf("missing separate operation for %s", op)
		}
	}
}

func TestSeparateAudioContracts(t *testing.T) {
	for _, id := range []string{"qwen-audio-4-tts", "seed-audio-1.5"} {
		m := route("apimart", id, "api")
		if m.Key != id+"-apimart" || PricingMode(m) != id {
			t.Fatal(m)
		}
	}
}

func TestAdditionalRouteBoundaries(t *testing.T) {
	type P = map[string]any
	images := func(n int) []string { return slices.Repeat([]string{"image"}, n) }
	ap := func(model string) Mapping { return route("apimart", model, "api") }
	ext := func(model string) Mapping { return route("apimart", model, "api-extended") }
	official := func(model string) Mapping { return route("apimart", model, "api-official") }
	gpt, gptExt := official("gpt-image-2-official"), ext("gpt-image-2")
	fast, quality := ext("veo3.1-fast"), ext("veo3.1-quality")
	text, frames := official("veo3.1-fast-official"), official("veo3.1-fast-official-frames")
	free, paid := route("fish-audio", "s2.1-pro-free", "free"), route("fish-audio", "s2.1-pro", "api")
	if PricingMode(paid) != PricingMode(free) || slices.Index(Catalog(), paid) >= slices.Index(Catalog(), free) {
		t.Fatal("developer tier changed the shared price anchor")
	}
	for _, tc := range []struct {
		name     string
		src, dst Mapping
		params   P
		input    []string
		want     P
	}{
		{"GPT1 sibling", ap("gpt-image-1"), official("gpt-image-1-official"), P{"n": 4}, images(1), P{"n": 4}},
		{"GPT defaults", gpt, gptExt, P{"n": 1, "moderation": "auto", "quality": "auto"}, images(15), P{"n": 1, "official_fallback": false}},
		{"GPT extension", gpt, gptExt, P{"quality": "high"}, nil, nil},
		{"GPT format", gpt, gptExt, P{"output_format": "png"}, nil, nil},
		{"GPT count", gpt, gptExt, P{"n": 2}, nil, nil},
		{"GPT too many references", gpt, gptExt, nil, images(16), nil},
		{"GPT official limit", gpt, gpt, P{"n": 4}, images(17), P{"n": 4}},
		{"GPT no hidden fallback", gptExt, gptExt, P{"official_fallback": true}, nil, nil},
		{"GPT explicit direct", gptExt, gpt, P{"official_fallback": false}, nil, P{}},
		{"Veo text", fast, text, P{"generation_type": "text-to-video"}, nil, P{}},
		{"Veo duration", text, fast, P{"duration": 6}, nil, nil},
		{"Veo count", text, fast, P{"sample_count": 2}, nil, nil},
		{"Veo implicit duration", text, fast, P{"duration": 8, "sample_count": 1}, nil, P{"official_fallback": false}},
		{"Veo malformed", fast, text, P{"generation_type": 4}, nil, nil},
		{"Veo frame", fast, frames, P{"generation_type": "image-to-video"}, images(2), P{}},
		{"Veo reverse", frames, fast, nil, images(2), P{"generation_type": "image-to-video", "official_fallback": false}},
		{"Veo reference", fast, frames, P{"generation_type": "reference-to-video"}, images(1), nil},
		{"Veo ambiguous", fast, frames, nil, images(1), nil},
		{"Veo historic", fast, fast, nil, images(1), P{"official_fallback": false}},
		{"Veo wrong mode", quality, quality, P{"generation_type": "reference-to-video"}, images(2), nil},
		{"Veo frame limit", fast, fast, P{"generation_type": "image-to-video"}, images(3), nil},
		{"Veo missing frame", fast, fast, P{"generation_type": "image-to-video"}, nil, nil},
		{"Veo unexpected image", fast, fast, P{"generation_type": "text-to-video"}, images(1), nil},
		{"Fish same contract", paid, free, P{"speed": 1.2}, []string{"audio"}, P{"speed": 1.2}},
		{"Fish not video", free, paid, nil, []string{"video"}, nil},
		{"Breeze online voice id", route("breeze-tts-api", "breeze-tts-2", "api"), route("breeze-tts-api", "breeze-tts-2", "api"), nil, nil, P{}},
		{"Breeze online clone from preview", route("breeze-tts-api", "breeze-tts-2", "api"), route("breeze-tts-api", "breeze-tts-2", "api"), nil, []string{"audio"}, P{}},
		{"Breeze online reject two samples", route("breeze-tts-api", "breeze-tts-2", "api"), route("breeze-tts-api", "breeze-tts-2", "api"), nil, []string{"audio", "audio"}, nil},
		{"Breeze online reject video", route("breeze-tts-api", "breeze-tts-2", "api"), route("breeze-tts-api", "breeze-tts-2", "api"), nil, []string{"video"}, nil},
		{"Breeze local", route("breeze-tts-local", "breeze-tts-2-local", "local"), route("breeze-tts-local", "breeze-tts-2-local", "local"), nil, nil, P{}},
		{"Breeze clone needs audio", route("breeze-tts-api", "breeze-voice-clone", "api"), route("breeze-tts-api", "breeze-voice-clone", "api"), nil, nil, nil},
		{"Motion control needs video", ap("kling-v3-motion-control"), ap("kling-v3-motion-control"), nil, images(2), nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			before := maps.Clone(tc.params)
			got, err := Translate(tc.src, tc.dst, tc.params, tc.input)
			if (err != nil) != (tc.want == nil) || !reflect.DeepEqual(got, tc.want) || !reflect.DeepEqual(before, tc.params) {
				t.Fatalf("got %v (%v), want %v; source %v", got, err, tc.want, tc.params)
			}
		})
	}
}

func TestSafeParametersKeepsOriginalReceipt(t *testing.T) {
	for _, model := range []string{"gemini-3-pro-image-preview", "gpt-image-2", "veo3.1-fast"} {
		m := route("apimart", model, "api-extended")
		saved := map[string]any{"official_fallback": true, "nsfw_check": true}
		fresh := SafeParameters(m, saved)
		if _, exists := fresh["official_fallback"]; exists || fresh["nsfw_check"] != true {
			t.Fatal(fresh)
		}
		got, err := Translate(m, m, fresh, nil)
		if err != nil || got["official_fallback"] != false {
			t.Fatal(got, err)
		}
		delete(fresh, "nsfw_check")
		if saved["official_fallback"] != true || saved["nsfw_check"] != true {
			t.Fatal("changed original receipt")
		}
	}
}
