// Package productskills supplies the verified offline baseline for new hosts.
package productskills

import "embed"

// Files holds the same data and descriptor shipped by the plugin archive.
//
//go:embed source
var Files embed.FS
