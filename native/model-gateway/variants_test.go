package gatewaycatalog

import (
	"reflect"
	"slices"
	"testing"
)

func TestStableTiers(t *testing.T) {
	keys := map[string]map[string]bool{}
	for _, m := range Catalog() {
		if keys[m.Key] == nil {
			keys[m.Key] = map[string]bool{}
		}
		keys[m.Key][m.Provider+"/"+m.Route] = true
	}
	t.Logf("catalog: %d tiers and isolated capabilities, %d mapping entries", len(keys), len(Catalog()))
	for _, key := range []string{"seedream-4.0", "seedream-4.5", "seedream-5.0-lite", "seedream-5.0-pro", "seedream-5.0-flash", "seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini", "seedance-2.5-flash", "MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed", "MiniMax-H3-Highspeed", "MiniMax-H3-Lite", "MiniMax-H3-Max", "music-3.0"} {
		if len(keys[key]) < 2 {
			t.Errorf("missing candidate tier %s", key)
		}
	}
	for _, id := range []string{"gemini-nano-banana-2.1", "gemini-3.1-flash-lite-image", "gemini-2.5-flash-image-preview", "gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview"} {
		if len(keys[id]) != 2 || !keys[id]["apimart/api-extended"] {
			t.Errorf("missing paid route for %s", id)
		}
	}
	for _, m := range Catalog() {
		if m.Key == "seedream-5.0-lite" && m.Provider == "jimeng" {
			t.Fatal("unverified Lite tier merged")
		}
		if _, err := Translate(m, m, map[string]any{"unknown_parameter": true}, modeInputs(m)); err == nil {
			t.Fatalf("unknown option accepted for %v", m)
		}
	}
}

func TestVariantBoundaries(t *testing.T) {
	type P = map[string]any
	images := func(n int) []string { return slices.Repeat([]string{"image"}, n) }
	ap := func(model string) Mapping { return route("apimart", model, "api") }
	dash := func(model string) Mapping { return route("dashscope", model, "api") }
	ark := func(model string) Mapping { return route("volcengine-ark", model, "api") }
	cli := func(model string) Mapping { return route("jimeng", model, "cli") }
	api := func(model string) Mapping { return route("minimax-api", model, "api") }
	design := func(model string) Mapping { return route("minimax-design", model, "subscription") }
	pro, fast, mini, flash := "doubao-seedream-5-0-pro-260628", "doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-mini-260615", "doubao-seedance-2-5-flash-261115"
	s40, s45, lite := "doubao-seedream-4-0-250828", "doubao-seedream-4-5-251128", "doubao-seedream-5-0-260128"
	h3, max, h3i, h3iap := "MiniMax-H3", "MiniMax-H3-Max", "MiniMax-H3-Image", "minimax-h3-image"
	q, wan, wanPro, wanVideo := "qwen-image-3.0", "wan2.7-image", "wan2.7-image-pro", "wan3.0-video"
	k3, k4, k4ref := "kling-v3-omni-video", "kling/kling-v4-video-generation", "kling/kling-v4-omni-reference-video-generation"
	ext := route("apimart", "gemini-3-pro-image-preview", "api-extended")
	official := route("apimart", "gemini-3-pro-image-preview-official", "api-official")
	cases := []struct {
		name     string
		from, to Mapping
		p        P
		input    []string
		want     P
	}{
		{"legacy image default", route("volcengine", "seedream-5.5-auto", "cli"), ark("doubao-seedream-5-5-261028"), P{"channel": "auto"}, nil, P{"channel": "api", "size": "1.5K", "aspect_ratio": "1:1"}},
		{"legacy API", route("minimax", h3, "api"), api(h3), P{"access": "api"}, nil, P{"access": "api"}},
		{"subscription draft", api(h3), design(h3), P{"regeneration_draft": true}, nil, nil},
		{"API draft", design(h3), api(h3), P{"regeneration_draft": true}, nil, P{"regeneration_draft": true}},
		{"subscription draft off", api(h3), design(h3), P{"regeneration_draft": false}, nil, P{"access": "subscription"}},
		{"cross capability seed audio", design("seed-audio-1.0"), ark("seed-audio-1.0"), nil, nil, nil},
		{"task binding", design(h3), api(h3), P{"sourceJob": "original"}, nil, nil},
		{"automatic lite isolated", cli(lite), ark(lite), nil, nil, nil},
		{"classic low", cli(s40), ap("seedream-4-0"), P{"size": "1K", "aspect_ratio": "1:1"}, nil, P{"size": "1024x1024", "resolution": "1K"}},
		{"classic unsupported", ap("seedream-4-5"), ark(s45), P{"resolution": "1K"}, nil, nil},
		{"classic large", ark(s45), ap("seedream-4-5"), P{"size": "4K", "aspect_ratio": "1:1"}, images(10), P{"size": "4096x4096"}},
		{"classic count", ap("seedream-4-0"), cli(s40), P{"n": 2}, nil, nil},
		{"classic max ref", cli(s45), ark(s45), P{}, images(14), P{"channel": "api"}},
		{"classic too many", cli(s45), ap("seedream-4-5"), P{}, images(11), nil},
		{"classic group", ark(s45), cli(s45), P{"sequential_image_generation": "auto"}, nil, nil},
		{"lite max", ark(lite), ap("seedream-5-0-lite"), P{"size": "3K"}, nil, P{"resolution": "3K"}},
		{"lite excessive", ark(lite), ap("seedream-5-0-lite"), P{"size": "4K"}, nil, nil},
		{"pro explicit defaults", ap("seedream-5-0-pro"), ark(pro), P{}, nil, P{"size": "1K", "background": "opaque", "output_format": "jpeg"}},
		{"pro layer", cli(pro), ark(pro), P{"layer_decomposition": true}, images(1), P{"layer_decomposition": true}},
		{"pro channel limit", ark(pro), cli(pro), P{"layer_decomposition": true}, images(1), nil},
		{"flash versus pro", ap("seedream-5-0-flash"), ark(pro), nil, nil, nil},
		{"fast max", cli(fast), ap("seedance-2.0-fast"), P{"duration": 15}, images(9), P{"size": "adaptive"}},
		{"fast low", ap("seedance-2.0-fast"), ark(fast), P{"duration": 4}, nil, P{"ratio": "16:9"}},
		{"fast quality", ap("seedance-2.0-fast"), ark(fast), P{"resolution": "1080p"}, nil, nil},
		{"mini max", ark(mini), ap("seedance-2.0-mini"), P{"duration": 15}, nil, P{"duration": 15}},
		{"mini max plus one", ark(mini), ap("seedance-2.0-mini"), P{"duration": 16}, nil, nil},
		{"mini low", ark(mini), ap("seedance-2.0-mini"), P{"duration": 3}, nil, nil},
		{"mini audio role", ark(mini), ap("seedance-2.0-mini"), P{"input_mode": "reference"}, []string{"audio"}, nil},
		{"mini frames", ark(mini), ap("seedance-2.0-mini-frames"), P{"input_mode": "first_last_frame"}, images(2), P{"resolution": "720p"}},
		{"mini frame unsupported", ark(mini), cli(mini), P{"input_mode": "first_last_frame"}, images(2), nil},
		{"flash edit", ark(flash), ap("seedance-2-5-flash-edit"), P{"input_mode": "edit", "duration": -1}, []string{"video"}, P{"resolution": "720p"}},
		{"flash extend", ap("seedance-2-5-flash-extend"), ark(flash), P{"duration": 30}, []string{"video"}, P{"input_mode": "extend"}},
		{"flash forbidden reference", ark(flash), ap("seedance-2-5-flash"), P{}, images(11), nil},
		{"flash draft", ark(flash), cli(flash), P{"draft": true}, nil, nil},
		{"flash audio false", ark(flash), cli(flash), P{"generate_audio": false}, nil, nil},
		{"image optimizer inverse", api(h3i), ap(h3iap), P{"area": "1K", "disable_prompt_enhanced": true}, images(16), P{"resolution": "1K", "prompt_optimizer": false}},
		{"image output", ap(h3iap), api(h3i), P{"prompt_optimizer": false, "output_format": "png", "n": 10}, nil, P{"disable_prompt_enhanced": true, "n": 10}},
		{"image subscription count", api(h3i), design(h3i), P{"n": 2}, nil, nil},
		{"image subscription format", api(h3i), design(h3i), P{"output_format": "jpeg"}, nil, nil},
		{"max quality", design(max), ap(max), P{"resolution": "480P", "duration": 5}, nil, P{"duration": 5, "resolution": "480P"}},
		{"max duration", api(max), design(max), P{"duration": 15}, images(9), P{"input_mode": "reference_image"}},
		{"max low", api(max), design(max), P{"duration": 4}, nil, nil},
		{"max extra quality", ap(max), design(max), P{"resolution": "1080P"}, nil, nil},
		{"max prompt strategy", design(max), ap(max), P{"prompt_expansion_mode": "quality"}, nil, nil},
		{"lite highspeed", api("MiniMax-H3-Lite"), design("MiniMax-H3-Highspeed"), P{}, nil, nil},
		{"music instrumental", api("music-3.0"), design("music-3.0"), nil, nil, P{"is_instrumental": true}},
		{"music with lyrics", design("music-3.0"), api("music-3.0"), P{"lyrics": "fixture", "lyrics_optimizer": false}, nil, P{"lyrics": "fixture", "is_instrumental": false, "lyrics_optimizer": false}},
		{"music advanced", api("music-3.0"), design("music-3.0"), P{"sample_rate": 44100}, nil, nil},
		{"Qwen from API", ap(q), dash(q), P{"n": 6}, images(3), P{"size": "1024*1024", "prompt_extend": false}},
		{"Qwen to API", dash(q), ap(q), P{"size": "2048*2048"}, nil, P{"size": "1:1", "resolution": "2K", "prompt_extend": true, "prompt_extend_mode": "direct"}},
		{"Qwen unspecified pixel", dash(q), ap(q), nil, nil, nil},
		{"Qwen non-square", ap(q), dash(q), P{"size": "16:9"}, nil, nil},
		{"Qwen max n", ap(q), dash(q), P{"n": 7}, nil, nil},
		{"Qwen max ref", ap(q), dash(q), P{}, images(4), nil},
		{"Qwen no agent edit", ap(q), dash(q), P{"prompt_extend": true, "prompt_extend_mode": "agent"}, images(1), nil},
		{"Wan nine", ap(wan), dash(wan), P{"resolution": "1K"}, images(9), P{"size": "1K"}},
		{"Wan ten", ap(wan), dash(wan), P{}, images(10), nil},
		{"Wan palette", ap(wan), dash(wan), P{"color_palette": []any{}}, nil, nil},
		{"Wan 4K", dash(wanPro), ap(wanPro), P{"size": "4K"}, nil, P{"resolution": "4K"}},
		{"Wan 4K reference", dash(wanPro), ap(wanPro), P{"size": "4K"}, images(1), nil},
		{"Wan group", ap(wan), dash(wan), P{"n": 12, "enable_sequential": true}, nil, P{"n": 12}},
		{"Wan singles", ap(wan), dash(wan), P{"n": 5}, nil, nil},
		{"Wan mute", design(wanVideo), ap(wanVideo), P{"generate_audio": false, "duration": 2}, nil, P{"audio": false, "resolution": "1080P", "size": "16:9"}},
		{"Wan duration", dash(wanVideo), design(wanVideo), P{"duration": 30}, nil, P{"resolution": "720P", "input_mode": "text"}},
		{"Wan first", design(wanVideo), ap(wanVideo + "-frames"), P{"input_mode": "first_frame"}, images(1), P{"resolution": "1080P"}},
		{"Wan automatic", ap(wanVideo), dash(wanVideo), P{"duration": -1}, nil, nil},
		{"Wan no video", ap(wanVideo), dash(wanVideo), P{}, []string{"video"}, nil},
		{"Kling sound", design(k3), ap("kling-v3-omni"), P{"sound": "on", "duration": 15}, images(7), P{"mode": "pro", "audio": true}},
		{"Kling off", ap("kling-v3-omni"), design(k3), P{"audio": false, "duration": 3}, nil, P{"sound": "off", "mode": "std"}},
		{"Kling preserve origin", ap("kling-v3-omni"), design(k3), P{"keep_original_sound": true}, nil, nil},
		{"Kling 4 duration", ap("kling-v4"), dash(k4), P{}, nil, P{"duration": 5, "resolution": "720P"}},
		{"Kling 4 reverse", dash(k4), ap("kling-v4"), P{"ratio": "9:16"}, nil, P{"duration": 10, "aspect_ratio": "9:16"}},
		{"Kling 4 adaptive", dash(k4), ap("kling-v4"), P{}, nil, nil},
		{"Kling 4 subject", dash(k4ref), ap("kling-v4-reference"), P{"voice_list": []any{}}, images(1), nil},
		{"Kling 4 cannot change sound", ap("kling-v4-reference"), dash(k4ref), P{"audio_setting": "origin"}, images(1), nil},
		{"Kling preview", cli("kling-4.5-preview"), ap("kling-v4.5-preview"), P{"resolution": "480p", "duration": 45}, nil, P{"resolution": "480p"}},
		{"Kling preview draft isolated", cli("kling-4.5-preview"), ap("kling-v4.5-preview"), P{"draft": true}, nil, nil},
		{"Gemini direct", official, ext, P{"n": 1}, nil, P{"official_fallback": false}},
		{"Gemini multi", official, ext, P{"n": 2}, nil, nil},
		{"Gemini fallback", ext, official, P{"official_fallback": true}, nil, nil},
		{"Gemini uncertain", design("nano_banana_2"), official, P{}, nil, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Translate(tc.from, tc.to, tc.p, tc.input)
			if tc.want == nil {
				if err == nil || got != nil {
					t.Fatalf("should have refused: %+v", got)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			for k, v := range tc.want {
				if !reflect.DeepEqual(got[k], v) {
					t.Errorf("wanted %s=%v, got %v", k, v, got)
				}
			}
			if tc.to.RouteField != "" && got[tc.to.RouteField] != tc.to.Route {
				t.Fatal("missing physical route")
			}
			if tc.to.Provider == "minimax-design" && tc.to.Model == h3 {
				if _, present := got["regeneration_draft"]; present {
					t.Error("API-only field on Design")
				}
			}
		})
	}
}
