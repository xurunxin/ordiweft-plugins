---
name: workbench-motion-space
description: "编辑三维图层、透视镜头、灯光、挤出、几何体与 GLB 模型，检查深度遮挡并和导演台交换机位。"
metadata:
  label: "空间图层与摄像机"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/xurunxin/Ordiweft/blob/main/docs/reference/motion-workbench.md", "https://github.com/xurunxin/Ordiweft/blob/main/internal/motion/fields.json"]
---

# 空间图层与摄像机

已有合成先查建模层、当前活动摄像机和裁剪范围。普通画面层与空对象开启 threeD。X 向右，Y 向下，Z 正值远离观众。rotationX、rotationY 与 rotation 分别绕三轴旋转，单位为度。四视图的顶视和侧视用来分离重叠物体，切换世界和局部手柄前确认父级旋转。

camera、light、mesh 与 model 固定启用 3D。当前帧生效的最上方摄像机决定成片。focalLength 单位为毫米，以 36 mm 水平画幅计算。用 aimAt 引用同合成内的目标层。想改变透视关系时移动镜头，想保持机位时调焦距。用 cameraNear、cameraFar 排查裁切。

连续的普通空间层共享深度。2D 层、后期效果、非默认混合或遮罩可能分开深度组。先用简单材质和相交几何核对遮挡，再逐项恢复合成效果。开启阴影需要灯与物体投射、接收面接收。可以用 extrusion、bevel 为文字或形状增加厚度和倒角。

通过素材面板导入自包含 GLB 或嵌入贴图的 glTF 2.0。模型 modelClip 从 1 起选择动画，0 为静止。不得伪造素材路径。和导演台交换透视机位时，用相同像素每米比例，默认 100。导入会新增相机，检查活动范围和切镜点。

## 可复现的试算

下面是 motion.validate 的独立示例。省略 nodeId 只试算新合成，使用真实项目时先通过 motion.get 读取再按现有 ID 修改。宿主未提供该工具时，按当前字段表检查并核对差异。

```json
{
  "title": "空间图层与摄像机",
  "settings": {
    "width": 1280,
    "height": 720,
    "fps": 30,
    "frames": 90
  },
  "layers": [
    {
      "id": "lens",
      "kind": "camera",
      "name": "推镜",
      "aimAt": "ring",
      "keys": {
        "focalLength": [
          {
            "frame": 0,
            "value": 44,
            "ease": "smooth"
          },
          {
            "frame": 89,
            "value": 62,
            "ease": "smooth"
          }
        ]
      }
    },
    {
      "id": "key",
      "kind": "light",
      "name": "主灯",
      "aimAt": "ring",
      "lightType": "directional",
      "intensity": 220
    },
    {
      "id": "ring",
      "kind": "mesh",
      "name": "圆环",
      "meshType": "torus",
      "fill": "#893EFF",
      "roughness": 22,
      "keys": {
        "rotationY": [
          {
            "frame": 0,
            "value": 15,
            "ease": "linear"
          },
          {
            "frame": 89,
            "value": 198,
            "ease": "smooth"
          }
        ]
      }
    }
  ],
  "checkFrames": [
    0,
    37,
    89
  ]
}
```

## 验收

用活动摄像机核对最近、最远、穿越和转侧的帧，确认文字边缘、模型动画和光影。辅助视图只参与编辑。交付前用实际导出的同一时刻检查。
