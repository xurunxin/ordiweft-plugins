// SPDX-License-Identifier: Apache-2.0
// Command inventory reads pinned release metadata only. It never installs or
// executes any plugin. Generated changes require review before shipping.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"go/format"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	catalog "github.com/xurunxin/ordiweft-plugins/native/model-gateway"
)

var pins = map[string]string{
	"gpt-image": "1.1.7",
	"apimart":   "1.7.0", "dashscope": "1.6.0", "fish-audio": "1.2.0", "breeze-tts-api": "1.1.1", "breeze-tts-local": "1.0.0", "doubao-speech": "1.0.0",
	"higgsfield": "1.1.0", "jimeng": "1.0.0", "volcengine-ark": "1.0.0", "minimax-api": "1.0.0", "minimax-asr": "1.0.0", "minimax-design": "1.0.0", "volcengine": "2.2.11", "minimax": "2.2.10",
	"tapnow": "1.1.0", "tapnow-web": "1.1.0", "comfyui": "1.0.0", "mediatrack": "1.6.0", "morpheus-models": "1.0.0", "product-skills": "1.4.0",
}

type model struct {
	ID, Label, Capability       string
	Hidden                      bool
	TaskContinuation, FromDraft json.RawMessage
	InputKinds                  []string
	MaxInputs                   int
	Fields                      map[string]json.RawMessage
	InputRoles                  map[string]struct {
		Kind                        string
		Required                    bool
		VisibleWhen, VisibleWhenAny json.RawMessage
	}
	GenerationMode struct {
		Family, FamilyLabel, Intent string
		MinInputs                   int
		Images, Videos, Audios      struct{ Min, Max int }
	}
}

// Conditional roles remain a live-schema check, after parameter conversion.
func (x model) minimum() [3]int {
	var required [3]int
	for _, r := range x.InputRoles {
		if r.Required && len(r.VisibleWhen) == 0 && len(r.VisibleWhenAny) == 0 {
			index := slices.Index([]string{"image", "video", "audio"}, r.Kind)
			if index < 0 {
				panic("unknown required input role on " + x.ID)
			}
			required[index]++
		}
	}
	g := x.GenerationMode
	return [3]int{max(g.Images.Min, required[0]), max(g.Videos.Min, required[1]), max(g.Audios.Min, required[2])}
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}

// Family comes from the adapter's upstream ID + capability, not a suffix
// heuristic. A shared family is NOT permission to change execution modes.
func details(provider string, x model) (key, label, route string) {
	key, label, route = x.ID, x.Label, "api"
	if provider == "breeze-tts-local" {
		route = "local"
	}
	if provider == "fish-audio" && x.ID == "s2.1-pro-free" {
		// Same synthesis operation and voice contract. Keep the developer
		// quota on a distinct route so a free-only grant stays free-only.
		return "s2.1-pro", "S2.1 Pro", "free"
	}
	if provider != "apimart" {
		return
	}
	if g := x.GenerationMode; g.Family != "" {
		key, label = g.Family, g.FamilyLabel
	}
	switch x.ID {
	// Different voice references and request contracts from Bailian and Ark.
	case "qwen-audio-4-tts", "seed-audio-1.5":
		key, label = x.ID+"-apimart", x.Label+" · APIMart"
	case "gpt-image-1", "gpt-image-1-official":
		key, label = "gpt-image-1", "GPT Image 1"
	case "gpt-image-1.5", "gpt-image-1.5-official":
		key, label = "gpt-image-1.5", "GPT Image 1.5"
	case "gpt-image-2", "gpt-image-2-official":
		key, label = "gpt-image-2", "GPT Image 2"
	case "veo3.1-fast", "veo3.1-fast-official", "veo3.1-fast-official-frames":
		key, label = "veo3.1-fast", "Veo 3.1 Fast"
	case "veo3.1-quality", "veo3.1-quality-official", "veo3.1-quality-official-frames":
		key, label = "veo3.1-quality", "Veo 3.1 Quality"
	case "midjourney-video":
		key, label = x.ID, x.Label
	case "apimart-zoe-draft", "apimart-zoe-draft-frames":
		key, label = "apimart-zoe-draft", "Zoe · 草稿"
	case "seedance-2.5-draft", "seedance-2.5-draft-frames":
		key, label = "seedance-2.5-draft", "Seedance 2.5 · 草稿"
	case "flux-3-video-draft", "flux-3-video-extension-draft":
		key, label = "flux-3-video-draft", "Flux 3 · 草稿"
	case "kling-v3-omni-frames", "kling-v3-omni-base":
		key, label = "kling-v3-omni-video", "可灵 3 Omni"
	case "kling-v4.5-preview-frames":
		key, label = "kling-4.5-preview", "可灵 4.5 预览"
	// A reused upstream ID and intent can still name unrelated actions.
	// Give them distinct editor identities, grants and price bindings.
	case "gpt-image-2.5-ext-flare", "gpt-image-2.5-ext-sunburst", "gpt-image-2.6-ext-flare", "gpt-image-2.6-ext-sunburst":
		key = strings.Replace(x.ID, "-ext-", "-", 1)
		label, route = key, "api-extended"
	case "gemini-nano-banana-3-upscale", "gemini-nano-banana-3-svg", "gemini-nano-banana-3-mask",
		"nano-banana-3-ext-upscale", "nano-banana-3-ext-svg",
		"acemusic-score-transcribe", "acemusic-song-describe",
		"seed-audio-1.5-separate", "seed-audio-1.5-dubbing",
		"suno", "suno-sounds", "suno-inspiration", "suno-upload-cover", "suno-upload-extend", "suno-lyrics", "suno-tags",
		"flowmusic-lyria-3.5", "flowmusic-lyria-4", "flowmusic-lyrics", "flowmusic-upload",
		"muse-video-ext", "muse-video-2-ext-reference", "wan2.6-template", "wan3.0-video-document", "wan3.0-video-prime-document",
		"skyreels-v4-fast-grid", "skyreels-v4-fast-voice", "skyreels-v4-std-grid", "skyreels-v4-std-voice",
		"kling-v3-omni-feature", "kling-video-o1-feature", "grok-imagine-1.5-video-apimart-frame-reference":
		key, label = x.ID, x.Label
	}
	switch x.ID {
	case "gpt-image-2", "veo3.1-fast", "veo3.1-quality":
		route = "api-extended"
	case "gpt-image-1-official", "gpt-image-1.5-official", "gpt-image-2-official", "veo3.1-fast-official", "veo3.1-fast-official-frames", "veo3.1-quality-official", "veo3.1-quality-official-frames":
		route = "api-official"
	}
	return
}

// Keep original keys for saved nodes and authorizations. Only these exact
// operations can additionally participate in their standard model's policy.
var extended = map[string]string{
	"nano-banana-3-ext":                        "gemini-nano-banana-3",
	"nano-banana-3-ext-svg":                    "gemini-nano-banana-3-svg",
	"nano-banana-3-ext-upscale":                "gemini-nano-banana-3-upscale",
	"grok-imagine-2.0-ext":                     "grok-imagine-image-2.0",
	"grok-imagine-1.5-video-apimart":           "grok-imagine-video-1.5",
	"grok-imagine-1.5-video-apimart-reference": "grok-imagine-video-1.5",
	"grok-imagine-1.5-video-apimart-frames":    "grok-imagine-video-1.5",
	"Omni-Flash-Ext":                           "gemini-omni-1.1-flash",
	"Omni-Flash-Ext-frames":                    "gemini-omni-1.1-flash",
	"gemini-omni-1.2-flash-ext":                "gemini-omni-1.2-flash",
	"gemini-omni-1.2-flash-ext-frames":         "gemini-omni-1.2-flash",
	"gemini-omni-1.2-flash-ext-edit":           "gemini-omni-1.2-flash",
	"gemini-omni-1.2-flash-ext-extend":         "gemini-omni-1.2-flash",
}

func generate(root string) ([]byte, []byte) {
	var code, report bytes.Buffer
	fmt.Fprintln(&code, "// Code generated by go generate. DO NOT EDIT.\npackage gatewaycatalog\n\nvar additions = []additionalSpec{")
	fmt.Fprintln(&report, "provider\tversion\tmodel\tcapability\tdisposition\tkey\troute")
	reviewed := map[[2]string][]catalog.Mapping{}
	for _, m := range catalog.Catalog() {
		if !catalog.Additional(m) {
			id := [2]string{m.Provider, m.Model}
			reviewed[id] = append(reviewed[id], m)
		}
	}
	for _, p := range slices.Sorted(maps.Keys(pins)) {
		v := pins[p]
		raw, err := os.ReadFile(filepath.Join(filepath.Dir(root), catalog.PackageID(p), v, "source", "release.json"))
		must(err)
		var release struct {
			PackageID, Version string
			Generation         struct {
				ID     string
				Models []model
			}
		}
		must(json.Unmarshal(raw, &release))
		if release.PackageID != catalog.PackageID(p) || release.Version != v || len(release.Generation.Models) > 0 && release.Generation.ID != p {
			panic(p)
		}
		if len(release.Generation.Models) == 0 {
			class := "content"
			switch p {
			case "tapnow", "tapnow-web", "comfyui":
				class = "dynamic"
			case "mediatrack", "morpheus-models", "product-skills":
			default:
				panic(p)
			}
			fmt.Fprintf(&report, "%s\t%s\t-\t-\t%s\t-\t-\n", p, v, class)
		}
		seen := map[string]bool{}
		for _, x := range release.Generation.Models {
			if x.ID == "" || seen[x.ID] {
				panic(p + " duplicate " + x.ID)
			}
			seen[x.ID] = true
			existing := reviewed[[2]string{p, x.ID}]
			class, key, route := "new", "-", "-"
			switch {
			case p == "higgsfield":
				class = "disabled"
			case x.Capability == "speech.transcribe":
				class = "system"
			case len(x.TaskContinuation) > 0 || len(x.FromDraft) > 0 || x.ID == "seedance-2.5-final" || x.ID == "kling-4.5-preview-final" || x.ID == "MiniMax-H3-Regeneration":
				class = "original-task"
			case len(existing) > 0:
				class = "mapped"
				var keys, routes []string
				for _, m := range existing {
					keys = append(keys, m.Key)
					routes = append(routes, m.Route)
				}
				key, route = strings.Join(keys, ","), strings.Join(routes, ",")
			case x.Hidden:
				class = "hidden"
			default:
				var label string
				key, label, route = details(p, x)
				g := x.GenerationMode
				mode := g.Intent
				if mode == "first_last_frame" {
					mode = "frames"
				}
				fields := strings.Join(slices.Sorted(maps.Keys(x.Fields)), " ")
				if label == "" || key == "" {
					panic(x.ID)
				}
				emit := func(key, label, route string) {
					fmt.Fprintf(&code, "{Mapping{%q,%q,%q,%q,%q,%q,%q,%q,%q}, %q, %q, %d, %d, %#v, [3]int{%d,%d,%d}},\n", key, label, x.Capability, p, v, x.ID, route, "", mode, fields, strings.Join(x.InputKinds, " "), g.MinInputs, x.MaxInputs, x.minimum(), g.Images.Max, g.Videos.Max, g.Audios.Max)
				}
				emit(key, label, route)
				if unified := extended[x.ID]; p == "apimart" && unified != "" {
					i := slices.IndexFunc(release.Generation.Models, func(m model) bool { return m.ID == unified })
					if i < 0 {
						panic(unified)
					}
					_, name, _ := details(p, release.Generation.Models[i])
					emit(unified, strings.TrimSuffix(name, " · 官方版"), "api-extended")
					key += "," + unified
					route += ",api-extended"
				}
			}
			fmt.Fprintf(&report, "%s\t%s\t%s\t%s\t%s\t%s\t%s\n", p, v, x.ID, x.Capability, class, key, route)
		}
	}
	fmt.Fprintln(&code, "}")
	src, err := format.Source(code.Bytes())
	must(err)
	return src, report.Bytes()
}

func main() {
	src, report := generate(filepath.Join("..", "..", "plugins", "ordiweft-migrations"))
	must(os.WriteFile("inventory_generated.go", src, 0644))
	must(os.WriteFile(filepath.Join("..", "..", "docs", "model-gateway-inventory.tsv"), report, 0644))
}
