---
name: higgsfield-soul
description: 组织人像或场景图的风格、构图、光线和单图修改范围。
metadata:
  label: Soul 风格照与参考改图
  version: 1.0.0
  domain: image
  scopes: [canvas]
  models: ["higgsfield-ai/soul/standard", "higgsfield-ai/soul/v2/image-to-image", "higgsfield-ai/soul/v2/standard"]
  sources:
    - https://open.higgsfield.ai/models/higgsfield-ai/soul/standard/api-reference
    - https://open.higgsfield.ai/models/higgsfield-ai/soul/v2/standard/api-reference
    - https://open.higgsfield.ai/models/higgsfield-ai/soul/v2/image-to-image/api-reference
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/higgsfield/1.1.0/source/release.json
---
按 higgsfield 1.1.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

从媒介、场景和主体关系写到镜头距离、材质和色光。例子是自然侧逆光、亚麻的纤维清晰，背景保持低反差。只有图生图入口确有底图时才说明保留区与改动区。风格预设用已有字段。

## 交付前检查

Standard 和图生图入口不能互换。多版先核对样张再延伸，检查脸部和手部、肤色、衣饰与背景。按实际批量和分辨率核价，不把固定随机值当作身份保证。

## Quick rewrite

按场景、主体、构图与光色整理，图生图保留已给的底图与修改边界。不要补人物属性、参考图、风格 ID、种子或批量参数。
