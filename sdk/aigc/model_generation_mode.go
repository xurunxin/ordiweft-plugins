package aigc

import (
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"
)

// ModelGenerationMode groups distinct execution models into one model picker
// entry and one managed model. Each mode keeps its own model ID, schema,
// pricing and admission rules; Family is the shared management identity.
type ModelGenerationMode struct {
	Family         string     `json:"family"`
	FamilyLabel    string     `json:"familyLabel"`
	FamilyNote     string     `json:"familyNote,omitempty"`
	Label          string     `json:"label"`
	Intent         string     `json:"intent"`
	Images         InputRange `json:"images"`
	Videos         InputRange `json:"videos"`
	Audios         InputRange `json:"audios"`
	MinInputs      int        `json:"minInputs,omitempty"`
	ManualOnly     bool       `json:"manualOnly,omitempty"`
	TextLabel      string     `json:"textLabel,omitempty"`
	TextAudioMax   int        `json:"textAudioMax,omitempty"`
	MediaImagesMin int        `json:"mediaImagesMin,omitempty"`
}

// InputIntent identifies the execution mode from the effective inputs. A
// combined model may expose a text alternative with an optional audio track.
func (m ModelGenerationMode) InputIntent(total, audio int) string {
	if m.TextLabel != "" && total == audio && audio <= m.TextAudioMax {
		return "text"
	}
	return m.Intent
}

func (m ModelGenerationMode) validateInputs(inputs []Input) error {
	if len(inputs) < m.MinInputs {
		return fmt.Errorf("generation mode requires at least %d references", m.MinInputs)
	}
	counts := map[string]int{}
	for _, input := range inputs {
		counts[input.Kind]++
	}
	for kind, limit := range map[string]InputRange{"image": m.Images, "video": m.Videos, "audio": m.Audios} {
		if counts[kind] < limit.Min || counts[kind] > limit.Max {
			return fmt.Errorf("%s references require %d–%d inputs", kind, limit.Min, limit.Max)
		}
	}
	if m.InputIntent(len(inputs), counts["audio"]) != "text" && counts["image"] < m.MediaImagesMin {
		return fmt.Errorf("generation mode requires at least %d images", m.MediaImagesMin)
	}
	return nil
}

func validateModelGenerationMode(model Model) error {
	mode := model.GenerationMode
	if mode == nil {
		return nil
	}
	validLabel := func(label string) bool {
		return strings.TrimSpace(label) != "" && utf8.RuneCountInString(label) <= 120 && !strings.ContainsAny(label, "\x00\r\n")
	}
	if !validLabel(mode.Family) || !validLabel(mode.FamilyLabel) || !validLabel(mode.Label) ||
		utf8.RuneCountInString(mode.FamilyNote) > 240 || strings.ContainsAny(mode.FamilyNote, "\x00\r\n") ||
		model.Hidden || model.TaskContinuation != nil || model.FromDraft != nil || !validModeIntent(mode.Intent) {
		return fmt.Errorf("invalid model generation mode: %s", model.ID)
	}
	minimum, maximum := 0, 0
	for kind, limit := range map[string]InputRange{"image": mode.Images, "video": mode.Videos, "audio": mode.Audios} {
		if limit.Min < 0 || limit.Max < limit.Min || limit.Max > model.MaxInputs || limit.Max > 0 && !slices.Contains(model.InputKinds, kind) {
			return fmt.Errorf("invalid model generation mode input range: %s", model.ID)
		}
		minimum += limit.Min
		maximum += limit.Max
	}
	if minimum > model.MaxInputs || mode.MinInputs < 0 || mode.MinInputs > model.MaxInputs || mode.MinInputs > maximum {
		return fmt.Errorf("invalid model generation mode input minimum: %s", model.ID)
	}
	if mode.TextAudioMax < 0 || mode.TextAudioMax > mode.Audios.Max ||
		mode.MediaImagesMin < 0 || mode.MediaImagesMin > mode.Images.Max ||
		mode.TextLabel == "" && (mode.TextAudioMax != 0 || mode.MediaImagesMin != 0) {
		return fmt.Errorf("invalid generation mode variant inputs: %s", model.ID)
	}
	if mode.TextLabel != "" && (!validLabel(mode.TextLabel) || mode.Intent == "text" || minimum > 0 || mode.MinInputs > 0 || maximum == 0) {
		return fmt.Errorf("invalid model generation mode text alternative: %s", model.ID)
	}
	return nil
}
