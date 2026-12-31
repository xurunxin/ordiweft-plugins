// SPDX-License-Identifier: Apache-2.0
package main

import (
	"errors"
	"regexp"
	"strings"
	"unicode"
)

var seedVoice = regexp.MustCompile("^(speaker://|file://voice-)[a-zA-Z0-9._-]+$")
var ssmlTag = regexp.MustCompile("<[^>]+>")

func speechCharacters(text string) int {
	count := 0
	for _, r := range text {
		count++
		if unicode.Is(unicode.Han, r) {
			count++
		}
	}
	return count
}

func normalizeAudioOptions(spec modelSpec, body map[string]any, files []attachment, images int) error {
	switch spec.Model.ID {
	case "qwen-audio-4-tts":
		text, _ := body["prompt"].(string)
		if body["enable_ssml"] == true {
			text = ssmlTag.ReplaceAllString(text, "")
		}
		instruction, _ := body["instruction"].(string)
		if speechCharacters(text) > 20000 || speechCharacters(instruction) > 100 {
			return errors.New("Qwen Audio 4 正文或指令过长，汉字按两个字符计算")
		}
		if lang, ok := body["language"].(string); ok {
			body["language_hints"] = []string{lang}
			delete(body, "language")
		}
		if cfg, ok := body["audio_config"].(map[string]any); ok && body["output_format"] == "opus" && (cfg["sample_rate"] == float64(22050) || cfg["sample_rate"] == float64(44100)) {
			return errors.New("Opus 不支持 22050 和 44100 Hz")
		}
	case "qwen-audio-4-asr":
		if rows, ok := body["vocabulary"].([]any); ok {
			vocab := map[string]any{}
			for _, row := range rows {
				fields, _ := row.(map[string]any)
				word, _ := fields["word"].(string)
				if strings.TrimSpace(word) == "" || vocab[word] != nil {
					return errors.New("热词不可重复或为空")
				}
				vocab[word] = fields["weight"]
			}
			body["vocabulary"] = vocab
		}
	case "acemusic":
		lyrics, _ := body["lyrics"].(string)
		if body["with_timestamps"] == true && (body["instrumental"] == true || strings.TrimSpace(lyrics) == "") {
			return errors.New("歌词时间轴需要填写歌词并关闭纯音乐")
		}
		if abc, _ := body["abc"].(string); len(abc) > 204800 {
			return errors.New("ABC 参考谱不能超过 200 KB")
		}
		body["formats"] = []any{body["format"]}
		delete(body, "format")
	case "seed-audio-1.5":
		voices, _ := body["voices"].([]any)
		count := len(voices)
		for _, file := range files {
			if file.ref.Kind == "audio" {
				count++
			}
		}
		if count > 6 {
			return errors.New("参考音频和音色合计最多 6 项")
		}
		for _, voice := range voices {
			raw, _ := voice.(string)
			if !seedVoice.MatchString(raw) {
				return errors.New("无效的 Seed Audio 音色地址")
			}
		}
		if images > 0 && len(files)+len(voices) > 1 {
			return errors.New("Seed Audio 参考图不可与音视频混用")
		}
	case "seed-audio-1.5-dubbing":
		body["dubbing_config"] = map[string]any{"target_language": body["target_language"], "dialogue_enhancement": body["dialogue_enhancement"]}
		delete(body, "target_language")
		delete(body, "dialogue_enhancement")
	}
	return nil
}
