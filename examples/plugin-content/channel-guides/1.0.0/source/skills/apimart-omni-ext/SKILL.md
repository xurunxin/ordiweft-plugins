---
name: apimart-omni-ext
description: 核对自由参考与锁定首帧的不同要求。
metadata:
  label: Omni Flash Ext 参考与首帧
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["omni-flash-ext", "omni-flash-ext-frames"]
  sources:
    - https://docs.apimart.ai/en/api-reference/videos/omni-flash-ext/generation.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先判断用户要求保留首屏构图，还是借用人物、动势或背景。首帧入口从定稿之后写动作。参考入口按渠道核对可接入的图片组数与视频用途，分别说明哪些是造型、机位和节奏依据。

## 交付前检查

当前目录的图片组合有离散限制，不能把最大输入数当成任意搭配。核对构图起点、切镜与人物身份。已有视频做参考不代表可修改原片。

## Quick rewrite

不混用参考与首帧。按原有绑定整理素材分工和动作先后，保持原引用、剪点、对白及目标构图，不能补造第二个端点或编辑指令。
