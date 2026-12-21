package modelpricing

import (
	"strings"
	"testing"
)

func TestOfficialFishIndependentOfRetiredFreeSKU(t *testing.T) {
	const doc = "USD\n" +
		"|s2.1-pro | $13 / M UTF-8 bytes |\n" +
		"|s3 | $99 / M UTF-8 bytes |\n" +
		"|drama-3 | $14 / M UTF-8 bytes |\n" +
		"|voice-design-1 | $0.1 / successful API request |"
	rates, err := parseFish(doc)
	if err != nil || len(rates) != 3 || rates[RateKey("fish-audio", "s2.1-pro", "", "utf8_byte")] != "13" || rates[RateKey("fish-audio", "s2.1-pro-free", "", "utf8_byte")] != "" {
		t.Fatal(rates, err)
	}
	if _, err = parseFish(strings.Replace(doc, "$13 / M UTF-8 bytes", "$13 / M characters", 1)); err == nil {
		t.Fatal("changed units accepted")
	}
}

func TestOfficialArkPublishedNamesAndUnits(t *testing.T) {
	const doc = `| | |输入不含视频 |输入包含视频 |
| | |元/M token |元/M token |
|:---|:---|---:|---:|
|Doubao-Seedance-2.5 |480p、720p |70 |42 |
|^^ |1080p |77 |46 |
|^^ |4K |31 |19 |
|Doubao-Seedance-2.5-flash |480p、720p |46 |28 |
|Doubao-Seedance-2.0 |480p、720p |46 |28 |

|模型 |输入 |输出图单价<br>元/张 |
|Doubao-Seedream-5.5 |0.05 |P ≤ 2.61M：0.13 |
| | |P > 2.61M：0.23 |
|Doubao-Seedream-5.0-pro |首张免费 |单张图 |
| |第 2 张起：0.02 |P ≤ 2.61M：0.30 |
| | |P > 2.61M：0.60 |
| | |图层拆分场景 |
| | |P ≤ 2.61M：0.15 |
| | |P > 2.61M：0.3 |
|Doubao-Seedream-5.0-flash |免费 |0.12 |
|模型名称 |任务类型 |输出单价<br>元/分钟 |
|Doubao-Seed-Audio-1.5 |文生音频 |1 |
| |多模态参考生音频（输入包含视频） |6 |
| |视频翻配 |4 |
| |音频分轨 |0.35 |`
	rates, err := parseArk(doc)
	if err != nil {
		t.Fatal(err)
	}
	for k, want := range map[string]string{
		RateKey("volcengine", "doubao-seedance-2-5-260628", "4k+video", "output_token"): "19",
		RateKey("volcengine", "doubao-seedream-5-0-flash-260915", "", "image"):          "0.12",
		RateKey("volcengine", "doubao-seedream-5-0-pro-260628", "layers-low", "image"):  "0.15",
		RateKey("volcengine", "doubao-seedream-5-5-261028", "", "input_image"):          "0.05",
		RateKey("volcengine", ArkSeedAudio15, "reference+video", "audio_second"):        "6",
		RateKey("volcengine", ArkSeedAudio15, "separate", "audio_second"):               "0.35",
	} {
		if rates[k] != want {
			t.Errorf("%s=%q want %s", k, rates[k], want)
		}
	}
	if _, err := parseArk(doc + "\n| |视频翻配 |8 |"); err == nil {
		t.Fatal("accepted conflicting audio tariffs")
	}
	changed, err := parseArk(strings.Replace(doc, "元/分钟", "元/小时", 1))
	if err != nil || changed[RateKey("volcengine", ArkSeedAudio15, "reference", "audio_second")] != "" {
		t.Fatal("wrong time unit accepted", err)
	}
}

func TestSeedance26Rates(t *testing.T) {
	const doc = `| | |输入不含视频 |输入包含视频 |
| | |元/M token |元/M token |
|Doubao-Seedance-2.6 |720p |70.00 |42.00 |
|^^ |1080p |77.00 |46.00 |
|^^ |4K |31.00 |19.00 |
|Doubao-Seedance-2.6-flash |720p |28.00 |17.00 |
|^^ |1080p |25.00 |15.00 |
|Doubao-Seedance-2.5 |480p、720p |70 |42 |
|^^ |1080p |77 |46 |

输出图单价<br>元/张`
	rates, err := parseArk(doc)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id, res, a, b string
		tokens        int64
	}{
		{"doubao-seedance-2-6-261215", "720p", "70", "42", 108000},
		{"doubao-seedance-2-6-261215", "1080p", "77", "46", 243000},
		{"doubao-seedance-2-6-261215", "4k", "31", "19", 972000},
		{"doubao-seedance-2-6-flash", "720p", "28", "17", 108000},
		{"doubao-seedance-2-6-flash", "1080p", "25", "15", 243000},
	} {
		for dim, price := range map[string]string{tc.res: tc.a, tc.res + "+video": tc.b} {
			got := rates[RateKey("volcengine", tc.id, dim, "output_token")]
			if strings.TrimSuffix(got, ".00") != price {
				t.Error(tc.id, dim, got)
			}
		}
		if n, ok := SeedanceVideoTokens(tc.id, tc.res, "16:9", 5000); !ok || n != tc.tokens {
			t.Error(tc, n)
		}
	}
	if _, ok := SeedanceVideoTokens("doubao-seedance-2-6-flash", "4k", "16:9", 5000); ok {
		t.Fatal("Flash 4K")
	}
}
