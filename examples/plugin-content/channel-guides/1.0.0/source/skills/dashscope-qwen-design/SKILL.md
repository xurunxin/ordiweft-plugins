---
name: dashscope-qwen-design
description: 以文字设计音色，区分试听文本、目标朗读模型和可复用音色。
metadata:
  label: 千问音色描述与试听
  version: 1.0.0
  domain: speech
  scopes: [canvas]
  models: ["voice-enrollment"]
  sources:
    - https://help.aliyun.com/zh/model-studio/qwen-tts-voice-design
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/dashscope/1.4.0/source/release.json
---
按 dashscope 1.4.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

用口腔共鸣、音域、明暗、速度和情绪描述原创音色。例如中低音、温暖清晰，句与句之间略作停顿。试听选含数字和转折的授权短句，保持试听语言、前缀、目标模型与试听文本在独立字段。

## 交付前检查

不要将试听作为完整朗读交付，不把声音描述当作对真实人物的克隆授权。区分预览、创建长期音色和正式配音的权限与费用。核对真实返回的音色标识与目标模型兼容性。

## Quick rewrite

只整理声音特征与表演方向，保留原有音域、语种、节奏和情绪层次。不要编写试听文案、生成音色 ID、修改目标模型或改成模仿特定人物。
