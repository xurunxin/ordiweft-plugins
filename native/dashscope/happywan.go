package dashscope

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func IsHappyWan(model string) bool {
	return model == "happywan" || model == "happywan-prime"
}

func ValidateHappyWanInput(g aigc.Generation, inputs []aigc.Input) error {
	if strings.TrimSpace(g.Prompt) == "" {
		if g.Parameters["input_mode"] == "edit" || g.Parameters["input_mode"] == "extend" {
			return errors.New("HappyWan 编辑和延长需要文本指令")
		}
		if len(inputs) == 0 {
			return errors.New("HappyWan 需要文本提示词或参考素材")
		}
	}
	if g.Parameters["input_mode"] == "reference" && len(inputs) == 0 {
		return errors.New("HappyWan 全能参考需要至少一项参考素材")
	}
	return nil
}

func happyWanModel(id, label string) aigc.Model {
	images := aigc.InputRange{Max: 50}
	videos := aigc.InputRange{Max: 10}
	audios := aigc.InputRange{Max: 10}
	oneImage := aigc.InputRange{Min: 1, Max: 1}
	requiredVideo := aigc.InputRange{Min: 1, Max: 10}
	mode := enum("生成模式", "auto", "auto", "first_frame", "last_frame", "first_last_frame", "reference", "edit", "extend")
	mode.OptionLabels = map[string]string{
		"auto": "自动 / 文生视频", "first_frame": "首帧", "last_frame": "尾帧", "first_last_frame": "首尾帧",
		"reference": "全能参考", "edit": "视频编辑", "extend": "视频延长",
	}
	mode.InputModes = map[string]aigc.InputMode{
		"auto":             {Intent: "reference", Images: images, Videos: videos, Audios: audios},
		"first_frame":      {Intent: "first_frame", Images: oneImage},
		"last_frame":       {Intent: "first_frame", Images: oneImage},
		"first_last_frame": {Intent: "first_last_frame", Images: aigc.InputRange{Min: 2, Max: 2}},
		"reference":        {Intent: "reference", Images: images, Videos: videos, Audios: audios},
		"edit":             {Intent: "edit", Images: images, Videos: requiredVideo, Audios: audios},
		"extend":           {Intent: "extend", Videos: requiredVideo},
	}
	ratio := enum("画面比例", "adaptive", "adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16")
	ratio.VisibleWhenAny = []map[string]any{{"input_mode": "auto"}, {"input_mode": "reference"}}
	duration := integer("时长（秒，-1 为智能时长）", 5, -1, 45, "duration")
	duration.Enum = []any{-1}
	for seconds := 2; seconds <= 45; seconds++ {
		duration.Enum = append(duration.Enum, seconds)
	}
	duration.VisibleWhenAny = []map[string]any{
		{"input_mode": "auto"}, {"input_mode": "reference"}, {"input_mode": "first_frame"},
		{"input_mode": "last_frame"}, {"input_mode": "first_last_frame"}, {"input_mode": "extend"},
	}
	return aigc.Model{
		ID: id, Label: label, Capability: "video.generate", DefaultDisabled: true,
		UsageNote:  "参考视频与生成视频分别按秒计费。智能时长按最多 45 秒预估。",
		InputKinds: []string{"image", "video", "audio"}, MaxInputs: 70,
		Prompt: &aigc.PromptSpec{Label: "视频描述 / 编辑指令", MaxLength: 25000, ReferenceSyntax: aigc.ReferenceChineseShortNumbered},
		Fields: map[string]aigc.Field{
			"input_mode": mode, "resolution": enum("分辨率", "720P", "480P", "720P", "1080P"),
			"ratio": ratio, "duration": duration, "audio": boolean("生成声音", true),
			"return_last_frame": boolean("返回尾帧", false),
			"output_format":     enum("输出格式", "mp4", "mp4", "mov"), "watermark": boolean("添加水印", false),
		},
		ReferenceMedia: map[string]aigc.ReferenceMediaLimits{
			"image": {
				MIMETypes: []string{"image/jpeg", "image/png", "image/bmp", "image/webp", "image/heic", "image/heif", "image/tiff", "image/gif"},
				MaxBytes:  30_000_000, MinSidePixels: 240, MaxSidePixels: 8000, MaxAspectRatio: 8,
			},
			"video": {
				MIMETypes: []string{"video/mp4", "video/quicktime"}, MaxBytes: 200_000_000,
				MinSidePixels: 240, MaxSidePixels: 4096, MaxAspectRatio: 8,
				MinDurationMS: 2000, MaxDurationMS: 45000, MaxTotalDurationMS: 45000,
			},
			"audio": {
				MIMETypes: []string{"audio/wav", "audio/wave", "audio/x-wav", "audio/mpeg"}, MaxBytes: 15_000_000,
				MinDurationMS: 2000, MaxDurationMS: 45000, MaxTotalDurationMS: 45000,
			},
		},
		OutputKinds: []string{"video", "image"},
		OutputCount: []aigc.OutputCountRule{{When: map[string]any{"return_last_frame": true}, Maximum: 2}},
	}
}

// HappyWanBoundReference is a placeholder for the numbered, admitted asset.
// The host replaces it with its own temporary OSS URL after validating the request.
func HappyWanBoundReference(index int) string {
	return "oss://ordiweft-bound-reference/" + strconv.Itoa(index)
}

func HappyWanRequest(model aigc.Model, g aigc.Generation, inputs []aigc.Input, reference func(int, aigc.Input) (string, error)) (map[string]any, error) {
	params, err := aigc.NormalizeParameters(model, g.Parameters)
	if err != nil {
		return nil, err
	}
	mode, _ := params["input_mode"].(string)
	if mode == "edit" {
		params["duration"] = -1
	}
	if _, ok := params["ratio"]; !ok {
		params["ratio"] = "adaptive"
	}
	taskType := "auto"
	switch mode {
	case "reference", "edit", "extend":
		taskType = mode
	}
	delete(params, "input_mode")
	params["reference_task_type"] = taskType
	input := map[string]any{}
	if g.Prompt != "" {
		input["prompt"] = model.Prompt.ProjectReferences(g.Prompt)
	}
	var media []map[string]string
	for index, asset := range inputs {
		kind := "reference_" + asset.Kind
		switch mode {
		case "first_frame":
			kind = "first_frame"
		case "last_frame":
			kind = "last_frame"
		case "first_last_frame":
			kind = "first_frame"
			if index == 1 {
				kind = "last_frame"
			}
		}
		value, err := reference(index, asset)
		if err != nil {
			return nil, err
		}
		media = append(media, map[string]string{"type": kind, "url": value})
	}
	if len(media) > 0 {
		input["media"] = media
	}
	return map[string]any{"model": g.Model, "input": input, "parameters": params}, nil
}

func (p *Plugin) happyWanRequest(ctx context.Context, g aigc.Generation, r aigc.Request) (map[string]any, error) {
	return HappyWanRequest(happyWanModel(g.Model, g.Model), g, r.Inputs, func(index int, input aigc.Input) (string, error) {
		if p.managed != nil {
			return HappyWanBoundReference(index), nil
		}
		if len(input.Data) == 0 {
			return "", errors.New("HappyWan 参考素材需要已授权的原文件")
		}
		return p.UploadHappyWanReference(ctx, r.Secrets, g.Model, http.DetectContentType(input.Data), input.Data)
	})
}
