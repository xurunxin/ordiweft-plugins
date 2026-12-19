package tapnow

import (
	"embed"

	"gitea.nkit.top/xurx/Ordiweft/internal/plugincontrol"
)

//go:embed mcpdocs/*.md
var mcpDocumentation embed.FS

func (c *Controller) DocumentationFiles() []plugincontrol.DocumentationFile {
	raw, err := mcpDocumentation.ReadFile("mcpdocs/tapnow-mcp.md")
	if err != nil {
		panic(err)
	}
	return []plugincontrol.DocumentationFile{{ID: "tapnow-mcp", Provider: "tapnow", Kind: "adapter-contract", Markdown: string(raw)}}
}

func (c *Controller) DocumentationRecommendations(_, _ string) []string {
	return []string{"guide/tapnow-mcp"}
}
