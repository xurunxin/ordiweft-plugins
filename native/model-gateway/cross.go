package gatewaycatalog

import "strings"

// Qwen 3.5 has the same edit controls and pixel presets on both channels.
// Automatic sizing is provider-specific when a reference image sets the ratio.
func qwen35(from, to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 10 {
		return ErrInputs
	}
	if n, ok := p.integer("n", 1); !ok || n < 1 || n > 6 {
		return ErrParameters
	}
	for _, k := range []string{"consistent_edit", "force_rgba"} {
		if v, has := p[k]; has {
			if _, ok := v.(bool); !ok {
				return ErrParameters
			}
		}
	}
	if p["consistent_edit"] == true && (m.image == 0 || p["force_rgba"] == true) {
		return ErrParameters
	}
	if mode := p.str("prompt_extend_mode", "agent"); mode != "direct" && mode != "agent" {
		return ErrParameters
	}
	const common = "size n prompt_extend prompt_extend_mode enable_thinking seed watermark consistent_edit force_rgba"
	presets := map[string][2]string{
		"1:1": {"1024*1024", "2048*2048"}, "4:3": {"1152*864", "2048*1536"}, "3:4": {"864*1152", "1536*2048"},
		"16:9": {"1280*720", "2048*1152"}, "9:16": {"720*1280", "1152*2048"}, "3:2": {"1248*832", "2048*1360"}, "2:3": {"832*1248", "1360*2048"},
	}
	size := p.str("size", "auto")
	if from.Provider == "apimart" {
		resolution := p.str("resolution", "1K")
		pair, known := presets[size]
		if !known && size != "auto" || resolution != "1K" && resolution != "2K" {
			return ErrParameters
		}
		if from.Provider == to.Provider {
			return p.only(common + " resolution nsfw_check")
		}
		if size == "auto" {
			if m.image != 0 {
				return ErrParameters
			}
			pair = presets["1:1"]
		}
		p["size"] = pair[0]
		if resolution == "2K" {
			p["size"] = pair[1]
		}
		delete(p, "resolution")
		return p.only(common)
	}
	if err := p.only(common); err != nil {
		return err
	}
	if size == "auto" {
		if from.Provider == to.Provider {
			return nil
		}
		// Text-only automatic sizing uses the standard 1K tier. With an
		// input image each provider can infer a different aspect ratio.
		if m.image != 0 {
			return ErrParameters
		}
		p["size"], p["resolution"] = "auto", "1K"
		return nil
	}
	for ratio, pair := range presets {
		for i, pixel := range pair {
			if pixel == size {
				if to.Provider == "apimart" {
					p["size"] = ratio
					p["resolution"] = [2]string{"1K", "2K"}[i]
				}
				return nil
			}
		}
	}
	return ErrParameters
}

func qwen(from, to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 3 {
		return ErrInputs
	}
	if n, ok := p.integer("n", 1); !ok || n < 1 || n > 6 {
		return ErrParameters
	}
	if _, has := p["prompt_extend"]; !has {
		p["prompt_extend"] = from.Provider == "dashscope"
	}
	if p["prompt_extend"] == true {
		mode := p.str("prompt_extend_mode", "direct")
		if mode != "direct" && (mode != "agent" || m.total() != 0) {
			return ErrParameters
		}
		p["prompt_extend_mode"] = mode
	} else if _, has := p["prompt_extend_mode"]; has {
		return ErrParameters
	}
	const common = "size n negative_prompt prompt_extend prompt_extend_mode"
	if to.Provider == "apimart" {
		if from.Provider == "dashscope" {
			// Only the square pixel presets have a one-to-one resolution mapping.
			// auto and 1536x1024 cannot be inferred from a model's nominal ratio.
			switch p.str("size", "auto") {
			case "1024*1024":
				p["resolution"] = "1K"
			case "2048*2048":
				p["resolution"] = "2K"
			default:
				return ErrParameters
			}
			p["size"] = "1:1"
			p.dropDefault("watermark", false)
		}
		if size := p.str("resolution", "1K"); size != "1K" && size != "2K" {
			return ErrParameters
		}
		return p.only(common + " nsfw_check resolution")
	}
	if from.Provider == "apimart" {
		if p.str("size", "1:1") != "1:1" {
			return ErrParameters
		}
		switch p.str("resolution", "1K") {
		case "1K":
			p["size"] = "1024*1024"
		case "2K":
			p["size"] = "2048*2048"
		default:
			return ErrParameters
		}
		delete(p, "resolution")
	}
	switch p.str("size", "auto") {
	case "auto", "1024*1024", "1536*1024", "1024*1536", "2048*2048":
	default:
		return ErrParameters
	}
	return p.only(common + " enable_thinking seed watermark")
}

func wanImage(from, to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 10 || to.Provider == "dashscope" && m.image > 9 {
		return ErrInputs
	}
	n, ok := p.integer("n", 1)
	seq := p["enable_sequential"] == true
	if !ok || n < 1 || n > 12 || !seq && n > 4 {
		return ErrParameters
	}
	if seed, ok := p.integer("seed", 0); !ok || seed < 0 || seed > 2147483647 {
		return ErrParameters
	}
	if from.Provider == "dashscope" {
		if !p.alias("size", "resolution") {
			return ErrParameters
		}
		if _, set := p["thinking_mode"]; !set && !seq && m.image == 0 {
			p["thinking_mode"] = true
		}
	}
	size := p.str("resolution", "2K")
	if size != "1K" && size != "2K" && (size != "4K" || to.Key != "wan2.7-image-pro" || seq || m.image != 0) {
		return ErrParameters
	}
	const common = "size enable_sequential n seed thinking_mode watermark"
	if to.Provider == "apimart" {
		if _, explicit := p["thinking_mode"]; explicit && (seq || m.image > 0) {
			return ErrParameters
		}
		if _, has := p["color_palette"]; has && seq {
			return ErrParameters
		}
		return p.only(common + " bbox_list color_palette negative_prompt nsfw_check resolution")
	}
	if _, set := p["size"]; set {
		return ErrParameters
	}
	p["size"] = size
	delete(p, "resolution")
	return p.only(common)
}

func wanVideo(from, to Mapping, p parameters, m media) error {
	mode, err := videoMode(from, to, p, m)
	if err != nil {
		return err
	}
	if m.image > 10 || m.video > 5 || m.audio > 5 || to.Provider == "dashscope" && m.image != m.total() {
		return ErrInputs
	}
	switch mode {
	case "text", "reference", "first_frame", "first_last_frame":
	default:
		return ErrInputs
	}
	if !p.alias("size", "ratio") || !p.alias("reference_ratio", "ratio") || !p.alias("generate_audio", "audio") {
		return ErrParameters
	}
	duration, ok := p.integer("duration", 5)
	if !ok || (duration < 2 || duration > 30) && !(duration == -1 && to.Provider == "apimart") {
		return ErrParameters
	}
	resolution := "1080P"
	if from.Provider == "dashscope" {
		resolution = "720P"
	}
	resolution = strings.ToUpper(p.str("resolution", resolution))
	if resolution != "480P" && resolution != "720P" && resolution != "1080P" {
		return ErrParameters
	}
	p["resolution"] = resolution
	def := "adaptive"
	if mode == "text" && from.Provider == "minimax" {
		def = "16:9"
	}
	ratio := p.str("ratio", def)
	if !ratioOK(ratio) || ratio == "21:9" && to.Provider == "minimax" {
		return ErrParameters
	}
	delete(p, "ratio")
	if to.Provider == "minimax" {
		if isFrame(mode) && ratio != "adaptive" {
			return ErrParameters
		}
		p["input_mode"] = mode
		if mode == "reference" {
			p["reference_ratio"] = ratio
		} else if mode == "text" {
			p["ratio"] = ratio
		}
		p.alias("audio", "generate_audio")
		p.dropDefault("watermark", false)
		return p.only("duration generate_audio input_mode ratio reference_ratio resolution")
	}
	if seed, valid := p.integer("seed", 0); !valid || seed < -1 || int64(seed) > 4294967295 || to.Provider == "dashscope" && (seed < 0 || seed > 2147483647) {
		return ErrParameters
	}
	if to.Provider == "dashscope" {
		if mode == "text" {
			mode = "reference"
		}
		p["input_mode"], p["ratio"] = mode, ratio
		return p.only("input_mode ratio resolution duration seed audio prompt_extend watermark")
	}
	if !isFrame(mode) {
		p["size"] = ratio
	} else if ratio != "adaptive" {
		return ErrParameters
	}
	return p.only("audio duration negative_prompt nsfw_check prompt_extend resolution seed size watermark")
}

func klingOmni(from, to Mapping, p parameters, m media) error {
	mode, err := videoMode(from, to, p, m)
	if err != nil {
		return err
	}
	if mode != "text" && mode != "reference" || m.audio > 0 || m.total() > 7 {
		return ErrInputs
	}
	// Base-video editing, subjects, and original soundtrack controls are not
	// equivalent to an ordinary image-reference request.
	if m.video > 0 && (to.Provider != "minimax" || m.video > 1 || m.image > 4) {
		return ErrInputs
	}
	if n, valid := p.integer("duration", 5); !valid || n < 3 || n > 15 {
		return ErrParameters
	}
	if !p.alias("aspect_ratio", "ratio") {
		return ErrParameters
	}
	switch p.str("ratio", "16:9") {
	case "16:9", "9:16", "1:1":
	default:
		return ErrParameters
	}
	def := "std"
	if from.Provider == "minimax" {
		def = "pro"
	}
	quality := p.str("mode", def)
	if quality != "std" && quality != "pro" && quality != "4k" {
		return ErrParameters
	}
	p["mode"] = quality
	if sound, exists := p["sound"]; exists {
		if sound != "on" && sound != "off" {
			return ErrParameters
		}
		if previous, set := p["audio"]; set && previous != (sound == "on") {
			return ErrParameters
		}
		p["audio"] = sound == "on"
		delete(p, "sound")
	}
	if to.Provider == "minimax" {
		p["input_mode"], p["sound"] = mode, "off"
		if p["audio"] == true {
			p["sound"] = "on"
		}
		delete(p, "audio")
		p.dropDefault("watermark", false)
		p.dropDefault("multi_shot", false)
		return p.only("input_mode mode ratio sound duration")
	}
	p.alias("ratio", "aspect_ratio")
	return p.only("aspect_ratio audio duration element_list mode multi_prompt multi_shot negative_prompt nsfw_check shot_type watermark")
}

func klingVideo(from, to Mapping, p parameters, m media) error {
	preview := to.Key == "kling-4.5-preview"
	reference := to.Key == "kling-v4-reference"
	if preview && m.total() > 0 || m.image > 10 || m.video > 5 || m.audio > 3 || m.total() > 15 {
		return ErrInputs
	}
	if !reference && m.total() != m.image || to.Provider == "dashscope" && m.audio != 0 {
		return ErrInputs
	}
	if reference && m.total() == 0 {
		return ErrInputs
	}
	if to.Provider == "apimart" && !reference {
		if to.Mode == "text" && m.total() != 0 || to.Mode == "frames" && (m.image == 0 || m.image > 2) {
			return ErrInputs
		}
	}
	// DashScope may include middle frames or subject roles. A kind alone is
	// insufficient to translate those roles. Only accept explicit frame pairs.
	if from.Provider == "dashscope" && to.Provider == "apimart" && m.image > 0 && !reference {
		if !(m.image == 1 && p["input_mode"] == "first_frame" || m.image == 2 && p["input_mode"] == "first_last_frame") {
			return ErrInputs
		}
		delete(p, "input_mode")
	}
	if !p.alias("aspect_ratio", "ratio") {
		return ErrParameters
	}
	defaultDuration, maxDuration := 5, 30
	defaultRatio, defaultRes := "16:9", "720p"
	if preview {
		maxDuration = 45
		defaultRes = "1080p"
	}
	if from.Provider == "dashscope" {
		defaultDuration = 10
	}
	if from.Provider == "dashscope" || from.Mode == "frames" || reference {
		defaultRatio = "adaptive"
	}
	duration, ok := p.integer("duration", defaultDuration)
	if !ok || duration < 3 || duration > maxDuration {
		return ErrParameters
	}
	p["duration"] = duration
	ratio := p.str("ratio", defaultRatio)
	if ratio == "auto" && reference {
		ratio = "adaptive"
	}
	if !ratioOK(ratio) || ratio == "4:3" || ratio == "3:4" {
		return ErrParameters
	}
	res := strings.ToLower(p.str("resolution", defaultRes))
	if preview && res != "480p" && res != "1080p" || !preview && res != "720p" && res != "1080p" && !(res == "4k" && to.Provider == "dashscope") {
		return ErrParameters
	}
	p["resolution"] = res
	if to.Provider == "dashscope" {
		p["resolution"], p["ratio"] = strings.ToUpper(res), ratio
		if reference {
			return p.only("duration ratio resolution element_list voice_list watermark")
		}
		return p.only("duration ratio resolution watermark")
	}
	if to.Provider == "volcengine" {
		p["ratio"] = ratio
		return p.only("duration ratio resolution draft")
	}
	p.dropDefault("draft", false)
	p.dropDefault("watermark", false)
	delete(p, "ratio")
	if to.Mode == "frames" {
		if ratio != "adaptive" {
			return ErrParameters
		}
		return p.only("duration resolution nsfw_check")
	}
	if ratio == "adaptive" {
		if !reference {
			return ErrParameters
		}
		ratio = "auto"
	}
	p["aspect_ratio"] = ratio
	if reference {
		return p.only("duration aspect_ratio resolution nsfw_check audio_setting")
	}
	return p.only("duration aspect_ratio resolution nsfw_check")
}
