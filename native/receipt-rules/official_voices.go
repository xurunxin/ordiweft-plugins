package receipts

// Reviewed additions for models released after the pinned content snapshot.
// The picker and the managed controller must agree on exact model membership.
type OfficialVoice struct{ Provider, Model, ID, Label, SourceURL string }

func AdditionalVoices() []OfficialVoice {
	const source = "https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list"
	voices := []OfficialVoice{}
	for _, v := range [][2]string{
		{"longanlingxin_v4", "龙安灵心 · 女"},
		{"longanlingxi_v4", "龙安灵希 · 女"},
		{"longanfengyue_v4", "龙安风悦 · 女"},
		{"tangxiaoning_v4", "唐小柠 · 女"},
		{"longanhuan_v4", "龙安欢 · 女"},
		{"xunanchuan_v4", "许南川 · 男"},
		{"fangqingyue_v4", "方清越 · 女"},
		{"hanjinzhou_v4", "韩劲舟 · 男"},
		{"heyaochen_v4", "贺曜辰 · 男"},
		{"zhouzhiheng_v4", "周知衡 · 男"},
		{"chenganhe_v4", "程安和 · 女"},
		{"linyujia_v4", "林语嘉 · 女"},
		{"qiaoqingyou_v4", "乔晴悠 · 女"},
		{"suyuan_v4", "苏予安 · 女"},
		{"fangtinglan_v4", "方庭岚 · 女"},
		{"chenzhaoyang_v4", "陈昭阳 · 男"},
		{"liangmoheng_v4", "梁墨衡 · 男"},
		{"suhuaining_v4", "苏怀宁 · 女"},
		{"chengshuyan_v4", "程书晏 · 男"},
		{"Ethan_v4", "Ethan · 男"},
		{"Claire_v4", "Claire · 女"},
		{"Beth_v4", "Beth · 女"},
		{"Cally_v4", "Cally · 女"},
		{"Abby_v4", "Abby · 女"},
		{"xuyanchu_v4", "许言初 · 女"},
		{"wenhuaizhi_v4", "闻怀之 · 女"},
		{"huozhuoshi_v4", "霍拙石 · 男"},
		{"longxiaoxia_v4", "龙小夏 · 女"},
		{"yuxiaoyun_v4", "于小云 · 女"},
		{"anmingyuan_v4", "安明远 · 男"},
		{"longling_v4", "龙铃 · 女"},
		{"longniuniu_v4", "龙牛牛 · 男"},
		{"longxiu_v4", "龙修 · 男"},
	} {
		voices = append(voices, OfficialVoice{"dashscope", "qwen-audio-4-tts", v[0], v[1], source})
	}
	return voices
}
