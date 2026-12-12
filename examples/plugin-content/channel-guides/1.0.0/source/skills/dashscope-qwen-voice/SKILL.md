---
name: dashscope-qwen-voice
description: 给已选音色安排自然的说话风格、语气、口音和节奏。
metadata:
  label: 千问语音语气与方言
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["qwen-audio-3.1-tts-flash", "qwen-audio-3.0-tts-plus"]
  sources:
    - https://help.aliyun.com/zh/model-studio/qwen-tts
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/dashscope/1.4.0/source/release.json
---
按 dashscope 1.4.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

将要说的内容与怎么说分离。明确人物状态和句子重心，短句如压低音量提醒，最后几个字轻声放慢。方言或口音只采用用户明确要求且可用的方式。使用已连接的语音来源时保持原绑定。

## 交付前检查

不要把音色设计、音色复用和朗读混作一次操作。用带数字、专有名词与转折语气的样句回听。换版本或音色要重新核对支持的语言和指令。

## Quick rewrite

只改 instruction 中的表演与方言要求。保留原语言、说话人、情绪强度、正文和现有绑定。不添加口播台词、音色编号、标记语法或新口音。
