import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {dedicatedProvider} from '../channels/dedicated.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const channels={jimeng:'cli','volcengine-ark':'api','minimax-design':'subscription','minimax-api':'api'}
const sources=path.join(root,'plugins','ordiweft-migrations')
const folder=id=>path.join(sources,id,'1.0.0','source')
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'))
const manifests=Object.fromEntries(await Promise.all(Object.keys(channels).map(async id=>[id,await read(path.join(folder(id),'release.json'))])))
const sha=value=>createHash('sha256').update(value).digest('hex')

test('59 original declarations map to independent, single-route targets with dedicated policies',async()=>{
 let legacyCount=0,liveCount=0,draftCount=0
 for(const [legacy,field] of [['volcengine/2.2.11','channel'],['minimax/2.2.10','access']]){
  const old=await read(path.join(sources,legacy,'source','release.json'))
  const names=Object.keys(channels).filter(name=>name.startsWith('minimax-')===(field==='access'))
  for(const model of old.generation.models){
   legacyCount++
   const target=({'seedance-2.5-auto':'doubao-seedance-2-5-260628','seedream-5.5-auto':'doubao-seedream-5-5-261028'})[model.id]??model.id.replace(/-auto$/,'')
   assert.ok(names.some(name=>manifests[name].generation.models.some(m=>m.id===target)),model.id)
  }
  for(const id of names){
   const manifest=manifests[id], route=channels[id], api=route==='api'
   assert.equal(manifest.packageId,'ordiweft-migrations/'+id)
   assert.equal(manifest.generation.id,id)
   assert.deepEqual(manifest.generation.secrets,['CHANNEL_URL','CHANNEL_TOKEN'])
   assert.equal(manifest.channelAccounts.subscription==='',api)
   assert.deepEqual(manifest.channelAccounts.slots.map(slot=>slot.purpose),api?
    field==='access'?['minimax-image-audio','minimax-video']:['ark-api']:[])
   const expected=new Set(manifest.generation.models.map(m=>m.id))
   const policyDir=path.join(folder(id),'fixtures','policies')
   const connection=await read(path.join(folder(id),'fixtures','connection.json'))
   assert.deepEqual(connection.negotiation.required,manifest.compatibility.channel)
   const offered=dedicatedProvider(id).advertisement
   for(const capability of manifest.compatibility.channel.capabilities){
    assert.ok(offered.capabilities.some(c=>c.id===capability.id&&c.version===capability.version),id+' lacks '+capability.id)
   }
   for(const [other,manifest] of Object.entries(manifests)){
    if(other!==id)assert.ok(manifest.compatibility.channel.capabilities.some(required=>!offered.capabilities.some(x=>x.id===required.id)))
   }
   const allowed=field==='access'?['generate','observe','result','quote','capabilities']:
    ['generate','generate-audio15','observe','quote','capabilities',...(api?['audio-result']:[])]
   assert.deepEqual(Object.keys(connection.operations).sort(),allowed.sort())
   const submitted=new Set()
   for(const file of await fs.readdir(policyDir)){
    const p=await read(path.join(policyDir,file))
    assert.equal(p.body.channel,route)
    if(file==='quote.json')assert.deepEqual(new Set(Object.keys(p.models)),expected)
    for(const model of Object.keys(p.models)){
     assert.ok(expected.has(model))
     if(file!=='quote.json'){
      assert.ok(!submitted.has(model))
      submitted.add(model)
     }
    }
   }
   assert.deepEqual(submitted,expected)
   for(const m of manifest.generation.models){
    assert.equal(m.id.endsWith('-auto'),false)
    assert.deepEqual(m.fields[field].enum,[route])
    assert.equal(m.fields[field].default,route)
    for(const def of Object.values(m.fields))assert.equal(def.visibleWhen?.[field],undefined)
    const mapping=manifest.gatewayMappings[m.id]
    if(m.fromDraft){
     draftCount++
     assert.equal(mapping,undefined)
     for(const original of m.fromDraft.models)assert.ok(expected.has(original))
    }else{
     liveCount++
     assert.equal(mapping.channelId,id+'/'+route)
     assert.equal(mapping.converter,'v1')
     assert.equal(mapping.receipt,'channel-v1')
    }
   }
  }
 }
 assert.deepEqual([legacyCount,liveCount,draftCount],[59,66,4])
})

test('MiniMax Design H3 enforces three combined audio and video references before submission',async()=>{
 const {validateInputs}=await import('../plugins/ordiweft-migrations/minimax-design/1.0.0/source/preflight.mjs')
 const generation={capability:'video.generate',model:'MiniMax-H3',parameters:{input_mode:'reference'}}
 const inputs=['audio','video','audio','video'].map(kind=>({kind,asset:{bytes:10,sha256:'a'.repeat(64)}}))
 const facts=inputs.map(({kind,asset})=>({...asset,durationMs:2500,width:720,height:720,mime:kind==='audio'?'audio/wav':'video/mp4'}))
 assert.doesNotThrow(()=>validateInputs(generation,inputs.slice(0,3),facts.slice(0,3)))
 assert.throws(()=>validateInputs(generation,inputs,facts),/reference limits exceeded/)
})

test('conversion reproduces all reviewed bytes, refuses existing directories and mismatched declarations',async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-split-'))
 t.after(async()=>{
  assert.equal(await fs.realpath(temp),temp)
  assert.equal(path.dirname(temp),await fs.realpath(os.tmpdir()))
  await fs.rm(temp,{recursive:true,force:true})
 })
 const input=path.join(temp,'declarations.json'),output=path.join(temp,'preview')
 const contents=Object.fromEntries(Object.entries(manifests).map(([id,m])=>[id,m.gatewayMappings]))
 const run=dir=>spawnSync(process.execPath,[path.join(root,'scripts','split-channels.mjs'),input,dir],{encoding:'utf8',windowsHide:true})
 await fs.writeFile(input,JSON.stringify(contents))
 const first=run(output)
 assert.equal(first.status,0,first.stderr)
 for(const id of Object.keys(manifests)){
  const original=path.join(sources,id),copy=path.join(output,id)
  const names=(await fs.readdir(copy,{recursive:true})).sort()
  assert.deepEqual(names,(await fs.readdir(original,{recursive:true})).filter(x=>x==='1.0.0'||x.startsWith('1.0.0'+path.sep)).sort())
  for(const name of names){
   const file=path.join(copy,name)
   if((await fs.stat(file)).isFile())assert.equal(sha(await fs.readFile(file)),sha(await fs.readFile(path.join(original,name))),name)
  }
 }
 assert.notEqual(run(output).status,0)
 Object.values(contents.jimeng)[0].channelId='volcengine-ark/api'
 await fs.writeFile(input,JSON.stringify(contents))
 assert.match(run(path.join(temp,'invalid')).stderr,/Unbound gateway mapping/)
})

// Exercise the shipped entry point, SDK and response parser over stdio.
// No service is started. Only the in-memory fixture store answers host calls.
async function execute(id,scenario){
 const dir=folder(id)
 const fixture=await read(path.join(dir,'fixtures','verification.json'))
 const required=manifests[id].compatibility
 const compatibility={version:1,profile:'a'.repeat(64),host:required.host,required}
 const generation=fixture.generation
 const field=id.startsWith('minimax-')?'access':'channel'
 if(scenario==='automatic')generation.parameters[field]='auto'
 if(scenario==='wrong-provider')generation.provider='other'
 if(scenario==='old-model')generation.model+='-auto'
 if(scenario==='missing-grant')compatibility.host=required.host.filter(x=>x.id!=='channel.negotiation')
 const bodies=new Map(),calls=[]
 function asset(name,bytes,mime='application/json'){
  bodies.set(name,bytes)
  return {id:name,sha256:sha(bytes),bytes:bytes.length,mime}
 }
 const inputs=fixture.inputs.map(({kind,role,data},i)=>({kind,role,asset:asset('input-'+i,Buffer.from(data,'base64'),'audio/wav')}))
 function reply(op){
  const exchange=fixture.exchanges.find(x=>!x.channelProbe&&x.operation===op)
  const data=JSON.parse(Buffer.from(exchange.body,'base64'))
  if((scenario==='switched'&&data.media)||(scenario==='wrong-ack'&&op==='generate'))data.route='other'
  if(scenario==='other-job'&&data.media)data.id='another-job'
  if(scenario==='refused'&&op==='generate')return {status:429}
  if(scenario==='failed'&&op==='observe')return {status:503}
  return {status:exchange.status,body:asset(op,Buffer.from(JSON.stringify(data)))}
 }
 function answer({id:callId,service,operation,input}){
  if(service==='runtime')return {version:1,profile:input.profile}
  if(service==='media'&&operation==='inspect')return {...inputs[0].asset,durationMs:2000}
  if(service==='connections')return reply(input.operation)
  if(service==='jobs'&&operation==='checkpoint')return {}
  if(service==='jobs'&&operation==='wait')return {receipt:{callId},response:reply('observe')}
  if(service==='transfers'){
   const download=fixture.downloads.find(x=>x.callId===callId&&x.name===input.name)
   return {asset:asset('result-media',Buffer.from(download.body,'base64'),'image/png')}
  }
  if(service==='assets'){
   if(operation==='release')return {}
   const bytes=bodies.get(input.id)
   if(operation==='decode'){
    const value=JSON.parse(bytes).media[0].data
    return {asset:asset('result-text',Buffer.from(value,'base64'),'application/json')}
   }
   const block=bytes.subarray(input.offset,input.offset+input.limit)
   return {data:block.toString('base64'),nextOffset:input.offset+block.length,eof:input.offset+block.length===bytes.length}
  }
  if(service==='outputs'&&operation==='stage'){
   assert.equal(sha(bodies.get(input.id)),fixture.outputSha256)
   return {output:{id:'verified'}}
  }
  throw Error('Unexpected host call '+callId)
 }
 const child=spawn(process.execPath,['--permission','--allow-fs-read='+dir,path.join(dir,'adapter.mjs')],
  {cwd:dir,env:{},stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:10000})
 const done=once(child,'close')
 const send=value=>child.stdin.write(JSON.stringify(value)+'\n')
 let stderr='',complete
 child.stderr.setEncoding('utf8').on('data',s=>{stderr+=s})
 send({hostProtocol:1,apiVersion:2,compatibility,generation,inputs})
 try{
  for await(const line of createInterface({input:child.stdout})){
   const request=JSON.parse(line)
   if(request.kind==='complete'){complete=request;continue}
   calls.push(request)
   if(scenario==='disconnect'&&request.id==='original-submit'){child.stdin.end();continue}
   send({version:request.version,id:request.id,result:answer(request)})
  }
 }finally{
  if(child.exitCode===null)child.stdin.end()
 }
 const [status,signal]=await done
 assert.equal(signal,null,id+' '+scenario+' unexpected termination')
 return {status,stderr,calls,complete}
}

for(const [id,route] of Object.entries(channels)){
 test(id+' executes one request and fails closed on invalid input or uncertain receipt',async()=>{
  for(const scenario of ['success','automatic','wrong-provider','old-model','missing-grant','refused','disconnect','failed','wrong-ack','switched','other-job']){
   const {status,stderr,calls,complete}=await execute(id,scenario)
   const beforeSubmit=['automatic','wrong-provider','old-model','missing-grant'].includes(scenario)
   const submits=calls.filter(c=>c.service==='connections'&&c.input.operation.startsWith('generate'))
   assert.equal(submits.length,beforeSubmit?0:1,id+' '+scenario+' '+stderr)
   if(scenario==='success'){
    assert.equal(status,0,stderr)
    assert.equal(complete.metadata.channel,route)
    assert.deepEqual(complete.outputs,['verified'])
    assert.equal(calls.filter(c=>c.operation==='checkpoint').length,1)
   }else{
    assert.notEqual(status,0,scenario)
    assert.equal(complete,undefined)
    assert.equal(calls.some(c=>c.operation==='stage'||c.operation==='download'),false)
   }
  }
 })
}
