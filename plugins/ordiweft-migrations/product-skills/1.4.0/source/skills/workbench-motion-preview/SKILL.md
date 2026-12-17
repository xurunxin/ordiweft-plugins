---
name: workbench-motion-preview
description: "处理视频回放、声音同步、本机代理和缓存，区分结构校验、抽帧预览与真实输出。"
metadata:
  label: "回放、检查与交付"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 回放、检查与交付

先记下画幅、帧率、工作区、活动素材数量和实时播放帧率。用同一区段比较冷启动、第二次回放和跳帧定位。把解码、画面绘制和混音分开排查。保留用户的原件和合成输出分辨率。

「回放与缓存」可自动降采样或固定 1/2、1/4。时间尺绿色表示内存帧，蓝色表示磁盘帧。内存约 96 MiB，可选的本机磁盘缓存约 192 MiB，使用后可清理。对长边很大的视频，可在支持 WebCodecs 的浏览器生成最长边 960 像素的静音代理。声音沿原始音轨播放。代理和缓存仅用于预览。

用 motion.validate 检查候选补丁的结构、missingMedia、pictureGaps 和 checkFrames。可附带不超过 8 个核对帧。缺失时按图层找原件，画面空档要结合透明片头或刻意留白判断。workbench.review 的 continuousPicture 也可检查动效时间线。下例有意留下第 30 到 35 帧的空档。

「合成检查」用原件缩小抽样，显示绘制与像素读取时间、纯透明帧及 Shader 错误。方案对比也能查看同一时刻的画面变化比例。60 秒以内混音测全段，长片只查采样窗口。确认检查范围后再说明峰值、音量和同步情况。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "回放、检查与交付",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "first",
      "kind": "solid",
      "name": "第一段",
      "end": 30,
      "fill": "#1458CE"
    },
    {
      "id": "second",
      "kind": "solid",
      "name": "第二段",
      "start": 36,
      "fill": "#FFA83C"
    }
  ],
  "checkFrames": [
    29,
    30,
    35,
    36
  ]
}
```

## 验收

试算只返回结构。交付视频时按宿主提供的 motion.export 和原任务回执确认保存、解码、尺寸、时长、画面与音轨。未知结果先查原回执。保留可编辑合成时下载工程 JSON 或带原件 ZIP，说明哪些片段真正看过或听过。
