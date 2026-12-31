package dashscope

import (
	"os"
	"path/filepath"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	voices "gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/contentpack"
)

// Plugin tests use a pinned offline voice snapshot. A missing baseline must
// not turn the official-voice test into an empty loop.
func TestMain(m *testing.M) {
	if dir := os.Getenv("ORDIWEFT_TEST_VOICE_CATALOG"); dir != "" {
		voices.BindBaseline(func(collection string) string {
			if collection == "voices" {
				return dir
			}
			return ""
		})
		os.Exit(m.Run())
	}
	dir, err := os.MkdirTemp("", "voice-baseline-*")
	if err != nil {
		panic(err)
	}
	code := func() int {
		defer os.RemoveAll(dir)
		const catalog = `[{"provider":"dashscope","id":"Cherry","label":"Cherry","compatibleModels":["qwen3-tts-flash"]},{"provider":"dashscope","id":"longanhuan_v3.1","label":"Fixture","compatibleModels":["qwen-audio-3.1-tts-flash"]}]`
		for name, data := range map[string]string{"catalog.json": catalog, "doubao.json": "[]"} {
			if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0600); err != nil {
				panic(err)
			}
		}
		voices.BindBaseline(func(collection string) string {
			if collection == "voices" {
				return dir
			}
			return ""
		})
		return m.Run()
	}()
	os.Exit(code)
}
func TestEveryOfficialVoiceCanBindOnlyItsModel(t *testing.T) {
	all := voices.List("dashscope", "")
	if len(all) == 0 || os.Getenv("ORDIWEFT_TEST_VOICE_CATALOG") == "" && len(all) != 35 {
		t.Fatalf("voice fixture has %d entries", len(all))
	}
	for _, v := range all {
		model := v.CompatibleModels[0]
		r := aigc.Request{Voice: &aigc.Voice{Provider: "dashscope", ID: v.ID, Kind: "official", CompatibleModels: v.CompatibleModels}}
		g := aigc.Generation{Capability: "speech.generate", Model: model}
		if e := validateVoice(g, nil, r); e != nil {
			t.Fatalf("%s: %v", v.ID, e)
		}
		g.Model = "qwen3-tts-vd-2026-01-26"
		if validateVoice(g, nil, r) == nil {
			t.Fatal("official voice crossed models")
		}
	}
}
