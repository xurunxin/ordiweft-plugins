package apimart140

import (
	"context"
	"errors"
	"io"
	"os/exec"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

var errStatus = errors.New("original task status unavailable")

func SupportsTaskStatus(provider, release, model string) bool {
	if release != apimartRelease151 && release != apimartRelease150 && (model == "suno-tags" || model == "suno-lyrics") {
		return false
	}
	return provider == "apimart" && (release == apimartRelease140 || release == apimartRelease142 || release == apimartRelease150 || release == apimartRelease151) && Capability(model) != ""
}

func OriginalTickets(model string, metadata []byte) []string {
	return Tickets(model, metadata)
}

// The only executable operation is the pinned release's read-only status CLI.
// Route and authentication are selected by that binary, never by a saved URL.
func ReadTaskStatus(ctx context.Context, executable, dir, provider string, release, model, capability string, metadata []byte, options map[string]any, secrets map[string]string) (aigc.Result, string, error) {
	if !SupportsTaskStatus(provider, release, model) || Capability(model) != capability || secrets["API_KEY"] == "" {
		return aigc.Result{}, "", errStatus
	}
	return Resolve(model, metadata, options, func(ticket string) ([]byte, error) {
		ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, executable, "status", model, ticket)
		cmd.Dir = dir
		cmd.Env = []string{"APIMART_API_KEY=" + secrets["API_KEY"]}
		cmd.WaitDelay = 2 * time.Second
		pipe, err := cmd.StdoutPipe()
		if err != nil || cmd.Start() != nil {
			return nil, errStatus
		}
		const limit = 1 << 20
		raw, err := io.ReadAll(io.LimitReader(pipe, limit+1))
		if err != nil || len(raw) > limit {
			cancel()
			_ = pipe.Close()
			_ = cmd.Wait()
			return nil, errStatus
		}
		if cmd.Wait() != nil {
			return nil, errStatus
		}
		return raw, nil
	})
}
