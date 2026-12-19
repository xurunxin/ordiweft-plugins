// Package account preserves names in pre-SDK settings and verified receipts.
// A historical prefix is scoped to one issuer and never grants authorization.
package account

import "strings"

const LegacyConnectionKey = "codexImageConnection"

type LegacySettings struct {
	LegacyConnection string `json:"codexImageConnection"`
}

const (
	issuer = "codex"
	prefix = "openai-images-"
)

func LegacyID(provider, reference string) (string, bool) {
	if provider != issuer {
		return "", false
	}
	return prefix + reference, true
}

// Return the owner independently of the caller's requested provider so a
// mismatched issuer cannot silently fall through to ordinary account lookup.
func LegacyReference(id string) (owner, reference string, matched bool) {
	if ref, ok := strings.CutPrefix(id, prefix); ok {
		return issuer, ref, true
	}
	return "", "", false
}
