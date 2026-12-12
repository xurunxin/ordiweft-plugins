---
name: index-performance
description: 读稿时保留说话人和逐字正文，按当前模式调节情绪。
metadata:
  label: IndexTTS 情绪指令
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["indextts-2.5"]
  sources:
    - https://index-tts.github.io/index-tts2.github.io/
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-examples/indextts/1.1.0/source/release.json
---
按 indextts 1.1.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先核对朗读原文与授权参考。说话人样本定义音色，情绪样本提供演绎方向，不能互换。仅在使用文字情绪的模式中写情绪变化，如开头克制、说到最后一句明显放松。先试听含专名的一小段。

## 交付前检查

不要把情绪指导附加到朗读内容。模式、强度、向量和语言保持实际设置。多段合成要回听呼吸断点、重音、音色和角色是否串位。

## Quick rewrite

只改 emotion_text 的情绪描述，保留程度、前后顺序和作用范围。不得添加朗读词、调整音色绑定、改写逐字稿或混用情绪参考与向量。
