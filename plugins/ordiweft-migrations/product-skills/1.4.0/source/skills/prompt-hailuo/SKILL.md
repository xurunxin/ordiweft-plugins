---
name: prompt-hailuo
description: "针对 MiniMax Hailuo 镜头，把人物动作、机位和终点分开，校对首帧或首尾帧衔接。"
metadata:
  label: "海螺动作与机位"
  version: "1.0.0"
  domain: video
  models: ["hailuo"]
  scopes: ["canvas"]
  sources: ["https://platform.minimax.io/docs/api-reference/video-generation-t2v.md", "https://platform.minimax.io/docs/api-reference/video-generation-i2v.md"]
---

# 海螺 · 镜头内的动作与机位

先固定景别、主体和动作方向。文生视频描述起始空间、动作、机位变化和结束构图。图生视频继承画面已有的人物与布景，突出将要发生的变化。例如街角中景，一把伞被风从左吹向右，镜头向右跟随，伞落在空椅旁，背景始终是同一条街。

## Reference production

有首帧时检查运动方向上的空间、人物切边和遮挡。需要指定结尾时另查当前版本和模式是否接受真实尾帧。无法绑定端点时可以描述期望结束状态，不能声称锁定了画面。

部分型号有专用相机指令和提示扩写。先确认当前接入允许的准确写法与参数。不要把其他视频系列的语法拼进同一镜头，也不要为了体现运镜强加复合指令。需要机位预演时，可先用现有导演台项目核对走位。

检查镜头是否按要求移动、运动是否连贯、起止构图与用户要求是否一致。运动叠加失控时先简化次要机位，保留主要动作。新的付费尝试须在有效批准内，Fast 名称不能证明费用或效果。

## Quick rewrite

按动作起点、方向、速度和落点写清镜头。区分主体移动与机位移动，保留既有运镜指令及真实首尾帧，不新加指令、端点或控制参数。
