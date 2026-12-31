package receipts

import "testing"

func TestManagedReceiptBoundaries(t *testing.T) {
	for _, item := range []struct {
		provider, slot   string
		confirmed, known bool
	}{
		{"dashscope", "submit", true, true}, {"dashscope", "create-voice", true, true},
		{"dashscope", "retire-voice", false, true}, {"dashscope", "upload", false, true}, {"dashscope", "unknown", false, false}, {"another", "submit", false, false},
	} {
		if confirmed, known := ManagedEffect(item.provider, item.slot); confirmed != item.confirmed || known != item.known {
			t.Fatalf("unexpected receipt state %s/%s", item.provider, item.slot)
		}
	}
	if !OriginalTask("dashscope").Confirmed("FAILED") || OriginalTask("dashscope").Confirmed("failed") ||
		!OriginalTask("volcengine").Confirmed("failed") || OriginalTask("volcengine").Confirmed("FAILED") ||
		OriginalTask("other").Confirmed("FAILED") || OriginalTask("dashscope").Confirmed("UNKNOWN") {
		t.Fatal("terminal receipt classification changed")
	}
}

func TestRecognitionAuditRequiresReviewedRate(t *testing.T) {
	const model = "paraformer-realtime-v2"
	rates := map[string]string{"dashscope/" + model + "/cn-beijing/audio_second": "0.007"}
	if _, ok := RecognitionPrice("dashscope", model, rates); ok {
		t.Fatal("wrong provider accepted")
	}
	if _, ok := RecognitionPrice("dashscope-asr", "other", rates); ok {
		t.Fatal("wrong model accepted")
	}
	price, ok := RecognitionPrice("dashscope-asr", model, rates)
	if !ok || price.Rate != "0.00024" || price.Checked != "2026-11-30" {
		t.Fatal("unreviewed update changed the legacy tariff")
	}
	rates["_checked/dashscope/"+model] = "2026-12-20"
	price, ok = RecognitionPrice("dashscope-asr", model, rates)
	if !ok || price.Rate != "0.007" || price.Checked != "2026-12-20" {
		t.Fatal("reviewed rate missing")
	}
}
