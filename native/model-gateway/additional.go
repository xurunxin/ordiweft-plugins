// SPDX-License-Identifier: Apache-2.0
package gatewaycatalog

import (
	"maps"
	"slices"
	"strings"
)

//go:generate go run ./cmd/inventory

// The adapter defines the mode identity and media envelope. The host
// additionally validates the exact live schema, media roles and authorizations.
type additionalSpec struct {
	Mapping
	fields, kinds        string
	minInputs, maxInputs int
	minKinds, maxKinds   [3]int
}

var additionalByMapping = func() map[Mapping]*additionalSpec {
	out := make(map[Mapping]*additionalSpec, len(additions))
	for i := range additions {
		d := &additions[i]
		out[d.Mapping] = d
	}
	return out
}()

// Additional identifies exactly the reviewed phase-three source declarations.
// Pending approval is the default even at the pinned version.
func Additional(m Mapping) bool { return additionalByMapping[m] != nil }

// PricingMode separates non-interchangeable operations that happen to use
// the same media kinds. Empty preserves the existing shared price binding.
func PricingMode(m Mapping) string {
	if !Additional(m) {
		return ""
	}
	switch m.Key {
	case "gpt-image-1", "gpt-image-1.5", "gpt-image-2", "veo3.1-fast", "veo3.1-quality", "s2.1-pro":
		return ""
	}
	if operation, ok := sharedOperation(m); ok {
		return operation
	}
	return m.Model
}

// SafeParameters converts a saved intent to a fresh gateway request. Only the
// gateway may choose an alternate channel. Translate reintroduces an explicit
// false on the physical routes requiring it. Never rewrite past receipts.
func SafeParameters(m Mapping, params map[string]any) map[string]any {
	out := make(map[string]any, len(params))
	maps.Copy(out, params)
	if m.Provider == "apimart" && slices.Contains(mappings, m) {
		delete(out, "official_fallback")
	}
	return out
}

func (d *additionalSpec) accepts(m media) bool {
	if m.total() < d.minInputs || m.total() > d.maxInputs {
		return false
	}
	allowed := strings.Fields(d.kinds)
	for i, n := range []int{m.image, m.video, m.audio} {
		if n > 0 && !slices.Contains(allowed, [3]string{"image", "video", "audio"}[i]) {
			return false
		}
		if n < d.minKinds[i] || d.maxKinds != [3]int{} && n > d.maxKinds[i] {
			return false
		}
	}
	return true
}

// A shared editor family never makes two operations interchangeable. E.g.
// Suno tags, lyrics and music all take text; only their own IDs are valid.
// The only cross-route pairs here are explicitly reviewed API variants.
func additional(from, to Mapping, p parameters, m media) error {
	d := additionalByMapping[to]
	if d == nil || !Additional(from) || from.Capability != to.Capability {
		return ErrMapping
	}
	if _, ok := sharedOperation(to); ok && to.Provider == "apimart" && (from.Provider == "apimart" || to.Route == "api-extended") {
		if !d.accepts(m) {
			return ErrInputs
		}
		if err := projectVariant(from, to, p, m); err != nil {
			return err
		}
		return p.only(d.fields)
	}
	if from.Provider != to.Provider {
		// Only reviewed fields of identical GPT operations may cross providers.
		if !(from.Provider == "gpt-image" && to.Provider == "apimart" || from.Provider == "apimart" && to.Provider == "gpt-image") || (from.Model != to.Model && to.Key != "gpt-image-2" && to.Key != "gpt-image-1.5") {
			return ErrMapping
		}
		if m.image > 16 {
			return ErrInputs
		}
		// Do not confuse a provider aspect ratio with an explicit pixel size.
		if size, has := p["size"]; has && size != "auto" {
			return ErrParameters
		}
		if n, ok := p.integer("n", 1); !ok || n < 1 || n > 4 {
			return ErrParameters
		}
		fields := "quality size n background output_format output_compression moderation"
		if to.Key == "gpt-image-2.6-flare" || to.Key == "gpt-image-2.6-sunburst" {
			// Both editors materialize defaults before gateway selection.
			// Strip only inactive switches and equivalent auto/1K presets.
			// Non-default values stay in the map and fail the allowlist.
			if from.Provider == "gpt-image" {
				for field, value := range map[string]any{
					"stream": false, "custom_resolution": false, "edit_overlay": "none",
					"resolution_tier": "1k", "aspect_ratio": "auto",
				} {
					if p[field] == value {
						delete(p, field)
					}
				}
				if n, ok := p.integer("partial_images", 0); ok && n == 0 {
					delete(p, "partial_images")
				}
			} else if p["resolution"] == "1k" {
				delete(p, "resolution")
			}
			fields += " complexity"
		}
		if err := p.only(fields); err != nil {
			return err
		}
	}
	if !d.accepts(m) {
		return ErrInputs
	}
	if p["official_fallback"] == true {
		return ErrParameters
	}
	if to.Provider == "gpt-image" {
		if n, ok := p.integer("n", 1); !ok || n < 1 || n > 10 || from.Provider != to.Provider && n > 4 {
			return ErrParameters
		}
		if m.total() > 0 && (p["output_format"] == "svg" || p["output_format"] == "gif") {
			return ErrInputs
		}
		if p["edit_overlay"] == "mask" || p["edit_overlay"] == "markup" {
			if m.image < 2 || m.image > 17 {
				return ErrInputs
			}
		} else if m.image > 16 {
			return ErrInputs
		}
		return p.only(d.fields)
	}
	switch to.Key {
	case "s2.1-pro":
		// Both tiers use the same Fish speech and zero-shot schemas.
	case "gpt-image-1", "gpt-image-1.5", "gpt-image-2":
		n, ok := p.integer("n", 1)
		if !ok || n < 1 || n > 4 {
			return ErrParameters
		}
		if to.Key == "gpt-image-2" {
			if to.Route == "api-extended" {
				if n != 1 {
					return ErrParameters
				}
				p.dropDefault("quality", "auto")
				p.dropDefault("moderation", "auto")
			}
			lockPhysicalRoute(to, p)
		}
	case "veo3.1-fast", "veo3.1-quality":
		if err := veo(from, to, p, m); err != nil {
			return err
		}
		lockPhysicalRoute(to, p)
	default:
		if from != to && from.Provider == to.Provider {
			return ErrMapping
		}
	}
	return p.only(d.fields)
}

func lockPhysicalRoute(to Mapping, p parameters) {
	if to.Route == "api-extended" {
		p["official_fallback"] = false
	} else {
		p.dropDefault("official_fallback", false)
	}
}

func veo(from, to Mapping, p parameters, m media) error {
	// Reference subjects and first/last frames must never be interchanged.
	// A lone image with no explicit Ext generation type is ambiguous.
	if from.Route == "api-extended" {
		if v, has := p["generation_type"]; has {
			switch v {
			case "text-to-video":
				if m.image != 0 {
					return ErrInputs
				}
			case "image-to-video":
				if m.image < 1 || m.image > 2 {
					return ErrInputs
				}
			case "reference-to-video":
				if from.Key != "veo3.1-fast" || m.image == 0 {
					return ErrInputs
				}
			default:
				return ErrParameters
			}
		}
	} else if (m.image > 0) != (from.Mode == "frames") {
		return ErrInputs
	}
	if to.Route == "api-official" {
		if (m.image > 0) != (to.Mode == "frames") {
			return ErrInputs
		}
		if from.Route == "api-extended" {
			kind := p.str("generation_type", "")
			if m.image > 0 && kind != "image-to-video" || m.image == 0 && kind != "" && kind != "text-to-video" {
				return ErrInputs
			}
			delete(p, "generation_type")
		}
		return nil
	}
	if from.Route == "api-official" {
		if m.image > 0 {
			p["generation_type"] = "image-to-video"
		}
	}
	for k, v := range map[string]int{"duration": 8, "sample_count": 1} {
		n, ok := p.integer(k, v)
		if !ok || n != v {
			return ErrParameters
		}
		delete(p, k)
	}
	return nil
}
