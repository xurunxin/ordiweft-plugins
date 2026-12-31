// SPDX-License-Identifier: Apache-2.0
package main

import (
	"errors"
	"fmt"
	"math"
	"net"
	"net/url"
	"strconv"
	"strings"
)

func normalizeModelOptions(spec modelSpec, body map[string]any, files []attachment) error {
	var images, videos int
	var hasMask, hasMarkup bool
	for _, file := range files {
		switch file.ref.Role {
		case "mask":
			hasMask = true
		case "markup":
			hasMarkup = true
		default:
			switch file.ref.Kind {
			case "image":
				images++
			case "video":
				videos++
			}
		}
	}

	switch spec.Upstream {
	case "gemini-nano-banana-3", "nano-banana-3-ext":
		return normalizeNano3(body, files, images, videos, hasMask, spec.Upstream == "nano-banana-3-ext")
	case "gpt-image-2.6-ext", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
		return normalizeGPTImageOptions(spec.Upstream, body, images, hasMask, hasMarkup)
	case "qwen-image-3.5":
		if body["consistent_edit"] == true && (images == 0 || body["force_rgba"] == true) {
			return errors.New("持续编辑需要参考图，且不能同时开启透明背景")
		}
		for _, file := range files {
			if len(file.input.Data) > 10_000_000 {
				return errors.New("Qwen Image 3.5 单张参考图不能超过 10 MB")
			}
		}
	case "flux-3.1-image":
		if (hasMask || body["aspect_ratio"] == "match_first_image") && images == 0 || hasMask && images > 9 {
			return errors.New("FLUX 蒙版需要 1–9 张参考图，跟随首图比例时需要参考图")
		}
	case "hy-image-v3.5":
		switch body["generation_mode"] {
		case "auto":
			delete(body, "generation_mode")
		case "single_local_edit", "single_non_local_edit":
			if images == 0 {
				return errors.New("HY 图像编辑需要参考图")
			}
		case "single_realistic", "single_non_realistic":
			if images > 0 {
				return errors.New("HY 写实和非写实单图模式不支持参考图")
			}
		case "transparent_normal", "transparent_local_edit":
			if body["output_format"] != "png" {
				return errors.New("透明图必须使用 PNG")
			}
		}
	case "Bach-1.0-Pro-Ads", "Bach-1.0-Pro-Film":
		duration, _ := body["duration"].(float64)
		if len(files) > 18 || duration <= 16 && (images > 9 || len(files) > 12) {
			return errors.New("Bach 素材超限，16 秒以内最多 9 张图、12 项素材，超过 16 秒最多 18 项素材")
		}
	case "acemusic", "seed-audio-1.5", "qwen-audio-4-tts", "qwen-audio-4-asr":
		return normalizeAudioOptions(spec, body, files, images)
	case "qwen-image-3.0", "qwen-image-3.0-pro":
		if body["prompt_extend_mode"] == "agent" && images > 0 {
			return errors.New("Qwen Image 智能改写仅支持文生图")
		}
	case "wan2.7-image", "wan2.7-image-pro":
		return normalizeWanImageOptions(spec.Upstream, body, images)
	case "MiniMax-H3-Context-IR":
		if len(files) == 0 && body["aspect_ratio"] == "adaptive" {
			return errors.New("MiniMax H3 Context-IR text mode requires a fixed aspect ratio")
		}
	case "seedream-5-5":
		if body["layer_decomposition"] == true {
			if images != 1 {
				return errors.New("Seedream 图层拆分需要恰好一张参考图")
			}
			if size, _ := body["size"].(string); size != "" && size != "auto" && size != "1K" && size != "1.5K" && size != "2K" {
				return errors.New("Seedream 图层拆分尺寸只能选择 1K、1.5K、2K 或 auto")
			}
		} else if body["prompt"] == nil {
			return errors.New("Seedream 图片生成需要提示词")
		}
		if body["background"] == "transparent" && body["output_format"] != "png" {
			return errors.New("Seedream 透明背景需要 PNG 格式")
		}
	case "grok-imagine-image-2.0":
		if images > 0 {
			delete(body, "quality")
		}
	case "grok-imagine-image", "grok-imagine-image-quality":
		body["aspect_ratio"] = body["size"]
		delete(body, "size")
	case "midjourney":
		return normalizeMidjourneyOptions(body, images)
	case "seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini", "seedance-2.5", "seedance-2-5-flash", "seedance-2-6", "seedance-2-6-flash":
		if body["web_search"] == true {
			body["tools"] = []map[string]string{{"type": "web_search"}}
		}
		delete(body, "web_search")
	case "wan2.6-i2v":
		delete(body, "audio")
	case "wan2.7-r2v":
		return normalizeWanReferenceOptions(body, files, images, videos)
	case "wan2.7-videoedit":
		return normalizeWanEditOptions(body)
	case "grok-imagine-video":
		if spec.Model.ID == "grok-imagine-video-edit" {
			delete(body, "resolution")
		}
	case "veo3.1-fast-official", "veo3.1-quality-official":
		if images == 0 {
			delete(body, "resize_mode")
		}
	case "skyreels-v4-fast", "skyreels-v4-std":
		return validateSkyReelsFrameTimes(body, files)
	case "wan3.0-video", "wan3.0-video-prime":
		return normalizeWanVideoOptions(spec.Model.ID, body, len(files))
	case "happyhorse-1.1":
		if len(files) == 0 && body["prompt"] == nil {
			return errors.New("HappyHorse 1.1 文生视频需要提示词")
		}
		if spec.Model.ID == "happyhorse-1.1-frames" {
			delete(body, "size")
		}
	case "apimart-zoe":
		if spec.Model.TaskContinuation == nil && len(files) == 0 && body["prompt"] == nil {
			return errors.New("Zoe 文生视频需要提示词")
		}
	case "kling-v3", "kling-v3-omni":
		return normalizeKlingOptions(spec.Upstream, body, images)
	case "kling-v4", "kling-v4-flash":
		if strings.HasSuffix(spec.Model.ID, "-reference") && videos == 0 && body["audio_setting"] != nil {
			return errors.New("可灵 V4 原声设置需要连接一段参考视频")
		}
	case "muse-video-2-ext":
		remaining := 11 << 20
		for _, file := range files {
			remaining -= len(file.input.Data)
			if remaining < 0 {
				return errors.New("Muse Video 参考图合计不能超过 11 MiB")
			}
		}
	case "happywan", "happywan-prime":
		if spec.Model.ID != spec.Upstream && len(files) == 0 {
			return errors.New("当前 HappyWan 模式需要连接素材")
		}
	case "pixverse-v7":
		if spec.Model.ID == "pixverse-v7-reference" {
			if len(files) == 0 {
				return errors.New("PixVerse Fusion 需要连接参考素材")
			}
			if images+videos > 0 && body["prompt"] == nil {
				return errors.New("PixVerse 图像或视频参考需要提示词")
			}
			if images+videos == 0 && body["aspect_ratio"] == "auto" {
				return errors.New("PixVerse 纯音频参考需要固定画幅")
			}
		}
	case "pixverse-v6":
		if images == 2 && body["generate_multi_clip_switch"] == true {
			return errors.New("PixVerse 连续多片段仅支持文生视频和单图生视频")
		}
	}
	return nil
}

func normalizeGPTImageOptions(upstream string, body map[string]any, images int, mask, markup bool) error {
	format := body["output_format"]
	if mask && markup || markup && images == 0 {
		return errors.New("GPT Image 标注层需要底图，且不能与蒙版同时使用")
	}
	if format != "gif" && format != "svg" {
		return nil
	}
	if upstream == "gpt-image-2.6-ext" && images > 0 {
		return errors.New("GPT Image 2.6 Ext 的 GIF 和 SVG 仅支持文生图")
	}
	if mask || markup {
		return errors.New("GPT Image 的 GIF 和 SVG 不接受蒙版或标注层")
	}
	if format == "svg" {
		if body["n"] != float64(1) {
			return errors.New("GPT Image SVG 每次只能输出一张")
		}
		if svg, ok := body["svg"].(map[string]any); ok {
			if name, _ := svg["model"].(string); strings.TrimSpace(name) == "" {
				return errors.New("请选择 SVG 编写模型")
			}
		}
		return nil
	}
	if upstream == "gpt-image-2.6-ext" {
		if body["size"] != nil && body["size"] != "auto" {
			return errors.New("GPT Image 2.6 Ext GIF 的尺寸必须为 auto")
		}
	} else if size, _ := body["size"].(string); strings.Contains(size, ":") {
		return errors.New("GPT Image GIF 尺寸使用像素值或 auto")
	}
	return nil
}

func normalizeWanImageOptions(upstream string, body map[string]any, imageCount int) error {
	sequential := body["enable_sequential"] == true
	count, _ := body["n"].(float64)
	if !sequential && count > 4 {
		return errors.New("Wan 2.7 非组图模式最多生成 4 张")
	}
	allow4K := upstream == "wan2.7-image-pro" && imageCount == 0 && !sequential
	size, _ := body["size"].(string)
	if !allow4K && (strings.EqualFold(size, "4K") || body["resolution"] == "4K") {
		return errors.New("Wan 2.7 的 4K 仅支持 Pro 文生单图模式")
	}
	if imageCount > 0 {
		delete(body, "thinking_mode")
	}
	if raw, ok := body["bbox_list"].([]any); ok {
		if len(raw) == 0 {
			delete(body, "bbox_list")
		} else if err := encodeWanBoxes(body, raw, imageCount); err != nil {
			return err
		}
	}
	if palette, ok := body["color_palette"].([]any); ok {
		if len(palette) == 0 {
			delete(body, "color_palette")
		} else if !validWanPalette(palette) {
			return errors.New("Wan 2.7 配色表需要 3 至 10 个六位十六进制色值，占比合计 100%")
		}
	}
	return nil
}

func encodeWanBoxes(body map[string]any, rows []any, imageCount int) error {
	if len(rows) != imageCount {
		return errors.New("Wan 2.7 框选区域需要按顺序与参考图一一对应")
	}
	list := make([][][4]float64, len(rows))
	for i, row := range rows {
		boxes, _ := row.(map[string]any)["boxes"].([]any)
		if len(boxes) > 2 {
			return errors.New("Wan 2.7 每张参考图最多两个框选区域")
		}
		list[i] = make([][4]float64, 0, len(boxes))
		for _, item := range boxes {
			box := item.(map[string]any)
			coords := [4]float64{box["x1"].(float64), box["y1"].(float64), box["x2"].(float64), box["y2"].(float64)}
			if coords[0] >= coords[2] || coords[1] >= coords[3] {
				return errors.New("Wan 2.7 框选右下坐标必须大于左上坐标")
			}
			list[i] = append(list[i], coords)
		}
	}
	body["bbox_list"] = list
	return nil
}

func validWanPalette(items []any) bool {
	if len(items) < 3 || len(items) > 10 {
		return false
	}
	sum := 0.0
	for _, item := range items {
		color := item.(map[string]any)
		hex, ratio := color["hex"].(string), color["ratio"].(string)
		_, hexErr := strconv.ParseUint(strings.TrimPrefix(hex, "#"), 16, 24)
		pct, pctErr := strconv.ParseFloat(strings.TrimSuffix(ratio, "%"), 64)
		if len(hex) != 7 || hex[0] != '#' || hexErr != nil || pctErr != nil ||
			!strings.HasSuffix(ratio, "%") || !(pct >= 0 && pct <= 100) {
			return false
		}
		sum += pct
	}
	return math.Abs(sum-100) < 0.000001
}

func normalizeWanVideoOptions(id string, body map[string]any, fileCount int) error {
	document, _ := body["file_url"].(string)
	page, _ := body["link_url"].(string)
	if strings.HasSuffix(id, "-document") && (document == "") == (page == "") {
		return errors.New("Wan 3.0 需要填写一个参考文档或网页地址")
	}
	if document != "" || page != "" {
		if body["prompt_extend"] == false || (document != "" && !publicHTTPURL(document)) || (page != "" && !publicHTTPURL(page)) {
			return errors.New("Wan 3.0 文档或网页参考需要公网地址并开启提示词改写")
		}
		body["generation_type"] = "reference"
	}
	for _, key := range []string{"file_url", "link_url"} {
		if body[key] == "" {
			delete(body, key)
		}
	}
	if !strings.HasSuffix(id, "-edit") && fileCount == 0 && body["prompt"] == nil && document == "" && page == "" {
		return errors.New("Wan 3.0 需要提示词或参考素材")
	}
	return nil
}

func normalizeKlingOptions(upstream string, body map[string]any, images int) error {
	if body["multi_shot"] == true && body["shot_type"] == "customize" {
		shots, _ := body["multi_prompt"].([]any)
		if len(shots) < 1 || len(shots) > 6 {
			return errors.New("可灵自定义分镜需要 1 至 6 个镜头")
		}
		var sum int
		for i, item := range shots {
			shot := item.(map[string]any)
			seconds, err := strconv.Atoi(shot["duration"].(string))
			if err != nil || seconds < 1 || seconds > 15 || strings.TrimSpace(shot["prompt"].(string)) == "" {
				return fmt.Errorf("可灵分镜 %d 需要提示词及有效的整数秒时长", i+1)
			}
			shot["index"], shot["duration"] = i+1, seconds
			sum += seconds
		}
		if float64(sum) != body["duration"] {
			return errors.New("可灵分镜时长之和必须等于视频时长")
		}
	}
	elements, _ := body["element_list"].([]any)
	if len(elements) == 0 {
		delete(body, "element_list")
		return nil
	}
	if len(elements) > 3 || upstream == "kling-v3" && images == 0 {
		return errors.New("可灵最多支持 3 个主体，可灵 V3 还需连接一张图片")
	}
	for _, item := range elements {
		element := item.(map[string]any)
		urls := element["element_input_urls"].([]any)
		if len(urls) < 2 || len(urls) > 4 || strings.TrimSpace(element["name"].(string)) == "" || strings.TrimSpace(element["description"].(string)) == "" {
			return errors.New("可灵主体需要名称、描述和 2 至 4 张参考图")
		}
		for _, address := range urls {
			if !publicHTTPURL(address.(string)) {
				return errors.New("可灵主体图需要使用公网图片地址")
			}
		}
	}
	return nil
}

func normalizeWanReferenceOptions(body map[string]any, files []attachment, images, videos int) error {
	if images+videos < 1 || images+videos > 5 {
		return errors.New("Wan 2.7 参考生视频需要 1 至 5 份图像或视频")
	}
	if seconds, _ := body["duration"].(float64); videos > 0 && seconds > 10 {
		return errors.New("Wan 2.7 带参考视频时，生成时长最多 10 秒")
	}
	roles := make(map[string]bool, len(files))
	for _, file := range files {
		roles[file.input.Role] = true
	}
	for _, file := range files {
		if target := file.ref.BindTo; target != "" && !roles[target] {
			return fmt.Errorf("角色参考音色缺少对应参考图：%s", file.input.Role)
		}
	}
	if roles["first_frame"] {
		delete(body, "size")
	}
	return nil
}

func normalizeWanEditOptions(body map[string]any) error {
	audio, _ := body["audio_setting"].(string)
	switch audio {
	case "keep":
		audio = "origin"
	case "mute":
		return errors.New("Wan 2.7 视频编辑支持重新配声或保留原声，请调整旧节点的静音选项")
	}
	delete(body, "audio_setting")
	body["metadata"] = map[string]string{"audio_setting": audio}
	return nil
}

func validateSkyReelsFrameTimes(body map[string]any, files []attachment) error {
	times, _ := body["mid_frame_times"].(map[string]any)
	if len(times) == 0 {
		return nil
	}
	duration, _ := body["duration"].(float64)
	for _, file := range files {
		if file.ref.Field != "mid_frame_images" {
			continue
		}
		if second, ok := times[file.input.Role].(float64); ok && second >= duration {
			return fmt.Errorf("SkyReels 中间帧时间点需早于视频结束：%s", file.input.Role)
		}
	}
	return nil
}

func normalizeMidjourneyOptions(body map[string]any, images int) error {
	if body["repeat"] == float64(1) {
		delete(body, "repeat")
	}
	for _, key := range []string{"cref", "sref", "dref"} {
		if address, _ := body[key].(string); address != "" && !publicHTTPURL(address) {
			return fmt.Errorf("Midjourney %s 需要公网图片网址", key)
		}
	}
	if body["iw"] != nil && images == 0 {
		return errors.New("Midjourney 垫图权重需要连接垫图")
	}
	if body["version"] == "8.2" && body["style"] == "raw" {
		return errors.New("Midjourney V8.2 请使用原始风格开关")
	}
	if body["hd"] == true && body["version"] != "8.1" && body["version"] != "8.2" {
		return errors.New("Midjourney 高清模式仅支持 V8.1 和 V8.2")
	}
	return nil
}

func publicHTTPURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" && u.Scheme != "http" || u.User != nil {
		return false
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if ip := net.ParseIP(host); ip != nil {
		return ip.IsGlobalUnicast() && !ip.IsPrivate()
	}
	return strings.Contains(host, ".") && !strings.HasSuffix(host, ".localhost") &&
		!strings.HasSuffix(host, ".local") && !strings.HasSuffix(host, ".internal")
}

func prepareSuno(id string, body map[string]any, prompt string) (string, error) {
	switch id {
	case "suno":
		body["model"] = "ai-music"
		custom := body["custom"] == "custom"
		body["custom"] = custom
		instrumental, _ := body["instrumental"].(bool)
		if !custom && (prompt == "" || len([]rune(prompt)) > 3000) || custom && !instrumental && prompt == "" {
			return "", errors.New("Suno 灵感模式需要 3000 字内的描述，自定义人声模式需要歌词")
		}
	case "suno-upload-cover":
		custom := body["custom"] == "custom"
		body["custom"] = custom
		if !custom {
			if description, _ := body["gpt_description"].(string); strings.TrimSpace(description) == "" {
				return "", errors.New("Suno 灵感翻唱需要灵感描述")
			}
			prompt = ""
		}
	}
	if body["version"] == "custom" {
		modelID, _ := body["custom_model_id"].(string)
		if !uuidPattern.MatchString(modelID) {
			return "", errors.New("Suno 自定义模型需要完整的 UUID")
		}
		if persona, _ := body["persona_id"].(string); persona != "" {
			return "", errors.New("Suno 自定义模型与 Persona 不能同时使用")
		}
		delete(body, "version")
	}
	return prompt, nil
}

func normalizeNano3(body map[string]any, files []attachment, images, videos int, mask, ext bool) error {
	total := 0
	for _, file := range files {
		if file.ref.Kind != "image" {
			continue
		}
		n := len(file.input.Data)
		if ext && body["generation_type"] != "upscale" && n > 10_000_000 {
			return errors.New("Nano Banana 3 Ext 编辑单张参考图上限为 10 MB")
		}
		total += n
	}
	if !ext && total > 64_000_000 {
		return errors.New("Nano Banana 3 参考图合计上限为 64 MB")
	}
	docs, _ := body["document_urls"].([]any)
	for _, item := range docs {
		address, _ := item.(string)
		u, err := url.Parse(address)
		if err != nil || !publicHTTPURL(address) || ext && strings.HasSuffix(strings.ToLower(u.Path), ".txt") {
			return errors.New("参考文档需要公开网址，Ext 仅支持 PDF")
		}
	}
	if body["image_search"] == true || body["google_image_search"] == true {
		body["google_search"] = true
	}
	search := body["google_search"] == true
	layers := body["layer_decomposition"] == true
	media := videos > 0 || len(docs) > 0
	if n, ok := body["n"].(float64); ok && n != 1 {
		if body["resolution"] == "8K" {
			return errors.New("Nano Banana 3 在 8K 下每次只能生成一张图片")
		}
		if search || media || layers || mask {
			return errors.New("搜索、媒体参考、蒙版和分层仅支持单张输出")
		}
	}
	if !ext && (media && (layers || search) || layers && (search || images != 1)) {
		return errors.New("视频或文档不能与搜索或拆层组合，拆层需要一张图片")
	}
	if layers {
		if body["output_format"] != nil && body["output_format"] != "png" || body["background"] != "auto" {
			return errors.New("图层分解需要 PNG 格式和自动背景")
		}
		if !ext {
			delete(body, "background")
			delete(body, "google_search")
			delete(body, "google_image_search")
		}
	}
	if body["background"] == "transparent" && body["output_format"] != nil && body["output_format"] != "png" {
		return errors.New("透明图必须使用 PNG")
	}
	if (body["generation_type"] == "svg_layering" || body["task"] == "svg") && images == 0 && body["prompt"] == nil {
		return errors.New("分层 SVG 需要提示词或参考图")
	}
	return nil
}
