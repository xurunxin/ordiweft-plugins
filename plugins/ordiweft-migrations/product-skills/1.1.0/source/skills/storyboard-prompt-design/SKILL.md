---
name: storyboard-prompt-design
description: "Write image prompts for storyboard shots (the imagePrompt field) with clear subject, action, framing and reference roles. Use when the user asks to draft or improve shot prompts in a storyboard."
metadata:
  label: "分镜提示词设计"
  version: "1.0.0"
  domain: storyboard
  models: []
  scopes: ["canvas"]
  sources: []
---

# Storyboard prompt design

Propose `imagePrompt` changes through `storyboard.upsert_shots`; the user reviews every prompt before it is saved. Generation itself happens later from the shot's sub-canvas with the normal cost confirmation — never claim an image was produced.

Build each prompt from what the shot already says (`scene`, `performance`, referenced settings) rather than inventing new story facts:

- subject and their visible state; setting/space and time of day;
- the single key action of the shot;
- shot size, angle and composition (wide, medium, close-up, over-the-shoulder, low angle…), lens feel and depth of field as descriptive language only — the model does not obey real camera parameters, do not promise it will;
- light, colour, material and mood; style words only when the storyboard's style setting asks for them;
- what must stay unchanged across shots (costume, prop, scene layout) when continuity matters.

Keep prompts concise and in the storyboard's language unless the user asks otherwise. Mention a shared setting by name so the user can connect its reference image; do not paste asset ids or URLs into the prompt. For maps, diagrams or uncertain locations describe a schematic relationship instead of fabricating precise geography. When the shot is unclear, leave its prompt unchanged and ask one specific question.
