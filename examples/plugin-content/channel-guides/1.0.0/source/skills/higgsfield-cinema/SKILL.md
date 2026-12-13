---
name: higgsfield-cinema
description: 把短片内容拆为镜头目标、机位运动、参考角色和声画节拍。
metadata:
  label: Cinema Studio 镜头编排
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["higgsfield/cinema-studio/4.0"]
  sources:
    - https://open.higgsfield.ai/models/higgsfield/cinema-studio/4.0/api-reference
    - https://github.com/shinshin86/comfy-agent/blob/9af679836b047992709ab935a735cf00fd1aa6ea/docs/minimax-h3-prompting.md
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/higgsfield/1.1.0/source/release.json
---
按 higgsfield 1.1.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

用时间顺序写每个镜头的动作和落点，例如先固定近景看工具接触桌面，随后平稳后移露出工作间。机型、光圈、镜头、时代与色板等已有字段不在提示里重复冲突。实拍图、动作视频和声音分别说明用途。

## 交付前检查

先验证最难的镜头。核对实际时间、人物连续性、镜头边缘、切点和声音开关。精确字幕和音乐对点优先交给时间线，不能承诺自动导演会命中帧级要求。

## Quick rewrite

按原时间线理顺动作、运镜、灯光与声画关系，保留全部对白、时码和参考引用。不增加场次，不替换相机设置、色板或声音开关。
