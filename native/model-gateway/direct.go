package gatewaycatalog

import "strings"

// direct handles single-service capabilities. Schema names can change on
// migration, but a new mapping cannot silently inherit a catch-all adapter.
func direct(from, to Mapping, p parameters, m media) error {
	if from.Provider != to.Provider {
		return ErrMapping
	}
	switch to.Key {
	case "voice-design":
		if m.total() != 0 {
			return ErrInputs
		}
		if to.Route == "subscription" && (p["aigc_watermark"] == true || p.str("voice_id", "") != "") {
			return ErrParameters
		}
		return p.only("preview_text voice_id aigc_watermark")
	case "asr-1.0", "qwen-audio-4-asr", "music-cover":
		if m.audio != 1 || m.total() != 1 {
			return ErrInputs
		}
		if to.Key == "music-cover" {
			return p.only("lyrics")
		}
		return p.only("language source_duration_ms")
	case "kling-avatar":
		if m.audio != 1 || m.image != 1 || m.total() != 2 {
			return ErrInputs
		}
		return p.only("mode")
	case "nano_banana_2_flash", "nano_banana_2":
		if m.image != m.total() || m.image > 10 {
			return ErrInputs
		}
		return p.only("aspect_ratio resolution aigc_watermark")
	case "midjourney-8.2":
		if m.image != m.total() || m.image > 4 {
			return ErrInputs
		}
		if n, ok := p.integer("n", 4); !ok || n != 4 {
			return ErrParameters
		}
		return p.only("aspect_ratio clarity stylize chaos weird n aigc_watermark")
	case "elevenlabs-music-v2":
		if m.total() != 0 {
			return ErrInputs
		}
		return p.only("is_instrumental duration aigc_watermark")
	case "seed-audio-1.0-music", "seed-audio-1.0-speech":
		if m.video != 0 || m.total() > 3 {
			return ErrInputs
		}
		if to.Key == "seed-audio-1.0-speech" {
			return p.only("speed volume pitch sample_rate")
		}
		return p.only("input_mode format sample_rate speech_rate loudness_rate pitch_rate aigc_watermark metadata_watermark")
	case "seed-audio-1.5", "seed-audio-1.5-jimeng":
		if m.total() > 7 {
			return ErrInputs
		}
		return p.only("input_mode speaker_references target_language output_format sample_rate watermark speech_rate loudness_rate pitch_rate")
	case "seedance-2.6", "seedance-2.6-flash":
		return seedance(from, to, p, m)
	}
	return ErrMapping
}

func music(from, to Mapping, p parameters, m media) error {
	if m.total() != 0 {
		return ErrInputs
	}
	// The old bare API model defaults to instrumental, its auto alias to vocals.
	if _, provided := p["is_instrumental"]; !provided {
		p["is_instrumental"] = !strings.HasSuffix(from.Model, "-auto")
	}
	const common = "is_instrumental lyrics lyrics_optimizer aigc_watermark"
	if to.Route == "subscription" {
		if p["aigc_watermark"] == true {
			return ErrParameters
		}
		return p.only(common)
	}
	return p.only(common + " bitrate sample_rate")
}

func gemini(to Mapping, p parameters, m media) error {
	if m.total() != m.image || m.image > 14 || to.Key == "gemini-2.5-flash-image-preview" && m.image > 3 {
		return ErrInputs
	}
	if p["official_fallback"] == true {
		return ErrParameters
	}
	count, ok := p.integer("n", 1)
	if !ok || count < 1 || count > 4 {
		return ErrParameters
	}
	fields := "size nsfw_check"
	if to.Key == "gemini-3.1-flash-lite-image" {
		return p.only(fields)
	}
	if to.Key != "gemini-2.5-flash-image-preview" {
		fields += " resolution"
		res := p.str("resolution", "1K")
		if res != "1K" && res != "2K" && res != "4K" && !(res == "0.5K" && to.Key == "gemini-3.1-flash-image-preview") {
			return ErrParameters
		}
	}
	if to.Key == "gemini-3.1-flash-image-preview" {
		fields += " google_image_search google_search"
	}
	if to.Route == "api-extended" {
		if count != 1 {
			return ErrParameters
		}
		delete(p, "n")
		p["official_fallback"] = false
		return p.only(fields + " official_fallback")
	}
	p.dropDefault("official_fallback", false)
	return p.only(fields + " n")
}
