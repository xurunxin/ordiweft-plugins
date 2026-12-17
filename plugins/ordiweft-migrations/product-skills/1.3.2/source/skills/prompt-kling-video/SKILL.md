---
name: prompt-kling-video
description: "可灵生成、动作控制与局部改片。校对身份、轨迹、镜头方向、遮挡及视频输入角色。"
metadata:
  label: "Kling 动作与参考"
  version: "1.1.0"
  domain: video
  models: ["kling-video"]
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/ordiweft-plugins/tree/af8f591ba0efed40b6353b0f542ac7fbfe8a3c52/plugins/ordiweft-migrations/higgsfield/1.1.0/source", "https://kling.ai/quickstart/klingai-video-3-model-user-guide", "https://kling.ai/quickstart/motion-control-user-guide"]
---

# 可灵 · 动作与可见性

把镜头拆成“谁、起始姿态、动作路径、结束状态、摄影机行为、保持不动的环境”。主角的运动与摄影机运动分别写清，近景交代手、脸和道具的位置。切镜按时间交待两侧的姿态与视线，不把几个互相冲突的表演塞进一段短时长。

## Reference production

- 首帧或首尾帧用于限制构图。检查画幅、景别、面向与运动空间。主体参考约束人物外观，不能保证第一帧完全一致。
- 动作驱动将角色图和真实动作视频分开。先核对当前版本、模式、方向设置和支持的时长，再看人物可见范围、身体尺度、运动方向和遮挡能否对上。只有一张外观图时，不声称复制了真实表演。相关产品指南仅作方法参考，实际入口可能不同。
- 原片编辑只写要改的区域、保留的动作节奏与环境。续接或基于原任务的操作需要真实来源。官方控制方式未在当前渠道开放时不用网页专用标签。
- 示例，舞者从右向左侧转，摄影机固定，外观取自角色图，动作视频提供转身和停步节奏。若只需要转身而无精确表演要求，先比较普通图生视频能否满足，不必另做动作源。

检查起步、运动最大幅度与落点，重点看脸、手脚、衣纹、左右翻转和道具穿插。局部问题先缩短难动作或调整机位。若需要重新生成，应先核对受影响镜头的预算。

## Quick rewrite

明确谁在动、什么保持不动和机位变化。动作驱动保留外观图与动作源各自用途，端点过渡按实际顺序描述。编辑只写指定变化，不改变原来的模式和引用。
