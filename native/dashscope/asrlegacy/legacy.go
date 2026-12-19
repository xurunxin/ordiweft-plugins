// Package asrlegacy contains the frozen pre-plugin speech binding. Remove it
// only after existing credentials and unversioned jobs have been migrated.
package asrlegacy

import (
	_ "embed"
	"os"

	"gitea.nkit.top/xurx/Ordiweft/pkg/speech"
)

//go:embed protocol.json
var data []byte

var model = Protocol().Model

func Model() string { return model }
func Credentials() (string, string) {
	return os.Getenv("DASHSCOPE_API_KEY"), os.Getenv("DASHSCOPE_WORKSPACE_ID")
}
func Protocol() *speech.Protocol {
	p, err := speech.Decode(data)
	if err != nil {
		panic(err)
	}
	return p
}

const ReviewLabel = "Paraformer Realtime V2（云端）"
