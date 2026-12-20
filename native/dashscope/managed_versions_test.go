package dashscope

import (
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"testing"
)

func TestManagedVoiceRoleIsBoundToRelease(t *testing.T) {
	for _, v := range []string{"1.0.0", "1.1.0", "1.2.0", "1.4.0"} {
		for _, role := range []string{"", "speaker", "other"} {
			expected := aigc.Model{ID: "qwen-audio-3.0-tts-plus", VoiceCloneInput: "speaker"}
			actual, regional := expected, expected
			actual.VoiceCloneInput = role
			ApplyManagedVoiceProfile(v, actual, &expected, &regional)
			accepted := role == "speaker" || (role == "" && (v == "1.0.0" || v == "1.1.0"))
			if (expected.VoiceCloneInput == role) != accepted || regional.VoiceCloneInput != "speaker" {
				t.Fatalf("version %s role %q", v, role)
			}
		}
	}
}
