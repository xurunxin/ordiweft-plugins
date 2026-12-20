package apimart140

import (
	"encoding/json"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

const Provider = "apimart"

func OutputLimit(provider, model string, raw []byte, limit int) int {
	// Pre-1.5 music receipts used the generic 16-output default. Only
	// expand the bound for a verified all-stems receipt, never another job.
	if provider == "apimart" && limit == 16 && (model == "suno-follow-up" || model == "flowmusic-follow-up") {
		var original struct{ Endpoint string }
		if json.Unmarshal(raw, &original) == nil && (original.Endpoint == "/v1/music/generations/stemsAll" || original.Endpoint == "/v1/music/generations/stemsFlowMusic") {
			limit = 32
		}
	}
	return limit
}
func AllowsPromptRewrite(provider, model, field string, raw []byte, fields map[string]aigc.Field) bool {
	if provider == "apimart" && (model == "suno" || model == "suno-upload-cover") && field == "promptBlocks" {
		var node struct {
			Settings struct{ Parameters map[string]any }
		}
		if json.Unmarshal(raw, &node) != nil {
			return false
		}
		mode := node.Settings.Parameters["custom"]
		if mode == nil {
			mode = fields["custom"].Default
		}
		if mode == "custom" || model == "suno-upload-cover" {
			return false
		}
	}
	return true
}
