# 阿里云百炼 · 受信原生适配器

### Qwen Image 3.5

完整渠道 1.6.0 增加 [Qwen Image 3.5](https://help.aliyun.com/zh/model-studio/qwen-image-generation-and-editing-api-reference)。模型 ID 为 `qwen-image-3.5`，沿用同步多模态接口。支持自动尺寸、1K 和 2K，最多 10 张参考图和 6 张输出。智能体改写也可用于编辑。持续编辑需要参考图，与透明背景互斥。显式尺寸按对应档位核对输入图及输出图单价，自动尺寸在档位未知时不猜价。旧版清单保留原模型及限制。

### Qwen-Audio 4

完整渠道 1.5.0 增加 [语音合成](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api) `qwen-audio-4-tts`，支持北京、新加坡。默认音色为 `longanhuan_v4`，支持风格指令、目标时长和韵律模式。仅复刻音色支持 `similarity`。在「音色创建」选择「Qwen-Audio 音色复刻」并指定第四代目标，或在合成时接入参考音频。第四代以音频数据创建，等待原 ID 就绪，不能复用旧代 ID。[文字设计](https://help.aliyun.com/zh/model-studio/voice-design-user-guide) 保留原有目标，[音色复刻](https://help.aliyun.com/zh/model-studio/voice-cloning-user-guide) 可使用设计音色的试听音频。

[同步转写](https://help.aliyun.com/zh/model-studio/qwen-audio-asr-http-api) `qwen-audio-4-asr` 支持北京、新加坡和法兰克福。管理员可在共享调度环境中选择 `plugin:dashscope/qwen-audio-4-asr`。单段最多 5 分钟，宿主传入 16 kHz 单声道 PCM WAV。按原回执读取分段、词时间和说话人。保留现有实时语音后端。

### Agent 输入约束

[模型契约](../../contracts/agent/1.0.0/models.json) 为百炼 HappyWan 保留独立样例。此渠道使用 `720P` 和整数时长，编辑时省略 `duration`、`ratio`，续写时省略 `ratio`。切换渠道后请重新获取输入模式、参考角色和报价。

本目录维护完整的 Go 适配器及合成回归用例。首次导入固定于宿主提交 8ebf4396ad9f9c87fb280e3be9f518cdf6f5a4b9。原运行时 ID 为 dashscope，原模型、节点、区域计价、工作空间、官方音色目录、复刻缓存和异步任务回执由宿主按同一契约管理。

此模块按插件仓模块路径和内容摘要发行，经公开 SDK 接入。构建时使用公开的 AIGC SDK、百炼官方音色快照和插件仓的[只读模型目录工具](../provider-catalog/list.go)。模块内容可在宿主隔离工作树按固定提交核对后编译和验收。执行生产切换需要受信宿主构建。既有 dashscope-wan ZIP 仍作为单独的万相示例维护。

在使用此源码的 Ordiweft 工作树运行：

```powershell
go test github.com/xurunxin/ordiweft-plugins/native/dashscope ./internal/voices ./internal/httpapi
go build ./cmd/ordiweft
```

真实账号查询、提交和收费调用分别使用授权的验收流程。

Qwen-Audio 3.1 Flash 与 3.0 Plus 通过 `voiceCloneInput: "speaker"` 声明自动复刻入口。宿主可将其他渠道的音色试听作为该角色传入，插件沿用现有音色注册、复用和合成流程。

## Wan 视频参考制作

适用于当前适配器实际启用的 `wan3.0-video` 和 `wan3.0-video-prime`。从当前插件目录读取分辨率、时长和输入限制。核对日期为 2026-12-02。接口依据见 [catalog.go](catalog.go) 与 [plugin.go](plugin.go)，创作方法参考[万相提示词指南](https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide)。

| `input_mode` | 准备与检查 | 实际映射 |
| --- | --- | --- |
| `first_frame` | 用一张成片外观的横构图或竖构图，检查起始支撑、面向和动作空间。人物起身时先检查是否确实坐在椅子上。 | 唯一一张图片映射到 `first_frame`。 |
| `first_last_frame` | 独立制作两张图。用核过的开场图保持人物、服装、门和桌子的相对位置，再改变人物位置。分别读回，对照两帧，评估位移与时长。 | 第一张映射到 `first_frame`，第二张映射到 `last_frame`。 |
| `reference` | 身份与场景图各写明用途。需要横移揭示时，先用内部预演检查遮挡和视差，再从可用机位制作干净图像。 | 适配器按序传入参考图。该接口仅消费图像，内部预演视频保留在制作环节。 |

检查最终视频时记录观察时间点、主体和相机各自的运动、可辨认的连续性问题，以及原作业号。参考检查与视频效果各自保留结论。

## HappyWan

百炼完整渠道 1.3.0 增加 `happywan` 和优速版 `happywan-prime`。两者共用文生视频、首帧、尾帧、首尾帧、全能参考、视频编辑和视频延长参数，可输出 480P、720P 或 1080P。编排器接收一个视频和可选尾帧。默认生成 720P、5 秒，可选择 2 到 45 秒或智能时长。编辑使用智能时长和自适应宽高比。

宿主持有业务空间凭据，将已授权的参考文件上传到阿里云临时 OSS。适配器传入素材类型及顺序，采用工作空间专属 API，并沿用异步任务回执查询。现有旧版包仍使用原模型清单。正式启用前，请在业务空间确认 Happy 系列模型的调用权限。

供应商费率按运行地域和输出分辨率选择，参考视频和输出视频分别计量。参考图片、参考音频和可选尾帧没有单独计价组件。智能时长按最长 45 秒预留，实际账单优先使用成功回执的输入和输出视频时长。

[API 文档](https://help.aliyun.com/zh/model-studio/happywan-video-generation-api-reference) · [官方计费](https://help.aliyun.com/zh/model-studio/model-pricing#happywan-video-pricing)

## Kling V4

百炼完整渠道 1.4.0 增加「Kling V4 全能参考」和「Kling V4 视频生成」。两种模型均仅支持百炼华北 2（北京）地域，固定输出有声 MP4，提供 720P、1080P 和 4K。可以指定首帧、中间帧、尾帧或只输入提示词。全能参考版额外支持参考图、特征参考视频、待编辑视频和官方主体及音色 ID。

素材使用宿主为已授权原文件签发的 HTTPS CDN 链接。全能参考有视频素材或视频主体时按 `max(输入视频总时长, 生成时长) + 生成时长` 计费，无视频输入时按生成时长计费。使用视频主体时按 30 秒输入上限预估，成功回执提供实际输入和生成时长。

[API 文档](https://help.aliyun.com/zh/model-studio/kling-video-generation-api-reference) · [主体和音色 ID](https://help.aliyun.com/zh/model-studio/kling-object-ids)

### 隔离执行器的语音请求

配套宿主直接使用已审核并固定版本的本模块，所有构建共用这套执行策略。沙箱内的执行器通过既有 `dashscope-exec-v1` 协议请求音频上传、音色登记、状态查询和语音合成。宿主侧受信适配器依据原任务、工作空间、地域、已绑定的音色和上传对象核对请求。沙箱无法指定真实凭据、其他用户的缓存或任意目标地址。部署时保留原缓存目录和任务回执，恢复观察使用原请求摘要，禁止重发未确认的创建操作。

在已配对的宿主 Go 工作区执行以下离线验证。测试使用合成音频和模拟传输。

```powershell
go test github.com/xurunxin/ordiweft-plugins/native/dashscope ./internal/httpapi ./internal/plugins -run 'ManagedExecutorObservation|ManagedSpeechProcess|BailianSpeech|BailianExecutorUsesHost' -count=1
```

### 原生执行策略和回执

`managed_executor.go` 按原发布协议校验请求、绑定输出地址、处理语音缓存及回执。受信的 `pluginhost.ManagedHost` 只向原生适配器提供当前任务的权限检查、领取、回执、媒体暂存和传输接口。进程插件不能直接访问这些接口。HappyWan 和 Kling 的参考素材及计费输入在请求发送前核对，恢复时先读原回执，避免重新上传或提交。

`managed_profile.go` 负责旧版本目录和地域定价投影，`managed_probe.go` 使用离线合成内容测试进程协议。`asrlegacy` 只保留未指定发布摘要的旧绑定，指定语音发布后不允许降级到旧凭据。

### 历史版本的离线校验

原生适配器提供 `bailian-manifest` 子命令。离线 SDK 使用 [冻结的协议表](../receipt-rules/controllers/profiles.go) 验证旧包标识、服务权限和运行时，不需要链接本模块。以下示例在配套宿主目录执行，只检查本地内容，不运行包内适配器，也不授予发布信任。

```powershell
go run ./cmd/ordiweft-plugin bailian-manifest -version 1.1.0
go run ./cmd/ordiweft-plugin verify -root ../ordiweft-plugins/plugins/ordiweft-migrations/dashscope/1.1.0/source
```

## 音色容量和失效恢复

百炼[音色设计](https://help.aliyun.com/zh/model-studio/voice-design-user-guide)和[复刻](https://help.aliyun.com/zh/model-studio/voice-cloning-user-guide)共用每个账号 1,000 个名额。完整执行器的受信控制器在创建前分页核对当前工作空间可见的音色。达到上限后，按创建时间从早到晚查找本人的设计音色或自动复刻音色，确认有可读取、符合时长和大小要求的本地试听，再核对远端 ID、目标模型与状态。一次至多删除一个，保留本地音频和原 ID。不会删除手动保存的复刻、其他用户的音色或正在合成的音色。无安全候选时停止创建。其他工作空间、外部客户端和未更新的实例可能影响可见数量或争用空位。

同一部署的注册操作共用 PostgreSQL 锁。合成期间共享持有音色锁，回收只尝试获取独占锁。复刻按凭据、工作空间、地域、用户、目标模型和录音摘要合并。原始设计的试听和原文由宿主保存。建议使用能连续朗读至少 5 秒的试听文本，推荐 10 到 20 秒。过短或不可读的录音不用于回收。

Qwen-Audio 3.1 Flash、3.0 Plus 和 4 合成时检查自定义音色及复刻缓存。确认 ID 消失且仍有授权试听后，复用可用的缓存或自动复刻一次，再合成。复刻可能产生额外费用，音色和韵律可能有差异。审核拒绝、限流、认证错误或结果不明不触发重建。回收与注册分别记录回执，恢复只读原任务，不重发删除或创建。该机制依赖新版宿主和受信适配器，独立旧版执行器不具备管理权限。
