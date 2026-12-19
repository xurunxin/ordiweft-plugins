package tapnowweb

import (
	"embed"
	"strings"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

//go:embed mcpdocs/*.md
var mcpDocumentation embed.FS

func (c *Controller) DocumentationFiles() []plugincontrol.DocumentationFile {
	var out []plugincontrol.DocumentationFile
	for _, item := range []struct{ id, file string }{
		{"tapnow-web-seedance", "mcpdocs/tapnow-web-seedance.md"},
		{"tapnow-web-h3", "mcpdocs/tapnow-web-h3.md"},
		{"tapnow-web-budget", "mcpdocs/tapnow-web-budget.md"},
	} {
		raw, err := mcpDocumentation.ReadFile(item.file)
		if err != nil {
			panic(err)
		}
		out = append(out, plugincontrol.DocumentationFile{ID: item.id, Provider: "tapnow-web", Kind: "adapter-contract", Markdown: string(raw)})
	}
	return out
}

func (c *Controller) DocumentationRecommendations(model, _ string) []string {
	out := []string{"guide/tapnow-web-budget"}
	switch {
	case strings.HasPrefix(model, "seedance-2"):
		out = append(out, "guide/tapnow-web-seedance")
	case strings.HasPrefix(model, "MiniMax-H3"):
		out = append(out, "guide/tapnow-web-h3")
	}
	return out
}
