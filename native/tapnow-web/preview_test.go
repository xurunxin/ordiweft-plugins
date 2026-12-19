package tapnowweb

import "testing"

func TestCanonicalPreviewSourceRejectsUnexpectedOrigins(t *testing.T) {
	good := "https://files.tapnow.media/api/conversation/storage/uploads/11111111-2222-3333-4444-555555555555"
	if canonicalPreviewSource(good) != good {
		t.Fatal("canonical production preview rejected")
	}
	for _, unsafe := range []string{
		good + "?token=secret",
		"https://files.tapnow.media.evil/api/conversation/storage/uploads/11111111-2222-3333-4444-555555555555",
		"http://files.tapnow.media/api/conversation/storage/uploads/11111111-2222-3333-4444-555555555555",
		"https://files.tapnow.media/api/conversation/storage/uploads/../../private",
		"https://evil.example/api/conversation/storage/uploads/11111111-2222-3333-4444-555555555555",
	} {
		if canonicalPreviewSource(unsafe) != "" {
			t.Fatal("unsafe preview source accepted", unsafe)
		}
	}
}
