---
name: workflow-product-visual
description: "为电商产品、品牌包装、上新主视觉、广告物料制作系列海报或详情页。先核对商品与准确文案，复用底图，按版位分别合成和校对。Product shots, poster, key visual."
metadata:
  label: "商品主图与多尺寸海报"
  version: "1.0.0"
  domain: planning
  models: []
  scopes: ["canvas"]
  sources: ["https://developers.openai.com/api/docs/guides/image-prompting/", "https://seed.bytedance.com/en/seedream4_5", "https://help.aliyun.com/zh/model-studio/qwen-image-3-0", "https://github.com/jamez-bondos/awesome-gpt4o-images/blob/3ed4dbb0f1ae6f7385c81e1fcea48d9eefd2e596/README.md"]
---

# 商品主图与多尺寸海报

适用于产品必须像原物、文案必须正确或多个版位要统一的任务。只要一张氛围图且无需精准还原时，直接按成品构图生成。用户只要文案或方案时交付文字。

## 从投放位置倒推

1. 对照实际提供的商品图、品牌规范和原文。分开记录不可变的瓶型、标签、标识、色号、容量、数字和可变的背景、光影、留白。不补造折扣、功效、价格或商标。只能看到附件元数据时先取得可见内容再下判断。
2. 逐个版位写清独立文件数、比例、裁切安全区和阅读顺序。精确商标、长文、小字号或价格优先沿用获准原图或可编辑层。用现有排版或合成能力贴合底图，先确认工具支持目标输出。需要分层动效时可查现有 motion 项目与真实导出能力。若无法精确排版，说明限制，保留干净背景和原文。
3. 缺环境才做环境。已有清晰产品时优先保留主体，按真实编辑能力选择局部改背景，或用可用合成工具配合投影与反光。多图合成分清产品、材质、场景的来源。社区的材质替换案例可用于构思布景，不能用来改动客户包装或证明当前模型效果。
4. 比较两条可行路径的同单位总支出。单张小改通常可直接编辑。多尺寸若能共享无字底图，就按“底图一次 + 各版合成”核算，再与各版独立生成比较。复用前检查源画幅能否留足裁切余量。只有最终文件进交付数量，另列所有需要生成的中间产物，未知费用保持待核。

## 可复用的步骤示例

用户要竖版海报和方形主图，已有可用的商品透明图，但缺环境。若 task.prepare 支持 productionPlan，先按两份成品定义交付，再按需采用以下依赖。若已有合适背景，把第二步改成复用或删去并调整序号。

```json
[
  {"method":"reuse","output":"已提供的商品透明图","dependsOn":[],"check":"边缘、瓶型、标签和色号正确"},
  {"method":"generate","output":"无字环境底图","dependsOn":[0],"check":"光向与产品一致，两个画幅均能容纳主体和标题"},
  {"method":"compose","output":"竖版海报","dependsOn":[0,1],"check":"核对标题、价格、留白与竖版尺寸","deliverableIndex":0},
  {"method":"compose","output":"方形主图","dependsOn":[0,1],"check":"方形裁切未截商品，标签和投影自然","deliverableIndex":1}
]
```

步骤依赖只表示制作先后。参考图能否传入每一步由实际模式和授权决定。放大核对包装小字，再按投放尺寸看可读性。错字只改排版层，阴影错误只回修合成，商品形态错误才回到主体。上游重做时只重检受影响的版位。
