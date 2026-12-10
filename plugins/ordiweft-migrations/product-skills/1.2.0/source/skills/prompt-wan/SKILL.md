---
name: prompt-wan
description: "Conservative model-specific prompt adaptation for Wan 镜头与动作"
metadata:
  label: "Wan 镜头与动作"
  version: "1.1.1"
  domain: video
  models: ["wan3", "wan-3"]
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-H3/blob/d21241f0a4b3acbb34c97dae47fa417b7065e438/skills/h3-prompt-writing/SKILL.md", "https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide", "https://github.com/shinshin86/comfy-agent/blob/main/docs/minimax-h3-prompting.md"]
---

# Wan shot refinement
Preserve subject and scene. Clarify motion and camera direction, limit each short shot to feasible actions and maintain continuity. Include audio only if host metadata supports it. Keep reference roles and exact dialogue. Public documentation does not authorize unimplemented web/video inputs. Parameters and duration remain host-owned.

## Reference production

For a verified DashScope Wan 3 route load the current video model's input_mode. Use the generic video reference checklist to stage one clean seated opening or two matched doorway/table frames. In first_last_frame the adapter maps the first image to first_frame and the second to last_frame; retain both independent assets in this order. For a camera reveal use internal blocking to check foreground overlap, then bind the finished image(s) accepted by the selected mode. Record the camera path separately from the stationary actors. The reference mode accepts image references, so keep a rehearsal video internal. Recheck source pixels, registration and actual input order when revising one frame.

Adapter source inspected 2026-12-02: [Wan catalog and adapter](https://github.com/xurunxin/ordiweft-plugins/tree/655f8335390b894ace128fa0ac9757eb08da9cdc/native/dashscope).

## Quick rewrite

Clarify subject motion and camera direction separately in chronological order. Describe continuity only across the supplied shots and retain all original dialogue and reference roles.
