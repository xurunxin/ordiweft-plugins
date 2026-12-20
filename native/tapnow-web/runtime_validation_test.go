package tapnowweb

import (
	"encoding/json"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow"
	canvas "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/graph"
)

func TestWebConfigurationAndGraphReferences(t *testing.T) {
	var doc canvas.Doc
	_ = json.Unmarshal([]byte(`{"nodes":[{"id":"v","type":"video","settings":{"provider":"tapnow-web","modelId":"seedance-2.5","tool":"video_edit","parameters":{"resolution":"720p"},"webMaxCost":3,"webUploadConsent":true},"promptBlocks":[],"versions":[]},{"id":"input","type":"video-input","mediaKind":"video","src":"/files/real","name":"clip"}],"edges":[{"id":"e","from":"input","to":"v","fromPort":"video-out","toPort":"video-in","purpose":"generation-input","referenceRole":"video","order":0}]}`), &doc)
	p := requestPayload{Provider: "tapnow-web", Model: "seedance-2.5", Tool: "video_edit", Parameters: map[string]any{"resolution": "720p"}, MaxCost: 3, UploadConsent: true, References: []tapnow.Reference{{Kind: "video", Role: "video", URL: "/files/real", Order: 0}}}
	if e := validateConfiguration(doc, "v", p); e != nil {
		t.Fatal(e)
	}
	if e := validateReferences(fixtureGraph{}, doc, "v", p); e != nil {
		t.Fatal(e)
	}
	p.MaxCost = 30
	if validateConfiguration(doc, "v", p) == nil {
		t.Fatal("request altered saved spending limit")
	}
	p.MaxCost = 0
	p.UseEstimatedCost = true
	if err := validateConfiguration(doc, "v", p); err != nil {
		t.Fatal("manual submission must not inherit a saved budget", err)
	}
	p.AutoUpload = true
	p.UploadConsent = false
	if validateConfiguration(doc, "v", p) == nil {
		t.Fatal("automatic upload without consent accepted")
	}
	p.UploadConsent = true
	var withoutSavedConsent canvas.Doc
	b, _ := json.Marshal(doc)
	_ = json.Unmarshal([]byte(strings.Replace(string(b), `"webUploadConsent":true`, `"webUploadConsent":false`, 1)), &withoutSavedConsent)
	if err := validateConfiguration(withoutSavedConsent, "v", p); err != nil {
		t.Fatal("manual upload authorization rejected", err)
	}
	p.AutoUpload = false
	if validateConfiguration(withoutSavedConsent, "v", p) == nil {
		t.Fatal("legacy upload bypassed saved authorization")
	}
	p.UseEstimatedCost = false
	p.MaxCost = 3
	p.References[0].URL = "/files/unconnected"
	if validateReferences(fixtureGraph{}, doc, "v", p) == nil {
		t.Fatal("unconnected URL accepted")
	}
	p.Parameters["unexpected"] = true
	if validateConfiguration(doc, "v", p) == nil {
		t.Fatal("arbitrary parameters")
	}
}

func TestWebAutomaticUploadRespectsCanvasPolicy(t *testing.T) {
	disabled := false
	doc := canvas.Doc{PolicySources: []canvas.PolicySource{{ID: "lock", Rules: canvas.PolicyRules{Upload: &disabled}}}}
	p := requestPayload{Provider: "tapnow-web", UseEstimatedCost: true, AutoUpload: true, UploadConsent: true, References: []tapnow.Reference{{URL: "/files/private"}}}
	if uploadAllowed(doc, p) {
		t.Fatal("local reference bypassed upload policy")
	}
	p.References = nil
	if !uploadAllowed(doc, p) {
		t.Fatal("text-only generation blocked by upload policy")
	}
	doc.PolicySources = nil
	p.References = []tapnow.Reference{{URL: "/files/private"}}
	if !uploadAllowed(doc, p) {
		t.Fatal("authorized upload blocked")
	}
}

func TestWebReferenceAndOutputLimitsFollowExplicitCanvasPolicy(t *testing.T) {
	doc := canvas.Doc{Nodes: []json.RawMessage{json.RawMessage(`{"id":"v","type":"video"}`)}}
	p := requestPayload{Provider: "tapnow-web", Capability: "video.generate", Model: "kling-4.0-preview", Tool: "start_end_to_video", References: make([]tapnow.Reference, 6)}
	if err := validateExecution(doc, "v", p, fixtureGraph{}.ExecutionCapability); err != nil {
		t.Fatal("six keyframes are valid without an explicit reference cap", err)
	}
	limit := 5
	doc.PolicySources = []canvas.PolicySource{{ID: "owner", Rules: canvas.PolicyRules{MaxImages: &limit}}}
	if err := validateExecution(doc, "v", p, fixtureGraph{}.ExecutionCapability); err == nil {
		t.Fatal("explicit canvas limit was bypassed")
	}
	limit = 1
	p.References = nil
	p.Parameters = map[string]any{"times": float64(2)}
	if err := validateExecution(doc, "v", p, fixtureGraph{}.ExecutionCapability); err == nil {
		t.Fatal("output count exceeded explicit canvas limit")
	}
}

// fixtureGraph supplies the projected host edges of the single-link fixture.
// The real host also expands stack outputs and resolves fixed draft versions.
type fixtureGraph struct{}

func (fixtureGraph) ExecutionCapability(t string) string {
	if t == "video" {
		return "video.generate"
	}
	return ""
}
func (fixtureGraph) ResolveVariantEdit(map[string]map[string]any, string) (canvas.VariantEdit, error) {
	return canvas.VariantEdit{}, nil
}
func (fixtureGraph) InputEdges(doc canvas.Doc, id string) []map[string]any {
	var edges []map[string]any
	for _, raw := range doc.Edges {
		var edge map[string]any
		if json.Unmarshal(raw, &edge) == nil && edge["to"] == id {
			edges = append(edges, edge)
		}
	}
	return edges
}
func (g fixtureGraph) EffectiveInputEdges(doc canvas.Doc, id string) []map[string]any {
	return g.InputEdges(doc, id)
}
