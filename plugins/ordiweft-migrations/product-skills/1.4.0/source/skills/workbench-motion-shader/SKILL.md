---
name: workbench-motion-shader
description: "用 GLSL 实现自定义动效，串联输入、暴露可动画参数、处理多遍与反馈，并排查编译问题。"
metadata:
  label: "自定义 Shader 与效果节点"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 自定义 Shader 与效果节点

先看目标层的 effects、output、纹理来源与可用参数。保留原效果，每个效果的 input 引用本层 source 或上游 ID。input2 默认沿用 A，texture 可借同一合成内另一个可用图层作为 B。改 effects 时提交完整数组，并把 output 指向期望的末端。避免任何交叉引用环路。

在工作台节点编辑器写返回 vec4 的 GLSL ES 3.00 函数体。uv 为归一化坐标，color 为当前位置的 A，sampleA(uv) 和 sampleB(uv) 用来偏移取样。uResolution 为当前渲染像素尺寸。需要屏幕像素偏移时除以对应轴尺寸。保留原 alpha 可避免把透明字幕变成色块。以 uTime 控制秒数。amount 为 0 到 100。

参数在独占一行的 // @param 中声明，最多 8 个。float 顺序为默认值、最小值、最大值。color 接六位十六进制色值，在 params 内分成 tint.r、tint.g、tint.b 三个 0 到 255 的通道。强度轨道写在效果的 keys，各参数轨道写在对应的 params 通道中。

用 // @passes 2 做横纵分离处理，uPass 从 0 开始，最多 4 遍。用 // @feedback 4 和 samplePrev(uv) 做最多 8 步的确定性历史效果。两种模式分成不同节点。反馈重放图层变换和控制值，视频、子合成、上游效果和 B 使用当前帧内容。需要真实历史视频时用独立错时实例。仅使用有界的 for (int i=0; i<4; i++) { … }，全部步骤累计最多 32 次，不写数组、预处理器和反斜杠。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "自定义 Shader 与效果节点",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "name",
      "kind": "text",
      "name": "片头",
      "text": "WAVE",
      "effects": [
        {
          "id": "tone",
          "kind": "shader",
          "amount": 100,
          "input": "source",
          "input2": "source",
          "code": "// @param gain float 0.8 0 1\n// @param tint color #32CDFA\nfloat w = 0.5 + 0.5 * sin(uv.x * 8.0 + uTime * 3.0);\nreturn vec4(mix(color.rgb, tint, w * gain), color.a);",
          "params": {
            "gain": {
              "value": 0.8,
              "keys": [
                {
                  "frame": 0,
                  "value": 0,
                  "ease": "smooth"
                },
                {
                  "frame": 28,
                  "value": 1,
                  "ease": "smooth"
                },
                {
                  "frame": 89,
                  "value": 0.3,
                  "ease": "smooth"
                }
              ]
            }
          }
        }
      ],
      "output": "tone"
    }
  ],
  "checkFrames": [
    0,
    28,
    89
  ]
}
```

## 验收

motion.validate 只验证结构和受限语法。打开合成检查，确认 WebGL 2 实际编译成功，再看首尾、边缘和动态中段。遇到编译错误先定位行号、函数和类型。预览旁路时仍需修复、禁用或改接输出后才能导出。
