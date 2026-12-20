package tapnowweb

import "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"

func (c *Controller) CreationAuthorization() pluginhost.CreationAuthorization {
	if c.Client == nil {
		return pluginhost.CreationAuthorization{}
	}
	return c.Client.AuthStatus().authorization()
}

func (a AuthStatus) authorization() pluginhost.CreationAuthorization {
	return pluginhost.CreationAuthorization{Ready: a.Configured && a.Connected, ExpiresAt: a.ExpiresAt}
}
