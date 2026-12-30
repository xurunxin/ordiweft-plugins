package gatewaycatalog

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Offline check against the immutable packages. Snapshot consumers may have
// just the Go module, without the plugin repository's release archives.
func TestPinnedManifests(t *testing.T) {
	root := filepath.Join("..", "..", "plugins", "ordiweft-migrations")
	if _, err := os.Stat(root); os.IsNotExist(err) {
		t.Skip("plugin source tree not present")
	}
	type field struct {
		Enum           []any
		Default        any
		VisibleWhen    map[string]any
		VisibleWhenAny []map[string]any
	}
	type model struct {
		ID, Capability string
		Fields         map[string]field
	}
	cache := map[string]map[string]model{}
	specs := map[Mapping]model{}
	for _, route := range Catalog() {
		path := filepath.Join(filepath.Dir(root), PackageID(route.Provider), route.Version, "source", "release.json")
		if _, ok := cache[path]; !ok {
			raw, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			var release struct {
				Version    string
				Generation struct {
					ID     string
					Models []model
				}
			}
			if err = json.Unmarshal(raw, &release); err != nil {
				t.Fatal(err)
			}
			if release.Version != route.Version || release.Generation.ID != route.Provider {
				t.Fatalf("unexpected version or provider in %s", path)
			}
			cache[path] = map[string]model{}
			for _, v := range release.Generation.Models {
				cache[path][v.ID] = v
			}
		}
		spec, ok := cache[path][route.Model]
		if !ok || spec.Capability != route.Capability {
			t.Fatalf("missing capability or model: %+v", route)
		}
		specs[route] = spec
	}
	for _, source := range Catalog() {
		defaults := map[string]any{}
		for name, f := range specs[source].Fields {
			if f.Default != nil && f.VisibleWhen == nil && f.VisibleWhenAny == nil {
				defaults[name] = f.Default
			}
		}
		for _, route := range Catalog() {
			if source.Key != route.Key {
				continue
			}
			spec := specs[route]
			for _, input := range []map[string]any{nil, defaults} {
				p, err := Translate(source, route, input, modeInputs(source))
				if err != nil {
					if source == route && input == nil {
						t.Fatalf("%+v: %v", route, err)
					}
					continue
				}
				for k, v := range p {
					f, present := spec.Fields[k]
					if !present {
						t.Fatalf("%+v doesn't declare %s from %+v", route, k, source)
					}
					if len(f.Enum) > 0 {
						allowed := false
						for _, item := range f.Enum {
							a, _ := json.Marshal(v)
							b, _ := json.Marshal(item)
							if string(a) == string(b) {
								allowed = true
								break
							}
						}
						if !allowed {
							t.Fatalf("%+v doesn't accept %s=%v from %+v", route, k, v, source)
						}
					}
				}
			}
		}
	}
}
