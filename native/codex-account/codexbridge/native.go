package codexbridge

import (
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

func childEnvironment(home string) []string {
	out := []string{}
	for _, entry := range os.Environ() {
		key, _, _ := strings.Cut(entry, "=")
		upper := strings.ToUpper(key)
		if strings.HasPrefix(upper, "OPENAI_") || strings.HasPrefix(upper, "CODEX_") {
			continue
		}
		out = append(out, entry)
	}
	return append(out, "CODEX_HOME="+home)
}

func validExistingProfile(home, working string) bool {
	if !filepath.IsAbs(home) || !filepath.IsAbs(working) || strings.HasPrefix(filepath.VolumeName(home), `\\`) {
		return false
	}
	info, err := os.Lstat(home)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return false
	}
	rel, err := filepath.Rel(filepath.Clean(home), filepath.Clean(working))
	return err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
func startNative(ctx context.Context, binary, home, working string, reuse bool) (*rpcClient, error) {
	path, err := exec.LookPath(binary)
	if err != nil {
		return nil, ErrUnavailable
	}
	if runtime.GOOS == "windows" && strings.ToLower(filepath.Ext(path)) != ".exe" {
		return nil, ErrUnavailable
	}
	if reuse && !validExistingProfile(home, working) {
		return nil, ErrUnavailable
	}
	home, err = filepath.Abs(home)
	if err != nil {
		return nil, ErrUnavailable
	}
	if current, err := os.UserHomeDir(); !reuse && err == nil && strings.EqualFold(filepath.Clean(home), filepath.Join(current, ".codex")) {
		return nil, ErrUnavailable
	}
	if info, err := os.Lstat(home); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return nil, ErrUnavailable
	}
	version := exec.CommandContext(ctx, path, "--version")
	version.Env = childEnvironment(home)
	version.Stderr = io.Discard
	hideProcess(version)
	raw, err := version.Output()
	if err != nil {
		return nil, ErrUnavailable
	}
	if strings.TrimSpace(string(raw)) != "codex-cli "+CLIVersion {
		return nil, ErrVersion
	}
	// Existing-mode credential lookup belongs to the official CLI.
	if !reuse {
		if err := os.MkdirAll(home, 0700); err != nil {
			return nil, ErrUnavailable
		}
		working = filepath.Join(home, "workspace")
	}
	if err := os.MkdirAll(working, 0700); err != nil {
		return nil, ErrUnavailable
	}
	args := []string{"app-server", "--listen", "stdio://"}
	if !reuse {
		args = append(args, "-c", `cli_auth_credentials_store="file"`)
	}
	cmd := exec.Command(path, args...)
	cmd.Env = childEnvironment(home)
	cmd.Dir = working
	cmd.Stderr = io.Discard
	hideProcess(cmd)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, ErrUnavailable
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		stdin.Close()
		return nil, ErrUnavailable
	}
	if cmd.Start() != nil {
		stdin.Close()
		stdout.Close()
		return nil, ErrUnavailable
	}
	var stop sync.Once
	done := make(chan struct{})
	cleanup := func() { stop.Do(func() { _ = cmd.Process.Kill(); _ = stdin.Close(); _ = stdout.Close(); <-done }) }
	go func() { _ = cmd.Wait(); close(done) }()
	// Process lifetime belongs to the server, never to one HTTP response context.
	return newRPC(stdout, stdin, cleanup), nil
}
