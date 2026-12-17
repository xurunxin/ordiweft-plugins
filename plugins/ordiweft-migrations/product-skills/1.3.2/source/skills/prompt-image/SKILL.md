---
name: prompt-image
description: "Refine image generation or image-editing prompts for the selected model and channel while preserving intended subjects, exact text and material bindings. Use only for a real image prompt field."
metadata:
  label: "图片提示词"
  version: "1.2.0"
  domain: image
  models: []
  scopes: ["canvas"]
  sources: ["https://github.com/QwenLM/Qwen-Image/blob/6b5e1f5cec987d404be5ac6657db3b9aacb56a89/src/examples/tools/prompt_utils_2512.py", "https://ai.google.dev/gemini-api/docs/image-generation", "https://docs.byteplus.com/en/docs/modelark/image-generation-tutorial", "https://github.com/MiniMax-AI/MiniMax-H3-Image/blob/40850901ab938303b5274122b5f305ebc5b75c80/skills/h3-image-prompt-writing/SKILL.md", "https://docs.midjourney.com/hc/en-us/articles/32023408776205-Prompt-Basics"]
---

# Image prompts

## 从失败代价选路线

- 照片局部修改先确认真实底图和编辑入口。替换文字或需要商品标识严格不变时，比较局部编辑和保留原件的分层合成。多参考合成先分清主体、布景和风格。新建氛围图通常直接生成，别把中间图当成必经步骤。
- 依据用户目的排出 visualGoals。如中文价格海报可先 typography 再 product，角色连续图先 identity。对没有指定画面重点的要求不强填。缺少专门指南时按真实渠道能力和硬条件选，不从模型名猜质量、成本或编辑能力。
- 在可用路线中检查 visualFit 与同条件受审样本。先比交付总价和每次返回的独立文件数，再说明多花费用解决的具体问题。只换尺寸或标题时先算复用定稿加排版的费用。验收按原尺寸、展示尺寸各看一次，任何无法读取的细节明示待核。

Read the actual operation, capability schema, source prompt and immutable reference bindings. An image asset alone has no prompt field; propose a downstream generation node instead.

1. Distinguish a new image from an edit. For edits, state the requested change and the elements to retain. The selected version becomes an input only through the explicit edit mode supplied by the host.
2. Describe subject, action, setting and composition coherently; add lighting, material and style only where consistent with the user's brief. Preserve specific facts instead of replacing them with generic aesthetic language.
3. Preserve brand names and visible text exactly. Mark visible text clearly and keep its original language. Do not add lettering when none was requested.
4. Keep reference tokens and their roles unchanged. If reference content cannot be seen, work from authorized descriptions and disclose the limitation.
5. Return the rewritten prompt and concise changes. Parameter suggestions are separate proposals validated against the channel schema; never insert unsupported API flags into text or alter model/size/count behind the user's back.
6. Read the returned file's actual pixel dimensions and retain them in metadata. Distinguish a nominal aspect-ratio setting from a pixel-exact delivery requirement: provider raster rounding can differ slightly from the nominal ratio. Report the actual ratio and any necessary crop or fit in editing; do not relabel the pixels, invent a failed generation or submit another paid request to satisfy a default the user never required to be exact.

Apply model-specific guidance only with a verified mapping. Qwen 2512's public rewriter informs intent/text preservation but does not establish behavior for newer Qwen models. Gemini guidance requires a confirmed Gemini model, not an unverified vendor alias. Unknown models receive a generic image candidate.

For product shots and character sheets, specify which outlines, wardrobe details or product lettering need to survive. Give each attached image one named purpose. For a graphic or poster, state where the exact copy goes and what space the layout leaves for it. For storyboard delivery, connect the same fixed character reference and describe each shot's individual framing. Deliver a grid only when the user asks for a single grid instead of separate files.

Example: «只换第二镜背景为清晨的修理铺；保留蓝工装、袖口补丁、人物比例、裁切和侧窗光。» Bind the existing second shot as the edit source and any shop photo as environment. A prompt that says «更电影感» with an empty reference list cannot perform this edit. Inspect changed regions and any requested text in the actual result.

When the channel and model are verified, use a concise visual description for Midjourney style exploration, a finished image description for H3 Image, and explicit edits with separate roles for Seedream references. Use Gemini image guidance only within the confirmed model and channel's capabilities. Settings such as model, size and aspect ratio belong to validated fields.

For an identified Codex subscription route, actual image inputs determine the endpoint. Describe composition through supported fields and verify the output pixels. Do not assume the direct image API's settings apply.
