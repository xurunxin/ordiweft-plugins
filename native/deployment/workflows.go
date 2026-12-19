package deployment

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/comfyui"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

// Workflows returns a new definition library per registry. No global account
// or catalog state crosses deployments.
func Workflows() plugincontrol.WorkflowCollection { return &comfyui.Collection{} }
