package codexauth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"path/filepath"

	contract "gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

var _ contract.AccountStore = (*Store)(nil)

// Policy is independent of the untrusted package and of any administrator's
// choice of account. Only this exact issuer and its reviewed routes are valid.
func Policy() contract.ManagedAccountPolicy {
	return contract.ManagedAccountPolicy{
		CredentialScope: contract.CredentialScope{
			PackageID: "ordiweft-migrations/codex", Provider: "codex", Auth: "codex-profile", Origin: "https://chatgpt.com",
			Routes: map[string]contract.CredentialRoute{
				"generate": {Path: "/backend-api/codex/images/generations", Slot: "generate"},
				"edit":     {Path: "/backend-api/codex/images/edits", Slot: "generate"},
			},
		},
		DirectoryProvider: "openai", Consumer: "codex-images",
		ProfileModes: []string{"dedicated", "existing"}, Broker: imageBroker{},
		SetupHint: "服务器操作者可通过 -codex-managed-login 启用官方登录。复用已有登录还需设置 -codex-allow-reuse-login 和 -codex-home，Windows 需配置 -codex-binary。",
	}
}

// Preserve the original receipt identity across upgrades.
func (s *Store) identity(account string) string {
	root, err := filepath.Abs(s.Home())
	if err != nil || account == "" {
		return ""
	}
	h := sha256.Sum256([]byte(filepath.Clean(root) + "\x00" + account))
	return hex.EncodeToString(h[:])
}

func (s *Store) Identity() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	af, err := s.read()
	if err != nil {
		return "", ErrNoAuth
	}
	identity := s.identity(af.Tokens.AccountID)
	if identity == "" {
		return "", ErrNoAuth
	}
	return identity, nil
}

func (s *Store) Headers(ctx context.Context, original string) (http.Header, error) {
	if !contract.ValidDigest(original) {
		return nil, ErrNoAuth
	}
	// Hold the profile lock across both checks, including managed refresh.
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.resolveLocked(ctx, true, original)
	if err != nil || c.AccessToken == "" || s.identity(c.AccountID) != original {
		return nil, ErrNoAuth
	}
	return http.Header{"Authorization": []string{"Bearer " + c.AccessToken}, "Chatgpt-Account-Id": []string{c.AccountID}}, nil
}
