package modelpricing

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"
)

type priceFeed[T any] struct {
	data               map[string]T
	checked, attempted time.Time
	etag               string
	failed             bool
	active             *priceRead
}

type priceRead struct {
	done chan struct{}
	err  error
}

// A lookup may use a stale tariff until its seven-day limit. Cold lookups and
// explicit refreshes wait for the same request, respecting their own context.
func refreshFeed[T any](ctx context.Context, c *Catalog, feed *priceFeed[T], url string, wait bool, validate func(map[string]T) bool) error {
	now := time.Now()
	c.mu.Lock()
	cached := len(feed.data) > 0 && now.Sub(feed.checked) <= 7*24*time.Hour
	read := feed.active
	if read != nil {
		c.mu.Unlock()
		if cached && !wait {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-read.done:
			return read.err
		}
	}
	if now.Sub(feed.checked) < 24*time.Hour || now.Sub(feed.attempted) < 5*time.Minute {
		c.mu.Unlock()
		return nil
	}
	read = &priceRead{done: make(chan struct{})}
	feed.active, feed.attempted = read, now
	etag, hasData := feed.etag, len(feed.data) > 0
	c.mu.Unlock()
	load := func(ctx context.Context) error {
		data, next, err := readFeed(ctx, &c.http, url, etag, hasData, validate)
		c.mu.Lock()
		if err == nil {
			if data != nil {
				feed.data, feed.etag = data, next
			}
			feed.checked = now
		}
		feed.failed = err != nil
		c.mu.Unlock()
		if err == nil {
			c.saveCache()
		}
		c.mu.Lock()
		read.err, feed.active = err, nil
		close(read.done)
		c.mu.Unlock()
		return err
	}
	if cached && !wait {
		go func() {
			bounded, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			defer cancel()
			_ = load(bounded)
		}()
		return nil
	}
	return load(ctx)
}

func readFeed[T any](ctx context.Context, client *http.Client, url, etag string, hasData bool, validate func(map[string]T) bool) (map[string]T, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", err
	}
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	response, err := client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNotModified && hasData {
		return nil, etag, nil
	}
	if response.StatusCode != http.StatusOK {
		return nil, "", errors.New("pricing_catalog_http")
	}
	const limit = 32 << 20
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || len(raw) > limit {
		return nil, "", errors.New("pricing_catalog_size")
	}
	var data map[string]T
	if json.Unmarshal(raw, &data) != nil || len(data) == 0 || (validate != nil && !validate(data)) {
		return nil, "", errors.New("pricing_catalog_invalid")
	}
	return data, response.Header.Get("ETag"), nil
}
