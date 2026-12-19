package tapnow

import (
	"path/filepath"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

// NewDeployment binds the original local account without probing the upstream.
func NewDeployment(dataDir string, env func(string) string, _ int64) plugincontrol.Provider {
	if dataDir == "" || env == nil {
		return NewController(nil)
	}
	return NewController(New(env("TAPNOW_ENDPOINT"), filepath.Join(dataDir, "tapnow-account")))
}
