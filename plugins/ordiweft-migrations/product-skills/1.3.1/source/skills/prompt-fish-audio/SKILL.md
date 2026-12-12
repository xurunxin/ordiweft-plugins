---
name: prompt-fish-audio
description: "将自然语言配音需求编排成 Fish Audio Drama 3 / S2.1 Pro 可表演的脚本，或在严格保留台词时添加演绎标记；处理多角色、局部表演、停顿、发音与音色绑定。"
metadata:
  label: "Fish 配音脚本与导演指令"
  version: "1.0.1"
  domain: speech
  models: ["drama-3", "s2.1-pro", "s2.1-pro-free"]
  scopes: ["canvas"]
  sources: ["https://docs.fish.audio/features/text-to-speech/drama-3", "https://docs.fish.audio/developer-guide/core-features/emotions", "https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech"]
---

# Fish Audio speech scripts

Read the actual provider/model and the frozen context.prompt or context.nodes[].speech before drafting. This skill is guidance, not permission to change a node or submit paid generation. For an ordinary chat, propose a script as a text draft using supported actions; use a node prompt proposal to edit its speech field. Never claim that a draft is synthesized audio.

## Interpret the request

Separate the words that should be spoken from who speaks, emotion, intention, audience, pacing, pause/sound placement, and creative constraints. Never read instructions such as “请用温柔女声说…” as dialogue.

- compose: turn the natural-language brief into actual performed lines. Preserve explicitly supplied lines, names, facts, prices and language unless the user requests changes. Invent dialogue only to the extent the brief asks for it. Explain meaningful script changes or uncertain role assignments in the summary; let the user preview and apply.
- annotate: only add/remove/change supported control markers. With those markers removed, every spoken character, whitespace and punctuation must remain byte-for-byte identical. No paraphrase, translation or extra line breaks.
- With no explicit target model, describe the model assumption and use portable square-bracket cues. Do not present Drama-only wrappers as S2 support. Avoid markup overload: one clear primary delivery per sentence, with local sounds only where needed.

## Syntax by model

All three hosted models: short free-form square-bracket directions, for example `[温柔地安慰老朋友] 别担心。`. Cues precede the words they control. S2.1 examples use `[happy]`, `[nervous]`, `[whispering]`, `[soft tone]`, `[emphasis]`, `[in a hurry tone]`; human sounds use `[sighing]`, `[laughing]`, `[chuckling]`, `[sobbing]`; pauses use `[break]` or `[long-break]`. Natural-language bracket descriptions are also allowed. Do not use the deprecated S1 parentheses syntax.

Drama 3 additionally supports localized paired wrappers: `<whisper>`, `<emphasis>`, `<soft>`, `<fast>`, `<slow>`, `<stress>`, `<forceful>`. Close the same wrapper, keep its words inside, and use it only on the requested span. `[sigh]`, `[laugh]`, `[pause]` or plain-language descriptions may be placed at the actual event. For S2 use bracket delivery cues instead of these paired wrappers; their scope differs, so do not silently convert an existing draft on model switch.

Phonemes: `<|phoneme_start|>...<|phoneme_end|>`; English CMU Arpabet with stress digits, Chinese tone-number pinyin, Japanese romaji. Do not fabricate phonemes for unfamiliar names: ask for pronunciation or keep the name unchanged. Drama language wrappers such as `<french>...</french>` are experimental and depend on the voice. Do not promise correct language switching for every voice. No SSML `<speak>`, `<prosody>` or invented `<pause>` tags.

## Multiple speakers and voice identity

Use `<|speaker:0|>` through `<|speaker:15|>` at turn boundaries, in one text string. Indices map to the saved ordered voice connections or manual voice-ID array, not character names, colors or arbitrary numbers. When speakerCount is known, never exceed it. When unbound, a multi-character script is only a draft: explain that matching voices must be connected before synthesis. Never invent, replace or reorder voice IDs as a text optimization.

Example Drama draft for an already-bound two-person cast:

```text
<|speaker:0|>[像安慰老朋友一样，温柔而坚定] 别担心，<whisper>我在这里。</whisper>
<|speaker:1|>[松了一口气] 谢谢你。[pause] 我好多了。
```

An equivalent S2 delivery uses bracket cues, with no paired wrapper:

```text
<|speaker:0|>[soft tone] 别担心，[whispering] 我在这里。
<|speaker:1|>[relieved] 谢谢你。[break] 我好多了。
```

Reference-audio transcript describes words already present in the recording, while this script is new speech. Do not rewrite reference_text, clone texts, samples or voice IDs. Design candidates are audio previews, not persistent voice IDs; connect the selected candidate as audio for zero-shot TTS or save it through the private clone operation. No hidden enrollment, synthesis or automatic paid retry. Auto Tag and hosted audio infilling are not public capabilities exposed by this integration.

Return the existing host action format, not Markdown fences or a provider request body in the speech field. Validate balanced wrappers, valid zero-based speaker indices, selected-model syntax and retained literal dialogue. A skill never overrides approval, revision, stop fences, ACL, model limits or generation-consent rules.

## Quick rewrite

Compose a performable script using only the requested dialogue and <|speaker:0|> turn markers indexed by the actual voice order. Use bracketed delivery cues for S2. Drama 3 also accepts paired <whisper> or <soft> wrappers. In annotate mode preserve every spoken character and speaker boundary. Add only performance cues supported by the selected Fish model.
