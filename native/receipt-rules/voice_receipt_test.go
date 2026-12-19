package receipts

import "testing"

func TestFishOriginalRejectionEvidence(t *testing.T) {
	original := []byte(`{"failure":{"status":401,"uncertain":false}}`)
	if !LegacySpeechRejection("fish-audio", original) || LegacySpeechRejection("other", original) {
		t.Fatal("wrong provider scope")
	}
	for _, record := range []string{`{}`, `{"failure":{"status":500}}`, `{"failure":{"status":401,"uncertain":true}}`, `{"failure":{"status":200}}`, `null`} {
		if LegacySpeechRejection("fish-audio", []byte(record)) {
			t.Fatal("ambiguous receipt promoted", record)
		}
	}
}
