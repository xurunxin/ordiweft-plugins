package receipts

// AgentMediaProfile records reviewed exceptions to the broker wire contracts.
// It carries no credentials, transports or execution hooks. The host still
// checks the broker's declared protocol, catalog, inputs and session scope.
type AgentMediaProfile struct {
	UseAdapterProvider, Responses, Messages, MessagesPDF bool
	BrowserImages, BrowserPDF, VideoRead                 bool
	MessageVideo, VideoWithVisionCatalog                 bool
	AudioDataURL, SeparateModalities                     bool
}

// AgentMedia matches exact provider and model IDs. Protocol compatibility or
// a reseller's model name does not grant the original provider's capabilities.
func AgentMedia(provider, model string) (p AgentMediaProfile) {
	switch provider {
	case "openai-compatible":
		p.UseAdapterProvider = true
	case "openai":
		p.Responses = true
		p.BrowserImages = model == "gpt-6.3-astra"
		p.BrowserPDF = model == "gpt-6.3-astra" || model == "gpt-6.2-sol"
		p.VideoRead = model == "gpt-6.3-astra"
	case "anthropic":
		p.Messages, p.MessagesPDF = true, true
	case "minimax", "minimax-cn":
		p.Messages = true
		switch model {
		case "MiniMax-M3", "MiniMax-M3.1-Flash", "MiniMax-M4-Highspeed":
			p.MessageVideo = true
		case "MiniMax-M4":
			// The Messages extension accepts video with a current vision
			// catalog even if that catalog omits video for this model.
			// https://platform.minimax.io/docs/api-reference/text-chat-anthropic
			p.MessageVideo, p.VideoWithVisionCatalog = true, true
		}
	case "alibaba", "alibaba-cn":
		p.AudioDataURL = true
		p.SeparateModalities = model == "qwen3-omni-flash"
	}
	return p
}

// ReferenceExecution identifies only the original, reviewed video recipes.
func ReferenceExecution(provider, model string) bool {
	if provider != "apimart" {
		return false
	}
	switch model {
	case "seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini",
		"seedance-2.0-frames", "seedance-2.0-fast-frames", "seedance-2.0-mini-frames",
		"seedance-2.5", "seedance-2.5-frames", "seedance-2-5-flash", "seedance-2-5-flash-frames",
		"MiniMax-H3", "MiniMax-H3-Max", "MiniMax-H3-frames", "MiniMax-H3-Max-frames",
		"magi-2", "magi-2-reference", "magi-2-frames",
		"magi-2.5", "magi-2.5-reference", "magi-2.5-frames",
		"seedance-2-6", "seedance-2-6-frames", "seedance-2-6-flash", "seedance-2-6-flash-frames",
		"MiniMax-H3-Lite", "MiniMax-H3-Lite-frames", "MiniMax-H3-Highspeed", "MiniMax-H3-Highspeed-frames":
		return true
	}
	return false
}

// MusicPromptField preserves the narrowly scoped editing rights of existing
// music prompts. The host still validates the field type, visibility and size.
func MusicPromptField(provider, model, field string) bool {
	return provider == "apimart" && (model == "suno" && field == "style" ||
		model == "suno-upload-cover" && (field == "gpt_description" || field == "tags"))
}
