---
name: prompt-music
description: "Refine music style and arrangement prompts, including a verified MiniMax Music3 structured-caption route, while keeping lyrics and explicit musical constraints intact. Use for music prompt fields rather than rewriting lyrics or submitting generation."
metadata:
  label: "音乐描述"
  version: "1.2.0"
  domain: music
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md", "https://elevenlabs.io/docs/overview/capabilities/music/best-practices"]
---

# Music prompts

## 先确定音乐在成品中的用途

独立歌曲以歌词、段落和演唱为主，口播配乐给人声留出频段与停顿，短片配乐按真实时码标出进入、高潮和收尾。先核对是原创、已有曲目的改动还是只需剪裁。可复用音轨优先在剪辑工作台处理。用户明确纯音乐或提供逐字歌词时，沿用实际字段与文字，不能把风格说明唱进歌词。先听评，无法听审时不要由波形推断旋律、发音或混音效果。

核对每次返回几首完整作品、时长限制、可控段落、可用来源以及计费单位再选模型。按用户需要的独立成品计算，平台附带的版本不能扩大交付范围。改一处淡出优先后期处理。

Work from the actual caption/lyrics field mapping, requested duration, available model constraints and user's brief.

1. Preserve explicit genre, instruments, vocal/instrumental choice, language, exclusions and emotional direction. Do not invent a precise BPM, key or voice identity when a broader description meets the request.
2. Separate the arrangement description from the lyric payload. Leave lyric text unchanged; bracketed section directions can inform the arrangement but do not authorize replacing the words.
3. Organize the caption around its use, sonic palette, lead instrument or voice, arrangement changes and ending. For a verified Music 3 route use the corresponding structured caption guide. In an instrumental-only mode, keep both the caption and the supported control consistent with that restriction.
4. Keep short requests short enough to be useful. Do not expand a few-second cue into a full song timeline. Resolve incompatible vocal/section instructions as a visible question or warning.
5. Keep duration, seed and other numeric settings in their declared fields. The host enforces current limits; a prompt does not guarantee an exact resulting duration.

Return caption candidate, change summary, preserved constraints and unresolved conflicts through the application's declared proposal schema. A lyrics candidate is separate and requires an explicit lyric-editing request. Do not copy a template library, retrieve third-party music or call a generation API.

Example: «纪录片修理铺开门的垫乐，中慢速木吉他，旁白段只留稀疏拨弦，尾声加入轻刷鼓并收住，无人声。» Prefer the supported instrumental switch. Choose an entry with a lyrics field when exact sung words are required. The current MiniMax channel's elevenlabs-music-v2 exposes instrumental music; native ElevenLabs composition features need their own verified integration. Verify actual duration, presence of vocals and space for dialogue.

Source: [Music3 official Caption Skill](https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md), inspected 2026-10-18. This skill is an original concise integration; upstream reference libraries are not bundled. Other models use their validated fields and receive generic musical guidance when a dedicated mapping is absent.
