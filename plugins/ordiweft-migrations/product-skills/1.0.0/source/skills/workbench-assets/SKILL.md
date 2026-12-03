---
name: workbench-assets
description: "Select and pin visible canvas and library media for storyboard and editing tasks."
metadata:
  label: "工作台素材选取与固定"
  version: "1.0.0"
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
