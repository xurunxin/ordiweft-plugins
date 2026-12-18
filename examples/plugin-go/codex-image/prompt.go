package main

import (
	"regexp"
	"strings"
)

// applyPromptPolicy owns the subscription model's prompt semantics. The host
// transports semantic parameters; only the adapter decides how the upstream
// image endpoint receives aspect-ratio and style constraints.
var codexRatio = map[string]string{
	"1:1": "1:1", "2:1": "2:1", "4:3": "4:3", "3:4": "3:4", "5:4": "5:4", "4:5": "4:5",
	"3:2": "3:2", "2:3": "2:3", "360": "2:1", "16:9": "16:9", "9:16": "9:16",
	"21:9": "21:9", "9:21": "9:21",
}

var canonicalReference = regexp.MustCompile(`\{\{(Image|Video|Audio) ([0-9]+)\}\}`)

func applyPromptPolicy(prompt string, parameters map[string]any) string {
	prompt = canonicalReference.ReplaceAllStringFunc(prompt, func(token string) string {
		parts := canonicalReference.FindStringSubmatch(token)
		return strings.ToLower(parts[1]) + " " + parts[2]
	})
	ratio, _ := parameters["ratio"].(string)
	if resolved := codexRatio[ratio]; ratio != "auto" && resolved != "" {
		prompt += "\n\n\u753b\u9762\u6bd4\u4f8b\u8981\u6c42\uff1a" + resolved + "\uff08\u5bbd:\u9ad8\uff09\u3002\u8bf7\u6309\u6b64\u6bd4\u4f8b\u6784\u56fe\u5e76\u751f\u6210\u5b8c\u6574\u753b\u9762\uff0c\u4e0d\u6dfb\u52a0\u8fb9\u6846\u6216\u7559\u767d\u6765\u6a21\u62df\u6bd4\u4f8b\u3002"
	}
	if style, ok := parameters["style"].(string); ok && style != "" && !strings.ContainsAny(style, "\x00") {
		prompt += "\n\u89c6\u89c9\u98ce\u683c\uff1a" + style
	}
	return prompt
}
