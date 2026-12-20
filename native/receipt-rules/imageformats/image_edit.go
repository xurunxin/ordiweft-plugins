package imageformats

import (
	"encoding/json"
	"slices"
)

// ImageEditPolicy identifies the reference roles and draft format of an
// existing editor. It never grants access to an asset or overrides its owner.
type ImageEditPolicy struct {
	ModeField, BaseRole, MaskRole string
	hidden                        []string
}

func ImageEdit(provider string) (ImageEditPolicy, bool) {
	if provider != Provider {
		return ImageEditPolicy{}, false
	}
	return ImageEditPolicy{ModeField: "edit_overlay", BaseRole: "image01", MaskRole: "mask", hidden: []string{"mask", "markup"}}, true
}

func (p ImageEditPolicy) HiddenPromptRole(role string) bool {
	return slices.Contains(p.hidden, role)
}

// DraftBase reads the selected historical draft, never another mode's base.
func (p ImageEditPolicy) DraftBase(node json.RawMessage, mode string) (string, bool, error) {
	var saved struct {
		Settings struct {
			Edit struct {
				Drafts map[string]struct {
					BaseSrc string `json:"baseSrc"`
				} `json:"drafts"`
			} `json:"gptImageEdit"`
		} `json:"settings"`
	}
	if err := json.Unmarshal(node, &saved); err != nil {
		return "", false, err
	}
	binding, ok := saved.Settings.Edit.Drafts[mode]
	return binding.BaseSrc, ok, nil
}
