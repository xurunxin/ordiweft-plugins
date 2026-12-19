// Package receipts exposes the audited compatibility profiles, without executing any package code.
package receipts

import _ "embed"

//go:embed rules.json
var rules string

func Profiles() string { return rules }

//go:embed media.json
var media string

// MediaProfiles is reviewed alongside the controller. It cannot be supplied by an uploaded ZIP.
func MediaProfiles() string { return media }
