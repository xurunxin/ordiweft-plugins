package comfyui

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"slices"
	"strings"
	"sync"

	"github.com/xurunxin/ordiweft-plugins/sdk/aigc"
)

// Collection projects immutable admin imports into models of a single
// installed channel. A workflow never registers a separate provider.
type Collection struct {
	mu          sync.RWMutex
	definitions map[string]Definition
}

func (*Collection) Manifest(version string) aigc.Manifest   { return CollectionManifest(version) }
func (*Collection) WorkflowWaitsForUpstream() bool          { return true }
func (*Plugin) WorkflowWaitsForUpstream() bool              { return true }
func (*Collection) PublicExecutionMessage(err error) string { return PublicExecutionMessage(err) }

//go:embed mcpdocs/comfyui.md
var workflowGuide string

func (*Collection) Guide(provider string) (string, string) {
	if provider == Provider || strings.HasPrefix(provider, "comfy-") {
		return Provider, workflowGuide
	}
	return "", ""
}

func (c *Collection) Load(definitions map[string]json.RawMessage, apply func(string, aigc.Model) (aigc.Model, bool)) (bool, error) {
	parsed := make(map[string]Definition, len(definitions))
	for id, raw := range definitions {
		var d Definition
		if json.Unmarshal(raw, &d) != nil || id != d.Manifest.ID || !strings.HasPrefix(id, "comfy-") || !aigc.IDPattern.MatchString(id) || len(d.Manifest.Models) != 1 || d.Manifest.Validate() != nil {
			return false, errors.New("invalid workflow definition")
		}
		// Read legacy overrides by original model ID before projecting the channel.
		model, disabled := apply(id, d.Manifest.Models[0])
		model.DefaultDisabled = disabled
		d.Manifest.Models[0] = model
		parsed[id] = d
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if maps.EqualFunc(c.definitions, parsed, func(a, b Definition) bool {
		x, _ := json.Marshal(a)
		y, _ := json.Marshal(b)
		return string(x) == string(y)
	}) {
		return false, nil
	}
	c.definitions = parsed
	return true, nil
}

func projectWorkflow(d Definition, version string) *Plugin {
	return New(CollectionWorkflow(d, version, d.Manifest.Models[0].DefaultDisabled))
}
func (c *Collection) Models(version string) []aigc.Model {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := make([]aigc.Model, 0, len(c.definitions))
	for _, id := range slices.Sorted(maps.Keys(c.definitions)) {
		out = append(out, projectWorkflow(c.definitions[id], version).Manifest().Models[0])
	}
	return out
}
func (c *Collection) Worker(version, model string) (aigc.Plugin, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	d, ok := c.definitions[model]
	if !ok {
		return nil, false
	}
	return projectWorkflow(d, version), true
}

func (*Collection) Preview(ctx context.Context, reader io.Reader) (string, json.RawMessage, aigc.Manifest, []string, string, error) {
	var body struct {
		Name     string          `json:"name"`
		BaseURL  string          `json:"baseUrl"`
		Workflow json.RawMessage `json:"workflow"`
		Access   Access          `json:"access"`
	}
	decoder := json.NewDecoder(reader)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&body); err != nil || decoder.Decode(new(any)) != io.EOF {
		return "", nil, aigc.Manifest{}, nil, "bad_request", errors.New("工作流请求无效或超过 4 MiB")
	}
	d, err := Import(ctx, body.Name, body.BaseURL, body.Workflow, body.Access)
	if err != nil {
		return "", nil, aigc.Manifest{}, nil, "comfyui_workflow", err
	}
	raw, err := json.Marshal(d)
	if err != nil {
		return "", nil, aigc.Manifest{}, nil, "bad_request", errors.New("工作流定义无法保存")
	}
	return d.Manifest.ID, raw, New(CollectionWorkflow(d, "1.0.0", false)).Manifest(), d.Warnings, "", nil
}
