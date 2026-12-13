---
name: breeze-local-direction
description: 区分本机音色设计、授权参考与准确逐字稿。
metadata:
  label: Breeze 本地音色与表演
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["breeze-tts-2-local"]
  sources:
    - https://huggingface.co/BreezeBlue/Breeze-TTS-2
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/breeze-tts-local/1.0.0/source/release.json
---
按 breeze-tts-local 1.0.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先读所选模式。设计声音时用质感、音域、说话距离和节奏描述，避免矛盾形容。使用参考时核实音频用途与授权，保留对应逐字稿。实际朗读内容与参考音频里说的话分开。

## 交付前检查

检查是否切掉头尾、误读参考稿、混入噪声或漏读外语。模式不接收指导时不注入标记。不从本地运行推断零成本，也不自动改走网络服务。

## Quick rewrite

只梳理 instruction 中已给的音色和表演方向，保持音频绑定、朗读正文、参考逐字稿与模式。不得补写参考稿或虚构音色 ID。
