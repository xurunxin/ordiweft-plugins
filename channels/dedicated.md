# 独立生成渠道 1.0.0

插件发行包与对应的运行服务分别安装。安装插件不会启动进程、登录账号或迁移旧日志。每个服务只接收自己的物理路线，账号和渠道切换由织序统一网关决定。

| provider | Node 24 入口 | 物理路线 | 连接用途 |
| --- | --- | --- | --- |
| jimeng | [即梦](jimeng-channel/README.md) | cli | 本实例的订阅账号和团队 |
| volcengine-ark | [火山方舟](volcengine-ark-channel/README.md) | api | ark-api |
| minimax-design | [MiniMax Design](minimax-design-channel/README.md) | subscription | 本实例的订阅账号和空间 |
| minimax-api | [MiniMax API](minimax-api-channel/README.md) | api | minimax-image-audio、minimax-video 分别授权 |
| minimax-asr | [MiniMax ASR](minimax-asr-channel/README.md) | api | minimax-asr，仅管理员转写 |

## 启动与授权

保留当前仓库的 `channels/` 相对路径，使用 Node.js 24.20.0。单独运行时向对应系统服务注入独立环境变量 `ORDIWEFT_CHANNEL_TOKEN`，至少 32 个无空格可见 ASCII 字符。每个实例使用独立随机值。只注入该实例需要的供应商凭据，禁止复用管理令牌。执行对应说明中的命令，成功后读取本机回环地址并登记连接，再经宿主核对账号、用途、模型授权和额度组。请求和日志中不得展示供应商原始密钥。

配置采用私有 JSON 文件。顶层仅允许 `stateRoot`、`port`、`options`，订阅实例另可设置 `concurrency` 初始化并发。状态目录使用独占、空白、无链接的绝对路径。限制 Unix 目录权限为 0700、令牌权限为 0600，Windows 使用专用账号和 ACL。端口仅在 127.0.0.1 上监听。未指定端口时临时分配，长期连接应使用固定端口。

订阅实例也可由[受限管理器](../deploy/channel-manager/README.md)托管或外接。后台只选择已审模板。官方 API 通过部署方直接启动并在宿主注册，不需要浏览器登录或订阅目录。

## 协议

1. 发送 Bearer 鉴权的 `GET /v1/capabilities`。验证版本、清单要求的全部能力和唯一的 `channel.provider-<provider>@1`。后续请求同时携带 `X-Ordiweft-Channel-Protocol: 1` 和 `X-Ordiweft-Channel-Profile`。各服务 profile 不可互用。
2. 订阅身份从 `GET /v1/settings` 取得，官方凭据用途从 `GET /v1/api-connections` 取得。通过 `PUT /v1/settings` 调整并发，订阅仅传 `revision` 和 `concurrency`，官方仅传 `revision` 和 `apiConcurrency`。不支持内部切换开关。
3. 生成和报价使用原任务请求格式，`channel` 必须明确指定上表的物理路线，`model` 使用具体版本。请求头 `X-Ordiweft-Job` 必须等于请求中的 `jobId`。订阅请求携带 `X-Ordiweft-Subscription-Connection` 的连接标识。官方请求携带 `X-Ordiweft-API-Connection`，值为用途、冒号和连接标识。不能同时传两个账号头。
4. 统一网关预检调用 `POST /v1/quotes`，另传 `X-Ordiweft-Gateway-Admission: 1`。响应保留 `route`、`known`、`observedAt`、可确认的费用和过期时间，`gatewayAdmission` 提供 `ready`、`capacity`、`balance`、`unavailable` 或 `unknown`，以及可核的并发和重试时点。预检不创建任务。账户范围以协商目标和本次已验证的授权头为准。API 并发可用不能证明账户余额充足。
5. 提交使用 `POST /v1/tasks`，移除预检头。渠道先持久化意图。按 `GET /v1/tasks/<jobId>` 查询原任务，MiniMax 可另外查询 `/v1/status/<jobId>`。原任务、成片校验和音频读取需要原账号授权与匹配的任务号。成片校验还须提供原调用者 `X-Ordiweft-Actor`。发生超时、结果未知或任务号与错误并存时，仅按原记录核验，禁止重发。账号不符则恢复原连接。
6. 登录、余额、凭据更新、审核、成片或媒体接口仅按声明能力开放。即梦素材审核只接受 CLI 路线，方舟审核只接受 API 路线。MiniMax 音色归属使用对应独立 provider 和原账户，兼容型号不含旧自动后缀。

## 允许网关重选的未受理证明

新版独立服务在实际能力公告中额外提供 `channel.gateway-rejection@1`。原安装包的最低要求不变。缺少这个能力、当前授权不匹配或原任务没有完整证明时，宿主不得因错误码单独重发。升级前已落盘的拒绝记录不会在重启后补发证明。

首次提交返回 HTTP 202 和 `prepared`，表示原意图已落盘。此时的 `not_submitted` 没有重选效力。宿主通过原任务的查询操作读取 HTTP 200 终态，即梦和方舟用 `/v1/tasks/<jobId>`，MiniMax 用 `/v1/status/<jobId>`。遇到明确拒绝时，服务将证明与终态写入同一条记录。读取原结果或幂等复查相同命令时，返回相同证明。以下示例中的摘要仅用于说明字段格式。

```json
{
  "id": "fixture-42",
  "state": "rejected",
  "route": "subscription",
  "submission": "not_submitted",
  "errorCode": "subscription_credits",
  "media": [],
  "gatewayRejection": {
    "version": 1,
    "provider": "minimax-design",
    "stage": "preflight",
    "reason": "balance",
    "grantDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  }
}
```

`grantDigest` 为原账号请求头完整值的 UTF-8 字节经 SHA-256 计算的小写十六进制摘要。官方渠道包含用途前缀和分隔冒号。宿主须核对实际公告、原任务、原连接、账号、路由、响应摘要和账本。重选前还要复查取消状态、最高费用和管理策略。

| 服务 | 阶段 | 容量不足 `capacity` | 余额不足 `balance` |
| --- | --- | --- | --- |
| jimeng | preflight | `cli_capacity` | `cli_credits` |
| volcengine-ark | preflight | `api_capacity` | — |
| volcengine-ark | provider | — | `ark_payment_required` |
| minimax-design | preflight | `subscription_capacity` | `subscription_credits` |
| minimax-design | provider | `concurrency_limit` | `insufficient_balance` |
| minimax-api | preflight | `api_capacity`、`api_rate_capacity` | — |
| minimax-api | provider | `official_concurrency_limited`、`official_rate_limited` | `official_insufficient_balance` |

`preflight` 仅涵盖服务本地在提交生成前确认的额度、并发和限速窗口。供应商明确拒绝时，`provider` 仅接受方舟的 `AccountOverdueError`、Design 的余额或并发结构化错误、MiniMax API 的 1008、1045 或 1002 结构化代码，并校验对应 HTTP 状态和响应形状。单独的 HTTP 429、日志文字、同名异常、重复 JSON 键、冲突错误码、上游任务或用量、已产生歌词等先行操作均不提供证明。响应头包含操作地址、上游任务号、用量、扣费信息或重复的请求标识时，即使正文是余额或并发拒绝，也不能据此重发。仅用于诊断的拒绝跟踪号留在本地。

MiniMax Design 查余额、预估费用或查并发时，响应中如有重复字段或同时返回错误，准入结果为未知。MiniMax API 专用渠道遇到本地限速窗口时直接报告容量不足，交由宿主排队或调度。单独的 HTTP 429 保持未决状态。旧组合渠道遇到已确认的限速拒绝时，只有等待结束仍在截止时间内才允许原命令重试。

超时、断连或传输取消后按原任务核查。取消任务本身由宿主处理，渠道不会因取消自动改投其他账号。私有音色、草稿和原任务续作保留原绑定。

## 隔离、恢复与切换

- 新实例不接管非空的旧组合日志。每个状态目录受 SQLite 写锁和 `channel-provider.json` 保护。恢复时核对原发布目标、路线和账号。Design 可写令牌旁另有 SQLite 写锁，防止不同日志并行续写同一凭据。预留足够磁盘空间，勿手工删除标记、回执或锁文件。
- 保留旧组合服务、安装记录、账号、令牌和原日志用于旧任务。确认旧普通生成已在宿主关闭后，可在升级后的组合服务配置文件设置 `compatibilityOnly` 为 `true`，经排空和备份后重启。兼容模式拒绝普通新任务，只允许重新读取已落盘的原命令和依赖原任务、账号及路线的操作。未设置时保留原行为。旧版已发布程序不识别该配置，应另由宿主限制入口。
- 新旧服务不可共享可写目录、登录缓存或可续期的令牌文件。在旧账号仍有未决任务时保持其原服务。新环境完成独立授权前不切流。同一额度由宿主的共享额度组约束。回滚先停新增分配，保留两套日志和各自的查询入口，按原安装、原任务和原账号归属核实结果。
- 部署前在仓库根目录运行 `node --test channels/dedicated.test.mjs deploy/channel-manager/manager.test.mjs`。测试包含本地进程和合成驱动，读取四个 1.0.0 清单验证协商，不执行发行包。真实供应商登录、身份、价格、额度、产物和真实 CLI 隔离仍需另行核验。

## 独立登录和密钥设置

即梦通过本实例的隔离系统身份完成设备登录，MiniMax Design 核对预登记的用户与空间后才保存凭据。用各自的订阅信息核实登录状态，余额读失败时保留上一次观察时间。后台可为独立 API 服务的空用途设置密钥。服务只在回环地址接受持有实例令牌并完成协议协商的宿主，密钥写入独占状态目录，响应只含用途和账号摘要。设置后仍需登记连接并明确授权模型。更换账号时另开实例，保留旧目录、账号和原任务查询路径。已配置的环境变量或已有文件不会被覆盖。

服务重启前核对任务和存储，避免双写同一个目录。重启后核对协议、账号摘要、活动任务和原回执。MiniMax API 派发后状态不明时只记录分类、HTTP 状态和数字错误码。禁止从诊断推断未受理或自动重发。
