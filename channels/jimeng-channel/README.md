# 即梦 CLI 专用渠道 1.0.0

按[独立渠道说明](../dedicated.md)为本进程配置独立的 `ORDIWEFT_CHANNEL_TOKEN`、服务账号和私有空目录。在仓库根目录运行 `node channels/jimeng-channel/main.mjs /srv/ordiweft/jimeng.json`。

```json
{
  "stateRoot": "/srv/ordiweft/jimeng",
  "port": 31011,
  "options": {
    "teamId": "0",
    "executable": "/opt/jimeng/jimeng",
    "digest": "REPLACE_WITH_REVIEWED_SHA256",
    "runtimeDigests": {},
    "isolatedHomeVerified": true
  }
}
```

必须使用完整的即梦 CLI 安装，固定程序摘要并建议同时固定运行时文件摘要。先验证登录态确实随独立 HOME、用户配置和临时目录隔离，再设置 isolatedHomeVerified。若系统凭据库共享登录态，使用独立系统用户或容器。启动后通过原设备授权流程登录并核实团队。无需方舟环境变量。

只允许协商本目标 `channel.provider-jimeng@1`。禁止自动切换和接管旧组合日志。保留共享服务的 [LICENSE](../LICENSE) 与 [NOTICE](../NOTICE)。
