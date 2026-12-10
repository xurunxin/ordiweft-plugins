---
name: prompt-music
description: "Refine music style and arrangement prompts, including a verified MiniMax Music3 structured-caption route, while keeping lyrics and explicit musical constraints intact. Use for music prompt fields rather than rewriting lyrics or submitting generation."
metadata:
  label: "音乐描述"
  version: "1.1.0"
  domain: music
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md", "https://elevenlabs.io/docs/overview/capabilities/music/best-practices"]
---

# Music prompts

Work from the actual caption/lyrics field mapping, requested duration, available model constraints and user's brief.

1. Preserve explicit genre, instruments, vocal/instrumental choice, language, exclusions and emotional direction. Do not invent a precise BPM, key or voice identity when a broader description meets the request.
2. Separate the arrangement description from the lyric payload. Leave lyric text unchanged; bracketed section directions can inform the arrangement but do not authorize replacing the words.
3. Organize the caption around its use, sonic palette, lead instrument or voice, arrangement changes and ending. For a verified Music 3 route use the corresponding structured caption guide. In an instrumental-only mode, keep both the caption and the supported control consistent with that restriction.
4. Keep short requests short enough to be useful. Do not expand a few-second cue into a full song timeline. Resolve incompatible vocal/section instructions as a visible question or warning.
5. Keep duration, seed and other numeric settings in their declared fields. The host enforces current limits; a prompt does not guarantee an exact resulting duration.

Return caption candidate, change summary, preserved constraints and unresolved conflicts through the application's declared proposal schema. A lyrics candidate is separate and requires an explicit lyric-editing request. Do not copy a template library, retrieve third-party music or call a generation API.

Example: «纪录片修理铺开门的垫乐，中慢速木吉他，旁白段只留稀疏拨弦，尾声加入轻刷鼓并收住，无人声。» Prefer the supported instrumental switch. Choose an entry with a lyrics field when exact sung words are required. The current MiniMax channel's elevenlabs-music-v2 exposes instrumental music; native ElevenLabs composition features need their own verified integration. Verify actual duration, presence of vocals and space for dialogue.

Source: [Music3 official Caption Skill](https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md), inspected 2026-10-18. This skill is an original concise integration; upstream reference libraries are not bundled. Other models use their validated fields and receive generic musical guidance when a dedicated mapping is absent.
