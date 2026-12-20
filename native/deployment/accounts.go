package deployment

import "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"

// LocalAccount identifies the owner of the sole local login store. Broker-only
// policies do not implicitly acquire that store, even with matching auth names.
func LocalAccount() pluginhost.ManagedAccountPolicy { return AccountOptions{}.AccountPolicy() }
func Accounts() []pluginhost.ManagedAccountPolicy {
	return []pluginhost.ManagedAccountPolicy{LocalAccount()}
}
