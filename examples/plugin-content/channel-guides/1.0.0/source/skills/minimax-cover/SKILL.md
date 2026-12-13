---
name: minimax-cover
description: 使用有权改编的原曲，分开音乐风格和改编歌词。
metadata:
  label: MiniMax 原曲翻唱
  version: 1.0.0
  domain: music
  scopes: [canvas]
  models: ["music-cover"]
  sources:
    - https://platform.minimax.io/docs/api-reference/music-cover-preprocess.md
    - https://platform.minimax.io/docs/guides/music-generation
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/minimax/2.2.8/source/release.json
---
按 minimax 2.2.8 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先核实本次接入可用，音频允许改编。标出需沿用的节拍、旋律或段落，再写演唱质感与编曲方向。若用户确实要求换词，在独立歌词字段按原句节奏核对字数，风格描述不夹带替换歌词。

## 交付前检查

确认原曲授权与演唱范围。回听段落对位、咬字、重复副歌和尾音，保留原版本及计费回执。不把普通音乐生成的控制字段移到翻唱入口。

## Quick rewrite

仅润色风格变化和需保留的曲式特征。原曲绑定、歌词与原数值不动，不补写歌词、说话人、艺人名或声纹。
