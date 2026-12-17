---
name: workbench-motion-expressions
description: "用安全的数学表达式驱动图层、蒙版和 Shader 参数，设置重复、抖动和关键帧烘焙。"
metadata:
  label: "属性表达式与联动"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 属性表达式与联动

先读取目标层、被引用层、基础值、原关键帧及完整 expressions。保留其他表达式。Alt 点关键帧按钮可以在界面试写。value 是该轨道的基础值或插值，time 单位秒，frame 为帧号，fps 为帧率。角度输入三角函数时换成弧度。

用 layer("control").scale 引用当前合成的真实 ID。常用表达式为 value + 12*sin(time*2*pi)、wiggle(2,8) 和 loopOut()。用 thisLayer.track("fx:light") 读取本层另一个可动画通道。不能引用自身形成回路。蒙版目标用 mask:蒙版ID:属性，样式用 style:样式类型:属性，参数用 param:节点ID:通道，例如 param:tone:tint.r。

每条最多 512 字符、128 个词元、20 层嵌套。每层最多 32 条，每个合成最多 128 条。仅使用宿主列出的数学函数和轨道，不执行 JavaScript。音量与时间重映射直接编辑关键帧。需要固定结果时在界面烘焙，再核对曲线和误差。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "属性表达式与联动",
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
      "name": "联动文字",
      "text": "RIPPLE",
      "expressions": {
        "rotation": "8*sin(time*2*pi)",
        "scale": "85+layer(\"control\").scale*0.25"
      }
    },
    {
      "id": "control",
      "kind": "group",
      "name": "节奏控制",
      "keys": {
        "scale": [
          {
            "frame": 0,
            "value": 0,
            "ease": "smooth"
          },
          {
            "frame": 18,
            "value": 100,
            "ease": "smooth"
          },
          {
            "frame": 46,
            "value": 15,
            "ease": "smooth"
          },
          {
            "frame": 74,
            "value": 90,
            "ease": "smooth"
          },
          {
            "frame": 89,
            "value": 0,
            "ease": "smooth"
          }
        ]
      }
    }
  ],
  "checkFrames": [
    0,
    18,
    46,
    74,
    89
  ]
}
```

## 验收

用不同帧号验证峰、谷和循环边界，重新定位同一帧核对结果。遇到循环引用或不存在的通道时，按报错定位并先断开错误引用。确认旧关键帧与其他联动保持可编辑。
