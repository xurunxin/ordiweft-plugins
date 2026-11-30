package aigc

import (
	"regexp"
	"strings"
)

var numberedReference = regexp.MustCompile(`\{\{(Image|Video|Audio) ([0-9]+)\}\}`)

const (
	ReferenceChineseNumbered      = "cn-numbered"
	ReferenceChineseAtNumbered    = "cn-at-numbered"
	ReferenceChineseShortNumbered = "cn-short-numbered"
	ReferenceEnglishAtNumbered    = "en-at-numbered"
	ReferenceKlingNumbered        = "kling-numbered"
)

var chineseReferenceKind = map[string]string{"Image": "图片", "Video": "视频", "Audio": "音频"}

// ProjectReferences converts canonical canvas and agent media references to
// the declared provider format. Explicit provider syntax is preserved.
func (p *PromptSpec) ProjectReferences(prompt string) string {
	if p == nil || p.ReferenceSyntax == "" {
		return prompt
	}
	return numberedReference.ReplaceAllStringFunc(prompt, func(token string) string {
		parts := numberedReference.FindStringSubmatch(token)
		kind, index := parts[1], parts[2]
		label := chineseReferenceKind[kind]
		switch p.ReferenceSyntax {
		case ReferenceChineseAtNumbered:
			return "@" + label + index
		case ReferenceKlingNumbered:
			return "<<<" + strings.ToLower(kind) + "_" + index + ">>>"
		case ReferenceEnglishAtNumbered:
			return "@" + kind + index
		case ReferenceChineseShortNumbered:
			if kind == "Image" {
				label = "图"
			}
		}
		return label + index
	})
}
