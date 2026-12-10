---
name: prompt-qwen-image
description: "Conservative model-specific prompt adaptation for Qwen 图像语义"
metadata:
  label: "Qwen 图像语义"
  version: "1.0.1"
  domain: image
  models: ["qwen-image"]
  scopes: ["canvas"]
  sources: ["https://github.com/QwenLM/Qwen-Image/blob/6b5e1f5cec987d404be5ac6657db3b9aacb56a89/src/examples/tools/prompt_utils_2512.py", "https://ai.google.dev/gemini-api/docs/image-generation"]
---

# Qwen Image adaptation
Keep identities, names, intended relationships and all visible lettering. Clarify composition, lighting and materials without new narrative facts. For editing, state the local change and retained regions. Current model/channel versions can differ from the open-source 2512 enhancer; this skill is a conservative adaptation, not its executable implementation. Do not change reference bindings or generation parameters.

## Quick rewrite

Express the subject and spatial relationships explicitly. For edits name the changed region and retained elements. Preserve names and visible lettering exactly.
