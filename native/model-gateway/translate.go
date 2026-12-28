package gatewaycatalog

import (
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"
)

var (
	ErrMapping    = errors.New("没有匹配的已审核模型映射")
	ErrParameters = errors.New("该渠道不支持请求的参数组合")
	ErrInputs     = errors.New("该渠道不支持请求的素材或输入模式")
)

type media struct{ image, video, audio int }

func (m media) total() int { return m.image + m.video + m.audio }

// Translate projects one request onto an explicit destination. Inputs contain
// one kind ("image", "video", "audio") per asset, in submission order.
// The caller must still validate roles, durations, voice ownership, references
// and the live plugin schema. Never retry on ambiguous submission outcomes.
func Translate(from, to Mapping, params map[string]any, inputs []string) (map[string]any, error) {
	if from.Key != to.Key || !slices.Contains(mappings, from) || !slices.Contains(mappings, to) {
		return nil, ErrMapping
	}
	var m media
	for _, v := range inputs {
		switch v {
		case "image":
			m.image++
		case "video":
			m.video++
		case "audio":
			m.audio++
		default:
			return nil, ErrInputs
		}
	}
	p := parameters{}
	maps.Copy(p, params)
	if from.RouteField != "" {
		delete(p, from.RouteField)
	}
	for _, k := range []string{"generate_audio", "audio", "return_last_frame", "watermark", "aigc_watermark", "draft", "regeneration_draft", "web_search", "layer_decomposition", "nsfw_check", "text_recognition"} {
		if v, has := p[k]; has {
			if _, ok := v.(bool); !ok {
				return nil, ErrParameters
			}
		}
	}
	var err error
	switch from.Key {
	case "happywan", "happywan-prime":
		err = happyWan(from, to, p, m)
	case "seedance-2.5":
		err = seedance(from, to, p, m)
	case "seedream-5.5":
		err = seedream(from, to, p, m)
	case "MiniMax-H3":
		err = h3(from, to, p, m)
	default:
		err = speech(from, to, p, m)
	}
	if err != nil {
		return nil, err
	}
	if to.RouteField != "" {
		p[to.RouteField] = to.Route
	}
	return p, nil
}

type parameters map[string]any

func (p parameters) only(names string) error {
	fields := strings.Fields(names)
	for k, v := range p {
		if v == nil || !slices.Contains(fields, k) {
			return ErrParameters
		}
	}
	return nil
}

// alias is used only for scalar controls. Reject competing spellings with
// conflicting values instead of relying on map iteration order.
func (p parameters) alias(old, new string) bool {
	v, ok := p[old]
	if !ok {
		return true
	}
	switch v.(type) {
	case string, bool:
	default:
		return false
	}
	if prev, exists := p[new]; exists && prev != v {
		return false
	}
	p[new] = v
	delete(p, old)
	return true
}
func (p parameters) str(k, fallback string) string {
	v, ok := p[k]
	if !ok {
		return fallback
	}
	s, _ := v.(string)
	return s
}
func (p parameters) dropDefault(k string, def any) {
	if p[k] == def {
		delete(p, k)
	}
}
func (p parameters) integer(k string, fallback int) (int, bool) {
	v, ok := p[k]
	if !ok {
		return fallback, true
	}
	switch x := v.(type) {
	case int:
		return x, true
	case int64:
		return int(x), int64(int(x)) == x
	case float64:
		return int(x), float64(int(x)) == x
	case json.Number:
		n, err := strconv.Atoi(x.String())
		return n, err == nil
	}
	return 0, false
}

func ratioOK(s string) bool {
	switch s {
	case "adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16":
		return true
	}
	return false
}

// A single APIMart tagged frame could be either first or last. Do not infer
// its role from its position and accidentally change the request.
func videoMode(from, to Mapping, p parameters, m media) (string, error) {
	mode := p.str("input_mode", from.Mode)
	if _, has := p["input_mode"]; has && mode == "" {
		return "", ErrInputs
	}
	delete(p, "input_mode")
	if mode == "frames" {
		switch {
		case m.image == 2:
			mode = "first_last_frame"
		case from.Key == "seedance-2.5":
			mode = "first_frame"
		case from != to:
			return "", ErrInputs
		}
	}
	if mode == "" || mode == "auto" || mode == "reference" && m.total() == 0 && from.Provider == "minimax" && strings.HasPrefix(from.Key, "happywan") {
		mode = "text"
		if m.total() > 0 {
			mode = "reference"
		}
	}
	switch mode {
	case "text":
		if m.total() > 0 {
			return "", ErrInputs
		}
	case "first_frame", "last_frame", "frames":
		if m.image != 1 || m.total() != 1 {
			return "", ErrInputs
		}
	case "first_last_frame":
		if m.image != 2 || m.total() != 2 {
			return "", ErrInputs
		}
	case "reference_image":
		if m.image == 0 || m.image != m.total() {
			return "", ErrInputs
		}
	case "reference":
		if m.total() == 0 {
			return "", ErrInputs
		}
	case "edit", "extend":
		if m.video == 0 {
			return "", ErrInputs
		}
	default:
		return "", ErrInputs
	}
	if to.Provider == "apimart" {
		want := mode
		if isFrame(mode) {
			want = "frames"
		}
		if to.Key == "seedance-2.5" || to.Key == "MiniMax-H3" {
			switch mode {
			case "text", "reference", "reference_image":
				want = ""
			}
		}
		if want != to.Mode {
			return "", ErrInputs
		}
	}
	return mode, nil
}
func isFrame(mode string) bool { return mode == "frames" || strings.HasSuffix(mode, "_frame") }
