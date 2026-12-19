package dashscope

import "errors"

// PublicExecutionMessage trusts only the adapter's own sanitized failure.
// Wrapping errors can include private upstream details.
func (*Plugin) PublicExecutionMessage(err error) string {
	var failure *Failure
	if errors.As(err, &failure) && failure != nil {
		return failure.PublicMessage()
	}
	return ""
}
