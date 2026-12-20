package codexauth

import (
	"flag"
	"testing"
)

func TestSplitAccountDefaults(t *testing.T) {
	for _, mode := range []string{"", "direct", "existing", "managed", "unexpected"} {
		t.Run(mode, func(t *testing.T) {
			t.Setenv("ORDIWEFT_CODEX_MODE", mode)
			t.Setenv("ORDIWEFT_SPLIT_BACKEND", "1")
			var o Options
			o.Flags(flag.NewFlagSet("split", flag.ContinueOnError))
			if o.Home != "/owner-codex" || o.reuse != (mode == "existing") || o.managed != (mode == "managed") || o.invalidDeployment != (mode == "unexpected") {
				t.Fatal("changed split deployment defaults")
			}
			if mode == "unexpected" && o.Validate() == nil {
				t.Fatal("unknown mode accepted")
			}
			t.Setenv("ORDIWEFT_SPLIT_BACKEND", "")
			var standalone Options
			standalone.Flags(flag.NewFlagSet("standalone", flag.ContinueOnError))
			if standalone.Home != "" || standalone.reuse || standalone.managed || standalone.Validate() != nil {
				t.Fatal("standalone process inherited deployment privileges")
			}
		})
	}
}
