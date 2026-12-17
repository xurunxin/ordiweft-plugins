---
name: workbench-motion-particles
description: "配置连续或爆发粒子、风力、阻力、碰撞与外观，检查边缘和确定性回放。"
metadata:
  label: "粒子发射与运动"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 粒子发射与运动

从画面的节奏确定 emission。dust 为原有漂浮星尘，stream 连续发射，burst 在图层入点爆发。喷泉、烟花、彩纸、飘雪和雨线均可从面板预设开始。爆发要对齐事件帧时移动图层入点。按当前宿主字段选用 disc、square、spark 或 streak。

emitterX、emitterY、emitterWidth、emitterHeight 使用图层宽高的百分比。direction 为角度，0 向右，−90 向上。spread 控制发散角，velocity 为像素每秒，gravity 和 wind 为像素每平方秒。airDrag 调整阻力，turbulence 调整扰动，lifetime 单位秒。碰撞模式有 none、floor、box 和 wrap。保留原层已有的动画，不覆盖未要求的参数。

先用较少粒子定出轮廓和运动，再调整 density、particleSize、endSize 和 spin。需要更多层次时分成近景与远景，分别控制尺寸、速度和柔化。文字区保持清晰，注意透明边缘。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "粒子发射与运动",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "stars",
      "kind": "particles",
      "name": "礼花",
      "emission": "burst",
      "particleShape": "spark",
      "start": 12,
      "emitterX": 50,
      "emitterY": 46,
      "spread": 360,
      "velocity": 390,
      "lifetime": 2,
      "gravity": 120,
      "airDrag": 1.3,
      "collision": "none",
      "particleSize": 6,
      "endSize": 0,
      "density": 160,
      "fill": "#FFE297",
      "fill2": "#F25E32"
    },
    {
      "id": "sky",
      "kind": "solid",
      "name": "夜空",
      "fill": "#091526"
    }
  ],
  "checkFrames": [
    11,
    12,
    30,
    73
  ]
}
```

## 验收

抽查发射前一帧、发射帧、展开与消散四个时刻。倒拖后回到同一帧，确认图案没有随机跳变。叠加发光和三维处理后再测回放。
