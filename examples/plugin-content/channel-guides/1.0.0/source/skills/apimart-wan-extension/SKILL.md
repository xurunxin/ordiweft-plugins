---
name: apimart-wan-extension
description: 按原片收束处的状态延续同一场景。
metadata:
  label: 万相 2.7 原片续写
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["wan2.7-extend"]
  sources:
    - https://docs.apimart.ai/cn/api-reference/videos/wan2.7/generation.md
    - https://help.aliyun.com/zh/model-studio/text-to-video-prompt
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/apimart/1.3.12/source/release.json
---
按 apimart 1.3.12 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

先看最后的可用画面和声音，记录朝向、机位高度、主光方向与未完动作。写接下来的一次动作和停点。例子是人物继续向右迈步，走入店门后镜头缓慢停在招牌。需要跳时或换场可留给剪辑。

## 交付前检查

核对源片、续写入口与时长含义。先对照接缝前后，再核总时长和声音是否重复。不要用其他版本的参考图编号、对白控制或首尾帧能力代替这次真实输入。

## Quick rewrite

从已给末尾状态写后续动作、镜头衔接和停点，不复述或重拍已有片段。保留时长、角色、方向与引用，不替换模型或把续写改成原片编辑。
