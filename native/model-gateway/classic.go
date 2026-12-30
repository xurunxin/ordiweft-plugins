package gatewaycatalog

import "strings"

func seedreamClassic(from, to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 14 || to.Provider == "apimart" && m.image > 10 {
		return ErrInputs
	}
	lite := strings.HasPrefix(to.Key, "seedream-5.0")
	count, ok := p.integer("n", 1)
	if !ok || count < 1 || count > 15 {
		return ErrParameters
	}
	seq := p.str("sequential_image_generation", "disabled")
	if seq != "disabled" && seq != "auto" {
		return ErrParameters
	}
	if _, present := p["sequential_image_generation_options"]; present && seq != "auto" {
		return ErrParameters
	}
	// Batch semantics and maximum output billing are provider specific.
	if from.Provider != to.Provider && (seq != "disabled" || count != 1) {
		return ErrParameters
	}
	if seq == "disabled" {
		delete(p, "sequential_image_generation")
	}
	if to.Provider != "apimart" {
		if count != 1 {
			return ErrParameters
		}
		delete(p, "n")
	}
	if from.Provider == "apimart" && to.Provider != "apimart" {
		if _, explicit := p["size"]; explicit {
			return ErrParameters
		}
		if !p.alias("resolution", "size") {
			return ErrParameters
		}
		if lite {
			if _, set := p["output_format"]; !set {
				p["output_format"] = "jpeg"
			}
		}
	}
	if to.Provider == "apimart" && from.Provider != "apimart" {
		ratio := p.str("aspect_ratio", "adaptive")
		if !ratioOK(ratio) && ratio != "3:2" && ratio != "2:3" {
			return ErrParameters
		}
		size := p.str("size", "2K")
		if !classicSize(to, size) {
			return ErrParameters
		}
		delete(p, "size")
		delete(p, "aspect_ratio")
		p["resolution"] = size
		if ratio != "adaptive" {
			p["size"] = seedreamPixels(size, ratio)
		}
	}
	const base = "size watermark sequential_image_generation sequential_image_generation_options"
	if to.Provider == "apimart" {
		if !classicSize(to, p.str("resolution", "2K")) {
			return ErrParameters
		}
		if lite {
			p.dropDefault("web_search", false)
			p.dropDefault("output_format", "auto")
			return p.only(base + " resolution n nsfw_check output_format")
		}
		return p.only(base + " resolution n nsfw_check optimize_prompt_options")
	}
	size, ratio := p.str("size", "2K"), p.str("aspect_ratio", "adaptive")
	if !ratioOK(ratio) && ratio != "3:2" && ratio != "2:3" {
		return ErrParameters
	}
	fields := base + " aspect_ratio optimize_prompt_options"
	if size == "custom" {
		if to.Route == "cli" {
			return ErrParameters
		}
		width, wOK := p.integer("width", 2048)
		height, hOK := p.integer("height", 2048)
		minPixels := 3686400
		if to.Key == "seedream-4.0" {
			minPixels = 921600
		}
		if !wOK || !hOK || width < 16 || height < 16 || width > 16384 || height > 16384 || width*height < minPixels || width*height > 16777216 || width > height*16 || height > width*16 {
			return ErrParameters
		}
		fields += " width height"
	} else if !classicSize(to, size) {
		return ErrParameters
	}
	if lite {
		fields += " web_search output_format"
		p.dropDefault("web_search", false)
		p.dropDefault("output_format", "auto")
	}
	if to.Route == "cli" {
		return p.only("aspect_ratio size watermark")
	}
	return p.only(fields)
}

func classicSize(to Mapping, size string) bool {
	switch size {
	case "1K":
		return to.Key == "seedream-4.0" || to.Key == "seedream-4.5" && to.Provider == "apimart"
	case "2K":
		return true
	case "3K":
		return strings.HasPrefix(to.Key, "seedream-5.0")
	case "4K":
		return to.Provider != "apimart" || to.Key != "seedream-5.0-lite"
	}
	return false
}

func h3Image(from, to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 16 {
		return ErrInputs
	}
	n, ok := p.integer("n", 1)
	if !ok || n < 1 || n > 10 {
		return ErrParameters
	}
	if c, ok := p.integer("output_compression", 95); !ok || c < 0 || c > 100 {
		return ErrParameters
	}
	switch p.str("output_format", "jpeg") {
	case "jpeg", "png", "webp":
	default:
		return ErrParameters
	}
	if !p.alias("watermark", "aigc_watermark") || !p.alias("resolution", "area") {
		return ErrParameters
	}
	switch p.str("area", "4K") {
	case "1K", "2K", "4K":
	default:
		return ErrParameters
	}
	if v, has := p["prompt_optimizer"]; has {
		disabled := v == false
		if prev, exists := p["disable_prompt_enhanced"]; exists && prev != disabled {
			return ErrParameters
		}
		p["disable_prompt_enhanced"] = disabled
		delete(p, "prompt_optimizer")
	}
	if from.Provider == "apimart" && to.Provider == "minimax" {
		// APIMart accepts free-form pixel strings. Never turn them into a
		// different aspect ratio, or silently lose its output format default.
		if _, set := p["size"]; set {
			return ErrParameters
		}
		if _, set := p["output_format"]; !set {
			p["output_format"] = "jpeg"
		}
	}
	if to.Provider == "apimart" {
		if from.Provider == "minimax" {
			if p.str("size", "auto") != "auto" || p.str("aspect_ratio", "auto") != "auto" {
				return ErrParameters
			}
			delete(p, "size")
			delete(p, "aspect_ratio")
		}
		if v, has := p["disable_prompt_enhanced"]; has {
			p["prompt_optimizer"] = v == false
			delete(p, "disable_prompt_enhanced")
		}
		p.alias("area", "resolution")
		p.alias("aigc_watermark", "watermark")
		return p.only("size resolution n nsfw_check output_compression output_format prompt_optimizer watermark")
	}
	const common = "size aspect_ratio area n aigc_watermark"
	if to.Route == "subscription" {
		if n != 1 || p.str("size", "auto") != "auto" || p["aigc_watermark"] == true {
			return ErrParameters
		}
		p.dropDefault("disable_prompt_enhanced", false)
		return p.only(common)
	}
	return p.only(common + " output_compression output_format disable_prompt_enhanced")
}
