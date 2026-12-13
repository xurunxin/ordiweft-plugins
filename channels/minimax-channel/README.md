# MiniMax 渠道服务

官方 H3 返回任务失败时，渠道保留原有的 `original_task_failed` 状态。可识别的数字错误码见 `metadata.failure.providerCode`。参考素材下载失败时，另记录素材类型 `referenceKind`、上游请求中的位置 `contentIndex` 和 `httpStatus`。例如 `2013` 与 `audio`、`401` 表示供应商读取参考音频被拒绝。排查时比较链接有效期和实际接收时间。失败回执不代表免计费，不能自动重发。渠道不保存供应商的原始报错文本。

使用 Node 24，复制 `config.example.json` 到仓库外，设置独立的绝对状态目录、端口和服务令牌 `ORDIWEFT_MINIMAX_CHANNEL_TOKEN`。从仓库根运行 `node channels/minimax-channel/main.mjs /path/to/config.json`。订阅由账号所有者提供有效令牌文件和用户 ID。官方 API 凭据从 `MINIMAX_IMAGE_AUDIO_API_KEY` 和 `MINIMAX_VIDEO_API_KEY` 读取。

部署目录需要包含同级的 `../subscription-settings.mjs`。更新时沿用原状态目录，原任务按持久回执查询。运行 `node --test channels/minimax-channel/*.test.mjs` 验证合成渠道。

0.4.10 的任务日志只记录请求摘要、查询所需的模型和账号信息、状态以及提供方回执。不持久化常规生成的提示词、参考素材或重复的运行状态。原任务恢复所需的内联音频结果、转写原响应和仍在有效期内的再生草稿按需读取，独立于任务日志。再生草稿内容七天后清理。

升级前停止旧渠道并备份状态目录。首次启动会校验旧 `journal.sqlite` 的哈希链，逐个任务迁移到 `journal-compact.sqlite`，保留每个任务的原请求摘要、最后状态和原回执。迁移完成后才开放端口，失败时继续保留原数据库。验证任务数和原回执后，将旧数据库移出运行目录并归档。从新版开始有新写入后，直接启动 0.4.9 会忽略新版状态，不能用于原地回滚。

0.4.9 在提交与只读报价时核对 Design 订阅目录。自动模式遇到目录明确缺少该模型时，只有官方 API 驱动支持当前请求才走 API。显式订阅仍报告模型不可用。目录读取失败时保留失败原因，积分和并发不足仍由原自动回退开关控制。

官方 H3 视频使用 `MINIMAX_VIDEO_API_KEY`。同一渠道进程内，创建、再生和状态查询共用 300 请求/分钟的窗口，最多保留 30 条在途视频。运行中的视频每 10 秒至多查询一次。官方明确按请求频率拒绝时，按 `Retry-After` 等待，最多在原作业内补试一次。渠道保留响应状态、错误码和可用的请求 ID、限额响应头，用于核对实际生效的上游额度。

官方错误码 `2056` 表示 M Plan 当前时段的资源额度已用尽。渠道报告 `official_plan_usage_limit`，保留原拒绝回执，等待额度恢复或管理员核对 H3 凭据对应的计费方式。此错误不会触发即时补试或切换渠道。
