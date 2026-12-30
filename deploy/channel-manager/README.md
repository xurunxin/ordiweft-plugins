# 独立渠道与托管实例

启动、权限、回执和排空流程见[管理服务说明](../../docs/channel-manager.md)。[独立渠道说明](../../channels/dedicated.md)列出服务端协议、账户头及旧日志保留方式。

新订阅模板使用 `provider`，可选 `jimeng` 或 `minimax-design`。原 `channel` 字段仍指向旧组合协议。两个字段互斥。新模板要使用新名称、新实例编号、独立端口与独立凭据。管理器会核对协商目标，阻止把旧模板或旧日志改成新目标。

```json
{
  "stateRoot": "/srv/ordiweft/manager",
  "port": 31000,
  "templates": [
    {
      "name": "design-a",
      "mode": "managed",
      "provider": "minimax-design",
      "port": 31011,
      "bearerFile": "/srv/secrets/design-a.bearer",
      "options": { "userID": "REPLACE_WITH_DESIGN_ACCOUNT_ID" }
    },
    {
      "name": "jimeng-existing",
      "mode": "external",
      "provider": "jimeng",
      "port": 31012,
      "bearerFile": "/srv/secrets/jimeng-existing.bearer"
    }
  ]
}
```

即梦托管时将 `mode` 改为 `managed`，按[即梦说明](../../channels/jimeng-channel/README.md)填写 `options`。外接模板不接受 `options`、启动参数或凭据变更。管理器只探测回环目标的能力与账号，不接管外部进程。外接解除登记不撤销宿主权限，须另在宿主处理。

历史托管模板保持 `channel`。停止旧普通生成并排空后，可在旧托管模板顶层启用 `compatibilityOnly`，经维护重启后保留原回执处理。外接或新模板不接受该选项。不要删除原日志、直接改写模板身份或因提交状态未明而自动重发。
