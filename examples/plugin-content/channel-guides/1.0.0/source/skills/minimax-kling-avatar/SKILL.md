---
name: minimax-kling-avatar
description: 让人物图随已定音轨表演，核对口型与表情。
metadata:
  label: 可灵数字人口播表演
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["kling-avatar"]
  sources:
    - https://kling.ai/quickstart/kling-ai-avatar-2-user-guide
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/minimax/2.2.8/source/release.json
---
按 minimax 2.2.8 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先确认获准使用的人物图、说话音频及其时长。脸部清晰、嘴部无遮挡时更容易核对。按原音轨停顿写轻度表情、视线和姿态变化，如开场看向镜头，句末轻点头。动作服务于既有语音。

## 交付前检查

不要改写驱动音频或另造对白。本入口时长随原音频，逐句检查口型、停顿、身份漂移和边缘。已有音频合格时优先沿用。

## Quick rewrite

只整理表演提示中的视线、表情、姿态和已给时机。保留人物图和驱动音频，原话不动，不添加新台词、改片时长或声音参数。
