---
name: prompt-pixverse
description: "区分文字、首帧和融合参考，给主体、背景与运动分配职责，检查转场与身份稳定性。"
metadata:
  label: "PixVerse 主体、背景与转场"
  version: "1.0.0"
  domain: video
  models: ["pixverse"]
  scopes: ["canvas"]
  sources: ["https://docs.platform.pixverse.ai/text-to-video-13016634e0.md", "https://docs.platform.pixverse.ai/reference-to-video-fusion-43051214e0.md", "https://docs.platform.pixverse.ai/multi-transition-video-43051215e0.md"]
---

# PixVerse · 谁在什么环境中运动

把主体、背景、动作和镜头语言分开描述。围绕主要动作给出明确落点。例，一只折纸鸟从同一张书桌飞到窗边，暖黄台灯不动，镜头缓慢抬起跟随。若要多镜或转场，先查本模式支持的控制方式，不能把转场提示当成精确剪点。

## Reference production

融合参考时逐个说明哪个主体取自哪张图，背景取自哪里。不同素材有冲突时写清取舍，例如只沿用背景的建筑形状，光照以主体所在画面为准。先检查当前渠道允许图片、视频或组合中的哪一种，媒体数量、时长和角色以真实模式为准。

首帧或首尾帧驱动改为说明两个状态间的因果动作与方向。不要把主体参考和端点混用。已有可用首帧时先复用。精确节奏或字幕优先交给剪辑处理。

验收观察主体与背景边缘、脚部接地、移动方向与闪变。若融合时角色错配，先减少来源或把需要锁定的构图准备成一张可检验的图，再比较这笔中间费用与直接用其他兼容模式的费用。

## Quick rewrite

明确已有参考中谁提供主体、谁提供背景，首尾帧只作相应端点。按时间保留动作因果、机位和转场，避开未提供的参数、素材和时长。
