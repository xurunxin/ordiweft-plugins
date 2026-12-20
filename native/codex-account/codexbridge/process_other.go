//go:build !windows

package codexbridge

import "os/exec"

func hideProcess(cmd *exec.Cmd) {}
