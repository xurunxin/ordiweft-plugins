package tapnow

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
	"time"
)

func (c *Controller) CreationAuthorization() pluginhost.CreationAuthorization {
	if c.Client == nil {
		return pluginhost.CreationAuthorization{}
	}
	c.Client.mu.Lock()
	defer c.Client.mu.Unlock()
	return c.Client.authorizationLocked()
}

func (c *Client) authorizationLocked() pluginhost.CreationAuthorization {
	if c.fixture() {
		return pluginhost.CreationAuthorization{Ready: true}
	}
	if c.account.Access == "" || c.account.Expires <= 0 {
		return pluginhost.CreationAuthorization{}
	}
	return pluginhost.CreationAuthorization{Ready: time.Now().Unix() < c.account.Expires, ExpiresAt: time.Unix(c.account.Expires, 0).UnixMilli()}
}
