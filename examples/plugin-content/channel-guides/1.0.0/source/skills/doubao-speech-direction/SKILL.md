---
name: doubao-speech-direction
description: 给既有音色写演绎上下文，保留需要逐字朗读的正文。
metadata:
  label: 豆包 TTS 上下文指导
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["seed-tts-2.0"]
  sources:
    - https://docs.volcengine.com/docs/doubao-voice/http-chunked-sse-unidirectional-streaming-v3?lang=zh
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/doubao-speech/1.0.0/source/release.json
---
按 doubao-speech 1.0.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

只在可用的 context_text 中交代说话情境、语气和重音。例如前半句平静说明，最后一句放缓并突出时间。已有明确语速和音量值时不在指导里重复设置。长稿分段时保持称呼、读音和情绪连续。

## 交付前检查

用短样检查人名、数字、音色、换气和停连。长音频以完整返回为准，不能把首个片段当成交付。原请求结果未知时先查原单。

## Quick rewrite

仅润色 context_text 的朗读情境和语气。不要改变正文、音色 ID、语速、音量和采样设置，不把指导复制到台词里。
