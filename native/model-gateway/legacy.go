package gatewaycatalog

import "strings"

// PhysicalMapping resolves a verified legacy declaration to its precise
// channel package. The result requires independent approval and grants.
func PhysicalMapping(m Mapping) (Mapping, bool) {
	for _, old := range mappings {
		if old == m {
			return physicalMapping(m)
		}
	}
	return Mapping{}, false
}

// physicalMapping translates a reviewed old manifest entry to the only
// package that may implement that route. No inference from display names.
func physicalMapping(m Mapping) (Mapping, bool) {
	switch m.Provider {
	case "volcengine":
		switch m.Route {
		case "cli":
			m.Provider = "jimeng"
		case "api":
			m.Provider = "volcengine-ark"
		default:
			return Mapping{}, false
		}
		switch m.Model {
		case "seedance-2.5-auto":
			m.Model = "doubao-seedance-2-5-260628"
		case "seedream-5.5-auto":
			m.Model = "doubao-seedream-5-5-261028"
		}
	case "minimax":
		switch m.Route {
		case "subscription":
			m.Provider = "minimax-design"
		case "api":
			m.Provider = "minimax-api"
			if m.Model == "asr-1.0" {
				m.Provider = "minimax-asr"
			}
		default:
			return Mapping{}, false
		}
		m.Model = strings.TrimSuffix(m.Model, "-auto")
	default:
		return Mapping{}, false
	}
	m.Version = "1.0.0"
	return m, true
}

// parameterSchema is used only after matching an exact Catalog entry. The
// single-channel packages retain the original parameter names. Design uses
// the defaults of its former auto variants, including the default voice.
func parameterSchema(m Mapping) Mapping {
	switch m.Provider {
	case "jimeng", "volcengine-ark":
		m.Provider = "volcengine"
	case "minimax-design", "minimax-api", "minimax-asr":
		m.Provider = "minimax"
		if m.Route == "subscription" && (strings.HasPrefix(m.Key, "speech-2.") || m.Key == "music-3.0") {
			m.Model += "-auto"
		}
	}
	return m
}

// LegacyRoutes returns the maximum physical scope of an unupgraded legacy
// generation node. Callers must intersect it with verified grants, the policy
// and parameter-compatible destinations; false means hold for review.
// It never adds APIMart or any other third-party provider to an old auto node.
func LegacyRoutes(provider, model string, params map[string]any) ([]string, bool) {
	if provider != "volcengine" && provider != "minimax" || boundTask(params) {
		return nil, false
	}
	field := "channel"
	if provider == "minimax" {
		field = "access"
		if _, present := params["channel"]; present {
			c, valid := parameters(params).integer("channel", 0)
			if !strings.HasPrefix(model, "speech-2.") || !valid || c != 1 && c != 2 {
				return nil, false
			}
		}
	} else if _, has := params["access"]; has {
		return nil, false
	}
	var scope []string
	for _, m := range mappings {
		if m.Provider != provider || m.Model != model {
			continue
		}
		if dest, ok := physicalMapping(m); ok {
			scope = append(scope, dest.Provider+"/"+dest.Route)
		}
	}
	if len(scope) == 0 {
		return nil, false
	}
	choice, has := params[field]
	if model == "doubao-seedream-5-0-260128" && (!has || choice == "auto") {
		// The CLI declares 5.0, without confirming the Lite tier.
		return nil, false
	}
	if !has {
		// Seed Audio 1.5 has two explicit choices, with API as the default.
		if provider != "volcengine" || model != "doubao-seed-audio-1-5-261128" {
			return scope, true
		}
		choice = "api"
	}
	route, ok := choice.(string)
	if !ok {
		return nil, false
	}
	if route == "auto" && len(scope) > 1 && model != "doubao-seed-audio-1-5-261128" {
		return scope, true
	}
	for _, item := range scope {
		_, r, _ := strings.Cut(item, "/")
		if r == route {
			return []string{item}, true
		}
	}
	return nil, false
}

func boundTask(p map[string]any) bool {
	for _, key := range []string{"sourceJob", "sourceJobId", "source_job_id", "source_task_id", "originalDraft", "finalNode", "regeneration", "task_id", "extend_from_task_id", "continuation"} {
		if _, ok := p[key]; ok {
			return true
		}
	}
	return p["input_mode"] == "separate"
}
