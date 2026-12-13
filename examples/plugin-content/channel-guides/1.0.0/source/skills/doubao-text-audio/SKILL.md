---
name: doubao-text-audio
description: 生成一段由描述驱动的声音，分清环境、动作、音乐和说话人。
metadata:
  label: 豆包音频场景编排
  version: 1.0.0
  domain: music
  scopes: [canvas]
  models: ["seed-audio-1.0"]
  sources:
    - https://docs.volcengine.com/docs/doubao-voice/audio-generation-http?lang=zh
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-examples/doubao-audio/1.0.3/source/release.json
---
按 doubao-audio 1.0.3 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先给用途和听音位置。比如雨棚下的脚步由远及近，推门后雨声减弱，末尾留一拍。区分持续底声、近处事件和说话原文，短段只保留一个主要变化。这个入口只接收文字描述。

## 交付前检查

需要现成原声或单独轨道时，先盘点可复用音频与时间线。核对起音、冲突频段、背景是否盖词和结尾余量，避免仅为改音量重做整段。

## Quick rewrite

按原顺序梳理声源远近、持续背景、瞬态和留白，台词逐字保留。没有提供的说话人、歌词、时间与声轨不新增。
