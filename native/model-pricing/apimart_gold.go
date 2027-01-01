package modelpricing

import (
	_ "embed"
	"encoding/json"
	"math/big"
	"net/url"
	"strings"
	"sync"

	"gitea.nkit.top/xurx/Ordiweft/pkg/aigc"
)

// Only reviewed Gold fields of /api/pricing/model. These are submission
// estimates. Actual upstream USD receipts remain authoritative.
const goldChecked = "2027-01-01"

//go:embed apimart-gold.json
var goldJSON []byte

type goldTable struct {
	Base  json.Number                       `json:"paid_price"`
	Tiers map[string]json.Number            `json:"resolution_paid_prices"`
	Sizes map[string]map[string]json.Number `json:"size_quality_paid_prices"`
	Input json.Number                       `json:"image_input"`
}

var goldTables = sync.OnceValue(func() map[string]goldTable {
	var data map[string]goldTable
	if err := json.Unmarshal(goldJSON, &data); err != nil {
		panic(err)
	}
	return data
})

const inputImageHold = "apimart:image_input_hold"

func sizePath(size, quality string) string {
	return "apimart:size_quality_paid_prices:" + url.QueryEscape(size) + ":" + quality
}

func addGoldDimensions(id string, parts map[string]string) {
	t := goldTables()[id]
	add := func(path, unit string) { parts[RateKey("apimart", id, path, unit)] = path }
	if t.Base != "" {
		unit := "image"
		if strings.HasPrefix(id, "wan") || strings.HasPrefix(id, "MiniMax-Hailuo") {
			unit = "video_second"
		}
		add("apimart:paid_price", unit)
	}
	for key := range t.Tiers {
		add("apimart:resolution_paid_prices:"+key, "image")
	}
	for size, prices := range t.Sizes {
		for quality := range prices {
			add(sizePath(size, quality), "image")
		}
	}
	if t.Input != "" {
		add(inputImageHold, "input_image")
	}
}

func imageHold(input string) (string, bool) {
	r, ok := new(big.Rat).SetString(input)
	if !ok || r.Sign() <= 0 {
		return "", false
	}
	r.Mul(r, big.NewRat(1536, 1000000))
	if !new(big.Rat).Mul(r, big.NewRat(1e9, 1)).IsInt() {
		return "", false
	}
	return publicNumber(r.FloatString(9))
}

// InputImageTier uses the base image, never a caller-provided resolution or
// the size of a thumbnail. The callback is lazy for every other operation.
func InputImageTier(provider, model string, dimensions func() (int64, int64, bool)) (string, bool) {
	if len(InputImageTiers(provider, model)) == 0 {
		return "", false
	}
	w, h, ok := dimensions()
	if !ok || w <= 0 || h <= 0 || w > 4194304 || h > 4194304 || w*h < 250000 || w*h > 4194304 || w > 8*h || h > 8*w {
		return "", true
	}
	if w*h <= 1048576 {
		return "1K", true
	}
	return "2K", true
}

func InputImageTiers(provider, model string) []string {
	if provider == "apimart" && model == "gemini-nano-banana-3-mask" {
		return []string{"1K", "2K"}
	}
	return nil
}

// Supplement only exact bindings for which the published adapter has no
// matching rule. Never substitute an Ext price or an unrelated operation.
func SupplementalPrice(provider, model string, spec *aigc.PricingSpec, p, rates map[string]string) *aigc.PricingSpec {
	if provider != "apimart" || spec == nil || spec.Provider != provider || spec.Currency != "USD" {
		return nil
	}
	id := spec.Model
	t, ok := goldTables()[id]
	if !ok {
		return nil
	}
	if model != id && !(model == "gemini-nano-banana-3-mask" && id == "gemini-nano-banana-3" || model == "wan2.7-extend" && id == "wan2.7") {
		return nil
	}
	// Only augment the reviewed gaps in partial tables. A replacement
	// manifest with different conditions must be reviewed independently.
	if len(spec.Rules) > 0 {
		if len(spec.Rules) != 1 {
			return nil
		}
		when := spec.Rules[0].When
		switch {
		case strings.HasPrefix(id, "wan") || strings.HasPrefix(id, "MiniMax-Hailuo"):
			if len(when) != 1 || !strings.EqualFold(when["resolution"], "1080p") {
				return nil
			}
		case id == "gemini-3-pro-image-preview":
			if len(when) != 2 || when["resolution"] != "4K" || when["official_fallback"] != "false" {
				return nil
			}
		default:
			return nil
		}
	}
	unit, path, rate := "image", "", json.Number("")
	res := p["resolution"]
	var parts []aigc.PricingComponent
	switch {
	case id == "gemini-nano-banana-3":
		if model != "gemini-nano-banana-3-mask" {
			return nil
		}
		res = p["input_image_tier"]
	case strings.HasPrefix(id, "wan") || strings.HasPrefix(id, "MiniMax-Hailuo"):
		want := "720P"
		if strings.HasPrefix(id, "MiniMax-Hailuo") {
			want = "768P"
		}
		if strings.ToUpper(res) != want {
			return nil
		}
		unit, path, rate = "video_second", "apimart:paid_price", t.Base
	case id == "gemini-3-pro-image-preview" || id == "gemini-3-pro-image-preview-official":
		if id == "gemini-3-pro-image-preview" && p["official_fallback"] != "false" {
			return nil
		}
		if res == "1K" || res == "2K" {
			path, rate = "apimart:paid_price", t.Base
		}
	case t.Sizes != nil:
		if format := p["output_format"]; format != "" && format != "png" && format != "jpeg" && format != "webp" {
			return nil
		}
		suffix := ""
		switch strings.ToLower(res) {
		case "", "1k":
		case "2k", "4k":
			suffix = "@" + strings.ToLower(res)
		default:
			return nil
		}
		size, quality := p["size"], p["quality"]
		if size == "" || size == "auto" {
			// The provider chooses the ratio. Reserve the largest published hold
			// for this resolution and quality only, including refreshed Gold prices.
			var highest big.Rat
			for key, prices := range t.Sizes {
				_, tier, _ := strings.Cut(key, "@")
				if tier != strings.TrimPrefix(suffix, "@") {
					continue
				}
				d := sizePath(key, quality)
				value := prices[quality].String()
				if current, ok := rates[RateKey(provider, id, d, unit)]; ok {
					value = current
				}
				amount, ok := new(big.Rat).SetString(value)
				if ok && amount.Cmp(&highest) > 0 {
					highest.Set(amount)
					path, rate = d, prices[quality]
				}
			}
		} else {
			if strings.Contains(size, "@") {
				return nil
			}
			path, rate = sizePath(size+suffix, quality), t.Sizes[size+suffix][quality]
		}
		if t.Input != "" {
			hold, ok := imageHold(t.Input.String())
			if !ok {
				return nil
			}
			parts = append(parts, aigc.PricingComponent{Unit: "input_image", Rate: hold, Per: "1", Dimension: inputImageHold, CatalogPer: "1"})
		}
	case t.Base != "":
		path, rate = "apimart:paid_price", t.Base
	}
	if path == "" {
		path, rate = "apimart:resolution_paid_prices:"+res, t.Tiers[res]
	}
	if rate == "" {
		return nil
	}
	parts = append([]aigc.PricingComponent{{Unit: unit, Rate: rate.String(), Per: "1", Dimension: path, CatalogPer: "1"}}, parts...)
	return &aigc.PricingSpec{Provider: provider, Model: id, Currency: "USD", CheckedAt: goldChecked, SourceURL: "https://apimart.ai/zh/pricing", Rules: []aigc.PricingRule{{Components: parts}}}
}
