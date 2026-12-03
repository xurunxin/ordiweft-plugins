---
name: prompt-text
description: "Adapt a text node or creative brief into a prompt for a selected downstream model and operation. Use for text-to-prompt conversion; keep ordinary script editing and speech text changes explicit."
metadata:
  label: "文本转提示词"
  version: "1.0.0"
  domain: text
  models: []
  scopes: ["canvas"]
  sources: []
---

# Text to prompt

Work from the host's input envelope: source text, target node/field, model schema, mode, protected literals, reference bindings and user goal.

- If a text node feeds different model families, produce target-specific candidates. Do not replace a shared source with one model's syntax without explicit selection.
- Identify the deliverable, subject, required facts and constraints. Clarify conflicting hard requirements; omit decorative details when they would change intent.
- Preserve quoted dialogue, lyrics, on-image text, names, brands, quantities, chronology and reference tokens. Script rewriting must be requested explicitly; optimization alone does not authorize it.
- Add only concrete details useful for the chosen modality. Delegate image, video, speech or music formatting to its selected task skill when available; otherwise label the result generic.
- Return a candidate for the selected field with a brief change summary, preserved items and unresolved questions. No graph edits, settings changes, generated assets or notifications belong to a text-only candidate.
- If a stronger prompt requires new source material, return that as a proposed follow-up rather than inserting an unresolved reference.

The application validates protected tokens and source hash before showing an applicable candidate. Never claim that the candidate has been applied or tested unless the corresponding tool receipt exists.
