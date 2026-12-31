# 独立方舟 / 即梦渠道服务

## 即梦本地运行环境

独立服务需把专用 Node.js 目录加入服务进程 PATH。CLI 明确返回本地 Node.js 缺失、未提交且没有任务或用量证据时，按原作业返回 rejected / not_submitted。重读同一份原始回执可纠正旧的 unknown。网络超时、回执矛盾或已有上游任务标识时保留原状态，禁止重新派发。

## 0.5.28 统一网关预检

协商 `channel.gateway-admission@1` 后，沿用带 Bearer、协议、profile 和任务头的 `POST /v1/quotes`，另加 `X-Ordiweft-Gateway-Admission: 1`。请求须指定 `channel: "cli"` 或 `"api"`。也可传 `auto` 并用现有订阅连接头或 API 连接头锁定一个账号。授权冲突返回 409，未锁定、带原草稿或将预检头用于提交均拒绝。旧版报价无需修改。

响应保留报价字段并增加 `gatewayAdmission`。其中 `state` 取 `ready`（通过当前检查）、`capacity`（满载）、`balance`（已确认积分不足）、`unavailable`（未配置或不支持）或 `unknown`（本次无法确认）。`active` 和 `limit` 在可确认时提供，按账号和模型中剩余名额更少的一项计算。满载或积分不足时仍返回有效估价。只有 `known: true` 才有可用价格，未知金额不可当作零。API 预检不证明上游账户有余额。

预检只读，不创建意图、草稿节点、占位或生成任务。提交时去掉预检头并继续固定同一账号和渠道，渠道会重新核对配额，显式即梦渠道不会转交方舟。已提交或结果未确认的请求只查询原任务。

## 渠道兼容性

方舟插件 2.2.11 搭配即梦渠道 0.5.27。官方 jimeng-novel 1.0.22 的生产目录已包含 Seedance_2.6 和 Seedance_2.6_flash，使用即梦 CLI，支持 4–30 秒、720p 和 1080p，标准版另支持 4K。Flash 使用内部目录 ID doubao-seedance-2-6-flash，不推断未公布的 API 版本。仅提供 CLI 已支持的参考、编辑、续写和文本路径。生成前核对账号实时报价。

[火山方舟参考价](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md)按每百万输出 token 计，以下各组依次为无视频输入和有视频输入的人民币价格。标准版 720p 为 70/42，1080p 为 77/46，4K 为 31/19。Flash 720p 为 28/17，1080p 为 25/15。即梦积分与人民币参考价分开记录。

0.5.27 对同步图片接口返回的 HTTP 400、明确输出审核拒绝码、有效请求号且无任务或产物的响应登记为 `failed/accepted`，错误码 `output_moderation_blocked`。只确认未返回可交付图片，不推断计费，不重发。回执矛盾或不完整保留待核。

0.5.26 新增 `channel.subscription-login@1` 与管理接口 `GET/POST /v1/subscription-login`。即梦 CLI 的登录凭据由 CLI 在使用时自动续期；续期失效后，管理员可通过已认证的渠道接口发起 `login --non-interactive` 浏览器设备授权，由渠道后台执行 `login --wait` 完成交换，并立即重新读取账号和商品目录以恢复 CLI 路由。接口只向宿主返回授权链接、用户码和有效期，不返回 device code、CLI 提示或本机凭据。同一即梦账号重新登录后连接标识保持不变。

0.5.24 处理 HappyWan 参考视频。渠道进程的 PATH 需要包含受信任的 ffprobe 和 ffmpeg。仅对平均帧率在 [23.9997, 24) 的 MP4/MOV 创建 600 Hz 时间基的独立副本，保留压缩流，检查帧率和流信息。探测或校验失败时在提交前拒绝。查询原任务时跳过画布回写，帧率错误只传递素材序号和帧率范围。

0.5.23 候选按 draftProfiles 绑定 CLI 模型、转正规格和有效期读取规则。每个新模型需要独立验证样片命令、不可变票据、免费成片节点、按节点估价和付费命令。没有原票据时不允许转正。不得用直出、超分或其他模型顶替。详见[转正契约](../../docs/jimeng-kling-preview.md)。

### Agent 参数示例与样片

[模型契约](../../contracts/agent/1.0.0/models.json) 分别记录 HappyWan、Seedream、Seedance 与 Seed Audio 的类型和约束。HappyWan 的 CLI 文生视频示例使用整数时长和 `720p`。Seedance 2.5 仅在原模型与转正目标同时启用时选择样片。使用 `draft=true` 时省略清晰度，先让用户核对已保存的具体版本，再绑定原作业单独核价。不可根据相似的模型名称或自适应输出尺寸推定可转正。Seedream 中仅有历史观测的尺寸保留待确认。

0.5.22 为 Kling 4.5 Preview 增加即梦 CLI 目录核对、文生视频和实时积分预估。仅向目录已开放对应规格的即梦空间提交。见[核价步骤及开放条件](../../docs/jimeng-kling-preview.md)。


0.5.21 对方舟 Seed Audio 1.5 的同步 `POST /contents/generations` 使用 Node HTTPS 的单次请求。10 分钟总时限覆盖响应头和正文，返回的 `id` 记作 `requestId`，不能用作异步任务编号。无响应时保留原渠道作业和不确定状态，禁止自动重提。响应内容无效时可保留经过校验的 `x-request-id` 供查日志。即梦显式请求在并发满时最多等 1.5 秒让已在查询的任务结束，随后重新核对容量。CLI 仅容忍 JSON 开头的 BOM，超时和混合输出分别记录。

0.5.20 支持使用即梦 CLI 1.0.16 的 `seedaudio_1.5` 生成、分轨和视频翻配。明确选择即梦时，服务只提交一次，并按原线程与运行 ID 续查。CLI 明确返回时长未知且原空间钱包可读时，宿主按方舟费率和实际输出时长核算。网络错误、未核实的钱包和明确余额不足均拒绝提交。即梦音频任务日志需要 0.5.20 读取器，升级保留原历史。

0.5.19 用 v4 日志保存完整请求的摘要和查询原任务所需的字段。提示词和参考媒体只参与原提交，不再写入日志。相同的任务或图片审核状态不会重复追加，未变化的供应商回执沿用原记录。v1 至 v3 日志保持原字节并继续可读。写入 v4 后，状态目录要求渠道 0.5.19 或更新版本，升级前请备份。

0.5.18 使用宿主核验的参考视频时长给即梦 CLI 报价。Seedance 全模态输入可提交参考图、视频和音频。首帧、首尾帧和明确的生成音频开关沿用方舟路由。HappyWan 只使用即梦 CLI，支持文生、参考、编辑和续写；即使将模型写入方舟白名单，也会在派发前拒绝方舟路由。

2026-12-11 使用 `jimeng-novel 1.0.6` 和隔离解包的最新版 `1.0.16` 只读核对固定空间。HappyWan 的模型 ID 为 `happywan`，时长 2–45 秒，分辨率 480p／720p／1080p，目录声明最多 50 项参考素材。新版 CLI 的 Seed Audio 1.5 命令已声明参考图、视频、音频、分轨和翻译配音。三种模式的积分报价仍为未知，0.5.18 的 Seed Audio 1.5 仅提供火山方舟 API。实际生成与扣费均未运行。

0.5.17 在自动模式中识别固定即梦空间明确返回的「模型未知或已停用」，由可用的方舟 API 处理该请求。只读报价与实际提交使用同样的判断。显式指定即梦时显示模型不可用，查询错误及空间不符时保留错误。

0.5.15 新增 Seed Audio 1.5 方舟中国区 API。开通模型后将 `doubao-seed-audio-1-5-261128` 加入现有 `models`，沿用 `ARK_API_KEY` 或 `VOLCENGINE_API_KEY`。使用插件 2.2.4 候选的独立输入映射和 `channel.seed-audio-1-5@1` 协商。渠道保存原请求 ID、音轨顺序、短期取件地址及官方计费用量毫秒值。宿主从原观察回执转存音轨。链接过期或同步响应丢失时沿用原回执，提交仅一次。视频素材通过宿主签发的 HTTPS CDN 原件地址传给方舟。[方舟接入文档](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5)

0.5.14 支持由管理员为已配置的即梦 CLI 启用 `cli.recoverAccountAfterStartup`。渠道先提供明确选择火山 API 的操作及 Seed Audio 服务。即梦账号未就绪时会拒绝自动或 CLI 路由，保留原回执和账号绑定，同时定期执行只读账号检测。重新授权后通过检测才恢复即梦路由。

0.5.13 在同一渠道服务中新增中国区 Seed Audio 1.0。管理员在渠道配置设置 `"seedAudio": {"enabled": true}`，并为服务进程设置 `VOLCENGINE_SPEECH_API_KEY`。该模型使用渠道默认连接，密钥与方舟模型密钥独立。启动输出的 `seedAudioConfigured` 表示已启用且已配置密钥。渠道协商 `channel.seed-audio@1`，音频任务日志要求 0.5.13 读取器。工作目录中的任务记录和音频文件包含用户内容，按同一私有状态目录管理和备份。

0.5.12 只给方舟 Seedance 2.5 系列发送显式的 `omni_reference_task_type`。Seedance 2.0 系列继续用参考视频和提示词完成编辑或续写，由供应商判断意图。

0.5.11 增加按订阅连接核对积分。同一连接的在途查询共享一次读取，失败时可显示同一账号和空间的上次成功值及原时间。
0.5.10 将方舟返回的参考图隐私审核 HTTP 400 识别为明确拒绝，要求响应没有已接收任务的迹象。

0.5.9 在成功任务的安全回执中保留即梦原准入积分报价。仍使用原回执查询，报价只作为估算。方舟视频回执转发官方 completion_tokens。

订阅并发默认 3 条，可从宿主后台调整，管理员也可核对任务占用和释放本地槽。未知收费回执继续保留，已退出命令的本地占用会过期。CLI 超时清理本次创建的完整进程树。0.5.8 提供 `autoApiFallback`，默认延续自动接入在已确认满载或积分不足时转 API 的行为，管理员可关闭。已认证的 `GET /v1/subscription-balance` 只读查询当前即梦空间的余额。部署源码需同时包含 `channels/subscription-settings.mjs`。配置与边界见[订阅渠道运维](https://github.com/xurunxin/Ordiweft/blob/main/docs/how-to/subscription-channels.md)。两个方舟 Key 环境变量同时配置时须一致。

0.5.1在每条CLI命令前校验完整安装中的画布运行时文件，支持配置 `cli.runtimeDigests` 固定运行时SHA-256，阻止只复制EXE造成登录成功而生成失败。CLI仍需完整官方安装包；部署后检查运行时加载及只读画布读取。方舟失败日志保留受限HTTP、供应商请求标识或网络错误分类，不保留原文或秘密；未知请求不重试，旧记录不改写。字段见[契约](../../docs/API-CONTRACT.md#独立方舟渠道失败诊断)。

当前0.5.0与插件候选2.2.0增加按下游渠道处理的素材入库、审核与回收，协商`channel.image-review@1`，新日志最低读者0.5.0。方舟使用独立AK/SK；即梦仅准备当前账号空间的资源，不提供独立审核通过状态。配置、7天复用期限、FIFO和真人授权边界见[素材审核操作](../../docs/how-to/ark-jimeng-plugin.md#素材入库与审核)。本轮只完成合成验收，未部署或调用真实素材API。

0.4.5引入channel.default-parameters@1，配合2.1.4候选区分未指定与明确要求。图片格式／背景auto在API body中省略；CLI允许明确关闭的拆层、联网和组图状态，不忽略其开启或未知子选项。音频缺省跟随渠道，明确true／false继续使用API。新journal最低读者0.4.5，旧记录可读、原字节不变；旧服务拒绝新记录，不能删能力或改版本号回退。见[默认路由验收](https://github.com/xurunxin/Ordiweft/blob/72a8f2802765900c3e606e3eeabb174b52f211f3/docs/evidence/plugin-default-route-285.md)。

Seedance 2.5 Flash 的方舟模型 ID 是 `doubao-seedance-2-5-flash-261115`，即梦 CLI 模型 ID 是 `Seedance_2.5_flash`。方舟 API 需在渠道 `models` 中显式启用该模型。即梦 CLI 可执行纯文本及图片参考模式，其他已接入的模式使用方舟 API。

0.4.4已在只读报价中加入有审阅期的方舟官方在线标准费率，使用与实际提交相同的body计算单图及无输入Seedance 2.5视频预估；不调用收费API。费率来源、规格、截止日与不支持范围见[官方报价报告](https://github.com/xurunxin/Ordiweft/blob/72a8f2802765900c3e606e3eeabb174b52f211f3/docs/evidence/plugin-ark-api-quote-285.md)。不采纳账号优惠／资源包抵扣，不代替实扣，也不自动写入宿主日常账务；未知组合与2026-12-15之后保持unknown。最低日志读取器仍为0.4.3，旧历史不改写。

2.1.3候选收敛为普通模型和默认auto渠道。CLI 1.0.6没有generate_audio控制，明确声音参数继续由API表达，不能删除参数冒充CLI支持。只读模型查询不能证明真实生成成功，CLI视频／成片仍待有限授权验收。

0.4.3新增协商的POST `/v1/quotes`，供2.1.2节点只读显示预计CLI／API渠道。CLI金额只来自当前credit estimate，0有效；API无精确报价源时返回unknown，不套用CLI价格或内部审计价。请求不入任务日志、不预留容量／余额、不执行生成或node finalize；Draft转正式仅返回原渠道及未知报价。它与收费submit分离，提交仍独立重验。新日志要求0.4.3读取器，旧读取器不可接管；原日志不重写，旧插件可继续使用它已声明的协议。

0.4.2已补齐报价空间／状态核对、原Draft最后期限及生成命令前的本地拒绝分类，新增`channel.cli-quote-scope@1`和`channel.cli-submit-fence@1`供2.1.1候选要求。确定尚未调用generate-*时保存localRejection原回执并释放本地CLI槽，原命令重放不会再执行；进入生成命令后丢响应仍保持unknown，不转API。原0.4.1及旧日志不重写；新日志不能交给缺少新增语义的旧读者。

`quote`的成片分支会执行免费的`node finalize`创建远端报价节点，**不是只读预检**。只读预算核对仅允许account／space／watermark查询、credit get／estimate和model／schema读取，不执行该成片分支、node create／finalize或generate-*；没有成功原CLI Draft及原报价对象时，准确成片价格保留未知。见[复审报告与有限预算](https://github.com/xurunxin/Ordiweft/blob/72a8f2802765900c3e606e3eeabb174b52f211f3/docs/evidence/plugin-jimeng-video-review-285.md)。

私有本地执行单元，版本0.5.0；未正式发行或授予新的再分发许可。不捆绑官方即梦CLI、登录态、API Key、SDK或运行时。管理员固定Node 24.20.0、服务源码、CLI绝对路径/SHA、账号空间和模型映射后启动；隔离插件包只能通过管理员安装的Host Services连接调用它，不能执行命令或读取秘密。单写者互斥使用该Node内置的node:sqlite独占事务，不新增npm依赖；运行时仍是管理员单独取得和审查的分发单元。

配置JSON包括绝对stateRoot、新的回环端口、models白名单、cliConcurrency，以及可选cli的executable/digest/teamId。Key只从运行进程ARK_API_KEY或VOLCENGINE_API_KEY读取；连接Token只从ORDIWEFT_CHANNEL_TOKEN读取。不要把这些值写进JSON、包或报告。命令为：

```powershell
node channels/ark-jimeng-channel/main.mjs <仓外配置.json>
node --test channels/ark-jimeng-channel/*.test.mjs
```

生成与素材审核可分开部署。审核实例使用独立的 `stateRoot`、素材审核 AK/SK 和 `assets.project`。将 `assets.generationIdentity` 固定为已核对可使用这个项目的生成连接 ID，ID 可从生成实例已认证的 `/v1/api-connections` 读取。审核实例已协商的 `GET /v1/review-peer` 返回该身份与审核空间摘要。生成实例在新状态目录用 `reviewPeer.origin` 和 `reviewPeer.scope` 固定审核实例，令牌从 `ORDIWEFT_REVIEW_CHANNEL_TOKEN` 获取。两个服务均需由部署方固定在受信网络。素材已入库以后，生成实例只传素材摘要和原任务身份来取得审核资产 ID。生成实例重启时校验同一审核空间，原记录仍从它释放。

服务只监听127.0.0.1。每次POST需Bearer Token和X-Ordiweft-Job，body.jobId必须相同；不是公网或任意租户网关。反向代理/TLS、远端账号管理与生产启用另行配置，本轮不部署。项目脚本与官方CLI属于受信执行代码，服务不是OS沙箱。

每个原任务先写入只追加、fsync的意图/选择记录，后派发一次；恢复已有意图绝不重新生成，缺回执保持unknown。CLI并发/积分在选择前检查；unknown、网络失败和CLI退出码不成为转API依据。已接纳任务沿原渠道、账号和票据观察，取消本地观察不承诺远端取消或退费。原记录/输入不自动清理，writer锁换代也保留旧文件。

服务每15秒只读核对仍有原回执的未完成任务，确认终态后释放本地CLI并发槽；无回执的unknown继续保护并占槽。只读核对不会调用生成、换账号或改投API。校验失败在派发意图前记录为未提交；一旦派发，不以错误码自动补交。

0.4.0保留并读取v1/v2原日志，后续观察追加带最低读取版本和语义要求的v3记录，不重写旧文件。原输入只存首个不可变记录；内存索引保留请求摘要和观察所需信息，不累计保留历史输入媒体。日志链对实际持久记录计算摘要，避免每次观察重新展开大输入。旧0.3.0不能读取已追加v3的目录，禁止通过截断日志降级；服务回退须同时支持读取要求及提交语义。插件版本回退不要求服务降级。日志没有自动删除或可安全回收结论；该目录属于N6C尚需显式覆盖的外部状态。

格式兼容不等于提交语义可以降级。服务现在通过认证的GET `/v1/capabilities`报告最低版本与精确语义修订；新任务使用带固定协议/profile头的POST `/v1/tasks`。旧 `/tasks`仅用于原任务读取和原命令结果，不再接受未协商的新任务。宿主、SDK、连接策略及日志的完整约定见[协商与回退边界](../../docs/reference/plugin-compatibility.md)。既有旧插件包不会自动升级成新协议。

图片积分与映射修复要求0.3.0。模型报价没有余额时，`affordable=false`不代表当前账号积分不足；独立读取`credit get`，确认同一账号、固定team_id、credit单位及有效余额，再与已知参考价比较。报价有余额但自身判定矛盾、余额/价格/空间未知时停止，不改投API。原日志保存报价来源、时间、估价及余额；它们是提交前估算，不是实际结算。

内部审计采用日常价，不能把上述估价、活动价或限免零价自动登记为日常成本。`model describe.priceHint`也没有排除优惠的保证。当前服务保留原报价但不自动把它作为宿主审计价格；管理员在宿主按独立平台基准价固定已核对的日常价。缺少CLI日常价时保留未知，不能套用网页划线价、方舟API价或将CLI积分换算成TapNow积分。实际接单仍核对实时有效报价与余额，限免不授权新增生成或自动重试。

图片`size/aspect_ratio`与`resolution/ratio`统一映射，别名冲突拒绝。CLI提交前用`model describe --model-id`确认实际分辨率、比例及参考图上限；能力查询未知时停止。PNG、透明背景、拆层、自定义像素等未完整支持的字段保持API语义，不丢参换取CLI兼容。CLI图片一次仅生成1张，水印沿用账号状态，报价及提交前均复查，不修改账号。原CLI提交响应完整保存在私有回执日志；公开任务视图不暴露账号、路径或原响应。

thread/run可能在真正收费提交前已分配，不能仅凭ID认定接纳。只有完整官方错误SUBMIT_REJECTED、submitted=false、submissionRejected=true及submissionStatus=rejected同时成立，才保存为rejected/not_submitted；不自动转API。已有原日志可据此追加只读判定，旧记录保持不变。其他错误、矛盾或缺字段响应及查询任务404继续保护为unknown；能解析的原响应仍留存。会员和模型权限独立于余额，参考报价不是生成资格或收费成功证明。官方进行中信封status=running是正常状态，按原thread/run继续只读查询；返回其他run/thread或与error矛盾时仍保留unknown。新插件模型默认关闭水印，管理员预先配置账号开关，服务只复查，不逐任务切换；历史结果不变。

Draft正式生成固定原渠道、账号、模型、成功原票据与期限；不能把CLI票据交给Ark。CLI没有精确可确认报价时停止，不冒称免费。方舟MP4输出由宿主验证实际字节。API视频参考需要授权的公网URL，data URL视频拒绝；本地参考视频的CDN接缝另行受审，不能为了迁移上传到未经授权的公共服务。

CLI 1.0.6以原thread/run执行query-result；兼容历史node run只有runId的回执时，先用node get确认仍是该run，再持久化其threadId。之后节点即使换了任务也只查询原thread/run，不跟随node result的最新状态。优先使用原query-result的download_url，其次使用已有url/image_url/video_url；没有HTTPS地址时才按原assetId读取resource get的previewUrl；不信任output_path、不读取CLI任意本地文件。宿主仍核验下载的实际媒体字节；previewUrl是否提供目标正式视频的原始清晰度，需有额度后的真实验收，不据合成夹具承诺。

转成片报价前重新检查原Draft的run/thread；node finalize所得免费节点仅用于报价，必须尚无run。新建节点固定配置摘要；已有节点只接受同一原Draft、账号及原服务日志已登记的配置，未支付的明确拒绝也保留此绑定，重启不丢失。派发前及执行前复查，不能复用来历不明或已被改动的报价节点。

Seedance 2.5 实际收费使用官方generate-video --model Seedance_2.5_draft --draft-task-id原票据，省略其他生成参数，不用可被编辑的报价节点执行node run。原票据直接决定本次内容，之后只查询这次返回的原thread/run。报价不是原子扣费或结算承诺，管理员仍应保持固定账号/空间和报价对象；无法确认时停止。首尾帧、音频/视频参考等未完整映射或无法精确报价的模式继续走兼容API，不把参考图冒充首尾帧。真实CLI图片、原图字节保存与原回执只读恢复已补验，见[图片报告](https://github.com/xurunxin/Ordiweft/blob/72a8f2802765900c3e606e3eeabb174b52f211f3/docs/evidence/plugin-cli-image-20261114.md)；CLI视频/成片仍NOT_RUN。旧模型报价缺余额的affordable=false不再作为积分不足证据。

0.4.1增加`channel.cli-video-parameters@1`和`channel.immutable-draft@1`，供新2.1.0候选显式要求。视频先核对固定空间的`model describe`，解析时长默认值／范围、分辨率、比例及参考图上限；能力未知时停止，已确认不支持的组合才留给兼容API。`adaptive`通过省略ratio表达；Draft报价和提交都省略正式分辨率，避免按隐藏的720p／1080p估算480p样片。有效参数及账号／空间固定在一次60秒内部报价中，校验与提交重新核对，不隐式更新报价。成片报价须为原免费节点的同一模型，报价后复查配置，实际执行仍只带原不可变票据。成功Draft后续观察不能换票据或被unknown降级；原成功结果继续可读。

这轮新增的CLI视频与成片是合成命令传输和持久日志验收，真实收费视频／成片、免费节点实际配置与资源原件清晰度仍须单次授权后另验，不能将上述能力声明作为真实结果。新日志最低读者为0.4.1；旧0.4.0不满足新增语义，不能通过删字段降级。


### 管理端账号显示

新版本可按[渠道账号展示声明](../../docs/official-plugin-builds.md#渠道账号展示声明)将[本渠道样例](../../native/receipt-rules/channel-accounts.json)中的 `volcengine` 对象写入 `release.json` 顶层 `channelAccounts`。只填写用途和显示文字，凭据继续保存在渠道侧。
