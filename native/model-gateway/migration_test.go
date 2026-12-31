package gatewaycatalog

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestLegacyRoutes(t *testing.T) {
	const jimeng, ark, design, api = "jimeng/cli", "volcengine-ark/api", "minimax-design/subscription", "minimax-api/api"
	type P = map[string]any
	for _, tc := range []struct {
		provider, model string
		p               P
		want            []string
	}{
		{"volcengine", "seedream-5.5-auto", nil, []string{jimeng, ark}},
		{"volcengine", "seedream-5.5-auto", P{"channel": "api", "aspect_ratio": "9:16"}, []string{ark}},
		{"volcengine", "seedream-5.5-auto", P{"channel": "auto"}, []string{jimeng, ark}},
		{"volcengine", "seedream-5.5-auto", P{"channel": 1}, nil},
		{"volcengine", "seedream-5.5-auto", P{"access": "api"}, nil},
		{"volcengine", "happywan", P{"channel": "auto"}, nil},
		{"volcengine", "happywan", nil, []string{jimeng}},
		{"volcengine", "doubao-seedream-5-0-260128", nil, nil},
		{"volcengine", "doubao-seedream-5-0-260128", P{"channel": "cli"}, []string{jimeng}},
		{"volcengine", "doubao-seed-audio-1-5-261128", nil, []string{ark}},
		{"volcengine", "doubao-seed-audio-1-5-261128", P{"channel": "auto"}, nil},
		{"volcengine", "doubao-seed-audio-1-5-261128", P{"input_mode": "separate"}, nil},
		{"volcengine", "seedance-2.5-final", nil, nil},
		{"volcengine", "kling-4.5-preview-final", nil, nil},
		{"minimax", "MiniMax-H3-Regeneration", nil, nil},
		{"minimax", "MiniMax-H3", nil, []string{api}},
		{"minimax", "MiniMax-H3", P{"access": "subscription"}, nil},
		{"minimax", "MiniMax-H3-auto", P{"access": "auto"}, []string{design, api}},
		{"minimax", "MiniMax-H3-auto", P{"access": nil}, nil},
		{"minimax", "MiniMax-H3-auto", P{"sourceJob": "fixture"}, nil},
		{"minimax", "MiniMax-H3-auto", P{"access": "subscription", "input_mode": "first_frame"}, []string{design}},
		{"minimax", "speech-2.8-hd-auto", P{"channel": float64(2), "access": "api"}, []string{api}},
		{"minimax", "speech-2.8-hd-auto", P{"channel": json.Number("1")}, []string{design, api}},
		{"minimax", "speech-2.8-hd-auto", P{"channel": "api"}, nil},
		{"minimax", "speech-2.8-hd-auto", P{"channel": 3}, nil},
		{"minimax", "unknown-auto", nil, nil},
		{"minimax-api", "MiniMax-H3", nil, nil},
		{"apimart", "happywan", nil, nil},
	} {
		scope, ok := LegacyRoutes(tc.provider, tc.model, tc.p)
		if ok != (tc.want != nil) || !slices.Equal(scope, tc.want) {
			t.Errorf("%s/%s %+v: got %v %t, want %v", tc.provider, tc.model, tc.p, scope, ok, tc.want)
		}
	}
}

func TestPhysicalMapping(t *testing.T) {
	found := map[string]map[string]bool{}
	total := map[string]bool{}
	for _, m := range Catalog() {
		target, ok := PhysicalMapping(m)
		if m.Provider != "volcengine" && m.Provider != "minimax" {
			if ok {
				t.Fatalf("unexpected physical remap of %v", m)
			}
			continue
		}
		if !ok || !slices.Contains(Catalog(), target) || strings.HasSuffix(target.Model, "-auto") || m.Route != target.Route || m.Key != target.Key || m.Capability != target.Capability {
			t.Fatalf("missing physical route for %+v", m)
		}
		if found[target.Provider] == nil {
			found[target.Provider] = map[string]bool{}
		}
		found[target.Provider][target.Model] = true
		total[m.Provider+"/"+m.Model] = true
		params := map[string]any{m.RouteField: m.Route}
		p, err := Translate(m, target, params, modeInputs(m))
		if err != nil || p[m.RouteField] != m.Route {
			t.Fatalf("failed physical translation: %+v, %v, %v", m, p, err)
		}
		routes, ok := LegacyRoutes(m.Provider, m.Model, params)
		if !ok || !slices.Equal(routes, []string{target.Provider + "/" + target.Route}) {
			t.Fatalf("incorrect legacy scope for %v", m)
		}
	}
	if len(total) != 56 {
		t.Fatalf("expected 56 ordinary models plus 3 original-task models, got %d ordinary", len(total))
	}
	for provider, n := range map[string]int{"jimeng": 16, "volcengine-ark": 13, "minimax-design": 24, "minimax-api": 12, "minimax-asr": 1} {
		if len(found[provider]) != n {
			t.Fatalf("%s: %d models", provider, len(found[provider]))
		}
	}
	invalid := Catalog()[0]
	invalid.Version = "0.0.0"
	if _, ok := PhysicalMapping(invalid); ok {
		t.Fatal("accepted a forged route")
	}
}

// Fail if any of the original 59 declarations or any split-package route is
// unaccounted for, including extra declarations not found in the module.
func TestMigrationCoverage(t *testing.T) {
	root := filepath.Join("..", "..", "plugins", "ordiweft-migrations")
	if _, err := os.Stat(root); os.IsNotExist(err) {
		t.Skip("plugin source tree not present")
	}
	for provider, version := range map[string]string{"minimax": "2.2.10", "volcengine": "2.2.11", "minimax-api": "1.0.0", "minimax-asr": "1.0.0", "minimax-design": "1.0.0", "jimeng": "1.0.0", "volcengine-ark": "1.0.0"} {
		raw, err := os.ReadFile(filepath.Join(root, provider, version, "source", "release.json"))
		if err != nil {
			t.Fatal(err)
		}
		// Decode only the string-valued route selector; Speech's channel is numeric.
		var body struct {
			Generation struct {
				Models []struct {
					ID     string
					Fields map[string]json.RawMessage
				}
			}
			GatewayMappings map[string]struct{ Key, ChannelID, Converter, Receipt string }
		}
		if err = json.Unmarshal(raw, &body); err != nil {
			t.Fatal(err)
		}
		field := "access"
		if provider == "volcengine" || provider == "volcengine-ark" || provider == "jimeng" {
			field = "channel"
		}
		count := 0
		for _, model := range body.Generation.Models {
			// Frozen 1.0.0 declared transcription. Its original receipts remain readable.
			if provider == "minimax-api" && model.ID == "asr-1.0" {
				delete(body.GatewayMappings, model.ID)
				continue
			}
			if slices.Contains([]string{"seedance-2.5-final", "kling-4.5-preview-final", "MiniMax-H3-Regeneration"}, model.ID) {
				if _, present := body.GatewayMappings[model.ID]; present {
					t.Fatal("continuation in gateway")
				}
				continue
			}
			var selector struct {
				Enum    []string
				Default string
			}
			if err = json.Unmarshal(model.Fields[field], &selector); err != nil {
				t.Fatalf("%s/%s selector: %v", provider, model.ID, err)
			}
			for _, r := range selector.Enum {
				if r == "auto" {
					continue
				}
				m := route(provider, model.ID, r)
				if m.RouteField != field {
					t.Fatalf("wrong selector for %v", m)
				}
				if version == "1.0.0" {
					d := body.GatewayMappings[model.ID]
					if d.Key != m.Key || d.ChannelID != provider+"/"+m.Route || d.Converter != "v1" || d.Receipt != "channel-v1" || selector.Default != m.Route || len(selector.Enum) != 1 {
						t.Fatalf("bad declaration: %v %+v %+v", m, selector, d)
					}
					count++
				}
			}
			if version != "1.0.0" {
				implicit, ok := LegacyRoutes(provider, model.ID, nil)
				explicit, valid := LegacyRoutes(provider, model.ID, map[string]any{field: selector.Default})
				if ok != valid || !slices.Equal(implicit, explicit) {
					t.Fatalf("wrong default for %s/%s", provider, model.ID)
				}
			}
		}
		if count != len(body.GatewayMappings) {
			t.Fatalf("unmatched declarations in %s", provider)
		}
	}
}
