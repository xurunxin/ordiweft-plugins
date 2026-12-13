---
name: prompt-z-image
description: "构思光影清晰的场景，保留中英文字内容与标牌位置，分开文生图和编辑能力。"
metadata:
  label: "Z-Image 写实与中英标牌"
  version: "1.0.0"
  domain: image
  models: ["z-image"]
  scopes: ["canvas"]
  sources: ["https://github.com/Tongyi-MAI/Z-Image", "https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/z_image/README.md"]
---

# Z-Image · 场景和文字

先写主体、动作和环境，再给机位、光线方向、色温和可见材质。需要中英文招牌时，将原字、载体、所处位置、字色和背景对比分开。例如雨后书店门口，眼平中景，冷色街道映出橙色窗光，门上方深蓝招牌一行白字“风与纸”。引用示例的结构即可，不能把示例内容写入用户画面。

Turbo 的官方演示可启发写实场景和中英文文字表达。社区工作流展示了独立的推理配置，渠道并不一定开放对应参数。不移植采样步数、负向词、加载器或权重，也不凭 Turbo 名称断定价格。只有实际提供参考图和编辑模式时才可承诺编辑操作。

对照原文检查字形、空格、英文大小写和透视。短标题错误只修错处，密集段落优先可控排版。系列产品需要严格保持轮廓时先核对可复用外观的渠道。

## Quick rewrite

写清可见主体、动作、空间、取景和用光。把现有中英文文字逐字放回原载体和位置。不要新增采样参数、标牌文字、参考或编辑模式。
