package gatewaycatalog

import (
	"math"
	"strconv"
	"strings"
)

func speech(from, to Mapping, p parameters, m media) error {
	if m.total() != 0 {
		return ErrInputs
	}
	if _, has := p["voice_id"]; !has {
		p["voice_id"] = "male-qn-qingse"
		if strings.HasSuffix(from.Model, "-auto") {
			p["voice_id"] = "Friendly_Person"
		}
	}
	if strings.TrimSpace(p.str("voice_id", "")) == "" {
		return ErrParameters
	}
	const common = "emotion language_boost pitch speed voice_id vol aigc_watermark"
	if to.Route == "subscription" {
		if p["aigc_watermark"] == true {
			return ErrParameters
		}
		return p.only(common)
	}
	if c, ok := p.integer("channel", 1); !ok || c != 1 && c != 2 {
		return ErrParameters
	}
	format := p.str("format", "wav")
	if _, has := p["bitrate"]; format != "mp3" && (format != "wav" || has) {
		return ErrParameters
	}
	return p.only(common + " format sample_rate channel bitrate text_normalization pronunciation voice_modify")
}

func seedream(from, to Mapping, p parameters, m media) error {
	modern := to.Key == "seedream-5.5"
	if !modern {
		if _, has := p["layer_decomposition_options"]; has {
			return ErrParameters
		}
		if _, has := p["text_recognition"]; has {
			return ErrParameters
		}
		if from.Provider == "apimart" {
			if _, has := p["output_format"]; !has {
				p["output_format"] = "jpeg"
			}
			if _, has := p["background"]; !has && p["layer_decomposition"] != true {
				p["background"] = "opaque"
			}
			if _, has := p["resolution"]; !has {
				p["resolution"] = "1K"
			}
		}
	}
	if m.total() != m.image || m.image > 10 || p["layer_decomposition"] == true && m.image != 1 {
		return ErrInputs
	}
	if from.Provider == "apimart" {
		if to.Provider == "apimart" {
			if p["background"] == "transparent" && p.str("output_format", "png") != "png" {
				return ErrParameters
			}
			return p.only("resolution size layer_decomposition layer_decomposition_options nsfw_check optimize_prompt_options output_format background text_recognition watermark")
		}
		// APIMart accepts arbitrary pixel strings and independent resolution.
		// A supplied pixel override or layer request has no lossless inverse.
		if _, has := p["size"]; has || p["layer_decomposition"] == true {
			return ErrParameters
		}
		if !p.alias("resolution", "size") {
			return ErrParameters
		}
		p.dropDefault("text_recognition", false)
		if _, has := p["output_format"]; !has {
			p["output_format"] = "png"
		}
	}
	p.dropDefault("background", "auto")
	p.dropDefault("output_format", "auto")
	p.dropDefault("layer_decomposition", false)
	if v := p.str("background", "auto"); v != "auto" && v != "transparent" && v != "opaque" {
		return ErrParameters
	}
	if v := p.str("output_format", "auto"); v != "auto" && v != "png" && v != "jpeg" || p["background"] == "transparent" && v == "jpeg" {
		return ErrParameters
	}
	if p["layer_decomposition"] == true {
		if to.Provider != "volcengine" || to.Route != "api" || to.Model == "seedream-5.5-auto" {
			return ErrParameters
		}
		switch p.str("layer_size", "auto") {
		case "auto", "1K", "1.5K", "2K":
		default:
			return ErrParameters
		}
		return p.only("layer_size layer_decomposition layer_decomposition_options optimize_prompt_options output_format watermark")
	}
	size, ratio := "2K", "adaptive"
	if from.Model == "seedream-5.5-auto" {
		size, ratio = "1.5K", "1:1"
	}
	size, ratio = p.str("size", size), p.str("aspect_ratio", ratio)
	if !ratioOK(ratio) && ratio != "3:2" && ratio != "2:3" {
		return ErrParameters
	}
	if size != "1K" && size != "1.5K" && size != "2K" && size != "custom" {
		return ErrParameters
	}
	if size == "custom" {
		if to.Provider != "volcengine" || to.Route != "api" || to.Model == "seedream-5.5-auto" {
			return ErrParameters
		}
		w, wok := p.integer("width", 2048)
		h, hok := p.integer("height", 2048)
		if !wok || !hok || w < 16 || h < 16 || w > 16384 || h > 16384 || w*h < 921600 || w*h > 4624220 || w > h*16 || h > w*16 {
			return ErrParameters
		}
		return p.only("size aspect_ratio width height watermark background output_format optimize_prompt_options")
	}
	if to.Provider == "apimart" {
		if !modern && p["background"] == "transparent" && p["output_format"] == nil {
			p["output_format"] = "png"
		}
		delete(p, "aspect_ratio")
		delete(p, "size")
		p["resolution"] = size
		if ratio != "adaptive" {
			p["size"] = seedreamPixels(size, ratio)
		}
		return p.only("resolution size watermark output_format background optimize_prompt_options nsfw_check")
	}
	p["size"], p["aspect_ratio"] = size, ratio
	if to.Model == "seedream-5.5-auto" || to.Route == "cli" {
		if size == "1K" || !ratioOK(ratio) {
			return ErrParameters
		}
		return p.only("size aspect_ratio watermark")
	}
	return p.only("size aspect_ratio watermark background output_format optimize_prompt_options")
}

// Match the integer rounding in ark-jimeng-channel/drivers.mjs imageSize.
func seedreamPixels(size, ratio string) string {
	pixels := map[string]float64{"1K": 1048576, "1.5K": 2359296, "2K": 4194304, "3K": 9437184, "4K": 16777216}[size]
	a, b, _ := strings.Cut(ratio, ":")
	w, _ := strconv.Atoi(a)
	h, _ := strconv.Atoi(b)
	width := int(math.Sqrt(pixels*float64(w)/float64(h))/16) * 16
	height := int(pixels) / width / 16 * 16
	return strconv.Itoa(width) + "x" + strconv.Itoa(height)
}
