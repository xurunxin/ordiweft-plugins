---
name: breeze-online-direction
description: 保持选定音色和原稿，为在线合成填写表演指导。
metadata:
  label: Breeze 在线配音指导
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["breeze-tts-2"]
  sources:
    - https://huggingface.co/BreezeBlue/Breeze-TTS-2
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/breeze-tts-api/1.0.0/source/release.json
---
按 breeze-tts-api 1.0.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先核对实际音色、语言与朗读文本。只在 instructions 中描述距离感、情绪曲线和节奏，例如自然交谈，第二句稍放慢，结尾轻收。中英混读可用包含品牌和数字的短句试听。

## 交付前检查

检查重音、专名、跨语言切换和音量。速度与相似度按原参数处理。只有当前入口接收音色 ID 时才使用已有 ID，不把本地音色样本当成在线指令。

## Quick rewrite

只润色 instructions 的语气、节奏和重音，保留指令语言、作用范围与原文。不要改朗读稿、音色、语速数值、语言设置或添入音频引用。
