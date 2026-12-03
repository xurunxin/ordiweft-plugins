package aigc

import (
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"
)

const MaxPromptResultBytes = 32 << 10
const MaxImageLayerBytes = 32 << 10

func (m Media) ValidatePromptText() error {
	if m.Kind != "text" || m.URL != "" || m.Voice != nil || m.TrackName != "" || len(m.ImageLayer) != 0 || len(m.Data) > MaxPromptResultBytes || !utf8.Valid(m.Data) || strings.TrimSpace(string(m.Data)) == "" {
		return errors.New("invalid prompt text")
	}
	return nil
}
func (m Media) ValidateImageLayer() error {
	if len(m.ImageLayer) == 0 {
		return nil
	}
	var layer struct {
		Index *int `json:"z_index"`
	}
	if m.Kind != "image" || len(m.ImageLayer) > MaxImageLayerBytes || !utf8.Valid(m.ImageLayer) || json.Unmarshal(m.ImageLayer, &layer) != nil || layer.Index == nil || *layer.Index < 0 || *layer.Index > 100 {
		return errors.New("invalid image layer")
	}
	return nil
}
