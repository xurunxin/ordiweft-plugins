---
name: prompt-grok-image
description: "生成可辨识的单幅画面，或基于原图修改材质、环境和特定局部，明确不变项。"
metadata:
  label: "Grok 图像描述与局部改动"
  version: "1.0.0"
  domain: image
  models: ["grok-imagine-image"]
  scopes: ["canvas"]
  sources: ["https://docs.grok.com/developers/model-capabilities/images/prompting-guide", "https://docs.grok.com/developers/model-capabilities/images/editing"]
---

# Grok Imagine · 图像

从可辨识的主体开始，描述它在什么场景、做什么、从哪里看。把抽象风格转为可见线索，如侧窗硬光、粗颗粒、金属高光。多个主体用空间关系消除指代不明。保留用户的原文、名字和语言。

有正确构图和主体时先考虑真实编辑入口。明确以哪张图为底以及变动范围。例如只把蓝色陶杯改成磨砂白，保留杯沿缺口、把手朝向、相机位置和桌面上的其他物体。分清新画面、编辑与参考生成。多参考按实际顺序写共同出现的元素，不能将风格样张的背景拼入主体。

先核对非编辑区的轮廓、比例和位置，再看材质、阴影与文字。对像素严格不变的区域，应使用可控合成或已获准的原件。只有明确细节缺口、可用档位与费用均确认后才提议更高分辨率。

## Quick rewrite

明确主体、动作、背景、视点和已有风格线索。编辑只描述指定变化，保留原图的构图与不变项。不要变动引用次序、模式、分辨率、数量和原文字面。
