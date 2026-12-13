---
name: apimart-zoe
description: 区分 Zoe 的参考生成、首尾帧、改片与草稿。
metadata:
  label: Zoe 多模态参考与样片
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["apimart-zoe", "apimart-zoe-frames", "apimart-zoe-edit", "apimart-zoe-draft", "apimart-zoe-draft-frames"]
  sources:
    - https://docs.apimart.ai/en/api-reference/videos/apimart-zoe/generation.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

自由参考按来源写清人物、运动、环境和音色。只有声音不能替代画面。首尾帧入口先给首帧，存在尾帧时再写两者之间的可见过程。改片锁定源片，只说哪些内容、哪个时段要动。

## 交付前检查

只有用户同意试样且有独立价值时才用草稿。草稿转正式另核原作业、期限和费用。附加的尾帧图片不计为另一段视频。核对跨镜服饰、实际时长、声音和草稿规格。

## Quick rewrite

按当前入口澄清自由参考或前后状态。原片编辑仅整理变化点与保留项。原有时间、镜头顺序、音频用途与引用保持不变，不把草稿改成正式请求。
