---
name: apimart-flowmusic
description: 按片段用途安排风格、段落、歌词和节拍。
metadata:
  label: Flow Music 配乐与歌唱
  version: 1.0.0
  domain: music
  scopes: [canvas]
  models: ["flowmusic", "flowmusic-lyria-3.5"]
  sources:
    - https://docs.apimart.ai/en/api-reference/audios/flow-music/music.md
    - https://docs.apimart.ai/en/api-reference/audios/flow-music/music-lyria-3-5.md
    - https://deepmind.google/models/lyria/
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先区分纯配乐和歌曲。围绕使用场景交代乐器、质感、速度感和起伏。比如开场稀疏木琴，中段加入轻鼓，结尾干净停拍。逐字歌词、曲名、目标时长和 BPM 各用实际字段。版本选择按可用能力和报价。

## 交付前检查

回听段落转折、歌词读音、人声与旁白冲突、切点和尾音。需要精确停点时在时间线处理。续写、翻唱和分轨各需独立入口，不把描述写成工具指令。

## Quick rewrite

只整理原有曲风、音色、节奏、段落、演唱和情绪动线，保留纯音乐意图、歌词原文和全部数值。不要给配乐补歌词或把独立参数并入描述。
