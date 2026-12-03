---
name: prompt-magi
description: "Prepare MAGI-2 video references and prompts for a matched adapter and input mode."
metadata:
  label: "MAGI-2 参考素材与镜头"
  version: "1.0.1"
  domain: video
  models: ["magi-2"]
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/ordiweft-plugins/blob/655f8335390b894ace128fa0ac9757eb08da9cdc/native/apimart/README.md", "https://sand.ai/blog/magi-2", "https://platform.sand.ai/docs/create-generation/", "https://higgsfield.ai/creator-hub/help-center/ai-models/how-do-i-use-magi-2"]
---

# MAGI-2 references and shots

先查实际provider、model、mode与动态端口。以下接口事实只对应APIMart插件655f8335390b894ace128fa0ac9757eb08da9cdc；其它供应商需重新核对。MAGI-2正式版与Preview不可混为同一提示词契约，不强制套用旧重写器的global_layer/dynamic_layer JSON。使用自然语言描述目标画面、素材分工、动作、相机与声音。

## Input contract

- magi-2：纯文入口，不接媒体。
- magi-2-reference：最多10图/5视频/5音频、合计20，至少一项参考；可只输入音频。纯音频不能固定产品外观。
- magi-2-frames：最多2图，first_frame必需、last_frame可选；无视频或音频输入。与reference是不同执行项。
- 本插件投影为图片N/视频N/音频N；写promptBlocks时用真实资产的宿主promptToken。上游API字段交给当前适配器处理，不把Sand原生parts或其它供应商UI直接复制为APIMart参数。

## Reference production

复用prompt-video制作与读回流程。图片计划用 task.prepare 与实际 generationMode.intent，recipeSection 填 Reference production；显式 followCurrent 换版后重新读回。当前ReferencePlan自动绑定仅图片且最多8张；视频走真实节点及动态端口，音频不放入ReferencePlan。普通参考没有identity/motion/camera具名输入角色。所有原创配方为待实测建议，效果NOT_RUN；模型展示视频不能作为本项目验证记录。

### 产品展示：拿起并转动

**制作方法。** 以运动鞋为例，读取真实产品图P，核对鞋形、鞋带、材质、配色与标识。准备完整桌面场景图S，给手和产品留足活动空间。从已有素材选择包含“拿起→转向镜头”的连续视频V，分段读回抓握点、方向、节奏及相机运动。源物体大小或抓握方式不相容时更换参考；不能承诺参考能力等于机械动作重定向。需要构图图时，把P/S真实连接到上游图像节点，读回后再决定是否作为正式参考，避免重复与冲突。

**绑定。** 选择magi-2-reference。P、S图像边全局order0/1，V视频边order2；本例投影图片1/2和视频1。视频只负责动作，P负责目标产品，S负责场景；没有音频输入时不声称复用源音乐。下面是绑定成立后的模型文案，不是让Agent手写编号跳过真实输入。

```text
产品展示短镜头。图片1决定运动鞋的鞋形、材质、配色、鞋带与标识；图片2决定桌面和背景。视频1提供手拿起物体并转向镜头的动作顺序、抓握路径和节奏。目标物体使用图片1中的运动鞋。
一只手稳稳拿起鞋，保持合理接触，再缓慢转动，使鞋的外侧逐渐朝向镜头。鞋底、鞋面与标识随同一真实体积转动。相机只做一次缓慢推近，结束时产品完整、清楚地呈现在画面中央。
沿用图片2已观察的光线条件，使鞋面纹理可见。只需轻微接触与衣料声，无对白和背景音乐。
```

**读回。** 先确认V真的包含所需动作，再检查输出的抓握点、手指接触、转动方向、体积、鞋带和标识漂移，以及中途叠化或形状替换。记录具体失败时段，先修不匹配输入，再调整动作。每段少量清晰动作和一个运镜是本例建议，不是接口动作数限制。

### 确定首尾的产品镜头

用户明确改为指定起止构图时，将 P/S 接入上游制图节点，分别制作同一产品、台面与光线的完整F0/F1，选择magi-2-frames，两条真实图像边分别设referenceRole=first_frame/last_frame、全局order0/1，本例投影图片1/2。为新执行项重建真实输入边，保留原节点与源音轨，新节点移除原动作视频，不把两格拼图当两张帧。首图必需，不能照搬H3仅尾帧用法。

```text
画面从图片1开始，相机平稳移向图片2的结尾视角。产品与台面保持静止，物体透视、遮挡和背景视差随相机连续变化；保持相同结构、材质、标识和光线方向。结尾稳定在图片2构图，保留自然环境声。
```

首尾读回检查结构与光线相容性，输出再查中间过程；若中间形体漂移，先修两图不一致的结构与光线，再缩小视角变化。端点正确不证明中段正确。MAGI的References与Frames分工来自接口及集成方文档，本例镜头方案尚未实测。

### 舞蹈与企业场景迁移

多人舞蹈：先读连续动作片段，固定每人的身份对应；目标人物图提供外观，视频提供动作/队形，避免同时用冲突素材指定运镜。角色编号图仅供内部检查；任何多人逐拍精确性须另有实际输出证据。

企业片：选已确认的人物/场景/产品素材，按镜头分配；reference可绑定旁白，但只有真实听审或已核来源才能确认输入内容，输出语义须单独检查。故事板先作为内部剪辑计划；字幕、标识及必须原样保留的音轨优先沿现有确定性后期路径处理。每镜检查真实企业事实、产品接触与主体一致性，不编造认证或业绩。

通用失败条件：仅写标签无媒体边、frames混入音视频、未读像素就标passed、将音色参考说成原轨复制、将波形读回说成听审。素材缺失或能力不足时指出缺口，保留pending/unknown；不在没有生成输出时报告质量提升。

接口以固定 APIMart 插件为准。Sand 发布说明与原生文档用于辨别版本，Higgsfield 是该集成方的写作建议。

## Quick rewrite

In reference mode attach appearance and setting to the supplied image and movement to the supplied clip. In frames mode describe travel from the bound opening to the optional ending. In text mode describe only the requested action.
