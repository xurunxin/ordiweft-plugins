package deployment

import (
	"context"
	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
	"gitea.nkit.top/xurx/Ordiweft/pkg/modelruntime"
	reader "github.com/xurunxin/ordiweft-plugins/native/apimart-status"
	receipt "github.com/xurunxin/ordiweft-plugins/native/apimart-status/receipts"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope/asrlegacy"
	"github.com/xurunxin/ordiweft-plugins/native/dashscope/documents"
	"io"
)

// Metadata recognition alone does not grant a process execution capability.
type ProcessReader struct {
	ReadTaskStatus func(context.Context, string, string, string, string, string, string, []byte, map[string]any, map[string]string) (aigc.Result, string, error)
	ReadCredits    func(context.Context, string, string, string, string, string) (float64, bool)
}

func Reader(id string) (ProcessReader, bool) {
	switch id {
	case receipt.Provider:
		return ProcessReader{reader.ReadTaskStatus, reader.ReadCredits}, true
	default:
		return ProcessReader{}, false
	}
}
func ReviewedProcess(profile, version string) string { return receipt.ReviewedDigest(profile, version) }
func HasLegacySpeechCredentials() bool {
	key, account := asrlegacy.Credentials()
	return key != "" && (asrlegacy.Protocol().AccountHeader == "" || account != "")
}
func SupportsDocument(provider string) bool                                 { return provider == documents.Provider }
func NewDocument(o modelruntime.DocumentOptions) (*documents.Worker, error) { return documents.New(o) }

const ManifestUsage = "|" + dashscope.ManifestCommandName

func ManifestCommand(args []string, out io.Writer) (bool, error) {
	if len(args) == 0 || args[0] != dashscope.ManifestCommandName {
		return false, nil
	}
	return true, dashscope.ManifestCommand(args[1:], out)
}
