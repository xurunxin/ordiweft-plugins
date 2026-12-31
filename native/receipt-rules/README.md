# 旧回执规则

默认构建、核心构建与[配套构建](../controllers.md)读取同一份受审规则。此模块只提供静态数据和精确匹配，不访问账号、任务、网络或数据库。普通插件上传和用户配置不能更改这些规则。

| 文件 | 用途 |
| --- | --- |
| [account](account)、[controllers](controllers) | 旧账号键、身份别名、历史控制器配置和包权限 |
| [transport](transport)、[search](search) | 获准的渠道传输策略、搜索消息和回执解析 |
| [imageformats](imageformats)、[mediahistory](mediahistory) | 图片预设、蒙版、旧预览与视频草稿 |
| [agentpolicy](agentpolicy)、[workflows](workflows) | 旧模型能力、视频引用、历史工具目录及工作流标识 |
| [rules.json](rules.json) 与 [legacy-response-diagnostics.json](legacy-response-diagnostics.json) | 历史回执格式、错误码、诊断与原拒绝证据 |
| [legacy-targets.json](legacy-targets.json) 与 [channel-accounts.json](channel-accounts.json) | 保留原包标识、凭据来源和旧包账号提示 |
| [audit.go](audit.go) | 历史 API 成本回填、媒体计量保留字段与受理错误码 |
| [legacy-accounting.json](legacy-accounting.json) 与 [media-tariffs.json](media-tariffs.json) | 缺少计费字段的旧快照与升级时的默认费率 |
| [media.json](media.json) 与 [agent_media.go](agent_media.go) | 素材约束、视频引用模式和模型输入权限上限 |
| [agent-media-guides.json](agent-media-guides.json) 与 [visual_guides.go](visual_guides.go) | 未单独指定路由时的模型指南、视觉建议和专属路由约束 |
| [voice_receipt.go](voice_receipt.go) | 原语音任务失败回执判读和旧版目录路径 |

升级前保留上一版本的模块与已审核的外部费率文件。若部署脚本直接引用旧版 `deploy/*.json`，将源路径更新为本目录中的同名文件，保持实际部署路径和内容摘要。已有显式费率与技能路由配置继续优先。历史浏览器回执的只读展示规则位于 [feedback.ts](../provider-migration/feedback.ts)。

宿主核对任务、所有者、原发布、效果记录、协商能力、请求和响应摘要以及原始回执。显示诊断本身不能取消任务、释放预算或证明没有扣款。没有充分依据时保留待核实。更换规则前核对历史释放条件，禁止按名称模糊匹配。

在宿主执行 `node scripts/verify-provider-pair.mjs ../ordiweft-plugins`。在合成 PostgreSQL 配对工作区运行 `go test -v -count=1 ./internal/store -run "ConfirmChannelOriginalRejection|TransportDiagnosis|UnconfirmedChannelReceipts|ReviewedReceipt"`，确认没有因缺少数据库而跳过。

## 媒体输入和预算

`media.json` 按原始渠道及模型精确匹配公开素材地址、视频输入时长、预估方式和人民币预算额外要求的供应商积分证明。它随受信模块一起审核、编译。上传的插件包不能修改这些权限。增加公开地址范围需要独立审核素材授权、传输和最终请求。宿主仍负责原始素材的访问控制、时长测量、价格核对和最终结算。

## 独立生成渠道

`jimeng` 和 `minimax-design` 仅接受对应订阅账号。`volcengine-ark` 只接受 `ark-api`，`minimax-api` 依生成能力区分 `minimax-video` 与 `minimax-image-audio`。独立转写插件 minimax-asr 只接受同名用途并绑定语音转写。五个包分别协商 `channel.provider-<提供方标识>`，没有包内跨渠道回退。仅原发布包和账号可查询旧任务，新包不能继承旧任务的授权或凭据。

[channel_tariffs.go](channel_tariffs.go) 按已审核的模型清单从内置费率表派生初始计价记录，保留原单位，只有订阅渠道继承积分计价。新增映射、别名以及运营方提供的外部费率文件都不会自动获得对应价格。升级时需逐项核对计价来源，缺价时不应自动选用该渠道。
