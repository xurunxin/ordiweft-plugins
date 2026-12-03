package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

func TestDepthManifestPairsInputsAndKeepsOptionalCheckpointsDisabled(t *testing.T) {
	models, err := depthModels(defaultModels)
	if err != nil {
		t.Fatal(err)
	}
	manifest := (depthPlugin{models: models}).Manifest()
	if err := manifest.Validate(); err != nil {
		t.Fatal(err)
	}
	if len(manifest.Models) != 12 || len(manifest.Nodes) != 2 || manifest.Scheduling.Concurrency != 1 {
		t.Fatal("expected six checkpoints for each of two tools sharing a single execution slot")
	}
	for _, model := range manifest.Models {
		id := strings.TrimPrefix(model.ID, imageModelPrefix)
		optional := id == "da2-base" || id == "da2-large" || id == "da3-large"
		if model.DefaultDisabled != optional || optional && model.UsageNote == "" {
			t.Errorf("incorrect default or usage note for %s", model.ID)
		}
	}
	manifest.Models[1].OutputKinds = []string{"video"}
	if manifest.Validate() == nil {
		t.Fatal("accepted a mismatched image tool output")
	}
}

func TestDepthAdapterRoutesToMatchingWorkerOutput(t *testing.T) {
	models, err := depthModels("small")
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		kind, model, path, contentType string
	}{
		{"video", "da3-small", "/v1/depth/depth-test", "video/mp4"},
		{"image", "image-da3-small", "/v1/image-depth/depth-test", "image/png"},
	} {
		t.Run(test.kind, func(t *testing.T) {
			worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != test.path || r.Header.Get("X-Depth-Model") != "small" {
					t.Error("adapter did not use the expected route and shared checkpoint")
				}
				w.Header().Set("Content-Type", test.contentType)
				_, _ = w.Write([]byte("mock depth result"))
			}))
			defer worker.Close()
			raw, err := json.Marshal(aigc.Generation{Provider: "video-depth", Model: test.model, Capability: test.kind + ".generate"})
			if err != nil {
				t.Fatal(err)
			}
			adapter := depthPlugin{models: models, workerURL: worker.URL}
			result, err := adapter.Execute(context.Background(), aigc.Request{
				JobID: "depth-test", Payload: raw,
				Inputs:  []aigc.Input{{Kind: test.kind, Role: "source", Data: []byte("sample")}},
				Secrets: map[string]string{tokenKey: strings.Repeat("x", 32)},
			}, nil)
			if err != nil {
				t.Fatal(err)
			}
			if len(result.Media) != 1 || result.Media[0].Kind != test.kind || string(result.Media[0].Data) != "mock depth result" {
				t.Fatal("worker output did not retain its media kind")
			}
		})
	}
}
