---
name: higgsfield-genjutsu
description: 给源片分配动作、改动目标和保留区域，区分普通版与 Light 的真实入口。
metadata:
  label: Genjutsu 动作迁移、替换与风格化
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["higgsfield/genjutsu-light/motion-transfer/v1.0", "higgsfield/genjutsu-light/object-swap/v1.0", "higgsfield/genjutsu/motion-transfer/v1.0", "higgsfield/genjutsu/object-swap/v1.0", "higgsfield/genjutsu/restyle/v1.0"]
  sources:
    - https://open.higgsfield.ai/models/higgsfield/genjutsu-light/motion-transfer/v1.0/api-reference
    - https://open.higgsfield.ai/models/higgsfield/genjutsu-light/object-swap/v1.0/api-reference
    - https://open.higgsfield.ai/models/higgsfield/genjutsu/motion-transfer/v1.0/api-reference
    - https://open.higgsfield.ai/models/higgsfield/genjutsu/object-swap/v1.0/api-reference
    - https://open.higgsfield.ai/models/higgsfield/genjutsu/restyle/v1.0/api-reference
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/higgsfield/1.1.0/source/release.json
---
按 higgsfield 1.1.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

动作迁移写清保留的运动轨迹和参考形象。物体替换指明哪一个目标，从何时出现，穿过遮挡后如何保持。风格化描述材质和色彩变化，保留原有节拍。示例是只换桌上白杯为参考图的蓝杯，手的抓握和运镜不变。

## 交付前检查

核对视频、图片的角色、数量与预设兼容性，不把某一路线的参考数量用于另一条。逐帧检查手物接触、反射、遮挡恢复、背景闪烁及原片长度。

## Quick rewrite

仅在当前入口整理运动、替换对象或风格变化。明确保留区，逐项保留原片时序、角色映射与引用，不加新物件、不改变版本。
