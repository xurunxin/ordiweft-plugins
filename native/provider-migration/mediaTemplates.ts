// Preserve the historical prompt collections across provider and model aliases.
// These rules select examples only. They never select a generation route.
const atlasFamilies = [
  { id: 'gpt-image', label: 'GPT Image', target: 'image', collections: ['gpt25', 'gpt2'],
    model: /(?:^|[/.:_-])(?:chatgpt-image-latest|gpt-image-[12](?:[.-]\d)?)(?=$|[/_:-])/i },
  { id: 'seedream', label: 'Seedream', target: 'image', collections: ['seedream5'],
    model: /(?:^|[/.:_-])seedream[-_]?v?[45](?:[.-]\d)?(?=$|[/_:-])/i },
  { id: 'seedance-2', label: 'Seedance 2', target: 'video', collections: ['seedance25', 'seedance2'],
    model: /(?:^|[/.:_-])seedance[-_]?2(?:[.-]\d)?(?=$|[/_:-])/i },
  { id: 'minimax-h3', label: 'MiniMax H3', target: 'video', collections: ['minimaxh3'],
    model: /(?:^|[/.:_-])minimax[-_]?h3(?=$|[/._:-])/i },
  { id: 'wan-3', label: 'Wan 3', target: 'video', collections: ['wan30'],
    model: /(?:^|[/.:_-])wan[-_]?3(?:[.-]\d)?(?=$|[/_:-])/i },
  { id: 'happy-horse', label: 'Happy Horse', target: 'video', collections: ['horse'],
    model: /(?:^|[/.:_-])happy[-_]?horse(?=$|[/._:-])/i },
  { id: 'gemini-omni', label: 'Gemini Omni', target: 'video', collections: ['omni'],
    model: /(?:^|[/.:_-])gemini[-_]omni(?=$|[/._:-])/i },
] as const satisfies readonly {
  id: string
  label: string
  target: 'image' | 'video'
  collections: readonly string[]
  model: RegExp
}[]

export function mediaTemplateFamilies(target: string) {
  return atlasFamilies.filter(family => family.target === target)
}

export function mediaTemplateFamily(target: string, modelId: string) {
  return mediaTemplateFamilies(target).find(family => family.model.test(modelId))?.id
}
