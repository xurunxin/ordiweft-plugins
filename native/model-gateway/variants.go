// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import (
	"net/url"
	"slices"
	"strings"
)

// Use the pre-existing standard price binding for the same operation only.
// Legacy standalone Ext keys keep their original grants and prices.
func sharedOperation(m Mapping) (string, bool) {
	switch m.Key {
	case "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst",
		"gemini-nano-banana-3", "gemini-nano-banana-3-svg", "gemini-nano-banana-3-upscale":
		return m.Key, true
	case "grok-imagine-image-2.0", "grok-imagine-video-1.5":
		if m.Mode == "frames" {
			return m.Model, true
		}
		if m.Model == "grok-imagine-image-2.0-reference" {
			return m.Model, true
		}
		return m.Key, true
	case "gemini-omni-1.1-flash", "gemini-omni-1.2-flash":
		if m.Mode == "reference" {
			return m.Key, true
		}
		if m.Mode == "first_frame" {
			return m.Key + "-frames", true
		}
		return m.Key + "-" + m.Mode, true
	}
	return "", false
}

func projectVariant(from, to Mapping, p parameters, m media) error {
	ext := to.Route == "api-extended"
	n, ok := p.integer("n", 1)
	if !ok || n < 1 {
		return ErrParameters
	}
	switch to.Key {
	case "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
		newer := strings.HasPrefix(to.Key, "gpt-image-2.6-")
		if n > 4 || ext && newer && n != 1 {
			return ErrParameters
		}
		if from.Provider == "gpt-image" {
			p.dropDefault("stream", false)
			p.dropDefault("custom_resolution", false)
			p.dropDefault("edit_overlay", "none")
			p.dropDefault("aspect_ratio", "auto")
			p.dropDefault("resolution_tier", "1k")
			if i, ok := p.integer("partial_images", 0); ok && i == 0 {
				delete(p, "partial_images")
			}
		}
		if s, exists := p["resolution"]; exists {
			v, ok := s.(string)
			if !ok {
				return ErrParameters
			}
			v = strings.ToLower(v)
			if ext && !newer {
				v = strings.ToUpper(v)
			}
			p["resolution"] = v
		}
		if ext {
			if !slices.Contains(strings.Fields("auto 1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9"), p.str("size", "auto")) {
				return ErrParameters
			}
			p.dropDefault("moderation", "auto")
			p.dropDefault("background", "auto")
			if !newer {
				p.dropDefault("quality", "auto")
				p.dropDefault("output_format", "png")
			}
			if p["output_format"] == "gif" && (m.image != 0 || p.str("size", "auto") != "auto") {
				return ErrParameters
			}
			if p["output_format"] == "svg" || p["svg"] != nil {
				return ErrParameters
			}
		}
	case "gemini-nano-banana-3", "gemini-nano-banana-3-svg", "gemini-nano-banana-3-upscale":
		if ext {
			if n != 1 || !p.alias("size", "aspect_ratio") || !p.alias("google_image_search", "image_search") {
				return ErrParameters
			}
			delete(p, "n")
		} else if !p.alias("aspect_ratio", "size") || !p.alias("image_search", "google_image_search") {
			return ErrParameters
		}
		if to.Key != "gemini-nano-banana-3" {
			return nil
		}
		if p["background"] == "transparent" && p.str("output_format", "png") != "png" {
			return ErrParameters
		}
		docs := []string{}
		switch list := p["document_urls"].(type) {
		case []any:
			for _, item := range list {
				s, ok := item.(string)
				if !ok {
					return ErrParameters
				}
				docs = append(docs, s)
			}
		case []string:
			docs = list
		case nil:
		default:
			return ErrParameters
		}
		for _, s := range docs {
			u, err := url.Parse(s)
			if err != nil || u.Host == "" || u.Scheme != "https" && u.Scheme != "http" || ext && strings.HasSuffix(strings.ToLower(u.Path), ".txt") {
				return ErrParameters
			}
		}
		if p["image_search"] == true || p["google_image_search"] == true {
			p["google_search"] = true
		}
		media := len(docs) > 0 || m.video > 0
		search, layers := p["google_search"] == true, p["layer_decomposition"] == true
		if n > 4 || n > 1 && (p["resolution"] == "8K" || search || media || layers) || !ext && (media && (layers || search) || layers && (search || m.image != 1)) {
			return ErrParameters
		}
		if layers && (p.str("output_format", "png") != "png" || p.str("background", "auto") != "auto") {
			return ErrParameters
		}
	case "grok-imagine-image-2.0", "grok-imagine-video-1.5":
		if from.Route == to.Route && from != to {
			return ErrMapping
		}
		if from.Mode == "frames" || to.Mode == "frames" {
			if from != to {
				return ErrInputs
			}
			return nil
		}
		if ext {
			if !p.alias("aspect_ratio", "size") {
				return ErrParameters
			}
			if to.Capability == "video.generate" {
				if (m.image == 0) != (to.Mode == "text") {
					return ErrInputs
				}
			} else if n > 12 || m.image > 0 && n != 1 || p["resolution"] != nil {
				return ErrParameters
			}
		} else {
			if !p.alias("size", "aspect_ratio") {
				return ErrParameters
			}
			if to.Capability == "image.generate" && from != to && (m.image == 0) != (to.Mode == "text") {
				return ErrInputs
			}
		}
	case "gemini-omni-1.1-flash", "gemini-omni-1.2-flash":
		if from.Mode != to.Mode && !(m.image == 1 && m.total() == 1 &&
			(from.Mode == "frames" && to.Mode == "first_frame" || from.Mode == "first_frame" && to.Mode == "frames")) {
			return ErrInputs
		}
		if to.Key == "gemini-omni-1.1-flash" && ext {
			duration, ok := p.integer("duration", 6)
			if !ok || !slices.Contains([]int{4, 6, 8, 10}, duration) || p["resolution"] == "360p" {
				return ErrParameters
			}
		}
	}
	return nil
}

// Variant describes a reviewed execution target to clients. Aliases map a
// common field to a wire field. Zero limits leave the live schema in charge.
type Variant struct {
	SharedAlias     bool              `json:"sharedAlias,omitempty"`
	Mode            string            `json:"mode"`
	Aliases         map[string]string `json:"aliases,omitempty"`
	ImageBytes      int64             `json:"imageBytes,omitempty"`
	TotalImageBytes int64             `json:"totalImageBytes,omitempty"`
	SingleOutput    bool              `json:"singleOutput,omitempty"`
}

func ExecutionVariant(m Mapping) *Variant {
	if _, ok := sharedOperation(m); !ok || !Additional(m) {
		return nil
	}
	v := &Variant{Mode: m.Mode, SharedAlias: SharedAlias(m)}
	if m.Provider != "apimart" {
		return v
	}
	ext := m.Route == "api-extended"
	switch m.Key {
	case "gemini-nano-banana-3", "gemini-nano-banana-3-svg", "gemini-nano-banana-3-upscale":
		if ext {
			v.Aliases = map[string]string{"size": "aspect_ratio", "google_image_search": "image_search"}
			if m.Key != "gemini-nano-banana-3-upscale" {
				v.ImageBytes = 10_000_000
			}
			v.SingleOutput = m.Key == "gemini-nano-banana-3"
		} else {
			v.ImageBytes = 20_000_000
			v.TotalImageBytes = 64_000_000
		}
	case "grok-imagine-image-2.0", "grok-imagine-video-1.5":
		if ext {
			v.Aliases = map[string]string{"aspect_ratio": "size"}
		}
	case "gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
		v.SingleOutput = ext
	}
	return v
}

// An Ext editor that combines text and references must still select the
// existing reference-image tariff for an image-bearing request.
func RetailOperation(m Mapping, inputs []string) string {
	if m.Key == "grok-imagine-image-2.0" && m.Route == "api-extended" && slices.Contains(inputs, "image") {
		return m.Key + "-reference"
	}
	return PricingMode(m)
}

// SharedAlias marks a new route for a model with a pre-existing standalone
// product. Its cutover group and historical intent still belong to that product.
func SharedAlias(m Mapping) bool {
	if m.Provider != "apimart" || m.Route != "api-extended" || !Additional(m) {
		return false
	}
	if _, ok := sharedOperation(m); !ok {
		return false
	}
	return slices.ContainsFunc(additions, func(d additionalSpec) bool {
		return d.Provider == m.Provider && d.Model == m.Model && d.Capability == m.Capability &&
			d.Key != m.Key && d.Route == "api"
	})
}

// RetailSibling allows metering dimensions to be reused across a reviewed
// pair when an execution-only option excludes one side. It confers no right
// to execute and never crosses providers or operations.
func RetailSibling(a, b Mapping, inputs []string) bool {
	if a.Provider != "apimart" || a.Provider != b.Provider || a.Key != b.Key ||
		a.Capability != b.Capability || a.Route == b.Route || !Additional(a) || !Additional(b) {
		return false
	}
	if _, ok := sharedOperation(a); !ok || RetailOperation(a, inputs) != RetailOperation(b, inputs) {
		return false
	}
	for _, target := range []Mapping{a, b} {
		if target.Key == "grok-imagine-video-1.5" && target.Route == "api-extended" &&
			(target.Mode == "text") != (len(inputs) == 0) {
			return false
		}
		if _, err := Translate(target, target, nil, inputs); err != nil {
			return false
		}
	}
	return true
}
