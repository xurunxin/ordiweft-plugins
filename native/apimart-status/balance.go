package apimart140

import (
	"context"
	"encoding/json"
	receipt "github.com/xurunxin/ordiweft-plugins/native/apimart-status/receipts"
	"io"
	"os/exec"
	"time"
)

func ReadCredits(ctx context.Context, provider, digest, executable, dir, key string) (float64, bool) {
	if key == "" {
		return 0, false
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	switch provider {
	case receipt.Provider:
		if !receipt.BalanceSupported(digest) {
			return 0, false
		}
		cmd := exec.CommandContext(ctx, executable, "balance")
		cmd.Dir = dir
		cmd.Env = []string{"APIMART_API_KEY=" + key}
		cmd.WaitDelay = time.Second
		pipe, err := cmd.StdoutPipe()
		if err != nil || cmd.Start() != nil {
			return 0, false
		}
		var reply struct {
			Version int
			Unit    string
			Credits *float64
		}
		err = readBalance(pipe, &reply)
		if err != nil {
			cancel()
		}
		if cmd.Wait() != nil || err != nil || reply.Version != 1 || reply.Unit != "APIMART_CREDIT" || reply.Credits == nil {
			return 0, false
		}
		return *reply.Credits, true

	}
	return 0, false
}
func readBalance(r io.Reader, v any) error {
	data, err := io.ReadAll(io.LimitReader(r, 65537))
	if err != nil {
		return err
	}
	if len(data) > 65536 {
		return io.ErrShortBuffer
	}
	return json.Unmarshal(data, v)
}
