---
name: prompt-voice-design
description: "Describe a new voice, select a preview line and verify whether a matched voice-design or cloning model returns audio or an enrolled voice."
metadata:
  label: "音色设计与试听"
  version: "1.1.1"
  domain: speech
  models: ["voice-design-1", "voice-clone", "voice-design-auto", "breeze-voice-design", "breeze-voice-clone"]
  scopes: ["canvas"]
  sources: ["https://github.com/fishaudio/docs/blob/main/api-reference/endpoint/openapi-v1/voice-design.mdx", "https://platform.minimax.io/docs/api-reference/voice-design-design.md", "https://huggingface.co/BreezeBlue/Breeze-TTS-2"]
---

# Voice design, audition and reuse

For a concrete voice design request, take the shortest available path. If the user named a provider or model, query that channel's current capability once. Read a referenced image or script once and reuse the facts from that result. When the user asks for a script excerpt, copy a coherent stretch of actual dialogue in order and fit it to the current model's length limit. Avoid splitting words or inserting acting cues into their spoken text.

Prepare a `voice-design` draft with `node.create` using the current schema. With a request for multiple drafts, batch only if the available tool can present all of its changes for review. If the goal ends at creating a node, report that saved node. If the goal is an audible design, continue after the draft receipt with `generation.prepare` using its real node ID. Use the current budget or present one approval for the remaining paid work. Do not ask for confirmation of facts that the user already supplied or repeat successful capability reads. If an approval, missing sample, or unconfirmed receipt blocks progress, state what is saved and identify the exact next decision or receipt.

First distinguish designing a new voice from cloning an authorized sample and reading new dialogue with an existing voice. For design, express an audible goal with register, texture, articulation, pace, language and performance context. A short audition line should exercise the desired voice. Preserve an exact line supplied by the user.

Keep voice description, audition line, sample transcript and future spoken content separate. In Fish voice-design-1 the audition field is reference_text. In the MiniMax and Breeze design entries, check preview_text. For cloning, an existing reference recording and its exact transcript describe the source, while a new dialogue script belongs in the later speech action. Never convert a clone into redesign to make a missing input pass.

Example: describe «成年女声，中低音区，带一点气声，咬字清晰；像隔着工作台跟熟人说话。» Audition line «灯亮了，咱们再听一次。» Submit only when specifically authorized. After receiving audio, listen for pacing, language and the desired vocal traits. Check actual returned result kind. Fish design returns candidate audio; it can be used as audio where a compatible model declares the input. An enrolled voice ID requires a compatible save or cloning receipt. Do not use a candidate recording where the target requires a saved provider voice ID.

## Quick rewrite

Clarify the requested vocal texture, pace and delivery. Preserve the sample script, speaker identity and bound recording. Never invent a reference voice.
