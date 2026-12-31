package gatewaycatalog

// All model IDs below refer to pinned release manifests. A separate key keeps
// a provider-specific product out of automatic failover until equivalence is
// established. Draft finalization, H3 regeneration and other original-task
// actions intentionally have no mapping.
func addSecondBatch(add func(key, label, capability, provider, model, mode string, routes ...string), mini func(key, label, capability string)) {
	const image, video, music = "image.generate", "video.generate", "music.generate"
	for _, item := range []struct{ key, label, model, api string }{
		{"seedream-4.0", "Seedream 4.0", "doubao-seedream-4-0-250828", "seedream-4-0"},
		{"seedream-4.5", "Seedream 4.5", "doubao-seedream-4-5-251128", "seedream-4-5"},
		{"seedream-5.0-pro", "Seedream 5.0 Pro", "doubao-seedream-5-0-pro-260628", "seedream-5-0-pro"},
		{"seedream-5.0-flash", "Seedream 5.0 Flash", "doubao-seedream-5-0-flash-260915", "seedream-5-0-flash"},
	} {
		add(item.key, item.label, image, "volcengine", item.model, "", "cli", "api")
		add(item.key, item.label, image, "apimart", item.api, "", "api")
	}
	add("seedream-5.0-lite", "Seedream 5.0 Lite", image, "volcengine", "doubao-seedream-5-0-260128", "", "api")
	add("seedream-5.0-lite", "Seedream 5.0 Lite", image, "apimart", "seedream-5-0-lite", "", "api")
	add("seedream-5.0-jimeng", "Seedream 5.0 · 即梦", image, "volcengine", "doubao-seedream-5-0-260128", "", "cli")

	for _, item := range []struct{ key, label, model, api string }{
		{"seedance-2.0", "Seedance 2.0", "doubao-seedance-2-0-260128", "seedance-2.0"},
		{"seedance-2.0-fast", "Seedance 2.0 Fast", "doubao-seedance-2-0-fast-260128", "seedance-2.0-fast"},
		{"seedance-2.0-mini", "Seedance 2.0 Mini", "doubao-seedance-2-0-mini-260615", "seedance-2.0-mini"},
		{"seedance-2.5-flash", "Seedance 2.5 Flash", "doubao-seedance-2-5-flash-261115", "seedance-2-5-flash"},
	} {
		add(item.key, item.label, video, "volcengine", item.model, "", "cli", "api")
		add(item.key, item.label, video, "apimart", item.api, "", "api")
		add(item.key, item.label, video, "apimart", item.api+"-frames", "frames", "api")
		if item.key == "seedance-2.5-flash" {
			for _, mode := range []string{"edit", "extend"} {
				add(item.key, item.label, video, "apimart", item.api+"-"+mode, mode, "api")
			}
		}
	}
	add("seedance-2.6", "Seedance 2.6", video, "volcengine", "doubao-seedance-2-6-261215", "", "cli")
	add("seedance-2.6-flash", "Seedance 2.6 Flash", video, "volcengine", "doubao-seedance-2-6-flash", "", "cli")
	add("seed-audio-1.0-music", "Seed Audio 1.0 · 火山方舟", music, "volcengine", "seed-audio-1.0", "", "api")
	add("seed-audio-1.5", "Seed Audio 1.5 · 火山方舟", music, "volcengine", "doubao-seed-audio-1-5-261128", "", "api")
	add("seed-audio-1.5-jimeng", "Seed Audio 1.5 · 即梦", music, "volcengine", "doubao-seed-audio-1-5-261128", "", "cli")

	mini("MiniMax-H3-Image", "MiniMax H3 Image", image)
	mini("MiniMax-H3-Image-Highspeed", "MiniMax H3 Image Highspeed", image)
	mini("MiniMax-H3-Highspeed", "MiniMax H3 Highspeed", video)
	mini("MiniMax-H3-Lite", "MiniMax H3 Lite", video)
	mini("MiniMax-H3-Max", "MiniMax H3 Max", video)
	mini("music-3.0", "MiniMax Music 3.0", music)
	mini("voice-design", "MiniMax 音色设计", "voice.design")
	add("MiniMax-H3-Image", "MiniMax H3 Image", image, "apimart", "minimax-h3-image", "", "api")
	add("MiniMax-H3-Image-Highspeed", "MiniMax H3 Image Highspeed", image, "apimart", "minimax-h3-image-highspeed", "", "api")
	for _, variant := range []string{"Highspeed", "Lite"} {
		id, label := "MiniMax-H3-"+variant, "MiniMax H3 "+variant
		add(id, label, video, "apimart", id, "", "api")
		add(id, label, video, "apimart", id+"-frames", "frames", "api")
	}
	add("MiniMax-H3-Max", "MiniMax H3 Max", video, "apimart", "MiniMax-H3-Max", "", "api")
	add("MiniMax-H3-Max", "MiniMax H3 Max", video, "apimart", "MiniMax-H3-Max-frames", "frames", "api")
	add("qwen-audio-4-asr", "Qwen-Audio-4-ASR", "speech.transcribe", "dashscope", "qwen-audio-4-asr", "", "api")
	add("asr-1.0", "MiniMax ASR 1.0", "speech.transcribe", "minimax", "asr-1.0", "", "api")
	add("seed-audio-1.0-speech", "Seed Audio 1.0 · Design", "speech.generate", "minimax", "seed-audio-1.0", "", "subscription")
	for _, item := range []struct{ key, label, cap string }{
		{"nano_banana_2_flash", "Nano Banana 2 Flash · Design", image},
		{"nano_banana_2", "Nano Banana 2 · Design", image},
		{"midjourney-8.2", "Midjourney 8.2 · Design", image},
		{"elevenlabs-music-v2", "ElevenLabs Music v2", music},
		{"kling-avatar", "可灵数字人", video},
		{"music-cover", "MiniMax 翻唱", music},
	} {
		add(item.key, item.label, item.cap, "minimax", item.key, "", "subscription")
	}

	for _, item := range []struct{ key, label string }{
		{"qwen-image-3.5", "Qwen Image 3.5"},
		{"qwen-image-3.0", "Qwen Image 3.0"}, {"qwen-image-3.0-pro", "Qwen Image 3.0 Pro"},
		{"wan2.7-image", "Wan 2.7 Image"}, {"wan2.7-image-pro", "Wan 2.7 Image Pro"},
	} {
		for _, provider := range []string{"dashscope", "apimart"} {
			add(item.key, item.label, image, provider, item.key, "", "api")
		}
	}
	for _, item := range []struct{ key, label string }{{"wan3.0-video", "Wan 3.0 Video"}, {"wan3.0-video-prime", "Wan 3.0 Video Prime"}} {
		add(item.key, item.label, video, "minimax", item.key, "", "subscription")
		add(item.key, item.label, video, "dashscope", item.key, "", "api")
		add(item.key, item.label, video, "apimart", item.key, "", "api")
		add(item.key, item.label, video, "apimart", item.key+"-frames", "frames", "api")
	}
	add("kling-v3-omni-video", "可灵 3 Omni", video, "minimax", "kling-v3-omni-video", "", "subscription")
	add("kling-v3-omni-video", "可灵 3 Omni", video, "apimart", "kling-v3-omni", "", "api")
	add("kling-v4", "可灵 4", video, "dashscope", "kling/kling-v4-video-generation", "", "api")
	add("kling-v4", "可灵 4", video, "apimart", "kling-v4", "text", "api")
	add("kling-v4", "可灵 4", video, "apimart", "kling-v4-frames", "frames", "api")
	add("kling-v4-reference", "可灵 4 · 全能参考", video, "dashscope", "kling/kling-v4-omni-reference-video-generation", "", "api")
	add("kling-v4-reference", "可灵 4 · 全能参考", video, "apimart", "kling-v4-reference", "reference", "api")
	add("kling-4.5-preview", "可灵 4.5 预览", video, "volcengine", "kling-4.5-preview", "", "cli")
	add("kling-4.5-preview", "可灵 4.5 预览", video, "apimart", "kling-v4.5-preview", "text", "api")
	// APIMart's own model_variants.go identifies these billing interfaces.
	// Suffix conventions differ; a plain ID does not always mean official.
	add("gemini-nano-banana-2.1", "Nano Banana 2.1", image, "apimart", "gemini-nano-banana-2.1", "", "api-official")
	add("gemini-nano-banana-2.1", "Nano Banana 2.1", image, "apimart", "gemini-nano-banana-2.1-ext", "", "api-extended")
	add("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash Lite Image", image, "apimart", "gemini-3.1-flash-lite-image", "", "api")
	add("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash Lite Image", image, "apimart", "gemini-3.1-flash-lite-image-ext", "", "api-extended")
	for _, item := range []struct{ key, label string }{
		{"gemini-2.5-flash-image-preview", "Gemini 2.5 Flash Image Preview"},
		{"gemini-3-pro-image-preview", "Gemini 3 Pro Image Preview"},
		{"gemini-3.1-flash-image-preview", "Gemini 3.1 Flash Image Preview"},
	} {
		add(item.key, item.label, image, "apimart", item.key, "", "api-extended")
		add(item.key, item.label, image, "apimart", item.key+"-official", "", "api-official")
	}
}
