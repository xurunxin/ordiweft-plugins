// Package script provides pure prompt rules without linking synthesis adapters.
package script

import speech "gitea.nkit.top/xurx/Ordiweft/pkg/fishspeech"

const PromptFormat = speech.PromptFormat
const PromptSkill = speech.PromptSkill

var (
	HasScript      = speech.HasScript
	Instructions   = speech.Instructions
	MatchesRequest = speech.MatchesRequest
	OptionalPrompt = speech.OptionalPrompt
	RewriteLiteral = speech.RewriteLiteral
	SpeakerCount   = speech.SpeakerCount
	ValidCandidate = speech.ValidCandidate
	ValidMode      = speech.ValidMode
)
