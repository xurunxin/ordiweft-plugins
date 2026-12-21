package modelpricing

import (
	"encoding/json"
	"errors"
	"html"
	"regexp"
	"strings"
	"time"
)

type officialSource struct {
	id, url string
	parse   func(string) (map[string]string, error)
}

var officialSources = []officialSource{
	{"gpt-6.1-sol", "https://developers.openai.com/api/docs/models/gpt-6.1-sol.md", parseOpenAISolReferencePrice},
	{"qwen3.8-flash", "https://help.aliyun.com/zh/model-studio/qwen3-8-flash.md", parseQwenFlashPrice},
	{"dashscope", "https://help.aliyun.com/zh/model-studio/model-pricing.md", parseAliyun},
	{"dashscope-happywan", "https://help.aliyun.com/zh/model-studio/model-pricing.md", parseAliyunHappyWan},
	{"dashscope-kling-v4", "https://help.aliyun.com/zh/model-studio/model-pricing.md", parseAliyunKlingV4},
	{"doubao-voice", "https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh", parseDoubaoVoice},
	{"fish-audio", "https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits.md", parseFish},
	{"minimax", "https://platform.minimax.cn/docs/pricing/overview.md", parseMiniMax},
	{"volcengine", "https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md", parseArk},
	{"gpt-image-2.6-flare", "https://developers.openai.com/api/docs/models/gpt-image-2.6-flare.md", parseOpenAIImage},
	{"gpt-image-2.6-sunburst", "https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst.md", parseOpenAIImage},
	{"gpt-image-2.5-flare", "https://developers.openai.com/api/docs/models/gpt-image-2.5-flare.md", parseOpenAIImage},
	{"gpt-image-2.5-sunburst", "https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst.md", parseOpenAIImage},
	// Legacy GPT Image 1.5, 1 Mini and ChatGPT Image Latest pages no longer
	// publish prices. Keep historical snapshots, but do not poll retired SKUs.
	{"breeze-tts-api", "https://breezeblue.ai/pricing", parseBreeze},
}

func parseBreeze(text string) (map[string]string, error) {
	plain := html.UnescapeString(tagRE.ReplaceAllString(text, " "))
	prices := regexp.MustCompile(`\$([0-9]+(?:\.[0-9]+)?)\s*/\s*1M characters`).FindAllStringSubmatch(plain, -1)
	if len(prices) == 0 || !strings.Contains(plain, "top-up credits") {
		return nil, errors.New("official_pricing_structure")
	}
	rate, ok := publicNumber(prices[0][1])
	if !ok {
		return nil, errors.New("official_pricing_units")
	}
	for _, price := range prices {
		if value, valid := publicNumber(price[1]); !valid || value != rate {
			return nil, errors.New("official_pricing_plan_ambiguous")
		}
	}
	out := map[string]string{}
	for _, model := range []string{"breeze-tts-2", "breeze-voice-design", "breeze-voice-clone"} {
		out[RateKey("breeze-tts-api", model, "", "billable_character")] = rate
	}
	return out, nil
}

func parseOpenAIImage(text string) (map[string]string, error) {
	model := ""
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, "Model ID: `") {
			model = strings.TrimSuffix(strings.TrimPrefix(line, "Model ID: `"), "`")
			break
		}
	}
	switch model {
	case "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-1.5", "gpt-image-1-mini", "chatgpt-image-latest":
	default:
		return nil, errors.New("official_pricing_model")
	}
	if !strings.Contains(text, "Model ID: `"+model+"`") || !strings.Contains(text, "### Text tokens") || !strings.Contains(text, "### Image tokens") {
		return nil, errors.New("official_pricing_units")
	}
	section := ""
	rates := map[string]string{}
	for _, line := range strings.Split(text, "\n") {
		if line == "### Text tokens" {
			section = "text"
		}
		if line == "### Image tokens" {
			section = "image"
		}
		cells := strings.Split(strings.TrimSpace(line), "|")
		if len(cells) != 5 || strings.TrimSpace(cells[3]) != "1M tokens" {
			continue
		}
		metric := strings.TrimSpace(cells[1])
		unit := ""
		if metric == "Input" && section == "text" {
			unit = "input_text_token"
		}
		if metric == "Input" && section == "image" {
			unit = "input_image_token"
		}
		if metric == "Output" && section == "image" {
			unit = "output_token"
		}
		if unit == "" {
			continue
		}
		if rate, ok := publicNumber(cells[2]); ok {
			rates[RateKey("gpt-image", model, "", unit)] = rate
		}
	}
	if len(rates) != 3 {
		return nil, errors.New("official_pricing_structure")
	}
	aliases := []string{}
	for _, alias := range []string{"gpt-image-2.5-flare-2026-09-08", "gpt-image-2.5-sunburst-2026-09-08"} {
		if strings.HasPrefix(alias, model+"-") && strings.Contains(text, "- `"+alias+"`") {
			aliases = append(aliases, alias)
		}
	}
	if model == "gpt-image-2.5-flare" && strings.Contains(text, "Token rates match GPT Image 2.") {
		aliases = append(aliases, "gpt-image-2", "gpt-image-2-2026-04-21")
	}
	for _, alias := range aliases {
		for _, unit := range []string{"input_text_token", "input_image_token", "output_token"} {
			rates[RateKey("gpt-image", alias, "", unit)] = rates[RateKey("gpt-image", model, "", unit)]
		}
	}
	return rates, nil
}

func RateKey(provider, model, dimension, unit string) string {
	return strings.Join([]string{provider, model, dimension, unit}, "/")
}

var numberRE = regexp.MustCompile(`^(?:[0-9]+)(?:\.[0-9]+)?$`)

func publicNumber(s string) (string, bool) {
	s = strings.TrimSpace(strings.Trim(strings.TrimSpace(s), "\\`*$¥￥"))
	if !numberRE.MatchString(s) {
		return "", false
	}
	n := json.Number(s)
	rates := Rates{Input: &n, Output: &n}
	if !normalizeRates(&rates) {
		return "", false
	}
	return string(*rates.Input), true
}

func parseFish(text string) (map[string]string, error) {
	if !strings.Contains(text, "UTF-8 bytes") || !strings.Contains(text, "USD") {
		return nil, errors.New("official_pricing_units")
	}
	out := map[string]string{}
	for _, line := range strings.Split(text, "\n") {
		cells := strings.Split(strings.TrimSpace(line), "|")
		if len(cells) != 4 {
			continue
		}
		model := strings.Trim(strings.TrimSpace(cells[1]), "` ")
		unit, per := "utf8_byte", " / M UTF-8 bytes"
		if model == "voice-design-1" {
			unit, per = "job", " / successful API request"
		}
		if model != "drama-3" && model != "s2.1-pro" && model != "s2.1-pro-free" && model != "voice-design-1" {
			continue
		}
		value := strings.TrimSpace(cells[2])
		if !strings.HasSuffix(value, per) {
			continue
		}
		rate, ok := publicNumber(strings.TrimSuffix(value, per))
		if !ok {
			continue
		}
		out[RateKey("fish-audio", model, "", unit)] = rate
	}
	// The former s2.1-pro-free row was discontinued. Its absence must not
	// invalidate the independently identified paid models or retarget s3.
	if out[RateKey("fish-audio", "s2.1-pro", "", "utf8_byte")] == "" || out[RateKey("fish-audio", "drama-3", "", "utf8_byte")] == "" || out[RateKey("fish-audio", "voice-design-1", "", "job")] == "" {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

var rowRE = regexp.MustCompile(`(?s)<tr[^>]*>(.*?)</tr>`)
var cellRE = regexp.MustCompile(`(?s)<td[^>]*>(.*?)</td>`)
var tagRE = regexp.MustCompile(`<[^>]*>`)

// miniMaxChinaQuote fixes the currency and channel to MiniMax's China API.
// The international catalog quotes USD. The caller holds c.mu.
func (c *Catalog) miniMaxChinaQuote(provider, model string) (Quote, bool) {
	model = strings.TrimPrefix(model, "minimax-cn/")
	if provider != "minimax-cn" || (model != "MiniMax-M3.1-Flash" && model != "MiniMax-M4") {
		return Quote{}, false
	}
	now := time.Now()
	checked := time.Date(2026, 11, 20, 16, 0, 0, 0, time.UTC)
	input, output, read := json.Number("1"), json.Number("4"), json.Number("0.1")
	if model == "MiniMax-M4" {
		checked = time.Date(2026, 12, 11, 16, 0, 0, 0, time.UTC)
		input, output, read = "5", "20", "0.30"
	}
	if s := c.official["minimax"]; !s.Checked.Before(checked) && !s.Checked.After(now) {
		i := s.Rates[RateKey(provider, model, "", "input_token")]
		o := s.Rates[RateKey(provider, model, "", "output_token")]
		r := s.Rates[RateKey(provider, model, "", "cache_read_token")]
		if i != "" && o != "" && r != "" {
			input, output, read, checked = json.Number(i), json.Number(o), json.Number(r), s.Checked
		}
	}
	cost := &Cost{Rates: Rates{Input: &input, Output: &output, CacheRead: &read}}
	q := Quote{Provider: provider, Model: model, Currency: "CNY", Source: "minimax.official", SourceURL: "https://platform.minimax.cn/docs/pricing/overview", CheckedAt: checked.UnixMilli(), Stale: now.Sub(checked) >= 24*time.Hour}
	if now.Sub(checked) <= 7*24*time.Hour && !checked.After(now) && normalizeCost(cost) {
		q.Cost = cost
	} else {
		q.Reason = "MiniMax 中国 API 价格待核实"
	}
	return q, true
}

func parseMiniMax(text string) (map[string]string, error) {
	if !strings.Contains(text, "元/百万 tokens") || !strings.Contains(text, "元/万字符") || !strings.Contains(text, "前 **5 张**免费") {
		return nil, errors.New("official_pricing_units")
	}
	out := map[string]string{}
	model := ""
	for _, row := range rowRE.FindAllStringSubmatch(text, -1) {
		cells := []string{}
		for _, cell := range cellRE.FindAllStringSubmatch(row[1], -1) {
			cells = append(cells, strings.TrimSpace(html.UnescapeString(tagRE.ReplaceAllString(cell[1], ""))))
		}
		if len(cells) == 5 {
			first := strings.Fields(strings.ReplaceAll(cells[0], "**", ""))
			if len(first) == 0 {
				continue
			}
			model = strings.TrimSuffix(first[0], "\\")
			cells = cells[1:]
		}
		if len(cells) != 4 || model != "MiniMax-H3" && model != "MiniMax-H3-Highspeed" && model != "MiniMax-H3-Lite" && model != "MiniMax-H3-Max" {
			continue
		}
		resolution := strings.TrimSpace(cells[0])
		if resolution != "480P" && resolution != "768P" && resolution != "2K" {
			continue
		}
		for i, unit := range []string{"video_second", "input_video_second", "extra_image"} {
			if !strings.HasPrefix(strings.TrimSpace(cells[i+1]), "¥") && !strings.HasPrefix(strings.TrimSpace(cells[i+1]), "￥") {
				continue
			}
			if rate, ok := publicNumber(cells[i+1]); ok {
				out[RateKey("minimax", model, resolution, unit)] = rate
			}
		}
	}
	for _, line := range strings.Split(text, "\n") {
		cells := strings.Split(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), ">")), "|")
		if len(cells) == 6 {
			id := strings.Trim(strings.TrimSpace(cells[1]), "`*")
			if id == "MiniMax-M3.1-Flash" || id == "MiniMax-M4" {
				for i, unit := range []string{"input_token", "output_token", "cache_read_token"} {
					if rate, ok := publicNumber(cells[i+2]); ok {
						out[RateKey("minimax-cn", id, "", unit)] = rate
					}
				}
			}
		}
		if len(cells) == 7 && strings.TrimSpace(cells[1]) == "MiniMax-H3-Regeneration" && strings.TrimSpace(cells[2]) == "768P → 2K" {
			for i, unit := range []string{"video_second", "input_video_second", "extra_image"} {
				if rate, ok := publicNumber(cells[i+3]); ok {
					out[RateKey("minimax", "MiniMax-H3-Regeneration", "2K", unit)] = rate
				}
			}
		}
		for _, id := range []string{"speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo"} {
			if strings.Contains(line, "| "+id) && len(cells) >= 5 {
				if rate, ok := publicNumber(cells[len(cells)-2]); ok {
					out[RateKey("minimax", id, "", "character")] = rate
				}
			}
		}
		if len(cells) == 6 {
			fields := strings.Fields(strings.ReplaceAll(cells[1], "**", ""))
			id := ""
			if len(fields) > 0 {
				id = fields[0]
			}
			if id == "MiniMax-H3-Image" || id == "MiniMax-H3-Image-Highspeed" {
				for i, unit := range []string{"input_token", "input_image_token", "output_token"} {
					if rate, ok := publicNumber(cells[i+2]); ok {
						out[RateKey("minimax", id, "", unit)] = rate
					}
				}
			}
		}
		if len(cells) == 4 {
			for _, model := range []string{"music-3.0", "music-2.6"} {
				if strings.Contains(strings.ToLower(cells[1]), model) {
					if rate, ok := publicNumber(cells[2]); ok {
						out[RateKey("minimax", model, "", "job")] = rate
					}
				}
			}
		}
		if len(cells) == 6 && strings.TrimSpace(cells[2]) == "Speech-to-Text" {
			if rate, ok := publicNumber(cells[4]); ok {
				out[RateKey("minimax", "asr-1.0", "", "audio_second")] = rate
			}
		}
	}
	if len(out) < 25 {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

func parseArk(text string) (map[string]string, error) {
	if !strings.Contains(text, "元/M token") || !strings.Contains(text, "输入不含视频") || !(strings.Contains(text, "输出图单价（元/张）") || strings.Contains(text, "输出图单价<br>元/张")) {
		return nil, errors.New("official_pricing_units")
	}
	out := map[string]string{}
	ids := map[string]string{"doubao-seedance-2.6": "doubao-seedance-2-6-261215", "doubao-seedance-2.6-flash": "doubao-seedance-2-6-flash", "doubao-seedance-2.5": "doubao-seedance-2-5-260628", "doubao-seedance-2.5-flash": "doubao-seedance-2-5-flash-261115", "doubao-seedance-2.0": "doubao-seedance-2-0-260128", "doubao-seedance-2.0-fast": "doubao-seedance-2-0-fast-260128", "doubao-seedance-2.0-mini": "doubao-seedance-2-0-mini-260615"}
	modernIDs := map[string]string{"Seedance 2.6": ids["doubao-seedance-2.6"], "Seedance 2.6 flash": ids["doubao-seedance-2.6-flash"], "Seedance 2.5": ids["doubao-seedance-2.5"], "Seedance 2.5 flash": ids["doubao-seedance-2.5-flash"], "Seedance 2.0": ids["doubao-seedance-2.0"], "Seedance 2.0 fast": ids["doubao-seedance-2.0-fast"], "Seedance 2.0 mini": ids["doubao-seedance-2.0-mini"]}
	for name, id := range ids {
		modernIDs[name] = id
	}
	modernModel := ""
	inVideoTable := false
	for _, line := range strings.Split(text, "\n") {
		header := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(line), "\\"))
		if header == "|^^ |^^ |输入不含视频 |输入包含视频 |" || header == "| | |输入不含视频 |输入包含视频 |" {
			inVideoTable = true
			continue
		}
		if !inVideoTable {
			continue
		}
		if !strings.HasPrefix(line, "|") {
			break
		}
		cells := strings.Split(line, "|")
		if len(cells) != 6 {
			continue
		}
		if label := strings.TrimSpace(cells[1]); label != "^^" {
			modernModel = modernIDs[label]
			if modernModel == "" {
				modernModel = modernIDs[strings.ToLower(label)]
			}
		}
		without, validWithout := publicNumber(cells[3])
		with, validWith := publicNumber(cells[4])
		if modernModel == "" || !validWithout || !validWith {
			continue
		}
		for _, res := range strings.Split(strings.ToLower(strings.TrimSpace(cells[2])), "、") {
			switch res {
			case "480p", "720p", "1080p", "4k":
				out[RateKey("volcengine", modernModel, res, "output_token")] = without
				out[RateKey("volcengine", modernModel, res+"+video", "output_token")] = with
			}
		}
	}
	model, resolution := "", ""
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, "|doubao-") {
			resolution = ""
			id := strings.TrimSpace(strings.Split(line, "|")[1])
			model = ids[id]
		}
		if model == "" {
			continue
		}
		if strings.Contains(line, "输出视频分辨率为") {
			resolution = "720p"
			if strings.Contains(line, "1080p") {
				resolution = "1080p"
			}
			if strings.Contains(line, "4K") {
				resolution = "4k"
			}
		}
		for _, mode := range []string{"输入不含视频", "输入包含视频"} {
			_, after, ok := strings.Cut(line, mode+"：")
			if !ok {
				continue
			}
			rate, ok := publicNumber(strings.TrimSpace(strings.Split(after, "|")[0]))
			if !ok {
				continue
			}
			suffix := resolution
			if mode == "输入包含视频" {
				suffix += "+video"
			}
			out[RateKey("volcengine", model, suffix, "output_token")] = rate
			if resolution == "720p" {
				out[RateKey("volcengine", model, strings.Replace(suffix, "720p", "480p", 1), "output_token")] = rate
			}
		}
	}
	if len(out) < 16 {
		return nil, errors.New("official_pricing_structure")
	}
	for _, spec := range []struct{ document, model string }{{"doubao-seedream-5-5", "doubao-seedream-5-5-261028"}, {"doubao-seedream-5-0-pro", "doubao-seedream-5-0-pro-260628"}} {
		block := officialRowBlock(text, spec.document)
		single, layers, _ := strings.Cut(block, "图层拆分场景")
		lowRE := regexp.MustCompile(`P ≤ 2\.61M：([0-9.]+)`)
		highRE := regexp.MustCompile(`(?:4\.63M：|P > 2\.61M：)([0-9.]+)`)
		if matches := lowRE.FindStringSubmatch(single); len(matches) == 2 {
			if rate, ok := publicNumber(matches[1]); ok {
				out[RateKey("volcengine", spec.model, "low", "image")] = rate
			}
		}
		if matches := highRE.FindStringSubmatch(single); len(matches) == 2 {
			if rate, ok := publicNumber(matches[1]); ok {
				out[RateKey("volcengine", spec.model, "high", "image")] = rate
			}
		}
		if layers != "" && spec.document == "doubao-seedream-5-0-pro" {
			for dimension, pattern := range map[string]*regexp.Regexp{"layers-low": lowRE, "layers-high": highRE} {
				if m := pattern.FindStringSubmatch(layers); len(m) == 2 {
					if rate, ok := publicNumber(m[1]); ok {
						out[RateKey("volcengine", spec.model, dimension, "image")] = rate
					}
				}
			}
		}
		inputRE := regexp.MustCompile(`(?:^\|[^|]+\|\s*|第 2 张起：)([0-9.]+)`)
		if matches := inputRE.FindStringSubmatch(block); len(matches) == 2 {
			if rate, ok := publicNumber(matches[1]); ok {
				out[RateKey("volcengine", spec.model, "", "input_image")] = rate
			}
		}
	}
	for _, spec := range []struct{ document, model string }{{"doubao-seedream-5-0-flash", "doubao-seedream-5-0-flash-260915"}, {"doubao-seedream-5-0-lite", "doubao-seedream-5-0-260128"}, {"doubao-seedream-4-5", "doubao-seedream-4-5-251128"}, {"doubao-seedream-4-0", "doubao-seedream-4-0-250828"}} {
		cells := strings.Split(strings.SplitN(officialRowBlock(text, spec.document), "\n", 2)[0], "|")
		if len(cells) >= 4 {
			if rate, ok := publicNumber(cells[3]); ok {
				out[RateKey("volcengine", spec.model, "", "image")] = rate
			}
		}
	}
	if strings.Contains(text, "任务类型 |输出单价<br>元/分钟") {
		block := officialRowBlock(text, "doubao-seed-audio-1-5")
		for _, line := range strings.Split(block, "\n") {
			cells := strings.Split(line, "|")
			if len(cells) != 5 {
				continue
			}
			dim, ok := map[string]string{"文生音频": "reference", "多模态参考生音频（输入不含视频）": "reference", "多模态参考生音频（输入包含视频）": "reference+video", "视频翻配": "dubbing", "音频分轨": "separate"}[strings.TrimSpace(cells[2])]
			if !ok {
				continue
			}
			if rate, ok := publicNumber(cells[3]); ok {
				k := RateKey("volcengine", ArkSeedAudio15, dim, "audio_second")
				if old := out[k]; old != "" && old != rate {
					return nil, errors.New("official_pricing_duplicate")
				}
				out[k] = rate
			}
		}
	}
	return out, nil
}

func officialRowBlock(text, id string) string {
	start := strings.Index(text, "|"+id+" |")
	if start < 0 {
		// Newer documentation uses human-readable names instead of IDs.
		name := map[string]string{
			"doubao-seedream-5-5": "Doubao-Seedream-5.5", "doubao-seedream-5-0-pro": "Doubao-Seedream-5.0-pro",
			"doubao-seedream-5-0-flash": "Doubao-Seedream-5.0-flash", "doubao-seedream-5-0-lite": "Doubao-Seedream-5.0-lite",
			"doubao-seedream-4-5": "Doubao-Seedream-4.5", "doubao-seedream-4-0": "Doubao-Seedream-4.0", "doubao-seed-audio-1-5": "Doubao-Seed-Audio-1.5",
		}[id]
		if name == "" {
			return ""
		}
		start = strings.Index(text, "|"+name+" |")
	}
	if start < 0 {
		return ""
	}
	block := text[start:]
	if end := strings.Index(strings.ToLower(block[1:]), "\n|doubao-"); end >= 0 {
		block = block[:end+1]
	}
	return block
}
