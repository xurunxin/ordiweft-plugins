package fishspeech

import (
	"regexp"
	"strings"
)

const (
	Provider     = "fish-audio"
	PromptFormat = "fish-tts"
	PromptSkill  = "prompt-fish-audio"
)

func HasScript(provider, model string) bool {
	return provider == Provider && Supported(model)
}

func ValidMode(mode string) bool { return mode == "compose" || mode == "annotate" }

func OptionalPrompt(provider, model, capability string) bool {
	return provider == Provider && model == "voice-clone" && capability == "voice.design"
}

func SpeakerCount(voices, audio int, parameters map[string]any) int {
	if voices > 0 {
		return voices
	}
	if audio > 0 {
		return 1
	}
	if ids, ok := parameters["speakers"].([]any); ok && len(ids) > 0 {
		return len(ids)
	}
	if id, ok := parameters["voice_id"].(string); ok && strings.TrimSpace(id) != "" {
		return 1
	}
	return 0
}

func MatchesRequest(text string) bool {
	value := strings.ToLower(text)
	for _, term := range []string{"fish audio", "audio fish", "fish-audio", "fishaudio", "drama 3", "drama-3", "drama3", "s2.1 pro", "s2.1-pro"} {
		if strings.Contains(value, term) {
			return true
		}
	}
	return false
}

func ValidCandidate(provider, model, field, mode, before, text string, speakers int) bool {
	if !HasScript(provider, model) || field != "promptBlocks" || !ValidMode(mode) || Validate(model, text, speakers) != nil {
		return false
	}
	return mode != "annotate" || Validate(model, before, speakers) == nil && Spoken(before) == Spoken(text)
}

var speakerMarker = regexp.MustCompile(`<\|speaker:[0-9]+\|>`)

// RewriteLiteral removes only supported speaker controls when checking a new
// composition. An annotation must retain the original spoken text exactly.
func RewriteLiteral(format, mode, text string) string {
	if format == PromptFormat && mode == "compose" {
		return speakerMarker.ReplaceAllString(text, "")
	}
	return text
}

func Instructions(mode string) string {
	base := "\n依据 prompt-fish-audio 和 context.prompt.model 编写有效语音脚本。speakerCount>0 时编号必须小于它，0 表示音色未绑定、最多16人，需在summary说明尚需匹配音色；不编造音色ID。保留原有素材引用标记及其顺序。"
	if mode == "annotate" {
		return base + "\n本轮是保留台词模式：只增删/调整支持的控制标记。去掉控制标记后，候选必须与原台词逐字相同，包括空白、标点、数字和语言；不得改写或续写正文。"
	}
	return base + "\n本轮是需求编排模式：context.prompt.before 是用户的自然语言需求或混合台词，将意图转为模型可直接表演的实际台词。把情绪、语速、意图放入方括号，将说话人映射为编号，删去不应朗读的元说明；可创作需求明确允许的台词。已有明确台词、姓名、事实和报价应保留，不把导演要求读出来。summary明确这是台词改写，说明角色与音色对应及需要用户确认的推断。不要声称音频已生成。"
}
