package codexauth

import "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"

// Check reads a single local profile under its lock, without resolving headers.
func (s *Store) CreationAuthorization() pluginhost.CreationAuthorization {
	h := s.Check()
	if !h.OK || h.AccountID == "" || !h.HasExpiry {
		return pluginhost.CreationAuthorization{}
	}
	return pluginhost.CreationAuthorization{Ready: !h.Expired, ExpiresAt: h.ExpiresAt.UnixMilli()}
}
