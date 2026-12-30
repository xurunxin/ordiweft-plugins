# MiniMax 渠道服务

## 0.4.15 统一网关预检

协商 `channel.gateway-admission@1` 后，使用现有 Bearer、协议、profile 和任务头调用 `POST /v1/quotes`，增加 `X-Ordiweft-Gateway-Admission: 1`。显式指定 `channel: "subscription"` 或 `"api"`，或传 `auto` 并用订阅连接头或 API 连接头锁定单一账号。授权冲突返回 409，未锁定、带原草稿或将预检头用于提交均拒绝。不加该头时维持原报价语义。

返回的 `gatewayAdmission.state` 可为 `ready`（通过当前检查）、`capacity`（满载或冷却）、`balance`（已确认积分不足）、`unavailable`（不支持或登录失效）、`unknown`（本次无法确认）。可选 `active` 和 `limit` 对应账号和模型中剩余名额更少的一项。Design 模型占用取本地和服务端用量的较大值，余额扣除本地待确认的预留。官方视频 API 冷却时另给出 `retryAt`（Unix 毫秒），查询不消耗视频请求名额。

满载和积分不足时保留已有有效估价。接单状态与价格独立，`known: false` 不能当作零价，分钟单价不等于总价。官方 API 不据此证明余额充足。预检不占位或提交，实际执行需去掉预检头并固定同一账号与渠道。即使开启本地自动回退，固定的 Design 请求也不会在配额拒绝后再投官方 API。已提交或结果未确认的请求只查询原任务。

Design 的余额、并发拒绝和官方视频接口的限流响应都须先核对原回执。已识别的任务编号沿用原任务。拒绝响应中若同时出现其他位置的任务编号、产物、相互冲突的错误码或请求号，渠道将结果记为 `unknown`，禁止自动重试或转投其他账号。连接中断、超时和缺少回执同样待核实。

## 渠道兼容性

0.4.14 支持 MiniMax Design 订阅令牌自动续期与在线更新。渠道按桌面端 4.0.24 的 `POST https://hailuoai.com/v1/api/user/renewal` 协议，在剩余有效期不超过 7 天时自动续期并原子写回 `subscriptionTokenFile`；续期失败保留旧令牌，不覆盖文件。过期令牌在预检和提交前返回 `subscription_login_expired`，不会误报为上游拒绝或产生未提交结果。连接标识持久化在状态目录 `subscription-identity.json`：同一 Design 账号、`subscriptionUserID` 与 `subscriptionGroupID` 内续期或更换令牌保持原连接标识，已登记的连接与模型授权继续有效；更换账号或空间才改变标识。新增能力 `channel.subscription-credential`：`PUT /v1/subscription-credential`（Bearer 渠道令牌和协商请求头，请求体 `{"token":"..."}`）在校验令牌未过期、账号一致且只读查询余额成功后，原子更新令牌文件并切换内存凭据，无需重启渠道。手动替换同账号令牌文件也会在轮询周期内生效。

0.4.13 将 Design 订阅 HTTP 451 中明确的图片或提示词拒绝原因映射为固定错误码。只有已知完整响应的精确摘要可补充旧回执。缺少或冲突的证据只报告订阅拒绝。费用仍待核实，不回退、不重发，不接入预审。

0.4.12 默认使用 Design 4.0.24。显式配置优先，旧配置需同步更新 subscriptionClientVersion。完成认证与协议协商后调用 GET /v1/wan-catalog，核对 clientVersion 和各模型的 available。该检查与生成预检共用匹配逻辑，只读取一次订阅目录，不估价或提交。目录请求失败或重复匹配时先排查身份和目录，不能据此判定模型下架。

订阅可用性取决于账号和客户端版本。核对 /api/v1/models/config 时使用生产驱动的 version_code（缺省 4.0.24）和同一组身份。按 videoModels 的 id 与 backend 逐项核对。目录缺少 happywan 或 happywan-prime 时分别关闭对应模型，保留仍可用的 wan3.0-video 和 wan3.0-video-prime，不做跨模型替换。

0.4.11 支持 HappyWan 和 HappyWan Prime。编辑时按最长参考视频估算输出秒数，提交时使用 -1 继承时长。参考视频时长另按原始毫秒数组传递。生成和查询沿用 Wan 3.0 的接口，按模型 ID 区分。

## MiniMax Design 登录与续期

在管理后台 MiniMax 的「账号与渠道」查看登录方式。有「重新授权」时使用部署方配置的入口。使用文件凭据时，由账号所有者登录 MiniMax Design 并确认工作空间，管理员通过渠道的 `PUT /v1/subscription-credential` 在线更新令牌（需先核对账号和空间），或由管理员更新 `subscriptionTokenFile` 指向的令牌文件。渠道运行时会轮询同账号的令牌文件变动并自动采用，无需重启；跨账号更换仍需重启渠道并按新连接登记。仅在桌面客户端重新登录不会自动更新令牌文件。首次升级到 0.4.14 时，旧令牌按原派生公式保留当前连接标识，之后同账号续期保持该标识。

点击「连接已有登录态」，确认账号和空间后保存。同账号更换 Design 令牌不再改变连接标识；更换账号或空间才会改变，需要登记新连接并重新分配授权。通过「查询订阅积分」确认最新余额，缓存余额无法证明授权有效。

官方 H3 返回任务失败时，渠道保留原有的 `original_task_failed` 状态。可识别的数字错误码见 `metadata.failure.providerCode`。参考素材下载失败时，另记录素材类型 `referenceKind`、上游请求中的位置 `contentIndex` 和 `httpStatus`。例如 `2013` 与 `audio`、`401` 表示供应商读取参考音频被拒绝。排查时比较链接有效期和实际接收时间。失败回执不代表免计费，不能自动重发。渠道不保存供应商的原始报错文本。

使用 Node 24，复制 `config.example.json` 到仓库外，设置独立的绝对状态目录、端口和服务令牌 `ORDIWEFT_MINIMAX_CHANNEL_TOKEN`。从仓库根运行 `node channels/minimax-channel/main.mjs /path/to/config.json`。订阅由账号所有者提供有效令牌文件和用户 ID。官方 API 凭据从 `MINIMAX_IMAGE_AUDIO_API_KEY` 和 `MINIMAX_VIDEO_API_KEY` 读取。

部署目录需要包含同级的 `../subscription-settings.mjs`。更新时沿用原状态目录，原任务按持久回执查询。运行 `node --test channels/minimax-channel/*.test.mjs` 验证合成渠道。

0.4.10 的任务日志只记录请求摘要、查询所需的模型和账号信息、状态以及提供方回执。不持久化常规生成的提示词、参考素材或重复的运行状态。原任务恢复所需的内联音频结果、转写原响应和仍在有效期内的再生草稿按需读取，独立于任务日志。再生草稿内容七天后清理。

升级前停止旧渠道并备份状态目录。首次启动会校验旧 `journal.sqlite` 的哈希链，逐个任务迁移到 `journal-compact.sqlite`，保留每个任务的原请求摘要、最后状态和原回执。迁移完成后才开放端口，失败时继续保留原数据库。验证任务数和原回执后，将旧数据库移出运行目录并归档。从新版开始有新写入后，直接启动 0.4.9 会忽略新版状态，不能用于原地回滚。

0.4.9 在提交与只读报价时核对 Design 订阅目录。自动模式遇到目录明确缺少该模型时，只有官方 API 驱动支持当前请求才走 API。显式订阅仍报告模型不可用。目录读取失败时保留失败原因，积分和并发不足仍由原自动回退开关控制。

官方 H3 视频使用 `MINIMAX_VIDEO_API_KEY`。同一渠道进程内，创建、再生和状态查询共用 300 请求/分钟的窗口，最多保留 30 条在途视频。运行中的视频每 10 秒至多查询一次。官方明确按请求频率拒绝时，按 `Retry-After` 等待，最多在原作业内补试一次。渠道保留响应状态、错误码和可用的请求 ID、限额响应头，用于核对实际生效的上游额度。

官方错误码 `2056` 表示 M Plan 当前时段的资源额度已用尽。渠道报告 `official_plan_usage_limit`，保留原拒绝回执，等待额度恢复或管理员核对 H3 凭据对应的计费方式。此错误不会触发即时补试或切换渠道。


### 管理端账号显示

新版本可按[渠道账号展示声明](../../docs/official-plugin-builds.md#渠道账号展示声明)将[本渠道样例](../../native/receipt-rules/channel-accounts.json)中的 `minimax` 对象写入 `release.json` 顶层 `channelAccounts`。只填写用途和显示文字，凭据继续保存在渠道侧。
