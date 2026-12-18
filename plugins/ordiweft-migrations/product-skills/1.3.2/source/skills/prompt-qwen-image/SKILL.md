---
name: prompt-qwen-image
description: "中文海报、信息图和图文编辑。逐字固定文案，用空间区域表达版式与阅读层级。"
metadata:
  label: "Qwen 图像语义"
  version: "1.1.0"
  domain: image
  models: ["qwen-image"]
  scopes: ["canvas"]
  sources: ["https://help.aliyun.com/zh/model-studio/qwen-image-3-0", "https://github.com/QwenLM/Qwen-Image", "https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/qwen_image/README.md"]
---

# Qwen Image adaptation
Keep identities, names, intended relationships and all visible lettering. Clarify composition, lighting and materials without new narrative facts. For editing, state the local change and retained regions. Current model/channel versions can differ from the open-source 2512 enhancer; this skill is a conservative adaptation, not its executable implementation. Do not change reference bindings or generation parameters.

## 中文排版与图表

从画面用途和信息顺序倒推布局，按区域分别给出原文、对齐、相对字号和与图片的关系。例如上方居中一行“春日市集”，下方只放“4 月 12 日”，右侧为半身人物，左侧留出正文区。不要把版面说明也渲染成可见标题。长文或数据表优先在可检查的图层中排版。

要改原有图片时明确底图、原文和替换文字，固定非编辑区、尺寸、标志与相对位置。区分文生图和编辑模式。社区部署示例中的编辑与生成路线可帮助判断需要什么输入，不能把公开权重、工具节点或采样值照搬到接入渠道。

按原稿逐字核对中文偏旁、专名、币种、数字、日期和标点，再检查图例、数值、对象数量和阅读顺序。若只是一个数值出错，优先重排或局部修复。精确数据以来源为准，未验证的文字不能宣称正确。

## Quick rewrite

先明确区域、主体和阅读层级，按位置逐字保留标题、正文、数字与专名。编辑注明局部变化和不变区域，不新增文案、假数据、素材或参数。
