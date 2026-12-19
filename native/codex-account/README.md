# Codex 托管账号

该原生模块只在受信服务端与 Ordiweft 配对编译。它实现公开的 `pkg/pluginhost.AccountStore`、`AccountController`、`AccountProfileController`，负责设备登录、官方 CLI 私有 stdio、账号文件、刷新和请求头。生图包仍需管理员单独安装并激活。发布包无法声明登录权限、修改 CLI 路径或接收账号令牌。

`codexauth.Options.Flags` 保留现有启动参数。`-codex-managed-login` 默认选择数据目录下的独立账号。`-codex-allow-reuse-login` 仅允许管理员切换到部署者提供的绝对 `-codex-home`，`-codex-reuse-login` 直接选择该账号。已保存的 `codex-profile.json`、原目录和提交时的账号摘要继续生效。更换目录、账号或刷新后身份变化都会拒绝旧任务的新请求。

配对工作区中运行以下离线测试。测试使用临时目录、合成令牌和模拟 stdio，跳过需真实 CLI 的测试。

```powershell
go test -tags ordiweft_sdk gitea.nkit.top/xurx/Ordiweft/pkg/channels/codexaccount/... -skip Native -count=1
```

`codexbridge/protocol` 保留上游协议快照、许可证、NOTICE 和校验清单。本模块不能通过导入任意压缩包启用。
