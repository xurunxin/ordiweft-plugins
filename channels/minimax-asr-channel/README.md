# MiniMax ASR 独立转写

通过 Node 24 运行 node channels/minimax-asr-channel/main.mjs /srv/ordiweft/asr.json。使用单独的 ORDIWEFT_CHANNEL_TOKEN、端口和独占状态目录，配置示例如下。

    {"stateRoot":"/srv/ordiweft/asr","port":31015,"options":{}}

仅接受 MINIMAX_ASR_API_KEY 或管理员在空槽保存的转写凭据。迁移时沿用已授权的原转写订阅，不读取视频或图像 API 的环境变量。登记 minimax-asr 用途，授权 asr-1.0，检查连接后由管理员选择转写后端。新任务仅接受固定原始音频和此账号授权，重复请求复用原回执。旧任务继续走原版服务。详见[独立渠道](../dedicated.md)。
