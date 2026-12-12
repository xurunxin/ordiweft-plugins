---
name: prompt-wan
description: "万相视频的主体、场景、动作、运镜及参考素材分工。区分不同接入版本、输入模式和声音支持。"
metadata:
  label: "Wan 镜头与动作"
  version: "1.2.0"
  domain: video
  models: ["wan3", "wan-3"]
  scopes: ["canvas"]
  sources: ["https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide", "https://help.aliyun.com/zh/model-studio/text-to-video-prompt", "https://github.com/comfyanonymous/ComfyUI_examples/blob/f9431bb000ce792094ff345446e22cac1ea6cef3/wan/README.md"]
---

# Wan shot refinement
Preserve subject and scene. Clarify motion and camera direction, limit each short shot to feasible actions and maintain continuity. Include audio only if host metadata supports it. Keep reference roles and exact dialogue. Public documentation does not authorize unimplemented web/video inputs. Parameters and duration remain host-owned.

## Reference production

For a verified DashScope Wan 3 route load the current video model's input_mode. Use the generic video reference checklist to stage one clean seated opening or two matched doorway/table frames. In first_last_frame the adapter maps the first image to first_frame and the second to last_frame; retain both independent assets in this order. For a camera reveal use internal blocking to check foreground overlap, then bind the finished image(s) accepted by the selected mode. Record the camera path separately from the stationary actors. The reference mode accepts image references, so keep a rehearsal video internal. Recheck source pixels, registration and actual input order when revising one frame.

Adapter source inspected 2026-12-02: [Wan catalog and adapter](https://github.com/xurunxin/ordiweft-plugins/tree/655f8335390b894ace128fa0ac9757eb08da9cdc/native/dashscope).

## 多版本与时间线

先核对具体版本与模式。万相 2 系列可用“主体 + 环境 + 运动”搭建单镜，图生视频聚焦运动与相机。3 系列按实际入口逐一分配参考的外观、动作或声音。上面的百炼 Wan 3 示例仅用于对应接入。社区早期图生视频示例可帮助区分首帧和文生路径，不沿用采样设置、素材上限和语法。

例如俯拍茶桌，茶壶在左，右侧茶杯保持不动，水流完全停止后相机向茶杯推进。指定的引用及顺序交给宿主转换。多镜功能要由实际入口确认，不能用时间标签模拟精确剪点。原视频编辑保留时序和未改区域。对白或音色参考先核实声音能力与授权，参考并不能保证逐字合口型。

验收看主体位置、接触关系、运动与物理结果，字幕和配乐可在后期修复。只改机位时优先复用已有角色及场景原图，不新做全套参考。

## Quick rewrite

按时间顺序分开主体运动、环境变化与摄影机方向。逐字保留对白、实际参考角色与先后顺序，沿用原模式，不添加参考、切镜或声音开关。
