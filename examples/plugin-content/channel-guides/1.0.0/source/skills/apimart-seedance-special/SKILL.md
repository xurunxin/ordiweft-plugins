---
name: apimart-seedance-special
description: 处理 APIMart 单独声明的编辑、续写、草稿和草稿端点入口。
metadata:
  label: Seedance 2.5 改片、续写与草稿
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["seedance-2.5-edit", "seedance-2.5-extend", "seedance-2-5-flash-edit", "seedance-2-5-flash-extend", "seedance-2.5-draft", "seedance-2.5-draft-frames"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/seedance-2-5/generation.md
    - https://docs.apimart.ai/cn/api-reference/videos/seedance-2-5-flash/generation.md
    - https://docs.byteplus.com/en/docs/modelark/seedance-2-5-prompt-guide
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

编辑用源片定时长与画幅，指出改变区域和保持不变的运动。如只将招牌背景改为深蓝，保留原镜头与文字。续写从片尾的视线、运动方向和环境声往后写。草稿要区分自由参考和起止状态，沿用准确素材角色。

## 交付前检查

在现有入口核对手动模式和实际输入。按原作业回执和保留时限处理草稿，另核正式片费用。不要把编辑或续写当成新片生成，也不通过草稿入口重复提交已完成的作业。核对接缝、原声和尾帧。

## Quick rewrite

编辑只描述变化及保留范围，续写只描述片尾之后的动作，草稿按原参考角色组织。不要替换模式、推断新增秒数、加转正指令或修改连接。
