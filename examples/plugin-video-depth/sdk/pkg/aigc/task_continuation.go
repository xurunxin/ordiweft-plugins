package aigc

import (
	"fmt"
	"slices"
	"strings"
)

// TaskContinuationSpec offers a generation model from an owned result version.
// The adapter maps the private source ticket to its upstream request.
type TaskContinuationSpec struct {
	Mask                bool           `json:"mask,omitempty"`
	AllowOptionalPrompt bool           `json:"allowOptionalPrompt,omitempty"`
	SourceModels        []string       `json:"sourceModels"`
	SourceWhen          map[string]any `json:"sourceWhen,omitempty"`
	ActionLabel         string         `json:"actionLabel"`
	MaxAgeSeconds       int64          `json:"maxAgeSeconds,omitempty"`
}

type SourceTask struct {
	Ticket      string `json:"ticket"`
	OutputIndex int    `json:"outputIndex"`
	ItemIndex   int    `json:"itemIndex,omitempty"`
}

type TaskOrigin struct {
	SourceTask
	CreatedAt int64 `json:"createdAt"`
}

func (s SourceTask) Valid() bool {
	return s.OutputIndex >= 0 && s.OutputIndex < 16 && s.ItemIndex >= 0 && s.ItemIndex < 16 && len(s.Ticket) > 0 && len(s.Ticket) <= 256 &&
		!strings.ContainsAny(s.Ticket, "\x00\r\n\t ")
}

func (s TaskContinuationSpec) Accepts(model string, parameters map[string]any) bool {
	return slices.Contains(s.SourceModels, model) && matchesConditions(s.SourceWhen, parameters)
}

func (m Manifest) CanProduceTaskSource(model string, parameters map[string]any) bool {
	for _, target := range m.Models {
		if target.TaskContinuation != nil && target.TaskContinuation.Accepts(model, parameters) {
			return true
		}
	}
	return false
}

func TaskContinuationMediaKind(capability string) string {
	switch capability {
	case "video.generate":
		return "video"
	case "image.generate":
		return "image"
	case "music.generate":
		return "audio"
	default:
		return ""
	}
}

func validateTaskContinuations(m Manifest) error {
	models := make(map[string]Model, len(m.Models))
	for _, model := range m.Models {
		models[model.ID] = model
	}
	// A source has one continuation model which can offer a choice of operations.
	sources := map[string]string{}
	for _, target := range m.Models {
		spec := target.TaskContinuation
		if spec == nil {
			continue
		}
		if m.APIVersion < 2 || m.Runtime != "process" || len(m.Secrets) == 0 ||
			TaskContinuationMediaKind(target.Capability) == "" || !target.Hidden || !validContinuationInputs(target) || target.Prompt == nil ||
			target.Prompt.Parameter != "" || target.FromDraft != nil || target.DraftOutput != nil ||
			len(spec.SourceModels) == 0 || len(spec.SourceModels) > 16 || len(spec.SourceWhen) > 16 ||
			strings.TrimSpace(spec.ActionLabel) == "" || len([]rune(spec.ActionLabel)) > 48 ||
			strings.ContainsAny(spec.ActionLabel, "\x00\r\n") ||
			spec.MaxAgeSeconds < 0 || spec.MaxAgeSeconds > 365*86400 {
			return fmt.Errorf("invalid task continuation for %s", target.ID)
		}
		for _, id := range spec.SourceModels {
			source, ok := models[id]
			if !ok || sources[id] != "" || source.Capability != target.Capability {
				return fmt.Errorf("invalid task continuation source %s", id)
			}
			sources[id] = target.ID
			for key, value := range spec.SourceWhen {
				field, ok := source.Fields[key]
				if !ok || field.Type == "object" || field.Type == "array" || field.Type == "string" && len(field.Enum) == 0 {
					return fmt.Errorf("invalid task continuation source parameter %s", key)
				}
				if err := ValidateDefaults(source, map[string]any{key: value}); err != nil {
					return err
				}
			}
		}
	}
	for start := range sources {
		seen := map[string]bool{}
		for next := start; next != ""; next = sources[next] {
			if seen[next] {
				return fmt.Errorf("cyclic task continuation for %s", start)
			}
			seen[next] = true
		}
	}
	return nil
}

func validContinuationInputs(model Model) bool {
	if !model.TaskContinuation.Mask {
		return model.MaxInputs == 0 && len(model.InputKinds) == 0
	}
	role, ok := model.InputRoles["mask"]
	return model.Capability == "image.generate" && model.MaxInputs == 1 && len(model.InputKinds) == 1 && model.InputKinds[0] == "image" &&
		len(model.InputRoles) == 1 && ok && role.Kind == "image" && role.Required && len(role.VisibleWhen) == 0
}
