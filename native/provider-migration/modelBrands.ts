/** Brand identity is separate from the API gateway carrying a model. */
export const modelBrands={
 openai:'OpenAI',claude:'Anthropic',gemini:'Google',deepseek:'DeepSeek',kimi:'月之暗面',qwen:'阿里云通义',
 minimax:'MiniMax',zhipu:'智谱',doubao:'字节跳动',grok:'xAI',mistral:'Mistral',meta:'Meta',
 hunyuan:'腾讯混元',xiaomimimo:'小米 MiMo',longcat:'美团 LongCat',stepfun:'阶跃星辰 StepFun',
 reflection:'Reflection AI',subq:'Subquadratic',opencode:'OpenCode（厂商未公开）',
 alibabacloud:'阿里云',bfl:'Black Forest Labs',bilibili:'哔哩哔哩',elevenlabs:'ElevenLabs',fishaudio:'Fish Audio',
 happywan:'HappyWan',kling:'快手可灵',midjourney:'Midjourney',pixverse:'PixVerse',recraft:'Recraft',reve:'Reve',tencent:'腾讯',vidu:'生数科技',
 sandai:'Sand.ai',videorebirth:'Video Rebirth',microsoft:'Microsoft',suno:'Suno',acemusic:'ACE Music',
 muse:'Muse',skyreels:'SkyReels',apimart:'APIMart',breeze:'Breeze Blue',openbmb:'OpenBMB',
 ideogram:'Ideogram',lightricks:'Lightricks',higgsfield:'Higgsfield',remotion:'Remotion',tapnow:'TapNow',
} as const
export type ModelBrand=keyof typeof modelBrands

const modelFamilies:readonly (readonly [RegExp,ModelBrand])[]=[
 [/(?:^|[/.:_-])(?:gpt(?:[-_]|$)|chatgpt|codex|sora)/,'openai'],
 [/(?:^|[/.:]|(?:openai|azure)[-_])o[134](?:[-_]|$)/,'openai'],
 [/(?:^|[/.:_ -])(?:dall-e-\d|whisper-\d)/,'openai'],
 [/(?:^|[/.:_ -])magi[-_]\d/,'sandai'],
 [/(?:^|[/.:_ -])bach-1\.0-pro-(?:ads|film)(?:-|$)/,'videorebirth'],
 [/(?:^|[/.:_ -])mai-image-\d/,'microsoft'],
 [/(?:^|[/.:_ -])hy-image-v\d/,'hunyuan'],
 [/(?:^|[/.:_ -])muse-(?:image|video)(?:-|$)/,'muse'],
 [/(?:^|[/.:_ -])skyreels(?:-|$)/,'skyreels'],
 [/(?:^|[/.:_ -])apimart-zoe(?:-|$)/,'apimart'],
 [/(?:^|[/.:_ -])(?:flowmusic|lyria|omni-flash-ext)(?:-|$)/,'gemini'],
 [/(?:^|[/.:_ -])suno(?:-|$)/,'suno'],
 [/(?:^|[/.:_ -])acemusic(?:-|$)/,'acemusic'],
 [/(?:^|[/.:_ -])minicpm(?:\d|[-_]|$)/,'openbmb'],
 [/(?:^|\/)ideogram(?:[/-]|$)/,'ideogram'],
 [/(?:^|\/)lightricks\/ltx-/,'lightricks'],
 [/^higgsfield(?:-ai)?\//,'higgsfield'],
 [/claude/,'claude'],
 [/gemini|nano[ _-]?ba?nana|(?:^|[/.:_ -])(?:veo[ _-]?[234]|imagen[ _-]?[234])/,'gemini'],
 [/deepseek/,'deepseek'],
 [/kimi|moonshot/,'kimi'],
 [/qwen|qwq/,'qwen'],
 [/minimax|hailuo/,'minimax'],
 [/(?:^|[/.:_-])glm|zhipu/,'zhipu'],
 [/doubao|seedance|seedream|seed[-_]?audio|omnihuman|seed-(?:oss|pro)|seed[ -]?(?:1|2)/,'doubao'],
 [/grok/,'grok'],
 [/mistral|magistral|devstral/,'mistral'],
 [/llama|(?:^|[/.:_-])muse-(?:ember|spark)(?:-|$)/,'meta'],
 [/(?:^|[/.:_-])hy4(?:[._-]|$)/,'hunyuan'],
 [/(?:^|[/.:_-])mimo(?:[-_.]|$)/,'xiaomimimo'],
 [/(?:^|[/.:_-])longcat(?:[-_.]|$)/,'longcat'],
 [/(?:^|[/.:_-])stepfun(?:[-_.]|$)|(?:^|[/])step-[0-9]/,'stepfun'],
 [/(?:^|[/])beam-contributor$/,'reflection'],
 [/(?:^|[/])subq-savant(?:-|$)/,'subq'],
 [/(?:^|[/.:_ -])happywan(?:$|[/.:_ -])/,'happywan'],
 [/(?:^|[/.:_ -])(?:wan(?:[ _-]?|\/v)[23]|wanxiang|happy[ _-]?horse|cosyvoice|sambert|z-image)/,'alibabacloud'],
 [/(?:^|[/.:_ -])flux(?:$|[/.:_ -])/,'bfl'],
 [/index[ _-]?tts/,'bilibili'],
 [/eleven[ _-]?labs/,'elevenlabs'],
 [/fish[ _-]?audio|(?:^|[/.:_ -])drama-[0-9]/,'fishaudio'],
 [/(?:^|[/.:_ -])kling(?:$|[0-9/.:_ -])/,'kling'],
 [/midjourney|(?:^|[/.:_ -])niji[ _-]?[0-9]/,'midjourney'],
 [/pixverse/,'pixverse'],
 [/recraft/,'recraft'],
 [/(?:^|[/.:_ -])reve(?:$|[/.:_ -])/,'reve'],
 [/hunyuan/,'tencent'],
 [/(?:^|[/.:_ -])vidu(?:$|[q0-9/.:_ -])/,'vidu'],
]

const nativeBrands=new Map<string,ModelBrand>([
 ['openai','openai'],['openai-codex','openai'],['codex','openai'],['gpt-image','openai'],
 ['breeze-tts-api','breeze'],['breeze-tts-local','breeze'],['remotion-code','remotion'],
 ['minimax-api','minimax'],['minimax-asr','minimax'],['minimax-design','minimax'],
 ['dashscope-asr','alibabacloud'],['video-depth','doubao'],
 ['anthropic','claude'],['google','gemini'],['minimax','minimax'],
 ['alibaba','alibabacloud'],['alibaba-cloud','alibabacloud'],['wanxiang','alibabacloud'],
 ['bfl','bfl'],['black-forest-labs','bfl'],['bilibili','bilibili'],['indextts','bilibili'],
 ['bytedance','doubao'],['byteplus','doubao'],['xai','grok'],
 ['elevenlabs','elevenlabs'],['fish-audio','fishaudio'],['fishaudio','fishaudio'],
 ['kling','kling'],['klingai','kling'],['midjourney','midjourney'],
 ['pixverse','pixverse'],['recraft','recraft'],['reve','reve'],['tencent','tencent'],['vidu','vidu'],
])

export function modelBrand(model?:{modelId?:string;provider?:string}):ModelBrand|undefined {
 const id=model?.modelId?.toLowerCase()??''
 // The Go catalog does not disclose a manufacturer for this stealth model.
 if(model?.provider==='opencode-go'&&id==='iceman-contributor-free')return 'opencode'
 if(model?.provider==='tapnow-web'&&/^(?:world-edit|tapnow-image-turbo)$/.test(id))return 'tapnow'
 if(model?.provider==='tapnow-web'&&id==='depth-anything-video')return 'doubao'
 if(model?.provider==='dashscope'&&/^voice-enrollment(?:-clone)?$/.test(id))return 'qwen'
 if(model?.provider==='higgsfield'&&/^(?:marketing-studio|workflows)\//.test(id))return 'higgsfield'
 return modelFamilies.find(([pattern])=>pattern.test(id))?.[1]
  ??nativeBrands.get(model?.provider?.trim().toLowerCase().replace(/\s+/g,'-')??'')
}
