package gatewaycatalog

import "strings"

func happyWan(from, to Mapping, p parameters, m media) error {
	mode, err := videoMode(from, to, p, m)
	if err != nil {
		return err
	}
	if m.image > 50 || m.video > 10 || m.audio > 10 || mode == "reference_image" {
		return ErrInputs
	}
	if !p.alias("audio", "generate_audio") || !p.alias("aigc_watermark", "watermark") || !p.alias("aspect_ratio", "ratio") {
		return ErrParameters
	}
	ratio := p.str("ratio", "adaptive")
	if !ratioOK(ratio) || ((mode == "edit" || mode == "extend") && ratio != "adaptive") {
		return ErrParameters
	}
	resolution := "720P"
	if from.Provider == "volcengine" || from.Provider == "apimart" {
		resolution = "1080P"
	}
	resolution = strings.ToUpper(p.str("resolution", resolution))
	if resolution != "480P" && resolution != "720P" && resolution != "1080P" {
		return ErrParameters
	}
	p["resolution"] = resolution
	duration, ok := p.integer("duration", 5)
	if !ok || duration != -1 && (duration < 2 || duration > 45) {
		return ErrParameters
	}
	if mode == "edit" {
		if _, explicit := p["duration"]; explicit && duration != -1 {
			return ErrParameters
		}
		duration = -1
		delete(p, "duration")
	}
	if mode == "edit" || mode == "extend" {
		delete(p, "ratio")
	}
	if mode == "extend" && (m.audio > 0 || m.image > 0 && to.Provider != "apimart" && to.Provider != "volcengine") {
		return ErrInputs
	}
	p.dropDefault("return_last_frame", false)
	if to.Provider != "dashscope" {
		p.dropDefault("output_format", "mp4")
	}
	switch to.Provider {
	case "volcengine":
		if m.total() > 50 || isFrame(mode) {
			return ErrInputs
		}
		if duration == -1 && mode != "edit" {
			return ErrParameters
		}
		p["input_mode"], p["duration"], p["resolution"] = mode, duration, strings.ToLower(resolution)
		p.dropDefault("watermark", false)
		return p.only("input_mode duration ratio resolution")
	case "minimax":
		if mode == "text" {
			mode = "reference"
		}
		if duration == -1 && mode != "edit" {
			return ErrParameters
		}
		p["input_mode"] = mode
		p.alias("watermark", "aigc_watermark")
		return p.only("input_mode duration ratio resolution generate_audio aigc_watermark")
	case "apimart":
		p.alias("generate_audio", "audio")
		p.alias("ratio", "aspect_ratio")
		return p.only("duration aspect_ratio resolution audio watermark return_last_frame nsfw_check")
	case "dashscope":
		if isFrame(mode) {
			if ratio != "adaptive" {
				return ErrParameters
			}
			delete(p, "ratio")
		}
		if mode == "text" {
			mode = "auto"
		}
		p["input_mode"] = mode
		p.alias("generate_audio", "audio")
		if fmt := p.str("output_format", "mp4"); fmt != "mp4" && fmt != "mov" {
			return ErrParameters
		}
		return p.only("input_mode duration ratio resolution audio watermark return_last_frame output_format")
	}
	return ErrMapping
}

func seedance(from, to Mapping, p parameters, m media) error {
	mode, err := videoMode(from, to, p, m)
	if err != nil {
		return err
	}
	legacy := strings.HasPrefix(to.Key, "seedance-2.0")
	flash := strings.HasSuffix(to.Key, "-flash")
	images, clips, maxDuration := 30, 10, 30
	if legacy {
		images, clips, maxDuration = 9, 3, 15
	} else if flash {
		images, clips = 10, 5
	}
	if m.image > images || m.video > clips || m.audio > clips || mode == "last_frame" || legacy && m.audio > 0 && m.audio == m.total() {
		return ErrInputs
	}
	if legacy && (mode == "edit" || mode == "extend") && to.Route == "api" {
		return ErrInputs
	}
	if !p.alias("size", "ratio") {
		return ErrParameters
	}
	defaultRatio := "adaptive"
	if legacy && from.Provider == "apimart" && from.Mode == "" {
		defaultRatio = "16:9"
	}
	ratio := p.str("ratio", defaultRatio)
	if !ratioOK(ratio) || ((isFrame(mode) || mode == "edit" || mode == "extend") && ratio != "adaptive") {
		return ErrParameters
	}
	if legacy {
		p["ratio"] = ratio
	}
	duration, ok := p.integer("duration", 5)
	if !ok || duration != -1 && (duration < 4 || duration > maxDuration) || legacy && duration == -1 && to.Provider == "apimart" {
		return ErrParameters
	}
	if mode == "edit" {
		if _, has := p["duration"]; has && duration != -1 {
			return ErrParameters
		}
		p["duration"] = -1
	}
	resolution := strings.ToLower(p.str("resolution", "720p"))
	if !seedanceResolution(to, resolution) {
		return ErrParameters
	}
	if to.Key != "seedance-2.5" {
		p.dropDefault("draft", false)
		if _, has := p["draft"]; has {
			return ErrParameters
		}
	}
	if p["draft"] == true {
		if _, has := p["resolution"]; has {
			return ErrParameters
		}
	} else {
		p["resolution"] = resolution
	}
	if to.Provider == "apimart" {
		if mode == "edit" || mode == "extend" {
			if m.total() != 1 {
				return ErrInputs
			}
			if _, has := p["seed"]; has {
				return ErrParameters
			}
			if mode == "edit" {
				delete(p, "duration")
			}
		}
		if to.Mode != "" {
			delete(p, "ratio")
		} else {
			p.alias("ratio", "size")
		}
		p.dropDefault("draft", false)
		if fmt := p.str("output_format", "mp4"); fmt != "mp4" && fmt != "mov" {
			return ErrParameters
		}
		if seed, ok := p.integer("seed", -1); !ok || seed < -1 || int64(seed) > 4294967295 {
			return ErrParameters
		}
		if legacy {
			p.dropDefault("watermark", false)
			p.dropDefault("output_format", "mp4")
			return p.only("duration generate_audio nsfw_check resolution return_last_frame seed size web_search")
		}
		return p.only("duration generate_audio nsfw_check output_format resolution return_last_frame seed size watermark web_search")
	}
	if to.Route == "cli" {
		if _, explicit := p["generate_audio"]; explicit || isFrame(mode) || duration == -1 && mode != "edit" {
			return ErrParameters
		}
	}
	p["input_mode"] = mode
	p.dropDefault("return_last_frame", false)
	p.dropDefault("output_format", "mp4")
	p.dropDefault("web_search", false)
	return p.only("duration generate_audio resolution ratio watermark draft input_mode")
}

func seedanceResolution(to Mapping, res string) bool {
	switch res {
	case "480p":
		return !strings.HasPrefix(to.Key, "seedance-2.6")
	case "720p":
		return true
	case "1080p":
		return to.Key != "seedance-2.0-mini" && to.Key != "seedance-2.5-flash" && (to.Key != "seedance-2.0-fast" || to.Provider == "apimart")
	case "4k":
		return to.Key == "seedance-2.5" && to.Provider == "apimart" || to.Key == "seedance-2.0" && to.Provider == "volcengine" || to.Key == "seedance-2.6"
	}
	return false
}

func h3(from, to Mapping, p parameters, m media) error {
	mode, err := videoMode(from, to, p, m)
	if err != nil {
		return err
	}
	if m.image > 9 || m.video > 3 || m.audio > 3 || mode == "edit" || mode == "extend" {
		return ErrInputs
	}
	if to.Provider == "minimax" && (m.video+m.audio > 3 || mode == "last_frame") {
		return ErrInputs
	}
	standard := to.Key == "MiniMax-H3"
	if !standard && to.Provider == "minimax" {
		if m.video+m.audio > 0 {
			return ErrInputs
		}
		if mode == "reference" {
			mode = "reference_image"
		}
	}
	if to.Provider == "apimart" && m.audio > 0 && m.video+m.image == 0 {
		return ErrInputs
	}
	if !p.alias("watermark", "aigc_watermark") {
		return ErrParameters
	}
	resolution := "768P"
	if standard && from.Provider == "apimart" {
		resolution = "2K"
	}
	resolution = strings.ToUpper(p.str("resolution", resolution))
	okRes := resolution == "768P" || standard && resolution == "2K" || !standard && resolution == "480P" || to.Provider == "apimart" && to.Key == "MiniMax-H3-Max" && resolution == "1080P"
	if !okRes || (!standard || resolution != "768P") && p["regeneration_draft"] == true {
		return ErrParameters
	}
	if !standard {
		p.dropDefault("regeneration_draft", false)
	}
	p["resolution"] = resolution
	duration, ok := p.integer("duration", 5)
	if !ok || duration < 4 || duration > 15 || to.Key == "MiniMax-H3-Max" && duration < 5 {
		return ErrParameters
	}
	if !p.alias("aspect_ratio", "ratio") || !p.alias("reference_ratio", "ratio") {
		return ErrParameters
	}
	def := "adaptive"
	if mode == "text" || from.Provider == "apimart" && !isFrame(mode) {
		def = "16:9"
	}
	ratio := p.str("ratio", def)
	if !ratioOK(ratio) {
		return ErrParameters
	}
	if to.Provider == "apimart" {
		if to.Key == "MiniMax-H3-Lite" {
			if mode == "last_frame" {
				return ErrInputs
			}
			if _, present := p["nsfw_check"]; present {
				return ErrParameters
			}
		}
		if resolution == "1080P" || to.Key == "MiniMax-H3-Highspeed" {
			if p["aigc_watermark"] == true {
				return ErrParameters
			}
			p.dropDefault("aigc_watermark", false)
		}
		p["aspect_ratio"] = ratio
		delete(p, "ratio")
		p.alias("aigc_watermark", "watermark")
		p.dropDefault("regeneration_draft", false)
		return p.only("duration resolution aspect_ratio watermark nsfw_check")
	}
	// H3 regeneration requires an official video API account. Do not
	// create a gateway draft which could only be finalized on another grant.
	if to.Route == "subscription" && (p["aigc_watermark"] == true || p["regeneration_draft"] == true) {
		return ErrParameters
	}
	if mode == "text" && ratio == "adaptive" || isFrame(mode) && ratio != "adaptive" {
		return ErrParameters
	}
	delete(p, "ratio")
	if mode == "text" {
		p["ratio"] = ratio
	}
	if mode == "reference_image" || mode == "reference" {
		p["reference_ratio"] = ratio
	}
	p["input_mode"] = mode
	if resolution == "2K" || to.Route == "subscription" {
		p.dropDefault("regeneration_draft", false)
	}
	fields := "input_mode resolution ratio reference_ratio duration aigc_watermark"
	if standard {
		fields += " regeneration_draft"
	}
	if to.Key == "MiniMax-H3-Max" {
		switch p.str("prompt_expansion_mode", "balanced") {
		case "disabled", "balanced", "quality":
		default:
			return ErrParameters
		}
		fields += " prompt_expansion_mode"
	}
	return p.only(fields)
}
