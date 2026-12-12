---
name: apimart-midjourney-motion
description: 用起始定稿驱动短动作，分开主体运动和镜头运动。
metadata:
  label: Midjourney 视频短镜头
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["midjourney-video"]
  sources:
    - https://docs.apimart.ai/en/api-reference/images/midjourney/video.md
    - https://docs.midjourney.com/hc/en-us/articles/37460773864589-Video
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先绑定真实首帧，用一句话交代动什么、如何移动、停在哪里。例子是枝梢被风压低再回弹，机位不动。需要收束到特定图像时核对尾帧入口和画幅。静物展示先控制动作幅度，防止主物转出画面。

## 交付前检查

运动强度、分辨率与返回数量看本渠道字段。比较整批费用，回看物体形状、越界和尾帧过渡。不要直接搬用网站命令、比例参数或把图像风格参考当成视频端点。

## Quick rewrite

围绕已提供的首帧整理主体运动、速度、机位和停止位置，原有尾帧和引用保持不变。保留原意，不添加网站命令、版本参数或批量设置。
