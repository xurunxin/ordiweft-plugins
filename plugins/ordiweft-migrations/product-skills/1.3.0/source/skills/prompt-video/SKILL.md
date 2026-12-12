---
name: prompt-video
description: "Refine video prompts into feasible shot, action and audio instructions for the selected generation mode. Use for text, keyframe or reference video prompts, including verified H3 and Wan routes."
metadata:
  label: "视频镜头提示词"
  version: "1.4.0"
  domain: video
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-H3/blob/d21241f0a4b3acbb34c97dae47fa417b7065e438/skills/h3-prompt-writing/SKILL.md", "https://help.aliyun.com/zh/model-studio/wan3-video-generation-prompt-guide", "https://docs.byteplus.com/en/docs/modelark/seedance-2-5-prompt-guide", "https://github.com/LearnPrompt/awesome-seedance/blob/8e72f6d967a492b1f8e7ad280db91d8690d95583/docs/templates/en/storyboard-grid-to-video.md"]
---

# Video prompts

## 从交付倒推镜头

简单单镜直接做。复杂作品先定义最终时长、比例、镜头事件、对白时点和切点，检查前后位置、光线、视线及过渡。再确定每镜需要控制外观、动作、端点、声音、原片编辑还是多镜连续性，据此填写实际支持的 visualGoals。必须具备的输入模式、时长与参数另外核对。把已经存在的素材、需要准备的参考、仅供预演的图和最终交付分开。

按同单位比较一次直出和分镜合成，逐项核对中间图、独立镜头、配音及后期，未知费用单列。没有可比报价时不能称最便宜。长片一次生成可能增加局部返修代价，分镜则多出接点和身份核对。先检查是否只需剪辑、字幕或动效就能交付。选择真实可用的模型或工作台，缺口明确后再提预算。只有真实回执、正确输出版本和逐项验收才能支持交付声明。

Read model/channel, mode, duration, actual mapped prompt field and reference roles. The host's implemented input set limits the plan even when a model's public documentation describes more modalities.

For dynamic input ports, call `capabilities.describe` with `type`, `provider` and `model` together. Check `modelInputPorts`, the current model input-mode limits and the actual prepared media before submission. Audio must be an actual audio reference with verified bytes, not a persistent voice ID or a filename in prompt text.

1. Distinguish text-only, first-frame, last-frame, first/last-frame and full-reference operations. Describe continuity from/to supplied keyframes, and specify which references control identity, appearance, motion, camera or sound.
2. Use a feasible timeline: subject action and camera behavior per shot, deliberate transitions, consistent characters/scene. Keep the user's exact dialogue and on-screen text; request clarification for an impossible dialogue/time constraint instead of silently cutting words.
3. Give audio a clear role when supported: dialogue, physical/ambient sound and background music. Do not promise native synchronized sound for a model that lacks it.
4. Preserve host reference placeholders. The payload adapter converts them to the correct channel labels after resolving actual input order. Do not hand-renumber assets, add nonexistent references, or paste native H3 tags into a TapNow field.

For a verified H3 route, the base/keyframe guide uses `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music`. The full-reference guide additionally organizes subject definitions, summary, retention and detailed description. Use only the selected mode's current guide; do not invent exact trained timing syntax from memory. When exact guide content is unavailable, return a marked generic candidate instead of claiming full conformance.

Example: «中景。师傅起先俯身在工作台前，缓慢抬头，把扳手放在台面。镜头轻推，停在手离开扳手的一刻。工装与侧窗光保持一致，只留车间底噪。» If the user also asks to keep recorded dialogue, bind the actual audio and speaker, then use a mode that accepts it. If a storyboard grid is the user's reference, describe how shots connect and explicitly request a continuous picture without grid lines. A five-second shot with a long speech is a timing conflict to solve before submission.

For a verified Wan3 route, organize the overall goal, bounded shots, reference roles and requested sound. Keep the host's narrower material and task support. Other routes without a verified dedicated guide receive generic shot/motion guidance and an explicit applicability label.

Return candidate text, change summary, preservation checks and any unresolved constraint. Generation and extra camera/parameter changes are separate authorized actions.

Sources, inspected 2026-10-18:

- [H3 official prompt Skill and links to its base/reference guides](https://github.com/MiniMax-AI/MiniMax-H3/blob/d21241f0a4b3acbb34c97dae47fa417b7065e438/skills/h3-prompt-writing/SKILL.md).
- [Wan3 official prompt guide](https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-prompt-guide).

For Seedance, use the reviewed channel guide when available. Preserve exact dialogue, speaker bindings, off-screen speech and requested physical sound. Do not drop audio to qualify for a different execution channel.

Do not infer implementation limits from third-party workflow examples. The host's ComfyUI and TapNow adapters are authoritative for reference conversion and accepted frame/duration limits.

## Reference production

For a reference-controlled shot, read the enabled provider/model/mode and input ports. Use task.prepare with media and referencePlan (this skill ID and this section title). Record one stable item per necessary artifact, its purpose, consumer, instructions, preserve constraints and createWith. Give video inputs a one-based position. Use an explicit role only if the current model declares that input role. Before production omit nodeId and assetId and use pending. Sources identify actual node:<id> or attachment:<id>. Reuse a suitable existing asset. Generate finished images via the existing image draft/budget/job tools. For staging use director.get/patch/evaluate and freeze a PNG with director.render.prepare(referenceOutput=true). The active task page renders that snapshot. Query director.render.get on the original receipt. Retrieve the completed render's actual canvas node and asset. Include the director-stage node in sources when future changes to that stage should trigger review. Keep diagrams, grids, arrows, white models and camera rehearsals for agent_review or image_generation. Author a separate clean frame when needed.

- Opening action: for standing up and turning, show one seated subject with space for the turn, visible feet and weight supported by the chair. Inspect the real starting pose, clothing and movement clearance. Repair a standing start before binding it.
- Paired keyframes: use two independent images. Make the ending from the checked opening, preserving identity, clothing, lens, door, table and light. Check that the walk fits the duration. Bind doorway first, table last; never feed a contact sheet as the opening.
- Camera reveal: keep the people still. Stage the lateral camera path and foreground occluder; inspect starting overlap and final separation. Check the clean frame(s) for visible rigging, labels and accidental subject movement. A rehearsal influences the prompt unless the actual mode can take it as input.

After production call media.read_image or media.read_video on the real node and asset. Examine returned pixels. Record what can be seen and what needs changing. Metadata or a generation prompt cannot support a pass. Keep uncertain items unknown. Revise the item via task.prepare with previousId and only changed items; retain other outputs. Run models.recommend and models.guidance for the final real inputs. Call canvas.create_generation with referencePreparationId set to the latest preparation.id; omit references and use the final candidate parameters. Use appearance=working_preview for annotated work. A director render used directly as a video input needs appearance=finished_frame and an observation of its clean final appearance. The host wires the checked inputs in order. Follow the normal generation budget and approval. Inspect output frames separately. An unknown outcome requires generation.get for the original job.
