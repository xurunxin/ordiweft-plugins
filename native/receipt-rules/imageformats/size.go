package imageformats

import (
	"fmt"
	"math"
)

// PresetSize resolves product pixel budgets into legal Images API dimensions.
func PresetSize(tier, ratio string) (string, error) {
	budgets := map[string]float64{"1k": 1048576, "1080p": 2073600, "2k": 4194304, "4k": 8294400}
	area, ok := budgets[tier]
	if !ok {
		return "", fmt.Errorf("分辨率档位无效")
	}
	if ratio == "auto" {
		return "auto", nil
	}
	if ratio == "360" {
		h := min(1920, int(math.Sqrt(area/2)/16)*16)
		return fmt.Sprintf("%dx%d", h*2, h), nil
	}
	var a, b int
	if n, _ := fmt.Sscanf(ratio, "%d:%d", &a, &b); n != 2 || a <= 0 || b <= 0 || a > b*3 || b > a*3 {
		return "", fmt.Errorf("比例超出模型支持范围")
	}
	r := float64(a) / float64(b)
	w, h := math.Sqrt(area*r), math.Sqrt(area/r)
	scale := math.Min(1, 3840/math.Max(w, h))
	w *= scale
	h *= scale
	return fitSize(w, h)
}

func fitSize(w, h float64) (string, error) {
	if w <= 0 || h <= 0 || math.IsInf(w, 0) || math.IsInf(h, 0) || math.IsNaN(w) || math.IsNaN(h) {
		return "", fmt.Errorf("图片尺寸无效")
	}
	if w > h*3+0.000001 || h > w*3+0.000001 {
		return "", fmt.Errorf("参考图比例超出 1:3–3:1；请先裁剪或扩展画布")
	}
	scale := math.Min(1, math.Min(3840/math.Max(w, h), math.Sqrt(8294400/(w*h))))
	w *= scale
	h *= scale
	if w*h < 655360 {
		scale = math.Sqrt(655360 / (w * h))
		w *= scale
		h *= scale
	}
	wi, hi := int(math.Floor(w/16+0.5))*16, int(math.Floor(h/16+0.5))*16
	for wi*hi > 8294400 || wi > 3840 || hi > 3840 {
		if float64(wi)/float64(hi) > w/h {
			wi -= 16
		} else {
			hi -= 16
		}
	}
	for wi*hi < 655360 {
		if float64(wi)/float64(hi) < w/h {
			wi += 16
		} else {
			hi += 16
		}
	}
	if wi > hi*3 {
		wi = hi * 3
	}
	if hi > wi*3 {
		hi = wi * 3
	}
	for wi*hi < 655360 {
		wi += 16
		hi += 16
	}
	return fmt.Sprintf("%dx%d", wi, hi), nil
}
