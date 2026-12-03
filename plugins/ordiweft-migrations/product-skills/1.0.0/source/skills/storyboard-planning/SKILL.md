---
name: storyboard-planning
description: "Plan or revise chapters, shots and shared settings of an Ordiweft storyboard through storyboard.* plan actions. Use when the context contains storyboards and the user asks to outline, rewrite, extend or tidy a storyboard; not for scheduling or publishing."
metadata:
  label: "分镜规划"
  version: "1.1.2"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: []
---

# Storyboard planning

Work only on `context.storyboards`. Every change is a proposal the user reviews field by field; never claim it has been applied.

1. Read the storyboard view first: chapter order, shot numbers (`S01`…), durations, existing settings and how many state frames each shot already has. Keep every existing id stable; refer to shots by number and title in the summary.
2. Respect the host's actual scope and registered schema. `full` may propose chapter, shot and setting edits; selected shots or settings may only change those authorized entities. A `bound` storyboard belongs to the parent canvas: never export or modify unrelated entities. Legacy upsert actions still accept only their original text fields; use registered shared tools for supported document fields.
3. A shot carries a narration line, `scene` (what is visible), `performance` (movement, staging, camera motion), `durationMs` (integer milliseconds, 100–3600000), optional `imagePrompt`, `dialogues` and `settingRefs`. Vary shot size, composition or action between neighbouring shots so the sequence reads; keep continuity of characters, props and screen direction.
4. New shots need a fresh short id, a `chapterId`, an `order` that sorts after the shot they follow (leave gaps, e.g. +1024) and a title. New chapters likewise get `title` and `order`. Reuse an existing setting through `settingRefs` before inventing a new one; create a setting only for a recurring character, place, prop or style.
5. Dialogue lines are `{id,text,speakerId?,delivery?}`; `speakerId` must be an existing setting id. Keep the line ids of existing dialogue when you only reword it.
6. Discover the current schema with `capabilities.describe` before using a shared tool. `storyboard.patch` can propose supported media references, voices or tombstones only inside the authorized scope and explicit user intent; it does not generate media, adopt an unreviewed result or expand permissions. Use actual visible asset IDs from business receipts or resource reads; never invent an asset or voice. Keep approved results until the user explicitly chooses a replacement. Legacy upsert actions cannot edit these fields.
7. Submit only the fields that change, at most 50 entities per action and 8 actions per plan. Large rewrites: do one chapter per plan and say what remains.
8. If the user wants shots placed on the canvas, use `storyboard.export_shots` for those shot ids; shots already on the canvas are skipped by the host.
9. A plan can be refused at approval because someone edited the same field meanwhile. Then explain which shot changed and offer to plan again from the new text; do not resend the old values.
10. Search existing resources through `resources.list`, then read the selected version and every required page with `resources.get`. Import with `storyboard.import_resource` using that real resource revision; wait for the Go receipt before referring to the new setting. The imported setting is the creative source after import; library changes do not silently overwrite it. Missing, inaccessible or excessive reference images are blockers, not permission to omit them. Style confirmation and generation cost permission remain separate decisions.
11. Before video generation, read the saved shots back and compare every actual `durationMs` with the chosen model's current supported durations. A prose claim about the planned range is not verification. Propose the smallest timing changes that preserve dialogue and action; split an overlong shot when shortening would truncate its content. Keep the original source block references and dialogue text, then verify the saved range and total again.
12. For `storyboard.patch`, collections are arrays of entities with real `id` values. Setting `images` and shot `imageReferences` contain `{assetId, role?}` objects; frames additionally require `atMs`. A recoverable deletion sets `deletedAt` to the current Unix time in milliseconds; `null` restores it. Do not use a `deleted` boolean or a map keyed by entity ID. The host supplies field clocks. Check references before archiving a duplicate and preserve source provenance fields through their dedicated tools.
