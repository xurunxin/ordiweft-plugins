// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import "strings"

// QueueRule is scoped to one concrete provider, never to a retail alias.
// A zero concurrency means the supplier specifies only a request rate.
type QueueRule struct {
	Bucket      string
	Concurrency int
	IntervalMS  int
}

// QueueDefault fills missing manifest rules without changing signed releases.
// Sources, account assumptions and units are recorded in README.md.
func QueueDefault(provider, model, resolution string, images int) QueueRule {
	switch provider {
	case "volcengine-ark":
		switch model {
		case "doubao-seedance-2-5-260628", "doubao-seedance-2-0-260128":
			if strings.EqualFold(resolution, "4k") {
				return QueueRule{model + "/4k", 1, 4000}
			}
			fallthrough
		case "doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-mini-260615", "doubao-seedance-2-5-flash-261115":
			return QueueRule{model, 3, 334}
		case "doubao-seedream-5-5-261028":
			return QueueRule{model, 0, 1200}
		}
	case "dashscope":
		switch model {
		case "qwen-audio-4-tts", "qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-flash":
			return QueueRule{model, 100, 334}
		case "qwen-audio-3.1-tts-plus", "qwen-audio-3.0-tts-plus":
			return QueueRule{model, 30, 334}
		}
	case "minimax-api":
		switch model {
		case "MiniMax-H3", "MiniMax-H3-Highspeed", "MiniMax-H3-Lite", "MiniMax-H3-Max", "MiniMax-H3-Regeneration":
			return QueueRule{"h3-video", 30, 200}
		case "MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed":
			// 1000 images/minute per model. Leave room for the last batch of up to ten.
			return QueueRule{model, 0, 61 * min(10, max(1, images))}
		case "music-3.0", "music-2.6", "music-cover":
			return QueueRule{"music", 20, 500}
		case "speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo":
			return QueueRule{"t2a-v2", 0, 6000}
		case "voice-design":
			return QueueRule{model, 0, 3000}
		case "asr-1.0":
			return QueueRule{model, 2, 1000}
		}
	case "fish-audio":
		switch model {
		case "s2.1-pro", "drama-3":
			return QueueRule{"tts", 5, 1}
		case "voice-design-1":
			return QueueRule{"voice-design", 5, 1}
		}
	}
	return QueueRule{}
}
