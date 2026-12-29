// SPDX-License-Identifier: Apache-2.0
package main

import (
	"bytes"
	"encoding/csv"
	"maps"
	"os"
	"path/filepath"
	"testing"
)

func TestPinnedInventory(t *testing.T) {
	module := filepath.Join("..", "..")
	repo := filepath.Join(module, "..", "..")
	root := filepath.Join(repo, "plugins", "ordiweft-migrations")
	if _, err := os.Stat(root); os.IsNotExist(err) {
		t.Skip("plugin source tree not present")
	}
	src, report := generate(root)
	for name, want := range map[string][]byte{
		filepath.Join(module, "inventory_generated.go"):            src,
		filepath.Join(repo, "docs", "model-gateway-inventory.tsv"): report,
	} {
		got, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(bytes.ReplaceAll(got, []byte("\r\n"), []byte("\n")), want) {
			t.Fatalf("review pins and rerun go generate: stale %s", name)
		}
	}
	reader := csv.NewReader(bytes.NewReader(report))
	reader.Comma = '\t'
	rows, err := reader.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	counts := map[string]int{}
	for _, row := range rows[1:] {
		counts[row[4]]++
	}
	// Snapshot of the reviewed 523 models plus six packages without static
	// declarations. New releases must undergo a new classification review.
	want := map[string]int{"new": 180, "mapped": 189, "system": 3, "hidden": 20, "original-task": 23, "disabled": 108, "dynamic": 3, "content": 3}
	if !maps.Equal(counts, want) {
		t.Fatalf("unreviewed inventory change: %v", counts)
	}
}
