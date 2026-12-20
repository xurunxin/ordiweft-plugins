package tapnow

import (
	"errors"
	"io/fs"
	"os"
	"testing"

	"gitea.nkit.top/xurx/Ordiweft/pkg/plugincontrol/contentpack"
)

func TestActualSnapshotViewsMetadataAndWholeCatalogSearch(t *testing.T) {
	if dir := os.Getenv("ORDIWEFT_TEST_CHARACTER_CATALOG"); dir != "" {
		contentpack.BindBaseline(func(collection string) string {
			if collection == "characters" {
				return dir
			}
			return ""
		})
	}
	p, e := characterQuery(0, 60, "", "", nil)
	if errors.Is(e, fs.ErrNotExist) && os.Getenv("ORDIWEFT_TEST_CHARACTER_CATALOG") == "" {
		t.Skip("installed content baseline is unavailable")
	}
	if e != nil || p.Total != 8979 || len(p.Items) != 60 || p.NextOffset == nil {
		t.Fatalf("catalog: %v %+v", e, p)
	}
	base, _ := characterBaseline()
	rows := base.rows
	seen := map[string]bool{}
	categories := map[string]bool{}
	for _, r := range rows {
		if seen[r["id"]] {
			t.Fatal("duplicate source ID")
		}
		seen[r["id"]] = true
		v := characterResource(r)
		c := v.Bundle.Character
		categories[c.Category] = true
		if len(v.Bundle.Items) != 4 || len(c.Attributes) != len(characterFields) || c.Source.ID != r["id"] || c.Source.CharacterID != r["character_id"] || c.Outfit != r["outfit"] || c.Features != r["distinctive_features"] {
			t.Fatal("lost character metadata", r["id"])
		}
		for _, slot := range characterSlots {
			if !characterImageURL(r[slot[0]]) {
				t.Fatal("untrusted or missing view", r["id"], slot)
			}
		}
	}
	if len(categories) != 5 {
		t.Fatal(categories)
	}
	last := rows[len(rows)-1]
	q, e := characterQuery(0, 100, last["filter_worldview"], last["character_id"], map[string]string{"性别": last["gender"]})
	if e != nil || q.Total != 1 || q.Items[0].Bundle.Character.Source.ID != last["id"] {
		t.Fatal("search only covered initial page", e, q.Total)
	}
	p2, _ := characterQuery(60, 60, "", "", nil)
	if p.Items[59].ID == p2.Items[0].ID || p.Total != p2.Total {
		t.Fatal("pagination")
	}
	if _, e = characterQuery(-1, 60, "", "", nil); e == nil {
		t.Fatal("negative offset")
	}
	for _, u := range []string{"http://app.tapnow.ai/api/conversation/storage/uploads/x", "https://evil.example/api/conversation/storage/uploads/x", "https://app.tapnow.ai/api/conversation/storage/uploads/../x", "https://app.tapnow.ai/api/conversation/storage/uploads/x?token=secret"} {
		if characterImageURL(u) {
			t.Fatal("accepted arbitrary URL", u)
		}
	}
}
