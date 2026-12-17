# 小梭创作技能

[1.4.0 候选](../plugins/ordiweft-migrations/product-skills/1.4.0/source/) 包含 72 份指南。沿用 1.3.2 的 64 个 ID、作用域和模型绑定，更新 `workbench-editing`、`workbench-assets`、`workflow-finished-video`，新增八份 [动效工作台指南](../plugins/ordiweft-migrations/product-skills/1.4.0/source/skills/)。各份以 `workbench-motion-` 开头，限定画布，无模型绑定。

| 主题 | 适用任务 |
|---|---|
| `timing` | 图层移动、多选、标记、预合成和时间重映射 |
| `composite` | 图层混合、轨道遮罩、调整层、图层样式和跨层置换 |
| `shader` | GLSL、可动画参数、多遍处理与反馈 |
| `expressions` | 属性引用、循环、抖动与烘焙 |
| `audio` | 节拍、频谱、控制层和原声同步 |
| `particles` | 发射器、力、碰撞与预设 |
| `space` | 摄像机、灯光、模型、挤出与机位交换 |
| `preview` | 分辨率、代理、缓存、合成检查与原件交付 |

配套宿主根据已选动效合成或受限的动效工作台上下文匹配主题，优先保留显式选择，每次自动选入至多两份专项指南，再按空间加入编辑总览与素材说明。一次合计至多四份、24,000 字节。旧目录仍能读取已有工作台指南。每份专项指南的 JSON 可用 `motion.validate` 独立试算。该工具只检查结构和引用，实际画面、GLSL 编译、声音与导出须在工作台另行核对。

[1.3.2 源目录](../plugins/ordiweft-migrations/product-skills/1.3.2/source/) 更新 workbench-editing、workbench-assets 和 workflow-finished-video，覆盖动效图层调序、混合模式、3D 平面变换和原声同步。宿主须公开对应的 motion 字段。

维护入口为 [product-skills](../plugins/ordiweft-migrations/product-skills/)。[1.3.1 源目录](../plugins/ordiweft-migrations/product-skills/1.3.1/source/) 保留 1.2.0 的 43 个 ID 和绑定，增加 17 份模型指南与 4 份按需工作流。全部 64 项都以数据交付，包含兼容旧快照的条目。是否可见、是否自动选中，以及一次允许加载多少内容，均由宿主决定。

1.3.0 引入四份流程与新增指南。1.3.1 只精简 H3 多模态镜头指南，保留官方与社区来源、参考制作示例和快捷改写，补充已有画面改配音或字幕时的复用原则。原有版本字节保持不变。宿主用每个模型指南、每个工作流和该领域规则的实际组合检查 24,000 字节上限。管理员按摘要绑定 H3 时要核对新版本，历史任务沿用原始快照。

## 从请求到交付

先读原始要求和已有材料。区分询价、设计方案、实际制作、局部修改与恢复进度。按用户要拿到的独立成品计算数量，单独记录保留项、预算偏好和验收方法。用户要先看一张时，这张占最终份数。已有可用素材先复用，缺少不可替代的输入或要求冲突才集中提问。

| 请求 | 可选工作流 | 最少需要哪些步骤 | 最容易多花钱的地方 |
| --- | --- | --- | --- |
| 一款商品做三种尺寸的活动海报 | [商品主图与海报](../plugins/ordiweft-migrations/product-skills/1.3.1/source/skills/workflow-product-visual/SKILL.md) | 保留原商品，按需补一张背景，按版面排字并分别导出 | 为换文案重画商品，误把多参考输入当成多张输出 |
| 同一角色三张独立场景 | [角色系列](../plugins/ordiweft-migrations/product-skills/1.3.1/source/skills/workflow-character-series/SKILL.md) | 复用定稿或补必要设定，为每张指定变化，按角色、服饰、比例逐一验收 | 已有参考仍强制出转面，方向样片额外占一次交付 |
| 从脚本规划镜头或首尾过渡 | [分镜与镜头设计](../plugins/ordiweft-migrations/product-skills/1.3.1/source/skills/workflow-shot-design/SKILL.md) | 分解动作和节拍，用预演核对机位，在需要精确端点时绑定独立原图 | 把拼版送进首帧入口，用户只要分镜却继续生成视频 |
| 现有素材制作带旁白和字幕的成片 | [短片交付](../plugins/ordiweft-migrations/product-skills/1.3.1/source/skills/workflow-finished-video/SKILL.md) | 以真实音轨和镜头时码排时间线，补缺镜，合成并读回导出文件 | 重做现有镜头、重复配乐，忽略转场重叠引起的时长变化 |

### 哪一层负责什么

- [任务理解](../plugins/ordiweft-migrations/product-skills/1.3.1/source/skills/task-brief/SKILL.md)约束成品和步骤。在提供相应工具字段的宿主中，`visualGoals` 按优先级记录每项画面重点，`productionPlan` 只记录产物、前序依赖和检查方法。只用宿主已声明的字段。计划不创建节点、授权费用或证明成品存在。
- `prompt-image`、`prompt-video`、`prompt-music`、`prompt-speech` 定义通用写法与验收。模型指南在核实渠道和模式后补充细节。图像覆盖 GPT Image、Gemini、Qwen、Seedream、H3 Image、可灵 Image、万相图像、FLUX、Midjourney、Z-Image、Grok、Recraft 和 Ideogram。视频覆盖 Seedance、H3、MAGI、Wan、HappyWan、可灵、Veo、FLUX、Grok、LTX、Gemini Omni、海螺、PixVerse 和 Vidu。声音覆盖 Music 3、Suno、Fish Audio 和音色设计。
- 节点快速改写只读模型文档的 `## Quick rewrite`，每段最多 1,024 字节。制作读取完整指南。视频的 `## Reference production` 说明准备参考的方法，实际接线资格和输入角色以宿主声明为准。
- 渠道启用、权限、输入角色、尺寸、时长、声音和每次真实输出数量先于创作偏好。用户指定模型时先检查冲突。开放比较时按同单位的完整需求量核价。没有适用的受审样本时不推断成功率。没有中间产物的可靠报价时分项说明，不能把成品报价当作全案费用。
- `script-*`、`storyboard-*`、`workbench-*`、`production-*` 沿用各自工作台、阶段和交付回执。普通任务不必加载全部正文。保留的旧技能不改变已有任务的快照。

## 依据如何使用

[从用户原话选择创作方法](creative-examples.md)逐项列出 31 份主包指南的示例，包含已有素材、制作片段、验收方法、可复用部分和来源。社区案例中可跨模型借用的构图与叙事手法另标适用范围。这份手册供试用和评审，不会自动进入用户会话。

在每篇文档的 `metadata.sources` 记录原始链接。官方指南适合核对提示结构，版本与接入能力看实际模型目录。社区示例提供构思与检查方法，无法确定版本时只归纳通用技巧。已确认的质量样本和当前报价由宿主另行维护。正文不分发或执行上游工作流、脚本和素材。

| 依据 | 采用的方法 | 适用边界 |
| --- | --- | --- |
| [OpenAI 图像](https://developers.openai.com/api/docs/guides/image-prompting/)、[Gemini 图像](https://ai.google.dev/gemini-api/docs/image-generation)、[Seedream](https://docs.volcengine.com/docs/ark/seedream-4-0-5-0-prompt-guide?lang=zh)、[可灵 Image 4.0](https://kling.ai/quickstart/kling-image-4-user-guide) | 明确保留区与改变区，分配各参考的作用，逐版核对 | 官网产品能力不能代替具体渠道的输入上限与独立产出数 |
| [H3](https://github.com/MiniMax-AI/MiniMax-H3/blob/d21241f0a4b3acbb34c97dae47fa417b7065e438/skills/h3-prompt-writing/SKILL.md)、[Veo](https://cloud.google.com/vertex-ai/generative-ai/docs/video/video-gen-prompt-guide)、[万相](https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide)、[可灵动作控制](https://kling.ai/quickstart/motion-control-user-guide) | 区分主体运动、机位、对白、配乐和参考时序 | 逐项核对实际入口、声音设置和素材版本 |
| [Nano Banana 案例](https://github.com/PicoTrex/Awesome-Nano-Banana-images/blob/2558bf0bb825be150c5d1aeab918cd90004882d3/README.md)、[图像编辑案例](https://github.com/jamez-bondos/awesome-gpt4o-images/blob/3ed4dbb0f1ae6f7385c81e1fcea48d9eefd2e596/README.md)、[ComfyUI 示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/qwen_image/README.md) | 固定主体设定，分别控制环境和风格，优先改局部 | 跨版本不搬用参数，不用展示图给模型打分 |
| [分镜案例](https://github.com/LearnPrompt/awesome-seedance/blob/8e72f6d967a492b1f8e7ad280db91d8690d95583/docs/templates/en/storyboard-grid-to-video.md)、[H3 声画编排](https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md)、[Remotion 实践](https://github.com/remotion-dev/skills/blob/95b307d6c8b2de01548b5c8f8a1e396c18c83bbd/skills/remotion-best-practices/SKILL.md) | 用拼版检查构图、按时码拆解事件、分轨复核 | 内部预演、独立参考、导出成片分别验收 |

## 打包与回归

特定渠道的草稿、续写、改片、营销模板、音效与配音入口可另查[可选数据包](../examples/plugin-content/channel-guides/)。独立的审核清单按精确渠道和型号生效，未获宿主批准的内容不会自动参与。这份示例不占产品目录名额，也不进入效果排序。

1.4.0 需要支持扩展纯数据技能目录的宿主和打包程序。无服务权限、无依赖、仅含规范技能正文、定义与许可的独立 `agent-skill` 目录可含至多 128 项。旧宿主及其他包仍按 64 项核对。后续扩充先检查宿主兼容性、复用已有指南和工作流，保留旧 ID 的含义、作用域与模型绑定。改文档时提高文档版本，在新包版本生成文件清单，先提交 source，再把该提交固定到 recipe 并登记。旧版本、已生成制品和正式版本清单不随源代码修改。

以下为原始命令。按仓库约定在无配置文件的 PowerShell 7 中经 RTK 代理执行。测试和构建使用独立临时目录、已核对的宿主 CLI 和预先取得的 SHA-256，目标目录须为新路径。

```powershell
node scripts/registry.mjs check
node --test tests/product-skills.test.mjs tests/channel-guides.test.mjs tests/registry.test.mjs
node scripts/registry.mjs build $env:ORDIWEFT_PLUGIN_CLI $env:ORDIWEFT_PLUGIN_CLI_SHA256 $out
```

在配套 Ordiweft 宿主仓库使用准备好的离线内容和独立的合成 PostgreSQL 测试库（`ORDIWEFT_CONTENT_STATE`、`ORDIWEFT_MIGRATION_TEST_DSN`）。把 `ORDIWEFT_CREATIVE_SKILL_ARCHIVE` 指向生成的 `ordiweft-migrations--product-skills--1.4.0.zip` 绝对路径。以下测试覆盖默认上下文、工作流发现、精确渠道、短改写、旧快照、八个示例和动效路由。缺少前置环境导致的跳过应单独记录。

```powershell
go test -v -count=1 ./internal/store ./internal/httpapi -run '^(TestCreativeProductArchive|TestMotionProductExamples|TestBrowserMotionProductRouting)$'
```

构建产物未签名。发布和启用见[官方插件构建与发布](official-plugin-builds.md#产品技能)。
