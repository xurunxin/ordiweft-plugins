package agentpolicy

import (
	"regexp"
	"strconv"
)

var h3AudioTag = regexp.MustCompile(`<Audio ([0-9]+)>`)

// H3 permits multiple references to the same bound audio, while retaining every previous tag.
func PreserveAudioTags(provider, model, mode, before, text string, audio int) (string, string, bool) {
	if provider == "apimart" && (model == "MiniMax-H3" || model == "MiniMax-H3-Max") && mode == "reference" {
		remaining := map[string]int{}
		for _, tag := range h3AudioTag.FindAllStringSubmatch(text, -1) {
			n, err := strconv.Atoi(tag[1])
			if err != nil || n < 1 || n > audio {
				return "", "", false
			}
			remaining[tag[0]]++
		}
		for _, tag := range h3AudioTag.FindAllString(before, -1) {
			remaining[tag]--
			if remaining[tag] < 0 {
				return "", "", false
			}
		}
		before = h3AudioTag.ReplaceAllString(before, "")
		text = h3AudioTag.ReplaceAllString(text, "")
	}
	return before, text, true
}
