package apimart140

import (
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/pluginhost"
)

func TestAPIMartReviewedReceipts(t *testing.T) {
	for version, digest := range map[string]string{
		"1.6.0": "5e5505164deb4726314a0d00d2c87b77b12991a776e68e759e2cf3545cf50ecc",
		"1.5.1": "b23777ab3f0ddedb55cb985dfcf95fd7d47bdc12d831853b906f02fd9e56bcbd",
		"1.5.2": "643ff2b1d9ab1e087bcaf2bc03399cc47d6d3ca67a3bbf0a08fdd4099cd52805",
	} {
		if ReviewedDigest(pluginhost.APIMartStdioProfile, version) != digest ||
			!BalanceSupported(digest) || !Recognizes("apimart", digest, "gemini-nano-banana-3") ||
			!Recognizes("apimart", digest, "suno-tags") || Recognizes("other", digest, "gemini-nano-banana-3") {
			t.Fatalf("unexpected receipt policy for %s", version)
		}
	}
	if ReviewedDigest(pluginhost.HiggsfieldStdioProfile, "1.5.2") != "" ||
		Recognizes("apimart", apimartRelease152+"0", "gemini-nano-banana-3") ||
		Recognizes("apimart", apimartRelease142, "suno-tags") {
		t.Fatal("unreviewed receipt accepted")
	}
}
