import labels from './admin-labels.json'

/** Compatibility projections for published model contracts. None of these
 * helpers authorizes a submission, restores a release or dispatches a task. */
export const templateProviderId='remotion'
export const providerPointUnits:Readonly<Record<string,string>>=labels.creditUnits
export const providerRateUnits:Readonly<Record<string,string>>={
 seedream_low_image:'张低分辨率图',seedream_high_image:'张高分辨率图',
}
export const requiresLiveQuote=(unit?:string)=>unit==='MINIMAX_CREDIT'||unit==='JIMENG_CREDIT'
// These declarations share the published reference syntax and limits only.
// Never use a reference profile to decide where to send a task or receipt.
const splitReviewChannels:ReadonlyMap<string,string>=new Map([['jimeng','cli'],['volcengine-ark','api']])
export const referenceProfileProvider=(provider:string)=>splitReviewChannels.has(provider)?'volcengine':provider
export const usesManualInputMode=(provider:string)=>provider==='apimart'
export function pairedFramePolicy(provider:string,model?:string){
 if(provider==='apimart'&&(model==='gemini-omni-1.2-flash-frames'||model==='gemini-omni-1.2-flash-ext-frames')){
  return {preferSingleImage:true,maxSeconds:10}
 }
}
export function allowQuickRewrite(provider:string,model:string|undefined,parameters:Record<string,unknown>){
 return !(provider==='apimart'&&(model==='suno-upload-cover'||model==='suno'&&parameters.custom==='custom'))
}
export function isRewriteField(provider:string|undefined,model:string|undefined,key:string){
 return ['instruction','context_text','instructions','instruct_text','voice_description','emotion_text'].includes(key)||
  provider==='apimart'&&(model==='suno'&&key==='style'||model==='suno-upload-cover'&&['gpt_description','tags'].includes(key))
}
export function projectAuthoredSettings(provider:string,model:string,authored:Record<string,unknown>,deprecatedRecognition?:boolean){
 if(provider==='apimart'&&model==='seedream-5-5'&&deprecatedRecognition&&
    authored.layer_decomposition===true&&authored.text_recognition===true){
  const saved=authored.layer_decomposition_options
  const options=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{}
  if(!Object.hasOwn(options,'text_recognition'))authored.layer_decomposition_options={...options,text_recognition:true}
 }
}
export function checkReferenceOutput(provider:string,parameters:Record<string,unknown>,count:number){
 if(provider==='gpt-image'&&['svg','gif'].includes(String(parameters.output_format))&&count)throw new Error('SVG 和动画 GIF 仅支持无参考图生成，请移除参考图或更换输出格式')
}
export function referenceFormatter(provider:string,model:string,capability:string,referenceSyntax?:string):((kind:string,n:string)=>string)|undefined{
 if(referenceSyntax||referenceProfileProvider(provider)==='volcengine'){
  const prefix=(referenceSyntax?referenceSyntax==='cn-at-numbered':capability==='video.generate'&&/seedance-2[.-]5/.test(model))?'@':''
  const imageLabel=referenceSyntax==='cn-short-numbered'?'图':'图片'
  const labels:Record<string,string>={Image:imageLabel,Video:'视频',Audio:'音频'}
  return referenceSyntax==='kling-numbered'?(kind,n)=>'<<<'+kind.toLowerCase()+'_'+n+'>>>':
   referenceSyntax==='en-at-numbered'?(kind,n)=>'@'+kind+n:(kind,n)=>prefix+(labels[kind]??kind)+n
 }
 if(provider==='gpt-image')return (kind,n)=>kind+' '+n
}
export function originalReceiptPolicy(provider?:string){
 if(provider==='apimart')return {restoreCanvas:true,musicObservationMs:72*60*60*1000,label:'查询原任务并回填'}
}
/** Review candidates only. The server rechecks the model, route and account
 * before any upload. Dynamic wallet catalogs do not advertise static models. */
export function imageReviewRoutes(input:{
 provider:string;name?:string;modelId:string;capability:string;wallet:boolean
 model?:{enabled?:boolean;capability:string};channel?:unknown
}):{route:string;label:string;resolved:boolean}[]{
 const {provider,name,modelId,capability,wallet,model,channel='auto'}=input
 if(capability!=='video.generate'||!/seedance/i.test(modelId))return []
 if(wallet)return [{route:provider,label:(name??provider)+' 素材审核',resolved:true}]
 if(referenceProfileProvider(provider)!=='volcengine'||!model||model.enabled===false||model.capability!==capability)return []
 const fixed=splitReviewChannels.get(provider)
 const candidates=fixed?channel==='auto'||channel===fixed?[fixed]:[]:
   channel==='auto'?['api','cli']:channel==='api'||channel==='cli'?[channel]:[]
 return candidates.map(route=>({route,label:route==='api'?'方舟素材入库与审核':'即梦素材准备',resolved:!!fixed||channel!=='auto'}))
}
export function workflowProgressLabel(progress:{stage:string;queuePosition?:number;ahead?:number;nodeLabel?:string},steps?:{value:number;max:number}){
 if(progress.stage==='queued')return 'ComfyUI 排队第 '+(progress.queuePosition??'—')+' 位 · 前方 '+(progress.ahead??0)+' 个任务'
 if(progress.stage==='receiving')return 'ComfyUI 已完成，正在接收产物…'
 if(progress.stage==='submitted')return 'ComfyUI 已接收，正在确认上游队列…'
 return 'ComfyUI 执行中'+(progress.nodeLabel?' · '+progress.nodeLabel:'')+(steps?' · 步骤 '+steps.value+'/'+steps.max:'')
}
export function checkedCodeBackend(backend:string|undefined,model?:{codexCLI?:boolean}){
 if(backend!=='codex')return
 if(!model?.codexCLI)throw Error('当前模型或服务不支持 Codex CLI，请重新选择编程后端')
 return 'codex' as const
}

export function imageOutputNotice(parameters:Record<string,unknown>){
 if(parameters.output_format==='svg')return 'SVG 为单张静态矢量图，仅支持无参考图生成；矢量编写的额外费用尚待核实。'
 if(parameters.output_format==='gif'){
  const count=parameters.frame_count??9,duration=parameters.frame_duration_ms??200
  return '动画 GIF · '+count+' 帧 × '+duration+' 毫秒，预计 '+((Number(count)*Number(duration))/1000).toFixed(2)+' 秒。仅支持无参考图生成。'
 }
 return ''
}

/** Older camera profiles omit the required boolean field from the catalog. */
export function cameraBooleanField(provider:string,model:string){
 return provider==='tapnow-web'&&model==='tamar-google-gemini-pro'?'enableGoogleSearch':undefined
}
