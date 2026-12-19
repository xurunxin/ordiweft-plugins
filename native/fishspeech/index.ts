import format from './format.json'

export const fishFormat=format
export const supportsFishScript=(model:string)=>format.models.includes(model)
export type InstructionKind='cue'|'speaker'|'scope'|'phoneme'|'language'
export interface ScriptText {kind:'text';from:number;to:number;raw:string}
export interface Instruction {kind:InstructionKind;from:number;to:number;raw:string;value:string;wrapper?:string;children?:ScriptPart[]}
export type ScriptPart=ScriptText|Instruction
export interface ScriptDiagnostic {from:number;message:string}
const grammar=/\[[^\[\]\r\n]*\]|<\|[^<>\r\n]*\|>|<\/?[A-Za-z][A-Za-z0-9-]*>/g

/** Lossless source spans. Malformed/unknown syntax stays visible as plain text. */
export function parseFishScript(text:string,model:string,speakerCount=0){
 const tokens=[...text.matchAll(grammar)].map(m=>({raw:m[0],from:m.index!,to:m.index!+m[0].length}))
 const diagnostics:ScriptDiagnostic[]=[],pairs=new Map<number,number>(),stack:{key:string;index:number}[]=[]
 const known=(name:string)=>format.scopes.some(s=>s.id===name)||format.languages.includes(name)
 const warn=(from:number,message:string)=>diagnostics.push({from,message})
 for(const [i,t]of tokens.entries()){
  if(t.raw.startsWith('[')){if(!t.raw.slice(1,-1).trim())warn(t.from,'演绎指令不能为空');continue}
  if(t.raw.startsWith('<|speaker:')){const n=Number(t.raw.slice(10,-2));if(!/^<\|speaker:\d+\|>$/.test(t.raw)||n>=(speakerCount||16))warn(t.from,'说话人编号超出可用范围（从 0 开始）');continue}
  const phoneme=t.raw==='<|phoneme_start|>'||t.raw==='<|phoneme_end|>'
  if(!phoneme&&t.raw.startsWith('<|')){warn(t.from,'无法识别的 Fish 控制标记');continue}
  const name=phoneme?'phoneme':t.raw.replace(/[<>/]/g,'')
  if(!phoneme&&!known(name)){warn(t.from,'不支持的指令包装：'+name);continue}
  if(!phoneme&&model!=='drama-3')warn(t.from,'S2.1 使用方括号演绎；成对包装需改用 Drama 3 或显式转换')
  const closing=t.raw.startsWith('</')||t.raw==='<|phoneme_end|>'
  if(closing){const top=stack.at(-1);if(top?.key===name){pairs.set(top.index,i);stack.pop()}else warn(t.from,'指令包装没有正确配对')}
  else{stack.push({key:name,index:i});if(stack.length>16)warn(t.from,'指令嵌套过深')}
 }
 for(const unclosed of stack)warn(tokens[unclosed.index].from,'指令包装缺少结束标记')
 if(/[\[\]]|<\|/.test(text.replace(grammar,'')))warn(0,'存在不完整的指令标记，请在源码视图修正')
 function parts(start:number,end:number,from:number,to:number,depth=0):ScriptPart[]{
  if(depth>=16)return [{kind:'text',from,to,raw:text.slice(from,to)}]
  const result:ScriptPart[]=[];let cursor=from
  const plain=(until:number)=>{if(until>cursor)result.push({kind:'text',from:cursor,to:until,raw:text.slice(cursor,until)});cursor=until}
  for(let i=start;i<end;i++){
   const t=tokens[i],close=pairs.get(i)
   let node:Instruction|undefined
   if(t.raw.startsWith('['))node={...t,kind:'cue',value:t.raw.slice(1,-1)}
   else if(/^<\|speaker:\d+\|>$/.test(t.raw))node={...t,kind:'speaker',value:t.raw.slice(10,-2)}
   else if(close!==undefined){
    const last=tokens[close],wrapper=t.raw.replace(/[<>/]/g,'')
    node={kind:t.raw==='<|phoneme_start|>'?'phoneme':format.languages.includes(wrapper)?'language':'scope',from:t.from,to:last.to,raw:text.slice(t.from,last.to),value:text.slice(t.to,last.from),wrapper,children:parts(i+1,close,t.to,last.from,depth+1)}
    i=close
   }
   if(node){plain(node.from);result.push(node);cursor=node.to}
  }
  plain(to);return result
 }
 return {parts:parts(0,tokens.length,0,text.length),diagnostics}
}

export function instructionLabel(node:Instruction){
 if(node.kind==='cue')return '演绎 · '+node.value
 if(node.kind==='speaker')return '说话人 '+node.value
 if(node.kind==='phoneme')return '发音 · '+node.value
 if(node.kind==='language')return '语言 '+node.wrapper+' · '+spokenFishText(node.value)
 return (format.scopes.find(s=>s.id===node.wrapper)?.label??node.wrapper)+' · '+spokenFishText(node.value)
}
export function spokenFishText(text:string):string{return text.replace(grammar,'')}
export function wrapPerformance(text:string,from:number,to:number,tag:string){
 if(!format.scopes.some(scope=>scope.id===tag))throw Error('未知表演标签')
 if(from<0||to<=from||to>text.length)throw Error('请先在台词中选中要调整的词句')
 const selected=text.slice(from,to)
 if(selected.includes('@{')||selected.includes('<|speaker:'))throw Error('请只选择台词文字')
 return {text:text.slice(0,from)+`<${tag}>`+selected+`</${tag}>`+text.slice(to),caret:to+tag.length*2+5}
}
export function replaceInstruction(text:string,node:Instruction,value:string,wrapper=node.wrapper,operation:'edit'|'unwrap'|'s2'='edit'){
 if(text.slice(node.from,node.to)!==node.raw)throw Error('指令原文已更新，请重新打开此块')
 let replacement:string
 if(operation==='unwrap')replacement=['scope','phoneme','language'].includes(node.kind)?node.value:''
 else if(operation==='s2'){
  const cue=format.scopes.find(s=>s.id===node.wrapper)?.s2
  if(!cue)throw Error('此包装不能转换为 S2 指令')
  replacement=`[${cue}]${value}`
 }else if(node.kind==='cue'){
  if(!value.trim()||/[\[\]\r\n]/.test(value))throw Error('请填写不含方括号和换行的演绎内容')
  replacement=`[${value}]`
 }else if(node.kind==='speaker'){
  if(!/^\d+$/.test(value)||Number(value)>15)throw Error('说话人编号必须为 0–15')
  replacement=`<|speaker:${Number(value)}|>`
 }else if(node.kind==='phoneme')replacement=`<|phoneme_start|>${value}<|phoneme_end|>`
 else{
  if(!wrapper||!format.scopes.some(s=>s.id===wrapper)&&!format.languages.includes(wrapper))throw Error('请选择已支持的包装')
  replacement=`<${wrapper}>${value}</${wrapper}>`
 }
 return {text:text.slice(0,node.from)+replacement+text.slice(node.to),caret:node.from+replacement.length}
}

// UI contracts remain beside the parser so supported models and limits cannot
// drift from the original format when the host upgrades.
const providerId='fish-audio'
export const supportsScriptEditor=(provider:string,model:string)=>provider===providerId&&supportsFishScript(model)
export function speechEditor(model:string,modelLimit?:number){
 const paired=model==='drama-3'
 return {
  paired, maxSpeakers:Math.min(16,Math.max(1,modelLimit||16)),
  help:paired?'Drama 3 · 可选择台词添加局部表演，点击指令块编辑':'S2.1 Pro · 方括号控制演绎；点击指令块编辑',
  tools:[{label:'导演指令',text:'[温柔而自然地]'},{label:'说话人',text:'<|speaker:0|>'},{label:'停顿',text:paired?'[pause]':'[break]'}],
  scopes:paired?format.scopes:[], languages:format.languages, defaultLanguage:'french',
  cues:format.cues.map(cue=>({label:cue.label,value:paired?cue.value:cue.s2})),
  conversionLabel:'转换为 S2 方括号指令',
 }
}
export function wrapScriptSelection(source:string,from:number,to:number,tag:string,kind:'scope'|'language'|'phoneme'){
 if(to<=from)throw Error('请先选中需要包装的台词')
 const text=source.slice(from,to)
 if(text.includes('<|speaker:'))throw Error('请只选择同一说话人的台词')
 if(kind==='scope'){
  const wrapped=wrapPerformance(source,from,to,tag)
  return wrapped.text.slice(from,wrapped.caret)
 }
 if(kind==='language'&&!format.languages.includes(tag))throw Error('请选择已支持的包装')
 return kind==='phoneme'?'<|phoneme_start|>'+text+'<|phoneme_end|>':'<'+tag+'>'+text+'</'+tag+'>'
}
export function scriptSpeakerLabels(cast:readonly {index:number;voice?:{label?:string}}[],parameters:Record<string,unknown>,audioVoiceInput:boolean){
 if(cast.length)return cast.map(item=>'说话人 '+item.index+' · '+(item.voice?.label||'已连接音色'))
 if(Array.isArray(parameters.speakers)&&parameters.speakers.length)return parameters.speakers.map((_:unknown,i:number)=>'说话人 '+i)
 return audioVoiceInput||parameters.voice_id?['说话人 0']:[]
}
export function speechModelNotice(provider:string,model:string){
 if(provider==='dashscope'&&model==='qwen3-tts-flash')return 'Qwen3 Flash 仅支持系统音色；音色设计或音频复刻请使用 Qwen-Audio 3.1 Flash / 3.0 Plus。'
 return provider===providerId&&model==='voice-design-1'?'候选是音频：试听并选中满意版本，再从音频输出连接语音合成或声音克隆。':''
}

const publicVoices={
 title:'Fish Audio 音色库',search:'搜索 Fish Audio 音色',licenseLabel:'Fish 标记已授权',
 languages:{zh:'中文',en:'英语',ja:'日语',ko:'韩语',es:'西班牙语',fr:'法语'},
 tags:{female:'女性',male:'男性',narration:'旁白',young:'年轻','middle-aged':'中年',gentle:'温柔'},
 sort:{score:'相关度',task_count:'使用最多',created_at:'最新'},defaultSort:'score'
}
export const communityVoiceCatalog=(provider?:string)=>provider===providerId?publicVoices:undefined
export const usesVoiceResources=(provider?:string)=>provider===providerId||provider==='dashscope'
export const exclusiveCloneInput=(provider:string)=>usesVoiceResources(provider)
export const hasOfficialCatalog=(provider:string)=>['dashscope','minimax',providerId,'doubao-speech'].includes(provider)
export const defaultVoiceProvider='dashscope'
export const officialVoicesOnly=(provider?:string)=>provider==='doubao-speech'
