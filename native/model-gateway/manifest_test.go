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
	type field struct{ Enum []any }
	type model struct {
		ID, Capability string
		Fields         map[string]field
	}
	cache := map[string]map[string]model{}
	for _, route := range Catalog() {
		path := filepath.Join(root, route.Provider, route.Version, "source", "release.json")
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
		p, err := Translate(route, route, nil, modeInputs(route.Mode))
		if err != nil {
			t.Fatalf("%+v: %v", route, err)
		}
		for k, v := range p {
			f, present := spec.Fields[k]
			if !present {
				t.Fatalf("%+v doesn't declare %s", route, k)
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
					t.Fatalf("%+v doesn't accept %s=%v", route, k, v)
				}
			}
		}
	}
}
