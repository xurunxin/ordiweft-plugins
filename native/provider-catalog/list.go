// Package providermodels reads supplier metadata without submitting generation.
package providermodels

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

// List reads OpenAI-compatible lists or DashScope's documented paginated list.
// A private client copy forbids redirects so credentials stay on the fixed origin.
func List(ctx context.Context, client *http.Client, endpoint, key string, dashscope bool) ([]string, error) {
	if key == "" {
		return nil, errors.New("请先配置供应商凭据")
	}
	c := *client
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	ids := []string{}
	seen := map[string]bool{}
	for page := 1; page <= 50; page++ {
		u, err := url.Parse(endpoint)
		if err != nil {
			return nil, errors.New("模型目录地址无效")
		}
		if dashscope {
			q := u.Query()
			q.Set("page_no", strconv.Itoa(page))
			q.Set("page_size", "100")
			u.RawQuery = q.Encode()
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
		if err != nil {
			return nil, errors.New("模型目录请求无效")
		}
		req.Header.Set("Authorization", "Bearer "+key)
		res, err := c.Do(req)
		if err != nil {
			return nil, errors.New("模型目录查询失败，保留原目录")
		}
		b, err := io.ReadAll(io.LimitReader(res.Body, (4<<20)+1))
		res.Body.Close()
		if res.StatusCode != 200 {
			return nil, fmt.Errorf("模型目录查询失败（HTTP %d），保留原目录", res.StatusCode)
		}
		var out struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
			HasMore bool `json:"has_more"`
			Output  *struct {
				Total  int `json:"total"`
				Models []struct {
					Model string `json:"model"`
				} `json:"models"`
			} `json:"output"`
		}
		if err != nil || len(b) > 4<<20 || json.Unmarshal(b, &out) != nil {
			return nil, errors.New("模型目录响应无效，保留原目录")
		}
		batch := []string{}
		if dashscope {
			if out.Output == nil {
				return nil, errors.New("模型目录缺少分页信息")
			}
			for _, m := range out.Output.Models {
				batch = append(batch, m.Model)
			}
		} else {
			if out.Data == nil || out.HasMore {
				return nil, errors.New("模型目录不完整，保留原目录")
			}
			for _, m := range out.Data {
				batch = append(batch, m.ID)
			}
		}
		for _, id := range batch {
			if seen[id] {
				return nil, errors.New("模型目录出现重复项，保留原目录")
			}
			seen[id] = true
			ids = append(ids, id)
		}
		if len(ids) > 5000 {
			return nil, errors.New("模型目录过大")
		}
		if !dashscope || len(ids) == out.Output.Total {
			return ids, nil
		}
		if len(batch) == 0 || len(ids) > out.Output.Total {
			return nil, errors.New("模型目录分页不完整，保留原目录")
		}
	}
	return nil, errors.New("模型目录分页过多，保留原目录")
}
