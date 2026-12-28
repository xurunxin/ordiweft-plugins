# 织序模型网关映射

此模块只使用 Go 标准库。宿主读取 `Catalog()`，按已安装插件的供应商、版本、模型 ID 与能力核对后，才可将映射加入统一目录。清单不授权账户、启用模型或提交任务。不得按显示名、前缀或价格猜测等价关系。完整目标和受限模式见 [59 项迁移对照](MIGRATION.md)。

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
3. 使用目标插件清单重新校验参数、提示词、素材角色与规格，确认自建音色、原渠道和账户约束。按实际映射及账户报价。同一渠道的兼容 ID 和新 ID 共享容量，不能重复计算。插件返回的准入状态、用户确认的上限、管理员付费策略与授权范围共同决定能否执行。结果未知时只查原任务。
4. 更新模块时核实 `plugins/ordiweft-migrations/<provider>/<version>/source/release.json`、对应驱动及报价规则。只有原模型、真实执行版本、模式和输出一致时才追加映射。为新字段添加正反例，更新宿主配对，不能就地改写旧发布包。

## 隔离验证

在仓库根目录的无配置 PowerShell 7 中执行。测试读取本地清单并使用合成参数，不启动渠道或访问供应商。

```powershell
$env:GOWORK = 'off'
rtk proxy go test -C native/model-gateway -mod=readonly -count=1 -cover ./...
rtk proxy go vet -C native/model-gateway ./...
rtk proxy node scripts/registry.mjs check
```

仅复制 Go 模块时，`TestPinnedManifests` 和 `TestMigrationCoverage` 会跳过。请在完整插件仓库中执行两项测试。
