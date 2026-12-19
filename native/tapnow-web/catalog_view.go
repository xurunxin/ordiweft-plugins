package tapnowweb

import (
	"fmt"
	"net/http"
	"sort"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

var webModeNames = map[string]string{
	"text_to_image":            "文生图",
	"image_to_image":           "参考生图",
	"text_to_video":            "文生视频",
	"image_to_video":           "首帧视频",
	"start_end_to_video":       "首尾帧视频",
	"reference_to_video":       "全能参考",
	"reference_video_to_video": "参考视频",
	"video_edit":               "视频编辑",
	"video_extend":             "视频延长",
	"digital_human":            "数字人",
}

var webFieldNames = map[string]string{
	"aspectRatio":           "比例",
	"imageSize":             "尺寸档",
	"quality":               "画质",
	"resolution":            "分辨率",
	"duration":              "时长（秒）",
	"times":                 "生成数量",
	"generateAudio":         "生成音频",
	"enableWebSearch":       "联网搜索",
	"enableGoogleSearch":    "Google 搜索",
	"enable_image_search":   "图片搜索",
	"thinking_level":        "思考强度",
	"background":            "背景",
	"targetWidth":           "自定义宽度",
	"targetHeight":          "自定义高度",
	"generateMode":          "生成质量",
	"generateMultiClip":     "多片段",
	"keepOriginalAudio":     "保留原音",
	"keep_original_sound":   "保留原声",
	"character_orientation": "朝向基准",
	"loop":                  "循环",
	"outputFormat":          "输出格式",
	"output_format":         "输出格式",
	"complexity":            "复杂度",
	"frame_count":           "动画帧数",
	"frame_duration_ms":     "每帧时长（毫秒）",
}

// CatalogLabels exposes the provider-owned display labels for dynamic catalog
// fields and modes through the generic status payload.
type CatalogLabels struct {
	Modes  map[string]string `json:"modes"`
	Fields map[string]string `json:"fields"`
}

func catalogLabels() CatalogLabels {
	modes := make(map[string]string, len(webModeNames))
	for key, value := range webModeNames {
		modes[key] = value
	}
	fields := make(map[string]string, len(webFieldNames))
	for key, value := range webFieldNames {
		fields[key] = value
	}
	return CatalogLabels{Modes: modes, Fields: fields}
}

func webFieldName(key string) string {
	if label := webFieldNames[key]; label != "" {
		return label
	}
	return key
}

func webModeName(id string) string {
	if label := webModeNames[id]; label != "" {
		return label
	}
	return id
}

func webFieldSummary(f Field) string {
	if len(f.Enum) > 0 {
		parts := make([]string, 0, len(f.Enum))
		for _, v := range f.Enum {
			parts = append(parts, fmt.Sprint(v))
		}
		return strings.Join(parts, " / ")
	}
	if f.Maximum != 0 {
		return fmt.Sprintf("%g–%g", f.Minimum, f.Maximum)
	}
	switch f.Type {
	case "boolean":
		return "开启 / 关闭"
	case "integer":
		return "整数"
	case "number":
		return "数值"
	default:
		return "文本"
	}
}

func webCatalogFields(mode Mode) []plugincontrol.CatalogFieldView {
	keys := make([]string, 0, len(mode.Fields))
	for key := range mode.Fields {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := []plugincontrol.CatalogFieldView{}
	for _, key := range keys {
		field := mode.Fields[key]
		visible := true
		conditions := []string{}
		conditionKeys := make([]string, 0, len(field.VisibleWhen))
		for k := range field.VisibleWhen {
			conditionKeys = append(conditionKeys, k)
		}
		sort.Strings(conditionKeys)
		for _, k := range conditionKeys {
			value := field.VisibleWhen[k]
			other, ok := mode.Fields[k]
			if ok && len(other.Enum) > 0 {
				match := false
				for _, candidate := range other.Enum {
					if fmt.Sprint(candidate) == fmt.Sprint(value) {
						match = true
						break
					}
				}
				if !match {
					visible = false
				}
			}
			conditions = append(conditions, fmt.Sprintf("%s = %v", webFieldName(k), value))
		}
		if !visible {
			continue
		}
		item := plugincontrol.CatalogFieldView{Label: webFieldName(key), Summary: webFieldSummary(field)}
		if field.Rule != nil {
			item.RuleNote = "随参数组合变化"
		}
		if len(conditions) > 0 {
			item.ConditionNote = "条件：" + strings.Join(conditions, "；")
		}
		out = append(out, item)
	}
	return out
}

func renderCatalogView(status Status) plugincontrol.CatalogView {
	catalog := status.Catalog
	if len(catalog.Models) == 0 {
		catalog = Baseline()
	}
	available, total := 0, len(catalog.Models)
	models := make([]plugincontrol.CatalogModelView, 0, len(catalog.Models))
	for _, model := range catalog.Models {
		usable := false
		modes := make([]plugincontrol.CatalogModeView, 0, len(model.Modes))
		for _, mode := range model.Modes {
			if mode.Reason == "" {
				usable = true
			}
			modes = append(modes, plugincontrol.CatalogModeView{ID: mode.ID, Label: webModeName(mode.ID), Reason: mode.Reason, Fields: webCatalogFields(mode)})
		}
		if !model.Hidden && usable {
			available++
		}
		statusText, tone := "不可用", "warn"
		if model.Hidden {
			statusText = "已隐藏"
		} else if usable {
			statusText, tone = "可用", "ok"
		}
		models = append(models, plugincontrol.CatalogModelView{ID: model.ID, Name: model.Name, Hidden: model.Hidden, Available: usable, Status: statusText, StatusTone: tone, ModeAction: "参数详情", Modes: modes})
	}
	observed := catalog.ObservedAt
	if observed == "" {
		observed = status.Catalog.ObservedAt
	}
	facts := []plugincontrol.CatalogFact{
		{Label: "可用 / 目录合计", Value: fmt.Sprintf("%d / %d", available, total)},
		{Label: "最后更新", Value: observed, Format: "datetime", EmptyValue: "尚未加载"},
	}
	return plugincontrol.CatalogView{
		Title:             "模型目录",
		Description:       "同步官网模型、支持参数和输入范围，保存并显示可用状态。",
		Facts:             facts,
		Action:            plugincontrol.ConnectionAction{ID: "refresh-catalog", Label: "获取模型列表并刷新", Method: http.MethodPost, Prefix: "admin", Path: "/refresh", Variant: "ghost", Icon: "refresh"},
		BusyLabel:         "正在获取模型…",
		ActionHint:        "仅查询公开目录，不提交生成",
		SuccessMessage:    "模型目录已更新，节点参数将同步刷新",
		SearchLabel:       "搜索 TapNow Web 模型",
		SearchPlaceholder: "搜索模型名称或 ID",
		EmptyText:         "没有匹配的模型。",
		Models:            models,
	}
}
