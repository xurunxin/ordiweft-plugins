# TapNow Web

支持宿主在渠道切换后单独按平台价收取织序积分。控制器仍按 tapies 报价和核对上游成本。宿主通过 `AdmissionRequest.WalletPoints` 表明会独立冻结渠道费用，在队列元数据中提供 `walletMaxCost` 及 `walletScope`。执行使用原始钱包身份 JSON 的 SHA-256 摘要核对用户和组织，在创建远端节点之前验证上限。该上限只能收紧既有 Agent 或 MCP 的授权。旧任务沿用原协议。

本目录维护 TapNow Web 的网页目录、模式与参数转换、账号刷新、报价、生成票据及回读逻辑。受信构建通过 `native/deployment` 链接 `NewDeployment`。新安装由管理员安装 `sdk-controller-v1` 描述包后启用，旧版 `tapnow-host-v1` 包和回执保留原始摘要。宿主管理 Web 账号、费用、用户权限、队列与资产写入。既有节点和远端票据继续使用原渠道标识 `tapnow-web`。

在 Ordiweft 的宿主链接模块中运行 `go test gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnowweb ./internal/httpapi` 和 `npm --prefix native/tapnow-web test`。使用合成账号与 API；真实生成需要单独授权。
