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

// All snapshots are immutable strings. The host parses and validates them
// using its own contracts, without loading any execution adapter.

//go:embed legacy-targets.json
var targets string

func Targets() string { return targets }

//go:embed agent-media-guides.json
var guides string

func MediaGuides() string { return guides }

//go:embed channel-accounts.json
var accounts string

func ChannelAccounts() string { return accounts }

//go:embed media-tariffs.json
var tariffs string

func MediaTariffs() string { return channelTariffs() }

//go:embed legacy-accounting.json
var accounting string

func Accounting() string { return accounting }

//go:embed legacy-response-diagnostics.json
var diagnostics string

func ResponseDiagnostics() string { return diagnostics }
