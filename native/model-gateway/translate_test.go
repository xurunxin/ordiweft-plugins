package gatewaycatalog

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"testing"
)

func route(provider, model, kind string) Mapping {
	for _, m := range Catalog() {
		if m.Provider == provider && m.Model == model && m.Route == kind {
			return m
		}
	}
	panic("missing mapping: " + provider + "/" + model + "/" + kind)
}
func modeInputs(m Mapping) []string {
	if d := additionalByMapping[m]; d != nil {
		var result []string
		for i, n := range d.minKinds {
			for range n {
				result = append(result, [3]string{"image", "video", "audio"}[i])
			}
		}
		for _, k := range []string{"image", "video", "audio"} {
			if len(result) >= d.minInputs {
				break
			}
			if slices.Contains(strings.Fields(d.kinds), k) {
				result = append(result, k)
			}
		}
		return result
	}
	switch m.Key {
	case "asr-1.0", "qwen-audio-4-asr", "music-cover":
		return []string{"audio"}
	case "kling-avatar":
		return []string{"image", "audio"}
	case "kling-v4-reference":
		return []string{"image"}
	}
	switch m.Mode {
	case "frames":
		return []string{"image", "image"}
	case "reference":
		return []string{"image"}
	case "edit", "extend":
		return []string{"video"}
	}
	return nil
}

func TestH3APIMartVariants(t *testing.T) {
	for _, variant := range []string{"Highspeed", "Lite"} {
		id := "MiniMax-H3-" + variant
		a, b := route("apimart", id, "api"), route("minimax-api", id, "api")
		params, err := Translate(b, a, map[string]any{"resolution": "480P", "aigc_watermark": false}, nil)
		if err != nil || params["resolution"] != "480P" {
			t.Fatal(id, params, err)
		}
		if _, err = Translate(a, b, params, nil); err != nil {
			t.Fatal(id, err)
		}
		if variant == "Highspeed" {
			if _, exists := params["watermark"]; exists {
				t.Fatal("unsupported watermark")
			}
			if _, err = Translate(b, a, map[string]any{"aigc_watermark": true}, nil); err == nil {
				t.Fatal("dropped watermark")
			}
		}
	}
}

func TestQwen35ExactEditProjection(t *testing.T) {
	a := route("apimart", "qwen-image-3.5", "api")
	b := route("dashscope", "qwen-image-3.5", "api")
	images := strings.Fields(strings.Repeat("image ", 10))
	original := map[string]any{"size": "16:9", "resolution": "2K", "prompt_extend_mode": "agent", "consistent_edit": true, "n": 6}
	params, err := Translate(a, b, original, images)
	if err != nil || params["size"] != "2048*1152" || params["resolution"] != nil {
		t.Fatal(params, err)
	}
	back, err := Translate(b, a, params, images)
	if err != nil || !maps.Equal(original, back) {
		t.Fatal(back, err)
	}
	for _, invalid := range []map[string]any{{"size": "auto"}, {"size": "1:1", "force_rgba": true, "consistent_edit": true}, {"size": "1:1", "nsfw_check": true}} {
		if _, err := Translate(a, b, invalid, images); err == nil {
			t.Fatal(invalid)
		}
	}
	if _, err := Translate(a, a, original, append(images, "image")); err == nil {
		t.Fatal("accepted 11 references")
	}
}

func TestCatalog(t *testing.T) {
	list := Catalog()
	seen := map[[3]string]bool{}
	for _, m := range list {
		id := [3]string{m.Provider, m.Model, m.Route}
		if seen[id] || m.Key == "" || m.Label == "" || m.Route == "auto" || m.Version == "" {
			t.Fatalf("bad mapping: %+v", m)
		}
		seen[id] = true
		p, err := Translate(m, m, nil, modeInputs(m))
		if err != nil || m.RouteField != "" && p[m.RouteField] != m.Route {
			t.Fatalf("%+v: %v %v", m, p, err)
		}
	}
	original := list[0]
	list[0].Version = "unreviewed"
	if _, err := Translate(list[0], original, nil, nil); !errors.Is(err, ErrMapping) || Catalog()[0] != original {
		t.Fatal("catalog or version check compromised")
	}
}

func TestTranslate(t *testing.T) {
	cli := route("volcengine", "happywan", "cli")
	mm := route("minimax", "happywan", "subscription")
	ap := route("apimart", "happywan", "api")
	ref := route("apimart", "happywan-reference", "api")
	frames := route("apimart", "happywan-frames", "api")
	dash := route("dashscope", "happywan", "api")
	h3 := route("minimax", "MiniMax-H3-auto", "subscription")
	h3api := route("minimax", "MiniMax-H3", "api")
	h3ap := route("apimart", "MiniMax-H3", "api")
	sd := route("volcengine", "seedance-2.5-auto", "cli")
	ark := route("volcengine", "doubao-seedance-2-5-260628", "api")
	sdap := route("apimart", "seedance-2.5", "api")
	image := route("volcengine", "seedream-5.5-auto", "cli")
	imageArk := route("volcengine", "doubao-seedream-5-5-261028", "api")
	imageAp := route("apimart", "seedream-5-5", "api")
	voice := route("minimax", "speech-2.8-hd-auto", "subscription")
	api := route("minimax", "speech-2.8-hd", "api")
	type P = map[string]any
	im := []string{"image"}
	clip := []string{"video"}
	for _, tc := range []struct {
		name     string
		from, to Mapping
		p        P
		inputs   []string
		want     P
	}{
		{"audio omitted", cli, mm, P{"channel": "cli"}, nil, P{"input_mode": "reference", "access": "subscription", "resolution": "1080P"}},
		{"explicit sound", ap, mm, P{"audio": true}, nil, P{"generate_audio": true, "access": "subscription"}},
		{"explicit mute", mm, ap, P{"generate_audio": false}, nil, P{"audio": false, "resolution": "720P"}},
		{"frame output", cli, ref, P{"return_last_frame": true, "ratio": "4:3", "generate_audio": false}, im, P{"audio": false, "return_last_frame": true, "aspect_ratio": "4:3"}},
		{"frame output second channel", ref, dash, P{"return_last_frame": true}, im, P{"input_mode": "reference", "return_last_frame": true}},
		{"last frame role", frames, mm, P{"input_mode": "last_frame"}, im, P{"input_mode": "last_frame"}},
		{"edit lock", mm, cli, P{"input_mode": "edit"}, clip, P{"duration": -1, "resolution": "720p", "channel": "cli"}},
		{"raw audio", sd, ark, P{"channel": "auto", "generate_audio": false}, nil, P{"channel": "api", "generate_audio": false}},
		{"seedance alias", ark, sdap, P{"ratio": "9:16"}, nil, P{"size": "9:16"}},
		{"h3 alias", h3, h3ap, P{"input_mode": "reference", "reference_ratio": "1:1"}, im, P{"aspect_ratio": "1:1", "resolution": "768P"}},
		{"h3 apimart", h3ap, h3api, P{}, nil, P{"access": "api", "resolution": "2K"}},
		{"image defaults", image, imageArk, P{}, nil, P{"aspect_ratio": "1:1", "size": "1.5K", "channel": "api"}},
		{"pixel precision", image, imageAp, P{"size": "2K", "aspect_ratio": "1:1"}, nil, P{"size": "2048x2048", "resolution": "2K"}},
		{"layer", imageArk, imageArk, P{"layer_decomposition": true}, im, P{"layer_decomposition": true}},
		{"audio channels", voice, api, P{"channel": 2}, nil, P{"access": "api", "channel": 2, "voice_id": "Friendly_Person"}},
		{"voice default", api, voice, P{}, nil, P{"voice_id": "male-qn-qingse"}},
		{"explicit mute excludes cli", mm, cli, P{"generate_audio": false}, nil, nil},
		{"explicit sound excludes cli", mm, cli, P{"generate_audio": true}, nil, nil},
		{"null audio", ap, mm, P{"audio": nil}, nil, nil},
		{"alias conflict", ap, mm, P{"generate_audio": false, "audio": true}, nil, nil},
		{"frame output incompatible", ap, mm, P{"return_last_frame": true}, nil, nil},
		{"undeclared option", ap, mm, P{"unknown": true}, nil, nil},
		{"never remove moderation option", ap, mm, P{"nsfw_check": false}, nil, nil},
		{"no implicit frame role", frames, mm, P{}, im, nil},
		{"wrong apimart intent", mm, ap, P{"input_mode": "reference"}, im, nil},
		{"extension no clip", cli, mm, P{"input_mode": "extend"}, im, nil},
		{"edit duration", mm, cli, P{"duration": 2, "input_mode": "edit"}, clip, nil},
		{"automatic duration", ap, mm, P{"duration": -1}, nil, nil},
		{"fraction", ap, mm, P{"duration": 2.5}, nil, nil},
		{"happywan prime", mm, route("minimax", "happywan-prime", "subscription"), P{}, nil, nil},
		{"multimodal limit", ref, cli, P{}, slices.Repeat([]string{"image"}, 51), nil},
		{"no cli audio", ark, sd, P{"generate_audio": false}, nil, nil},
		{"no cli frame", ark, sd, P{"input_mode": "first_frame"}, im, nil},
		{"no implicit 4k downgrade", sdap, ark, P{"resolution": "4k"}, nil, nil},
		{"no implicit draft migration", sd, sdap, P{"draft": true}, nil, nil},
		{"h3 watermark", h3api, h3, P{"aigc_watermark": true}, nil, nil},
		{"h3 media limit", h3ap, h3, P{}, []string{"video", "video", "audio", "audio"}, nil},
		{"h3 draft cannot change accounts at finalization", h3, h3, P{"regeneration_draft": true}, nil, nil},
		{"h3 draft", h3, h3ap, P{"regeneration_draft": true}, nil, nil},
		{"image advanced", imageArk, image, P{"background": "transparent"}, nil, nil},
		{"image layers require one", imageArk, imageArk, P{"layer_decomposition": true}, nil, nil},
		{"audio bypass", api, voice, P{"channel": 1}, nil, nil},
		{"unsupported speech", api, voice, P{"format": "wav"}, nil, nil},
		{"speech quality", api, route("minimax", "speech-2.8-turbo", "api"), P{}, nil, nil},
		{"invalid input", mm, cli, P{}, []string{"text"}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			original := maps.Clone(tc.p)
			got, err := Translate(tc.from, tc.to, tc.p, tc.inputs)
			if !maps.Equal(original, tc.p) {
				t.Fatal("modified request")
			}
			if tc.want == nil {
				if err == nil || got != nil {
					t.Fatalf("accepted %+v", got)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			for k, v := range tc.want {
				if got[k] != v {
					t.Errorf("wanted %s=%v, got %v", k, v, got)
				}
			}
			if _, present := got["generate_audio"]; tc.name == "audio omitted" && present {
				t.Error("invented an audio selection")
			}
		})
	}
}

func TestQwen35AutomaticTextOnly(t *testing.T) {
	d, a := route("dashscope", "qwen-image-3.5", "api"), route("apimart", "qwen-image-3.5", "api")
	p := map[string]any{"size": "auto", "enable_thinking": true}
	got, err := Translate(d, a, p, nil)
	if err != nil || got["resolution"] != "1K" || got["size"] != "auto" || got["enable_thinking"] != true {
		t.Fatal(got, err)
	}
	if _, err = Translate(d, a, p, []string{"image"}); err == nil {
		t.Fatal("auto edit is provider-specific")
	}
}
