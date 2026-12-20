# DashScope 流式语音识别

[dashscope-asr](dashscope-asr) 是供 Ordiweft 语音 SDK 使用的只读数据包。包内只含流式协议、许可与声明，不含账号、密钥或可执行程序。麦克风、素材转写和序列字幕共用语音协议，浏览器始终只连接 Ordiweft。

## 打包与验证

使用经过审核且已核实 SHA-256 的宿主 CLI。在本仓根目录、PowerShell 7 无配置文件的终端执行以下命令。输出路径必须尚不存在。

```powershell
rtk proxy ordiweft-plugin verify -root channels/dashscope-asr
rtk proxy ordiweft-plugin pack -root channels/dashscope-asr -out ../speech-asr.zip
```

1. 在隔离环境通过插件中心导入 ZIP 并显式激活。核对包名 `ordiweft-migrations/dashscope-asr`、版本和 CLI 返回的 release digest，检查目标域名和账号头。
2. 部署管理员在受信服务环境配置 `ORDIWEFT_SPEECH_RELEASE` 为核对过的 release digest。此值不是 ZIP 的文件 SHA-256。将原有 API 密钥和工作空间标识分别通过密钥管理器绑定到 `ORDIWEFT_SPEECH_TOKEN` 和 `ORDIWEFT_SPEECH_ACCOUNT`。禁止把真实值写进仓库、浏览器或测试报告。
3. Agent 管理员选择流式服务后验证。若不开放语音，请选择禁用。安装数据包本身不能授权上传音频。停用、摘要变化、原件损坏或缺少凭据时，显式绑定不可用，不改派旧渠道。
4. 升级和回退前先停止接收新任务，核对录音与待确认提交。账号、激活代次或版本变更会使旧审批失效。未确认请求只核对原回执，不重新发送。

既有部署没有设置 `ORDIWEFT_SPEECH_RELEASE` 时仍按原有流式配置工作。切换前先完成新包、凭据与服务选择核对。回退需恢复整套原绑定。移除旧部署配置前请确认原有未完成任务均已核实。

## 无供应商调用的验收

在宿主仓库使用独立的合成 PostgreSQL 测试环境，设置 `ORDIWEFT_TEST_SPEECH_ZIP` 为上述 ZIP 的绝对路径，启用 `ORDIWEFT_SEQUENCE_MEDIA=1` 并准备 FFmpeg 和 ffprobe。

```powershell
rtk proxy go test ./pkg/speech ./internal/agent ./internal/httpapi ./internal/store -run '^Test(AgentSpeech|SpeechRelease|SpeechProtocol|SpeechReplacement|StreamingSpeech|FileSpeech|AgentMediaSpeech|SequenceSpeech|SharedLocalSpeech|AutomaticSpeech)' -count=1 -v
```

使用真实数据包验证导入和激活。麦克风、模拟协议及字幕识别使用本地合成 WebSocket 服务，不能据此认定线上语音质量或付费调用已验收。
