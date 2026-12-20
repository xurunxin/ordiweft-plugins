package tapnowweb

import (
	"testing"
)

func TestCatalogViewRendersLabelsFactsAndRefreshAction(t *testing.T) {
	view := renderCatalogView(Status{Catalog: Baseline()})
	if view.Title == "" || view.BusyLabel == "" || len(view.Models) == 0 || len(view.Facts) != 2 || view.Action.Path != "/refresh" || view.Action.Prefix != "admin" {
		t.Fatalf("view = %+v", view)
	}
	found := false
	for _, model := range view.Models {
		for _, mode := range model.Modes {
			if mode.ID == "text_to_image" && len(mode.Fields) > 0 {
				found = true
				if mode.Label != "文生图" {
					t.Fatalf("mode label = %q", mode.Label)
				}
				for _, field := range mode.Fields {
					if field.Label == "" || field.Summary == "" {
						t.Fatalf("empty field view = %+v", field)
					}
				}
			}
		}
	}
	if !found {
		t.Fatal("baseline catalog missing rendered text_to_image mode")
	}
	labels := catalogLabels()
	if labels.Modes["text_to_image"] != "文生图" || labels.Fields["imageSize"] == "" {
		t.Fatalf("catalog labels = %+v", labels)
	}
}
