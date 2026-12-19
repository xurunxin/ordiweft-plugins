// Package workflows classifies historical self-hosted workflow records.
// A core host can read old accounting and canvas data without linking a client.
package workflows

import "strings"

func OptionalPrompt(provider string) bool {
	return provider == "comfyui" || strings.HasPrefix(provider, "comfy-")
}

func LocalAccounting(provider string) bool {
	return OptionalPrompt(provider) || strings.HasPrefix(provider, "comfyui-")
}

const ImportAuditEvent = "comfyui.import"
