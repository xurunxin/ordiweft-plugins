# 织序模型网关映射

此模块只使用 Go 标准库。宿主读取 `Catalog()`，按已安装插件的供应商、版本、模型 ID 与能力核对后，才可将映射加入统一目录。清单不授权账户、启用模型或提交任务。不得按显示名、前缀或价格猜测等价关系。完整目标和受限模式见 [59 项迁移对照](MIGRATION.md)。

### 全量创作目录

[逐项盘点](../../docs/model-gateway-inventory.tsv)记录 19 个包的固定版本及其分类。523 条静态声明中，189 条已有映射，180 条新增创作映射待审核，23 条依赖原任务，20 条只用于隐藏兼容，3 条仅供系统转写，108 条 Higgsfield 声明保持禁用。另列三个动态目录包和三个内容包，不计入静态模型数。动态条目由宿主按实际安装版本、工作流和授权单独审查。

运行 `rtk proxy go generate -C native/model-gateway` 从本仓已发布的清单重新生成盘点和 `inventory_generated.go`。更新前核对 `cmd/inventory` 中的版本、原始 ID、输入角色和模式。不可直接编辑生成结果。运行 `rtk proxy go run -C native/model-gateway ./cmd/declarations -additional` 输出新增声明的审核草案，默认命令仍只生成四个独立包。两者都不会修改安装包、分配账号或授予权限。

- `Additional(m)` 精确识别新增条目。共用模型名称或编辑器系列不代表可以切换动作。Suno 歌词、音效与音乐等使用独立键。用 `PricingMode(m)` 补充媒体类型无法区分的计价模式。空串表示沿用现有共用计价模式。用户积分按织序定价表锁定，渠道采购成本单独记录。
- GPT Image 1、1.5、2 分开。GPT Image 2 的 Ext 只支持单张输出和最多 15 张参考图，蒙版、明确指定的输出格式与多图输出保留在官方渠道。宿主按具体角色校验蒙版。Veo 3.1 Fast 与 Quality 各自合并可验证的文本和首尾帧请求，参考图不会改成首帧。仅有明确 Ext 原回执且满足续作声明时才能续写。
- Fish Audio S2.1 Pro 共用合成能力。开发者免费层为 `free`，付费层为 `api`。切换时仍须核对管理员付费策略、模型授权、音色和原账号。Breeze 本地版与在线版彼此独立。
- 新任务调用 `SafeParameters(m, params)` 取得移除 APIMart 包内兜底选项的副本，再交给 `Translate`。目标需要时明确写入 `official_fallback=false`。不可对历史回执补写这个值。草稿转正、再生成、分轨、续写等凡需原任务的操作均沿用原渠道、账号及回执。

### 独立渠道与旧范围

在本目录执行 `rtk proxy go run ./cmd/declarations` 可将四包的 `gatewayMappings` 数据输出为 JSON。每项由具体模型 ID 指向 `key`、`channelId`、`converter=v1` 及 `receipt=channel-v1`。生成器只读取本地标准目录。宿主须独立校验可信来源、映射审批、用途授权、价格与原回执兼容性。完成兼容性校验后传入原始基线 Mapping，实际发布和版本仍由宿主记录。

从已保存节点读取 `LegacyRoutes(provider, model, params)`。结果是旧范围允许的物理渠道上限，仍需与授权、策略及当前参数取交集。返回 false 时跳过升级并列出原因。对旧目录中的具体路由调用 `PhysicalMapping` 可得到新 ID 和物理渠道。新包强制 `channel` 或 `access` 为单一值，不触发包内自动切换。旧模型 ID 不因读取画布自动改写。

### 一期兼容条目

| 标准目录 | 可比较的实现 | 必须区分 |
| --- | --- | --- |
| HappyWan、HappyWan Prime | MiniMax Design、APIMart、百炼，普通版另有即梦 | Prime 独立；APIMart 分文生、首尾帧、参考、编辑和延长 |
| Seedance 2.5 | 即梦、方舟、APIMart | Flash、正式片与原草稿续作独立 |
| Seedream 5.5 | 即梦、方舟、APIMart | 自定义尺寸、拆层和透明背景受渠道限制 |
| MiniMax H3 | MiniMax Design、官方 API、APIMart | Lite、Max、Highspeed、Image、再生成不混入标准视频 |
| MiniMax Speech | MiniMax Design、官方 API | 2.6 与 2.8、HD 与 Turbo 分别计价与调度 |

## 接入顺序

1. 读取源模型的真实配置，按意图选定候选模型。将源参数与用户明确选择的扩展项合并，保留未选择、开启、关闭三态。不要预填隐藏字段。传入 `Translate(from, to, params, inputs)`，其中 `inputs` 为逐份素材的 `image`、`video` 或 `audio`。首尾帧角色须由宿主保留并转换。APIMart HappyWan 和 H3 的单帧跨渠道转换需要明确的 `input_mode`，不得猜测首帧或尾帧。
2. 参数冲突、未知字段或素材不兼容时排除候选。HappyWan 支持 `generate_audio/audio`、`ratio/aspect_ratio`、`aigc_watermark/watermark`，显式音频选项排除无对应开关的即梦。Speech 保留音色及 `channel` 声道，只用 `access` 指定执行渠道。直连 API 没有渠道字段。
3. 使用目标插件清单重新校验参数、提示词、素材角色与规格，确认自建音色、原渠道和账户约束。按实际映射及账户核对成本。同一渠道的兼容 ID 和新 ID 共享容量，不能重复计算。插件返回的准入状态、积分上限、管理员付费策略与授权范围共同决定能否执行。结果未知时只查原任务。
4. 更新模块时核实 `plugins/ordiweft-migrations/<provider>/<version>/source/release.json`、对应驱动及报价规则。只有原模型、真实执行版本、模式和输出一致时才追加映射。为新字段添加正反例，更新宿主配对，不能就地改写旧发布包。

## 隔离验证

在仓库根目录的无配置 PowerShell 7 中执行。测试读取本地清单并使用合成参数，不启动渠道或访问供应商。

```powershell
$env:GOWORK = 'off'
rtk proxy go test -C native/model-gateway -mod=readonly -count=1 -cover ./...
rtk proxy go vet -C native/model-gateway ./...
rtk proxy node scripts/registry.mjs check
```

仅复制 Go 模块时，`TestPinnedManifests`、`TestPinnedInventory` 和 `TestMigrationCoverage` 会跳过。请在完整插件仓库中执行三项测试。

## APIMart 1.7.0

标准和扩展渠道使用独立审核与授权。新增 GPT Image 2.5、2.6 各 Flare 与 Sunburst 四条固定版本，Nano Banana 3、Grok Imagine Image 2.0、Video 1.5 和 Omni Flash 1.1、1.2 五组映射。Nano 3 拆层 SVG、超分、蒙版有独立操作。旧 Ext 键保留原范围。运行命令加 -aliases 单独导出同一模型的第二组审核建议，不可将第二组覆盖到原清单。未明确审核的模式禁止跨路。

回归组为 Nano Banana、Pro、2、2 Lite、2.1、GPT Image 2、Veo 3.1 Fast 与 Quality。供应商内部自动回退保持关闭。Omni 1.1 标准时长由模型决定，指定秒数需匹配扩展版。2.6 扩展版的 SVG 暂不自动跨路。用户计费按操作与输入条件绑定，供应商结算使用实际目标。

### 生成队列默认限制

仅补齐没有声明 QueueLimit 的执行型号。下列数字是整个插件实例的保守调度值，多个账号不叠加。已声明的限制优先。独立接入的聚合平台不继承原厂限制。

- [阿里云百炼](https://help.aliyun.com/zh/model-studio/rate-limit) 的 Qwen Audio TTS 每分钟 180 次，Plus 并发 30，其余列出的型号并发 100，仍受宿主共享上限约束。
- [火山方舟](https://console.volcengine.com/ark/region:cn-beijing/docs/model-list) 的 Seedance 2.0 和 2.5 按个人档每分钟 180 次、并发 3，支持 4K 的型号单独按每分钟 15 次、并发 1 调度。Seedream 5.5 按单图每分钟 50 次平滑派发。
- [MiniMax API](https://platform.minimax.cn/docs/guides/rate-limits) 的 H3 视频共享 30 并发和每分钟 300 次，音乐共享 20 并发和每分钟 120 次。H3 图像分型号按每分钟 1000 张和批次张数留出余量。语音合成取免费档每分钟 10 次，音色设计每分钟 20 次。直连 ASR 并发 2，每次最长 500 秒，每秒最多启动一次以守住每分钟 30000 音频秒。独立订阅服务不套用直连配额。
- [Fish Audio](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits) 按基础档为付费 API 的 TTS 与音色设计分别分配 5 并发。未将团队高级套餐、OpenAI 组织等级或第三方聚合服务的额度假设为已开通。
