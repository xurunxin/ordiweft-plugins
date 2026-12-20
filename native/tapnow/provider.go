package tapnow

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

var _ plugincontrol.DynamicCatalog = (*Controller)(nil)

func (c *Controller) DynamicAccountingModels() []plugincontrol.DynamicAccountingModel { return nil }

func (c *Controller) LayoutCatalog(tools []string, _ []string) map[string]any {
	if c.Client == nil || len(tools) == 0 {
		return nil
	}
	wanted := map[string]bool{}
	for _, tool := range tools {
		wanted[tool] = true
	}
	services := []Service{}
	for _, service := range c.Client.Status().Services {
		if wanted[service.Tool] {
			services = append(services, service)
		}
	}
	if len(services) == 0 {
		return nil
	}
	return map[string]any{"tapServices": services}
}

func (c *Controller) SnapshotCatalog() map[string]any {
	if c.Client == nil {
		return nil
	}
	return map[string]any{"tapServices": c.Client.Status().Services}
}

func (c *Controller) MCPCatalogEntry() map[string]any {
	if c.Client == nil {
		return nil
	}
	return map[string]any{"services": c.Client.catalogStatus().Services}
}

func (c *Controller) ToolModels(string, string) []plugincontrol.DynamicToolModel { return nil }
