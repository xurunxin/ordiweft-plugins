---
name: prompt-flux
description: "区分 FLUX 文字生成、Kontext 图像编辑与多图变换。优先写清要改什么、在哪里改和必须保留的细节。"
metadata:
  label: "FLUX 图像编辑"
  version: "1.1.0"
  domain: image
  models: ["flux"]
  scopes: ["canvas"]
  sources: ["https://docs.bfl.ai/kontext/kontext_image_editing.md", "https://docs.bfl.ai/guides/prompting_unified_basics.md", "https://docs.bfl.ai/guides/prompting_guide_flux2.md", "https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/flux/README.md"]
---

# FLUX · 材质与精确改动

新图从主体和空间关系开始，补上有辨识度的材质、机位、媒介和用光。编辑以明确动词、具体物体和相对位置开头，写清不变的外观、构图、比例、背景与视角。区分 FLUX 不同版本的文生图、多参考与编辑入口。模型家族名不能证明已支持某项控制。

## 最小改动

- 例，将画面左侧的亮面瓷瓶改为无釉粗陶，保留瓶形、口沿缺口、桌面和取景范围，只让高光随材质改变。文字替换同时列出旧文字和新文字的准确写法与所在位置。风格变化应点出笔触、配色和媒介，说明哪些结构不能改变。
- 有多张输入时给每一张指定角色。一次需要多处互不相关的变化时，先试着把相互关联的改动写在一起。只有互相干扰或必须确认中间状态时才拆步并另核费用。后一步使用已确认版本。
- 官方编辑示例与社区工作流都区分原图编辑和从零开始生成。社区节点参数、局部工作流和权重不作为本渠道开关。不要凭空创建蒙版或改变画幅。

先核对未修改区、原有纹理和镜头裁切，变化范围过大时收紧编辑对象。需要原区域逐像素不变就保留原件并用合成工具。

## Quick rewrite

编辑先写局部变化，标出主体、取景和应保留的细节。文字替换逐字保留新旧原文。新图只梳理已有物体关系和用光，不补造参数或来源。
