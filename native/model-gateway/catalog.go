// Package gatewaycatalog contains reviewed, offline parameter adapters.
// It never executes a plugin, acquires credentials, quotes or submits work.
package gatewaycatalog

import "slices"

// PackageID pins one reviewed namespace per provider, including the
// independently shipped GPT Image package. Never match a package by suffix.
func PackageID(provider string) string {
	if provider == "gpt-image" {
		return "ordiweft-examples/gpt-image"
	}
	return "ordiweft-migrations/" + provider
}

// Mapping identifies an exact plugin declaration and a single concrete route.
// Mode is set when a provider splits one model into several model IDs by intent.
type Mapping struct {
	Key        string `json:"key"`
	Label      string `json:"label"`
	Capability string `json:"capability"`
	Provider   string `json:"provider"`
	Version    string `json:"version"`
	Model      string `json:"model"`
	Route      string `json:"route"`
	RouteField string `json:"routeField"`
	Mode       string `json:"mode,omitempty"`
}

var mappings, initialMappings = buildCatalog()

// Established identifies only exact mappings shipped before split channels.
func Established(m Mapping) bool {
	m.Label = ""
	return initialMappings[m]
}

// Catalog returns a private copy. Inclusion does not imply installation,
// enablement, authorization or a currently usable account.
func Catalog() []Mapping { return slices.Clone(mappings) }

func buildCatalog() ([]Mapping, map[Mapping]bool) {
	var out []Mapping
	versions := map[string]string{"volcengine": "2.2.11", "minimax": "2.2.10", "apimart": "1.5.2", "dashscope": "1.5.0"}
	fields := map[string]string{"volcengine": "channel", "minimax": "access"}
	add := func(key, label, capability, provider, model, mode string, routes ...string) {
		for _, route := range routes {
			out = append(out, Mapping{Key: key, Label: label, Capability: capability, Provider: provider, Version: versions[provider], Model: model, Route: route, RouteField: fields[provider], Mode: mode})
		}
	}
	for _, variant := range []struct{ key, label string }{{"happywan", "HappyWan"}, {"happywan-prime", "HappyWan Prime"}} {
		k, l := variant.key, variant.label
		if k == "happywan" {
			add(k, l, "video.generate", "volcengine", k, "", "cli")
		}
		add(k, l, "video.generate", "minimax", k, "", "subscription")
		add(k, l, "video.generate", "apimart", k, "text", "api")
		for _, mode := range []string{"frames", "reference", "edit", "extend"} {
			add(k, l, "video.generate", "apimart", k+"-"+mode, mode, "api")
		}
		add(k, l, "video.generate", "dashscope", k, "", "api")
	}
	for _, id := range []string{"seedance-2.5-auto", "doubao-seedance-2-5-260628"} {
		add("seedance-2.5", "Seedance 2.5", "video.generate", "volcengine", id, "", "cli", "api")
	}
	add("seedance-2.5", "Seedance 2.5", "video.generate", "apimart", "seedance-2.5", "", "api")
	for _, mode := range []string{"frames", "edit", "extend"} {
		add("seedance-2.5", "Seedance 2.5", "video.generate", "apimart", "seedance-2.5-"+mode, mode, "api")
	}
	for _, id := range []string{"seedream-5.5-auto", "doubao-seedream-5-5-261028"} {
		add("seedream-5.5", "Seedream 5.5", "image.generate", "volcengine", id, "", "cli", "api")
	}
	add("seedream-5.5", "Seedream 5.5", "image.generate", "apimart", "seedream-5-5", "", "api")
	mini := func(k, label, capability string) {
		add(k, label, capability, "minimax", k+"-auto", "", "subscription", "api")
		add(k, label, capability, "minimax", k, "", "api")
	}
	mini("MiniMax-H3", "MiniMax H3", "video.generate")
	add("MiniMax-H3", "MiniMax H3", "video.generate", "apimart", "MiniMax-H3", "", "api")
	add("MiniMax-H3", "MiniMax H3", "video.generate", "apimart", "MiniMax-H3-frames", "frames", "api")
	for _, v := range []string{"2.8", "2.6"} {
		mini("speech-"+v+"-hd", "MiniMax Speech "+v+" HD", "speech.generate")
		mini("speech-"+v+"-turbo", "MiniMax Speech "+v+" Turbo", "speech.generate")
	}
	initial := make(map[Mapping]bool, len(out))
	for _, m := range out {
		m.Label = ""
		initial[m] = true
	}
	addSecondBatch(add, mini)
	// Preserve legacy ordering for pricing and history. Multiple public aliases
	// can point to one physical target; never duplicate the target or its quota.
	seen := map[Mapping]bool{}
	for _, old := range out {
		if target, ok := physicalMapping(old); ok && !seen[target] {
			out = append(out, target)
			seen[target] = true
		}
	}
	for _, d := range additions {
		out = append(out, d.Mapping)
	}
	return out, initial
}
