---
name: prompt-seedance
description: "Plan Seedance shots, keyframes and reference roles against a matched installed adapter and mode."
metadata:
  label: "Seedance 首尾帧与参考运镜"
  version: "1.2.2"
  domain: video
  models: ["seedance"]
  scopes: ["canvas"]
  sources: ["https://docs.volcengine.com/docs/ark/seedance-2-0-prompt-guide?lang=zh", "https://docs.byteplus.com/en/docs/modelark/seedance-2-5-prompt-guide", "https://github.com/LearnPrompt/awesome-seedance/blob/8e72f6d967a492b1f8e7ad280db91d8690d95583/docs/templates/en/storyboard-grid-to-video.md", "https://github.com/xurunxin/ordiweft-plugins/blob/655f8335390b894ace128fa0ac9757eb08da9cdc/native/apimart/README.md"]
---

# Seedance shot instructions

Name the actual mode and purpose of each reference. A first frame sets the opening. A last frame constrains the ending. Describe feasible motion between them, preserving the supplied framing when required. For full reference, distinguish primary subject, action or camera reference, identity reference, and sound. Keep editing and extending an existing video separate from borrowing its motion for a new shot.

In the Ark adapter, resolve reference order and mode using the effective model. Use live conditions to check audio-only eligibility, asset requirements and runtime limits for the specific 2.0/2.5 variant and channel. For TapNow or another adapter, use its corresponding reference documentation and tokens. Keyframe mode with an attached dialogue track needs a different supported mode or a separate finishing step. A channel that cannot transmit the audio must give a specific reason.

Example: «首尾两帧已接线。人物一步走到修理台，右手放下扳手，末帧停在台灯旁。镜头沿工作台平移，保持工装和室内色调。» Check both actual frame bindings, mode and duration. For example-driven motion, mention what the attached video contributes and which person or location comes from the attached image. Avoid hard-coded input numbers in prose when the host can resolve tokens.

## Reference production

For a matched Seedance keyframe mode use the Reference production workflow from prompt-video. Compare the two separate frames for identity, costume, geography and plausible travel time. When the channel decides first/last by position, bind the opening first and the ending second. Verify the actual channel's input mode again with both assets present. A camera-only instruction does not create a camera input port. Keep the annotated rehearsal internal and describe the lateral camera move and stationary subjects separately. Use an actual motion reference only in a mode that accepts it.

以下适用于已匹配的 APIMart Seedance 入口；接口基线为 ordiweft-plugins@655f8335390b894ace128fa0ac9757eb08da9cdc。执行时以当前启用插件的 schema 为准。复用 prompt-video 的参考制作流程；本节的构图、人物映射和镜头方案均为制作建议，生成效果 NOT_RUN。图片计划用 task.prepare，mode 取当前 generationMode.intent，recipeSection 精确填 Reference production；视频、音频走真实动态端口。

默认固定资产；显式 followCurrent 后活动版本改变须重新读回。核对 settings.provider/modelId、generation-input 边及真实 fromPort/toPort。用真实 nodeId/assetId 读回后再绑定；所有示例中的图片/视频编号都是“真实绑定成立后的投影示例”，写入 promptBlocks 时使用对应资产的宿主 promptToken。单凭编号、文件名或描述不会创建输入。普通参考不设置 identity/motion/camera 等虚构输入角色。所有白模、箭头、编号拼页先作为内部预演；成片首尾图必须分别输出为干净的独立画面。

### Seedance 2.0：多人舞蹈

**接口事实。** seedance-2.0、seedance-2.0-fast、seedance-2.0-mini 的 reference 上限为9图/3视频/3音频、合计15；音频必须伴随至少一张图或一段视频。各自的 -frames 入口只收首尾图，first_frame 必需、last_frame 可选，不接视频或音频。不得把2.5的纯音频或更高参考上限套到2.0；hidden face 条目不属于本配方默认入口。

**制作方法。** 以六人舞为例，先分段读真实动作视频，确认六人的开场位置、移动方向、交叉和收束动作。用源片段开场位置建立D1–D6身份，交叉后不重新按左右编号。记录源与目标对照表 D1→A、D2→B、D3→C、D4→D、D5→E、D6→F。逐项核对源列来自同一视频，目标列来自六张目标图；缺人或对应不明先返修。准备目标A–F的六张独立全身图和一张舞台图，逐张核对服装、肢体、地面与光线；已有合格图直接复用，缺图才沿现有图像节点制作。带人物编号的队形图仅供内部检查。若导演产物只有PNG，不能宣称已制作动态动作视频。

只有造型图时可以准备保留外观的齐舞镜头。复刻排练需要已连线、已读回的动作视频；缺失时在候选说明中指出，保留舞步与队形待定。

**最小绑定。** 本例要分别控制六人身份，因此使用7图+1视频；仅需要整体舞蹈气氛时应减少身份资产。目标A–F六张人物图的真实图像边全局order为0–5，分别对应源视频D1–D6；舞台图为6，动作视频为7。图像投影为图片1–7，视频投影为视频1。通过当前动态端口连接，普通reference不填首尾角色。此混合输入不能整体塞入仅图片的referencePreparation自动绑定入口。源视频含声音不代表已绑定独立音频；本例音乐留给后期，不能声称已复制原音乐。

下例仅适用于已观察到“横向踏步→队形变化→收束”的片段；源动作不符时先据实改写。

```text
一个连续的六人群舞镜头。舞者A至F分别采用图片1至图片6的外观与服装，舞台采用图片7。视频1提供群舞动作顺序、整体节奏和队形变化；目标人物与舞台使用上述图片。
视频1开场从左至右标记源舞者D1–D6。动作对应 D1→A、D2→B、D3→C、D4→D、D5→E、D6→F；转身与交叉后仍保持此身份对应。开场为能看清六人全身的正面全景，先完成横向踏步，再进入中段队形变化，最后回到收束站位。每人保有抬臂与移动空间，鞋底接触地面可见。相机保持完整舞台的连续视野。六人的外观、衣服及人数保持一致。只需自然脚步和衣料声，背景音乐由后期添加。
```

**读回与修订。** 输入检查七张图与视频的真实版本、动作人数和身份对应。输出检查开场、交叉、遮挡、转身和收束各时段的人数、身份交换、肢体、滑步与队形遗漏；仅首尾相似不能证明中途合格。记录失败人物与时间段，优先修正冲突参考或简化该段编舞。没有逐关节控制或分人合成工具时，明确其缺口；不承诺精确动作迁移，不用反复抽样代替修正依据。

### Seedance 2.5：产品展示与独立关键帧

**接口事实。** seedance-2.5 的reference上限30图/10视频/10音频、合计50；seedance-2-5-flash 为10/5/5、合计20，两者均允许仅音频。准确的Flash ID含 seedance-2-5-flash。对应 -frames 仅接1–2张图片，首帧必需、尾帧可选；2.5投影使用@图片N/@视频N/@音频N。最大容量不是推荐把素材填满；图片计划最多自动绑定 min(模型图片上限,8) 张。

**制作方法。** 读取真实产品照片，确定轮廓、接口、标识和材质。把产品源图实际接到上游图像制作节点，制作F0左前视角与F1正前视角：同一产品、同一台面、同一光源，分别导出完整单画面。两图应能以连续的小幅相机移动连接；未知背面不能凭空补成已确认设计。比较图、说明字和箭头留在工作预览中。源产品图是制作依赖，不自动成为下游第三张视频输入。

**实际绑定。** seedance-2.5-frames（或明确选中的seedance-2-5-flash-frames）：通过当前动态端口建立两条真实图像边，F0为referenceRole=first_frame、F1为referenceRole=last_frame，全局order0/1。宿主token编译后本例为@图片1/@图片2。单独尾图不成立；不能向此节点追加产品源图、动作视频或旁白。需要音轨时使用已有后期路径，或在说明首尾匹配约束变化后改用支持音频的reference入口。

```text
从@图片1的完整产品画面开始，到@图片2的完整产品画面结束。单个连续镜头，相机从产品左前方缓慢移动到正前方，产品与台面保持静止，透视、遮挡与背景视差随相机位置连续变化。
保留同一产品的轮廓、材质、开孔与标识，保持光源方向和台面一致。表面高光自然变化，结尾平稳停在尾帧构图，产品完整可见。画面呈现实物展示过程，只保留轻微环境声。
```

**读回与修订。** 先对照F0/F1的产品结构、标识、投影、比例和运动可行性，再看输出中间视角、接触、变形、叠化重影及静态缩放。标识在两端正确而中途错误仍应记录。首尾物理冲突时修帧；“小幅视角”是待实测的降复杂度建议，不是模型硬阈值。

**企业宣传片变体。** 先把已核企业素材整理为厂区、操作、产品三个镜头目标；宫格页用于内部安排剧情，正式画面对齐使用分别完成并读回的独立图。官方2.5指南区分宫格剧情参考、独立关键帧参考和真实first_frame/last_frame角色；在普通reference里写“作为首尾”不等于设定了首尾角色。带标注工作图不可直接绕过宿主working_preview限制。

若需要旁白参考，选普通reference，绑定三张场景图及一条已核旁白：图片边order0–2、音频边order3，投影为@图片1–3与@音频1。音频走真实动态端口，不放入ReferencePlan。示例：

```text
按@图片1、@图片2、@图片3的顺序组织厂区、操作与产品展示三个镜头。各图提供对应场景与主体；镜头之间保持工作服、产品外形和光线风格一致。旁白采用@音频1中已核定的内容，作为画外音，画面人物无需开口。镜头节奏为完整旁白留出时间；企业标识、数字和字幕以已确认素材为准。
```

输出旁白须另行听审，未覆盖时段记 unknown；时长不够先调整分镜或另行混音。只有实际语音内容已核、当前时长选项足够时才使用此例；原轨必须不变时另保留源轨作确定性混音。允许纯音频不代表可锁定企业外观。视频参考不自动代表编辑/延长：-edit/-extend 是手动选中的独立入口，只接必需的source_video；draft/转正沿原任务契约，本配方不触发这些操作。

来源层级：插件固定 README 与 schema 定义接口；Seedance 官方指南指导写作；LearnPrompt 分镜页仅作社区参考。官方写作建议与本节原创配方都不能替代实际效果验收。

## Quick rewrite

Describe who moves, how the camera moves and what remains fixed. Retain every dancer-to-person mapping. For bound frames describe the transition between those endpoints. Keep ordinary narration attached to its original audio reference.
