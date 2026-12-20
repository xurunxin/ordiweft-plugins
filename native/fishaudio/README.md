# Fish Audio 的配套适配器

已安装的 [Fish Audio 插件包](../../plugins/ordiweft-migrations/fish-audio/1.2.0) 提供生成能力。配套构建使用本适配器校验输入和查询目录，只有宿主核准的请求可转换为供应商要求的格式。宿主核实已发布包、原始账号、凭据范围、输入顺序、内容摘要和权限。生成请求沿用已保存的连接策略与任务身份。

- [wire.go](wire.go) 处理已确认的语音请求和零样本录音。录音按原字节编码到 MessagePack，手工音色草稿不能覆盖已连接的输入。设计模型请求头只允许发送到已核准的源站。
- [catalog.go](catalog.go) 和 [voices.go](voices.go) 提供认证后的公开音色查询。搜索失败时返回固定提示，禁止泄露密钥或上游响应。
- [prompt.go](../fishspeech/prompt.go) 维护台词和说话人规则。[voice_receipt.go](../receipt-rules/voice_receipt.go) 保留历史失败回执的只读判定。

`ordiweft_core` 构建不链接本模块。目录、余额和生成执行不可用，不能将该渠道回退到通用 HTTP 请求。历史记录继续保留。不要对结果未知的请求重新提交。

在配对的 Go 工作区内执行 `go test -count=1 ./...`。使用固定摘要的 1.2.0 离线包和本地沙箱镜像运行宿主的 `TestPublicFishAudioKeepsStableModelsAndVerifiesOriginalProtocol` 和 `TestPublicFishAudioExtendedVerification`，核实安装门槛和另外三种请求格式。验证不需要真实账号。
