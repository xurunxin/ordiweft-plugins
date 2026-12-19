package modelpricing

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestAliyunPricingPreservesRegionRowspansAndUndiscountedRate(t *testing.T) {
	fixture := `<Tab title="华北2（北京）"><table><tr><th>模型 ID（Model ID）</th><th>输出单价</th></tr><tr><td>qwen-image-2.1-turbo</td><td>0.1元/张</td></tr></table><table><tr><th>模型 ID（Model ID）</th><th>输出视频分辨率</th><th>输入和输出单价</th></tr><tr><td rowSpan={2}>wan3.0-video</td><td>720P</td><td>原价0.6元/秒<strong>（限时7折）</strong></td></tr><tr><td>1080P</td><td>原价1.2元/秒<strong>（限时7折）</strong></td></tr></table></Tab><Tab title="新加坡"><table><tr><th>模型 ID（Model ID）</th><th>服务部署范围</th><th>输出单价</th></tr><tr><td>qwen-image-2.1-turbo</td><td>国际</td><td>0.2元/张</td></tr><tr><td>qwen-image-2.1-turbo</td><td>全球</td><td>0.15元/张</td></tr></table></Tab>`
	rates, e := parseAliyun(fixture)
	if e != nil {
		t.Fatal(e)
	}
	for key, want := range map[string]string{RateKey("dashscope", "qwen-image-2.1-turbo", "cn-beijing", "image"): "0.1", RateKey("dashscope", "qwen-image-2.1-turbo", "ap-southeast-1", "image"): "0.2", RateKey("dashscope", "wan3.0-video", "cn-beijing/720p", "video_second"): "0.6", RateKey("dashscope", "wan3.0-video", "cn-beijing/1080p", "video_second"): "1.2"} {
		if rates[key] != want {
			t.Fatalf("%s=%s want %s", key, rates[key], want)
		}
	}
	if _, e = parseAliyun(strings.ReplaceAll(fixture, "元/秒", "元/分钟")); e == nil {
		t.Fatal("changed official unit accepted")
	}
	if _, e = parseAliyun(strings.ReplaceAll(fixture, "输出单价", "套餐价格")); e == nil {
		t.Fatal("renamed columns silently retained output tariff")
	}
	if _, e = parseAliyun(strings.ReplaceAll(fixture, "原价0.6元/秒", "0.42元/秒")); e == nil {
		t.Fatal("ambiguous promotional rate became standard price")
	}
	prime := `<Tab title="新加坡"><table><tr><th>模型 ID（Model ID）</th><th>部署范围</th><th>输出视频分辨率</th><th>输入单价</th><th>输出单价</th></tr><tr><td rowspan="2">happywan-prime</td><td rowspan="2">国际</td><td>480P</td><td>0.297503元/秒</td><td>0.495838元/秒</td></tr><tr><td>720P</td><td>0.612506元/秒</td><td>1.020844元/秒</td></tr></table></Tab>`
	rates, e = parseAliyunHappyWan(fixture + prime)
	if e != nil || rates[RateKey("dashscope", "happywan-prime", "ap-southeast-1/720p", "input_video_second")] != "0.612506" ||
		rates[RateKey("dashscope", "happywan-prime", "ap-southeast-1/720p", "video_second")] != "1.020844" {
		t.Fatal(rates, e)
	}
}

func TestDoubaoVoiceUsesPostpaidCharactersAndMinutes(t *testing.T) {
	markdown := "## 资源包预付费\n|豆包语音合成模型2.0|1年|10万字|28|\n## 按调用后付费\n|商品服务|后付费计费项|单价|\n|豆包语音合成模型2.0|推理服务-API调用|3元/万字符|\n|豆包音频生成模型1.0<br><br>（Doubao\\-Seed\\-Audio\\-1.0）|推理服务-API调用|1元/分钟|"
	data, _ := json.Marshal(map[string]any{"loaderData": map[string]any{"page": map[string]string{"MDContent": markdown}}})
	rates, e := parseDoubaoVoice("<script>window._ROUTER_DATA = " + string(data) + ";</script>")
	if e != nil || rates[RateKey("doubao-speech", "seed-tts-2.0", "", "character")] != "3" || rates[RateKey("doubao-audio", "seed-audio-1.0", "", "audio_second")] != "1" {
		t.Fatal(rates, e)
	}
}

func TestOpenAIImageSnapshotPricesRequireOfficialMapping(t *testing.T) {
	page := "Model ID: `gpt-image-2.5-flare`\n### Text tokens\n| Input | $5 | 1M tokens |\n### Image tokens\n| Input | $8 | 1M tokens |\n| Output | $30 | 1M tokens |\n- `gpt-image-2.5-flare-2026-09-08`\n"
	rates, e := parseOpenAIImage(page)
	if e != nil || rates[RateKey("gpt-image", "gpt-image-2.5-flare-2026-09-08", "", "output_token")] != "30" {
		t.Fatal(rates, e)
	}
	if rates[RateKey("gpt-image", "gpt-image-2", "", "output_token")] != "" {
		t.Fatal("invented an older model's tariff")
	}
	rates, e = parseOpenAIImage(page + "Token rates match GPT Image 2.")
	if e != nil || rates[RateKey("gpt-image", "gpt-image-2", "", "output_token")] != "30" {
		t.Fatal(rates, e)
	}
}
