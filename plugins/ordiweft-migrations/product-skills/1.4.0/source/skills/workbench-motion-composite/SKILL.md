---
name: workbench-motion-composite
description: "构建混合、遮罩、图层样式、置换和跨层双输入效果，排查消失或重复显示的图层。"
metadata:
  label: "调整层与轨道遮罩"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 调整层与轨道遮罩

按从上到下的堆叠读图。blend 作用于图层与下方画面。screen 适合亮纹叠加，multiply 常用于压暗，source-over 恢复普通覆盖。调整层 kind 为 adjustment，只对下方已经合成的内容生效。把无需处理的字幕放到调整层上方。

被裁切的层用 matte 指向遮罩图层 id。matteMode 使用 alpha、alpha-inverted、luma 或 luma-inverted。来源作为轨道遮罩时默认不单独显示，若要同时显示可设 sourceOnly 为 false。几何 masks 位于本层局部空间，可组合相加、相减和相交。不要混用相同索引代替真实 ID。

从目标层当前输出向后连接效果，保留未连接分支。置换用 displace，texture 引用另一个同合成层作为 B，红绿通道控制偏移。检查来源隐藏、起止帧、遮罩范围以及循环依赖。styles 支持投影、内阴影、内外发光、外描边、渐变和颜色叠加，按整组保存。改某一项前读回其他项及其关键帧。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "调整层与轨道遮罩",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "mask",
      "kind": "ellipse",
      "name": "圆形孔径",
      "width": 510,
      "height": 510,
      "sourceOnly": true
    },
    {
      "id": "art",
      "kind": "gradient",
      "name": "色块",
      "fill": "#F47384",
      "fill2": "#6655E8",
      "matte": "mask",
      "matteMode": "alpha",
      "blend": "screen"
    },
    {
      "id": "base",
      "kind": "solid",
      "name": "背景",
      "fill": "#101427"
    }
  ]
}
```

## 验收

在深浅两种背景检查边缘、半透明区和遮挡，确认来源没有重复叠加。若预期透明，检查透明背景和导出格式。需要保留透明度时用 PNG 抽查并保留工程。
