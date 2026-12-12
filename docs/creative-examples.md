# 从用户原话选择创作方法

这 31 个例子对应[小梭主包的模型指南](product-skills.md)。先看原件、最后要交什么，再核对实际渠道。下文的制作片段为新写的示例，便于比较思路。用户只问方法或价格时，停在解释或只读报价。

## 同一句要求，素材不同，路线也不同

以「做一条十五秒竖屏新品广告，片尾写『周六开售』」为例。

1. 已有合格的十五秒竖版视频，先检查安全区与末尾停留时间。只加文字和导出时不生成新镜头。
2. 已有产品图、开箱实拍和配音，先按录音实长排开箱时段。如果只缺一个收尾镜头，核对商品图和可用转场。现有素材能定格收尾时优先复用。必须补镜才为这段询价。
3. 手里只有产品图且包装不可变，先定脚本、时码与拍摄角度。需要精确落版就分别核对首尾输入，普通主体参考只约束外观。能直接用原图的镜头不额外生成设定。审核补拍镜头后剪接，片尾字层和标识使用原件。最后读回竖屏尺寸、十五秒时长、台词与导出文件。
4. 如果工作包含新的图片、视频和配音，分别列出按次或按秒的总量和费用。样片可交付时抵一份。已有可用版本、共享参考和原任务预留只算一次。尚未报价的生成步骤要单列，不能拿局部报价承诺整条片子的费用。

## 怎么看下面的例子

每个小节链接到准确的技能 ID。先以实际模型、模式、角色和参数为准，再查厂商或项目说明。社区案例提供写法与检查角度。跨版本或跨家族借用的部分会单独标明。案例没有用于推算成功率、授权、价格或支持的参数，也不会把第三方脚本加载到客户端。

## 图像与设计

### [GPT Image](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-gpt-image/SKILL.md) · 只替换海报的窗外天气，包装和价格不能变

若能分层先换背景。需要生成时交原图并说明「只将窗外晴天换为小雨。保持窗框、瓶身、桌面反光和商品位置」

叠对非编辑区，原标识与价签可直接回贴。不可变区域有像素级要求时交给蒙版和排版工具。

[厂商说明](https://developers.openai.com/api/docs/guides/image-prompting?model=gpt-image-2.6) · [社区示例](https://github.com/jamez-bondos/awesome-gpt4o-images/blob/3ed4dbb0f1ae6f7385c81e1fcea48d9eefd2e596/README.md)　早期图像编辑案例可借用分区描述，不能由此断定新版本的编辑精度。

### [Gemini Image](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-gemini-image/SKILL.md) · 让同一角色在两处新场景出现

把定稿图作为人物依据，第二张只提供场景。「保留左眉痣与蓝围巾，站在站台右侧，傍晚侧光来自左方」

没要求转面时不另做设定。先看五官和光向，再决定是否复用为下一张的参考。

[厂商说明](https://ai.google.dev/gemini-api/docs/image-generation) · [社区示例](https://github.com/PicoTrex/Awesome-Nano-Banana-images/blob/2558bf0bb825be150c5d1aeab918cd90004882d3/README.md)　借用主体与环境分工。张数上限和人物保持能力须按具体版本核对。

### [Qwen Image](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-qwen-image/SKILL.md) · 一张带中文短句和营业时间的店门图

先分区域。「玻璃门上沿写『早春茶会』，右下角小牌写『周六 10:00』。门中央留空」

逐字复核日期、标点和层级。营业时间易改，可先出空门牌，另排字。

[厂商说明](https://help.aliyun.com/zh/model-studio/qwen-image-3-0) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/qwen_image/README.md)　本地工作流展示文生图和编辑的不同入口。接入渠道未必暴露同样的控制项。

### [Seedream](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-seedream/SKILL.md) · 纸艺风格的同款新品做三幅陈列图

复用原商品和统一色板。分别给三张图指定场景与构图。「卷纸边缘投下短影，瓶子正面朝前，右上留文案区」

核对三份独立原图和包装几何。只变画幅时先检查能否裁切复用。

[厂商说明](https://docs.volcengine.com/docs/ark/seedream-4-0-5-0-prompt-guide?lang=zh) · [社区示例](https://github.com/ai-boost/awesome-image-video-prompts/blob/3ebc207921802bae4518d1eeb05d193beeff6405/README.md)　借用纸材、边缘和投影的拆写方式。示例版本不作为当前渠道版本或批量能力依据。

### [FLUX 图像](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-flux/SKILL.md) · 只把椅垫从布料改成皮面

原图走可编辑入口。「保持坐垫曲线、木框和机位不变，椅垫改为哑光棕色皮革，沿边可见缝线」

先比较边界、褶皱和木框。入口只接受文本时改选能保留原图的编辑方式。

[厂商说明](https://docs.bfl.ai/kontext/kontext_image_editing.md) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/flux/README.md)　借用示例中输入图与生成工作流的区分。节点图与模型权重不直接移植。

### [H3 Image](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-h3-image/SKILL.md) · 两张参考合成庭院里的展台概念图

图一给展台形状，图二给院落空间。说明「石路在前，展台位于两树之间。左侧空出迎宾区域」

检查遮挡、比例和空间关系。平面图的精确尺寸应保留设计原件。

[项目说明](https://github.com/MiniMax-AI/MiniMax-H3-Image/blob/40850901ab938303b5274122b5f305ebc5b75c80/skills/h3-image-prompt-writing/SKILL.md)　按厂商说明核对可用参考和写法。

### [可灵图像](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-kling-image/SKILL.md) · 四格故事要做一张整版，主角保持不变

按阅读顺序写「左上推开门，右上看见雨，左下撑伞，右下走入街道」。统一雨衣和门框颜色。

确认要求是一张拼版还是四个独立文件。要单幅原件时逐张核对，不靠放大裁切充数。

[厂商说明](https://kling.ai/quickstart/kling-image-4-user-guide) · [社区示例](https://github.com/EvoLinkAI/awesome-ideogram-4.0-prompts/blob/cdaad2568d20748a0073cca5f5c4803569798e9e/README.md)　跨家族借用四格叙事的布局方法，不推定可灵有相同的控件。

### [万相图像](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-wan-image/SKILL.md) · 两只不同花纹的猫同框，后续只改靠枕

在实际支持的多图或编辑模式里注明 A 猫在左、B 猫在右。定稿后仅改蓝色靠枕，其他区域沿用。

看花纹和左右位置是否互换。只有一处改动时先裁小修改范围，避免从头重画。

[厂商说明](https://help.aliyun.com/zh/model-studio/wan2-7-image)　图像编辑按图像入口核对。同厂视频工作流不能证明图像能力。

### [Midjourney](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-midjourney/SKILL.md) · 先探索书封的冷暖两种方向

锁定同一主体、构图与媒介。只改一个变量。「海岸灯塔，木刻肌理，大面积负空间」。分别试冷灰蓝和暖赭色。

有获准的两版探索预算才分两次。标题、书脊与出血线放回排版文件。

[厂商说明](https://docs.midjourney.com/hc/en-us/articles/32180011136653-Style-Reference) · [社区示例](https://github.com/willwulfken/MidJourney-Styles-and-Keywords-Reference/blob/1e54e7ffd4b6a9a2afc6de83bcfcff962619f299/README.md)　借用按色彩、媒介逐项比较的方法。旧版色彩词典不能保证当前版本复现。

### [Z-Image](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-z-image/SKILL.md) · 为花店生成一张街拍气氛图

写可见事实。「阴天漫射光，旧木门半开，白底黑字招牌『初叶』，水桶在门外右侧」

把招牌放大逐字读。客户已有标准店标时优先贴回原件，另核编辑入口。

[项目说明](https://github.com/Tongyi-MAI/Z-Image) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/z_image/README.md)　本地示例仅作流程参考，不能把本地采样参数带入托管渠道。

### [Ideogram](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-ideogram/SKILL.md) · 活动标题和标志要合成一张海报

把标题原文、位置、阅读顺序分别写明。「上方只排『河畔夜市』，灯串沿两侧垂下，底部留空」

核查是否增字或错字。票价、日期和名单多次变更时放在单独文字层。

[厂商说明](https://docs.ideogram.ai/prompting/text-in-images.md) · [社区示例](https://github.com/EvoLinkAI/awesome-ideogram-4.0-prompts/blob/cdaad2568d20748a0073cca5f5c4803569798e9e/README.md)　社区示例展示排印与图形同构。网页参数与字体可用性另查。

### [Recraft](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-recraft/SKILL.md) · 一套三个可缩到 20 像素的导航图标

统一描边、圆角和负空间，分别画「指南针、书签、时钟」。相同视角，单色，视觉重量一致。

按实际像素查看线条分离度。需要可编辑 SVG 时校验文件内的路径和格式，套图预览只用于选方向。

[厂商说明](https://www.recraft.ai/docs/api-reference/models/recraft-v4-1.md) · [社区示例](https://github.com/freebeatfit/awesome-recraft-prompts/blob/bdc22ed02a9ece64f3d185cf3ba5dd99fa4b0271/README.md)　借用小图标成组检查的方法。一张九宫格不等于九个可编辑源文件。

### [Grok 图像](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-grok-image/SKILL.md) · 为横幅换成夜景，保留原招牌

区分新画面与保留区。「天色转为深蓝，橱窗暖光在石路反射。原招牌位置、文字和门面不动」

核对改动范围，精确招牌用原有素材。文生图和原图编辑分别查可用入口。

[厂商说明](https://docs.grok.com/developers/model-capabilities/images/editing)　使用图像说明。视频案例里的镜头动作不能代替原图编辑。

## 视频与镜头

### [Seedance](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-seedance/SKILL.md) · 商品从封闭到打开，镜头必须落在两张定稿上

检查两张原图的画幅、台面、光向和铰链位置。按首尾角色绑定。「盒盖从前缘抬起，镜头小幅推近，停在图二构图」

分镜拼版只用来讨论。实际首尾入口必须接受两张独立原图。只有主体参考时先说明无法锁定端点。

[厂商说明](https://docs.volcengine.com/docs/ark/seedance-2-0-prompt-guide?lang=zh) · [社区示例](https://github.com/LearnPrompt/awesome-seedance/blob/8e72f6d967a492b1f8e7ad280db91d8690d95583/docs/templates/en/storyboard-grid-to-video.md)　借用从格子拆出镜头节拍的思路。拼版不会自动成为多份独立输入。

### [MiniMax H3](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-h3/SKILL.md) · 产品介绍中，人说完一句话再把杯子递出

按时间标出动作和说话人。「小林说『请尝一口』。话音落下后右手把杯柄转向来客，背景只留风声」

逐句听原话，核对嘴形、手指和杯柄。已有正式配音先对时码，避免再生一条冲突人声。

[项目说明](https://github.com/MiniMax-AI/MiniMax-H3/blob/199b7d0e1fd95e7b3eafa8c15eca692534142427/skills/h3-prompt-writing/SKILL.md) · [社区示例](https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md)　借用按时间组织对白与动作的方法。每种素材的数量和引用形式看当次入口。

### [可灵视频](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-kling-video/SKILL.md) · 同一舞者准确复现一段转身动作

把人物外观与表演轨迹分开。动作模式若可用，分别绑定角色图和授权动作原片。「从右向左转身，停步时面向镜头」

只要自然转身可以先比较普通图生视频。指定必须复刻时不能用文字动作代替真实来源。检查手脚和遮挡。

[厂商说明](https://kling.ai/quickstart/motion-control-user-guide) · [社区示例](https://github.com/flaqai/awesome-kling-4-0/blob/85dc22c779a63c4a4fe657d337f014de7da904d7/README.md)　社区按人物、摄影机和环境拆写动作。版本号和自定义分镜能力另核。

### [Veo](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-veo/SKILL.md) · 给一段雨夜街景配同步的脚步声

「低机位跟随一双雨靴向前一步。落地时有清楚的水声，远处持续轻微车声」。把要听到的声音与镜头动作对齐。

核对是否开声、可用时长及原声权利。用户已给成品音轨时按已有音轨剪，不重复配乐。

[厂商说明](https://cloud.google.com/vertex-ai/generative-ai/docs/video/video-gen-prompt-guide) · [社区示例](https://github.com/Rylaispirit/cinematic-video-prompt-skill/blob/389c193cecafa6118989a2938b7cedc49be2456b/README.md)　通用摄影案例可借用一个短镜头聚焦一个主动作的做法，按作品节奏调整。

### [MAGI](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-magi/SKILL.md) · 一条十秒产品短片，需要三个清楚切点

先在表中标明开箱、取出、使用、停留四段的起止状态。把提示音对到取出时刻，最后给片尾标识留时间。

精确到帧的剪点放到时间线。已有合格片段只补缺的段落，比较单段补拍与整条重做的费用。

[厂商说明](https://platform.sand.ai/docs/create-generation/) · [社区示例](https://github.com/smixs/visual-skills/blob/45c37ece53d56524979c09b03e45d5a83c1b1a28/README.md)　借用按叙事需求决定剪点的思路。多镜头控制须看本版接口。

### [万相视频](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-wan/SKILL.md) · 有角色定稿和街景参考，镜头绕到人物侧面

说明两份素材各管什么。「主角站在路边，镜头从正面绕到右侧。保持帽檐形状、街灯方位和风向」

先查模型和通道支持的参考种类。图一管外观不等于第一帧锁定。核对转到侧面后的衣着、发型和透视。

[厂商说明](https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/wan/README.md)　借用文本、图像和视频条件分开的本地流程。Wan 不同代际的模式和音频功能分别核对。

### [HappyWan](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-happywan/SKILL.md) · 根据现有片段再延长一个完整动作

用真实原片或可续作的原回执。记下末尾站位、朝向、光线和音轨。「沿同方向走到门边，抬手敲门，动作后停半拍」

续拍、编辑和从头生成分别比较。核对边界重复帧及原声衔接。缺原回执时不冒充原任务续作。

[厂商说明](https://help.aliyun.com/zh/model-studio/happywan) · [社区示例](https://github.com/OSideMedia/higgsfield-ai-prompt-skill/blob/e90ed07753b879bb6be157a7cb12e3043a2cbe6f/README.md)　借用主体外观与运动信息分开的方法。续拍能力和输入按百炼实际声明。

### [FLUX 视频](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-flux-video/SKILL.md) · 首帧是雨后玻璃，末尾需要看清窗外

原帧写清可见状态。「焦点从玻璃上的水滴移到窗外路牌，机位固定，最后两拍字牌稳定」

需严格落在指定末帧时检查是否有端点入口。若已有原片且只改区域，先查原片编辑，保留时序。

[厂商说明](https://docs.bfl.ai/guides/prompting_video_overview.md) · [社区示例](https://github.com/Rylaispirit/cinematic-video-prompt-skill/blob/389c193cecafa6118989a2938b7cedc49be2456b/README.md)　借用景深和镜头语言。焦点转移属于描述性要求，不能声称存在对应参数。

### [Grok 视频](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-grok-video/SKILL.md) · 从一张花苞照片做简短的开花动效

以主体为中心。「开始花苞闭合，中间外层花瓣松开，最后花心露出并停住。相机不移动」

检查首尾留白和花瓣形变。要修改现有视频时需真实的改片模式。只想延长停留可用剪辑。

[厂商说明](https://docs.grok.com/developers/model-capabilities/video/generation) · [社区示例](https://github.com/flaqai/awesome-grok-imagine/blob/5791c2f98fc70ffef4d24589b1258609079b5f9d/README.md)　借用起始、变化和收束三个节拍。示例秒数不能强制渠道输出同样时长。

### [LTX Video](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-ltx-video/SKILL.md) · 分镜中人物开门、进屋，再说一句话

按可见先后写动作和原句。先说明中景和进门方向，再说明门合上后谁说什么。已有首帧先核角色朝向。

确认是否可用多张引导图和对白声轨。无法独立控制剪点时拆镜，拿已有音频复用并检查总时长。

[厂商说明](https://docs.ltx.io/api-documentation/implementation-guides/prompting-guide) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/ltxv/README.md)　本地有单图与多引导图两种示例。托管入口的代际、图数和音频能力独立核实。

### [Gemini Omni](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-gemini-omni/SKILL.md) · 保留原片表演，只把墙上的海报换成新海报

核实原片编辑入口，按角色区分源视频与替换图。「墙面位置和透视不变，人物经过时仍遮住海报，保留原镜头时序」

检查每次遮挡前后、反光和原声。平面可跟踪时先比较直接合成，精确文案沿用原设计。

[厂商说明](https://aistudio.google.com/docs/omni.md) · [社区示例](https://github.com/OSideMedia/higgsfield-ai-prompt-skill/blob/e90ed07753b879bb6be157a7cb12e3043a2cbe6f/README.md)　借用分离运动来源和外观来源的原则。实际能否编辑要看本次 API。

### [海螺](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-hailuo/SKILL.md) · 低角度拍滑板沿弧线滑入画面

「滑板从左侧沿弧线进入，摄影机平行移动，在落地时保持能看到前后轮」。用实际起始画面固定人物和场地。

检查滑行方向、轮子接地和切边。专用运镜标签只在渠道支持时用，否则描述可见的运动。

[厂商说明](https://platform.minimax.io/docs/api-reference/video-generation-i2v.md) · [社区示例](https://github.com/Rylaispirit/cinematic-video-prompt-skill/blob/389c193cecafa6118989a2938b7cedc49be2456b/README.md)　通用镜头案例可借用跟拍与平移的区分，避免叠加互斥机位。

### [PixVerse](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-pixverse/SKILL.md) · 让画中的风筝飞到另一张实拍海边的构图里

先分清是融合两个参考，还是必须从图一落到图二。前者写各自提供的内容，后者比较前后位置并指定过渡路径。

核对模式、图片顺序和实际图数。端点差异太大时先看能否调整构图，再考虑增加过渡帧。

[厂商说明](https://docs.platform.pixverse.ai/reference-to-video-fusion-43051214e0.md) · [社区示例](https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/ltxv/README.md)　跨模型借用拆分引导图用途的思路，多段转场以 PixVerse 的单独能力为准。

### [Vidu](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-vidu/SKILL.md) · 两位固定人物同框交接一把雨伞

为人物分别指定参考与左右位置。「左边蓝衣人伸出伞柄，右边灰衣人握住后接过。两人始终可见」

检查交接前后手指、伞柄朝向与身份互换。若要求两端定稿，重新核对是否可指定首尾。

[厂商说明](https://platform.vidu.com/docs/api-reference/video-models/vidu-q3/reference-to-video.md) · [社区示例](https://github.com/flaqai/awesome-kling-4-0/blob/85dc22c779a63c4a4fe657d337f014de7da904d7/README.md)　跨家族借用双人位置和视线固定的方法。不能照搬其他产品的引用语法。

## 配乐

### [MiniMax Music](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-music3/SKILL.md) · 片头有旁白，片尾才需要情绪升高

按段写用途。「前段钢琴单音，留出人声位置。中段加入柔和弦乐。末尾在标识出现时收束」。先查纯音乐模式。

听辨是否意外出现人声、是否盖住台词。沿用已授权的片头，不因微调片尾而重生整曲。

[项目说明](https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md) · [社区示例](https://github.com/suno-ai-farm/suno-prompt-engineering-guide/blob/638ca8c80a3c16375dec472a6c5e39c65c6e9a80/README.md)　跨模型借用分段、配器和动态安排。标签和歌词字段按实际文档。

### [Suno](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-suno/SKILL.md) · 给原词做两段有反差的流行小样

歌词原文单放，曲风描述写「主歌低声近唱，木吉他轻扫。副歌加入和声和鼓点，末句收回到独唱」

只需纯配乐时核对纯音乐开关。确认按次能返回几份，检查重复段、原词和尾音。

[厂商说明](https://help.suno.com/en/articles/2415873) · [社区示例](https://github.com/suno-ai-farm/suno-prompt-engineering-guide/blob/638ca8c80a3c16375dec472a6c5e39c65c6e9a80/README.md)　借用情绪曲线、配器和段落安排。拍速与调性属于创作意图，须回听核实。

## 人声

### [Fish Audio](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-fish-audio/SKILL.md) · 两个角色轮流说话，不能改动台词

按真实绑定的说话人拆分原句，表演要求与朗读内容分开。用两人交接处的一段连贯原文核对停顿。

检查专名、数字、换人和意外读出的标记。只返工有问题的段落，保留原有合格音轨。

[厂商说明](https://docs.fish.audio/features/text-to-speech/drama-3)　结构和说话人语法依 Fish 具体模型与已绑定音色。

### [音色设计](../plugins/ordiweft-migrations/product-skills/1.3.0/source/skills/prompt-voice-design/SKILL.md) · 先选一个轻柔清晰的讲解音色，再考虑整段配音

用含专名、数字和停顿的短原句，固定文本与读速，只改变一项音色特征。已有合适且获准的声音直接朗读。

语音试听、保存音色与正式合成分开核权和计价。没有听到原声时只确认文件规格。

[厂商说明](https://platform.minimax.io/docs/api-reference/voice-design-design.md)　试听与正式朗读按不同入口核对，命名或保存长期声音另查权限。
