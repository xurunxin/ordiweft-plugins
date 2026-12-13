---
name: apimart-flux-draft
description: 验证镜头方向或续接效果，只在明确需要时生成草稿。
metadata:
  label: FLUX 3 视频草稿与续接
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["flux-3-video-draft", "flux-3-video-extension-draft"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/flux-3-video/generation.md
    - https://docs.bfl.ai/guides/prompting_video_overview.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

起止画面按当前渠道指引分配。说明运动方向、主体遮挡和最后构图。续接先看原片末尾，再写新增动作。比如车轮已向右滚动，后段保持速度驶出画面，镜头留在原地。

## 交付前检查

草稿作业和正式作业分别核价。正式化时核对原作业及可用操作，不带入与当前入口冲突的新提示。续写可能短于请求时长，按实际文件验接缝、声轨、时长和结算。

## Quick rewrite

只梳理草稿的起止状态与运动，或已给源片之后的新变化。保留原片时序、声音要求和全部素材关系，禁止擅自写入转正标记、作业 ID 或费用。
