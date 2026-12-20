// SPDX-License-Identifier: Apache-2.0
package main

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

// The adapter never supplies an outbound prompt. Both operations must declare
// the same projection in their approved connection policies.
func TestPromptProjectionUsesOriginalRequest(t *testing.T) {
	var first any
	for _, op := range []string{"generate", "edit"} {
		body, err := os.ReadFile("policies/" + op + ".json")
		var p struct {
			Body struct {
				Prompt struct {
					Source          string `json:"$host"`
					ReferenceSyntax string
					Suffixes        []struct {
						Parameter, Text, Tail string
						Values                map[string]string
					}
				}
			}
		}
		if err != nil || json.Unmarshal(body, &p) != nil {
			t.Fatal(op, err)
		}
		projection := p.Body.Prompt
		if projection.Source != "prompt" || projection.ReferenceSyntax != "plain-lower-numbered" || len(projection.Suffixes) != 2 {
			t.Fatal(op, "missing reference or parameter projection")
		}
		ratio, style := projection.Suffixes[0], projection.Suffixes[1]
		if auto, ok := ratio.Values["auto"]; !ok || auto != "" || ratio.Parameter != "ratio" || ratio.Values["360"] != "2:1" || ratio.Values["16:9"] != "16:9" || style.Parameter != "style" || style.Text == "" {
			t.Fatal(op, "unexpected ratio or style semantics")
		}
		if first != nil && !reflect.DeepEqual(first, projection) {
			t.Fatal("generation and editing disagree")
		}
		first = projection
	}
}
