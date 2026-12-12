---
name: apimart-happyhorse
description: 区分多图形象参考、单张首帧和已有视频改动。
metadata:
  label: HappyHorse 主体参考与源片编辑
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["happyhorse-1.0", "happyhorse-1.0-frames", "happyhorse-1.1", "happyhorse-1.1-frames", "happyhorse-1.0-edit"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/happyhorse-1.0/generation.md
    - https://docs.apimart.ai/cn/api-reference/videos/happyhorse-1.1/generation.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先检查入口与素材。多图按主体、场景、光色分工。单张首帧用明确动作离开静态画面。1.0 改片先确认视频输入，再说明改什么、原时序保留什么，以及额外参考提供的外观。混音前核对声音处理。

## 交付前检查

本渠道 frames 入口是单张首帧，不保证尾帧。不要从 1.0 编辑入口推断其他版本也支持。核对人物交叉时的身份、动作轨迹、音轨与产品轮廓。

## Quick rewrite

只整理当前入口对应的参考分工、首帧后动作或原片改动。保留全部素材顺序、时间、对白与原声意图。不可把多参考改成端点，也不额外加入尾帧。
