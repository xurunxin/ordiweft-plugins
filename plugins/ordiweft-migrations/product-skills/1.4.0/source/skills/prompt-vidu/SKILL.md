---
name: prompt-vidu
description: "把多主体身份、动作和起止构图区分处理，核对不同 Vidu 模式的参考条件。"
metadata:
  label: "Vidu 多主体与端点控制"
  version: "1.0.0"
  domain: video
  models: ["vidu"]
  scopes: ["canvas"]
  sources: ["https://platform.vidu.com/docs/api-reference/video-models/vidu-q3/reference-to-video.md", "https://platform.vidu.com/docs/api-reference/video-models/vidu-q4-preview/reference-to-video.md", "https://platform.vidu.com/docs/api-reference/video-models/vidu-q4-preview/start-end-to-video.md"]
---

# Vidu · 保持主体，交代位置

多主体先列每个角色的识别点、开场位置与动作归属，再说明彼此互动和遮挡关系，避免只写代词。例如左侧戴围巾的人递出花束，右侧灰衣人双手接住，镜头在交接时保持两人同框。需要声音时标明对白归属和时间，另查该渠道是否实际提供。

## Reference production

- 主体参考只取需要的外观，逐一绑定实际素材。官网的主体库名称不能用作宿主资产 ID。若渠道仅支持一张输入，先比较复用已有同框定稿与改选支持多图的路线，不能直接上传多张或凭空多出一个角色。
- 起止帧模式按时间放置端点。检查构图差、尺度、姿势和过渡所需时间。有首帧而无尾帧时不虚构终点图片。只要同一人物、不要求画面端点时优先核对主体参考模式。
- 对照首、中、尾检查角色互换、服饰变形、手部接触和运动方向。遇到穿插错误先尝试减少遮挡的镜头设计。需要分镜拆拍时，保留已通过的片段并重新估算缺口。

## Quick rewrite

给每位已有主体明确位置、身份特征与动作，按原用途保留参考与端点。说明互动和机位变化，不增加主体库标记、角色、原图或控制字段。
