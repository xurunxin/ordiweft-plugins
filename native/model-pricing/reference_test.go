package modelpricing

import (
	"strings"
	"testing"
)

func TestQwenFlashReferenceRefreshBindsBeijingAndPreservesPriceUnits(t *testing.T) {
	const doc = `# qwen3.8-flash

## 模型价格
<Tabs>
  <Tab title="华北2（北京）">
    <table>
      <tr><th>计费项</th><th>价格（元）</th><th>单位</th></tr>
      <tr><td>输入</td><td>0.9</td><td>每百万tokens</td></tr>
      <tr><td>输出</td><td>2.7</td><td>每百万tokens</td></tr>
      <tr><td>输入（缓存命中）</td><td>0.1</td><td>每百万tokens</td></tr>
      <tr><td>显式缓存创建</td><td>1.25</td><td>每百万tokens</td></tr>
    </table>
  </Tab>
  <Tab title="新加坡">
    <table><tr><td>输入</td><td>1.094</td><td>每百万tokens</td></tr></table>
  </Tab>
</Tabs>`
	rates, err := parseQwenFlashPrice(doc)
	if err != nil || len(rates) != 4 || rates["alibaba/qwen3.8-flash/cn-beijing/input_token"] != "0.9" ||
		rates["alibaba/qwen3.8-flash/cn-beijing/cache_write_token"] != "1.25" {
		t.Fatalf("Beijing rates: %v %v", rates, err)
	}
	if _, err = parseQwenFlashPrice(strings.Replace(doc, "每百万tokens", "每千tokens", 1)); err == nil {
		t.Fatal("accepted a changed input rate unit")
	}
}

func TestOpenAISolReferenceRefreshRetainsContextTier(t *testing.T) {
	const doc = "Model ID: `gpt-6.1-sol`\n" + `

### Text tokens
| Metric | Price | Unit |
| --- | ---: | --- |
| Input | $2 | 1M tokens |
| Cached input | $0.1 | 1M tokens |
| Cache writes | $2.5 | 1M tokens |
| Output | $10 | 1M tokens |
- API prompts with more than 272K input tokens are priced at 2x input and cache rates and 1.5x output for the full request.
`
	rates, err := parseOpenAISolReferencePrice(doc)
	if err != nil || rates["openai/gpt-6.1-sol//output_token"] != "10" ||
		rates["openai/gpt-6.1-sol/long/cache_write_token"] != "5.000000000" ||
		rates["openai/gpt-6.1-sol/long/output_token"] != "15.000000000" {
		t.Fatalf("standard and long context tariffs: %v %v", rates, err)
	}
	if _, err = parseOpenAISolReferencePrice(strings.Replace(doc, "272K", "200K", 1)); err == nil {
		t.Fatal("accepted an unrecognized long-context threshold")
	}
}
