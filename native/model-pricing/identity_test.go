package modelpricing

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func TestLiteLLMDoesNotBorrowGenericOrResellerTariffs(t *testing.T) {
	for _, tc := range []struct{ provider, model, liteProvider, source string }{
		{"alibaba-cn", "qwen-fixture", "dashscope", "https://help.aliyun.com/zh/model-studio/model-pricing"},
		{"minimax-cn", "model-fixture", "minimax", "https://platform.minimax.io/docs/pricing"},
		{"openrouter", "model-fixture", "openrouter", "https://openrouter.ai/models"},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			c := New()
			c.models.checked, c.lite.checked = time.Now(), time.Now()
			c.models.data = map[string]provider{tc.provider: {Models: map[string]model{}}}
			body, _ := json.Marshal(map[string]any{"litellm_provider": tc.liteProvider, "mode": "chat", "input_cost_per_token": 0.000001, "output_cost_per_token": 0.000003, "cache_read_input_token_cost": 0.0000001, "source": tc.source})
			var entry map[string]json.RawMessage
			_ = json.Unmarshal(body, &entry)
			c.lite.data = map[string]map[string]json.RawMessage{tc.model: entry, tc.liteProvider + "/" + tc.model: entry}
			q := c.Lookup(context.Background(), tc.provider, tc.model)
			if q.Cost != nil {
				t.Fatalf("borrowed a generic/reseller tariff for %s: %+v", tc.provider, q)
			}
			if tc.provider == "openrouter" {
				return
			}
			c.lite.data[tc.provider+"/"+tc.model] = entry
			q = c.Lookup(context.Background(), tc.provider, tc.model)
			if q.Cost == nil {
				t.Fatalf("explicit regional tariff not matched: %+v", q)
			}
		})
	}
}
