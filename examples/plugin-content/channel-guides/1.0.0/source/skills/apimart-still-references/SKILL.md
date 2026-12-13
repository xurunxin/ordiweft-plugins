---
name: apimart-still-references
description: 在 APIMart 按具体图像入口处理无参考构图、多参考融合与保留文字。
metadata:
  label: HY、Muse 与 MAI 图像参考
  version: 1.0.0
  domain: image
  scopes: [canvas]
  models: ["hy-image-v3.5-preview", "muse-image-ext", "mai-image-2.6", "mai-image-2.6-flash", "mai-image-2.7", "mai-image-2.7-flash"]
  sources:
    - https://docs.apimart.ai/en/api-reference/images/hy-image-v3.5-preview/generation.md
    - https://docs.apimart.ai/en/api-reference/images/muse-image-ext/generation.md
    - https://docs.apimart.ai/en/api-reference/images/mai-image-2.6/generation.md
    - https://docs.apimart.ai/en/api-reference/images/mai-image-2.7/generation.md
    - https://github.com/PicoTrex/Awesome-Nano-Banana-images/blob/2558bf0bb825be150c5d1aeab918cd90004882d3/README.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先定画幅、主次、光线和要保留的原文。多图逐份分配主体、背景、质感，沿用原引用。例子是保持图一的瓶身与标签，只借图二柔和的侧光。HY、MAI 参考上限与 Muse 不同。MAI 逐项核实当前版本是否声明背景、尺寸或自动比例，Muse 的语言选择单独处理。

## 交付前检查

输入数量不等于输出张数。核对标签、字形、边缘与反射，品牌和价格可保留为排版层。不要把版本名、Flash 或预览标签当作质量或价格结论。

## Quick rewrite

区分主体外观、环境和光线各自来自哪张图，明确改动与保留区。保留文字原样和全部引用，不编造负面词、尺寸、搜索、透明通道或批量参数。
