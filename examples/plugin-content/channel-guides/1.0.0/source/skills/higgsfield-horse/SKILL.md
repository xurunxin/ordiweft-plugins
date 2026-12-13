---
name: higgsfield-horse
description: 区分文字起镜、单张起镜和多图参考，保留渠道的真实模型路径。
metadata:
  label: Higgsfield 的 Happy Horse 路线
  version: 1.0.0
  domain: video
  scopes: [canvas]
  models: ["alibaba/happy-horse/image-to-video", "alibaba/happy-horse/reference-to-video", "alibaba/happy-horse/text-to-video", "alibaba/happy-horse/v1.1/image-to-video", "alibaba/happy-horse/v1.1/reference-to-video", "alibaba/happy-horse/v1.1/text-to-video"]
  sources:
    - https://open.higgsfield.ai/models/alibaba/happy-horse/image-to-video/api-reference
    - https://open.higgsfield.ai/models/alibaba/happy-horse/reference-to-video/api-reference
    - https://open.higgsfield.ai/models/alibaba/happy-horse/text-to-video/api-reference
    - https://open.higgsfield.ai/models/alibaba/happy-horse/v1.1/image-to-video/api-reference
    - https://open.higgsfield.ai/models/alibaba/happy-horse/v1.1/reference-to-video/api-reference
    - https://open.higgsfield.ai/models/alibaba/happy-horse/v1.1/text-to-video/api-reference
    - https://github.com/xurunxin/ordiweft-plugins/blob/942c6c5d329937cb177a3acdb758951e58d5625d/plugins/ordiweft-migrations/higgsfield/1.1.0/source/release.json
---
按 higgsfield 1.1.0 的入口编写。使用时先核对当前型号、模式、可编辑字段与素材。只处理已选任务，价格与可用性以实际回执为准。

## Reference production

文字起镜先定场景和初始动作。单图起镜只补图中尚未发生的动作。多图时按人物、场景、风格列出参考分工，例如保持图一人物外观，让他走进图二的咖啡馆。按实际模式核实图数、时长与比例。

## 交付前检查

不要照搬 APIMart 的参数、图片上限、尾帧或改片入口。检查主体移动、人物交换、时间连贯、镜头末尾构图和原声。原图不变时先复用，减少整套重做。

## Quick rewrite

按本渠道文生、单图或多参考的已选用途润色动作和机位，准确保留参考顺序、时间与对白，不写入其他渠道标记或尾帧指令。
