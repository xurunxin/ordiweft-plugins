package fishspeech

import (
	_ "embed"
	"encoding/json"
	"testing"
)

//go:embed fixtures.json
var fixtureData []byte

func TestSharedGrammarFixtures(t *testing.T) {
	var cases []struct {
		Model, Text string
		Speakers    int
		Valid       bool
	}
	if err := json.Unmarshal(fixtureData, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if err := Validate(c.Model, c.Text, c.Speakers); (err == nil) != c.Valid {
			t.Errorf("%s %s: %v", c.Model, c.Text, err)
		}
	}
}
func TestSpokenContentKeepsWordsAndWhitespace(t *testing.T) {
	if got := Spoken(`<|speaker:0|>[温柔地]价格 <emphasis>2.50</emphasis> 元。`); got != "价格 2.50 元。" {
		t.Fatal(got)
	}
}
