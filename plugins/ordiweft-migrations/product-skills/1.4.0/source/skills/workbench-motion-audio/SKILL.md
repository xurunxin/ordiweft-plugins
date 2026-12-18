---
name: workbench-motion-audio
description: "把已有音频的振幅、频谱和节拍转换为动画曲线，核对原声、控制层与混音峰值。"
metadata:
  label: "音频驱动与节拍"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 音频驱动与节拍

原声视频需 sound 为 true，独立音频层调整 volume，100 代表原始音量。先用 motion.get 和素材信息检查轨道时段、静音、偏移、重映射及父级时间范围。只将有权使用的画布原件通过 motion.import_media 导入。确认对白没有在两条轨道上重复播放。

在工作台选择工作区和目标画面层，打开「音频驱动」。可选择单个音源或完整混音，振幅使用双声道 RMS。低频为 20 到 250 Hz，中频为 250 到 2000 Hz，高频为 2000 到 16000 Hz。用节拍脉冲做瞬时强调。调整归一化和衰减，观察静音、主拍和余音。

直接写入画面属性，或用「生成控制层」得到缩放为 0 到 100 的空对象。声波唱片模板已经提供同名控制层，可将真实结果按 0 到 100 覆盖它的缩放。把标题缩放控制在约 94 到 108，避免遮挡或闪烁。只覆盖与工作区重叠的部分。标记和单条关键帧轨道各自最多 256 项。

示例只演示控制曲线与画面的关系，数值为合成测试数据。没有音频分析结果时不要声称已识别真实节拍。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "音频驱动与节拍",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "disc",
      "kind": "ellipse",
      "name": "节奏图形",
      "width": 360,
      "height": 360,
      "fill": "#FF5E3C",
      "expressions": {
        "scale": "94+layer(\"amplitude\").scale*0.14"
      }
    },
    {
      "id": "amplitude",
      "kind": "group",
      "name": "振幅控制",
      "keys": {
        "scale": [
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
            "frame": 23,
            "value": 8,
            "ease": "smooth"
          },
          {
            "frame": 30,
            "value": 72,
            "ease": "smooth"
          },
          {
            "frame": 42,
            "value": 6,
            "ease": "smooth"
          },
          {
            "frame": 60,
            "value": 96,
            "ease": "smooth"
          },
          {
            "frame": 76,
            "value": 0,
            "ease": "smooth"
          }
        ]
      }
    }
  ],
  "checkFrames": [
    15,
    23,
    30,
    60
  ]
}
```

## 验收

试听工作区首尾与主拍，核对图形峰值、时码及音量。在合成检查中观察限幅前峰值和 RMS。出现超过 0 dBFS 的采样点时降低重叠区音量。回放与导出都需验证。
