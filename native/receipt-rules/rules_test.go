package receipts

import (
	"encoding/json"
	"testing"
)

func TestFrozenSnapshots(t *testing.T) {
	// Check the public selectors rather than opening files in the source tree.
	for _, entry := range []struct{ data, key string }{
		{Profiles(), "minimax"},
		{MediaProfiles(), "dashscope"},
		{Targets(), ""},
		{MediaGuides(), ""},
		{ChannelAccounts(), "volcengine"},
		{MediaTariffs(), "prices"},
		{Accounting(), "independentCredits"},
		{ResponseDiagnostics(), "codex"},
	} {
		if entry.key == "" {
			var items []json.RawMessage
			if json.Unmarshal([]byte(entry.data), &items) != nil || len(items) == 0 {
				t.Fatal("missing archived list")
			}
			continue
		}
		var items map[string]json.RawMessage
		if json.Unmarshal([]byte(entry.data), &items) != nil || len(items[entry.key]) == 0 {
			t.Fatal("missing archived field", entry.key)
		}
	}
}

func TestReferenceExecutionScope(t *testing.T) {
	for _, model := range []string{"seedance-2.5-frames", "MiniMax-H3", "magi-2-reference", "magi-2.5-reference", "MiniMax-H3-Lite", "seedance-2-6-flash-frames"} {
		if !ReferenceExecution("apimart", model) || ReferenceExecution("other", model) || ReferenceExecution("apimart", model+"-alias") {
			t.Fatal("changed video reference scope", model)
		}
	}
}

func TestReviewedMediaChannelAndModel(t *testing.T) {
	if !AgentMedia("openai", "gpt-6.3-astra").VideoRead || AgentMedia("reseller", "gpt-6.3-astra").VideoRead ||
		AgentMedia("openai", "gpt-6.2-sol").BrowserImages || !AgentMedia("openai", "gpt-6.2-sol").BrowserPDF {
		t.Fatal("changed model-specific browser or video authorization")
	}
	if !AgentMedia("minimax", "MiniMax-M4").VideoWithVisionCatalog || AgentMedia("minimax", "MiniMax-M4-Highspeed").VideoWithVisionCatalog ||
		AgentMedia("anthropic", "MiniMax-M4").MessageVideo || !AgentMedia("alibaba-cn", "qwen3-omni-flash").SeparateModalities {
		t.Fatal("changed catalog exceptions")
	}
}

func TestGuideRoutingAndSnapshotIsolation(t *testing.T) {
	for _, id := range []string{"prompt-gpt-image", "prompt-seedance", "prompt-magi", "prompt-voice-design"} {
		if !RequiresGuideRouting(id) || RequiresGuideRouting("managed:"+id) {
			t.Errorf("invalid exact routing for %q", id)
		}
	}
	first := VisualProfiles()
	first["prompt-gpt-image"].Goals[0] = "corrupted"
	delete(first, "prompt-seedance")
	next := VisualProfiles()
	if next["prompt-gpt-image"].Goals[0] != "local_edit" || len(next["prompt-seedance"].Goals) == 0 {
		t.Fatal("visual profile snapshot retained caller changes")
	}
}
