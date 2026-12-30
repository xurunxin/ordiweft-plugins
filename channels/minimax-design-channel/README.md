# MiniMax Design 专用渠道 1.0.0

按[独立渠道说明](../dedicated.md)为本进程配置独立的 `ORDIWEFT_CHANNEL_TOKEN`、服务账号和私有空目录。在仓库根目录运行 `node channels/minimax-design-channel/main.mjs /srv/ordiweft/minimax-design.json`。

```json
{
  "stateRoot": "/srv/ordiweft/minimax-design",
  "port": 31013,
  "options": {
    "userID": "REPLACE_WITH_DESIGN_ACCOUNT_ID",
    "clientVersion": "4.0.24"
  }
}
```

userID 与 Design 登录身份一致。空间可用 groupID 固定。省略 tokenFile 时首次登录使用受保护的凭据更新接口，服务将令牌保存在私有状态目录中。若指定已有订阅令牌文件，请使用独立绝对路径并允许服务在同目录完成原子更新和获取写锁。自动续期与登录核验可能访问真实供应商。无需官方 API 密钥。

只允许协商本目标 `channel.provider-minimax-design@1`。禁止自动切换和接管旧组合日志。保留共享服务的 [LICENSE](../LICENSE) 与 [NOTICE](../NOTICE)。
