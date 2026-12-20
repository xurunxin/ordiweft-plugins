// Package deployment selects reviewed in-process adapters for a paired build.
// Linking a factory does not install a descriptor or enable a channel.
package deployment

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/codexaccount/codexauth"
	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow"
	"gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnowweb"
	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol"
)

type AccountOptions = codexauth.Options

func Controllers(dir string, env func(string) string, maxBytes int64) []plugincontrol.Provider {
	return []plugincontrol.Provider{
		tapnow.NewDeployment(dir, env, maxBytes),
		tapnowweb.NewDeployment(dir, env, maxBytes),
	}
}
