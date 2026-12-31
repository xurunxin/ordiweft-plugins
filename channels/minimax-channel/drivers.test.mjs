import test from 'node:test';
import assert from 'node:assert/strict';
import {officialDriver,subscriptionDriver} from './drivers.mjs';
import {officialQuote} from './pricing.mjs';
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status});
const request=(model='MiniMax-H3-auto')=>({jobId:'original',actor:'a'.repeat(64),model,prompt:'original prompt',count:1,channel:'auto',parameters:{input_mode:'text',resolution:'768P',duration:5,ratio:'16:9',aigc_watermark:false},inputs:{image:[],video:[],audio:[]}});

test('HTTP 402 is a terminal payment refusal without a new submission or gateway retry proof',async()=>{
 for(const body of [{type:'error',error:{type:'billing_error',message:'private'}},{error:{code:'insufficient_balance',message:'private'}},{message:'payment required',status:402}]){
  let attempts=0;
  const api=officialDriver({videoKey:'synthetic',fetcher:async()=>{attempts++;return reply(body,402);}});
  const result=await api.submit(request());
  assert.equal(attempts,1);
  assert.deepEqual(result,{submission:'not_submitted',errorCode:'official_payment_required',receipt:{status:402}});
 }
 for(const body of [{error:{code:1008},data:{task_id:'issued'}},{type:'error',error:{code:1008},usage:1},{error:{code:1045}},{error:{code:1008},base_resp:{status_code:0}}]){
  const api=officialDriver({videoKey:'synthetic',fetcher:async()=>reply(body,402)});
  await assert.rejects(api.submit(request()),{code:'submission_unconfirmed'});
 }
});

test('official video failures retain only safe facts after original identity verification',async()=>{
 const receipt={id:'original-task',kind:'video'};
 const task={id:receipt.id,model:'MiniMax-H3',status:'failed',error:{code:'2013',message:'content[2].audio_url: media not accessible (HTTP 401). https://example.invalid/private?token=sensitive'}};
 const api=officialDriver({videoKey:'synthetic',fetcher:async(_,init)=>{assert.equal(init.method,'GET');return reply({task});}});
 const observe=()=>api.observe(receipt,request('MiniMax-H3'));
 assert.deepEqual(await observe(),{state:'failed',errorCode:'original_task_failed',metadata:{failure:{providerCode:'2013',contentIndex:2,referenceKind:'audio',httpStatus:401}}});
 task.error.message='private material';
 assert.deepEqual((await observe()).metadata,{failure:{providerCode:'2013'}});
 task.error.code='arbitrary text';
 assert.equal((await observe()).metadata,undefined);
 task.id='other';
 await assert.rejects(observe(),{code:'task_identity_mismatch'});
});

test('H3 keeps original voice URLs for explicit API and original audio bytes for Design',async()=>{
 const r=request();r.parameters.input_mode='reference';r.parameters.reference_ratio='16:9';
 r.inputs={image:['data:image/png;base64,YQ=='],audio:['data:audio/mpeg;base64,Yg=='],audioURLs:['https://media.example/original.mp3']};
 const calls=[],api=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{calls.push(JSON.parse(init.body));return reply({task_id:'original-voice-video'});}});
 await api.validate(r);assert.equal((await api.submit(r)).receipt.id,'original-voice-video');
 assert.deepEqual(calls[0].content,[{type:'text',text:r.prompt},{type:'image_url',role:'reference_image',image_url:{url:r.inputs.image[0]}},{type:'audio_url',role:'reference_audio',audio_url:{url:r.inputs.audioURLs[0]}}]);
 assert.equal(calls[0].ratio,'16:9');assert.equal(calls[0].resolution,'768P');
 const f=cloud({'/api/v1/files/upload':body=>reply({url:body.file_prefix==='audio'?'https://media.example/design-original.mp3':'https://media.example/design-original.png'})});
 await f.driver.submit(r);
 assert.deepEqual(f.calls.filter(c=>c.path==='/api/v1/files/upload').map(c=>c.body),[{file_data:r.inputs.image[0],file_prefix:'image'},{file_data:r.inputs.audio[0],file_prefix:'audio'}]);
 assert.deepEqual(f.calls.at(-1).body.reference_audios,['https://media.example/design-original.mp3']);
 assert.deepEqual(f.calls.at(-1).body.reference_images,['https://media.example/design-original.png']);
 assert.equal(f.calls.at(-1).body.generate_audio,true);
 const callsBefore=f.calls.length;
 for(const changed of [{...r,model:'MiniMax-H3-Max'}, {...r,parameters:{...r.parameters,input_mode:'first_frame'}}])await assert.rejects(f.driver.submit(changed),{code:'subscription_reference_mode_not_adapted'});
 await assert.rejects(f.driver.submit({...r,inputs:{...r.inputs,audio:Array(4).fill(r.inputs.audio[0])}}),{code:'subscription_reference_limit_exceeded'});
 assert.equal(f.calls.length,callsBefore);
 delete r.inputs.audioURLs;await assert.rejects(api.validate(r),{code:'public_reference_required'});assert.equal(calls.length,1);
});

test('standard H3 quotes free audio and five images, charges excess images, and keeps unknown video facts unknown',t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-11-20T00:00:00Z'));
 const r=request();r.parameters.duration=10;r.inputs={image:Array(5).fill('image'),audio:['audio'],audioURLs:['https://media.example/original.mp3']};
 assert.deepEqual(officialQuote(r),{known:true,currency:'CNY',amount:5});
 r.inputs.image.push('sixth');assert.equal(officialQuote(r).amount,5.2);
 r.inputs.video=['video'];assert.deepEqual(officialQuote(r),{known:false});
 delete r.inputs.video;r.model='MiniMax-H3-Lite';assert.deepEqual(officialQuote(r),{known:false});
});

test('standard H3 sends ordered video references on the explicit official route',async()=>{
 const video=['https://media.example/reference-a.mp4','https://media.example/reference-b.mp4'];
 const r={...request(),channel:'api',parameters:{...request().parameters,input_mode:'reference'},inputs:{video,videoURLs:video}};
 const calls=[];
 const api=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return reply({task_id:'original-motion'});}});
 assert.equal((await api.submit(r)).receipt.id,'original-motion');
 assert.equal(new URL(calls[0].url).pathname,'/v2/video_generation');
 assert.equal(calls[0].body.model,'MiniMax-H3');
 assert.deepEqual(calls[0].body.content,[{type:'text',text:r.prompt},...video.map(url=>({type:'video_url',role:'reference_video',video_url:{url}}))]);
 await assert.rejects(api.validate({...r,inputs:{video}}),{code:'public_reference_required'});
 assert.deepEqual(officialQuote(r),{known:false});
 assert.equal(calls.length,1);
});

test('Design quotes and submits the same ordered H3 image, video and audio references',async()=>{
 const f=cloud({'/api/v1/files/upload':body=>reply({url:'https://media.example/uploaded-'+body.file_prefix})});
 const r=request();
 const video=['https://media.example/second.mp4','https://media.example/first.mp4'];
 r.channel='subscription';r.parameters.input_mode='reference';
 r.inputs={image:['data:image/png;base64,YQ=='],video,videoDurationMs:[4432,2120],audio:['data:audio/mpeg;base64,Yg==']};
 assert.equal((await f.driver.preflight(r)).available,true);
 const quote=f.calls.find(c=>c.path.endsWith('/calculate-cost'));
 assert.deepEqual(quote.body,{media_type:'video',model:'MiniMax-H3',quantity:1,resolution:'768P',duration:5,seconds:5,ref_count:1,image_count:1,has_reference_video:true,reference_video_durations_ms:[4432,2120]});
 assert.equal(f.calls.some(c=>c.path.endsWith('/generate')||c.path.endsWith('/upload')),false);
 const submitted=await f.driver.submit(r);
 const sent=f.calls.find(c=>c.path==='/api/v1/video/minimax-v3/generate').body;
 assert.deepEqual(sent.reference_images,['https://media.example/uploaded-image']);
 assert.deepEqual(sent.reference_audios,['https://media.example/uploaded-audio']);
 assert.deepEqual(sent.reference_videos,video);
 assert.deepEqual(sent.reference_video_durations_ms,[4432,2120]);
 assert.equal(sent.first_frame_image,undefined);
 assert.equal(sent.last_frame_image,undefined);
 assert.deepEqual(submitted.receipt.input,sent);
 assert.equal(f.calls.filter(c=>c.path.endsWith('/upload')).length,2);
});

test('Design rejects incompatible H3 video mode, missing timings and excess combined references before upstream effects',async()=>{
 const r=request(),f=cloud();
 r.parameters.input_mode='reference';
 const video='https://media.example/original.mp4',inputs={video:[video],videoDurationMs:[5000]};
 for(const bad of [
  {...r,model:'MiniMax-H3-Lite-auto',inputs},
  {...r,parameters:{...r.parameters,input_mode:'first_last_frame'},inputs},
  {...r,inputs:{video:[video]}},
  {...r,inputs:{video:[video],videoDurationMs:[5000,5000]}},
  {...r,inputs:{video:[video],videoDurationMs:[1999]}},
  {...r,inputs:{video:['not-a-url'],videoDurationMs:[5000]}},
  {...r,inputs:{video:[video,video],videoDurationMs:[10000,6000]}},
  {...r,inputs:{...inputs,audio:Array(3).fill('audio')}},
 ])await assert.rejects(f.driver.submit(bad),error=>error.code==='subscription_reference_mode_not_adapted'||error.code==='subscription_reference_video_unavailable'||error.code==='subscription_reference_limit_exceeded');
 assert.equal(f.calls.length,0);
});
function cloud(overrides={}){
 const calls=[];
 const fetcher=async(url,init)=>{
  const path=new URL(url).pathname,body=init.body===undefined?undefined:JSON.parse(init.body);calls.push({url,path,init,body});
  if(overrides[path])return overrides[path](body,init);
  if(path.endsWith('/models/config'))return reply({imageModels:[],videoModels:[{id:'MiniMax-H3',backend:'minimax_v3',params:{resolution:{options:['768P','2K']},duration:{options:['4','5','6']}}}],audioModels:[{id:'speech-2.8-hd',backend:'minimax_tts'},{id:'music-3.0',backend:'minimax_music'}]});
  if(path.endsWith('/balance'))return reply({total_credit:'90'});
  if(path.endsWith('/limits'))return reply({items:[{model:'MiniMax-H3',total_concurrency:5}]});
  if(path.endsWith('/usage'))return reply({items:[{model:'MiniMax-H3',used_concurrency:1,task_ids:['running']}]});
  if(path.endsWith('/calculate-cost'))return reply({estimated_credits:'40'});
  if(path.endsWith('/audio/voices'))return reply({voices:[{voice_id:'Friendly_Person'}],has_more:false});
  if(path.endsWith('/generate')||path==='/api/v2/audio/tts')return reply({task_id:'cloud-original'});
  if(path.endsWith('/tasks/cloud-original'))return reply({task_id:'cloud-original',status:'success',file_id:'file-original',audio_url:'https://media.example/original.wav'});
  if(path.endsWith('/files/file-original'))return reply({file:{download_url:'https://media.example/original.mp4'}});
  throw Error('Unexpected contract path '+path);
 };
 return {calls,fetcher,driver:subscriptionDriver({token:'synthetic-token',userID:'synthetic-user',fetcher})};
}
test('subscription quotes actual model, duration, all-credit balance and current capacity without generating',async()=>{
 const f=cloud(),quote=await f.driver.preflight(request());
 assert.deepEqual(quote,{available:true,bucket:'MiniMax-H3',balance:90,cost:40,limit:5,used:1});
 assert.ok(!f.calls.some(c=>c.path.endsWith('/generate')));
 const cost=f.calls.find(c=>c.path.endsWith('/calculate-cost'));assert.deepEqual(cost.body,{media_type:'video',model:'MiniMax-H3',quantity:1,resolution:'768P',duration:5});
 assert.equal(cost.init.headers.token,'synthetic-token');assert.equal(cost.init.headers.Authorization,'Bearer synthetic-token');
 assert.equal(new URL(cost.url).searchParams.get('version_code'),'4.0.24');
});
test('current directory absence and explicit audio format cannot silently become subscription capability',async()=>{
 const f=cloud(),image=request('MiniMax-H3-Image-auto');
 image.parameters={size:'auto'};
 assert.deepEqual(await f.driver.preflight(image),{available:false,reason:'subscription_model_unavailable'});
 const r=request('speech-2.8-hd-auto');r.parameters={voice_id:'Friendly_Person',format:'wav'};
 assert.equal((await f.driver.preflight(r)).reason,'subscription_speech_options_unsupported');
 assert.ok(!f.calls.some(c=>c.path.endsWith('/generate')));
});
test('Design validates the exact model parameters and distinguishes malformed provider metadata',async()=>{
 const catalog={videoModels:[
  {id:'MiniMax-H3',backend:'minimax_v3',params:{resolution:{options:['768P','2K']},duration:{options:['4','5']},aspect_ratio:{options:['16:9','adaptive']}}},
  {id:'MiniMax-H3-Max',backend:'minimax_v3',params:{resolution:{options:['480P','768P']},duration:{options:['5']},aspect_ratio:{options:['1:1']}}}
 ]};
 const f=cloud({'/api/v1/models/config':()=>reply(catalog)});
 assert.equal((await f.driver.preflight(request())).available,true);
 for(const [model,parameters,reason] of [
  ['MiniMax-H3-Max',{resolution:'2K'},'subscription_resolution_unsupported'],
  ['MiniMax-H3',{duration:6},'subscription_duration_unsupported'],
  ['MiniMax-H3',{ratio:'1:1'},'subscription_aspect_ratio_unsupported'],
  ['MiniMax-H3',{input_mode:'reference',reference_ratio:'3:2'},'subscription_aspect_ratio_unsupported'],
 ]){
  const r=request(model);Object.assign(r.parameters,parameters);
  assert.deepEqual(await f.driver.preflight(r),{available:false,reason});
 }
 catalog.videoModels[0].params.duration.options='4,5';
 await assert.rejects(f.driver.preflight(request()),{code:'subscription_catalog_options_invalid'});
 assert.equal(f.calls.filter(c=>c.path.endsWith('/calculate-cost')).length,1);
 assert.ok(!f.calls.some(c=>c.path.endsWith('/generate')));
});

test('native Design image auto ratio uses the upstream default without rejecting the catalog',async()=>{
 const model='MiniMax-H3-Image';
 const f=cloud({'/api/v1/models/config':()=>reply({imageModels:[
  {id:model,backend:'minimax_image',params:{resolution:{options:['1K','2K','4K']},aspect_ratio:{options:['1:1','16:9']}}},
 ]})});
 const r={...request(model+'-auto'),parameters:{size:'auto',aspect_ratio:'auto',area:'4K'}};
 assert.equal((await f.driver.preflight(r)).available,true);
 await f.driver.submit(r);
 const sent=f.calls.find(c=>c.path.endsWith('/generate')).body;
 assert.equal(sent.resolution,'4K');
 assert.equal(Object.hasOwn(sent,'aspect_ratio'),false);
 r.parameters.aspect_ratio='3:2';
 assert.deepEqual(await f.driver.preflight(r),{available:false,reason:'subscription_aspect_ratio_unsupported'});
});

test('official preflight errors preserve the confirmed reason without following another endpoint',async()=>{
 for(const [status,code,errorCode] of [
  [401,1004,'official_authentication_failed'],
  [200,1008,'official_insufficient_balance'],
  [429,1045,'official_concurrency_limited'],
  [400,2013,'official_invalid_parameters'],
 ]){
  let calls=0;
  const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{calls++;return reply({base_resp:{status_code:code}},status);}});
  assert.equal((await driver.submit(request())).errorCode,errorCode);
  assert.equal(calls,1);
 }
});

test('H3 typed authentication failures retain their diagnosis without retry',async()=>{
 let calls=0;
 const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{
  calls++;
  return reply({error:{code:1004,type:'authentication_error'}},401);
 }});
 assert.equal((await driver.submit(request())).errorCode,'official_authentication_failed');
 assert.equal(calls,1);
});

test('H3 retries a confirmed 429 once after Retry-After with the same command and retains its diagnostics',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout']});
 const calls=[];
 const driver=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{
  calls.push({url,submission: init.headers['X-Submission-Id'],body:init.body});
  if(calls.length===1)return Response.json({
   error:{type:'rate_limit_error',message:'rate limit, please retry later (1002)'},request_id:'fixture-rate-request',
  },{status:429,headers:{'Retry-After':'2','X-RateLimit-Limit':'300','X-RateLimit-Remaining':'0'}});
  return reply({task_id:'h3-accepted'});
 }});
 const pending=driver.submit(request());
 await new Promise(setImmediate);
 t.mock.timers.tick(1999);
 await new Promise(setImmediate);
 assert.equal(calls.length,1);
 t.mock.timers.tick(1);
 const out=await pending;
 assert.deepEqual(calls,[calls[0],calls[0]]);
 assert.equal(calls[0].submission,'original');
 assert.equal(out.receipt.id,'h3-accepted');
 assert.deepEqual(out.receipt.initialRateLimit,{status:429,code:1002,type:'rate_limit_error',requestId:'fixture-rate-request',retryAfterMs:2000,rateLimit:300,rateRemaining:0,channelRequestsLastMinute:1});
});

test('H3 retains an unknown outcome when the one allowed retry loses its response',async()=>{
 let attempts=0;
 const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{
  attempts++;
  if(attempts===1)return Response.json({error:{type:'rate_limit_error'},request_id:'first-rate-response'},{status:429,headers:{'Retry-After':'0'}});
  throw new TypeError('synthetic interrupted response');
 }});
 await assert.rejects(driver.submit(request()),{
  code:'submission_unconfirmed',
  rateLimit:{status:429,code:undefined,type:'rate_limit_error',requestId:'first-rate-response',retryAfterMs:0,channelRequestsLastMinute:1},
 });
 assert.equal(attempts,2);
});

test('H3 distinguishes plan usage and concurrency refusals from an unclassified 429 without resubmitting',async()=>{
 for(const [data,reason,code] of [
  [{error:{type:'rate_limit_error',message:'too many concurrent tasks (1045)'}},'official_concurrency_limited',1045],
  [{error:{type:'rate_limit_error',message:'usage limit exceeded (2056)'},request_id:'fixture-plan-limit'},'official_plan_usage_limit',2056],
  [{},'official_rate_limited',undefined],
 ]){
  let attempts=0;
  const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{attempts++;return reply(data,429);}});
  const out=await driver.submit(request());
  assert.equal(out.submission,'not_submitted');
  assert.equal(out.errorCode,reason);
  assert.equal(out.receipt.code,code);
  assert.equal(attempts,1);
 }
});

test('H3 creation and status share a 300-request rolling window',async t=>{
 t.mock.timers.enable({apis:['Date']});
 let requests=0;
 const driver=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{
  requests++;
  return init.method==='POST'?reply({task_id:'h3-running'}):reply({task:{id:'h3-running',status:'running'}});
 }});
 const input=request(),{receipt}=await driver.submit(input);
 for(let i=0;i<299;i++)assert.equal((await driver.observe(receipt,input)).state,'running');
 await assert.rejects(driver.observe(receipt,input),{code:'official_rate_limited'});
 assert.equal(requests,300);
 t.mock.timers.tick(60_000);
 assert.equal((await driver.observe(receipt,input)).state,'running');
 assert.equal(requests,301);
});

test('malformed, fractional and unsafe credit strings stop before submission',async()=>{
 for(const value of ['1.5','-1','9007199254740993','',null]){
  const f=cloud({'/api/v1/credit/balance':()=>reply({total_credit:value})});
  await assert.rejects(f.driver.preflight(request()),{code:'subscription_quote_unknown'});
  assert.ok(!f.calls.some(c=>c.path.endsWith('/generate')));
 }
});

test('missing quota envelopes or video limits cannot be mistaken for available capacity',async()=>{
 for(const overrides of [
  {'/api/v1/models/concurrency/limits':()=>reply({})},
  {'/api/v1/models/concurrency/usage':()=>reply({})},
  {'/api/v1/models/concurrency/limits':()=>reply({items:[]})},
  {'/api/v1/models/concurrency/usage':()=>reply({items:[]})},
 ]){
  const f=cloud(overrides);await assert.rejects(f.driver.preflight(request()),{code:'subscription_capacity_unknown'});
  assert.ok(!f.calls.some(c=>c.path.endsWith('/generate')));
 }
});
test('speech uses a cloud-declared voice and prices its actual character count',async()=>{
 const f=cloud({'/api/v1/models/config':()=>reply({audioModels:[{id:'speech-2.8-hd',backend:'minimax_tts',params:{voice_id:{options:['Friendly_Person']}}}]})});
 const r=request('speech-2.8-hd-auto');r.parameters={voice_id:'Friendly_Person',speed:1};
 const quote=await f.driver.preflight(r);assert.equal(quote.available,true);
 assert.equal(f.calls.find(c=>c.path.endsWith('/calculate-cost')).body.char_count,r.prompt.length);
 assert.ok(!f.calls.some(c=>c.path.endsWith('/audio/voices')||c.path.endsWith('/tts')));
});
test('subscription maps frame uploads, submits once with original identity and only reads original ticket',async()=>{
 const f=cloud({'/api/v1/files/upload':body=>{assert.equal(body.file_prefix,'image');assert.equal(body.file_data,'data:image/png;base64,YQ==');return reply({url:'https://media.example/input.png'});}});
 const r=request();r.parameters.input_mode='first_frame';r.inputs.image=['data:image/png;base64,YQ=='];
 const submitted=await f.driver.submit(r);assert.equal(submitted.receipt.id,'cloud-original');
 const submit=f.calls.find(c=>c.path.endsWith('/generate'));assert.equal(submit.body.first_frame_image,'https://media.example/input.png');assert.equal(submit.body.prompt,'original prompt');assert.equal(submit.init.headers['X-Submission-Id'],'original');
 const before=f.calls.length,out=await f.driver.observe(submitted.receipt,r);assert.equal(out.media[0].url,'https://media.example/original.mp4');assert.ok(f.calls.slice(before).every(c=>c.init.method==='GET'));
});
for(const [name,data,status,expected]of [
 ['credits',{base_resp:{status_code:1008}},400,'insufficient_balance'],
 ['concurrency',{error_code:'concurrency_limit'},429,'concurrency_limit'],
 ['documented task concurrency',{base_resp:{status_code:1045}},429,'concurrency_limit'],
 ['generic RPM limit',{base_resp:{status_code:1002}},429,null],
 ['authentication conflict',{base_resp:{status_code:1008}},401,null],
 ['accepted conflict',{task_id:'cloud-original',base_resp:{status_code:1008}},200,null],
 ['bare rate limit',{},429,null],['transient',{base_resp:{status_code:1008}},503,null],
])test('only explicit unaccepted '+name+' is eligible for fallback',async()=>{
 const f=cloud({'/api/v1/video/minimax-v3/generate':()=>reply(data,status)});
 if(expected){const out=await f.driver.submit(request());assert.equal(out.submission,'not_submitted');assert.equal(out.errorCode,expected);}
 else if(['bare rate limit','generic RPM limit','authentication conflict'].includes(name)){
  const out=await f.driver.submit(request());assert.equal(out.observation.state,'failed');assert.equal(out.receipt.status,status);assert.notEqual(out.submission,'not_submitted');
 }else if(name==='accepted conflict')assert.equal((await f.driver.submit(request())).receipt.id,'cloud-original');
 else await assert.rejects(f.driver.submit(request()));
 assert.equal(f.calls.filter(c=>c.path.endsWith('/generate')).length,1);
});

for(const transport of ['api','subscription'])test(transport+' preserves an accepted task despite a conflicting quota envelope',async()=>{
 const r=request(),fetcher=async(url,init)=>init.method==='POST'
  ?reply({task_id:'accepted-original',base_resp:{status_code:1008}},429)
  :reply(transport==='api'?{task:{id:'accepted-original',model:'MiniMax-H3',status:'running'}}:{task_id:'accepted-original',status:'running'});
 const driver=transport==='api'?officialDriver({videoKey:'synthetic',fetcher}):subscriptionDriver({token:'synthetic',userID:'user',fetcher});
 const submitted=await driver.submit(r);
 assert.notEqual(submitted.submission,'not_submitted');assert.equal(submitted.receipt.id,'accepted-original');
 assert.equal((await driver.observe(submitted.receipt,r)).state,'running');
});

test('official private voices survive unrelated video key changes but cannot cross audio keys',async()=>{
 const initial=officialDriver({imageAudioKey:'audio-a',videoKey:'video-a',fetcher:async()=>reply({voice_id:'private',trial_audio:'52494646'})});
 const source=await initial.submit({...request('voice-design'),channel:'api',parameters:{preview_text:'synthetic'}});
 const bound={...request('speech-2.8-hd'),channel:'api',voices:[source.observation.media[0].voice]};
 assert.equal(officialDriver({imageAudioKey:'audio-a',videoKey:'video-b'}).supports(bound),true);
 assert.equal(officialDriver({imageAudioKey:'audio-b',videoKey:'video-a'}).supports(bound),false);
});

test('a synchronous provider failure retains its original response identity without a fallback grant',async()=>{
 const f=cloud({'/api/v1/video/minimax-v3/generate':()=>reply({base_resp:{status_code:2013,status_msg:'synthetic provider rejection'}})});
 const out=await f.driver.submit(request());
 assert.equal(out.observation.state,'failed');assert.equal(out.receipt.code,2013);assert.equal(out.receipt.input.aigc_watermark,false);
 assert.match(out.receipt.responseDigest,/^[a-f0-9]{64}$/);assert.notEqual(out.submission,'not_submitted');
});
test('official splits image/audio and video keys and preserves original speech format settings',async()=>{
 const calls=[];const driver=officialDriver({imageAudioKey:'synthetic-audio-key',videoKey:'synthetic-video-key',fetcher:async(url,init)=>{calls.push({url,init,body:JSON.parse(init.body??'{}')});if(url.endsWith('/video_generation'))return reply({task_id:'official-original'});return reply({base_resp:{status_code:0},data:{audio:'52494646'}});}});
 await driver.submit(request());
 const speech=request('speech-2.8-hd');speech.channel='api';speech.parameters={voice_id:'saved',format:'wav',channel:2,sample_rate:24000,speed:1,vol:1,pitch:0,text_normalization:'basic'};
 const out=await driver.submit(speech);
 assert.equal(calls[0].init.headers.Authorization,'Bearer synthetic-video-key');assert.equal(calls[1].init.headers.Authorization,'Bearer synthetic-audio-key');
 assert.deepEqual(calls[1].body.audio_setting,{format:'wav',sample_rate:24000,channel:2});assert.equal(out.observation.media[0].data,'UklGRg==');
});
test('private voice identity cannot cross account or transport and an ID is never uploaded as audio',async()=>{
 const f=cloud(),r=request('speech-2.8-hd-auto');r.parameters={voice_id:'Friendly_Person'};r.voices=[{provider:'minimax',id:'private',channel:'api',account:'other',compatibleModels:['speech-2.8-hd']}];
 assert.equal((await f.driver.preflight(r)).reason,'voice_scope_incompatible');assert.deepEqual(f.calls,[]);
 const official=officialDriver({imageAudioKey:'synthetic'});assert.equal(official.supports({...r,voices:[{...r.voices[0],channel:'subscription'}]}),false);
});
test('speech fallback confirms the exact voice ID in the official account before any paid call',async()=>{
 const calls=[],driver=officialDriver({imageAudioKey:'synthetic',fetcher:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return reply({system_voice:[{voice_id:'api-voice'}]});}});
 const r=request('speech-2.8-hd-auto');r.parameters={voice_id:'subscription-only'};
 await assert.rejects(driver.validate(r),{code:'official_voice_unavailable'});
 r.parameters.voice_id='api-voice';await driver.validate(r);
 assert.ok(calls.every(c=>c.url.endsWith('/v1/get_voice')&&c.body.voice_type==='all'));
});

test('all media kinds send watermark=false by default on both paid transports',async()=>{
 for(const model of ['MiniMax-H3','MiniMax-H3-Image','speech-2.8-hd','music-3.0','voice-design']){
  const r=request(model);delete r.parameters.aigc_watermark;
  r.parameters={...r.parameters,size:'auto',is_instrumental:true,preview_text:'测试。'};
  const calls=[],api=officialDriver({imageAudioKey:'synthetic',videoKey:'synthetic',fetcher:async(url,init)=>{
   calls.push(JSON.parse(init.body));return reply({task_id:'original',voice_id:'designed',trial_audio:'52494646',data:model.includes('Image')?[{url:'https://media.example/image.png'}]:{audio:'52494646'}});
  }});
  await api.submit(r);assert.equal(calls[0].aigc_watermark,false,model+' api');
  const f=cloud(Object.fromEntries(['/api/v2/image/minimax/generate','/api/v2/audio/music/minimax','/api/v2/audio/voice_design'].map(path=>[path,()=>reply({task_id:'cloud-original'})])));
  await f.driver.submit(r);
  assert.equal(f.calls.at(-1).body.aigc_watermark,false,model+' subscription');
 }
});

test('regeneration uses the documented endpoint, H3 remote identity and no watermark',async()=>{
 const calls=[],driver=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{calls.push({url,body:init.body&&JSON.parse(init.body)});return reply(init.method==='POST'?{task_id:'regen-original'}:{task:{id:'regen-original',model:'MiniMax-H3',task_type:'regeneration',status:'succeeded',content:{url:'https://media.example/2k.mp4'}}});}});
 const r={...request('MiniMax-H3-Regeneration'),regeneration:{source_task_id:'draft-original'}};
 const submitted=await driver.submit(r);await driver.observe(submitted.receipt,r);
 assert.ok(calls[0].url.endsWith('/v2/video_regeneration'));
 assert.deepEqual(calls[0].body,{model:'MiniMax-H3',source_task_id:'draft-original',resolution:'2K',aigc_watermark:false});
 assert.ok(calls[1].url.endsWith('/v2/query/video_generation/regen-original'));
});

test('standard H3 draft uses the exact prompt, audio and no Max-only expansion option',async()=>{
 const r=request();r.parameters.regeneration_draft=true;
 const f=cloud();await f.driver.submit(r);
 assert.equal(f.calls.at(-1).body.generate_audio,true);assert.equal(f.calls.at(-1).body.prompt_expansion_mode,undefined);assert.equal(f.calls.at(-1).body.prompt,r.prompt);
 let body;const api=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{body=JSON.parse(init.body);return reply({task_id:'draft'});}});
 await api.submit(r);assert.equal(body.extra,undefined);assert.equal(body.regeneration_draft,undefined);assert.deepEqual(body.content,[{type:'text',text:r.prompt}]);
});

test('a host-verified original private voice works before public catalog propagation',async()=>{
 const f=cloud({'/api/v1/audio/voices':()=>reply({voices:[],has_more:false})}),r=request('speech-2.8-hd-auto');r.parameters={};
 r.voices=[{id:'new-private',channel:'subscription',account:f.driver.identity,provider:'minimax'}];
 r.knownVoiceIDs=['new-private'];
 assert.equal((await f.driver.preflight(r)).reason,'subscription_voice_unavailable');
 assert.equal((await f.driver.preflight(r,{knownVoiceIDs:['new-private']})).available,true);
 r.voices[0].account='other';assert.equal((await f.driver.preflight(r,{knownVoiceIDs:['new-private']})).available,false);
});

test('expired official rates remain unknown',t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-12-15T00:00:00+08:00'));
 assert.deepEqual(officialQuote(request()),{known:false});
});

test('legacy H3 does not replay once its rate wait overshoots the deadline',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout']});
 let calls=0;
 const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{
  calls++;
  return Response.json({base_resp:{status_code:1002}},{status:429,headers:{'Retry-After':'2'}});
 }});
 const pending=driver.submit(request());
 await new Promise(setImmediate);
 t.mock.timers.tick(61000);
 assert.equal((await pending).errorCode,'official_rate_limited');
 assert.equal(calls,1);
});

test('legacy H3 does not replay ambiguous or contradictory rate errors',async()=>{
 for(const [status,data] of [
  [200,{error:{message:'request interrupted (1002)'}}],
  [429,{error:{message:'request interrupted (1002)'}}],
  [429,{error:{type:'rate_limit_error',status_code:1008}}],
  [429,{base_resp:{status_code:1002},error:{type:'authentication_error'}}],
  [429,{base_resp:{status_code:1002},error:'possible receipt'}],
  [429,{error_code:2056,error:{type:'rate_limit_error',message:'slow down (1002)'}}],
  [429,{base_resp:{status_code:1002},error:{message:'plan exhausted (2056)'}}],
 ]){
  let calls=0;
  const driver=officialDriver({videoKey:'synthetic',fetcher:async()=>{
   calls++;
   return Response.json(data,{status,headers:{'Retry-After':'0'}});
  }});
  await assert.rejects(driver.submit(request()),{code:'submission_unconfirmed'});
  assert.equal(calls,1);
 }
});
