// SPDX-License-Identifier: Apache-2.0
package main

import (
	"testing"

	catalog "github.com/xurunxin/ordiweft-plugins/native/model-gateway"
)

func TestSplitAndAdditionalProposalsStaySeparate(t *testing.T) {
	split, next := declarations(false), declarations(true)
	if len(split) != 5 || len(next) != 7 {
		t.Fatalf("unexpected providers: %d split, %d additional", len(split), len(next))
	}
	for _, m := range catalog.Catalog() {
		if !catalog.Additional(m) {
			continue
		}
		row := next[m.Provider][m.Model]
		if row["key"] != m.Key {
			row = proposals(true, true)[m.Provider][m.Model]
		}
		if split[m.Provider] != nil || row["key"] != m.Key || row["channelId"] != m.Provider+"/"+m.Route || row["receipt"] != "channel-v1" || row["converter"] != "v1" {
			t.Fatalf("wrong proposal for %s/%s", m.Provider, m.Model)
		}
	}
}
