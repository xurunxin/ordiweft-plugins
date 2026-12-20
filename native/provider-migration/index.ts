import rules from './projection/rules.json'
import nodes from './projection/nodes.json'

/**
 * Legacy provider identifiers retained only for persisted canvases, jobs and
 * receipts. New nodes and runs use plugin-declared profiles and capabilities.
 */
export const LEGACY_TAPNOW_WEB_PROVIDER = rules.wallet.id
export const LEGACY_TAPNOW_SERVICE_PROVIDER = rules.service.id
export const LEGACY_CODEX_PROVIDER = rules.image.id

const legacyGenerationTypes = rules.wallet.nodes
export type LegacyGenerationType = keyof typeof legacyGenerationTypes

export function isHistoricalGenerationType(type: unknown): type is LegacyGenerationType {
  return typeof type === 'string' && Object.hasOwn(legacyGenerationTypes, type)
}

export function legacyNodeProvider(type: string, tool = '', model = '') {
  if (isHistoricalGenerationType(type)) return LEGACY_TAPNOW_WEB_PROVIDER
  if (type === rules.service.type && tool) return LEGACY_TAPNOW_SERVICE_PROVIDER
  if (type === rules.image.type && model.startsWith(rules.image.prefix)) return LEGACY_CODEX_PROVIDER
}

export function unifiedNodeType(type: string) {
  return isHistoricalGenerationType(type) ? legacyGenerationTypes[type] : type
}

export function legacyNodePolicyError(type: string, provider?: string) {
  if (isHistoricalGenerationType(type) && provider !== LEGACY_TAPNOW_WEB_PROVIDER) {
    return rules.wallet.error
  }
  return ''
}

export function legacyBypassesLinkedImageSources(type: string, provider?: string) {
  return provider === LEGACY_TAPNOW_SERVICE_PROVIDER || provider === LEGACY_TAPNOW_WEB_PROVIDER ||
    unifiedNodeType(type) === 'video'
}

export function isLegacyNonCancelableProvider(provider?: string) {
  return provider === LEGACY_TAPNOW_WEB_PROVIDER || provider === LEGACY_TAPNOW_SERVICE_PROVIDER
}

export function isLegacyServiceProvider(provider?: string) {
  return provider === LEGACY_TAPNOW_SERVICE_PROVIDER
}

export function legacyServicePorts(type: string): readonly { id: string; direction: 'input' | 'output'; dataType: 'text' | 'image' | 'video' }[] {
  const ports: { id: string; direction: 'input' | 'output'; dataType: 'text' | 'image' | 'video' }[] = [
    { id: 'text-in', direction: 'input', dataType: 'text' },
    { id: 'image-in', direction: 'input', dataType: 'image' },
  ]
  if (type === 'video') ports.push({ id: 'video-in', direction: 'input', dataType: 'video' })
  ports.push({ id: type === 'video' ? 'video-out' : 'image-out', direction: 'output', dataType: type === 'video' ? 'video' : 'image' })
  return ports
}

export function isLegacyDraftFinalNode(type: string, provider?: string, model?: string, tool?: string) {
  return type === 'video' && provider === LEGACY_TAPNOW_WEB_PROVIDER &&
    model === rules.wallet.finalModel && tool === rules.wallet.finalTool
}

export function legacyGenerationCopy(provider: string, specialized: boolean, original: {
  styleId?: string
  settings?: { tool?: string; ratioId?: string; background?: string; parameters?: Record<string, unknown> }
}, styleText?:(id:string)=>string|undefined) {
  if (provider !== LEGACY_CODEX_PROVIDER || specialized || original.settings?.tool === 'generate') return undefined
  const saved = original.settings?.parameters
  return {
    provider: LEGACY_CODEX_PROVIDER,
    tool: 'generate',
    parameters: {
      ratio: saved?.ratio ?? original.settings?.ratioId ?? 'auto',
      background: saved?.background ?? original.settings?.background ?? 'auto',
      style: String(saved?.style ?? saved?.stylePrompt ?? styleText?.(original.styleId ?? 'none') ?? ''),
    },
    mode: 'new' as const,
  }
}

export function legacyEditBaseVersion<T>(provider: string, mode: string | undefined, version: T | undefined) {
  return provider === LEGACY_CODEX_PROVIDER && mode === 'edit' ? version : undefined
}

export const isComfyProvider=(id:string)=>id===rules.workflow.id||id.startsWith(rules.workflow.prefix)
export const isLegacyComfyWorkflow=(id:string)=>id.startsWith(rules.workflow.prefix)&&id.length===rules.workflow.prefix.length+rules.workflow.hexLength&&/^[a-f0-9]+$/.test(id.slice(rules.workflow.prefix.length))
export const legacyWorkflowCollection=(id:string)=>isLegacyComfyWorkflow(id)?rules.workflow.id:undefined

/**
 * Frozen read/write migration for canvases created before providers became
 * explicit plugins. New nodes never take these defaults; only persisted legacy
 * documents pass through this function during normalization.
 */
export function migrateLegacyGenerationNode(node:{
 type:string
 styleId?:string
 settings?:{provider?:string; tool?:string; modelId?:string; ratioId?:string; background?:string; mode?:string; parameters?:Record<string,unknown>; legacyFields?:Record<string,unknown>}
},styleTemplates:readonly {id:string;text:string}[]){
 if(!node.settings)return
 // normalizeDoc copies the node, not its nested settings. Keep the original
 // snapshot intact for failed saves, conflict reconciliation and rollback.
 const settings={...node.settings}
 if(settings.provider!=null&&typeof settings.provider!=='string')return
 if(!settings.provider){
  const provider=legacyNodeProvider(node.type,typeof settings.tool==='string'?settings.tool:'',typeof settings.modelId==='string'?settings.modelId:'')
  if(provider){
   settings.provider=provider
   if(provider!==LEGACY_CODEX_PROVIDER){node.settings=settings;return}
  }
 }
 if(node.type!==rules.image.type)return
 if(settings.provider!==LEGACY_CODEX_PROVIDER)return
 for(const value of [settings.parameters,settings.legacyFields]){
  if(value!=null&&(typeof value!=='object'||Array.isArray(value)))return
 }
 const parameters={...settings.parameters} as Record<string,unknown>
 if(parameters.ratio===undefined&&typeof settings.ratioId==='string')parameters.ratio=settings.ratioId==='auto'?'auto':String(settings.ratioId)
 if(parameters.background===undefined&&typeof settings.background==='string')parameters.background=settings.background
 if(parameters.style===undefined){
  if(typeof parameters.stylePrompt==='string')parameters.style=parameters.stylePrompt
  else if(typeof node.styleId==='string'){
   const template=styleTemplates.find(item=>item.id===node.styleId)
   if(template)parameters.style=template.text
  }
 }
 // Keep replaced fields out of the SDK's strict parameter map, without
 // discarding the original saved values.
 const legacyFields:Record<string,unknown>={...settings.legacyFields}
 for(const key of rules.image.archive){
  if(Object.hasOwn(parameters,key)){
   if(Object.hasOwn(legacyFields,key)&&legacyFields[key]!==parameters[key])return
   legacyFields[key]=parameters[key]
   delete parameters[key]
  }
 }
 settings.parameters=parameters
 if(settings.mode===undefined)settings.mode='new'
 if(settings.tool&&settings.tool!==rules.image.tool){
  if(Object.hasOwn(legacyFields,'tool')&&legacyFields.tool!==settings.tool)return
  legacyFields.tool=settings.tool
  delete settings.tool
 }
 if(Object.keys(legacyFields).length)settings.legacyFields=legacyFields
 node.settings=settings
}

export const workflowProviderId=rules.workflow.id
export const workflowEntryId='plugin-'+workflowProviderId+'-workflow'
export const animationProviderId='remotion-code'
export const animationEntryId='plugin-'+animationProviderId+'-video'
export const workflowTitle='ComfyUI 工作流'
export const animationTitle='程序化设计'
export const animationHint='Agent 使用原生或 Remotion 引擎编写动画'
export function isWorkflowWire(type:string,provider?:string){
 return provider===workflowProviderId&&['gen','video','music','speech'].includes(type)
}

// Historical factory defaults are only used to interpret an explicit old wire.
// These definitions never participate in the creation menu.
interface SavedContext {id:string; x:number; y:number; at:number; blockId:string}
export const savedGenerationTypes=nodes.map(definition=>{
 const kind=unifiedNodeType(definition.type)==='video'?'video':'image'
 const image=kind==='image'
 return {
  id:definition.type,pluginId:definition.legacyProvider,label:definition.label,hint:'',icon:kind,ready:true,creatable:false,
  renderer:'gen',ports:definition.ports,capabilities:{editable:true,draggable:true,clonable:true},
  execution:{capability:definition.execution,result:'versions',cancelable:false},
  create:(c:SavedContext)=>({
   id:c.id,type:definition.type,x:c.x,y:c.y,w:700,h:500,updatedAt:c.at,styleId:'none',
   settings:{provider:definition.legacyProvider,modelId:image?'nano-banana-flash':'seedance-2.5-draft',
    tool:image?'text_to_image':'reference_to_video',parameters:{},ratioId:'16:9',tierId:'auto',quality:'auto',background:'auto',count:1},
   promptBlocks:[{type:'text',id:c.blockId,text:''}],versions:[],activeVersion:0
  })
 }
})

export const resolutionBudgets:Record<string,number>={'1k':1048576,'1080p':2073600,'2k':4194304,'4k':8294400}
export function fitImageSize(w:number,h:number,minPixels=655360):string {
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw Error('图片尺寸无效')
 if(w>h*3+.000001||h>w*3+.000001)throw Error('参考图比例超出 1:3–3:1；请先裁剪或扩展画布')
 let scale=Math.min(1,3840/Math.max(w,h),Math.sqrt(8294400/(w*h)));w*=scale;h*=scale
 if(w*h<minPixels){scale=Math.sqrt(minPixels/(w*h));w*=scale;h*=scale}
 let wi=Math.max(16,Math.floor(w/16+.5)*16),hi=Math.max(16,Math.floor(h/16+.5)*16)
 while(wi*hi>8294400||wi>3840||hi>3840){if(wi/hi>w/h)wi-=16;else hi-=16}
 while(wi*hi<minPixels){if(wi/hi<w/h)wi+=16;else hi+=16}
 if(wi>hi*3)wi=hi*3;if(hi>wi*3)hi=wi*3
 while(wi*hi<minPixels){wi+=16;hi+=16}
 return wi+'x'+hi
}
export function presetImageSize(tier:string,ratio:string):string {
 if(!resolutionBudgets[tier])throw Error('分辨率档位无效')
 if(ratio==='auto')return 'auto'
 if(ratio==='360'){const h=Math.min(1920,Math.floor(Math.sqrt(resolutionBudgets[tier]/2)/16)*16);return `${h*2}x${h}`}
 const area=resolutionBudgets[tier],[a,b]=ratio.split(':').map(Number)
 if(!area||!a||!b)throw Error('分辨率档位或比例无效')
 const r=a/b,w=Math.sqrt(area*r),h=Math.sqrt(area/r),scale=Math.min(1,3840/Math.max(w,h))
 return fitImageSize(w*scale,h*scale)
}

// Resolve old dimension fields before the host's generic preview projection.
export function savedPreviewParameters(provider:string|undefined,parameters:Record<string,unknown>,codeTask?:object){
 if(provider===animationProviderId)return {width:640,height:360,...codeTask}
 if(provider!=='gpt-image')return parameters
 if(parameters.custom_resolution===false||parameters.custom_resolution===undefined&&!Object.hasOwn(parameters,'size')){
  try{return {size:presetImageSize(String(parameters.resolution_tier??'1k'),String(parameters.aspect_ratio??'auto'))}}
  catch{return {}}
 }
 return {size:parameters.size}
}

// Legacy releases predate explicit editing metadata. Grant capabilities only
// to reviewed provider/model pairs, never by a coincidental field name.
const layeredModels = new Set(['chatgpt-image-latest', 'gpt-image-1-mini', 'gpt-image-1.5', 'gpt-image-2', 'gpt-image-2-2026-04-21', 'gpt-image-2.5-flare', 'gpt-image-2.5-flare-2026-09-08', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-sunburst-2026-09-08', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'])
export function layeredImage(provider:string|undefined,model:string|undefined){
 return provider==='gpt-image'&&!!model&&layeredModels.has(model)
}
export function dimensionError(size:string,format:unknown){
 if(size==='auto')return '';const match=/^(\d+)x(\d+)$/.exec(size);if(!match)return '请填写有效的宽度和高度';const w=Number(match[1]),h=Number(match[2]);return w<=0||h<=0||w%16||h%16||w>3840||h>3840||(format!=='gif'&&w*h<655360)||w*h>8294400||w>3*h||h>3*w?'尺寸须为 16 的倍数、比例 1:3–3:1，且满足像素和边长限制':''
}
