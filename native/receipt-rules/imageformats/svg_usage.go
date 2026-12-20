package imageformats

import "regexp"

var authorModel = regexp.MustCompile(`^gpt-[A-Za-z0-9_.:-]{0,156}$`)

// SVGUsage is the independent authoring-model receipt returned by the Images API.
type SVGUsage struct {
	Model     string `json:"model"`
	Input     *int64 `json:"input_tokens"`
	Output    *int64 `json:"output_tokens"`
	Reasoning *int64 `json:"reasoning_tokens"`
	Total     *int64 `json:"total_tokens"`
}

func (u *SVGUsage) Valid() bool {
	if u == nil || !authorModel.MatchString(u.Model) {
		return false
	}
	for _, n := range []*int64{u.Input, u.Output, u.Reasoning, u.Total} {
		if n == nil || *n < 0 || *n > 1e12 {
			return false
		}
	}
	return *u.Total == *u.Input+*u.Output && *u.Reasoning <= *u.Output
}
