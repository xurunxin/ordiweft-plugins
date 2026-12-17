import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {subscriptionDriver,officialDriver} from './drivers.mjs';
import {Channel} from './channel.mjs';
import {designBody,designModel,validateDesignRequest} from './design-models.mjs';

const actor='a'.repeat(64);
function request(model,parameters={},count=1){return {jobId:'original-'+model.replace(/[^A-Za-z0-9_-]/g,'-'),actor,model,channel:'subscription',prompt:'Synthetic original',count,parameters:{access:'subscription',aigc_watermark:false,...parameters},inputs:{image:[],video:[],audio:[]}};}
function fixture(model,imageEntry={id:model,backend:model.startsWith('nano')?'nano_banana':'midjourney'}){
 const calls=[];let balance=1000,minuteCost=240;
 const fetcher=async(url,options)=>{
  const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;calls.push({path:u.pathname,method:options.method,body});
  let out;
  if(u.pathname.endsWith('/models/config'))out={imageModels:[imageEntry],audioModels:[{id:model,backend:'elevenlabs_music'}]};
  else if(u.pathname.endsWith('/credit/balance'))out={total_credit:balance};
  else if(u.pathname.endsWith('/concurrency/limits')||u.pathname.endsWith('/concurrency/usage'))out={items:[]};
  else if(u.pathname.endsWith('/calculate-cost'))out={estimated_credits:body.seconds===60?minuteCost:13};
  else if(u.pathname.includes('/tasks/'))out=model==='midjourney-8.2'?{task_id:'original-ticket',status:'completed',image_urls:[1,2,3,4].map(i=>'https://media.example/'+i+'.png')}:{task_id:'original-ticket',status:'success',image_url:'https://media.example/original.png',audio_url:'https://media.example/original.mp3'};
  else out={task_id:'original-ticket'};
  return new Response(JSON.stringify(out),{status:200});
 };
 return {calls,fetcher,setBalance:v=>balance=v,setMinuteCost:v=>minuteCost=v};
}
for(const model of ['nano_banana_2_flash','nano_banana_2','midjourney-8.2','elevenlabs-music-v2'])test('Design '+model+' uses the exact original protocol and never an official model alias',async()=>{
 const entry=model.startsWith('nano')?{id:model==='nano_banana_2_flash'?'banana-2':'banana-pro',model_name:model,backend:'nano_banana'}:undefined;
 const f=fixture(model,entry),sub=subscriptionDriver({token:'synthetic',userID:'user',fetcher:f.fetcher,ratePlan:'plus-annual'});
 const p=model.startsWith('nano')?{aspect_ratio:'16:9',resolution:'2K'}:model.startsWith('midjourney')?{aspect_ratio:'16:9',clarity:'2k',stylize:100,chaos:0,weird:0}:{is_instrumental:true,duration:30};
 const r=request(model,p,model.startsWith('midjourney')?4:1);
 if(model.startsWith('nano'))r.inputs.image=['data:image/png;base64,c3ludGhldGlj'];
 const before=await sub.preflight(r);assert.equal(before.available,true);assert.equal(before.cost,13);
 const cost=f.calls.find(c=>c.path.endsWith('/calculate-cost')).body;assert.equal(cost.quantity,1);assert.equal(cost.model,({'midjourney-8.2':'midjourney','elevenlabs-music-v2':'music_v2'})[model]??model);
 assert.equal(f.calls.some(c=>/generate|upload/.test(c.path)),false);
 const accepted=await sub.submit(r);assert.equal(accepted.receipt.id,'original-ticket');assert.ok(accepted.receipt.queryPath);
 await assert.rejects(sub.observe({...accepted.receipt,queryPath:'/different/tasks'},r),/original_endpoint_unavailable/);
 const submitted=f.calls.find(c=>c.body&&(c.path.endsWith('/generate')||c.path.endsWith('/elevenlabs')));
 assert.equal(submitted.body.aigc_watermark,false);
 if(model.startsWith('nano')){assert.equal(submitted.path,'/api/v2/image/nano_banana/generate');assert.equal(submitted.body.model_name,model);assert.deepEqual(submitted.body.image_paths,r.inputs.image);assert.equal(submitted.body.resolution,'2K');}
 if(model.startsWith('midjourney')){assert.equal(submitted.path,'/api/v1/image/midjourney/generate');assert.match(submitted.body.prompt,/--v 8.2$/);}
 if(model.startsWith('elevenlabs')){assert.equal(cost.seconds,30);assert.equal('music_length_ms'in cost,false);assert.equal(submitted.path,'/api/v2/audio/music/elevenlabs');assert.equal(submitted.body.model_id,'music_v2');assert.equal(submitted.body.music_length_ms,30000);assert.equal(submitted.body.force_instrumental,true);assert.equal('lyrics'in submitted.body,false);}
 const observed=await sub.observe(accepted.receipt,r);assert.equal(observed.state,'done');assert.equal(observed.media.length,r.count);
 const reads=f.calls.filter(c=>c.path.includes('/tasks/'));assert.equal(reads.length,1);assert.ok(reads[0].path.endsWith('/original-ticket'));
 assert.equal(officialDriver({imageAudioKey:'synthetic',fetcher:f.fetcher}).supports(r),false);
});

test('Nano Banana catalog display IDs cannot override the declared provider model',async()=>{
 const model='nano_banana_2_flash';
 const f=fixture(model,{id:model,model_name:'nano_banana_2',backend:'nano_banana'});
 const sub=subscriptionDriver({token:'synthetic',userID:'user',fetcher:f.fetcher});
 const result=await sub.preflight(request(model,{resolution:'2K',aspect_ratio:'1:1'}));
 assert.deepEqual(result,{available:false,reason:'subscription_model_unavailable'});
 assert.equal(f.calls.some(c=>c.path.endsWith('/calculate-cost')),false);
});

test('MJ reference uploads and prompt version remain bounded; ElevenLabs cannot claim vocal support',async()=>{
 const r=request('midjourney-8.2',{aspect_ratio:'1:1',clarity:'2k',stylize:0,chaos:0,weird:0},4);r.inputs.image=['data:image/png;base64,c3ludGhldGlj'];let uploaded=0;
 const body=await designBody(r,async()=>{uploaded++;return 'https://media.example/reference.png'});assert.equal(uploaded,1);assert.ok(body.prompt.startsWith('https://media.example/reference.png'));
 assert.throws(()=>validateDesignRequest({...r,prompt:'other --v 7'}));assert.throws(()=>validateDesignRequest({...r,count:1}));
 assert.throws(()=>validateDesignRequest(request('elevenlabs-music-v2',{is_instrumental:false,duration:30})));
 assert.throws(()=>validateDesignRequest(request('elevenlabs-music-v2',{is_instrumental:true,duration:2})));
 const auto=await designBody(request('elevenlabs-music-v2',{is_instrumental:true}),()=>assert.fail('audio uploaded'));assert.equal('music_length_ms'in auto,false);
});

test('Design media quotes, creates and observes each original task using its provider envelope',async()=>{
 const audio='data:audio/mpeg;base64,c3ludGhldGlj',image='data:image/png;base64,c3ludGhldGlj';
 const video='https://media.example/input.mp4',resultVideo='https://media.example/output.mp4',resultAudio='https://media.example/output.mp3';
 const wan={input_mode:'reference',reference_ratio:'adaptive',duration:8,resolution:'1080P',generate_audio:false};
 const examples=[
  ...['happywan','happywan-prime'].map(model=>({
   model,parameters:{input_mode:'edit',resolution:'720P',generate_audio:true,aigc_watermark:true},
   inputs:{video:[video,video],videoDurationMs:[2100,4050]},
   submitted:{output:{task_id:'original'}},completed:{output:{task_id:'original',task_status:'SUCCEEDED',video_url:resultVideo}},
   fields:{model,ratio:'adaptive',audio:true,watermark:true,reference_task_type:'edit',duration:-1,reference_video_durations_ms:[2100,4050]},
   pricing:{model,seconds:4,duration:4,has_reference_video:true},output:resultVideo
  })),
  ...['wan3.0-video','wan3.0-video-prime'].map(model=>({
   model,parameters:wan,inputs:{image:[image],video:[video],videoDurationMs:[2100],audio:[audio]},
   submitted:{output:{task_id:'original'}},completed:{output:{task_id:'original',task_status:'SUCCEEDED',video_url:resultVideo}},
   fields:{model,ratio:'adaptive',audio:false,reference_images:['https://media.example/image'],reference_videos:[video],reference_video_durations_ms:[2100],reference_audios:['https://media.example/audio']},
   pricing:{model,seconds:8,has_reference_video:true,image_count:1},output:resultVideo
  })),
  {model:'kling-v3-omni-video',parameters:{input_mode:'reference',duration:5,mode:'4k',ratio:'16:9',sound:'on'},
   inputs:{image:[image],video:[video],videoDurationMs:[4000]},
   submitted:{data:{task_id:'original'}},completed:{data:{task_id:'original',task_status:'succeed',task_result:{videos:[{url:resultVideo}]}}},
   fields:{model_name:'kling-v3-omni',duration:'5',mode:'4k',image_list:[{image_url:'https://media.example/image'}],video_list:[{video_url:video}]},
   pricing:{model:'kling-v3-omni',resolution:'4k',seconds:5,has_reference_video:true},output:resultVideo},
  {model:'kling-avatar',parameters:{mode:'std'},inputs:{image:[image],audio:[audio],avatarAudioDurationMs:[2410]},
   submitted:{data:{task_id:'original'}},completed:{data:{task_id:'original',task_status:'succeed',task_result:{videos:[{url:resultVideo}]}}},
   fields:{image:'https://media.example/image',sound_file:'https://media.example/audio',mode:'std'},
   pricing:{model:'kling-avatar',resolution:'std',seconds:3,duration:3},output:resultVideo},
  {model:'seed-audio-1.0',parameters:{speed:1.5,volume:0.8,pitch:-1,sample_rate:24000},inputs:{audio:[audio]},
   submitted:{task_id:'original'},completed:{task_id:'original',status:'success',audio_url:resultAudio},
   fields:{model:'seed-audio-1.0',text_prompt:'Synthetic original',speech_rate:50,loudness_rate:-20,pitch_rate:-1,sample_rate:24000,references:[{audio_url:'https://media.example/audio'}]},
   pricing:{media_type:'voice',operation:'seed_audio',model:'seed-audio-1.0',seconds:50},output:resultAudio},
  {model:'music-cover',parameters:{lyrics:' Synthetic lyrics '},inputs:{audio:[audio]},
   submitted:{task_id:'original'},completed:{task_id:'original',status:'success',audio_url:resultAudio},
   fields:{model:'music-cover',audio_url:'https://media.example/audio',lyrics:'Synthetic lyrics'},
   pricing:{media_type:'music',model:'music-cover',quantity:1},output:resultAudio}
 ];
 for(const example of examples){
  const {model,parameters,inputs,submitted,completed,fields,pricing,output}=example;
  const [kind,backend,submitPath,queryPath]=designModel(model);
  const entry={id:model,backend,...model==='kling-v3-omni-video'?{pricingId:'kling-v3-omni'}:{}};
  const r={...request(model,parameters),inputs},calls=[];
  const fetcher=async(url,options)=>{
   const path=new URL(url).pathname,body=options.body&&JSON.parse(options.body);
   calls.push({path,body});
   const reply={
    '/api/v1/models/config':{videoModels:[entry],audioModels:[entry]},
    '/api/v1/credit/balance':{total_credit:100},
    '/api/v1/models/concurrency/limits':{items:[{model:'MiniMax-H3',total_concurrency:5}]},
    '/api/v1/models/concurrency/usage':{items:kind==='video'?[{model,used_concurrency:0}]:[]},
    '/api/v1/credit/calculate-cost':{estimated_credits:17},
    [submitPath]:submitted,[queryPath+'/original']:completed,
   }[path]??(path==='/api/v1/files/upload'?{url:'https://media.example/'+body.file_prefix}:undefined);
   assert.ok(reply,path);
   return new Response(JSON.stringify(reply));
  };
  const sub=subscriptionDriver({token:'fixture',userID:'fixture',fetcher});
  const available=await sub.preflight(r);
  assert.equal(available.cost,17,model);
  assert.equal(available.limit,null,model);
  assert.equal(calls.some(call=>[submitPath,'/api/v1/files/upload'].includes(call.path)),false);
  const quote=calls.find(call=>call.path.endsWith('/calculate-cost')).body;
  for(const [key,value]of Object.entries(pricing))assert.deepEqual(quote[key],value,model+' '+key);
  const {receipt}=await sub.submit(r);
  assert.equal(receipt.id,'original');
  const body=calls.find(call=>call.path===submitPath).body;
  for(const [key,value]of Object.entries(fields))assert.deepEqual(body[key],value,model+' '+key);
  if(backend==='kling')assert.ok(!Object.hasOwn(body,'sound'));
  assert.deepEqual((await sub.observe(receipt,r)).media,[{kind:kind==='video'?'video':'audio',url:output}]);
  assert.equal(officialDriver({imageAudioKey:'fixture',videoKey:'fixture',fetcher}).supports(r),false);
 }
 assert.throws(()=>validateDesignRequest({...request('wan3.0-video',{...wan,duration:29}),inputs:{video:[video],videoDurationMs:[2100]}}));
 assert.throws(()=>validateDesignRequest({...request('seed-audio-1.0',examples.at(-2).parameters),inputs:{image:[image],audio:[audio]}}));
});

test('subscription quotes use live credits and Plus annual reference without another 20 percent discount or journal writes',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-11-20T00:00:00Z'));
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-design-quote-')),f=fixture('nano_banana_2_flash');
 const sub=subscriptionDriver({token:'synthetic',userID:'user',fetcher:f.fetcher,ratePlan:'plus-annual'}),api=officialDriver({videoKey:'synthetic',imageAudioKey:'synthetic',fetcher:()=>assert.fail('paid API called')});
 const c=await Channel.open({root,drivers:{subscription:sub,api}});t.after(async()=>{await c.close();await fs.rm(root,{recursive:true,force:true})});
 const r=request('nano_banana_2_flash',{resolution:'2K',aspect_ratio:'1:1'}),q=await c.quote(r);
 assert.equal(q.route,'subscription');assert.equal(q.amount,13);assert.equal(q.referenceCNY,0.059605);assert.equal(q.ratePlan,'minimax-plus-annual');assert.equal(c.records.size,0);assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM observations').get().n,0);
 assert.equal(f.calls.some(x=>/generate|upload/.test(x.path)),false);
 f.setBalance(0);assert.equal((await c.quote({...r,channel:'auto'})).known,false);assert.equal((await c.submit({...r,channel:'auto'})).state,'rejected');
 const apiQ=await c.quote(request('MiniMax-H3',{duration:4,resolution:'768P',input_mode:'text',ratio:'16:9',access:'api'}));assert.equal(apiQ.known,false);
 const official=await c.quote({...request('MiniMax-H3',{duration:4,resolution:'768P',input_mode:'text',ratio:'16:9'}),channel:'api'});assert.equal(official.currency,'CNY');assert.equal(official.amount,2);
});

test('a prior lyric effect never grants a new official generation or a not-submitted promise',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-lyrics-effect-'));let submitted=0;
 const sub={identity:'original',preflight:async()=>({available:true,balance:100,cost:20,limit:null}),supports:()=>true,validate:async()=>{},submit:async()=>({priorEffect:true,submission:'not_submitted',errorCode:'insufficient_balance',receipt:{preparedLyrics:'Original lyrics'}})};
 const c=await Channel.open({root,drivers:{subscription:sub,api:{identity:'api',supports:()=>true,submit:async()=>{submitted++;}}}});t.after(async()=>{await c.close();await fs.rm(root,{recursive:true,force:true})});
 const r={...request('music-3.0-auto',{is_instrumental:false,lyrics_optimizer:true}),channel:'auto'};
 await c.submit(r);const original=await c.observe(r.jobId);assert.equal(original.state,'unknown');assert.equal(original.submission,'unknown');assert.equal(submitted,0);assert.equal(c.records.get(r.jobId).receipt.preparedLyrics,'Original lyrics');
 await c.submit(r);assert.equal(submitted,0);
});

test('adaptive ElevenLabs quotes are a minute rate, while a concrete duration is a total',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-eleven-rate-')),f=fixture('elevenlabs-music-v2');
 const sub=subscriptionDriver({token:'synthetic',userID:'user',fetcher:f.fetcher,ratePlan:'plus-annual'});
 const c=await Channel.open({root,drivers:{subscription:sub}});t.after(async()=>{await c.close();await fs.rm(root,{recursive:true,force:true})});
 const rate=await c.quote(request('elevenlabs-music-v2',{is_instrumental:true}));
 assert.equal(rate.unit,'minute');assert.equal(rate.amount,240);
 f.setMinuteCost(192);const discounted=await c.quote(request('elevenlabs-music-v2',{is_instrumental:true}));assert.equal(discounted.amount,192);assert.equal(discounted.referenceCNY,0.88032);
 const total=await c.quote(request('elevenlabs-music-v2',{is_instrumental:true,duration:30}));
 assert.equal(total.unit,undefined);assert.equal(total.amount,13);assert.equal(c.records.size,0);
 f.setMinuteCost(null);const unavailable=await c.quote(request('elevenlabs-music-v2',{is_instrumental:true}));assert.equal(unavailable.known,false);assert.equal(unavailable.route,'subscription');assert.equal(c.records.size,0);assert.equal(f.calls.some(x=>/generate|upload/.test(x.path)),false);
 f.setMinuteCost(192);
 const adaptive=request('elevenlabs-music-v2',{is_instrumental:true});
 await c.submit(adaptive);
 f.setMinuteCost(999);
 const observed=await c.observe(adaptive.jobId);
 assert.equal(observed.state,'done');
 assert.deepEqual(observed.metadata.design_credit_quote,{amount:192,unit:'minute'});
});

test('HappyWan supports prompt only, last frame and extension with bounded references',async()=>{
 const params={input_mode:'reference',ratio:'21:9',duration:45,resolution:'720P',generate_audio:true};
 const r=request('happywan',params);
 const text=await designBody(r);
 assert.equal(text.reference_task_type,'auto');
 assert.equal(text.ratio,'21:9');
 const frame=await designBody({...r,parameters:{...params,input_mode:'last_frame'},inputs:{image:['frame']}},async image=>image);
 assert.equal(frame.last_frame_image,'frame');
 assert.equal(frame.first_frame_image,undefined);
 const extend={...r,parameters:{...params,input_mode:'extend',ratio:'adaptive'},inputs:{video:['https://example.test/v'],videoDurationMs:[45000]}};
 assert.equal((await designBody(extend)).reference_task_type,'extend');
 for(const invalid of [{...r,channel:'api'},{...r,prompt:'x'.repeat(22501)},{...r,parameters:{...params,duration:46}},
  {...extend,inputs:{...extend.inputs,image:['frame']}},{...extend,inputs:{...extend.inputs,videoDurationMs:[1999]}},
  {...extend,inputs:{}},{...r,inputs:{image:Array(51).fill('frame')}}])assert.throws(()=>validateDesignRequest(invalid));
});
