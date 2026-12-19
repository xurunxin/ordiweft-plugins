package tapnowweb

import (
	"path/filepath"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

// NewDeployment binds the original local account without probing the upstream.
func NewDeployment(dataDir string, env func(string) string, maxReferenceBytes int64) plugincontrol.Provider {
	if dataDir == "" || env == nil {
		return NewController(nil)
	}
	client := New(env("TAPNOW_WEB_ORIGIN"), env("TAPNOW_WEB_TOKEN"), env("TAPNOW_WEB_ORG"), filepath.Join(dataDir, "tapnow-web"), env("TAPNOW_CATALOG_SCRIPT"))
	client.MaxReferenceBytes = maxReferenceBytes
	return NewController(client)
}
