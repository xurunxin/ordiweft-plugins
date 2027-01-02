// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import "testing"

func TestQueueDefault(t *testing.T) {
	for _, tc := range []struct {
		provider, model, resolution string
		want                        QueueRule
	}{
		{"apimart", "MiniMax-H3", "", QueueRule{}},
		{"minimax-design", "MiniMax-H3", "", QueueRule{}},
		{"minimax-api", "MiniMax-H3-Lite", "", QueueRule{"h3-video", 30, 200}},
		{"minimax-api", "MiniMax-H3-Image", "", QueueRule{"MiniMax-H3-Image", 0, 610}},
		{"minimax-api", "music-3.0", "", QueueRule{"music", 20, 500}},
		{"minimax-api", "asr-1.0", "", QueueRule{"asr-1.0", 2, 1000}},
		{"volcengine-ark", "doubao-seedance-2-0-260128", "4K", QueueRule{"doubao-seedance-2-0-260128/4k", 1, 4000}},
		{"volcengine-ark", "doubao-seedance-2-0-260128", "720p", QueueRule{"doubao-seedance-2-0-260128", 3, 334}},
		{"dashscope", "qwen-audio-4-tts", "", QueueRule{"qwen-audio-4-tts", 100, 334}},
		{"fish-audio", "drama-3", "", QueueRule{"tts", 5, 1}},
	} {
		if got := QueueDefault(tc.provider, tc.model, tc.resolution, 10); got != tc.want {
			t.Fatal(tc, got)
		}
	}
}
