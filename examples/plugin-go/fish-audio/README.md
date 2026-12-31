# Fish Audio

候选包 `ordiweft-migrations/fish-audio` 保留原 `fish-audio` 渠道、三个合成模型，以及声音设计与私人克隆模型。普通合成和零样本合成分开匹配原请求，同一任务只占用一次供应商提交。已绑定音色按原顺序编码。

使用 Ordiweft 同次发布的公开 Go SDK 和 `scripts/build-plugin-go-example.mjs --example fish-audio` 生成仓外候选目录。宿主需声明 `connections.fish-audio-tts`、`connections.repeated-form-fields`、原音色绑定和输出音色身份。原服务端 API Key 或兼容共享连接与模板中的请求策略由管理员明确绑定。

声音设计按供应商候选编号排序。私人克隆先保存原 ID 与状态，再用首段原样本作为预览。1.1.0 的安装夹具核对两段原样本、持久音色身份和原回执。包内同时携带语音、零样本合成和两个设计候选的合成夹具，供宿主独立验收。夹具音频是离线生成的短 WAV。

已声明 `voiceCloneInput: "speaker"` 的 TTS 可直接接收兼容宿主传入的音色试听。零样本请求使用试听音频与 `reference_text`，音色 ID 草稿保留供切回 ID 合成。

## 试听和音色槽位

[Voice Design API](https://docs.fish.audio/features/voice-design) 每次只生成候选音频。宿主同时保存当次试听原文，选择候选的音频输出连接 TTS 可直接使用[零样本复刻](https://docs.fish.audio/features/voice-cloning)。切换候选使用对应版本的原文，手填内容优先。此路径无需保存私人模型。创作套餐的私人音色名额与 [API 请求并发](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits) 分开计算，插件不会自动删除私人模型。

显式保存私人音色时，单个设计候选会自动带入原文，手填内容优先。多段录音可按顺序填写原文，宿主随首段样本保留对应原文。新建单人合成任务时，只有能匹配本地授权样本、查询模型返回 404 才转为零样本请求。缺少原文时请补填。多说话人、查询权限不足或临时错误保留原有路由。历史任务按原回执处理。
