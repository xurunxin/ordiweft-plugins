package imageformats

import (
	"fmt"
	"testing"
)

func TestPresetSizesAndReferenceBoundary(t *testing.T) {
	for _, c := range []struct{ tier, ratio, want string }{{"1k", "auto", "auto"}, {"1k", "360", "1440x720"}, {"4k", "360", "3840x1920"}, {"1k", "1:1", "1024x1024"}, {"1k", "16:9", "1360x768"}, {"1080p", "16:9", "1920x1088"}, {"2k", "16:9", "2736x1536"}, {"4k", "1:1", "2880x2880"}, {"4k", "16:9", "3840x2160"}} {
		got, e := PresetSize(c.tier, c.ratio)
		if e != nil || got != c.want {
			t.Fatal(c, got, e)
		}
	}
	for _, tier := range []string{"1k", "1080p", "2k", "4k"} {
		for _, ratio := range []string{"1:1", "4:3", "3:4", "16:9", "9:16", "21:9", "3:1", "1:3"} {
			s, e := PresetSize(tier, ratio)
			var w, h int
			fmt.Sscanf(s, "%dx%d", &w, &h)
			if e != nil || w%16 != 0 || h%16 != 0 || w > 3840 || h > 3840 || w*h < 655360 || w*h > 8294400 || w > h*3 || h > w*3 {
				t.Fatal(tier, ratio, s, e)
			}
		}
	}
	for _, c := range [][2]float64{{1, 1}, {1, 3}, {3, 1}, {9600, 5400}} {
		s, e := fitSize(c[0], c[1])
		var w, h int
		fmt.Sscanf(s, "%dx%d", &w, &h)
		if e != nil || w*h < 655360 || w*h > 8294400 {
			t.Fatal(c, s, e)
		}
	}
	if _, e := fitSize(4000, 1000); e == nil {
		t.Fatal("wide image stretched silently")
	}
}
