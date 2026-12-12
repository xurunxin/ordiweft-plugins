---
name: apimart-omni-extension
description: 延续已有镜头，保留原本运动与角色关系。
metadata:
  label: Gemini Omni 片段续接
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["gemini-omni-1.1-flash-extend", "gemini-omni-1.2-flash-extend", "gemini-omni-1.2-flash-ext-extend"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/gemini-omni-1.1-flash/generation.md
    - https://docs.apimart.ai/cn/api-reference/videos/gemini-omni-1.2-flash/generation.md
    - https://docs.apimart.ai/cn/api-reference/videos/gemini-omni-1.2-flash-ext/generation.md
    - https://aistudio.google.com/docs/omni.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先看原片末尾，记录动作方向、服装、环境声和景别。接着写发生的下一件事、镜头如何跟随、停在哪里。需要刻意切镜时标出切点。只有当前 Ext 入口确实接收补充图片时才分配其用途。

## 交付前检查

检查后续时长、意外跳切、声音断点与角色外观。不同版本的附图和时长字段不能互搬，系统指令不混入镜头提示。片尾已合格时可直接剪辑。

## Quick rewrite

仅组织原片之后的变化，保留镜头方向、时序、原声与已有辅助参考。不补拍原片，不添加系统指令、未绑定的图片或版本参数。
