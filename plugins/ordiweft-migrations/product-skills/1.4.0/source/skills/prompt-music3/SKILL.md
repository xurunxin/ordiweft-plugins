---
name: prompt-music3
description: "Conservative model-specific prompt adaptation for Music3 音乐结构"
metadata:
  label: "Music3 音乐结构"
  version: "1.1.1"
  domain: music
  models: ["music-3", "music3"]
  scopes: ["canvas"]
  sources: ["https://github.com/MiniMax-AI/MiniMax-Music3/blob/945655064d59b98004dd70002e7eb5c8c6e11373/skills/music-caption-rewriter/SKILL.md"]
---

# Music3 caption adaptation
Organize the caption into Global Metadata (purpose, genre, tempo feel, palette), Vocal Details (language and delivery, or instrumental), and Arrangement (section changes, density and ending). Describe sounds by their audible traits.

In this channel keep the supplied words in the lyrics field and turn automatic lyric writing off when the user requires exact lyrics and that switch is available. Keep section tags only where supported and distinguish literal lyrics from the caption's section descriptions. Only optimize the caption in a single-field operation. If the runtime model provides no duration setting, a target written in prose remains a creative preference. Verify the resulting length and discuss a trim or choose a compatible model when an exact duration is a requirement.

## Quick rewrite

Clarify the requested genre, groove, arrangement and section progression. Preserve all supplied lyrics, section tags and performance language verbatim.
