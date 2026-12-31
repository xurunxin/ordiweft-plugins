// SPDX-License-Identifier: Apache-2.0
package breezetts

import (
	"os"
	"syscall"
	"unsafe"
)

var lockFileEx = syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx")

func tryVoiceLock(file *os.File, exclusiveMode bool) (bool, error) {
	const exclusive, failImmediately = 2, 1
	const lockViolation = syscall.Errno(33)
	var offset syscall.Overlapped
	flags := uintptr(failImmediately)
	if exclusiveMode {
		flags |= exclusive
	}
	ret, _, err := lockFileEx.Call(file.Fd(), flags, 0, 1, 0, uintptr(unsafe.Pointer(&offset)))
	if ret != 0 {
		return true, nil
	}
	if err == lockViolation {
		return false, nil
	}
	return false, err
}
