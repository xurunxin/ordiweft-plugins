---
name: apimart-skyreels
description: 区分快速或标准版本的关键帧、多主体、拼贴、声纹和扩展入口。
metadata:
  label: SkyReels V4 关键帧、拼贴与表演
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["skyreels-v4-fast", "skyreels-v4-fast-reference", "skyreels-v4-fast-grid", "skyreels-v4-fast-voice", "skyreels-v4-fast-extend", "skyreels-v4-std", "skyreels-v4-std-reference", "skyreels-v4-std-grid", "skyreels-v4-std-voice", "skyreels-v4-std-extend"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/skyreels-v4/generation.md
    - https://github.com/LearnPrompt/awesome-seedance/blob/8e72f6d967a492b1f8e7ad280db91d8690d95583/docs/templates/en/storyboard-grid-to-video.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

关键帧按时间排序，核对首尾之外每个中间状态及时间点。多主体模式按人物分配参考，动作视频只示范动作。拼贴入口只接一张有序网格图，逐格说明动作，如拿起杯子、倒水、放下，避免网格线进入成片。声纹入口分开人物图与授权音频。扩展只写片尾后续。

## 交付前检查

规则只适用于实际入口。多主体图、拼贴图、声纹和关键帧不能互换。检查中间帧时间、角色互换、格子残留、口型与接缝。Fast、Std 以当前参数和同份数报价比较。

## Quick rewrite

按已选入口梳理起止变化与中间时间、主体与动作分工、拼贴阅读顺序、声纹表演或原片后续。只保留原有这一种任务，引用、台词、时间点不动，不发明网格和音轨。
