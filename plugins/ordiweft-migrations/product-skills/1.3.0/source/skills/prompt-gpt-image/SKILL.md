---
name: prompt-gpt-image
description: "Compose precise GPT Image generation and local edits using an explicitly verified Images API or Codex subscription channel."
metadata:
  label: "GPT Image 图像编辑与排版"
  version: "1.1.0"
  domain: image
  models: ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2"]
  scopes: ["canvas"]
  sources: ["https://developers.openai.com/api/docs/guides/image-prompting?model=gpt-image-2.6", "https://developers.openai.com/api/docs/guides/image-prompting/", "https://github.com/jamez-bondos/awesome-gpt4o-images/blob/3ed4dbb0f1ae6f7385c81e1fcea48d9eefd2e596/README.md"]
---

# GPT Image edits and exact copy

Identify the provider before drafting. Start an edit with its area, replacement and invariant details. In a reference composition, identify the actual source image for each object and what remains from the base. When a mask is available in the selected API mode, keep the mask and base paired and describe the same edit area. For typography, preserve the exact quoted copy in its original language, arrange it relative to the subject, and verify its spelling in the delivered file.

For the direct GPT Image API channel, use only the effective schema for image size, quality, masks, count and output options. Recheck the prepared first input. For Codex subscription, retain the node's reference tokens and let the host convert their order. Choose an explicit current-version edit when it is the intended base. The resulting endpoint comes from the actual inputs. Describe aspect ratio as composition where appropriate. Verify output pixels and consult the original endpoint receipt.

Example: «只将铜牌上的第二行换成“请在此等候”。保留铜材质、字位、字号、斜视角和反光。» Keep the real plaque image bound as the base and verify the changed word and nearby detail. A name in prose does not identify a stored image. No template or guide expands the runtime model's actual fields.

## 适用边界与验收

适合可用原图上的局部改动、商品保留及带准确文案的图像指令。只有改动需要语义重绘时才安排模型编辑。若原始商标、印刷小字或产品像素必须严格不变，保留获准原件并在可用图层合成。对于转接渠道只使用其明确提供的入口，不能假定拥有直连 API 的蒙版、档位和上下文。

社区换材质与重布光案例可用于构思“同一构图，只变材质”的对照。案例模型与当前版本可能不同，不能据此承诺精度。以原图为对照检查编辑边界、身份、包装轮廓、文字、反射和阴影。只错一个字先修字层，只有真实细节仍不足且核价后才考虑升级档位。

## Quick rewrite

Describe the requested result, then the local edit and what stays fixed. Preserve exact visible lettering, identities and ownership of each reference. Clarify spatial relationships already present.
