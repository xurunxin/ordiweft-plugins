# 分秒帧审片插件

可用审阅链接免登录查看，或微信扫码登录分秒帧。扫码模式仅使用服务为本人创建的独立浏览器上下文，禁止传入现有浏览器档案、账号密码、团队应用密钥或手工复制的 Cookie。用户在官方页面确认扫码后，服务用当前团队和成员资料核对身份，加密保存登录状态。需切换身份时请先断开账号。网页出现验证码、安全验证、无法识别的团队选择或站点协议变化时停止操作。

## 交付和信任边界

1. 用支持 `canvas-app` 的宿主 CLI 校验并打包 `plugins/ordiweft-migrations/mediatrack/1.2.0/source`。该包只包含清单、面板数据、许可证和声明。核对 CLI 传回的 release digest。安装和激活都要通过正常管理员入口。
2. 按同版 recipe 指向的源码提交，独立部署本目录的受信服务。Node 24 及带对应 Chromium 的 Playwright Core 由部署者预置。服务进程不读取宿主部署目录。以无特权账号运行，保留 Chromium 沙箱，隔离服务私有可写目录和临时目录。仅在宿主本机监听 127.0.0.1。单实例持有数据库。仅开放分秒帧网页、其官方登录、静态资源及媒体存储需要的出站网络，禁止访问内网服务。
3. 服务环境配置 `MT_RELEASE` 为第一步的发行摘要，`MT_STORE` 为私有 SQLite 文件绝对路径，`MT_VAULT_KEY` 为独立随机的 32 字节密钥的 base64 编码，`MT_SERVICE_SECRET` 为至少 32 字符的随机服务凭据。可配置 `MT_PORT`（默认 18471），`MT_PLAYWRIGHT`（预装模块或其 file URL）。使用 `node server.mjs` 启动。密钥与库分别备份，禁止将真实值写入仓库或日志。
4. 宿主进程通过秘密管理设施提供相同的 `MT_SERVICE_SECRET`，将 `ORDIWEFT_CANVAS_APPS` 设置为以下 JSON 数组，替换摘要。宿主不持有浏览器存储密钥。

```json
[{"id":"mediatrack","digest":"<release digest>","endpoint":"http://127.0.0.1:18471","tokenEnv":"MT_SERVICE_SECRET"}]
```

启用后在画布视图工具旁打开「分秒帧」。项目与视频页可新建项目、进入文件夹、关联现有视频版本。上传支持本地文件和画布当前视频，单文件上限 4 GiB。画布原视频可定位播放时间，其他视频由受管浏览器尝试显示相应时间点的画面。共享勾选状态只保存在本服务，未读、草稿分别按本人和当前窗口维护。离开画布停止轮询，停用移除窗口、工具并释放浏览器上下文，保留原始回执与加密账号。彻底删除本地登录状态请在停用前断开账号。

## 审阅链接与精简待办（1.2.0）

- 在连接页选择「通过审阅链接导入」，已登录时使用「审阅链接」。支持 https://mdl.ink/ 的分秒帧短链和 https://app.mediatrack.cn/reviews/ 下的审阅页面。无密码链接直接导入，有密码时填写分享者提供的访问密码。只输入审阅链接的访问密码，不要输入账号密码。使用独立的匿名浏览器，不会继承已登录身份。已登录用户断开链接后恢复原账号。
- 每个用户在每张画布绑定一个链接，成功导入才替换原链接。地址标识和访问密码在服务端加密保存，断开即删除该绑定。其他用户须独立导入链接。通过同一审阅 ID 打开同一画布的用户共享本地勾选，未读标记按人保存。重连保留勾选。远端意见、视频与回复每次读取时按链接授权查询，失效后不能离线继续查看。停用会关闭会话，保留加密绑定和待办状态。
- 「待办」每行显示一条意见。悬停或键盘聚焦预览对应帧和涂鸦，范围批注可左右移动鼠标定位。点击时间码打开完整审阅，点击正文同时查看讨论。勾选只更新画布。完整模式与精简模式共用预览资源，窄屏可点击定位。
- 匿名读取使用 kayn.api.mediatrack.cn 的 GET /v1/public/reviews/{id}/assets/{parent}/children 和 POST /v1/public/reviews/{id}/comments 查询接口。链接和访问密码不交给 Agent 或写入日志。部署时禁止记录上游查询串及 RPC 请求头与请求体。链接模式不允许发布、回复、上传或管理项目。仅向画布 Agent 暴露 list_reviews、list_todos、get_thread 和 set_todo_status。仅支持允许匿名查看的链接，不支持额外的成员验证或企业专用域名。
- 真实合成视频验收覆盖无密码和有密码的独立匿名上下文、密码提示、4 条批注、1 条回复、2400 毫秒静帧与视频片段及本地勾选恢复。浏览器面板和宿主生命周期使用合成数据验证。

## 内嵌审片（1.1.0）

- 在「审阅待办」选关联视频。点击时间点、时间条或列表时间码定位，用上一个、下一个按钮切换。区间可循环播放。播放和拖动时间轴时同步高亮。眼睛按钮控制可见涂鸦。可筛选时间点、区间、画面标注、附件和待办状态。附件只显示安全名称及数量。
- 在目标时间「写批注」，或「设为起点」后移动到另一时刻「设为终点」。点时间码切回单点。画笔、矩形和箭头直接拖动绘制。文字工具使用下方输入框内的文字，点画面定位。发送到当前账号可见的分秒帧视频，按原站的非私密批注处理。回复使用原批注 ID。原站已完成与本地共享勾选各自显示。
- 服务通过分秒帧播放器按素材 ID 打开视频。静帧使用 JPEG，连续播放使用 Chromium captureStream、MediaRecorder 与面板 MediaSource。需要源浏览器可解码原站媒体、允许读取当前帧，宿主浏览器支持 VP8/Opus WebM 和 media-src blob:。播放器不导出登录材料或原站媒体地址。首帧与定位受站点加载影响，播放经过转码，非逐帧无损原片。每个账号至多 3 个预览页，25 秒无操作回收。暂停后可再次定位。停用或断开时关闭上下文。
- create_comment 接受 projectId、videoId、text、毫秒 begin 和 end，单点取相同值。可选 annotation 为已序列化的比例坐标标注数组，支持 rect、arrow、path、text。新意见和回复经不同目标 ID 发送。MCP 的写入须经审批，preview_seek、preview_chunk、preview_close 只在面板中提供。使用者需要先在画布关联视频。未知回执不重发。
- 请使用支持 blob 媒体和画布实例切换的新版宿主。本版不提供企业专属批注位置或附件原件下载。实际分秒帧验证使用单账号和专用合成视频，未通过独立扫码验证完整服务。

## 协议及限制

官方开放平台 https://open.mediatrack.cn/ 使用团队应用。个人方案依据 https://app.mediatrack.cn/ 当前网页模块公开导出的业务方法，依赖网页版本。1.0.1 在已登录的网页中验证了身份、项目分页、素材、视频详情和批注读取逻辑。使用独立测试项目验证了创建项目、通过「上传 → 文件」提交合成视频、网页批注和同账号回复回读。独立扫码、跨成员收信和宿主直连仍需另行验收。登录与身份使用 getUserIdentityInfo、getUserFromTeam。团队项目查询和创建分别对应 POST /v4/member/memberships/projects、POST /v4/project。文件夹使用 GET /v4/assets/{id}/children。批注列表、回复列表和发送分别对应 GET /v1/assets/{id}/comments、GET /v1/comments/{id}/replies、POST /v3/comments/{id}/replies。站点上传控件负责分片与临时凭证，服务以远端目录、新 ID、名称和大小核对上传结果。禁止自动重发未知写入。网页模型或控件不可用时需校正版本并重新验收。

同名导出中既有查询键工厂也有 HTTP 业务对象，只调用带 request 方法的业务对象。项目按 project.id 去重，目录按素材自身 id 去重并识别 {total, assets}，批注识别 {total, items}。ID 保持字符串，时间为毫秒。无文字的批注保留附件数量，不传递附件下载地址。1.0.0 会选错业务对象，无法稳定读取真实项目和素材，请使用 1.2.0 配套服务。

## 验证

- 设置 PLAYWRIGHT_MODULE 和 CHROMIUM_BIN 后，单独执行 `node tests/mediatrack-session.mjs` 和 `node tests/mediatrack-server.mjs`。使用模拟网页、临时数据库，检查多页项目、重复方法、同项目多素材、附件批注和会话恢复。设置 MT_TEST_WEBM 为 6 秒本地合成 WebM 文件绝对路径后还会校验按视频 ID 定位和 JPEG 预览。浏览器测试也用该文件验证 WebM 播放、时间轴、切视频、区间循环、叠加标注、画笔提交和释放。维护环境为 PowerShell 7 无配置文件模式，使用 rtk proxy 运行这些原始命令。

- 独立测试阶段执行 `node --test native/mediatrack/service.test.mjs tests/mediatrack-links.mjs`。浏览器测试需设置 ORDIWEFT_WEB、PLAYWRIGHT_MODULE 和 CHROMIUM_BIN，再运行 `node tests/mediatrack-browser.mjs`。只访问本机 Vite 和模拟数据。
- 打包阶段使用 `node scripts/registry.mjs check`，再用经核对的宿主 CLI 执行 `verify -root <source>` 和 `pack -root <source> -out <new.zip>`。检查和打包不启动服务、不执行包内脚本。
- 真实验收须经授权，在独立测试团队由两名成员扫码。核对成员和团队、创建项目、分别上传两类视频、读取带时间码的批注、回复、对方回信、撤销一方权限、停用后重启，逐步核对分秒帧原始记录。没有明确授权时不对外发送。
