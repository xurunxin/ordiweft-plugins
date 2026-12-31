package receipts

import "slices"

// OriginalTaskPolicy is a read-only observation contract, never an execution
// grant. Only the reviewed adapter can interpret historical terminal states.
type OriginalTaskPolicy struct {
	TerminalStates              []string
	LegacyObservationCapability string
}

func OriginalTask(provider string) OriginalTaskPolicy {
	switch provider {
	case "volcengine", "volcengine-ark":
		return OriginalTaskPolicy{TerminalStates: []string{"succeeded", "failed", "cancelled", "canceled", "expired"}}
	case "dashscope":
		return OriginalTaskPolicy{TerminalStates: []string{"SUCCEEDED", "FAILED", "CANCELED"}, LegacyObservationCapability: "video.generate"}
	}
	return OriginalTaskPolicy{}
}

func (p OriginalTaskPolicy) Confirmed(state string) bool {
	return slices.Contains(p.TerminalStates, state)
}

// ManagedEffect distinguishes a confirmed operation from a preparation-only
// receipt. Unknown slots can never authorize recovery.
func ManagedEffect(provider, slot string) (confirmed, known bool) {
	if provider == "dashscope" {
		switch slot {
		case "submit", "create-voice":
			return true, true
		case "upload", "retire-voice":
			return false, true
		}
	}
	return false, false
}
