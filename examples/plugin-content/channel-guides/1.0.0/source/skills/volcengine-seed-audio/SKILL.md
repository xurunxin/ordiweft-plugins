---
name: volcengine-seed-audio
description: 按当前输入模式区分图像配声、多段音频参考、音画对齐和分轨。
metadata:
  label: 火山 Seed Audio 参考与分轨
  version: 1.0.0
  domain: music
  scopes: [canvas]
  models: ["seed-audio-1.0", "doubao-seed-audio-1-5-261128"]
  sources:
    - https://docs.volcengine.com/docs/doubao-voice/audio-generation-http?lang=zh
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/volcengine/2.2.7/source/release.json
---
按 volcengine 2.2.7 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## 创作方法

先判断交付是整条混音还是单独音轨。图像配声按远近安排背景和动作，音频参考区分音色与环境。仅在 1.5 对应入口确实支持时再按视频动作分配声音和分轨目标。例子是环境雨声贯穿，关窗时变闷，另留一轨旁白。

## 交付前检查

仅用图片参考时，不混接其他类型。1.0 的混音与 1.5 的分轨不要混算，参考数不等于成品轨数。复核实际渠道、轨道数量、语种、同步点与结算依据。尽量在时间线重混合格音轨。

## Quick rewrite

沿用已选渠道和模式，按时间整理各声源、远近、强弱与分轨要求。保留引用、说话人、原话、语种及时间，不把整混改成分轨或新增音色。
