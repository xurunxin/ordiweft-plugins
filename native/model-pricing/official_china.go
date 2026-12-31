package modelpricing

import (
	"encoding/json"
	"errors"
	"html"
	"regexp"
	"strconv"
	"strings"
)

var pricingTabRE = regexp.MustCompile(`(?s)<Tab title="([^"]+)">(.*?)</Tab>`)
var pricingTableRE = regexp.MustCompile(`(?s)<table\b[^>]*>(.*?)</table>`)
var pricingRowRE = regexp.MustCompile(`(?s)<tr\b[^>]*>(.*?)</tr>`)
var pricingCellRE = regexp.MustCompile(`(?s)<t[dh]\b([^>]*)>(.*?)</t[dh]>`)
var pricingSpanRE = regexp.MustCompile(`(?i)rowspan\s*=\s*["{]?([0-9]+)`)
var pricingYuanRE = regexp.MustCompile(`^(?:原价)?([0-9]+(?:\.[0-9]+)?)元`)

func pricingText(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tagRE.ReplaceAllString(s, " "))), "")
}

// Expand the official table's rowspan cells before interpreting columns. A
// shifted/renamed unit or column never becomes a new tariff by position alone.
func pricingTableRows(table string) [][]string {
	type carry struct {
		value     string
		remaining int
	}
	spans := map[int]carry{}
	var out [][]string
	for _, row := range pricingRowRE.FindAllStringSubmatch(table, -1) {
		values := map[int]string{}
		for col, span := range spans {
			if span.remaining > 0 {
				values[col] = span.value
				span.remaining--
				spans[col] = span
			}
		}
		col := 0
		for _, cell := range pricingCellRE.FindAllStringSubmatch(row[1], -1) {
			for {
				if _, ok := values[col]; !ok {
					break
				}
				col++
			}
			value := pricingText(cell[2])
			values[col] = value
			if span := pricingSpanRE.FindStringSubmatch(cell[1]); span != nil {
				n, _ := strconv.Atoi(span[1])
				if n < 1 || n > 64 {
					return nil
				}
				spans[col] = carry{value, n - 1}
			}
			col++
		}
		if len(values) > 32 {
			return nil
		}
		line := make([]string, len(values))
		for col, value := range values {
			if col >= len(line) {
				return nil
			}
			line[col] = value
		}
		out = append(out, line)
	}
	return out
}

var aliyunRegions = map[string]string{"华北2（北京）": "cn-beijing", "新加坡": "ap-southeast-1", "美国（弗吉尼亚）": "us-east-1", "德国（法兰克福）": "eu-central-1", "日本（东京）": "ap-northeast-1", "中国香港": "cn-hongkong"}

func parseAliyunKlingV4(text string) (map[string]string, error) {
	out := map[string]string{}
	for _, table := range pricingTableRE.FindAllStringSubmatch(text, -1) {
		// This model family is only offered in Beijing. The price table is
		// currently a single table, outside the regional Tabs markup.
		if !strings.Contains(table[1], klingV4Video) || !strings.Contains(table[1], klingV4Omni) {
			continue
		}
		rows := pricingTableRows(table[1])
		if len(rows) == 0 || len(rows[0]) < 4 || rows[0][1] != "输出视频类型" || rows[0][2] != "输出视频分辨率" || rows[0][3] != "输出单价" {
			return nil, errors.New("official_pricing_structure")
		}
		for _, row := range rows[1:] {
			if len(row) != len(rows[0]) || !isKlingV4(row[0]) {
				continue
			}
			kind := "text"
			switch row[1] {
			case "有声视频", "有声视频（无参考视频）":
			case "有声视频（有参考视频）":
				kind = "video"
			default:
				return nil, errors.New("official_pricing_structure")
			}
			pixels := strings.ToLower(row[2])
			price := pricingYuanRE.FindStringSubmatch(row[3])
			if (pixels != "720p" && pixels != "1080p" && pixels != "4k") || price == nil || !strings.HasSuffix(row[3], "元/秒") {
				return nil, errors.New("official_pricing_units")
			}
			value, valid := publicNumber(price[1])
			key := RateKey("dashscope", strings.TrimPrefix(row[0], "kling/"), "cn-beijing/"+pixels+"/"+kind, "video_second")
			if !valid || (out[key] != "" && out[key] != value) {
				return nil, errors.New("official_pricing_duplicate")
			}
			out[key] = value
		}
	}
	if len(out) != 9 {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

func parseAliyunHappyWan(text string) (map[string]string, error) {
	out := map[string]string{}
	for _, tab := range pricingTabRE.FindAllStringSubmatch(text, -1) {
		region := aliyunRegions[tab[1]]
		if region == "" {
			continue
		}
		for _, table := range pricingTableRE.FindAllStringSubmatch(tab[2], -1) {
			rows := pricingTableRows(table[1])
			if len(rows) < 2 || len(rows[0]) < 4 || !strings.Contains(rows[0][0], "模型ID") {
				continue
			}
			header := map[string]int{}
			for col, label := range rows[0] {
				header[label] = col
			}
			for _, row := range rows[1:] {
				if len(row) != len(rows[0]) || !isHappyWan(row[0]) {
					continue
				}
				resolution := strings.ToLower(row[header["输出视频分辨率"]])
				if resolution != "480p" && resolution != "720p" && resolution != "1080p" {
					return nil, errors.New("official_pricing_resolution")
				}
				for label, unit := range map[string]string{"输入单价": "input_video_second", "输出单价": "video_second"} {
					col, ok := header[label]
					if !ok || !strings.HasSuffix(row[col], "元/秒") {
						return nil, errors.New("official_pricing_units")
					}
					price := pricingYuanRE.FindStringSubmatch(row[col])
					if price == nil {
						return nil, errors.New("official_pricing_currency")
					}
					value, ok := publicNumber(price[1])
					if !ok {
						return nil, errors.New("official_pricing_number")
					}
					key := RateKey("dashscope", row[0], region+"/"+resolution, unit)
					if old, exists := out[key]; exists && old != value {
						return nil, errors.New("official_pricing_duplicate")
					}
					out[key] = value
				}
			}
		}
	}
	if len(out) == 0 {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

func parseAliyun(text string) (map[string]string, error) {
	models := map[string]bool{}
	for _, m := range []string{"qwen-image-3.5", "qwen-image-3.0-pro", "qwen-image-3.0", "qwen-image-2.1-pro", "qwen-image-2.1-turbo", "wan2.7-image-pro", "wan2.7-image", "wan3.0-video", "wan3.0-video-prime", "qwen3-tts-flash", "qwen3-tts-vd-2026-01-26", "qwen3-tts-vc-2026-01-22", "qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus", "paraformer-realtime-v2", "qwen-audio-4-tts", "qwen-audio-4-asr"} {
		models[m] = true
	}
	out := map[string]string{}
	for _, tab := range pricingTabRE.FindAllStringSubmatch(text, -1) {
		region := aliyunRegions[tab[1]]
		if region == "" {
			continue
		}
		for _, table := range pricingTableRE.FindAllStringSubmatch(tab[2], -1) {
			rows := pricingTableRows(table[1])
			if len(rows) < 2 {
				continue
			}
			headers := rows[0]
			if len(headers) == 0 || !strings.Contains(headers[0], "模型ID") {
				continue
			}
			resolution, input, output, scope := -1, -1, -1, -1
			for i, h := range headers {
				if strings.Contains(h, "部署范围") {
					scope = i
				}
				if strings.Contains(h, "分辨率") {
					resolution = i
				}
				if strings.Contains(h, "输入单价") {
					input = i
				}
				if h == "输出单价" || h == "输入和输出单价" {
					output = i
				}
			}
			for _, row := range rows[1:] {
				if len(row) != len(headers) || !models[row[0]] {
					continue
				}
				// The regional Singapore endpoint uses the international price.
				// Global deployment is a separate SKU in the very same table.
				if region == "ap-southeast-1" && scope >= 0 && row[scope] != "国际" {
					continue
				}
				dimension := region
				if resolution >= 0 {
					dimension += "/" + strings.ToLower(row[resolution])
				}
				add := func(col int, unit, suffix string) error {
					if col < 0 {
						return nil
					}
					if strings.Contains(row[col], "限时") && !strings.HasPrefix(row[col], "原价") {
						return errors.New("official_pricing_discount_ambiguous")
					}
					price := pricingYuanRE.FindStringSubmatch(row[col])
					if price == nil {
						return errors.New("official_pricing_currency")
					}
					if suffix != "" && !strings.Contains(row[col], suffix) {
						return errors.New("official_pricing_units")
					}
					value, ok := publicNumber(price[1])
					if !ok {
						return errors.New("official_pricing_number")
					}
					key := RateKey("dashscope", row[0], dimension, unit)
					if old, ok := out[key]; ok && old != value {
						return errors.New("official_pricing_duplicate")
					}
					out[key] = value
					return nil
				}
				if strings.Contains(row[0], "image") {
					if e := add(output, "image", "元/张"); e != nil {
						return nil, e
					}
					if input >= 0 {
						if e := add(input, "input_image", "元/张"); e != nil {
							return nil, e
						}
					}
				} else if strings.HasPrefix(row[0], "wan3.0-video") {
					if e := add(output, "video_second", "元/秒"); e != nil {
						return nil, e
					}
				} else if row[0] == "paraformer-realtime-v2" || row[0] == "qwen-audio-4-asr" {
					if e := add(input, "audio_second", "元/秒"); e != nil {
						return nil, e
					}
				} else if row[0] == "qwen-audio-4-tts" {
					if e := add(input, "character", "元/万字符"); e != nil {
						return nil, e
					}
				} else if input >= 0 && strings.Contains(headers[input], "每万字符") {
					if e := add(input, "character", ""); e != nil {
						return nil, e
					}
				} else if input >= 0 && strings.Contains(headers[input], "每百万Token") {
					if e := add(input, "input_token", ""); e != nil {
						return nil, e
					}
					for i, h := range headers {
						if strings.Contains(h, "输出单价") {
							if e := add(i, "output_token", ""); e != nil {
								return nil, e
							}
						}
					}
				}
			}
		}
	}
	if out[RateKey("dashscope", "qwen-image-2.1-turbo", "cn-beijing", "image")] == "" || out[RateKey("dashscope", "wan3.0-video", "cn-beijing/720p", "video_second")] == "" {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

func parseDoubaoVoice(text string) (map[string]string, error) {
	marker := "window._ROUTER_DATA = "
	start := strings.Index(text, marker)
	if start < 0 {
		return nil, errors.New("official_pricing_structure")
	}
	var data any
	if e := json.NewDecoder(strings.NewReader(text[start+len(marker):])).Decode(&data); e != nil {
		return nil, e
	}
	markdown := ""
	var walk func(any)
	walk = func(v any) {
		switch v := v.(type) {
		case map[string]any:
			if s, ok := v["MDContent"].(string); ok && strings.Contains(s, "按调用后付费") {
				markdown = s
			}
			for _, child := range v {
				walk(child)
			}
		case []any:
			for _, child := range v {
				walk(child)
			}
		}
	}
	walk(data)
	i := strings.Index(markdown, "按调用后付费")
	if i < 0 {
		return nil, errors.New("official_pricing_structure")
	}
	markdown = markdown[i:]
	out := map[string]string{}
	for _, line := range strings.Split(markdown, "\n") {
		cells := strings.Split(line, "|")
		if len(cells) < 5 {
			continue
		}
		model, unit, suffix := "", "", ""
		label := strings.TrimSpace(cells[1])
		// The product name can include its English alias on the next line.
		if label == "豆包音频生成模型1.0<br><br>（Doubao\\-Seed\\-Audio\\-1.0）" || label == "豆包音频生成模型1.0<br><br>（Doubao-Seed-Audio-1.0）" {
			label = "豆包音频生成模型1.0"
		}
		switch label {
		case "豆包语音合成模型2.0":
			model, unit, suffix = "seed-tts-2.0", "character", "元/万字符"
		case "豆包音频生成模型1.0":
			model, unit, suffix = "seed-audio-1.0", "audio_second", "元/分钟"
		default:
			continue
		}
		if !strings.Contains(cells[2], "API调用") {
			continue
		}
		raw := strings.TrimSpace(cells[3])
		value, ok := publicNumber(strings.TrimSuffix(raw, suffix))
		if !ok || !strings.HasSuffix(raw, suffix) {
			return nil, errors.New("official_pricing_units")
		}
		provider := "doubao-speech"
		if unit == "audio_second" {
			provider = "doubao-audio"
		}
		out[RateKey(provider, model, "", unit)] = value
	}
	if len(out) != 2 {
		return nil, errors.New("official_pricing_structure")
	}
	return out, nil
}

// Exact row labels used by the public pricing tables, independent of a linked executor.
const klingV4Omni = "kling/kling-v4-omni-reference-video-generation"
const klingV4Video = "kling/kling-v4-video-generation"

func isKlingV4(id string) bool  { return id == klingV4Omni || id == klingV4Video }
func isHappyWan(id string) bool { return id == "happywan" || id == "happywan-prime" }
