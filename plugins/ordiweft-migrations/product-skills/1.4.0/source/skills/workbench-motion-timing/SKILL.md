---
name: workbench-motion-timing
description: "按帧调整层级、锚点、父子关系、关键帧和映射时间，复用模板与预合成。"
metadata:
  label: "时间轴与预合成"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 时间轴与预合成

先确认 fps、frames、播放头、标记、所选层与锁定状态。时间范围为 [start, end)，关键帧位置是当前合成的绝对帧。上下拖层名或时间条改变层级，左右拖时间条移动时段，拖两端修剪。按 Y 编辑锚点，吸附边缘时检查位置补偿。父子连线后检查当前帧及动画两端。

motion.edit 对每个 id 只提交一次。按属性给出完整关键帧轨道，保留不动的帧。整轨清除要明确给出空数组。调序的 order 从上到下包括所有存活 ID。保持多选相对顺序和锁定层位置。markers 按整组替换。先读标记，避免覆盖已有节拍和备注。

precompose 对本次编辑完成后的图层分组。id 为新子合成，layerId 为新实例。选中同组父子、遮罩、表达式、目标和纹理引用。子合成用 precompId 定位，实例用 compId 指向它。多个实例默认共用内容，需要差异时在面板创建独立副本。ctrl / ⌘ + Shift + C 可从时间线直接打组。插入模板会在播放头新增独立预合成并按需要延长时长。

stretch 为时长百分比，200 表示两倍时长。offset 和 timeRemap 用源秒数。改变源时间后抽查入点、反向运动、定格和结束处，特别确认混音是否按预期暂停或反向。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "时间轴与预合成",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "text",
      "kind": "text",
      "name": "主标题",
      "text": "OPEN",
      "keys": {
        "opacity": [
          {
            "frame": 0,
            "value": 0,
            "ease": "smooth"
          },
          {
            "frame": 15,
            "value": 100,
            "ease": "smooth"
          },
          {
            "frame": 70,
            "value": 100,
            "ease": "smooth"
          },
          {
            "frame": 89,
            "value": 0,
            "ease": "smooth"
          }
        ]
      }
    },
    {
      "id": "line",
      "kind": "rect",
      "name": "下划线",
      "width": 430,
      "height": 6,
      "y": 444
    }
  ],
  "precompose": {
    "id": "intro",
    "name": "透明片头",
    "layerId": "intro-main",
    "layerIds": [
      "text",
      "line"
    ]
  },
  "checkFrames": [
    0,
    15,
    70,
    89
  ]
}
```

## 验收

motion.get 读回 precompIndex 与实例，再用 precompId 确认内部轨道。检查分组前后与其他层的交错关系、混合和边缘。模板可下载 JSON，跨环境携带原件时使用 ZIP。
