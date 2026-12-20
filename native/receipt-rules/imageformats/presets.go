package imageformats

import (
	"encoding/json"
	"fmt"
	"strings"
)

const (
	Provider    = "gpt-image"
	PresetLabel = "GPT Image"
)

func MatchesPreset(raw, aspect string, width, height int) bool {
	var job struct {
		Model      string
		Size       string
		Parameters struct {
			Custom *bool  `json:"custom_resolution"`
			Ratio  string `json:"aspect_ratio"`
			Tier   string `json:"resolution_tier"`
		}
	}
	if json.Unmarshal([]byte(raw), &job) != nil || !strings.HasPrefix(job.Model, "gpt-image-2") {
		return false
	}
	p := job.Parameters
	if p.Custom == nil || *p.Custom || p.Ratio != aspect {
		return false
	}
	size, err := PresetSize(p.Tier, p.Ratio)
	return err == nil && (job.Size == "" || job.Size == size) && size == fmt.Sprintf("%dx%d", width, height)
}

func EffectiveSize(provider, model string, p map[string]any, size string) string {
	if provider == Provider && strings.HasPrefix(model, "gpt-image-2") && p["custom_resolution"] != true {
		tier, _ := p["resolution_tier"].(string)
		ratio, _ := p["aspect_ratio"].(string)
		if preset, err := PresetSize(tier, ratio); err == nil {
			size = preset
		}
	}

	return size
}
