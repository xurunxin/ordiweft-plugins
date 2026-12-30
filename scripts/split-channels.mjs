// Maintenance-time conversion only. No package modules are imported or executed.
// Supply the reviewed catalog declarations and a fresh staging directory.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const [input,output]=process.argv.slice(2)
if(!input||!output)throw Error('Usage: split-channels.mjs <declarations.json> <new-directory>')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const declarations=read(input)
const sha=x=>createHash('sha256').update(x).digest('hex')
const dump=x=>JSON.stringify(x,null,2)+'\n'
const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?
 Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])])):value
const version='1.0.0'
const sourceCommit='14c7da995567f9314387ce0f037c68acb82b9d08'
const finals={'seedance-2.5-final':['cli','api'],'kling-4.5-preview-final':['cli'],'MiniMax-H3-Regeneration':['api']}
const profiles=[
 ['jimeng','即梦','cli','volcengine/2.2.11'],
 ['volcengine-ark','火山方舟','api','volcengine/2.2.11'],
 ['minimax-design','MiniMax Design','subscription','minimax/2.2.10'],
 ['minimax-api','MiniMax API','api','minimax/2.2.10']
]
const slots={
 'volcengine-ark':[{purpose:'ark-api',label:'方舟 API',scope:'图像、视频与音频生成'}],
 'minimax-api':[{purpose:'minimax-image-audio',label:'图像与音频 API',scope:'图像、语音、音乐、音色与转写'},
                {purpose:'minimax-video',label:'视频 API',scope:'视频生成与原任务续作'}]
}
const imageFixture=read(join(root,'plugins/ordiweft-migrations/volcengine/2.2.11/source/fixtures/verification-image.json'))
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64')
const from64=x=>JSON.parse(Buffer.from(x,'base64'))
function verification(id,route,capabilities,legacy){
 const offered={version:1,implementationVersion:version,capabilities}
 const ad={...offered,profile:sha(JSON.stringify(sorted(offered)))}
 const fixture=structuredClone(id.startsWith('minimax-')?legacy:imageFixture)
 if(id==='minimax-design'){
  fixture.generation={capability:'image.generate',model:'MiniMax-H3-Image',prompt:'Blue clay pot',parameters:{access:route,size:'auto',aspect_ratio:'1:1'}}
  fixture.inputs=[]
  fixture.outputSha256=imageFixture.outputSha256
  const {sourceWaitId,...download}=imageFixture.downloads[0]
  fixture.downloads=[{...download,sourceCallId:'original-result'}]
 }else if(!id.startsWith('minimax-')){
  fixture.generation.model='doubao-seedream-5-5-261028'
  fixture.generation.parameters.channel=route
 }
 fixture.generation.provider=id
 for(const x of fixture.exchanges){
  if(x.channelProbe){x.body=b64(ad);continue}
  const body=from64(x.body)
  if(id==='minimax-design'){
   body.id='design-image-fixture'
   if(x.operation==='result'){
    body.media=from64(imageFixture.exchanges.at(-1).body).media
    body.metadata={model:fixture.generation.model}
   }
  }
  body.route=route
  x.body=b64(body)
 }
 return fixture
}

function lockModel(model,id,field,route){
 model.id=model.id.replace(/-auto$/,'')
 if(!finals[model.id]&&model.id!=='asr-1.0')delete model.hidden
 const prior=model.fields[field]
 model.fields[field]={type:'string',label:prior?.label??'执行渠道',default:route,enum:[route],
  optionLabels:{[route]:prior?.optionLabels?.[route]??route}}
 for(const [name,def] of Object.entries(model.fields)){
  const condition=def.visibleWhen
  if(!condition||!Object.hasOwn(condition,field))continue
  if(condition[field]!==route){delete model.fields[name];continue}
  delete condition[field]
  if(!Object.keys(condition).length)delete def.visibleWhen
 }
 if(id==='jimeng'&&model.id==='doubao-seedream-5-0-260128')model.label='Seedream 5.0 · 即梦'
 if(model.id==='doubao-seed-audio-1-5-261128'){
  model.usageNote='图片仅可单独参考，分轨最多输出六条音轨。'
  model.fields.speaker_references.description=route==='cli'?'仅接受一个官方 speaker:// ID。':'接受 speaker:// 或 file:// ID，每行一个。'
  if(route==='cli')model.prompt.placeholder='写明台词、配乐和音效，或列出分轨保留的声音。'
 }
 if(id==='minimax-design'&&model.id==='MiniMax-H3')model.usageNote='全能参考支持混合输入图片、视频和音频。视频和音频合计最多 3 段。'
 return model
}

function policyDigest(policy){
 // Match the host's JSONRequestPolicy.Digest (struct order, sorted map keys).
 const allowed=['version','models','body','modelPointer','countPointer','singleOutput','queryOnly']
 if(Object.keys(policy).some(k=>!allowed.includes(k)))throw Error('Review new policy fields')
 const canonical=Object.fromEntries(allowed.filter(k=>k in policy).map(k=>[k,sorted(policy[k])]))
 return sha(JSON.stringify(canonical))
}

function capabilitiesFor(id,route,original){
 const omit={
  jimeng:['seed-audio'],
  'volcengine-ark':original.filter(c=>c.id.startsWith('channel.cli-')).map(c=>c.id.slice(8)),
  'minimax-design':['transcription'],
  'minimax-api':['minimax-subscription','design-models','design-audio-reference','design-video-reference']
 }[id]
 const required=original.filter(c=>!omit.includes(c.id.slice(8)))
 for(const part of ['provider-'+id,'gateway-admission',route==='api'?'api-connection-grants':'subscription-grants']){
  required.push({id:'channel.'+part,version:1})
 }
 return required
}

function replaceRequired(source,pattern,replacement){
 const next=source.replace(pattern,replacement)
 if(next===source)throw Error('Adapter baseline changed: '+pattern)
 return next
}
function adapterFor(source,id,route,field,models){
 const fence="const models = "+JSON.stringify(Object.fromEntries(models.map(m=>[m.id,m.capability])),null,4)+";\n"+
  "if (task.generation.provider !== '"+id+"' || task.generation.parameters?."+field+" !== '"+route+"' ||\n"+
  "    !Object.hasOwn(models, task.generation.model) || models[task.generation.model] !== task.generation.capability)\n"+
  "    throw Error('Channel binding required');\n"
 source=replaceRequired(source,'const facts = [];',fence+'const facts = [];')
 source=replaceRequired(source,"if (typeof original.id !== 'string'", "if (original.route != null && original.route !== '"+route+"')\n    throw Error('Original channel route changed');\nif (typeof original.id !== 'string'")
 if(id==='jimeng'){
  source=replaceRequired(source,/    let asset;[\s\S]*?    const trackName =/,"    const downloaded = await task.host.call('original-download-' + i, 'transfers', 'download', { name: 'media-' + i, callId: waited.receipt.callId });\n    const asset = downloaded.asset;\n    const trackName =")
  source=replaceRequired(source,'allowStored: !isAudio15','allowStored: false')
 }
 return source
}

function preflightFor(source,id){
 if(!id.startsWith('minimax-'))return replaceRequired(source," || model === 'seedance-2.5-auto'",'')
 source=replaceRequired(source,"['MiniMax-H3', 'MiniMax-H3-auto'].includes(model)","model === 'MiniMax-H3'")
 if(id==='minimax-api'){
  source=replaceRequired(source,/const imageTypes =[\s\S]*?(?=export function validateInputs)/,'')
  source=replaceRequired(source,/    if \(validateDesignMedia[^\n]+\n        return;\n/,'')
 }else{
  source=replaceRequired(source,/    if \(capability === 'speech.transcribe'\)[\s\S]*?(?=    const model = String)/,'')
  source=replaceRequired(source,"if (multimodal) {","if (multimodal) {\n            if (inputs.filter(input => input.kind === 'video' || input.kind === 'audio').length > 3)\n                throw Error('Original reference limits exceeded');")
 }
 return source
}

mkdirSync(output)
for(const [id,label,route,upstream] of profiles){
 const relative='plugins/ordiweft-migrations/'+upstream+'/source'
 const src=join(root,relative)
 const dest=join(output,id,version,'source')
 const release=read(join(src,'release.json'))
 const recipe=read(join(src,'../recipe.json'))
 const inventory=new Map(release.files.map(f=>[f.path,f]))
 const original=path=>{
  const bytes=readFileSync(join(src,path))
  if(sha(bytes)!==inventory.get(path)?.sha256)throw Error('Legacy source changed: '+path)
  return bytes
 }
 const files=[]
 const save=(path,value)=>{
  const bytes=Buffer.isBuffer(value)?value:Buffer.from(typeof value==='string'?value:dump(value))
  mkdirSync(dirname(join(dest,path)),{recursive:true})
  writeFileSync(join(dest,path),bytes,{flag:'wx'})
  files.push({path,sha256:sha(bytes),bytes:bytes.length})
 }
 const mini=id.startsWith('minimax-'),field=mini?'access':'channel'
 const packageId='ordiweft-migrations/'+id
 release.packageId=packageId
 release.version=version
 release.contributions=[{id,kind:'provider'}]
 release.channelAccounts={subscription:route==='api'?'':label,slots:slots[id]??[]}
 release.gatewayMappings=declarations[id]
 const g=release.generation
 Object.assign(g,{id,name:label,version,secrets:['CHANNEL_URL','CHANNEL_TOKEN']})
 delete g.optionalSecrets
 const knownIDs=new Set(g.models.map(m=>m.id))
 g.models=g.models.filter(m=>{
  if(finals[m.id])return finals[m.id].includes(route)
  if(!m.fields[field]?.enum.includes(route))return false
  return !m.id.endsWith('-auto')||mini&&!g.models.some(other=>other.id===m.id.slice(0,-5)&&other.fields[field]?.enum.includes(route))
 }).map(m=>lockModel(m,id,field,route))
 const allowed=new Set(g.models.map(m=>m.id))
 for(const model of g.models){
  if(model.fromDraft)model.fromDraft.models=model.fromDraft.models.filter(key=>allowed.has(key))
  if(model.draftOutput&&!allowed.has(model.draftOutput.finalModel)){
   delete model.fields[model.draftOutput.parameter]
   delete model.draftOutput
  }
 }
 const mapped=g.models.filter(m=>!finals[m.id]).map(m=>m.id).sort()
 if(!release.gatewayMappings||JSON.stringify(mapped)!==JSON.stringify(Object.keys(release.gatewayMappings).sort()))throw Error(id+' model declarations disagree: '+mapped)
 for(const mapping of Object.values(release.gatewayMappings)){
  if(!mapping?.key||mapping.channelId!==id+'/'+route||mapping.converter!=='v1'||mapping.receipt!=='channel-v1')throw Error('Unbound gateway mapping')
 }
 if(![...allowed].every(name=>knownIDs.has(name)))throw Error('Unknown target model')
 for(const node of g.nodes){
  node.model=node.model.replace(/-auto$/,'')
  if(!allowed.has(node.model))node.model=g.models.find(m=>m.capability===node.capability&&!m.hidden)?.id
  if(!node.model)throw Error('No node model for '+node.id)
  if(!mini)node.label=node.label.replace('火山方舟',label)
 }
 const compat=release.compatibility
 compat.channel={version:1,minimumVersion:version,capabilities:capabilitiesFor(id,route,compat.channel.capabilities)}
 if(id==='minimax-design')compat.host=compat.host.filter(x=>x.id!=='generation.transcription')
 if(id==='jimeng')release.requirements.find(x=>x.service==='media').operations=['inspect']
 const connection=JSON.parse(original('fixtures/connection.json'))
 connection.negotiation.required=compat.channel
 if(id==='jimeng')delete connection.operations['audio-result']
 for(const [name,op] of Object.entries(connection.operations)){
  if(!op.jsonPolicy)continue
  const path='fixtures/policies/'+name+'.json'
  const policy=JSON.parse(original(path))
  if(policyDigest(policy)!==op.jsonPolicy.digest)throw Error('Unexpected legacy policy hash')
  policy.models=Object.fromEntries(Object.entries(policy.models).filter(([key])=>allowed.has(key)))
  policy.body.channel=route
  const applicable=g.models.filter(m=>Object.hasOwn(policy.models,m.id))
  for(const container of [policy.body,policy.body.parameters??{}]){
   for(const [key,ref] of Object.entries(container)){
    if(ref?.$host==='parameter'&&ref.optional&&!applicable.some(m=>Object.hasOwn(m.fields,ref.name)))delete container[key]
   }
  }
  op.jsonPolicy.digest=policyDigest(policy)
  save(path,policy)
 }
 save('fixtures/connection.json',connection)
 save('fixtures/connection.template.json',connection)
 save('fixtures/verification.json',verification(id,route,compat.channel.capabilities,JSON.parse(original('fixtures/verification.json'))))
 save('host.mjs',original('host.mjs'))
 save('LICENSE',original('LICENSE'))
 save('NOTICE',label+' · '+packageId+'\nAdapted from '+relative+' at '+sourceCommit+'.\n\n'+original('NOTICE').toString())
 save('package.json',{name:'@'+packageId,version,private:true,type:'module',license:'Apache-2.0',engines:{node:'24.20.0'}})
 save('preflight.mjs',preflightFor(original('preflight.mjs').toString(),id))
 const adapter=adapterFor(original('adapter.mjs').toString(),id,route,field,g.models)
 let response=original('response.mjs').toString()
 response=replaceRequired(response,/!\['(?:cli|api)', '(?:api|subscription)'\]\.includes\(v\.route\)/,"v.route !== '"+route+"'")
 if(mini)response=replaceRequired(response,"item.voice.provider !== 'minimax'","item.voice.provider !== '"+id+"'")
 save('adapter.mjs',adapter)
 save('response.mjs',response)
 save('README.md','# '+label+' 1.0.0\n\n本插件只调用 '+label+'。安装后单独配置 CHANNEL_URL、CHANNEL_TOKEN 和授权账号。请求必须固定 '+field+' 为 '+route+'。生成、查单和取件均沿用所选账号。没有跨渠道回退或登录管理权限。\n\n清单中的 gatewayMappings 由宿主审核。只允许查询原始回执来恢复未知任务。fixtures/verification.json 仅含合成数据。adapter.mjs、preflight.mjs 和 response.mjs 为可直接检查的运行源码，不需要安装依赖。\n')
 release.files=files.sort((a,b)=>a.path<b.path?-1:1)
 writeFileSync(join(dest,'release.json'),dump(release),{flag:'wx'})
 Object.assign(recipe,{packageId,releaseVersion:version,source:{repository:'https://github.com/xurunxin/ordiweft-plugins',commit:sourceCommit,path:relative},
  conversion:{generatorSHA256:sha(readFileSync(fileURLToPath(import.meta.url))),declarationsSHA256:sha(JSON.stringify(sorted(release.gatewayMappings)))}})
 writeFileSync(join(dest,'../recipe.json'),dump(recipe),{flag:'wx'})
 console.log(id,allowed.size,'models,',mapped.length,'mappings')
}
