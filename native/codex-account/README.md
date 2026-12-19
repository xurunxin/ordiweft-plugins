# Codex 托管账号

默认构建通过插件仓的受信部署入口链接本实现。`ordiweft_core` 不加载原生登录代码。它实现公开的 `pkg/pluginhost.AccountStore`、`AccountController`、`AccountProfileController`，负责设备登录、官方 CLI 私有 stdio、账号文件、刷新和请求头。生图包仍需管理员单独安装并激活。发布包无法声明登录权限、修改 CLI 路径或接收账号令牌。

`codexauth.Options.Flags` 保留现有启动参数。`-codex-managed-login` 默认选择数据目录下的独立账号。`-codex-allow-reuse-login` 仅允许管理员切换到部署者提供的绝对 `-codex-home`，`-codex-reuse-login` 直接选择该账号。已保存的 `codex-profile.json`、原目录和提交时的账号摘要继续生效。更换目录、账号或刷新后身份变化都会拒绝旧任务的新请求。

`AccountBroker` 负责共享图像授权的目录查询、连接筛选和转发协议。宿主实现 `AccountDirectory`，只允许向已配置的目录查询相对路径，提交时携带原授权摘要且不重放请求。每次请求前都重新核对连接、账号与摘要。目录不可用、授权撤销或不支持该授权方式时，不切换到本机账号或同名 API Key。

原管理链接重定向至插件账号页。原 `GET /api/admin/codex` 和登录、切换配置、取消、退出接口仍保留，并和新版管理路由一样核对管理员身份及已激活的受信发行包。

配对工作区中运行以下离线测试。测试使用临时目录、合成令牌和模拟 stdio，跳过需真实 CLI 的测试。

```powershell
go test gitea.nkit.top/xurx/Ordiweft/pkg/channels/codexaccount/... -skip Native -count=1
```

`codexbridge/protocol` 保留上游协议快照、许可证、NOTICE 和校验清单。本模块不能通过导入任意压缩包启用。
