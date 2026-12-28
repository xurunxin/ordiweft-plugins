# 独立生成渠道 1.0.0

插件发行包与对应的运行服务分别安装。安装插件不会启动进程、登录账号或迁移旧日志。每个服务只接收自己的物理路线，账号和渠道切换由织序统一网关决定。

| provider | Node 24 入口 | 物理路线 | 连接用途 |
| --- | --- | --- | --- |
| jimeng | [即梦](jimeng-channel/README.md) | cli | 本实例的订阅账号和团队 |
| volcengine-ark | [火山方舟](volcengine-ark-channel/README.md) | api | ark-api |
| minimax-design | [MiniMax Design](minimax-design-channel/README.md) | subscription | 本实例的订阅账号和空间 |
| minimax-api | [MiniMax API](minimax-api-channel/README.md) | api | minimax-image-audio、minimax-video 分别授权 |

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

## 隔离、恢复与切换

- 新实例不接管非空的旧组合日志。每个状态目录受 SQLite 写锁和 `channel-provider.json` 保护。恢复时核对原发布目标、路线和账号。Design 可写令牌旁另有 SQLite 写锁，防止不同日志并行续写同一凭据。预留足够磁盘空间，勿手工删除标记、回执或锁文件。
- 保留旧组合服务、安装记录、账号、令牌和原日志用于旧任务。确认旧普通生成已在宿主关闭后，可在升级后的组合服务配置文件设置 `compatibilityOnly` 为 `true`，经排空和备份后重启。兼容模式拒绝普通新任务，只允许重新读取已落盘的原命令和依赖原任务、账号及路线的操作。未设置时保留原行为。旧版已发布程序不识别该配置，应另由宿主限制入口。
- 新旧服务不可共享可写目录、登录缓存或可续期的令牌文件。在旧账号仍有未决任务时保持其原服务。新环境完成独立授权前不切流。同一额度由宿主的共享额度组约束。回滚先停新增分配，保留两套日志和各自的查询入口，按原安装、原任务和原账号归属核实结果。
- 部署前在仓库根目录运行 `node --test channels/dedicated.test.mjs deploy/channel-manager/manager.test.mjs`。测试包含本地进程和合成驱动，读取四个 1.0.0 清单验证协商，不执行发行包。真实供应商登录、身份、价格、额度、产物和真实 CLI 隔离仍需另行核验。
