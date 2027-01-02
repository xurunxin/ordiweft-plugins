# 官方业务插件构建

MiniMax 按量付费钱包的只读适配器位于 `native/model-pricing`。宿主单独提供空间 Admin Key，适配器只允许访问[官方余额查询接口](https://platform.minimaxi.com/docs/api-reference/admin/account/balance.md)，不接受自定义地址或重定向。按人民币可用余额和供应商快照时间展示，过期和错误响应不作为零余额。推理密钥、Design 订阅积分和 M Plan 均独立。视频转深度部署时按[GPU 服务说明](../examples/plugin-video-depth/README.md#独立-gpu-容器)从宿主核对固定网络别名。

即梦渠道服务的本地依赖拒绝回执和验证步骤见 [渠道说明](../channels/ark-jimeng-channel/README.md)。渠道服务更新独立于已发布的 npm 包，保留原任务日志。

## 管理界面与渠道控制器

新渠道控制器在发行清单中声明 `providerProfile: sdk-controller-v1`。包名必须是 `ordiweft-migrations/<渠道 ID>`，使用 `data` 运行时，只提供一个同名的 `provider`。清单内 `generation` 的 ID 和版本必须与发行包一致，运行时为 `builtin`。控制器包不能附带运行依赖、沙箱、额外服务请求或工作流定义。宿主仍会核对部署的受信控制器和清单，上传匹配的 JSON 不会授予凭据访问权。

管理界面通过锁定的本地 npm 包 [@ordiweft/provider-migration](../native/provider-migration/package.json) 读取旧发行协议、账号兼容说明和模型品牌标识。新安装没有对应渠道时不展示其账号入口。历史协议及其允许的目标由 [release-profiles.json](../native/provider-migration/release-profiles.json) 保留，[admin-labels.json](../native/provider-migration/admin-labels.json) 同时包含历史计量名称、目录校验和授权来源限制。修改这些规则需要复核旧版本可读性、授权来源与新旧模型绑定。不得写入用户账号、服务密钥或访问令牌。

在包目录使用 PowerShell 7 无配置会话运行 `rtk proxy npm pack --ignore-scripts --dry-run --json`，核对 `modelIcons.ts`、`modelBrands.ts`、`mediaTemplates.ts`、`admin-labels.json`、模型目录图片、[图标来源](../native/provider-migration/model-brands/README.md)和[许可](../native/provider-migration/model-brands/LICENSE)均在清单中。升级时使用新包版本，重新打包并同步宿主锁文件。宿主 `web` 中执行 `npx --no-install vitest run src/api/pluginReleases.test.ts src/domain/modelBrands.test.ts src/stores/providerConnection.test.ts src/api/pluginWorkflows.test.ts src/api/agentMCP.test.ts` 验证旧版本列表、控制器绑定、图标、账号、工作流和搜索入口。使用完整内容快照再运行 `npx --no-install vitest run src/domain/mediaPromptTemplates.test.ts`，核对模型别名、模板集和通用模板回退。以上检查无需真实授权或生成任务。

## 渠道账号展示声明

[账号展示样例](../native/receipt-rules/channel-accounts.json) 按生成渠道 ID 列出 MiniMax 和火山引擎的旧包提示。制作**新版本**时，将本渠道对应的对象放在 `release.json` 顶层 `channelAccounts` 字段中，与 `generation` 并列。旧包通过受信规则模块读取冻结的兼容提示。服务器不会从工作目录自动读取 JSON。不要修改已发布版本或覆盖原始归档。

- 先验证目标宿主和打包 CLI 支持 `channelAccounts`。旧版严格解码器会拒绝陌生字段。先部署兼容宿主，再经审核启用新包。回退宿主前应先恢复原包和原连接策略，并核对在途任务。
- 仅用于声明了 `CHANNEL_URL` 与 `CHANNEL_TOKEN` 的进程或 Node 渠道。填写订阅名称 `subscription`、可选的纯文本恢复说明 `recoveryHint` 和账号用途列表 `slots`。每个用途保留已有的 `purpose`，填写显示名 `label`、用途说明 `scope` 和可选的环境变量名称 `env`。不要写入地址、登录码、令牌或密钥值。
- 这些字段进入包摘要。部署前按新摘要重新验证。宿主仍校验用途、模型授权、审核权限和余额范围。任何超出受信范围、重复或缺失的用途都会导致声明被拒或账号面板不可用。模型继续使用原授权记录，不自动登记账号或重复授权。
- 管理员在「插件中心 → 账号与渠道」核对激活版本与显示文案。渠道管理的可选 API Key 只在渠道进程配置；需要直接连接的必填密钥仍可独立编辑。关闭或卸载后不再加载该插件的账号面板。已有凭据、账号和账单记录继续保留。

通过 PowerShell 7 无配置会话和 RTK 执行原始命令 `node scripts/registry.mjs check` 检查仓库元数据。宿主仓库原始命令 `go test ./pkg/pluginhost ./internal/httpapi -run 'TestChannelAccountsBind|TestDeclaredChannelAccounts' -count=1` 验证权限隔离和旧包回退。两项检查均不会发送真实生成请求。

## 平台化候选版本

新实例的 AI 渠道由管理员按需安装。下列源码和本地包不表示目录已签名或允许上线。检查、打包、安装、授权、激活和启用分别留证。保留旧发布、原始连接策略和未决回执。

- [离线风景 1.1.0](../plugins/example/offline-image/README.md) 提供一键隔离演示、无网络执行器、可查看的 PNG 和只读回执。开发用例不需要供应商账号。
- [Codex 生图 2.0.1](../examples/plugin-go/codex-image/README.md) 需要 `connections.credential-provider` 与 `connections.prompt-format`。核对生成及编辑两份策略摘要，先验证 2.0.0 原任务，再启用新连接。配套构建通过[受信账号模块](../native/codex-account/README.md)绑定授权范围、登录身份与旧任务回执。禁止将同名 API Key 作为替代。
- [TapNow MCP 1.1.0](../plugins/ordiweft-migrations/tapnow/1.1.0/source) 与 [TapNow Web 1.1.0](../plugins/ordiweft-migrations/tapnow-web/1.1.0/source) 使用 `sdk-controller-v1`。部署必须包含对应公开 SDK 控制器。ZIP 只含声明、授权说明和文档，无法安装任意原生代码。旧版 1.0.0 的 `tapnow-host-v1` 仍可核对原绑定。详见[控制器配套构建](../native/controllers.md)。
- [TapNow Web 控制器](../native/tapnow-web/README.md) 的织序积分模式依赖宿主配套的 `AdmissionRequest.WalletPoints` 与队列钱包上限。升级配套二进制后，管理员需先配置平台价再切换。独立 TapNow MCP 和原生积分历史任务保持原协议。
- [实时语音](../channels/dashscope-asr.md) 与 [模型目录](../plugins/ordiweft-migrations/morpheus-models/README.md) 需要同时激活数据包并授权对应的发行摘要。目录不分发 Morpheus 服务程序。
- [Agent 媒体指南和诊断](../deploy/agent-media-guides.md) 与[计价目录](../native/receipt-rules/media-tariffs.json) 是供管理员审核的部署输入。计价档案通过 `ORDIWEFT_PLUGIN_TARIFFS` 显式指定。保留在途任务的计费快照，升级前后核对币种、单位、条件和舍入。

## Agent 生成参数与交付规格

[Agent 模型契约 1.0.0](../contracts/agent/1.0.0/models.json) 只包含数据。宿主按 provider、插件版本与模型 ID 同时匹配，任何一项不同都回到实时模型声明。示例说明参数类型。用户选择、当前模式、素材、账户、报价和运行授权仍须单独核对。契约不授予调用权限。

在 PowerShell 7 无配置会话中通过 RTK 运行下列原始命令。最后一个参数可指向本地 Ordiweft 的受审副本。检查器逐字节比较副本，并核对 release.json 中的字段、枚举、互斥组合、尺寸证据以及草稿和转正模型的双向声明。

```powershell
node scripts/check-agent-contract.mjs ../Ordiweft/internal/agentcontract/models.json
node scripts/registry.mjs check
```

尺寸记录中的 `driver` 只在固定版本、参数、声明比例和文件像素全部匹配时用于预设验收。`observed` 与 `adaptive` 仅用于说明差异。精确像素和严格比例始终独立核对。更新时增加新的版本目录，保留旧声明和原始作业回执。元数据检查不执行插件，也不构建、签名、发布或发起供应商调用。

## 分秒帧画布应用

1.6.0 本地视频按 4 MiB 分片传输。先更新织序宿主，再安装配套服务与面板。分片在私有存储加密保留 24 小时，刷新后从最近上传中重选原文件。详见[断点续传说明](../native/mediatrack/README.md)。

1.5.0 增加上传位置选择、按阶段显示的传输进度和最近记录。独立服务需包含同一源码版本的 `transfer.mjs`，宿主可通过 `upload-progress` 消息反馈本地文件进度。请按[插件说明](../native/mediatrack/README.md)核对受信服务、发行摘要和模拟测试。

包 `@daoxialiuren/ordiweft-mediatrack` 使用 `xurunxin/ordiweft-plugins` 的 `npm-release.yml` 和 `npm-release` 环境。先将已验证的首次发行登记到 `repository/npm-releases.json`，再单独审核 `repository/npm-auto-release-requests.json` 中锁定 packageId、version、sha256 的请求。合入 main 后由工作流通过 OIDC 发布并提出目录更新。只改候选清单不会发布。npm 发布不会部署独立服务，也不会启用插件。

1.4.1 的多团队登录需要配套[独立服务的团队切换修复](../deploy/mediatrack/README.md)。在登录身份核对完成前，插件不会保存账号。

[MediaTrack 源码与运行说明](../native/mediatrack/README.md) · [1.4.1 发行配方](../plugins/ordiweft-migrations/mediatrack/1.4.1/recipe.json)。请配套使用 1.4.1 的服务与面板。扫码登录会先展示分秒帧的用户协议与隐私政策，只有本人主动确认后才会继续。空画布通过 HUD 的 `addLabel` 提示添加审阅，支持链接导入与扫码选视频两种引导。新版宿主提供通用控件样式、HUD 视频操作显隐和按身份限制的 MCP 目录。支持免登录审阅链接，密码选填，远端只读，待办在画布中更新。画布 HUD 显示进度和剩余数。新版宿主和面板同步提供停靠、勾选与悬停动效，遵循系统的减少动态效果设置。停靠清单可勾选、悬停预览、一键展开审阅，需要支持 progress 与 dock 消息的宿主。内嵌审片使用 blob 媒体沙箱，支持时间点、区间、涂鸦、视频定位和新批注。需要宿主支持 canvas-app v1 和受信本机服务绑定。个人登录、画布视频上传、批注与回复由独立服务处理，面板和 MCP 工具声明随 data 发行包交付。启用前核对发行摘要、服务源码提交、账号隔离和访问范围。面板与服务的变更须使用新版本，旧包和回执保持原样。

## 业务插件构建入口

这批源码从 Ordiweft `08fad08976b66036a846542d711c9822f88f4bb2` 导入。各包保留 `LICENSE`、`NOTICE`、版本、原 provider 和模型 ID。

## 开发与接入

1. 接入新供应商、模型或功能前，先查下方源码入口、相关插件的 manifest 和[官方 npm 版本清单](../repository/npm-releases.json)。已有实现优先扩展或复用。核对界面可用性时，再确认目标部署的宿主支持、已安装及活动版本、渠道和模型开关、凭据与权限。
2. 在本仓库维护插件代码、模型声明和发行配方。现有 SDK 或宿主运行时缺少接入能力时，在 [Ordiweft](https://github.com/xurunxin/Ordiweft) 补齐所需契约和共用能力，并用兼容宿主验证安装、配置与调用。
3. 接入变更随文档更新。本页记录源码入口、发行包和宿主依赖，插件 README 记录配置、模型能力及验证方式。官方插件按 [npm 发布与上架流程](../README.md#npm-发布与上架)发行，核对公开版本和制品摘要后更新官方清单，供部署从插件中心安装。

## 插件源码与部署依赖

| 插件 | 源码 | 包 ID | 部署依赖 |
| --- | --- | --- | --- |
| Codex 图片订阅 | [codex-image](../examples/plugin-go/codex-image) | `ordiweft-migrations/codex` | [受信 Codex 登录](../native/codex-account/README.md) |
| GPT Image | [gpt-image](../examples/plugin-go/gpt-image) | `ordiweft-examples/gpt-image` | OpenAI API 连接 |
| MiniMax | [minimax](../examples/plugin-projects/minimax) | `ordiweft-migrations/minimax` | MiniMax 独立渠道服务 |
| 即梦／火山方舟 | [ark-jimeng](../examples/plugin-projects/ark-jimeng) | `ordiweft-migrations/volcengine` | 即梦／方舟独立渠道服务 |
| 豆包语音 | [doubao-speech](../examples/plugin-go/doubao-speech) | `ordiweft-migrations/doubao-speech` | 官方语音 API Key 与宿主原任务流 |
| Fish Audio | [fish-audio](../examples/plugin-go/fish-audio) | `ordiweft-migrations/fish-audio` | Fish Audio API Key、原音色目录和请求编码 |
| 百炼万相 2.7 | [dashscope-wan](../examples/plugin-go/dashscope-wan) | `ordiweft-examples/dashscope-wan` | 百炼区域 API 连接和受审 OSS 上传策略 |
| 百炼完整渠道 | [源码](../native/dashscope) · [发行配方](../plugins/ordiweft-migrations/dashscope/1.1.0/recipe.json) | `ordiweft-migrations/dashscope` | 支持 `dashscope-exec-v1` 的宿主、原工作空间与账号配置 |
| Higgsfield | [源码](../native/higgsfield) · [发行配方](../plugins/ordiweft-migrations/higgsfield/1.1.0/recipe.json) | `ordiweft-migrations/higgsfield` | 支持 `higgsfield-stdio-v1` 并记录该发行摘要的宿主、Higgsfield API 凭据 |
| APIMart | 1.5.1 需宿主核验新摘要，单首帧最长 15 秒，双帧最长 10 秒。 [源码与安装说明](../native/apimart/README.md) · [1.2.0 发行配方](../plugins/ordiweft-migrations/apimart/1.2.0/recipe.json) | `ordiweft-migrations/apimart` | 支持 `apimart-stdio-v1` 并记录该发行摘要的宿主、APIMart API Key、[黄金价刷新和分档估算](../native/model-pricing/README.md#apimart-公开黄金价) |

参考素材规格填写在插件 `generation.models[].referenceMedia`，以具体模型 ID 为准。宿主按 `image`、`video` 或 `audio` 校验已授权的原素材。使用此声明的包应要求 `generation.reference-media-limits@1`。验证时同时覆盖边界内外、单段与合计时长、以及使用同一素材的不同模型。 [SDK 字段说明](../sdk/aigc/README.md)

## Go 适配器

完整百炼包 1.1.0 的静态 Linux amd64 执行器从 [外仓入口](../executors/dashscope) 构建，隔离环境使用随包固定的二进制。新任务核对活动版本，原任务按原发行摘要与票据查询。宿主继续保管账号凭据、地域计费与原音色复刻缓存。数据型 1.0.0 继续用于历史回退。

```powershell
pwsh.exe -NoProfile -File scripts/build-bailian-executor.ps1 -HostSource <受审宿主工作树> -Version 1.1.0 -Out <新仓外目录>
```

构建使用 Go 1.27，产出适配器、版本化模型清单和文件摘要。用可信宿主 CLI 打包并核对原 SHA-256，再按 `registry.mjs check`、`build`、`prepare` 收集候选审阅材料。万相 2.7 ZIP 保留为独立示例。

完整百炼 1.3.0 增加 HappyWan 和 HappyWan Prime。使用支持 HappyWan 参考素材、回执时长与地区费率的宿主构建，按活动版本单独启用两个模型。旧版发行仍按原清单验证。[模型说明](../native/dashscope/README.md#happywan)

完整百炼 1.5.0 增加 [Qwen-Audio 4 合成、音色复刻和转写](../native/dashscope/README.md#qwen-audio-4)。需配套支持第四代音色目录、区域计费与转写回执的宿主。安装后单独配置识别后端，保留当前管理员选择。

完整百炼 1.4.0 增加 Kling V4 视频生成和全能参考。宿主为已授权素材提供签名 HTTPS 地址，并从官方表读取分辨率和视频输入计费规则。[模型说明](../native/dashscope/README.md#kling-v4)

准备从上述宿主提交导出的公开 Go SDK，核对 `sdk-export.json`，安装与快照一致的 Go。分别运行下列命令，构建器创建新的仓外目录，编译 Linux amd64 静态适配器，记录 SDK、源码、构建工具和制品摘要。

```powershell
node scripts/build-plugin-go-example.mjs --example codex-image --sdk <公开SDK绝对路径> --sdk-commit 08fad08976b66036a846542d711c9822f88f4bb2 --out <新仓外目录>
node scripts/build-plugin-go-example.mjs --example gpt-image --sdk <GPT-Image-SDK绝对路径> --sdk-commit bd8bf8b417786cc8fe8bae3bd8fea79898be6cc8 --out <另一个新仓外目录>
```

[GPT Image 1.1.7](../plugins/ordiweft-examples/gpt-image/1.1.7/recipe.json) 从本仓干净提交 `02d7393789928608414823bb85d4d0805385c5c7` 构建。使用 Go 1.27.0 和 [固定 SDK 快照](../plugins/ordiweft-examples/gpt-image/1.1.4/source/sdk)，核对 [构建记录](../plugins/ordiweft-examples/gpt-image/1.1.7/source/build-proof.json) 中的文件和工具链摘要。分别核对原图 `usage` 和作者 `svg_usage`。作者模型或 token 明细不完整时仍可保存原图，保留待核实费用。验收时运行 `TestGPT26MediaPersistenceAndDownload` 和 `TestGPT26UsageSettlesOnlyTheCompleteReferenceAndSVGAuthorReceipt`，检查完整凭证与缺失凭证两种情况。旧包 1.1.4 及已受理任务保留原始绑定。

在各自的 `bundle` 目录可运行 `go test ./...`，然后用可信 `ordiweft-plugin pack -root <bundle> -out <新ZIP>` 生成候选包。正式晋级须从干净提交构建，并比较已有同版本制品摘要。制品内容变化须提升版本。

第二批纳入 IndexTTS、豆包 SeedAudio 和百炼万相。分别使用 `--example indextts`、`--example doubao-audio` 与 `--example dashscope-wan`。构建入口保存可重建候选和现有包标识。百炼候选覆盖 Wan2.7 图像和图像专业版，完整百炼渠道切换还需验证其他模型、音色和区域配额。渠道切换需在宿主上核对原生模型、原任务绑定、兼容授权与回退条件后执行。

豆包语音使用 `--example doubao-speech`，沿用原生渠道的官方 2.0 模型、参数和计量字段。宿主需提供 `connections.voice-request-fields` v1。候选验证、原生授权、活动版本切换与回退使用现有宿主接口。

豆包语音 `1.0.0` 的[固定配方](../plugins/ordiweft-migrations/doubao-speech/1.0.0/recipe.json)绑定外仓提交 `d926f40468b96a30c8aa22cb8858b2939726473e`、宿主 SDK 提交 `6ed4d8675eb8c071d126b3743d1acc3f7cddabcb` 和 Go 1.27.0。IndexTTS 的 [1.0.0 配方](../plugins/ordiweft-examples/indextts/1.0.0/recipe.json)继续复现原 ZIP。两个 npm 候选见[候选清单](../repository/npm-candidates.json)。

Fish Audio 的三种 TTS 和百炼 Qwen-Audio 4 / 3.1 Flash / 3.0 Plus 在源码 manifest 声明 `voiceCloneInput`，供支持该字段的宿主将其他渠道的音色试听接入。Fish Audio 使用零样本 TTS，请求携带原录音和录音原文。百炼使用目标模型的音色复刻和语音合成。新发行必须使用识别 `voiceCloneInput` 的宿主 SDK 构建，现有发行包保持原内容。

Fish Audio 使用 `--example fish-audio`。宿主需支持 `connections.fish-audio-tts`、`connections.repeated-form-fields` 及 1.1.0 安装夹具的音色和回执验证。合成、零样本合成、设计候选排序及私有克隆在隔离 Linux 中分别验证。豆包语音和 Fish Audio 构建需使用包含各自上述能力的宿主 SDK。

Fish Audio `1.1.0` 的[固定配方](../plugins/ordiweft-migrations/fish-audio/1.1.0/recipe.json)使用外仓提交 `d926f40468b96a30c8aa22cb8858b2939726473e`、宿主 SDK 提交 `c538cddb70fcf3a7f2a47c5cc7b9872d78ae345f` 和 Go 1.27.0。npm 包为 `@daoxialiuren/ordiweft-fish-audio`。安装包的音色搜索和详情通过宿主只读目录处理。

## 保留原配方

[社区包草稿 PR #1](https://github.com/xurunxin/ordiweft-plugins/pull/1) 固定 26 个候选版本的路径和历史来源。SeedAudio 1.0.3 与百炼万相 1.0.0 可以直接复用各自原 `portable-pack` 配方。发布既有版本时使用原配方及原制品摘要，本页的源码构建入口用于开发新版本。

- [SeedAudio 1.0.3](../plugins/ordiweft-examples/doubao-audio/1.0.3/recipe.json) 覆盖纯文本音频生成。
- [百炼万相 1.0.0](../plugins/ordiweft-examples/dashscope-wan/1.0.0/recipe.json) 的原 OSS 上传和图像任务票据可复用。完整百炼迁移还涉及 Qwen 图像、视频票据、语音合成、音色创建、工作空间与配额。
- Fish Audio 的新候选位于上表的源码目录，保留 MsgPack 合成请求、原音色绑定及宿主音色目录。

Higgsfield 以 `@daoxialiuren/ordiweft-higgsfield` 分发 Linux amd64 和 Windows amd64 预构建适配器。插件中心校验发行摘要并选取当前平台程序。部署侧只需在激活后配置渠道凭据。构建、权限边界和模型验收见 [Higgsfield 维护说明](../native/higgsfield/README.md)。

APIMart 与完整百炼的 1.6.0 源码均支持 Qwen Image 3.5。详见 [APIMart 图片、视频与音频](../native/apimart/README.md#160-模型接入) 和 [百炼图片](../native/dashscope/README.md#qwen-image-35)。同步核对宿主模块锁、原任务解码和新包清单。1.6.0 的 APIMart 受信状态查询已绑定候选包的实际发行摘要，旧摘要不能用于新模型。Qwen Image 3.5 的双渠道参数映射只转换可准确对应的尺寸，带参考图的自动尺寸保留在原渠道。模型目录中的 APIMart 聊天连接需要更新宿主的受管 Morpheus 安装，独立于媒体插件发行。

APIMart 1.5.2 为图片生成提交按请求体大小预留上传时间，单次最多 5 分钟。验证时使用合成服务检查慢提交只发一次、收到原任务号后先保存再查询、取消后不重发。旧任务没有任务号时，升级不会补发请求。详见 [APIMart 维护说明](../native/apimart/README.md)。

APIMart 1.5.0 的音乐分轨需要配套宿主校验发行摘要、解压音频和处理 M4A。升级时保留历史发行包以便使用原任务号查询。

APIMart 使用 `@daoxialiuren/ordiweft-apimart` 分发 Linux amd64 与 Windows amd64 适配器。其发行清单固定两个程序和完整模型声明。宿主把上传回执保存在独立于发行目录的渠道状态目录。宿主按 `generationMode.family` 把同一模型的不同生成方式作为一个受管模型：管理页统一开关和显示名称，Agent 模型偏好、能力发现与 MCP 目录列表只列一次；各生成方式仍以独立模型 ID 提交、计价和恢复原任务。

APIMart 1.4.0 源码新增 [视频与音乐模式](../native/apimart/README.md#140-视频与音乐)。先发布支持 `music.generate` 单独声明 `outputKinds: ["text"]` 的公共 SDK，更新宿主的 SDK 依赖后再导出构建用 SDK。旧版校验器会拒绝包含歌词输出的整份清单。验收时检查歌词提取、原音轨绑定、音频分轨与视频模板结果，并核对 HappyWan 输入时长和 Lyria 各操作的价格。开发验证使用本地模块替换，不能当作正式发行凭据。

APIMart 1.3.12 新增 [Nano Banana 3 官方版](../native/apimart/README.md#参考素材)。合成验收覆盖 8K 单张、透明背景、参考图和异步回执。安装前登记 1.3.12 的正式制品摘要。

1.3.0 的构建需使用包含 `aigc.ModelGenerationMode` 的 Go SDK 导出。宿主通过该声明合并模型菜单并判定自动模式，定价、提交与原任务恢复继续按具体模型 ID 处理。1.3.1 需使用含 `Model.AudioRequiresVisual` 与 `PromptSpec.ReferenceSyntax` 的宿主和 SDK，以便在画布与适配器执行相同的多模态约束。1.3.2 需要支持 `ModelGenerationMode.TextLabel` 的宿主和 Go SDK，才能用同一执行模型呈现文生和有素材的生成方式。1.3.3 使用支持背景音频模式、可省略的模式参数和可编辑续写提示词的宿主与 Go SDK。1.3.4 使用含 `Model.OutputCount` 的 SDK，支持按参数接收尾帧和 Seedream 图层。宿主同时处理 MOV 资产与 Seedance 4K、Zoe 样片续作估算。参数范围与公开文档缺口见 [APIMart 源码说明](../native/apimart/README.md#134-参数核对)。1.3.5 使用支持字段 `deprecated` 的宿主与 Go SDK，保持旧草稿可读并省略已退役的请求字段。宿主提供可灵源视频时长校验及基于源视频时长的估算。1.3.6 需使用支持 promptText、imageLayer、音频 ZIP 和图片／音乐原任务绑定的宿主与 SDK。验证时核对 H3 增强结果写回、Seedream OCR 按 URL 顺序绑定、Suno 回执内音轨序号以及 Midjourney 四宫格。1.3.7 需使用支持无环续作链、mask 与 allowOptionalPrompt 的宿主和 SDK。合成验证应覆盖四宫格到放大单图再到遮罩重绘、原图版本绑定、PNG 真实尺寸、MODAL 回执及一次提交。线上安装需先审查并登记正式制品摘要。

## APIMart 1.7.0 标准与 Ext 路由

[发行配方](../plugins/ordiweft-migrations/apimart/1.7.0/recipe.json)固定插件源提交。构建后用宿主打包并比对描述符摘要。同步核对 `native/apimart-status/receipts` 的离线解码快照及版本白名单，再生成宿主模块锁。原任务按原版本查询。新型号不可使用旧摘要查询。仅打包和注册表检查不会安装或发布插件。

下表列出 9 组新增与 8 组复核。表内标准渠道按目录分别使用 `api` 或 `api-official`，扩展渠道使用 `api-extended`。型号名是否含 ext 不能作为判断依据。完整渠道和历史独立键见[生成目录](model-gateway-inventory.tsv)。兼容性按操作、输入与显式参数逐次判断。

| 范围 | 统一模型 | 标准或官方执行型号 | Ext 执行型号 |
| --- | --- | --- | --- |
| 新增 | `gpt-image-2.5-flare` | `gpt-image-2.5-flare` | `gpt-image-2.5-ext-flare` |
| 新增 | `gpt-image-2.5-sunburst` | `gpt-image-2.5-sunburst` | `gpt-image-2.5-ext-sunburst` |
| 新增 | `gpt-image-2.6-flare` | `gpt-image-2.6-flare` | `gpt-image-2.6-ext-flare` |
| 新增 | `gpt-image-2.6-sunburst` | `gpt-image-2.6-sunburst` | `gpt-image-2.6-ext-sunburst` |
| 新增 | `gemini-nano-banana-3` | `gemini-nano-banana-3` | `nano-banana-3-ext` |
| 新增 | `grok-imagine-image-2.0` | `grok-imagine-image-2.0`、`grok-imagine-image-2.0-reference` | `grok-imagine-2.0-ext` |
| 新增 | `grok-imagine-video-1.5` | `grok-imagine-video-1.5` | `grok-imagine-1.5-video-apimart`、`grok-imagine-1.5-video-apimart-reference`、`grok-imagine-1.5-video-apimart-frames` |
| 新增 | `gemini-omni-1.1-flash` | `gemini-omni-1.1-flash`、`gemini-omni-1.1-flash-frames`、`gemini-omni-1.1-flash-edit`、`gemini-omni-1.1-flash-extend` | `Omni-Flash-Ext`、`Omni-Flash-Ext-frames` |
| 新增 | `gemini-omni-1.2-flash` | `gemini-omni-1.2-flash`、`gemini-omni-1.2-flash-frames`、`gemini-omni-1.2-flash-edit`、`gemini-omni-1.2-flash-extend` | `gemini-omni-1.2-flash-ext`、`gemini-omni-1.2-flash-ext-frames`、`gemini-omni-1.2-flash-ext-edit`、`gemini-omni-1.2-flash-ext-extend` |
| 复核 | `gemini-2.5-flash-image-preview` | `gemini-2.5-flash-image-preview-official` | `gemini-2.5-flash-image-preview` |
| 复核 | `gemini-3-pro-image-preview` | `gemini-3-pro-image-preview-official` | `gemini-3-pro-image-preview` |
| 复核 | `gemini-3.1-flash-image-preview` | `gemini-3.1-flash-image-preview-official` | `gemini-3.1-flash-image-preview` |
| 复核 | `gemini-3.1-flash-lite-image` | `gemini-3.1-flash-lite-image` | `gemini-3.1-flash-lite-image-ext` |
| 复核 | `gemini-nano-banana-2.1` | `gemini-nano-banana-2.1` | `gemini-nano-banana-2.1-ext` |
| 复核 | `gpt-image-2` | `gpt-image-2-official` | `gpt-image-2` |
| 复核 | `veo3.1-fast` | `veo3.1-fast-official`、`veo3.1-fast-official-frames` | `veo3.1-fast` |
| 复核 | `veo3.1-quality` | `veo3.1-quality-official`、`veo3.1-quality-official-frames` | `veo3.1-quality` |

- GPT Image 2.5/2.6 的固定型号只向原 Ext 接口传对应的 `version`。禁止跨 Flare 和 Sunburst。2.6 Ext 只接单张常规输出，透明背景、精确尺寸与无法确认的 SVG 不自动换入。
- [Nano Banana 3 标准接口](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-3/generation.md)已补齐视频、文档、搜索、系统指令与拆层等接入。文档通过 `document_urls`，视频通过有序素材输入。标准支持 TXT，Ext 排除 TXT。12 MB 单图可走标准，超出 Ext 普通编辑限制。标准的 `size`、`google_image_search` 分别对应 Ext 的 `aspect_ratio`、`image_search`。标准的超分、SVG 与同名任务分别对接 `nano-banana-3-ext-upscale`、`nano-banana-3-ext-svg`。PNG 拆层、蒙版和分层 SVG 不互换。Ext 分层 SVG 按两张计采购成本，蒙版缺价时阻止报价。
- Grok 图片的明确分辨率和带参考多张不能转给 Ext。视频首尾帧不降为普通参考。[Omni 1.1 标准时长](https://docs.apimart.ai/en/api-reference/videos/gemini-omni-1.1-flash/generation.md)由供应商决定，共同样本不填秒数。明确时长仅可选支持该档的 Ext（4、6、8、10 秒）。编辑和续写保留各自模式。
- [供应商价目表](https://apimart.ai/zh/pricing)用于复核采购档位。不能从某一规格的折扣推断其他规格，也不能据此改写平台积分价或用户的选路策略。


## Node 适配器

使用 Node 24.20.0，并按各项目锁文件准备原 SDK、私有维护工具归档及 TypeScript 缓存。归档由维护者单独取得。按包 README 在隔离构建目录执行 `npm ci --offline --ignore-scripts --no-audit --no-fund`、`npm test` 和 `npm run build`，再用可信 CLI 打包。MiniMax 和即梦渠道进程由部署者独立安装和管理。

火山渠道 0.5.24 需要 [FFmpeg 和 FFprobe](../channels/ark-jimeng-channel/README.md)。使用合成视频检查 97 帧、每帧 41667 微秒的输入能无损重封装为 24 fps。MiniMax 订阅发布前按[同版本账号目录](../channels/minimax-channel/README.md)逐项核对 Wan 模型。回归命令为 `node --test channels/ark-jimeng-channel/*.test.mjs channels/minimax-channel/*.test.mjs`。

MiniMax 独立渠道 0.4.13 配合宿主显示参考图片与提示词审核错误。原有插件包 2.2.10 沿用，需等渠道空闲并备份状态后再更换服务。

MiniMax 2.2.10 与渠道 0.4.12 配套使用 Design 4.0.24。启用 HappyWan 和 HappyWan Prime 前，按渠道说明用 GET /v1/wan-catalog 检查生产订阅目录。升级时先核对[渠道登录与续期步骤](../channels/minimax-channel/README.md)，再核对订阅账号授权。用 Node 24.20.0 执行 `node --test channels/minimax-channel/*.test.mjs examples/plugin-projects/minimax/test/*.test.mjs`，插件合约测试需要先编译 TypeScript。

MiniMax 官方 H3 的失败诊断由[渠道服务](../channels/minimax-channel/README.md)写入状态回执。更新渠道时用 `node --test channels/minimax-channel/*.test.mjs` 检查回执脱敏、原任务重启恢复和防重发，再用 `node scripts/registry.mjs check` 核对目录。单独更新渠道无需改写已有插件包。

## 推送到安装来源

用现有 `catalog-index` 生成候选目录，指定维护者审查通过的 ZIP 后，交给 TUF 维护者签发。公开入口 `repository/source.json` 使用宿主的来源定义格式，包括 `id`、`metadataUrl`、`targetsUrl`、`root`（初始公开根原字节的 Base64）、`rootSHA256`、`publishers`、`enabled`。GitHub 仓库主页通过 `main/repository/source.json` 发现配置。通过独立可信渠道提供初始根指纹。签名目录、ZIP 和旧版元数据按原发布策略保存。

### 续写节点候选

APIMart 1.3.10、MiniMax 2.2.6 和即梦／火山方舟 2.2.2 要求包含素材续写入口的宿主。APIMart 和 MiniMax 使用 `videoContinuationPrompt` 声明 H3 参考续写。MiniMax 与方舟使用 `fromDraft.actionLabel` 为原任务操作提供文案。

APIMart 1.3.10 还需要支持 `generationMode.familyNote` 的宿主与 Go SDK。合成验收核对 Ext 名称、执行模型 ID、图／视频素材允许的组合，以及原任务和创建节点时的绑定。MiniMax 独立渠道 0.4.2 保留 Design 原样片的多模态参考，方舟独立渠道 0.5.12 区分 Seedance 2.5 和 2.0 的编辑／续写请求字段。[媒体能力和续作来源](media-capabilities.md)

百炼完整渠道的首帧、首尾帧和多图参考制作及消费顺序见[适配器说明](../native/dashscope/README.md#wan-视频参考制作)。配合支持参考制作计划的宿主使用时，最终校验以活动版本和当前输入模式为准。

## 渠道服务与宿主链接模块

### 网关创作模型盘点

[固定版本清单](model-gateway-inventory.tsv)按插件和模型 ID 列出 523 条声明，另列动态目录与内容包。修改映射前按[全量创作目录](../native/model-gateway/README.md#全量创作目录)核对模式、媒体角色、账号范围和续作依赖。新增映射仅作为审核草案，不能覆盖已发布版本。宿主需独立审批、设置用户积分定价和渠道策略，并保留原任务回执。

### 模型网关的四个独立插件

四个 1.0.0 插件继续使用原有的提交和等待协议。支持派发后重选的渠道服务必须在实际协商中声明 `channel.gateway-rejection@1`，并保存带原账号摘要的明确拒绝证明。宿主仅在原执行退出、任务和计费证据都通过校验后才可重选一次。旧服务、旧日志、超时和含有上游任务信息的结果都不授予重选权限。详见[独立渠道拒绝协议](../channels/dedicated.md)。可在插件仓运行 `rtk proxy node --test channels/gateway-rejection.test.mjs` 核对四个原始安装包的轮询行为。

四个新包均为 `ordiweft-migrations` 命名空间下的 1.0.0。每个包各自安装、核对权限并绑定同名渠道服务。旧包 `volcengine/2.2.11`、`minimax/2.2.10` 与旧回执保留原始字节。原账号及任务范围见[完整迁移矩阵](../native/model-gateway/MIGRATION.md)。

| 包名和 provider ID | 固定参数 | 账号与权限 | 可调度模型 | 原任务续作 |
| --- | --- | --- | ---: | ---: |
| [jimeng](../plugins/ordiweft-migrations/jimeng/1.0.0/source) | `channel=cli` | 即梦订阅 | 16 | 2 |
| [volcengine-ark](../plugins/ordiweft-migrations/volcengine-ark/1.0.0/source) | `channel=api` | 方舟 `ark-api` | 13 | 1 |
| [minimax-design](../plugins/ordiweft-migrations/minimax-design/1.0.0/source) | `access=subscription` | MiniMax Design 订阅 | 24 | 0 |
| [minimax-api](../plugins/ordiweft-migrations/minimax-api/1.0.0/source) | `access=api` | 视频用 `minimax-video`，其余用 `minimax-image-audio` | 13 | 1 |

插件仅声明 `CHANNEL_URL`、`CHANNEL_TOKEN`。宿主按选定账号注入对应的订阅或 API 连接授权，校验 `channel.provider-<id>`、`channel.gateway-admission` 和该渠道的授权能力。报价、提交、查询和取件均限原渠道。任务体的 `channel` 为固定值，MiniMax 的音频声道参数位于 `parameters.channel`。在缺少授权、身份不匹配、拒绝、断线或回执不确定时，插件结束当前调用。未知结果只查询原回执。续作不声明 `gatewayMappings`，必须沿用原任务身份。

四个 1.0.0 包的模型定义和映射摘要独立固定在 `scripts/registry.mjs`。复核时同时检查物理模型 ID 唯一性、逐项绑定与已审核摘要。即使候选发布说明和转换配方同时变化，同名新模型、未知转换器或修改过上游范围的续作也不能沿用原审批。新版本须独立复核。

运行 `rtk proxy node --test tests/content-version-references.test.mjs` 可离线检查全部历史内容包。测试逐版核对文件长度和摘要，为每个旧版与后续版本比较审片服务、MCP 工具、技能及模型标签。模型目录与示例资产只读本包引用。Higgsfield 仅核对离线清单中的禁用标记。

**离线复核 1.0.0**。使用 PowerShell 7、Node 24.20.0 和与新协议配套的受信宿主工具。在仓库外新建复核目录，勿将结果写回历史版本。

```powershell
$review = Join-Path ([IO.Path]::GetTempPath()) ("ordiweft-check-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $review | Out-Null
$env:GOWORK = 'off'
$env:GOPROXY = 'off'
rtk proxy go -C native/model-gateway run ./cmd/declarations > "$review/declarations.json"
rtk proxy node scripts/split-channels.mjs "$review/declarations.json" "$review/preview"
rtk proxy node scripts/registry.mjs check
rtk proxy node --test tests/dedicated-channels.test.mjs tests/registry.test.mjs
rtk proxy node scripts/registry.mjs build $env:ORDIWEFT_PLUGIN_CLI $env:ORDIWEFT_PLUGIN_CLI_SHA256 "$review/packed"
```

先核对 `ORDIWEFT_PLUGIN_CLI` 绝对路径及独立确认的 SHA-256，再执行需要该工具的测试和打包。生成脚本读取配方锁定的旧版源码与审核后的声明，拒绝覆盖已有输出。配方记录转换脚本和规范化映射的摘要。将预览与四个 1.0.0 目录逐文件比较。变更已发布的内容时使用新版本和独立配方。

只有独立测试会运行适配器并通过合成标准输入输出帧验证原始回执。目录检查和打包仅校验预建文件。检查 `build-proof.json` 及各 ZIP 摘要，保留未签名结果供审核。签名、启用、部署和真实账号验收须另行办理。

托管与外接服务见[订阅渠道实例管理](channel-manager.md)。模型网关使用 [native/model-gateway](../native/model-gateway/README.md) 中已核对的版本和映射。插件声明模型、输入模式、参数与渠道，宿主根据已启用的模型、账户授权、预算和管理员策略筛选。新增映射时核对原始发行清单，执行 `rtk proxy go test -C native/model-gateway -mod=readonly -count=1 ./...` 和 `rtk proxy node scripts/registry.mjs check`。更新宿主配对的模块与锁文件，保留旧包及原任务回执。

`ark-jimeng-channel` 0.5.28 与 `minimax-channel` 0.4.15 新增 `channel.gateway-admission@1`。调用方先协商渠道能力和 profile，再对 `POST /v1/quotes` 发送 `X-Ordiweft-Gateway-Admission: 1`，指定账户、模型与具体渠道。该请求只做报价和可用性检查。普通报价维持原协议，任务提交接口拒绝携带此请求头。

方舟与即梦的历史素材审核在插件仓运行 `rtk proxy node --test channels/ark-jimeng-channel/image-reviews.test.mjs`。同一账号和素材并发提交时，即使首次入库的响应丢失，也只创建一份资产。重启后按原回执核对，不重新上传。

跨仓检查使用隔离的 PostgreSQL、合成应答和本地 Docker 镜像。按 `repository/npm-releases.json` 核对 `ordiweft-migrations/volcengine` 2.2.11 的插件 ZIP。将绝对路径和清单摘要分别传入 `ORDIWEFT_ARK_JIMENG_BUNDLE` 和 `ORDIWEFT_ARK_JIMENG_BUNDLE_SHA256`，将本机 Node 沙箱镜像的完整 ID 传入 `ORDIWEFT_PLUGIN_SANDBOX_IMAGE`。按宿主测试说明设置 `ORDIWEFT_MIGRATION_TEST_DSN` 后，在宿主仓运行 `rtk proxy go test -v -count=1 ./internal/httpapi -run '^TestChannelImageReviewNegotiatedInstalledChannel$'`。核对用例本身显示 PASS，缺少镜像或归档会跳过该测试。

发布前另运行 `rtk proxy node --test channels/gateway-rejection.test.mjs channels/minimax-channel/drivers.test.mjs`，核对结构化未受理证明、冲突响应头和重启后的原回执。旧版组合渠道的 H3 视频请求也不得仅凭错误文本中的限流编号重发。独立渠道不在驱动内重发，由宿主按[未受理证明](../channels/dedicated.md#允许网关重选的未受理证明)判断能否重选。

读 `gatewayAdmission.state` 时区分可用（`ready`）、容量或冷却限制（`capacity`）、余额不足（`balance`）、不可用（`unavailable`）和未确认（`unknown`）。报价已知和有空闲容量须分别检查。缺少能力、查询失败或未知结果不能推断为余额不足。原任务续作、已接单和提交状态不明的请求按原回执恢复，禁止通过新渠道重发。使用合成数据执行 `rtk proxy node --test channels/ark-jimeng-channel/*.test.mjs channels/minimax-channel/*.test.mjs`，检查能力协商、只读报价、容量和回执恢复。

方舟渠道 0.5.27 的同步图片输出审核失败使用 `failed/accepted` 与 `output_moderation_blocked`。宿主需校验原渠道任务回执，保留结算状态。不得按提交前拒绝处理。

方舟和 MiniMax 的服务分别从 [方舟渠道](../channels/ark-jimeng-channel/README.md) 和 [MiniMax 渠道](../channels/minimax-channel/README.md) 启动。部署时一起复制同级的 `subscription-settings.mjs`。保留原状态目录、订阅账户和服务令牌，重启沿用持久化回执。渠道服务及共享订阅模块采用 Apache-2.0。

MiniMax 渠道 0.4.10 将旧任务日志迁移为紧凑状态，保留原请求去重摘要和回执。升级前备份旧日志，按[渠道迁移说明](../channels/minimax-channel/README.md)核对原任务并归档。

方舟／即梦渠道 0.5.19 新写入的任务日志使用请求摘要和查询元数据，沿用原回执并跳过相同状态。旧日志继续只读兼容。升级前备份状态目录，写入新格式后使用支持 v4 的渠道版本。

MiniMax 渠道 0.4.9 和方舟渠道 0.5.17 在报价和提交前识别当前订阅目录中缺少的模型。自动模式将这些请求发送给支持该模型的官方 API。显式订阅和目录查询失败会显示各自的错误。

方舟插件 2.2.6 候选搭配渠道 0.5.18，使用 `connections.video-reference-duration@1` 把原参考视频时长交给即梦报价。HappyWan 走即梦 CLI。Seed Audio 1.5 继续通过方舟 API 提供参考素材、分轨与翻配。替换候选连接配置时应使用配套的请求策略摘要。 [渠道实查与配置](../channels/ark-jimeng-channel/README.md)

方舟插件 2.2.11 搭配即梦渠道 0.5.25。官方 jimeng-novel 1.0.22 的生产目录已包含 Seedance_2.6 和 Seedance_2.6_flash，使用即梦 CLI，支持 4–30 秒、720p 和 1080p，标准版另支持 4K。Flash 使用内部目录 ID doubao-seedance-2-6-flash，不推断未公布的 API 版本。仅提供 CLI 已支持的参考、编辑、续写和文本路径。生成前核对账号实时报价。

[火山方舟参考价](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md)按每百万输出 token 计，以下各组依次为无视频输入和有视频输入的人民币价格。标准版 720p 为 70/42，1080p 为 77/46，4K 为 31/19。Flash 720p 为 28/17，1080p 为 25/15。即梦积分与人民币参考价分开记录。

方舟插件 2.2.10 候选需要渠道 0.5.23。新增样片模型时，按[转正契约](jimeng-kling-preview.md)同时检查模板配对、两份策略映射、渠道票据和报价。Kling 默认关闭，仅有合成验证。验证命令为 `rtk proxy node --test channels/ark-jimeng-channel/*.test.mjs`，在准备好固定 SDK 的插件项目中运行 `rtk proxy npm test`。

方舟插件 2.2.8 和渠道 0.5.22 包含 Kling 4.5 Preview 文生视频适配。个人空间可能尚未开放。按[即梦核价步骤](jimeng-kling-preview.md)验证模型、样片、正片和计费。保留 2.2.7 已发布包和历史回执。

渠道 0.5.21 的同步音频请求使用 600 秒总时限。与方舟插件 2.2.7 兼容，保留原读者最低版本。验收时核对 Node 24.20.0、长响应只发送一次、无回执不重发以及渠道日志的请求 ID。升级前先排空运行中的调用，保留渠道原始日志。渠道 202、供应商请求 ID 和媒体入库是三个独立的核对点。

方舟插件 2.2.7 候选搭配渠道 0.5.20 和即梦 CLI 1.0.16。Seed Audio 1.5 可明确选择即梦生成。使用支持 Seed Audio 1.5 方舟费率的宿主，核对即梦报价缺失时的音频计量与结算。换用配套连接策略摘要。

MiniMax 渠道 0.4.3 将官方 H3 的创建、再生和状态查询纳入同一请求窗口，并留存 429 的上游诊断字段。切换前等候使用旧渠道协商指纹的任务结束，再由宿主协商新版本。

MiniMax 渠道 0.4.4 将上游 `2056` 报告为 `official_plan_usage_limit`。宿主可提示核对 H3 凭据对应的套餐和额度，原请求保留明确拒绝的终态。

MiniMax 2.2.8 要求渠道 0.4.5，新增的 Design 视频、语音和翻唱模型在订阅账号内提交和查询。数字人报价使用宿主 `connections.audio-reference-duration@1` 提供的原音频时长。接口测试覆盖报价、接受回执与原任务产物。MiniMax 官方 API 继续从渠道进程读取 `MINIMAX_IMAGE_AUDIO_API_KEY` 和 `MINIMAX_VIDEO_API_KEY`。

变更[公开计价适配器](../native/model-pricing/README.md)时，同步核对宿主 `pkg/pluginpricing` 与[旧回执规则](../native/receipt-rules/audit.go)。配对测试覆盖画布预览、Agent 预算、管理员只读查询、无价路由及冻结账单。预览假设和候选单价均不能直接授权扣费。

[配套构建](../native/controllers.md)使用 15 个独立原生模块和一个公开平台 SDK。部署入口按[资源摘要清单](../native/deployment/README.md)复制运行时文件。宿主以 go.mod、go.sum 和 deploy/provider-modules.json 固定版本。每次改变 SDK、适配器或者内嵌数据后都要重新生成依赖锁并审查差异。未更改的历史插件包保持原字节。

在宿主目录用下列命令复核。首次重建需要已核验的第三方 Go 模块缓存，原生依赖可从两仓源码完全重建。Go 不读取开发工作区。下列示例是原始命令，在 Windows 插件工作树使用 PowerShell 7 无配置模式及 RTK 代理。

```sh
export GOWORK=off
python3 scripts/provider-modules.py ../ordiweft-plugins /tmp/ordiweft-proxy
export GOPROXY=file:///tmp/ordiweft-proxy
node scripts/verify-provider-pair.mjs ../ordiweft-plugins
go build -mod=readonly ./...
go build -mod=readonly -tags ordiweft_core ./...
go -C ../ordiweft-plugins/native/deployment test -mod=readonly ./...
```

更新源码时先在新目录指定 --lock 生成内容寻址版本，再不带 --lock 验证。宿主中的压缩依赖包只供构建，管理面安装和启用仍须独立授权。浏览器依赖用 npm pack --ignore-scripts 按新版本生成，再核对 package-lock.json 中的 SHA-512。不要替换已发行版本或复用制品输出路径。

### Breeze 在线语音

统一网关以在线版 1.1.1 清单为准。直接使用音色 ID 时无需外接音频，跨渠道复刻时连接一段试听音频。升级时同时核对网关输入类型并执行 `go test -C native/model-gateway ./...`，避免报价阶段提前拒绝音频。

[在线版 1.1.1](../native/breeze-tts/README.md) 需要宿主支持单音色模型的 `voice_preview` 备用输入和跨用户的可恢复设计、克隆 ID 清单。使用固定宿主提交导出 SDK 后执行 `pwsh -NoProfile -File scripts/build-breeze-tts.ps1 -SDK <SDK> -SDKCommit <提交> -OutDir <新目录>`。使用宿主 `ordiweft-plugin verify` 和 `pack` 复核新版本，再用 `go run scripts/npm-pack.go <source> <新ZIP>` 核对自动流程的摘要。

仅在线包 `@daoxialiuren/ordiweft-breeze-tts-api` 使用 GitHub 自动发布。合入候选后，单独审核锁定版本和 ZIP 摘要的 `repository/npm-auto-release-requests.json`。发布后核对 npm 内嵌 ZIP 和目录 PR。部署需用 `scripts/prepare-breeze-stdio.ps1` 准备匹配的可执行文件与清单，保留插件状态目录。npm 发布不会更改运行中的渠道或本地研究版。

独立推理服务的部署入口见 [IndexTTS](../deploy/indextts/compose.yaml) 和 [Breeze TTS](../deploy/breezetts/compose.yaml)。

### 产品技能

[小梭创作技能与验证](product-skills.md)整理 1.4.0 的选模方法、工作流、八份动效专项指南、资料来源和打包检查。该版共 72 项，构建和采用前请核对宿主 CLI 与运行时均支持扩展的纯数据技能目录。仓库登记的是候选内容。当前稳定版以正式版本清单和宿主订阅状态为准。

[渠道补充指南](../examples/plugin-content/channel-guides/)作为独立的离线数据示例保留，不在自动发布清单内。审核映射与内容包分开管理。

`ordiweft-migrations/product-skills` 仅包含声明式技能、发布描述和许可。首个包与宿主离线基线使用同一份正文。发布新稳定版本时保留已有技能 ID、作用域及模型绑定，更新文档版本和文件摘要，使用宿主 CLI 打包后将新制品列入 npm 候选。核对已发布包后再更新正式版本清单，已订阅的宿主随后在线采用该版。私有的第三方技能库、预览及素材由部署方分发。

后续版本在本仓库的 `plugins/ordiweft-migrations/product-skills/<版本>/source` 编辑。先提交正文与更新后的 `release.json` 文件清单，再将该提交及目录写入同版本的 `recipe.json`，并在 `repository.json` 中登记包。执行 `node scripts/registry.mjs check` 后，使用 “Prepare official npm release” 流程提交候选，按上文的 npm 审批和已发布摘要登记流程上线。

1.1.0 增加 `prompt-happywan`，供百炼 HappyWan 和 HappyWan Prime 共用。画布节点优化读取 `Quick rewrite`，Agent 按实际输入模式读取完整指南。写作依据见 [HappyWan 模型使用指南](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7Jnxop15OCoMx7Ye7W2LD0oRE)。


### ComfyUI 独立 SDK 候选

`native/comfyui` 直接固定本公开仓的独立 `sdk/aigc` module，正常 Go proxy/sumdb
可解析精确伪版本，不需宿主源码或私有访问。来源、许可、无凭据消费者验证入口
及离线拒绝反证见 [ComfyUI 说明](../native/comfyui/README.md)。
权威实现只维护在 `sdk/aigc`；已发布版本内的 SDK 快照保持原字节。
合并顺序为本仓 SDK/ComfyUI 候选、宿主 SDK 兼容、宿主 ComfyUI 固定候选。
公开候选的固定伪版本可在合并前验证，不打 tag、不自行发布或变更 npm 暂存。

当前 ComfyUI 仍静态链接：适配器实现更新仍需宿主 PR、重编和新宿主版本。
数据/目录包切换不是执行代码切换，后续 process 边界需独立验收。

### APIMart 1.4.1

宿主通过已审核的 `balance` 子命令查询账户积分。宿主只接受对应版本的发行摘要，兼容 1.4.0 原任务查询。用 `pwsh -NoProfile -File scripts/build-apimart.ps1 -Sdk <SDK导出目录> -Out <新目录> -Release` 运行测试和双平台构建。

GPT Image 1.1.6 在原响应总量及单值上限内流式校验并跳过 encrypted_edit_state，不保存编辑密文，不改变图片数量、摘要、用量校验或其他字段上限。

### 渠道计费与模型指南

管理员可按已安装渠道审核并加载[媒体费率与渠道报价](../deploy/media-tariffs.md)，同时核对[模型指南与原始响应诊断](../deploy/agent-media-guides.md)。这些声明保留独立的版本和回滚路径，不修改历史发布包。


### 历史画布和部署兼容数据

宿主和浏览器通过[历史画布兼容包](../native/provider-migration/README.md)读取原节点、连线、模型约束与回执。Go 端使用 `native/provider-migration/projection`，浏览器锁定同一来源的 `@ordiweft/provider-migration` 文件包。宿主只向新建菜单发布已启用、兼容的模型。迁移包不注册模型，不提供凭据，也不执行任务。发行时同时核对两端的 `rules.json`、`nodes.json` 和 `reference_profiles.json`，再验证空目录、插件恢复和旧任务只读回填。

[配音脚本和音色目录](../native/fishspeech/index.ts)随 `@ordiweft/fishspeech` 锁版。模型支持范围、演绎标记、说话人数上限和公开音色筛选项归插件维护。浏览器使用已安装插件的目录，读取旧公开音色的查询与详情接口时保留原字段。调整规则后运行宿主的 `fishScript.test.ts`、`fishSpeech.test.ts` 和 `TestFishVoiceSearchHTTPBoundaries`，测试仅使用本地合成回包。


[离线迁移工具](../native/provider-migration/README.md)独立构建，只对已获准的 JSON 副本预演。该工具不进入宿主进程。宿主目录执行 `node scripts/verify-provider-pair.mjs ../ordiweft-plugins` 对照旧映射、定价、账号、诊断和指南。部署方审核 `native/receipt-rules/legacy-targets.json` 中的历史包标识和凭据来源，环境变量名不得被上传包改写。凭据值不属于源文件。修改既有记录的解释需要保留旧制品并验证旧任务、权限和结算。

native/deployment 提供受信任的只读查询、登录策略、音色、文档及命令注册。history 和 script 仅提供历史协议和提示规则。增加读取器时同时核对发行摘要、原账号与原回执，禁止把未知状态转换成重发。provider-migration 0.1.5 显式列出可启用分层图片编辑的旧模型。新增模型需在插件仓审核，不能仅凭同名字段自动继承。

### 创作界面与旧发行适配

宿主只从确认可用的模型生成创作入口。安装状态、管理面板和历史名称不能作为可执行的证明。动态目录应只读返回连接状态和当前服务或模型。断开连接时，即使返回缓存行，宿主也不会展示它们。不要通过目录读取刷新令牌或执行生成。

浏览器兼容包 0.1.6 在 `presentation` 中导出 `cameraBooleanField`，按渠道和模型同时匹配旧 TapNow Web 镜头联动。保持既有发行与控制器不变。新模型不得按相同模型名继承其他渠道的联动。宿主锁文件和离线 tarball 须同时更新。

在本仓库根目录运行 `rtk proxy node scripts/registry.mjs check`。从 `native/provider-migration` 使用 `rtk proxy npm pack --offline --ignore-scripts --pack-destination <宿主目录>/web/vendor` 打包新版本。在宿主执行 `node scripts/verify-provider-pair.mjs <插件仓库>`，并在 web 运行 `npx --no-install vitest run src/stores/plugins.test.ts src/stores/generationCatalog.test.ts src/domain/generationLifecycle.test.ts`。这些命令不发布插件。

TapNow MCP 向创作目录和 MCP 工具目录提供服务时检查现有访问令牌的本地有效期。过期或未连接时不返回缓存服务。目录读取不调用发现、换取或刷新令牌。管理面板和旧任务的原始工作流快照仍独立保留。离线复核请在插件仓运行 `rtk proxy go test -C native/tapnow -mod=readonly -count=1 ./...`，并对 `native/tapnow-web`、`native/deployment` 重复执行。宿主使用配对的本地模块代理和独立数据库运行 `ORDIWEFT_TEST_COMFY_FRONTEND=1` 下的 `TestComfyFrontendBatch`，无需配置真实推理服务。

### 授权到期与创作入口

本地账号与控制器通过宿主 SDK 的 `pluginhost.CreationAuthorizationSource` 返回只读状态。该接口只读取现有登录，不执行上游请求或刷新。Codex 使用本地登录的到期声明，无法确认期限时不展示。TapNow MCP 与 Web 复用各自的连接判断，Web 的账号页和模型目录使用相同的到期规则。管理信息、历史工作流、原始身份和任务回执与创作可用性独立。

离线复核时使用与宿主配对的文件代理并设置 `GOWORK=off`。在插件仓执行 `rtk proxy go test -C native/codex-account -mod=readonly -count=1 ./...`，再对 `native/tapnow`、`native/tapnow-web` 和 `native/deployment` 重复执行。在宿主运行 `python scripts/provider-modules.py <插件仓库> <独立代理目录>` 核对 SDK、模块锁与发行归档，运行 `node scripts/verify-provider-pair.mjs <插件仓库>` 检查配对。不覆盖已发布的插件制品。

### GPT Image 网关目录与兼容边界

`native/model-gateway` 以 `ordiweft-examples/gpt-image/1.1.7/source/release.json` 为目录来源，精确校验命名空间及 11 个具体型号。宿主另行校验实际激活版本的映射摘要、权限、凭据和平台定价，管理员审核并单模型切流后才接收网关任务。不能用本地目录版本代替现场发行证据。原插件制品保持不可变。

更新时在该模块执行 `go generate .` 和 `go test ./...`，并从宿主运行配对校验。跨 APIMart 仅限已审查的同款映射及共同字段。保留日期版、latest、蒙版、编辑、输出数量及尺寸限制。没有等价映射时留在原渠道或拒绝，不静默删除参数。迟到回执按原任务和原账号恢复。宿主的 `TestGatewayGPTImageRollbackPending` 使用合成执行描述验证暂停、回退、改价与重复回填，未访问真实供应商。

## 网关五包的人工发行

仅适用于 `ordiweft-examples/gpt-image` 1.1.7，以及 `ordiweft-migrations` 下的 `jimeng`、`volcengine-ark`、`minimax-design` 和 `minimax-api` 1.0.0。候选不代表已发布。后续版本须重新审查版本、候选和摘要。保留组合包供历史任务恢复。

1. 独立核对审核记录中的包名、版本、ZIP 字节数、SHA-256、releaseDigest 和目标路径。在干净检出运行以下离线检查。每个包使用新的输出目录。摘要从审核记录取得，禁止用刚构建出的摘要自批。
2. 合入后由获准的维护者核对官方仓库 main 提交、npm 包归属、受信发布者和 `npm-release` 环境审批。仅手动选择单包和版本，填入 `reviewed_sha256`，关闭 `reconcile_automatic`。**首次只勾选 `verify_oidc`，保持 `stage_gateway=false`**，仅验证身份。五包同时勾选或都不勾选会在打包前失败。每个版本必须在 `repository.json` 中恰好登记一次，单独执行 registry check 不能证明五包均存在。
3. 取得独立批准后再以 `verify_oidc=false`、`stage_gateway=true` 单包暂存，查原工作流和 npm 回执，完成 npm 人工审批。请求超时、同版本已存在或状态不明时停止，禁止重发。勿把五包加入自动发行请求。
4. 版本公开后才可运行下方目录提案命令。它回读精确版本，校验 tarball 来源、SHA-512、文件清单、包元数据及 ZIP，独占创建完整目录提案文件。基于最新正式目录逐包递增修订，核对只增加目标条目。每次审完一份并更新基线再生成下一份，禁止并排生成后相互覆盖。
5. 单独提交目录审核。按原正式签发流程核验签名、受信根、有效期和可回滚旧包。未通过前不得替换正式目录、启用插件或迁移账号。发行后若异常，冻结新增授权，保留原包及原任务证据，按目录撤回流程递增修订，禁止覆盖相同版本。

离线核验示例使用已审核的环境变量和空目录。

```sh
node scripts/registry.mjs check
node --test scripts/npm-auto-release.test.mjs scripts/npm-gateway-review.test.mjs
node scripts/npm-auto-release.mjs check
node scripts/npm-gateway-review.mjs check "$PACKAGE_ID" "$VERSION" "$REVIEWED_SHA256"
go run scripts/npm-pack.go "plugins/$PACKAGE_ID/$VERSION/source" "$TMP/plugin.zip"
node scripts/npm-release.mjs "$PACKAGE_ID" "$VERSION" "$TMP/plugin.zip" "$TMP/npm-plugin"
```

仅在 npm 审批并公开后生成目录提案。

```sh
node scripts/npm-gateway-review.mjs catalog "$PACKAGE_ID" "$VERSION" "$REVIEWED_SHA256" "$TMP/proposed.json"
```

### 离线签发交接

将五个 ZIP、原始 `build-proof.json` 和 `proposal.json` 放在同一受控目录。审批人从独立构建记录核准宿主打包工具摘要、构建证明摘要及两仓完整提交号。在插件仓库生成一份新的未签名申请。

```sh
node scripts/npm-gateway-review-signing.mjs "$DIR" "$TOOL_SHA256" "$BUILD_SHA256" "$HOST_COMMIT" "$PLUGIN_COMMIT" "$NEW_REQUEST"
```

工具核对五包候选与原始证明、完整版本、运行镜像、构建配方、来源、内容、长度及正式目录基线。两仓提交号由调用者提供，签发方须独立核验其与构建记录一致。目录变更后重新生成申请。文件已存在、混入正式状态、缺包、重复、软链接或内容漂移都应停止。交接包须同时绑定宿主、回滚包、签发目标、有效期和审批记录。签发方使用独立受信角色执行并由另一验收人复核。该脚本不读取密钥、不签名、不联网、不修改目录。

### 绑定宿主候选和受保护回滚包

审核目录下放置 `plugins/`（上一步的五包和构建证明）、`unsigned-request.json` 和宿主回滚构建生成的 `proof.json`。审核人从独立记录提供 JSON，`host`、`plugins` 使用完整提交号，`tool`、`build`、`request`、`proof`、`candidate`、`recovery`、`router` 分别使用工具、构建证明、原始申请、回滚证明、候选、回滚和独立入口镜像归档的 SHA-256。`routerSource` 为入口构建的完整宿主提交号。三份归档必须独立，审核输出为 v2。回滚源码基线固定为 `ca52efbe7a9cc23dbca526fa1eb50009672d7129`。另须填写 `repository`（ordiweft-official-npm）、`reviewID` 和 `expiresAt`（含毫秒的 UTC ISO 时间）。

```sh
node scripts/npm-gateway-review-pair.mjs "$DIR" "$CANDIDATE" "$RECOVERY" "$ROUTER" "$PINS" "$NEW_REVIEW"
```

每次交接都重新核对目录基线、五包内容、截止时间和三份归档。还须独立复核入口源码、镜像与演练记录一致，核对前后端分组、撤流及旧入口状态格式兼容性。输出始终待审批，审核单号仅用于关联记录。签发前必须另核保护版镜像确实在回滚归档中、受信构建来源、有效期和两名审核人的独立批准。任何制品、目录或提交变化都要重做。不得将本地自算的摘要视作独立批准。

### APIMart 原任务查单诊断

宿主使用原发行版的只读 status 接口。单次查单超时保留上下文错误类型，供宿主区分读取超时、任务明确失败和整体等待到期。查单错误不含命令输出或凭据，不改变已发布的插件包。

### 百炼 1.4.1 官方音色

受限进程没有宿主的内容目录。宿主用已安装的官方音色目录核对任务的音色、来源和兼容型号，只向适配器交付本次任务的音色。适配器拒绝来自其他供应商或不匹配的音色，托管端继续逐项核对请求体和原始回执。先更新配对的宿主，再切换 1.4.1。仅替换插件无法修复旧宿主未传递官方音色的问题。已处于未确认状态的历史任务禁止自动重新提交。

在离线依赖环境执行 `go test -C native/dashscope -mod=readonly -count=1 ./...`，再用 `scripts/build-bailian-executor.ps1` 生成新目录。以压缩包运行宿主的 `TestBailianExecutableSignedCatalogQueueAndRollback`，用隔离目录提供含 Cherry 的测试音色基线，核验官方音色、克隆、原任务查询及回滚。

### 试听复用与音色容量

更新宿主内的受信适配器和模块锁后，[百炼](../native/dashscope/README.md#音色容量和失效恢复) 的完整执行器使用共享名额检查、受保护的回收和失效复刻。[Fish Audio](../examples/plugin-go/fish-audio/README.md#试听和音色槽位) 将候选试听原文随音频保存在宿主，支持已保存单人音色失效后的零样本合成。[Breeze 在线和本地版](../native/breeze-tts/README.md#复用其他渠道的试听) 使用宿主准备的 PCM WAV 副本。三个渠道都保留原发行包和只读恢复契约，不需要修改既有 npm 包。

在配对的宿主工作树执行以下离线检查，目录按本机工作树调整。

```powershell
rtk proxy python scripts/provider-modules.py ../ordiweft-plugins ../quota-proxy
rtk proxy node scripts/verify-provider-pair.mjs ../ordiweft-plugins
$env:GOPROXY = ([uri](Resolve-Path ../quota-proxy).Path).AbsoluteUri
foreach ($module in 'dashscope','fishaudio','receipt-rules') {
    rtk proxy go -C "../ordiweft-plugins/native/$module" test ./...
}
```

### 同型号的默认参数与回退

网关按统一模型键和明确映射选择渠道。Kling 4.5 Preview 的即梦文生视频与 APIMart 文生视频共享键，样片、转正、首尾帧仍按各自输入条件筛选。手选渠道、禁止付费、超出预算和已受理的任务保留原有约束。

GPT Image 2.6 Flare、Sunburst 的 1K 自动尺寸在两个适配器中使用不同字段。跨渠道时只去掉等价的默认尺寸与关闭的流式、覆盖层开关，保留规划强度。要求特定尺寸、蒙版或流式输出时不得静默降级。Qwen Image 3.5 的纯文本自动尺寸可在百炼和 APIMart 之间转换，编辑时需使用两侧共同支持的明确尺寸。模型键、定价标识、安装包版本和旧任务回执保持原值。发布时将 native/model-gateway 的新版本锁入宿主离线依赖归档。

## 独立 MiniMax ASR

使用 PowerShell 7 无配置启动。在插件仓库用 rtk proxy node scripts/registry.mjs check 检查目录，用 rtk proxy node --test channels/dedicated.test.mjs tests/dedicated-channels.test.mjs scripts/npm-gateway-review.test.mjs 验证分流和审批。用 rtk proxy node scripts/split-asr.mjs <空的临时输出根> 可从冻结的 minimax-api 1.0.0 复现源码，按目录构建流程核对独立 ZIP。minimax-asr 1.0.0 只进入候选清单，npm 上架仍需单独审核和发布回执。保留旧发行字节和历史账号。

生成队列由已签名插件声明和[模型网关默认限额](../native/model-gateway/README.md#生成队列默认限制)共同维护。更新后重建宿主的原生模块锁并验证两端，已发布插件包保持原样。
