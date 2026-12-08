package dashscope

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestHappyWanRequestModes(t *testing.T) {
	p := New()
	if err := p.Manifest().Validate(); err != nil {
		t.Fatal(err)
	}
	for _, model := range p.Manifest().Models {
		if !IsHappyWan(model.ID) {
			continue
		}
		for _, tc := range []struct {
			mode, prompt, task string
			inputs, expected   []string
			duration           int
			valid              bool
		}{
			{"auto", "生成视频", "auto", nil, nil, 45, true},
			{"first_frame", "", "auto", []string{"image"}, []string{"first_frame"}, 2, true},
			{"last_frame", "", "auto", []string{"image"}, []string{"last_frame"}, 2, true},
			{"first_last_frame", "", "auto", []string{"image", "image"}, []string{"first_frame", "last_frame"}, 3, true},
			{"reference", "{{Image 1}} {{Video 1}} {{Audio 1}}", "reference", []string{"image", "video", "audio"}, []string{"reference_image", "reference_video", "reference_audio"}, 6, true},
			{"edit", "编辑视频", "edit", []string{"video", "audio"}, []string{"reference_video", "reference_audio"}, -1, true},
			{"extend", "向后延长", "extend", []string{"video"}, []string{"reference_video"}, -1, true},
			{"auto", "", "", nil, nil, 5, false},
			{"auto", "生成视频", "", nil, nil, 1, false},
			{"first_last_frame", "生成视频", "", []string{"image", "audio"}, nil, 5, false},
			{"extend", "延长", "", []string{"video", "image"}, nil, 5, false},
			{"edit", "", "", []string{"video"}, nil, -1, false},
		} {
			t.Run(model.ID+"/"+tc.mode, func(t *testing.T) {
				params := map[string]any{"input_mode": tc.mode, "duration": tc.duration, "return_last_frame": true}
				generation := aigc.Generation{Provider: "dashscope", Model: model.ID, Capability: model.Capability, Prompt: tc.prompt, Parameters: params}
				payload, _ := json.Marshal(generation)
				req := aigc.Request{Payload: payload}
				for _, kind := range tc.inputs {
					req.Inputs = append(req.Inputs, aigc.Input{Kind: kind})
				}
				if err := p.Validate(t.Context(), req); (err == nil) != tc.valid {
					t.Fatalf("valid=%v, got %v", tc.valid, err)
				}
				if !tc.valid {
					return
				}
				body, err := HappyWanRequest(model, generation, req.Inputs, func(index int, _ aigc.Input) (string, error) {
					return HappyWanBoundReference(index), nil
				})
				if err != nil {
					t.Fatal(err)
				}
				input := body["input"].(map[string]any)
				parameters := body["parameters"].(map[string]any)
				number, _ := json.Marshal(parameters["duration"])
				if parameters["input_mode"] != nil || parameters["reference_task_type"] != tc.task ||
					string(number) != fmt.Sprint(tc.duration) || parameters["return_last_frame"] != true {
					t.Fatal(parameters)
				}
				var kinds []string
				if media, ok := input["media"].([]map[string]string); ok {
					for i, item := range media {
						if item["url"] != HappyWanBoundReference(i) {
							t.Fatal(item)
						}
						kinds = append(kinds, item["type"])
					}
				}
				if !reflect.DeepEqual(kinds, tc.expected) || (tc.mode == "reference" && input["prompt"] != "图1 视频1 音频1") {
					t.Fatal(input)
				}
			})
		}
	}
}
