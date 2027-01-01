package modelpricing

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const apimartPriceURL = "https://api.apimart.ai/api/pricing/model"
const apimartSourcePrefix = "apimart:"

func (c *Catalog) refreshAPIMart(ctx context.Context) error {
	if c.apimartModels == nil {
		return nil
	}
	components := map[string]map[string]string{}
	for _, model := range c.apimartModels() {
		if model == nil || model.Provider != "apimart" || model.Currency != "USD" || strings.ContainsAny(model.Model, "/\r\n\x00") {
			continue
		}
		if _, ok := goldTables()[model.Model]; ok && components[model.Model] == nil {
			parts := map[string]string{}
			addGoldDimensions(model.Model, parts)
			components[model.Model] = parts
		}
		for _, rule := range model.Rules {
			for _, part := range rule.Components {
				if strings.HasPrefix(part.Dimension, apimartSourcePrefix) && part.CatalogPer != "" {
					if components[model.Model] == nil {
						components[model.Model] = map[string]string{}
					}
					key := RateKey("apimart", model.Model, part.Dimension, part.Unit)
					components[model.Model][key] = part.Dimension
				}
			}
		}
	}
	now := time.Now()
	type fetch struct {
		model string
		parts map[string]string
	}
	jobs := make(chan fetch, len(components))
	c.mu.Lock()
	for model, parts := range components {
		id := apimartSourcePrefix + model
		old := c.official[id]
		if now.Sub(old.Checked) < 24*time.Hour && samePriceKeys(old.Rates, parts) || now.Sub(old.Attempted) < 5*time.Minute {
			continue
		}
		old.Attempted = now
		c.official[id] = old
		jobs <- fetch{model, parts}
	}
	c.mu.Unlock()
	close(jobs)
	if len(jobs) == 0 {
		return nil
	}
	var wg sync.WaitGroup
	var failure error
	for range min(8, len(jobs)) {
		wg.Go(func() {
			for job := range jobs {
				if ctx.Err() != nil {
					return
				}
				rates, err := c.readAPIMartPrice(ctx, job.model, job.parts)
				c.mu.Lock()
				id := apimartSourcePrefix + job.model
				old := c.official[id]
				if old.Attempted.Equal(now) {
					old.Failed = err != nil
					if err == nil {
						old.Rates, old.Checked = rates, now
					} else {
						failure = errors.New("APIMart public price refresh incomplete")
					}
					c.official[id] = old
				}
				c.mu.Unlock()
			}
		})
	}
	wg.Wait()
	return errors.Join(failure, ctx.Err())
}

func samePriceKeys(old, requested map[string]string) bool {
	for k := range requested {
		if _, ok := old[k]; !ok {
			return false
		}
	}
	return true
}

func (c *Catalog) readAPIMartPrice(ctx context.Context, model string, dimensions map[string]string) (map[string]string, error) {
	record, err := c.APIMartPrice(ctx, model)
	if err != nil {
		return nil, err
	}
	rates := make(map[string]string, len(dimensions))
	for key, dimension := range dimensions {
		rate, ok := apimartRate(record, dimension)
		if !ok {
			return nil, errors.New("missing APIMart public price component")
		}
		rates[key] = rate
	}
	return rates, nil
}

// APIMartPrice reads the public Gold tariff for a trusted exact upstream ID.
// The returned object is detached from the accounting cache.
func (c *Catalog) APIMartPrice(ctx context.Context, model string) (map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, apimartPriceURL+"?"+url.Values{"model": {model}}.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var response struct {
		Success bool           `json:"success"`
		Data    map[string]any `json:"data"`
	}
	dec := json.NewDecoder(io.LimitReader(resp.Body, 1<<20))
	dec.UseNumber()
	if resp.StatusCode != http.StatusOK || dec.Decode(&response) != nil || dec.Decode(new(any)) != io.EOF ||
		!response.Success || response.Data["model_name"] != model {
		return nil, errors.New("invalid APIMart public price record")
	}
	return response.Data, nil
}

func apimartRate(data map[string]any, dimension string) (string, bool) {
	if dimension == inputImageHold {
		rate, ok := apimartRate(data, "apimart:pricing:effective_rates:image_input")
		if !ok {
			return "", false
		}
		return imageHold(rate)
	}
	path := strings.Split(strings.TrimPrefix(dimension, apimartSourcePrefix), ":")
	switch path[0] {
	case "paid_price", "price_per_minute", "resolution_paid_prices", "action_paid_prices",
		"version_resolution_paid_prices", "resolution_duration_paid_prices", "size_quality_paid_prices",
		"layer_decomposition_paid_prices", "billing_tier_paid_prices", "input_image_paid_price",
		"input_image_paid_prices", "input_video_paid_price", "video_ref_paid_prices", "billing_matrix_paid_prices":
	case "pricing":
		typed, _ := data["pricing"].(map[string]any)
		if len(path) != 3 || path[1] != "effective_rates" || typed["unit"] != "usd_per_million_tokens" || typed["tier_count"] != json.Number("1") {
			return "", false
		}
	default:
		return "", false
	}
	factor := big.NewRat(1, 1)
	if strings.HasPrefix(path[len(path)-1], "*") {
		text := strings.TrimPrefix(path[len(path)-1], "*")
		// Video batches and layered SVG use fixed output counts, not a Suno multiplier.
		switch {
		case data["model_name"] == "midjourney" && len(path) == 4 && path[0] == "action_paid_prices" && path[1] == "video" && (path[2] == "default" || path[2] == "720p") && (text == "2" || text == "4"):
		case data["model_name"] == "nano-banana-3-ext" && len(path) == 3 && path[0] == "resolution_paid_prices" && text == "2":
		case text == "2" && data["max_mode_multiplier"] == json.Number(text):
		default:
			return "", false
		}
		factor.SetString(text)
		path = path[:len(path)-1]
	}
	var value any = data
	for _, encoded := range path {
		key, err := url.PathUnescape(encoded)
		if err != nil {
			return "", false
		}
		values, ok := value.(map[string]any)
		if !ok {
			return "", false
		}
		value = values[key]
	}
	number, ok := value.(json.Number)
	if !ok {
		return "", false
	}
	rate, ok := new(big.Rat).SetString(number.String())
	if !ok || rate.Sign() < 0 {
		return "", false
	}
	rate.Mul(rate, factor)
	if !new(big.Rat).Mul(rate, big.NewRat(1_000_000_000, 1)).IsInt() {
		return "", false
	}
	return publicNumber(rate.FloatString(9))
}
