// Package projection owns the frozen reader for pre-platform canvas records.
// No provider is registered, installed or contacted by this package.
package projection

import (
	"bytes"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"reflect"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginmigration"
)

//go:embed rules.json
var mapping []byte

//go:embed nodes.json
var nodeDefinitions string

// NodeDefinitions returns historical wire metadata, never a creation catalog.
func NodeDefinitions() string { return nodeDefinitions }

var rules = func() Rules {
	r, err := Parse(mapping)
	if err != nil {
		panic(err)
	}
	return r
}()

type Rules struct {
	Version int
	Wallet  struct {
		ID, Error, FinalModel, FinalTool string
		Nodes                            map[string]string
	}
	Service struct{ ID, Type string }
	Image   struct {
		ID, Type, Prefix, Tool string
		Archive                []string
	}
	Workflow struct {
		ID, Prefix string
		HexLength  int
	}
}

func Parse(data []byte) (Rules, error) {
	var p Rules
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil || d.Decode(new(any)) != io.EOF || p.Version != 1 || p.Wallet.ID == "" || len(p.Wallet.Nodes) == 0 || p.Service.ID == "" || p.Service.Type == "" || p.Image.ID == "" || p.Image.Type == "" || p.Image.Prefix == "" || p.Image.Tool == "" || p.Workflow.ID == "" || p.Workflow.Prefix == "" || p.Workflow.HexLength < 2 || p.Workflow.HexLength > 128 || p.Workflow.HexLength%2 != 0 {
		return Rules{}, errors.New("invalid historical node mapping")
	}
	return p, nil
}

func Project(nodes []json.RawMessage, styles map[string]string) {
	pluginmigration.Project(nodes, func(node map[string]any) bool {
		settings, _ := node["settings"].(map[string]any)
		if settings == nil {
			return false
		}
		provider, valid := settings["provider"].(string)
		if !valid && settings["provider"] != nil {
			return false
		}
		nodeType, _ := node["type"].(string)
		tool, _ := settings["tool"].(string)
		model, _ := settings["modelId"].(string)
		changed := false
		if provider == "" {
			switch {
			case rules.Wallet.Nodes[nodeType] != "":
				provider = rules.Wallet.ID
			case nodeType == rules.Service.Type && tool != "":
				provider = rules.Service.ID
			case nodeType == rules.Image.Type && strings.HasPrefix(model, rules.Image.Prefix):
				provider = rules.Image.ID
			}
			if provider != "" {
				settings["provider"] = provider
				changed = true
			}
		}
		if provider == rules.Image.ID && nodeType == rules.Image.Type {
			params, _ := settings["parameters"].(map[string]any)
			if params == nil && settings["parameters"] != nil {
				return false
			}
			if params == nil {
				changed = true
				params = map[string]any{}
			}
			if _, ok := params["ratio"]; !ok {
				if ratio, ok := settings["ratioId"].(string); ok {
					changed = true
					params["ratio"] = ratio
				}
			}
			if _, ok := params["background"]; !ok {
				if background, ok := settings["background"].(string); ok {
					changed = true
					params["background"] = background
				}
			}
			if _, ok := params["style"]; !ok {
				if snapshot, ok := params["stylePrompt"].(string); ok {
					changed = true
					params["style"] = snapshot
				} else if styleID, _ := node["styleId"].(string); styleID != "" && styleID != "none" {
					if text := styles[styleID]; text != "" {
						changed = true
						params["style"] = text
					}
				}
			}
			// Preserve the original fields for reopening and rollback. They
			// aren't part of the strict SDK parameter schema.
			legacy, _ := settings["legacyFields"].(map[string]any)
			if legacy == nil && settings["legacyFields"] != nil {
				return false
			}
			if legacy == nil {
				legacy = map[string]any{}
			}
			for _, key := range rules.Image.Archive {
				if value, ok := params[key]; ok {
					if v, ok := legacy[key]; ok && !reflect.DeepEqual(v, value) {
						return false
					}
					legacy[key] = value
					changed = true
					delete(params, key)
				}
			}
			settings["parameters"] = params
			if _, ok := settings["mode"]; !ok {
				changed = true
				settings["mode"] = "new"
			}
			if tool != "" && tool != rules.Image.Tool {
				if v, ok := legacy["tool"]; ok && v != tool {
					return false
				}
				legacy["tool"] = tool
				changed = true
				delete(settings, "tool")
			}
			if len(legacy) != 0 {
				settings["legacyFields"] = legacy
			}
		}
		return changed
	})
}

func str(node map[string]any, key string) string { s, _ := node[key].(string); return s }
func WorkflowWire(node map[string]any) bool {
	switch str(node, "type") {
	case "gen", "video", "music", "speech":
		settings, _ := node["settings"].(map[string]any)
		return str(settings, "provider") == rules.Workflow.ID
	}
	return false
}

func workflowProvider(provider string) bool {
	if len(provider) != len(rules.Workflow.Prefix)+rules.Workflow.HexLength || !strings.HasPrefix(provider, rules.Workflow.Prefix) || provider != strings.ToLower(provider) {
		return false
	}
	_, err := hex.DecodeString(provider[len(rules.Workflow.Prefix):])
	return err == nil
}

func WorkflowCollection(provider string) string {
	if workflowProvider(provider) {
		return rules.Workflow.ID
	}
	return ""
}

func SameWorkflowAfterMigration(provider string, old, next map[string]any) bool {
	if !workflowProvider(provider) || !WorkflowWire(next) {
		return false
	}
	oldSettings, _ := old["settings"].(map[string]any)
	nextSettings, _ := next["settings"].(map[string]any)
	if str(oldSettings, "modelId") != "workflow" || str(nextSettings, "modelId") != provider {
		return false
	}
	expected := maps.Clone(oldSettings)
	expected["provider"], expected["modelId"] = rules.Workflow.ID, provider
	return reflect.DeepEqual(expected, nextSettings)
}

func WorkflowOutputKind(n map[string]any) string {
	settings, _ := n["settings"].(map[string]any)
	if provider := str(settings, "provider"); provider != rules.Workflow.ID && !strings.HasPrefix(provider, rules.Workflow.Prefix) {
		return ""
	}
	versions, _ := n["versions"].([]any)
	vIndex, _ := n["activeVersion"].(float64)
	i := int(vIndex)
	if i >= 0 && i < len(versions) {
		v, _ := versions[i].(map[string]any)
		if k := str(v, "kind"); k == "image" || k == "video" || k == "audio" {
			return k
		}
	}
	switch str(n, "type") {
	case "video":
		return "video"
	case "music", "speech":
		return "audio"
	}
	return "image"
}
