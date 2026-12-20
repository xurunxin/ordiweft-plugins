# TapNow MCP

本目录维护 TapNow MCP 协议、工具发现、OAuth 及提交回执逻辑。受信构建通过 `native/deployment` 链接 `NewDeployment`。新安装由管理员安装 `sdk-controller-v1` 描述包后启用，旧版 `tapnow-host-v1` 包和回执保留原始摘要。宿主管理账号、费用、用户权限、队列与资产写入。工具 schema 由当前 MCP 连接发现。

在 Ordiweft 的宿主链接模块中运行 `go test gitea.nkit.top/xurx/Ordiweft/pkg/channels/tapnow ./internal/httpapi`。接管验收使用合成供应商；真实生成需要单独授权。
