// Package fishspeech validates the hosted Fish TTS script grammar without calling a provider.
package fishspeech

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

//go:embed format.json
var data []byte
var formats = func() struct {
	Models []string `json:"models"`
	Scopes []struct {
		ID string `json:"id"`
	} `json:"scopes"`
	Languages []string `json:"languages"`
} {
	var value struct {
		Models []string `json:"models"`
		Scopes []struct {
			ID string `json:"id"`
		} `json:"scopes"`
		Languages []string `json:"languages"`
	}
	if err := json.Unmarshal(data, &value); err != nil {
		panic(err)
	}
	return value
}()
var token = regexp.MustCompile(`\[[^\[\]\r\n]*\]|<\|[^<>\r\n]*\|>|</?[A-Za-z][A-Za-z0-9-]*>`)
var speaker = regexp.MustCompile(`^<\|speaker:[0-9]+\|>$`)

func Supported(model string) bool {
	for _, m := range formats.Models {
		if model == m {
			return true
		}
	}
	return false
}
func scope(name string) bool {
	for _, s := range formats.Scopes {
		if s.ID == name {
			return true
		}
	}
	return false
}
func language(name string) bool {
	for _, s := range formats.Languages {
		if s == name {
			return true
		}
	}
	return false
}

// speakerCount=0 permits an unbound draft of up to 16 speakers. Generation passes
// the actual count; the optimizer never invents voice IDs or changes their order.
func Validate(model, text string, speakerCount int) error {
	if !Supported(model) {
		return fmt.Errorf("不支持的 Fish TTS 模型")
	}
	limit := speakerCount
	if limit == 0 {
		limit = 16
	}
	if limit < 1 || limit > 16 {
		return fmt.Errorf("说话人数量无效")
	}
	stack := []string{}
	for _, part := range token.FindAllString(text, -1) {
		if strings.HasPrefix(part, "[") {
			if strings.TrimSpace(part[1:len(part)-1]) == "" {
				return fmt.Errorf("演绎指令不能为空")
			}
			continue
		}
		if strings.HasPrefix(part, "<|speaker:") {
			n, err := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(part, "<|speaker:"), "|>"))
			if !speaker.MatchString(part) || err != nil || n < 0 || n >= limit {
				return fmt.Errorf("说话人编号超出可用范围（从 0 开始）")
			}
			continue
		}
		if part == "<|phoneme_start|>" {
			if len(stack) >= 16 {
				return fmt.Errorf("指令嵌套过深")
			}
			stack = append(stack, "phoneme")
			continue
		}
		if part == "<|phoneme_end|>" {
			if len(stack) == 0 || stack[len(stack)-1] != "phoneme" {
				return fmt.Errorf("音素指令没有正确配对")
			}
			stack = stack[:len(stack)-1]
			continue
		}
		if strings.HasPrefix(part, "<|") {
			return fmt.Errorf("无法识别的 Fish 控制标记")
		}
		name := strings.Trim(part, "</>")
		if !scope(name) && !language(name) {
			return fmt.Errorf("不支持的指令包装：%s", name)
		}
		if model != "drama-3" {
			return fmt.Errorf("当前 S2.1 模型请使用方括号演绎指令，或切回 Drama 3 使用成对包装")
		}
		if strings.HasPrefix(part, "</") {
			if len(stack) == 0 || stack[len(stack)-1] != name {
				return fmt.Errorf("指令包装没有正确配对")
			}
			stack = stack[:len(stack)-1]
		} else {
			stack = append(stack, name)
			if len(stack) > 16 {
				return fmt.Errorf("指令嵌套过深")
			}
		}
	}
	if len(stack) > 0 {
		return fmt.Errorf("指令包装缺少结束标记")
	}
	remaining := token.ReplaceAllString(text, "")
	if strings.ContainsAny(remaining, "[]") || strings.Contains(remaining, "<|") {
		return fmt.Errorf("存在不完整的指令标记，请完成编辑或切换源码视图")
	}
	return nil
}

// Spoken is used only after successful validation; it removes control wrappers,
// never their enclosed words. Annotate mode compares the result byte for byte.
func Spoken(text string) string { return token.ReplaceAllString(text, "") }
