---
name: prompt-speech
description: "Refine supported speech-delivery or voice-design instructions while preserving spoken text, samples and model-bound voice identity. Use for TTS style or voice-description fields, not automatic transcript rewriting or voice cloning submission."
metadata:
  label: "语音与音色指令"
  version: "1.3.0"
  domain: speech
  models: []
  scopes: ["canvas"]
  sources: ["https://help.aliyun.com/zh/model-studio/qwen-tts-api", "https://docs.fish.audio/features/text-to-speech/drama-3", "https://platform.minimax.io/docs/api-reference/speech-t2a-http.md", "https://huggingface.co/BreezeBlue/Breeze-TTS-2"]
---

# Speech and voice instructions

## 先看声音用途

分开新音色试听、既有音色朗读、多人对白和口型任务。核对已授权来源、支持的语言、说话人数量与输出时长。先固定原文和发音要求，品牌、多音字与数字重点听查。口播参考用实际成品时长控制镜头与字幕，严苛同步需求预留剪辑余量。音色相似、逐字正确与声画同步分别验收。已有合格音轨只缺降音量或切点时复用原件。比较语音成本时保留平台的实际计量单位，未知价格和缺少听审都要标明。

Identify the actual field: spoken text, delivery instruction, voice design description or sample/voice asset. Read the current provider/model schema and bound voice compatibility.

- Preserve spoken text byte-for-byte by default, including punctuation, names and language. Fish TTS is an explicit exception only when context.prompt.format=fish-tts and mode=compose: treat the source as a brief, use prompt-fish-audio to draft a model-compatible script, and clearly label spoken-content changes in the candidate summary. In annotate mode, preserve the spoken text exactly and only change supported inline controls.
- Describe a requested delivery using concrete pacing, energy, emotion, articulation and vocal traits, only in supported fields. Fish models support inline square-bracket cues; Drama 3 additionally supports documented paired controls. Do not invent SSML/control tags for an unsupported channel.
- For voice design, refine the requested vocal qualities without claiming a particular person's identity or fabricating an enrolled voice ID.
- For cloning, do not rewrite a sample, its transcript or a voice ID as “prompt optimization.” Missing sample/consent or incompatible target models are blockers for the relevant generation workflow.
- A voice is bound to its actual provider/target model. Cross-provider reuse requires an explicitly supported sample path, not pasting another provider's voice ID. Keep the distinction between a voice identity output and its audio preview.
- Inspect `capability` and `voiceOutput` together. A `voice.design` model with `voiceOutput: none` produces candidate audio, not an enrolled voice identity. Preserve its real audio receipt and only use it as a later sample or audio reference when the target model explicitly accepts that input. Never invent a voice ID or claim the candidate has enrolled one.
- For a stateless Fish candidate, connect the real candidate's `audio-out` to the speech node's `audio-in`; the selected target manifest maps that input to its `speaker` role. Current `promptBlocks` support only text and image, so never invent an audio block. `voice-out` to `voice-in` is for a compatible enrolled identity and cannot substitute for candidate bytes. Read current ports/model roles before binding; never create a voice ID to satisfy a port name. Keep `reference_text` equal to the sample's already-spoken transcript, separate from the new dialogue. Inspect the prepared generation's actual references before submitting: a missing sample is a binding error to repair, not a reason to replace the frozen reference budget with a no-reference plan.
- Separate desired sample length from a guaranteed output duration. When the selected schema has no duration control, express the desired length in the voice description and verify the received audio. Do not advertise a fixed-length deliverable that the model cannot guarantee. Read actual bytes, duration and format before proposing downstream video references.
- A voice sample's `reference_text` may be a model parameter. If a model decision freezes the complete parameters, distinct character samples need distinct exact parameter choices and corresponding budget items. Do not reuse a candidate with default text for different spoken samples, remove a frozen digest or weaken reference checks to make it fit.
- IndexTTS local emotion analysis does not require an external Qwen service. Preserve the application's configured local behavior.

For matching Breeze online speech, keep the script intact and place delivery in instructions. For MiniMax Speech, use the actual pace, pronunciation, pitch and emotion fields if present. Fish can place supported directives next to the relevant words. When switching provider, inspect the original field and markers so that one provider does not speak another provider's markup aloud.

Example: read «灯亮了。我们可以开工了。» First sentence softly, second with a little warmth. Keep the two sentences intact. Use the separate instructions field when present, otherwise add only controls documented for the selected model and permitted by the user. Listen for mispronounced names, omitted words and misplaced pauses before calling the delivered voice ready.

Return a candidate only for a supported selected text field. If the node has no instruction field, explain the available option without adding a no-op candidate or changing parameters. No synthesis, enrollment or sample upload occurs during this skill.

Sources: [Qwen TTS API](https://help.aliyun.com/zh/model-studio/qwen-tts-api), [IndexTTS upstream](https://github.com/index-tts/index-tts/tree/d9e41aac89fd00b3d71497fddb287b7f24613712). Actual voice compatibility and fields come from the host's validated model catalog, not a generic TTS guide.
