// SPDX-License-Identifier: Apache-2.0
package breezetts

import (
	"errors"
	"os"
	"syscall"
)

func tryVoiceLock(file *os.File, exclusiveMode bool) (bool, error) {
	mode := syscall.LOCK_SH
	if exclusiveMode {
		mode = syscall.LOCK_EX
	}
	err := syscall.Flock(int(file.Fd()), mode|syscall.LOCK_NB)
	if errors.Is(err, syscall.EWOULDBLOCK) {
		return false, nil
	}
	return err == nil, err
}
