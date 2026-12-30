# 火山方舟 专用渠道 1.0.0

按[独立渠道说明](../dedicated.md)为本进程配置独立的 `ORDIWEFT_CHANNEL_TOKEN`、服务账号和私有空目录。在仓库根目录运行 `node channels/volcengine-ark-channel/main.mjs /srv/ordiweft/volcengine-ark.json`。

```json
{
  "stateRoot": "/srv/ordiweft/volcengine-ark",
  "port": 31012,
  "options": {
    "models": [
      "doubao-seedream-5-5-261028"
    ]
  }
}
```

通过环境变量 `ARK_API_KEY` 注入方舟凭据。按已审核的上游型号维护 models。只有需要方舟审核时配置 options.assets 的 project、realGroupId、validDays 和 capacity，并注入 `VOLCENGINE_ACCESS_KEY_ID`、`VOLCENGINE_SECRET_ACCESS_KEY`。若另行授权 Seed Audio 1.0，明确启用 options.seedAudio 并注入 `VOLCENGINE_SPEECH_API_KEY`。该功能同时要求原 ark-api 授权和独立语音密钥，不使用即梦登录。

只允许协商本目标 `channel.provider-volcengine-ark@1`。禁止自动切换和接管旧组合日志。保留共享服务的 [LICENSE](../LICENSE) 与 [NOTICE](../NOTICE)。
