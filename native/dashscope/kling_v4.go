package dashscope

import (
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

const (
	KlingV4Omni  = "kling/kling-v4-omni-reference-video-generation"
	KlingV4Video = "kling/kling-v4-video-generation"
)

func IsKlingV4(model string) bool { return model == KlingV4Omni || model == KlingV4Video }

func klingV4Model(id, label string) aigc.Model {
	omni := id == KlingV4Omni
	m := aigc.Model{
		ID: id, Label: label, Capability: "video.generate", DefaultDisabled: true,
		UsageNote:  "固定生成有声视频，可指定首帧、中间帧或尾帧。",
		InputKinds: []string{"image"}, MaxInputs: 10,
		Prompt: &aigc.PromptSpec{Label: "视频描述", Required: omni, MaxLength: 26000, ReferenceSyntax: aigc.ReferenceKlingNumbered},
		Fields: map[string]aigc.Field{
			"resolution": enum("分辨率", "720P", "720P", "1080P", "4K"),
			"ratio":      enum("画面比例", "adaptive", "adaptive", "21:9", "16:9", "9:16", "1:1"),
			"duration":   integer("时长（秒）", 10, 3, 30, "duration"),
			"watermark":  boolean("输出带水印版本", false),
		},
		ReferenceMedia: map[string]aigc.ReferenceMediaLimits{"image": {
			MIMETypes: []string{"image/jpeg", "image/png"}, MaxBytes: 30_000_000,
			MinSidePixels: 300, MinAspectRatio: 0.4, MaxAspectRatio: 2.5,
		}},
		InputRoles: map[string]aigc.InputRole{
			"first_frame": {Kind: "image", Label: "首帧", Order: 12},
			"last_frame":  {Kind: "image", Label: "尾帧", Order: 13},
		},
	}
	for i := 1; i <= 10; i++ {
		m.InputRoles[fmt.Sprintf("middle_frame_%d", i)] = aigc.InputRole{Kind: "image", Label: fmt.Sprintf("中间帧 %d", i), Order: 13 + i}
	}
	if omni {
		m.UsageNote = "固定生成有声视频。输入视频和视频主体会影响计费时长。"
		m.InputKinds = append(m.InputKinds, "video")
		m.MaxInputs = 15
		m.ReferenceMedia["video"] = aigc.ReferenceMediaLimits{
			MIMETypes: []string{"video/mp4", "video/quicktime"}, MaxBytes: 300_000_000,
			MinDurationMS: 3000, MaxDurationMS: 30000, MaxTotalDurationMS: 30000,
			MinSidePixels: 700, MaxSidePixels: 4553, MaxPixels: 8294400, MinAspectRatio: 0.4, MaxAspectRatio: 2.5,
		}
		for i := 1; i <= 10; i++ {
			m.InputRoles[fmt.Sprintf("refer_%d", i)] = aigc.InputRole{Kind: "image", Label: fmt.Sprintf("参考图 %d", i), Order: i}
		}
		for i := 1; i <= 5; i++ {
			m.InputRoles[fmt.Sprintf("feature_%d", i)] = aigc.InputRole{Kind: "video", Label: fmt.Sprintf("特征参考视频 %d", i), Order: 24 + i}
		}
		m.InputRoles["base"] = aigc.InputRole{Kind: "video", Label: "待编辑视频", Order: 30}
		m.Fields["element_list"] = aigc.Field{Type: "array", Label: "官方主体", Items: &aigc.Field{Type: "object", Properties: map[string]aigc.Field{
			"element_id": {Type: "integer", Label: "主体 ID", Required: true, Minimum: ptr(101), Maximum: ptr(173)},
		}}}
		m.Fields["voice_list"] = aigc.Field{Type: "array", Label: "官方音色", Items: &aigc.Field{Type: "object", Properties: map[string]aigc.Field{
			"voice_id": {Type: "string", Label: "音色 ID", Required: true, MaxLength: 24},
		}}}
	}
	return m
}

var klingVoiceID = regexp.MustCompile(`^[0-9]{1,24}$`)

// The official Beijing subject library currently lists one video subject,
// Ling Xiaolan (173). Reject unknown IDs so admission can price their modality.
var klingSubjectID = map[int]bool{
	101: true, 103: true, 104: true, 105: true, 106: true, 107: true, 108: true, 109: true,
	111: true, 112: true, 113: true, 114: true, 115: true, 116: true, 117: true, 118: true, 119: true,
	120: true, 121: true, 122: true, 124: true, 125: true, 126: true, 127: true, 128: true, 129: true,
	130: true, 131: true, 133: true, 134: true, 135: true, 136: true, 137: true, 138: true, 139: true,
	140: true, 142: true, 143: true, 144: true, 145: true, 146: true, 147: true, 148: true, 149: true,
	150: true, 151: true, 152: true, 153: true, 155: true, 156: true, 157: true, 158: true, 159: true,
	160: true, 161: true, 162: true, 163: true, 164: true, 165: true, 166: true, 167: true, 168: true, 169: true,
	170: true, 171: true, 172: true, 173: true,
}

func KlingV4VideoSubjects(params map[string]any) int {
	items, _ := params["element_list"].([]any)
	count := 0
	for _, item := range items {
		entry, _ := item.(map[string]any)
		if fmt.Sprint(entry["element_id"]) == "173" {
			count++
		}
	}
	return count
}

func ValidateKlingV4Input(model aigc.Model, generation aigc.Generation, inputs []aigc.Input) error {
	if strings.TrimSpace(generation.Prompt) == "" && (model.ID == KlingV4Omni || len(inputs) == 0) {
		return errors.New("此可灵模式需要提示词")
	}
	english, other := 0, 0
	for _, r := range generation.Prompt {
		if r <= 127 {
			english++
		} else {
			other++
		}
	}
	if english*11000+other*26000 > 26000*11000 {
		return errors.New("可灵提示词超出中英文混合长度限制")
	}
	params, err := aigc.NormalizeParameters(model, generation.Parameters)
	if err != nil {
		return err
	}
	images, videos := 0, 0
	for _, input := range inputs {
		switch input.Kind {
		case "image":
			images++
		case "video":
			videos++
		}
	}
	elements, _ := params["element_list"].([]any)
	voices, _ := params["voice_list"].([]any)
	videoSubjects := KlingV4VideoSubjects(params)
	if images > 10 || videos+videoSubjects > 5 || len(elements) > 7 || videoSubjects > 3 || len(voices) > 3 ||
		len(inputs)+len(elements)+len(voices) > 15 {
		return errors.New("可灵参考素材、主体或音色数量超出模型限制")
	}
	seen := map[int]bool{}
	for _, item := range elements {
		id := int(item.(map[string]any)["element_id"].(float64))
		if !klingSubjectID[id] || seen[id] {
			return errors.New("请选择未重复的可灵官方主体 ID")
		}
		seen[id] = true
	}
	for _, item := range voices {
		if !klingVoiceID.MatchString(item.(map[string]any)["voice_id"].(string)) {
			return errors.New("可灵官方音色 ID 应为数字字符串")
		}
	}
	return nil
}

func KlingV4BoundReference(index int) string {
	return "https://asset.invalid/bailian/" + strconv.Itoa(index)
}

func KlingV4Request(model aigc.Model, generation aigc.Generation, inputs []aigc.Input, reference func(int, aigc.Input) (string, error)) (map[string]any, error) {
	params, err := aigc.NormalizeParameters(model, generation.Parameters)
	if err != nil {
		return nil, err
	}
	inputs, err = aigc.ResolveInputRoles(model, params, inputs)
	if err != nil {
		return nil, err
	}
	input := map[string]any{}
	if generation.Prompt != "" {
		input["prompt"] = model.Prompt.ProjectReferences(generation.Prompt)
	}
	for _, field := range []string{"element_list", "voice_list"} {
		if items, ok := params[field].([]any); ok && len(items) > 0 {
			input[field] = items
		}
	}
	if len(inputs) > 0 {
		media := make([]map[string]string, 0, len(inputs))
		for index, asset := range inputs {
			kind := strings.TrimRight(asset.Role, "_0123456789")
			url, err := reference(index, asset)
			if err != nil {
				return nil, err
			}
			media = append(media, map[string]string{"type": kind, "url": url})
		}
		input["media"] = media
	}
	parameters := map[string]any{
		"mode":     map[any]string{"720P": "std", "1080P": "pro", "4K": "4k"}[params["resolution"]],
		"duration": params["duration"], "watermark": params["watermark"],
	}
	if params["ratio"] != "adaptive" && (model.ID == KlingV4Omni || len(inputs) == 0) {
		parameters["aspect_ratio"] = params["ratio"]
	}
	return map[string]any{"model": generation.Model, "input": input, "parameters": parameters}, nil
}
