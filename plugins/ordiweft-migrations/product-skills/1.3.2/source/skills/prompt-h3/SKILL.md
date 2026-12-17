---
name: prompt-h3
description: "Compose H3 base or full-reference prompts with explicit visual and voice provenance."
metadata:
  label: "H3 多模态镜头"
  version: "1.3.4"
  domain: video
  models: ["h3"]
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/SKILL.md", "https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/references/ref-en.txt", "https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md", "https://github.com/xurunxin/ordiweft-plugins/blob/655f8335390b894ace128fa0ac9757eb08da9cdc/native/apimart/README.md", "https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/references/base-en.txt"]
---

# H3 镜头与声音

1. 按当前通道 schema 核对画幅、时长、模式和素材。向 `capabilities.describe` 同传 `type`、`provider`、`model`，从 `modelInputPorts` 查动态音频端口。上游 API 不代表订阅或第三方也支持。
2. 先连真实资产。图、视频、音频共用冻结选区的全局 `order`，如四图 0–3、音频 4。改序用 `edge.patch` 的 `patch.order`，不重连或重建。预览须与批准顺序、角色一致。预算冲突先查参数与接线。
3. 正文按类别独立编号。保留宿主 promptToken，适配器转换标签。文件名或标签不能建立引用。`models.recommend.roles` 用宿主声明和预览角色，通用默认可省略，勿照抄 HTTP 的 reference_image 或 reference_audio。

先判断需要新生成什么。已有画面只改配音或字幕，优先复用画面另做声音或排版。只要片尾落版，先试原商品图合成。确需动作和对白时再按素材、口型与时长挑模式，按同一规格比较可用入口的实时费用，补图、旁白和返工分开核算。不要根据 Max 名称推断保真度。

## 提示词长度

计入连入正文和引用替换后仍须满足当前上限。单镜通常不超过 1800 字。英文描述主体一次，服装道具连续。每镜一个主动作，配合景别、运动和声音。按朗读时长拆密集台词。超限先删重复修饰和通用负面词，保留口型、原文对白、可见文字、时间点和完整编号。

## 图片与声音参考（Ref2VA）

按顺序写六个区段：
`subject_definitions`、`summary`、`retention_analysis`、
`detailed_description`、`overall_soundscape`、`non_diegetic_music`。

- 定义可见主体 `<Subject N>`；在定义中注明它来自哪个 `<Picture N>`。
  分镜图作为构图锚点时单独说明，角色设定图只用于身份、服装与造型。
- 定义每个 `<Audio N>` 的用途：保留原配音，或仅参考音色、节奏和情绪。
  音频编号与图片编号各自独立。不能把音色样本中的无关台词带入正片。
- `summary` 用实际用途标注，例如 `[reference generation + audio reuse]`。
  `retention_analysis` 逐项解释保留关系；视觉用 `fully_preserved` 等，
  音频用 `partially_copy` 或 `reference` 等。补音效时不能声称整段声轨原样复制。
- `detailed_description` 先明确实拍质感和光线，再写 `[Shot 1]`；
  后续剪切用 `[Shot 2] At 00:04.000, ...`，时间不得超出请求总时长。
  每镜交代景别、人物位置、动作变化、摄影机运动及同步声音。
- 说话人按本段实际发声顺序编号 `(S1)`、`(S2)`；可见角色写
  `<Subject 1> (S1)`，画外音明确 off-screen，编号全段一致。
  对白写成 `<d>[Chinese] 逐字原文。</d>`，明确音频与角色的绑定和口型同步。
- 环境声与物理音效写 `overall_soundscape`；配乐写 `non_diegetic_music`。
  计划后期用 music3 配乐时填 `N/A`，避免重复音乐。对白只在镜头正文出现一次。

分别核对真实输入允许的图片、音频数量、音轨格式、单段及合计时长和字节数。Lite 等只有图片的入口不能使用音频参考，不能靠标签补音轨。已授权的本地处理可给短台词补静音并保留原音轨与派生关系。音频需有宿主提供的供应商可读 URL，原作业结果未知时沿用原回执。

## 文本或关键帧模式

只写三个区段：`integrated_multimodal_description`、
`overall_soundscape`、`non_diegetic_music`。
首帧模式从实际首帧展开；首尾帧模式描述两帧之间可实现的动作。
关键帧与全参考模式不可混用；没有音频输入时不能声称复用了 Fish 配音。

## Reference production

按来源所列 APIMart 版本与执行时 schema 复核。制作与读回见 prompt-video。图片计划用 task.prepare、generationMode.intent 与本节，最多 8 图，followCurrent 换版后重读。范例为绑定后的投影，画面效果待实测（NOT_RUN）。

### 企业宣传片：人物、空间、产品与旁白

**接口事实。** MiniMax-H3与MiniMax-H3-Max的reference入口上限9图/3视频/3音频、合计15；音频须伴随视觉。各自-frames只收图像，首帧与尾帧均可选但至少一张，故支持只给尾帧。Context-IR产出文本，Regeneration属于原任务操作，都不能当作本例已生成视频。

**准备。** 核实宣传信息和三张来源图。重制时把原件传入图像节点，检查工作服、设备、商标及手与产品接触。带字幕或镜号的故事板只作内部检查。核对获准旁白的音轨、文本和时长。media.read_audio 提供波形、能量和已有 TTS 来源，不能替代试听或转写。无法核对时标 unknown，别猜台词。

**绑定。** 人物、空间、产品依次占全局边 0/1/2，旁白占边 3，投影为图片 1/2/3 和音频 1。三图可写入 ReferencePlan，音频须连最终节点的真实多模态端口，勿虚构 identity 或 voice 角色。此例无逐字稿，直接引用获准音轨。

```text
subject_definitions:
<Subject 1> is the engineer in 图片1, preserving the approved appearance and work clothes.
<Subject 2> is the workspace in 图片2, preserving its layout and visible equipment.
<Subject 3> is the demonstration unit in 图片3, preserving its shape, materials and markings.
<Audio 1> is 音频1, the approved Chinese narration by an off-screen narrator (S1).

summary:
[reference generation + audio reuse] A restrained documentary shot shows <Subject 1> placing <Subject 3> on its support inside <Subject 2>, accompanied by the approved narration.

retention_analysis:
<Subject 1>: fully_preserved - retain the defined identity and clothing.
<Subject 2>: partially_preserved - retain the real workspace, framing the relevant bench.
<Subject 3>: fully_preserved - retain the physical design and markings.
<Audio 1>: partially_copy - reuse the approved narration while adding quiet room ambience; the mixed soundtrack is not an unchanged copy of the source file.

detailed_description:
Natural documentary lighting. [Shot 1] Slowly push in as <Subject 1> sets <Subject 3> on the bench in <Subject 2>. Keep its shape and markings visible. The engineer stays silent while off-screen narrator (S1) finishes the original narration from <Audio 1>. End on a stable frame of the engineer and product.

overall_soundscape:
Quiet room ambience behind the narration; no competing voices.

non_diegetic_music:
N/A
```

六段都写在提示词中，按片长补细节。只借音色时用 audio reference 和 reference，写清新台词。含声视频不会自动成为独立音频参考。

**读回与修订。** 对照原件检查身份、场景、手部接触、标识、误开口和虚假事实。仅重制有问题的参考图或镜头。听审后才能判断台词、重复、截断或混音。旁白被截就调整镜长。需要原轨完全不变时，在后期对齐原轨并验收，标签无法保证逐样本复制。

### 只给尾帧：产品落版

如需制图，先将已核产品图接入上游图像节点，制作一张完整结尾成片F1：真实产品、台面和灯光正确，预留的字幕区可由后期排版。MiniMax-H3-frames或MiniMax-H3-Max-frames仅绑定这一图，实际边referenceRole=last_frame、全局order=0。它在本例仍是图片1，不是图片2或图片21；不补虚构首图，不把它误绑first_frame，也不增加音轨。按官方L2VA写作约定，在三个字段前增加图片时间对齐行并空一行；下例S.SS必须替换成当前有效时长、保留两位小数，Shot 1须对应本例最后一镜。这是提示词组织要求，不是新增HTTP字段。

```text
Frame alignment: 图片1 is the end frame of [Shot 1] at S.SS seconds.

integrated_multimodal_description:
[Shot 1] A realistic product shot starts with a close view of the product detail and slowly pulls back to the complete composition in 图片1, the supplied last frame. Keep the same product, tabletop and light direction. The product remains still as the camera reveals the surrounding space. End in the supplied composition with stable contact and readable approved markings.
overall_soundscape:
Quiet room tone; no speech.
non_diegetic_music:
N/A
```

此入口只约束已提供的尾帧，不能声称开场也已锁定；读回应检查中段产品体积、相机运动与最终构图。若开场也必须确定，再制作并绑定真实首帧，并将时间对齐行改为首图0.00秒、尾图实际结束时间。若仅有尾图却选择Seedance或MAGI首尾模式，必须补首图或改选适配的H3入口，不能借用本例绕过其校验。

多人动作以真实人物图和动作视频绑定Subject。接口依schema，精确动作与人物身份须按成片验收。

## Quick rewrite

Keep a single shot under 1800 characters when possible, and always within the current model limit after restoring input references. Shorten repeated subject descriptions and adjectives. Preserve dialogue verbatim, shot and end-frame timing, visible text, and all reference tokens and audio roles. Use the existing paragraphs and required fields only.
