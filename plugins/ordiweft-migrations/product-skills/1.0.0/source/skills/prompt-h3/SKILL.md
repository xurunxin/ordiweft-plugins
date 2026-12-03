---
name: prompt-h3
description: "Compose H3 base or full-reference prompts with explicit visual and voice provenance."
metadata:
  label: "H3 多模态镜头"
  version: "1.3.2"
  domain: video
  models: ["h3"]
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/SKILL.md", "https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/references/ref-en.txt", "https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md", "https://github.com/xurunxin/ordiweft-plugins/blob/655f8335390b894ace128fa0ac9757eb08da9cdc/native/apimart/README.md", "https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/references/base-en.txt"]
---

# H3 镜头与声音

先读当前模型 schema、连线次序和真实资产信息。只使用当前插件支持的模式；
不能把 API 能力直接当成订阅或第三方通道的能力。提示词不创建资源引用。
查生成节点端口时，`capabilities.describe` 同时传 `type`、`provider` 和 `model`，
以返回的 `modelInputPorts` 核对所选模型的动态音频输入；单独节点目录只描述基础端口。
先连接资产，再按实际输入的分类顺序分配引用编号；禁止只写文件名假装已引用。
连线 `order` 是所有图片、视频、音频共同的全局顺序，必须与模型决定冻结的选区顺序相同；
例如四图一音的图片边为0–3、音频边为4。提示词中的Picture与Audio编号各自独立，
不能因此把音频边重新设为order0。已有边需改序时用`edge.patch`及`patch.order`，
不重复`edge.add`覆盖，不删除或重建媒体。生成预览必须与批准引用的顺序和角色一致。
`models.recommend.roles`采用宿主manifest及实际预览中的角色，可省略默认通用角色；
不要把上游HTTP内容角色`reference_image`、`reference_audio`直接填成宿主引用角色。
预算输入冲突时核对实际参数、引用顺序和角色，未提交且未扣次数不等于需要增加预算。
TapNow、ComfyUI 等通道有宿主引用 token 时原样保留，由适配器处理原生标签。

先从当前模式确认画幅、时长、角色、动作、口型或画外音、音效和接续状态。
台词密集时先拆镜并估算朗读时长，不靠加速、删字或截断台词挤入单镜。
说明主体用英文；中文对白和画面文字保持原文。成年角色与服装、脸型、道具保持一致。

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

接口基线为APIMart插件655f8335390b894ace128fa0ac9757eb08da9cdc；以执行时schema复核。复用prompt-video已实现的制作与读回流程。图片计划用 task.prepare、generationMode.intent 与 H2 Reference production，最多8图；显式 followCurrent 换版须重读。本节构图、调度与参考制作方案均为待实测建议，效果NOT_RUN。下列图片/音频编号是绑定成立后的APIMart投影示例；写入时使用对应宿主promptToken，不能用<Subject N>、<Audio N>等内容标签代替真实媒体边。

### 企业宣传片：人物、空间、产品与旁白

**接口事实。** MiniMax-H3与MiniMax-H3-Max的reference入口上限9图/3视频/3音频、合计15；音频须伴随视觉。各自-frames只收图像，首帧与尾帧均可选但至少一张，故支持只给尾帧。Context-IR产出文本，Regeneration属于原任务操作，都不能当作本例已生成视频。

**制作方法。** 确定一条已核宣传信息，准备人物E、企业空间L、产品P三张真实来源图和获准旁白N。需要重制场景图时，将原素材实际送入上游图像节点，核对工作服、设备、标识、手与产品接触关系。旁白准备应核对实际音轨、文本及长度；media.read_audio仅提供波形/能量和已有TTS来源，不能代替听审或ASR。缺少语义验证能力时保留unknown或使用已核来源文本，不能猜台词。带字幕排版和镜头编号的故事板留作内部检查。

**绑定。** E/L/P图像边全局order0/1/2，旁白音频边order3；投影图片1/2/3与音频1。查当前动态端口后连接；无须虚构identity或voice输入角色。三图可记录制作与检查，音频不能写入当前ReferencePlan；含音频的最终节点走真实多模态端口路径。范例使用全参考六段，标签表示创作意图，不是接口的保真保证。示例只有音轨，没有逐字稿，旁白直接引用音轨；需要原声逐字、完整保留时，在后期对齐原轨。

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
The video has a natural documentary look and credible workplace lighting.
[Shot 1] Begin in a medium-wide view of <Subject 1>, the bench and <Subject 3> inside <Subject 2>. The engineer gently places the unit onto its support and releases it after stable contact. Keep the product clearly visible while the camera makes one slow forward move. The support stays on the bench and the product keeps the same structure throughout. The engineer looks toward the camera without speaking. Off-screen narrator (S1) uses the existing narration from <Audio 1>. Allow it to finish and keep the original track for the final edit. Keep the actual workspace without inventing extra awards, certifications or technical data. End on the engineer and product in a stable composition.

overall_soundscape:
Quiet room ambience behind the narration; no competing voices.

non_diegetic_music:
N/A
```

此例是压缩写作示范；正式正文依实际镜头与片长补充必要细节，并遵守宿主提示词长度限制。六段是prompt内部组织，不是新增六个HTTP请求字段。若只借音色而非复用音轨，改为audio reference、reference并说明新台词，不能沿用“原轨复制”描述。普通视频含声音不自动创造独立音频参考。

**读回与修订。** 输入核对人物、企业场景、产品结构和获准旁白来源。输出逐段检查接触、手指、产品标识、人物是否被错误安排说话、是否生成虚假企业事实；手部接触或产品标识冲突时重制对应图，旁白被截时调整分镜时长。有真实听审能力才判断台词逐字、截断、重复和声音关系。仅核对源文本不能证明输出声音合格。需要原音轨完全不变时，使用现有后期路径复用原轨，并单独验收混音；模型生成不得报告逐样本复制成功。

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

多人动作变体可用全参考绑定真实人物图和动作视频，再以稳定Subject对应描述来源与动作；可用性依schema，人物身份及精确舞步均待实测。接口取自固定插件 README；写作约定取自 H3 官方 base/ref，Comfy 社区材料仅作经验参考。通过输入读回与接口校验不代表生成质量已通过。

## Quick rewrite

Separate subject, motion and voice sources. Preserve supplied end-frame timing, dialogue and audio roles.
