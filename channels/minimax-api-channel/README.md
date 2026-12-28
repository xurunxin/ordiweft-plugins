# MiniMax 官方 API 专用渠道 1.0.0

按[独立渠道说明](../dedicated.md)为本进程配置独立的 `ORDIWEFT_CHANNEL_TOKEN`、服务账号和私有空目录。在仓库根目录运行 `node channels/minimax-api-channel/main.mjs /srv/ordiweft/minimax-api.json`。

```json
{
  "stateRoot": "/srv/ordiweft/minimax-api",
  "port": 31014,
  "options": {
    "regenerationSource": "base_video"
  }
}
```

从环境变量 `MINIMAX_IMAGE_AUDIO_API_KEY` 和 `MINIMAX_VIDEO_API_KEY` 分别读取图音与视频连接，可仅提供一项。每项按用途独立登记和授权，缺项禁止借用另一项。regenerationSource 可选 base_video 或 task_id，仅限可核验的原 API 草稿、账号和对应原产物。无需 Design 登录或订阅令牌。

只允许协商本目标 `channel.provider-minimax-api@1`。禁止自动切换和接管旧组合日志。保留共享服务的 [LICENSE](../LICENSE) 与 [NOTICE](../NOTICE)。
