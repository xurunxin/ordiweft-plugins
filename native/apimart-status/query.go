package apimart140

import (
	"context"
	"errors"
	receipt "github.com/xurunxin/ordiweft-plugins/native/apimart-status/receipts"
	"io"
	"os/exec"
	"time"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

var errStatus = errors.New("original task status unavailable")

// The only executable operation is the pinned release's read-only status CLI.
// Route and authentication are selected by that binary, never by a saved URL.
func ReadTaskStatus(ctx context.Context, executable, dir, provider string, release, model, capability string, metadata []byte, options map[string]any, secrets map[string]string) (aigc.Result, string, error) {
	if !receipt.Recognizes(provider, release, model) || receipt.Capability(model) != capability || secrets["API_KEY"] == "" {
		return aigc.Result{}, "", errStatus
	}
	return receipt.Resolve(model, metadata, options, func(ticket string) ([]byte, error) {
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
			readErr := ctx.Err()
			cancel()
			_ = pipe.Close()
			_ = cmd.Wait()
			if readErr != nil {
				return nil, readErr
			}
			return nil, errStatus
		}
		if cmd.Wait() != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			return nil, errStatus
		}
		return raw, nil
	})
}
