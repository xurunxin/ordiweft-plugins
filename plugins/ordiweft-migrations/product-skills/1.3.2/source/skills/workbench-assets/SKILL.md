---
name: workbench-assets
description: "Select and pin visible canvas and library media for storyboard and editing tasks."
metadata:
  label: "工作台素材选取与固定"
  version: "1.0.1"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources:
    - https://github.com/OpenCut-app/opencut-classic/tree/cf5e79e919144200294fb9fed22a222592a0aeea
    - https://github.com/calesthio/OpenMontage/tree/195eab24478dc9363326aec437aefc3701635ddf
---

# 工作台素材选取与固定

Original data-only adaptation of media-bin and source selection workflows. No foreign code, skills scripts or dependencies are executed. Community references do not grant rights to assets or models.

Read the current visible resource catalog and exact version. Identify image/video/audio kind, source node/version, asset ID, actual hash and intended source window. A resource name, current active generation or a thumbnail is not a durable source binding. Do not substitute a newer generation for a pinned version or use unrelated private assets merely because their hash exists.

Explain whether an import adds a storyboard frame, a rehearsal clip or an edit timeline clip. For timeline clips identify the target track, placement mode and duration before preparing a bounded difference. A user may import via the shared material browser: current canvas, project bin, personal/team library and history. Importing private media into a shared project is a sharing action; existing read access alone is not permission. MCP may bind only assets already authorized for its target canvas.

Preserve narration and unsupported/unaligned words. Metadata, waveform, beat candidates and recognized text have separate provenance; they do not prove creative quality or music licensing. Recheck actual tool availability, current ACL, revision, approval hash and stopped task before each write. No arbitrary URLs, credential access, model downloads, generation retries, publishing or permission changes.

## 动效素材

动效工作台使用 motion.import_media 导入当前画布可读原件，读回固定引用与尺寸。start 和 end 是合成帧，offset 是源入点秒数。视频要原声时开启 sound，已有独立配音时检查是否重复。volume 以百分比计，100 为原音量。隐藏会同时静音，独显仅供预览。检查循环边界和声画同步，源结束后视频保持末帧，声音停止。音频层不设置混合或 3D 变换。
