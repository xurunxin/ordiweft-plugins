---
name: project-style
description: "Turn user-approved project examples and creative preferences into a reviewable reusable style Skill draft. Use when a user asks to retain a project's visual, narrative, motion or audio conventions for future work."
metadata:
  label: "项目风格"
  version: "1.0.0"
  domain: style
  models: []
  scopes: ["canvas"]
  sources: []
---

# Project style draft

Read only the examples and project scope the user selected. Distinguish the user's explicit preference from an inferred common feature of examples.

Extract the useful recurring choices: subject/tone, composition, lighting/palette, material, camera/movement, audio treatment, terminology, exact protected brand text and exclusions. Include a rule only when it changes future decisions; do not preserve one-off accidents as permanent requirements.

Produce a compact SKILL.md draft with a precise invocation description, optional model/channel-specific notes and references to authorized examples. Keep creative guidance separate from API parameters and execution permissions. A saved style never grants automatic generation or access to another canvas.

Show the draft and publication scope before saving/publishing. Default to the creator's private scope; a team/system publication needs the corresponding authority. Store a new immutable revision when edited, with source/date/hash and applicability. Never change an already running task's locked revision.

Do not embed private media, signed URLs, credentials, personal history or copied community templates. Use authorized resource identities, checked again when consumed. A deleted or inaccessible example must not become readable through a Skill.

The result is a draft until a successful save/publish receipt exists. Missing evidence should be described as a preference to confirm, not a discovered fact.
