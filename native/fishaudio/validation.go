// Package fishaudio validates Fish Audio inputs and reads its public voice catalog.
package fishaudio

import (
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/fishspeech"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/assets"
)

const maxBytes = 40 << 20

var speakerTag = regexp.MustCompile(`<\|speaker:(\d+)\|>`)
var voiceID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

func text(v any) string { s, _ := v.(string); return s }
func stringsOf(v any) []string {
	var out []string
	if values, ok := v.([]any); ok {
		for _, v := range values {
			out = append(out, text(v))
		}
	}
	return out
}

func generation(manifest aigc.Manifest, r aigc.Request) (aigc.Generation, map[string]any, error) {
	var g aigc.Generation
	if err := aigc.ValidateGeneration(manifest, r); err != nil {
		return g, nil, err
	}
	_ = json.Unmarshal(r.Payload, &g)
	for _, m := range manifest.Models {
		if m.ID == g.Model {
			params, err := aigc.NormalizeParameters(m, g.Parameters)
			return g, params, err
		}
	}
	return g, nil, errors.New("model unavailable")
}

func selectedVoices(r aigc.Request, params map[string]any) []string {
	// Connected audio selects zero-shot cloning; manual ID drafts remain saved.
	if len(r.Inputs) > 0 {
		return nil
	}
	if len(r.Voices) > 0 {
		ids := []string{}
		for _, v := range r.Voices {
			ids = append(ids, v.ID)
		}
		return ids
	}
	if r.Voice != nil {
		return []string{r.Voice.ID}
	}
	if ids := stringsOf(params["speakers"]); len(ids) > 0 {
		return ids
	}
	if id := strings.TrimSpace(text(params["voice_id"])); id != "" {
		return []string{id}
	}
	return nil
}

func sample(data []byte) (string, error) {
	if len(data) == 0 || len(data) > maxBytes {
		return "", errors.New("参考录音不能为空或超过 40 MiB")
	}
	mime, seconds, err := assets.AudioInfo(data)
	if err != nil || seconds <= 0 || seconds > 60 {
		return "", errors.New("参考录音需为有效 WAV/MP3，且不超过 60 秒；建议 10–30 秒清晰单人录音")
	}
	if mime.Mime == "audio/wav" {
		return "wav", nil
	}
	if mime.Mime == "audio/mpeg" {
		return "mp3", nil
	}
	return "", errors.New("参考录音需为 WAV/MP3")
}

func Validate(manifest aigc.Manifest, r aigc.Request) error {
	g, params, err := generation(manifest, r)
	if err != nil {
		return err
	}
	return validateInputs(r, g, params)
}

func validateInputs(r aigc.Request, g aigc.Generation, params map[string]any) error {
	total := 0
	for _, in := range r.Inputs {
		if in.URL != "" || in.Kind != "audio" {
			return errors.New("Fish Audio 仅接受已上传的参考录音")
		}
		total += len(in.Data)
		if len(in.Data) > 0 {
			if _, err := sample(in.Data); err != nil {
				return err
			}
		}
	}
	if total > maxBytes {
		return errors.New("参考录音总大小不能超过 40 MiB")
	}
	switch g.Model {
	case "voice-clone":
		if len(r.Inputs) == 0 {
			return errors.New("请连接待克隆的录音，或选中的声音设计候选")
		}
		if strings.TrimSpace(text(params["title"])) == "" {
			return errors.New("请填写音色名称")
		}
		if texts := stringsOf(params["texts"]); len(texts) > 0 && len(texts) != len(r.Inputs) {
			return errors.New("参考原文数量必须和录音数量一致，或全部留空")
		}
	case "voice-design-1":
	case "drama-3", "s2.1-pro", "s2.1-pro-free":
		ids := selectedVoices(r, params)
		if len(ids) > 16 {
			return errors.New("最多支持 16 个说话人")
		}
		for _, id := range ids {
			if !voiceID.MatchString(id) {
				return errors.New("音色 ID 格式无效")
			}
		}
		if len(r.Inputs) > 0 && (r.Voice != nil || len(r.Voices) > 0 || len(ids) > 0) {
			return errors.New("参考录音和音色 ID 只能选择一种，请清空音色 ID 草稿或移除连线")
		}
		if len(r.Inputs) > 0 && strings.TrimSpace(text(params["reference_text"])) == "" {
			return errors.New("零样本克隆需要填写参考录音原文")
		}
		tags := speakerTag.FindAllStringSubmatch(g.Prompt, -1)
		if len(tags) != strings.Count(g.Prompt, "<|speaker:") {
			return errors.New("说话人标签格式应为 <|speaker:0|> 至 <|speaker:15|>")
		}
		if len(ids) > 1 && (!strings.HasPrefix(strings.TrimSpace(g.Prompt), "<|speaker:") || len(tags) == 0) {
			return errors.New("多说话人台词需以 <|speaker:0|> 等标签开头")
		}
		count := len(ids)
		if count == 0 {
			count = 1
		}
		if err := fishspeech.Validate(g.Model, g.Prompt, count); err != nil {
			return errors.New(err.Error())
		}
		for _, tag := range tags {
			index, _ := strconv.Atoi(tag[1])
			if index < 0 || index >= count {
				return errors.New("说话人标签超出本次音色列表；编号从 0 开始")
			}
		}
	default:
		return errors.New("未知 Fish Audio 模型")
	}
	return nil
}

// SingleVoiceID follows the same precedence as the canonical wire encoder.
// A recording cannot stand in for one part of a multi-speaker script.
func SingleVoiceID(r aigc.Request, params map[string]any) string {
	ids := selectedVoices(r, params)
	if len(ids) == 1 && ValidVoiceID(ids[0]) {
		return ids[0]
	}
	return ""
}
