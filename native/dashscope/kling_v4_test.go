package dashscope

import (
	"encoding/json"
	"slices"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestKlingV4RequestAndMediaRoles(t *testing.T) {
	t.Setenv("DASHSCOPE_REGION", "cn-beijing")
	mixed := []aigc.Input{{Kind: "image", Role: "last_frame"}, {Kind: "image", Role: "middle_frame_2"},
		{Kind: "video", Role: "base"}, {Kind: "video", Role: "feature_3"}, {Kind: "image", Role: "refer_2"}}
	for _, tc := range []struct {
		name, id, prompt string
		inputs           []aigc.Input
		params           map[string]any
		types            []string
		ok               bool
	}{
		{"text", KlingV4Video, "城市夜景", nil, map[string]any{"resolution": "4K", "ratio": "21:9"}, nil, true},
		{"tail only", KlingV4Video, "", mixed[:1], nil, []string{"last_frame"}, true},
		{"mixed", KlingV4Omni, "{{Image 1}} {{Video 1}} <<<element_1>>> <<<voice_1>>>", mixed,
			map[string]any{"element_list": []any{map[string]any{"element_id": 173}}, "voice_list": []any{map[string]any{"voice_id": "829824295735410756"}}},
			[]string{"last_frame", "middle_frame", "base", "feature", "refer"}, true},
		{"requires prompt", KlingV4Omni, "", mixed, nil, nil, false},
		{"standard rejects video", KlingV4Video, "改写镜头", mixed, nil, nil, false},
		{"unknown subject", KlingV4Omni, "环境参考", nil, map[string]any{"element_list": []any{map[string]any{"element_id": 154}}}, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := New()
			if err := p.Manifest().Validate(); err != nil {
				t.Fatal(err)
			}
			m := klingV4Model(tc.id, tc.id)
			generation := aigc.Generation{Provider: "dashscope", Model: tc.id, Capability: "video.generate", Prompt: tc.prompt, Parameters: tc.params}
			payload, _ := json.Marshal(generation)
			err := p.Validate(t.Context(), aigc.Request{Payload: payload, Inputs: tc.inputs})
			if (err == nil) != tc.ok {
				t.Fatalf("expected validation=%v, got %v", tc.ok, err)
			}
			if !tc.ok {
				return
			}
			body, err := KlingV4Request(m, generation, tc.inputs, func(index int, _ aigc.Input) (string, error) {
				return KlingV4BoundReference(index), nil
			})
			if err != nil {
				t.Fatal(err)
			}
			input := body["input"].(map[string]any)
			var got []string
			media, _ := input["media"].([]map[string]string)
			for i, item := range media {
				if item["url"] != KlingV4BoundReference(i) {
					t.Fatal(item)
				}
				got = append(got, item["type"])
			}
			params := body["parameters"].(map[string]any)
			if !slices.Equal(got, tc.types) ||
				tc.name == "text" && (params["mode"] != "4k" || params["aspect_ratio"] != "21:9") ||
				tc.name == "mixed" && input["prompt"] != "<<<image_1>>> <<<video_1>>> <<<element_1>>> <<<voice_1>>>" {
				t.Fatal(body)
			}
		})
	}
}
