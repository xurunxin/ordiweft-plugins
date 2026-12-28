import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {Channel} from './channel.mjs';
import {startServer} from './server.mjs';
import {advertisement,hash,canonical} from './contract.mjs';
import {officialDriver,subscriptionDriver} from './drivers.mjs';

const request=id=>({jobId:id,actor:'a'.repeat(64),model:'MiniMax-H3-auto',prompt:'synthetic',count:1,channel:'auto',parameters:{input_mode:'text',resolution:'768P',duration:5,ratio:'16:9'},inputs:{image:[],video:[],audio:[]}});

test('restart compacts legacy media and recovers original receipts under a small heap',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-replay-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const legacyPath=path.join(root,'journal.sqlite'),legacy=new DatabaseSync(legacyPath);
 try{
  legacy.exec('CREATE TABLE observations(job TEXT,sequence INTEGER,body TEXT,digest TEXT,PRIMARY KEY(job,sequence)); BEGIN');
  const insert=legacy.prepare('INSERT INTO observations VALUES(?,?,?,?)');
  for(let index=0;index<80;index++){
   const source={...request('legacy-'+index),channel:'api',inputs:{image:['data:image/png;base64,'+'x'.repeat(1024*1024)]}};
   const first=canonical({id:source.jobId,version:1,sequence:1,previous:null,request:source,digest:hash(canonical(source)),state:'prepared',submission:'not_submitted'});
   const second=canonical({id:source.jobId,version:1,sequence:2,previous:hash(first),digest:hash(canonical(source)),state:index===79?'running':'done',submission:'accepted',route:'api',account:'fixture-account',receipt:{id:'original-'+index,kind:'video',input:{content:source.inputs.image}},metadata:{index}});
   insert.run(source.jobId,1,first,hash(first));insert.run(source.jobId,2,second,hash(second));
  }
  legacy.exec('COMMIT');
 }finally{legacy.close();}
 const moduleURL=new URL('./channel.mjs',import.meta.url).href;
 const replay=`import {Channel} from ${JSON.stringify(moduleURL)};
 const api={identity:'fixture-account',submit(){throw Error('Unexpected submission');},observe(receipt){
  if(receipt.id!=='original-79')throw Error('Wrong original receipt');
  return {state:'done',media:[{kind:'video',url:'https://media.example/recovered.mp4'}]};
 }};
 const channel=await Channel.open({root:process.argv[1],drivers:{api}});
 try{
  const historical=await channel.observe('legacy-78');
  const final=await channel.observe('legacy-79');
  if(historical.metadata.index!==78||final.media[0]?.url!=='https://media.example/recovered.mp4')throw Error('Incomplete journal recovery');
 }finally{await channel.close();}`;
 await promisify(execFile)(process.execPath,['--max-old-space-size=48','--input-type=module','-e',replay,root],{timeout:30000});
 assert.ok((await fs.stat(legacyPath)).size>48<<20);
 assert.ok((await fs.stat(path.join(root,'journal-compact.sqlite'))).size<256<<10);
});

test('Design HTTP 451 exposes the rejection after restart without fallback or another generation',async t=>{
 const f=await fixture(t,{autoApiFallback:true}),r=request('design-restriction');
 let posts=0;
 const sub=subscriptionDriver({token:'fixture-token',userID:'fixture-user',fetcher:async(url,init)=>{
  assert.equal(new URL(url).pathname,'/api/v1/video/minimax-v3/generate');
  assert.equal(init.method,'POST');
  posts++;
  return Response.json({error:{code:1008,message:'private upstream detail'},request_id:'fixture-upstream-request'},{status:451});
 }});
 f.drivers.subscription.submit=sub.submit.bind(sub);
 const check=out=>{
  assert.equal(out.state,'failed');
  assert.equal(out.submission,'unknown');
  assert.equal(out.errorCode,'subscription_provider_http_451');
  assert.deepEqual(out.media,[]);
  assert.doesNotMatch(JSON.stringify(out),/fixture-upstream-request|private upstream detail/);
 };
 await f.channel.submit(r);
 check(await f.channel.observe(r.jobId));
 const snapshots=f.channel.db.prepare('SELECT body FROM observations WHERE job=?').all(r.jobId).map(row=>JSON.parse(row.body));
 assert.equal(snapshots.find(row=>row.receipt?.status===451)?.receipt?.requestId,'fixture-upstream-request');
 await f.restart();
 check(await f.channel.submit(r));
 check(await f.channel.observe(r.jobId));
 assert.equal(posts,1);
 assert.deepEqual(f.calls,[]);
});

test('legacy Design 451 journals project the denial without rewriting the recorded submission',async t=>{
 const f=await fixture(t,{submit:()=>({receipt:{status:451,kind:'video'},observation:{state:'failed',errorCode:'subscription_provider_rejected'}})});
 const r=request('legacy-restriction');
 await f.channel.submit(r);
 await f.channel.observe(r.jobId);
 const select=f.channel.db.prepare('SELECT body,digest FROM observations WHERE job=? ORDER BY sequence');
 const original=select.all(r.jobId);
 assert.equal(JSON.parse(original.at(-1).body).submission,'accepted');
 await f.restart();
 const out=await f.channel.observe(r.jobId);
 assert.equal(out.errorCode,'subscription_provider_http_451');
 assert.equal(out.submission,'unknown');
 assert.deepEqual(f.channel.db.prepare('SELECT body,digest FROM observations WHERE job=? ORDER BY sequence').all(r.jobId),original);
});

test('task ID regeneration keeps the original official account and never falls back to Design',async t=>{
 const f=await fixture(t,{autoApiFallback:true});
 f.drivers.api.regenerationSource='task_id';
 const draft={...request('api-draft'),channel:'api'};
 draft.parameters.regeneration_draft=true;
 await f.channel.submit(draft);await f.channel.observe(draft.jobId);
 const final={jobId:'api-final',sourceJob:draft.jobId,model:'MiniMax-H3-Regeneration',actor:draft.actor,prompt:'',parameters:{},inputs:{}};
 const calls=[];
 f.drivers.api.submit=async r=>{calls.push(r.regeneration);return {receipt:{id:'final-ticket'}};};
 await f.channel.submit(final);await f.channel.observe(final.jobId);
 await f.restart();await f.channel.submit(final);
 f.drivers.api.identity='different';
 const rejected=await f.channel.submit({...final,jobId:'api-final-other'});
 assert.equal(rejected.errorCode,'original_account_unavailable');
 assert.equal(rejected.submission,'not_submitted');
 assert.deepEqual(calls,[{source_task_id:'api-original'}]);
 assert.equal(f.calls.some(call=>call.startsWith('subscription:')),false);
});

test('regeneration reconstructs all original subscription references and submits once',async t=>{
 const f=await fixture(t),source=request('draft');source.parameters.regeneration_draft=true;
 f.drivers.subscription.submit=async()=>({receipt:{id:'source-ticket',input:{
  prompt:'exact original',reference_images:['https://media.example/ref.png'],
  reference_videos:['https://media.example/reference.mp4'], reference_audios:['https://media.example/reference.wav'],
 }}});
 await f.channel.submit(source);await f.channel.observe('draft');
 let sent;
 f.drivers.api.submit=async r=>{f.calls.push('regenerate');sent=r;return {receipt:{id:'regen-ticket'}};};
 const r={jobId:'regeneration',actor:source.actor,model:'MiniMax-H3-Regeneration',sourceJob:'draft',prompt:'',parameters:{},inputs:{}};
 await f.channel.submit(r);await f.channel.observe(r.jobId);
 assert.equal(sent.channel,'api');assert.deepEqual(sent.regeneration.content,[
  {type:'text',text:'exact original'},
  {type:'image_url',role:'reference_image',image_url:{url:'https://media.example/ref.png'}},
  {type:'video_url',role:'reference_video',video_url:{url:'https://media.example/reference.mp4'}},
  {type:'audio_url',role:'reference_audio',audio_url:{url:'https://media.example/reference.wav'}},
  {type:'video_url',role:'base_video',video_url:{url:'https://media.example/original.mp4'}},
 ]);
 await f.restart();await f.channel.submit(r);assert.equal(f.calls.filter(x=>x==='regenerate').length,1);
 for(const [id,patch]of [['cross-user',{actor:'b'.repeat(64)}],['changed-prompt',{prompt:'new'}],['changed-parameters',{parameters:{resolution:'2K'}}]]){
  const out=await f.channel.submit({...r,...patch,jobId:id});assert.equal(out.submission,'not_submitted');assert.equal(out.state,'rejected');
 }
 f.drivers.subscription.identity='changed';
 assert.equal((await f.channel.submit({...r,jobId:'changed-account'})).errorCode,'original_account_unavailable');
 assert.equal(f.calls.filter(x=>x==='regenerate').length,1);
});
async function fixture(t,options={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-channel-'));
 const calls=[];
 const drivers={api:{identity:'official-account',supports:()=>true,validate(){},async submit(r){calls.push('api:'+r.jobId);return {receipt:{id:'api-original'}};},async observe(){calls.push('api-query');return {state:'done',media:[{kind:'video',url:'https://media.example/original.mp4'}]};}},subscription:{identity:'subscription-account',supports:()=>true,validate(){},async preflight(){return {available:true,bucket:'H3',balance:100,cost:40,limit:5,used:0,...options.quote};},async submit(r){calls.push('subscription:'+r.jobId);if(options.submit)return options.submit(r);return {receipt:{id:'subscription-original'}};},async observe(){calls.push('subscription-query');return {state:'done',media:[{kind:'video',url:'https://media.example/original.mp4'}]};}}};
 let channel=await Channel.open({root,drivers});
 if(options.autoApiFallback)await channel.subscriptionSettings.update({revision:1,concurrency:3,autoApiFallback:true});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 return {root,drivers,calls,get channel(){return channel;},async restart(){await channel.close();channel=await Channel.open({root,drivers});return channel;}};
}

test('failed H3 status survives restart with no raw error, signed link or repeat provider call',async t=>{
 const f=await fixture(t),token='t'.repeat(32),input={...request('failed-reference'),channel:'api'};
 let calls=0;
 f.drivers.api=officialDriver({videoKey:'synthetic',fetcher:async(_,init)=>{
  calls++;
  if(init.method==='POST')return Response.json({task_id:'original-h3'});
  return Response.json({task:{id:'original-h3',status:'failed',error:{code:'2013',message:'content[3].audio_url: media not accessible (HTTP 401). https://cdn.example/?token=private-test'}}});
 }});
 await f.channel.submit(input);
 const failed=await f.channel.observe(input.jobId);
 assert.equal(failed.state,'failed');
 const channel=await f.restart();
 const service=await startServer({channel,token});
 t.after(()=>new Promise(resolve=>service.server.close(resolve)));
 const headers={Authorization:'Bearer '+token,'X-Ordiweft-Job':input.jobId,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile};
 const status=await (await fetch(service.url+'/v1/status/'+input.jobId,{headers})).json();
 assert.deepEqual(status,{id:input.jobId,state:'failed',route:'api',errorCode:'original_task_failed',submission:'accepted',metadata:{failure:{providerCode:'2013',referenceKind:'audio',httpStatus:401,contentIndex:3}}});
 assert.equal(calls,2);
 for(const row of channel.db.prepare('SELECT body FROM observations WHERE job=?').all(input.jobId))assert.doesNotMatch(row.body,/private-test|media not accessible/);
});

test('official H3 limits active polling and serves completed status without a provider request after restart',async t=>{
 const f=await fixture(t);
 t.mock.timers.enable({apis:['Date']});
 let queries=0;
 f.drivers.api=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{
  if(init.method==='POST')return Response.json({task_id:'h3-original'});
  queries++;
  const status=queries===1?'running':'succeeded';
  return Response.json({task:{id:'h3-original',status,content:{url:'https://example.net/original.mp4'}}});
 }});
 const input={...request('h3-polling'),channel:'api'};
 await f.channel.submit(input);
 assert.equal((await f.channel.observe(input.jobId)).state,'running');
 t.mock.timers.tick(9999);
 assert.equal((await f.channel.observe(input.jobId)).state,'running');
 assert.equal(queries,1);
 t.mock.timers.tick(1);
 assert.equal((await f.channel.observe(input.jobId)).state,'done');
 await f.restart();
 t.mock.timers.tick(60_000);
 assert.equal((await f.channel.observe(input.jobId)).state,'done');
 assert.equal(queries,2);
});

test('official H3 fills 30 video slots and admits the next job when a slot is released',async t=>{
 const f=await fixture(t);
 const inputs=Array.from({length:31},(_,n)=>({...request('official-video-'+n),channel:'api'}));
 const results=await Promise.all(inputs.map(input=>f.channel.submit(input)));
 assert.equal(results.filter(out=>out.state==='dispatching').length,30);
 assert.equal(results[30].errorCode,'api_capacity');
 assert.equal(results[30].submission,'not_submitted');
 assert.equal(f.calls.length,30);
 assert.equal((await f.channel.observe(inputs[0].jobId)).state,'done');
 const next=await f.channel.submit({...inputs[30],jobId:'official-video-later'});
 assert.equal(next.state,'dispatching');
 assert.equal(f.calls.length,32);
});

test('official concurrency and subscription admission are independent and survive restart',async t=>{
 const f=await fixture(t,{autoApiFallback:true});
 await f.channel.subscriptionSettings.update({revision:2,concurrency:1,apiConcurrency:1});
 let unblock,entered;
 const gate=new Promise(resolve=>{unblock=resolve;});
 const waiting=new Promise(resolve=>{entered=resolve;});
 const preflight=f.drivers.subscription.preflight;
 f.drivers.subscription.preflight=async()=>{
  entered();await gate;return preflight();
 };
 const subscription=f.channel.submit(request('pending-design-preflight'));
 await waiting;
 try{
  const results=await Promise.all(['official-1','official-2'].map(jobId=>f.channel.submit({...request(jobId),channel:'api'})));
  assert.equal(results.filter(r=>r.state==='dispatching').length,1);
  assert.equal(results.find(r=>r.state==='rejected').errorCode,'api_capacity');
  assert.equal(f.channel.apiActive(),1);
 }finally{unblock();}
 const started=await subscription;
 assert.equal(started.route,'subscription');
 const blocked=await f.channel.submit(request('full-fallback'));
 assert.equal(blocked.errorCode,'api_capacity');
 assert.equal(blocked.submission,'not_submitted');
 await f.restart();
 assert.equal(f.channel.subscriptionSettings.get().apiConcurrency,1);
 const original=f.calls.find(x=>x.startsWith('api:')).split(':')[1];
 assert.equal((await f.channel.observe(original)).state,'done');
 assert.equal(f.channel.apiActive(),0);
 assert.equal((await f.channel.submit({...request('new-official'),channel:'api'})).route,'api');
 assert.equal(f.calls.filter(x=>x.startsWith('api:')).length,2);
});

test('omitted channel quotes and submits Design first while explicit API remains explicit',async t=>{
 const f=await fixture(t),r=request('default-design');delete r.channel;
 f.drivers.api.quote=()=>({known:true,currency:'CNY',amount:3});
 assert.equal((await f.channel.quote(r)).route,'subscription');
 await f.channel.submit(r);assert.equal((await f.channel.observe(r.jobId)).route,'subscription');
 const explicit={...r,jobId:'explicit-api',channel:'api'};
 assert.equal((await f.channel.quote(explicit)).route,'api');
 await f.channel.submit(explicit);assert.equal((await f.channel.observe(explicit.jobId)).route,'api');
 assert.deepEqual(f.calls.filter(c=>c.includes(':')),['subscription:default-design','api:explicit-api']);
});

test('restart keeps the original API receipt when validation is still in flight',async t=>{
 const f=await fixture(t);
 const requestToResume={...request('api-before-restart'),channel:'api'};
 const entered=Promise.withResolvers(),resume=Promise.withResolvers();
 f.drivers.api.validate=async()=>{entered.resolve();await resume.promise;};
 const submission=f.channel.submit(requestToResume);
 await entered.promise;
 const restart=f.restart();
 // Let a shutdown with no unfinished work finish closing the original ledger.
 await new Promise(setImmediate);
 resume.resolve();
 await Promise.all([submission,restart]);
 assert.equal((await f.channel.observe(requestToResume.jobId)).state,'done');
 assert.equal((await f.channel.submit(requestToResume)).state,'done');
 assert.equal(f.calls.filter(call=>call==='api:'+requestToResume.jobId).length,1);
});

test('a video receipt remains queryable after only the unrelated audio key changes',async t=>{
 const f=await fixture(t);let submissions=0;
 const fetcher=async(url,init)=>new Response(JSON.stringify(init.method==='POST'?(submissions++,{task_id:'original-video'}):{task:{id:'original-video',model:'MiniMax-H3',status:'running'}}));
 f.drivers.api=officialDriver({imageAudioKey:'audio-a',videoKey:'video-a',fetcher});
 const r={...request('key-rotation'),channel:'api'};
 await f.channel.submit(r);await f.channel.observe(r.jobId);
 f.drivers.api=officialDriver({imageAudioKey:'audio-b',videoKey:'video-a',fetcher});
 await f.restart();assert.equal((await f.channel.observe(r.jobId)).state,'running');
 f.drivers.api=officialDriver({imageAudioKey:'audio-b',videoKey:'video-b',fetcher});
 await f.restart();await assert.rejects(f.channel.observe(r.jobId),{code:'original_account_unavailable'});
 assert.equal(submissions,1);
});

test('legacy complete snapshots and compound account fingerprints remain readable without resubmission',async t=>{
 const f=await fixture(t),r={...request('legacy-journal'),channel:'api'};let reads=0;
 f.drivers.api=officialDriver({imageAudioKey:'audio',videoKey:'video',fetcher:async(url,init)=>{
  assert.equal(init.method,'GET');reads++;
  return new Response(JSON.stringify({task:{id:'legacy-ticket',model:'MiniMax-H3',status:'running'}}));
 }});
 const original={version:1,id:r.jobId,sequence:1,previous:null,digest:hash(canonical(r)),request:r,state:'dispatching',route:'api',account:f.drivers.api.identity,submission:'unknown'};
 const first=canonical(original),firstHash=hash(first);
 const second=canonical({...original,sequence:2,previous:firstHash,state:'running',submission:'accepted',receipt:{id:'legacy-ticket',kind:'video'}});
 const insert=f.channel.db.prepare('INSERT INTO observations(job,sequence,body,digest) VALUES(?,?,?,?)');
 insert.run(r.jobId,1,first,firstHash);insert.run(r.jobId,2,second,hash(second));
 await f.restart();assert.equal((await f.channel.observe(r.jobId)).state,'running');
 await f.channel.submit(r);assert.equal(reads,1);
});

test('an unconfirmed official fallback clears the rejected subscription receipt across restart',async t=>{
 const f=await fixture(t,{autoApiFallback:true,submit:()=>({submission:'not_submitted',receipt:{status:400,code:1008},errorCode:'insufficient_balance'})});
 f.drivers.api.submit=async()=>{f.calls.push('api-unconfirmed');return {};};
 await f.channel.submit(request('fallback-unknown'));assert.equal((await f.channel.observe('fallback-unknown')).state,'unknown');
 await f.restart();await f.channel.submit(request('fallback-unknown'));await f.channel.observe('fallback-unknown');
 assert.equal(f.channel.records.get('fallback-unknown').receipt,null);
 assert.deepEqual(f.calls,['subscription:fallback-unknown','api-unconfirmed']);
});

test('polling keeps media out of task history while a draft can still regenerate after restart',async t=>{
 const f=await fixture(t),text='original-reference-'.repeat(8192);let queries=0,sent;
 f.drivers.api.submit=async r=>{sent=r;return {receipt:{id:'original-'+r.jobId,kind:'video',input:{content:[{type:'text',text}]}}};};
 f.drivers.api.observe=async()=>++queries<3?{state:'running'}:{state:'done',media:[{kind:'video',url:'https://media.example/original.mp4'}]};
 const r={...request('large-draft'),channel:'api'};r.parameters.regeneration_draft=true;
 await f.channel.submit(r);await f.channel.observe(r.jobId);await f.channel.observe(r.jobId);
 const journalBytes=f.channel.db.prepare('SELECT sum(length(body)) AS bytes FROM observations WHERE job=?').get(r.jobId).bytes;
 assert.ok(journalBytes<8192);
 await f.restart();await f.channel.observe(r.jobId);
 const final={jobId:'large-final',actor:r.actor,model:'MiniMax-H3-Regeneration',sourceJob:r.jobId,prompt:'',parameters:{},inputs:{}};
 await f.channel.submit(final);await f.channel.observe(final.jobId);
 assert.equal(sent.regeneration.content[0].text,text);
});

test('regular video discards original media while keeping the exact request identity and provider receipt',async t=>{
 const f=await fixture(t);
 const image='data:image/png;base64,'+'x'.repeat(1024*1024);
 const r={...request('video-with-reference'),channel:'api',inputs:{image:[image]}};
 f.drivers.api.submit=async input=>{
  assert.equal(input.inputs.image[0],image);
  f.calls.push('original');
  return {receipt:{id:'original-ticket',kind:'video',input:{content:[image]}}};
 };
 f.drivers.api.observe=async receipt=>{
  assert.equal(receipt.id,'original-ticket');
  return {state:'running'};
 };
 await f.channel.submit(r);
 for(let i=0;i<10;i++)assert.equal((await f.channel.observe(r.jobId)).state,'running');
 await f.restart();
 assert.equal((await f.channel.observe(r.jobId)).state,'running');
 await f.channel.submit(r);
 await assert.rejects(f.channel.submit({...r,inputs:{image:[image+'A']}}),{code:'command_conflict'});
 assert.deepEqual(f.calls,['original']);
 assert.ok((await fs.stat(path.join(f.root,'journal-compact.sqlite'))).size<128<<10);
 const stats=f.channel.db.prepare('SELECT count(*) AS states, sum(length(body)) AS bytes FROM observations').get();
 assert.equal(stats.states,3);
 assert.ok(stats.bytes<8192);
});

test('only the channel original creation can vouch for a newly created voice',async t=>{
 const f=await fixture(t),binding={provider:'minimax',id:'private',kind:'design',channel:'subscription',account:f.drivers.subscription.identity,compatibleModels:['speech-2.8-hd-auto']};
 f.drivers.subscription.submit=async r=>({receipt:{id:'original-'+r.jobId},observation:{state:'done',media:[{kind:'audio',url:'https://media.example/preview.mp3',...r.model==='voice-design-auto'?{voice:binding}:{}}]}});
 await f.channel.submit({...request('voice-create'),model:'voice-design-auto'});await f.channel.observe('voice-create');
 const observed=[],quote=f.drivers.subscription.preflight;
 f.drivers.subscription.preflight=async(r,context)=>{observed.push(context.knownVoiceIDs);return quote(r);};
 const speech={...request('voice-use'),model:'speech-2.8-hd-auto',voices:[binding]};
 await f.channel.submit(speech);await f.channel.observe('voice-use');
 await f.channel.submit({...speech,jobId:'forged',voices:[{...binding,id:'forged'}],knownVoiceIDs:['forged']});await f.channel.observe('forged');
 await f.channel.submit({...speech,jobId:'wrong-model',model:'speech-2.6-hd-auto'});await f.channel.observe('wrong-model');
 assert.deepEqual(observed,[['private'],[],[]]);
});
test('subscription uses all available credits and repeated original commands never dispatch twice',async t=>{
 const f=await fixture(t);await f.channel.submit(request('original'));await f.channel.observe('original');
 assert.deepEqual(f.calls,['subscription:original','subscription-query']);
 await f.channel.submit(request('original'));await f.restart();await f.channel.submit(request('original'));await f.channel.observe('original');
 assert.equal(f.calls.filter(x=>x.startsWith('subscription:')).length,1);assert.equal(f.calls.filter(x=>x.startsWith('api:')).length,0);
 await assert.rejects(f.channel.submit({...request('original'),prompt:'replacement'}),/command_conflict/);
});
for(const [name,quote,code]of [
 ['credits',{balance:10},'subscription_credits'],
 ['capacity',{limit:1,used:1},'subscription_capacity']
])test('confirmed Design '+name+' uses the official route only when enabled',async t=>{
 const f=await fixture(t,{quote});
 f.drivers.api.quote=()=>({known:true,currency:'CNY',amount:3});
 assert.equal((await f.channel.quote(request('disabled'))).route,'subscription');
 assert.equal((await f.channel.submit(request('disabled'))).errorCode,code);
 assert.deepEqual(f.calls,[]);
 await f.channel.subscriptionSettings.update({revision:1,concurrency:3,autoApiFallback:true});
 assert.equal((await f.channel.quote(request(name))).route,'api');
 await f.channel.submit(request(name));await f.channel.observe(name);
 assert.deepEqual(f.calls,['api:'+name,'api-query']);
 const explicit={...request('explicit-design'),channel:'subscription'};
 assert.equal((await f.channel.quote(explicit)).known,false);
 assert.equal((await f.channel.submit(explicit)).errorCode,code);
 assert.deepEqual(f.calls,['api:'+name,'api-query']);
});

test('an API-only model quotes and submits on API even when quota fallback is disabled',async t=>{
 const f=await fixture(t,{quote:{available:false,reason:'subscription_model_unavailable'}});
 f.drivers.api.quote=()=>({known:true,currency:'CNY',amount:3});
 const auto={...request('api-only'),model:'MiniMax-H3-Lite-auto'};
 assert.equal((await f.channel.quote(auto)).route,'api');
 assert.equal((await f.channel.submit(auto)).route,'api');
 await f.channel.observe(auto.jobId);
 const explicit={...auto,jobId:'explicit',channel:'subscription'};
 assert.equal((await f.channel.submit(explicit)).errorCode,'subscription_model_unavailable');
 f.drivers.api.supports=()=>false;
 assert.equal((await f.channel.submit({...auto,jobId:'no-api'})).errorCode,'subscription_model_unavailable');
 assert.deepEqual(f.calls,['api:api-only','api-query']);
});

for(const [name,reason]of [['not-configured','subscription_unconfigured'],['unknown-catalog','subscription_catalog_unavailable']]){
 test(name+' cannot switch to the official route',async t=>{
 const quote=name==='not-configured'?null:{available:false,reason};
 const f=await fixture(t,{quote,autoApiFallback:true});
 if(!quote)delete f.drivers.subscription;
 f.drivers.api.quote=()=>assert.fail('official quote must not run');
 assert.equal((await f.channel.quote(request(name))).route,'subscription');
 const refused=await f.channel.submit(request(name));
 assert.equal(refused.submission,'not_submitted');
 assert.equal(refused.errorCode,reason);
 assert.deepEqual(f.calls,[]);
 });
}

test('a zero-cost Design quote with a zero balance stays on Design',async t=>{
 const f=await fixture(t,{quote:{balance:0,cost:0}});
 assert.equal((await f.channel.quote(request('free'))).route,'subscription');
 await f.channel.submit(request('free'));await f.channel.observe('free');
 assert.deepEqual(f.calls,['subscription:free','subscription-query']);
});

test('a Design balance rejection uses the corresponding official credential and does not replay',async t=>{
 const f=await fixture(t,{autoApiFallback:true,submit:()=>({submission:'not_submitted',receipt:{status:400,code:1008},errorCode:'insufficient_balance'})});
 const calls=[];
 f.drivers.api=officialDriver({imageAudioKey:'synthetic-image-audio',videoKey:'synthetic-video',fetcher:async(url,init)=>{
  const endpoint=new URL(url).pathname;
  calls.push({endpoint,credential:init.headers.Authorization,method:init.method});
  if(endpoint==='/v1/get_voice')return Response.json({system_voice:[{voice_id:'voice'}]});
  if(endpoint==='/v1/t2a_v2')return Response.json({data:{audio:'52494646'}});
  if(endpoint==='/v1/images/generations')return Response.json({data:[{url:'https://media.example/result.png'}]});
  if(endpoint==='/v2/video_generation')return Response.json({task_id:'video-fallback'});
  assert.equal(endpoint,'/v2/query/video_generation/video-fallback');
  return Response.json({task:{id:'video-fallback',status:'succeeded',content:{url:'https://media.example/result.mp4'}}});
 }});
 const requests=[request('video'),{...request('image'),model:'MiniMax-H3-Image-auto',parameters:{size:'auto'}},
  {...request('speech'),model:'speech-2.8-hd-auto',parameters:{voice_id:'voice'}}];
 for(const r of requests){
  await f.channel.submit(r);
  const result=await f.channel.observe(r.jobId);
  assert.equal(result.state,'done');
  assert.equal(result.route,'api');
  assert.equal(f.channel.records.get(r.jobId).rejection.code,'insufficient_balance');
 }
 assert.deepEqual(calls.map(({endpoint,credential})=>[endpoint,credential]),[
  ['/v2/video_generation','Bearer synthetic-video'],['/v2/query/video_generation/video-fallback','Bearer synthetic-video'],
  ['/v1/images/generations','Bearer synthetic-image-audio'],['/v1/get_voice','Bearer synthetic-image-audio'],
  ['/v1/t2a_v2','Bearer synthetic-image-audio'],
 ]);
 await f.restart();
 for(const r of requests)await f.channel.submit(r);
 assert.equal(calls.length,5);
 assert.deepEqual(f.calls,['subscription:video','subscription:image','subscription:speech']);
});

test('a replay during official concurrency fallback validation cannot appear terminal',async t=>{
 const f=await fixture(t,{autoApiFallback:true,submit:()=>({submission:'not_submitted',receipt:{status:429,code:1045},errorCode:'concurrency_limit'})});
 let enterValidation, finishValidation;
 const entered=new Promise(resolve=>{enterValidation=resolve;});
 const gate=new Promise(resolve=>{finishValidation=resolve;});
 f.drivers.api.validate=async()=>{enterValidation();await gate;};
 const r=request('fallback-validating');
 try{
  await f.channel.submit(r);
  await entered;
  const duplicate=await f.channel.submit(r);
  assert.equal(duplicate.state,'dispatching');
  assert.equal(duplicate.submission,'unknown');
 }finally{finishValidation();}
 assert.equal((await f.channel.observe(r.jobId)).state,'done');
 assert.deepEqual(f.calls,['subscription:fallback-validating','api:fallback-validating','api-query']);
});

for(const [channel,errorCode,enabled]of [['auto','concurrency_limit',false],['subscription','insufficient_balance',true],['auto','rate_limited',true]])test(channel+' preserves '+errorCode+' on Design',async t=>{
 const f=await fixture(t,{autoApiFallback:enabled,submit:()=>({submission:'not_submitted',receipt:{status:429},errorCode})});
 const r={...request('declined'),channel};
 await f.channel.submit(r);
 const result=await f.channel.observe(r.jobId);
 assert.equal(result.submission,'not_submitted');
 assert.equal(result.errorCode,errorCode);
 assert.deepEqual(f.calls,['subscription:declined']);
});
for(const mode of ['timeout','missing_receipt','policy_rejection'])test(mode+' never causes a paid fallback or restart replay',async t=>{
 const f=await fixture(t,{autoApiFallback:true,submit:()=>{if(mode==='timeout')throw Error('timeout');return mode==='missing_receipt'?{}:{submission:'not_submitted',receipt:{status:422},errorCode:'content_policy'};}});
 await f.channel.submit(request('unknown'));const first=await f.channel.observe('unknown');
 assert.equal(first.state,mode==='policy_rejection'?'rejected':'unknown');
 await f.restart();await f.channel.submit(request('unknown'));await f.channel.observe('unknown');assert.deepEqual(f.calls,['subscription:unknown']);
});
test('an incompatible official voice preserves the explicit subscription rejection without paying twice',async t=>{
 const f=await fixture(t,{autoApiFallback:true,submit:()=>({submission:'not_submitted',receipt:{status:400},errorCode:'insufficient_balance'})});
 f.drivers.api.validate=()=>{throw Object.assign(Error('voice unavailable'),{code:'official_voice_unavailable'});};
 await f.channel.submit(request('voice-rejected'));const result=await f.channel.observe('voice-rejected');
 assert.equal(result.state,'rejected');assert.equal(result.submission,'not_submitted');assert.equal(result.errorCode,'official_voice_unavailable');assert.deepEqual(f.calls,['subscription:voice-rejected']);
});
test('an interrupted durable dispatch remains unknown and a second writer cannot open the journal',async t=>{
 const f=await fixture(t);await assert.rejects(Channel.open({root:f.root,drivers:f.drivers}),/state_directory_in_use/);
 const r=request('crash');f.channel.save({id:r.jobId,digest:(await import('./contract.mjs')).hash((await import('./contract.mjs')).canonical(r)),request:r},{state:'dispatching',route:'subscription',account:'subscription-account',submission:'unknown'});
 await f.restart();assert.equal((await f.channel.observe('crash')).state,'unknown');assert.deepEqual(f.calls,[]);
});
test('an exited unknown subscription command keeps its receipt but releases execution capacity across restart',async t=>{
 const f=await fixture(t,{quote:{limit:1},submit:()=>{throw Error('connection lost');}});
 await f.channel.submit(request('first'));await f.channel.observe('first');await f.restart();await f.channel.submit(request('second'));await f.channel.observe('second');
 assert.deepEqual(f.calls,['subscription:first','subscription:second']);
 assert.equal(f.channel.records.get('first').state,'unknown');
});
test('a synchronous original audio receipt is recoverable after restart without another generation or query',async t=>{
 const f=await fixture(t),r={...request('sync-audio'),model:'speech-2.8-hd',channel:'api'};
 const observation={state:'done',media:[{kind:'audio',data:'UklGRg=='}]};
 f.channel.save({id:r.jobId,digest:(await import('./contract.mjs')).hash((await import('./contract.mjs')).canonical(r)),request:r},{state:'running',route:'api',account:'official-account',submission:'accepted',receipt:{responseDigest:'original'},originalObservation:observation});
 await f.restart();assert.deepEqual((await f.channel.observe(r.jobId)).media,observation.media);assert.deepEqual(f.calls,[]);
});
test('changed account cannot query an accepted original task',async t=>{
 const f=await fixture(t);await f.channel.submit(request('account'));await f.channel.pending.get('account');f.drivers.subscription.identity='another';
 await assert.rejects(f.channel.observe('account'),/original_account_unavailable/);assert.deepEqual(f.calls,['subscription:account']);
});
test('HTTP requires original job, service authentication and negotiated profile',async t=>{
 const f=await fixture(t),token='t'.repeat(32),service=await startServer({channel:f.channel,token});
 // The fixture owns journal shutdown; close only this server here.
 t.after(()=>new Promise(resolve=>service.server.close(resolve)));
 assert.equal((await fetch(service.url+'/v1/capabilities')).status,401);
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Job':'http'};
 assert.equal((await fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(request('http'))})).status,409);
 headers['X-Ordiweft-Channel-Protocol']='1';headers['X-Ordiweft-Channel-Profile']=advertisement.profile;
 assert.equal((await fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(request('different'))})).status,400);
 assert.deepEqual(f.calls,[]);
 const quote=await fetch(service.url+'/v1/quotes',{method:'POST',headers,body:JSON.stringify(request('http'))});assert.equal(quote.status,200);assert.equal((await quote.json()).route,'subscription');
 assert.equal(f.channel.records.size,0);assert.deepEqual(f.calls,[]);
 const oversized=await fetch(service.url+'/v1/quotes',{method:'POST',headers,body:JSON.stringify({...request('http'),prompt:'x'.repeat(65536)})});assert.equal(oversized.status,400);assert.equal((await oversized.json()).errorCode,'request_oversize');
 const accepted=await fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(request('http'))});assert.equal(accepted.status,202);
 assert.equal((await accepted.json()).state,'prepared');
 await f.channel.serial;
 const result=await fetch(service.url+'/v1/tasks/http',{headers});assert.equal((await result.json()).state,'done');assert.deepEqual(f.calls,['subscription:http','subscription-query']);
 const status=await (await fetch(service.url+'/v1/status/http',{headers})).json();assert.equal(status.state,'done');assert.equal(status.media,undefined);
});

test('HTTP acknowledges the durable original before preflight and exposes pending states',async t=>{
 const f=await fixture(t),token='t'.repeat(32),jobId='slow-original';
 const channel=f.channel,preflight=f.drivers.subscription.preflight;
 const preflightGate=Promise.withResolvers(),submitGate=Promise.withResolvers();
 f.drivers.subscription.preflight=async()=>{await preflightGate.promise;return preflight();};
 const submit=f.drivers.subscription.submit;
 f.drivers.subscription.submit=async r=>{await submitGate.promise;return submit(r);};
 const service=await startServer({channel,token});
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Job':jobId,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile};
 const post=body=>fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(3000)});
 const status=()=>fetch(service.url+'/v1/status/'+jobId,{headers,signal:AbortSignal.timeout(3000)}).then(r=>r.json());
 try{
  const original=request(jobId),accepted=await post(original);
  assert.equal(accepted.status,202);
  assert.equal((await accepted.json()).state,'prepared');
  const stored=channel.db.prepare('SELECT body FROM observations WHERE job=? AND sequence=1').get(jobId);
  assert.equal(JSON.parse(stored.body).state,'prepared');
  assert.equal((await status()).state,'prepared');
  assert.equal((await (await post(original)).json()).state,'prepared');
  assert.equal((await post({...original,prompt:'different intent'})).status,409);
  preflightGate.resolve();
  await channel.serial;
  assert.equal((await status()).state,'dispatching');
  submitGate.resolve();
  await channel.pending.get(jobId);
  assert.equal((await status()).state,'done');
  assert.deepEqual(f.calls,['subscription:'+jobId,'subscription-query']);
 }finally{
  preflightGate.resolve();submitGate.resolve();
  await new Promise(resolve=>service.server.close(resolve));
 }
});

test('admin channel HTTP changes persist; manual slot release retains receipts and refuses a running submission',async t=>{
 const f=await fixture(t),token='t'.repeat(32),service=await startServer({channel:f.channel,token});t.after(()=>new Promise(resolve=>service.server.close(resolve)));
 assert.equal((await fetch(service.url+'/v1/settings')).status,401);
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile};
 const original=await (await fetch(service.url+'/v1/settings',{headers})).json();assert.equal(original.concurrency,3);
 assert.equal(original.autoApiFallback,false);
 assert.equal((await fetch(service.url+'/v1/subscription-balance',{headers})).status,503);
 f.drivers.subscription.balance=async()=>0;
 const wallet=await (await fetch(service.url+'/v1/subscription-balance',{headers})).json();
 assert.equal(wallet.credits,0);assert.equal(wallet.currency,'MINIMAX_CREDIT');assert.ok(wallet.observedAt>0);
 assert.equal(f.channel.records.size,0);
 await f.channel.submit(request('held'));await f.channel.pending.get('held');
 const receipt=structuredClone(f.channel.records.get('held').receipt);
 f.channel.pending.set('held',Promise.resolve());
 let response=await fetch(service.url+'/v1/slots/held/release',{method:'POST',headers,body:JSON.stringify({revision:1})});assert.equal(response.status,409);assert.equal((await response.json()).errorCode,'subscription_slot_executing');
 f.channel.pending.delete('held');
 response=await fetch(service.url+'/v1/slots/held/release',{method:'POST',headers,body:JSON.stringify({revision:1})});assert.equal(response.status,200);const released=await response.json();assert.equal(released.active,0);assert.equal(released.slots[0].released,true);
 assert.deepEqual(f.channel.records.get('held').receipt,receipt);assert.equal(f.channel.records.get('held').state,'running');
 response=await fetch(service.url+'/v1/settings',{method:'PUT',headers,body:JSON.stringify({revision:released.revision,concurrency:4,autoApiFallback:true})});assert.equal(response.status,200);
 await f.restart();assert.equal(f.channel.subscriptionSettings.get().concurrency,4);assert.equal(f.channel.subscriptionSettings.get().autoApiFallback,true);assert.equal(f.channel.subscriptionActive(),0);assert.deepEqual(f.channel.records.get('held').receipt,receipt);
 assert.deepEqual(f.calls,['subscription:held']);
});

for(const [kind,detail,expected] of [
 ['image',{message:'image blocked by safety check',user_message:'输入的图片未通过安全审核，请检查图片内容后重试'},'reference_image_content_filter'],
 ['prompt',{message:'text blocked by safety check'},'prompt_content_filter'],
])test('Design 451 preserves explicit '+kind+' reason across restart and HTTP',async t=>{
 const f=await fixture(t,{autoApiFallback:true});
 let posts=0;
 const sub=subscriptionDriver({token:'fixture-token',userID:'fixture-user',fetcher:async()=>{
  posts++;
  return Response.json({type:'error',error:{type:'content_blocked',...detail}},{status:451});
 }});
 f.drivers.subscription.submit=sub.submit.bind(sub);
 const r=request(kind+'-denied');
 await f.channel.submit(r);
 const original=await f.channel.observe(r.jobId);
 assert.equal(original.errorCode,expected);
 assert.equal(original.submission,'unknown');
 assert.doesNotMatch(JSON.stringify(original),/safety check|输入的图片/);
 await f.restart();
 const token='t'.repeat(32),service=await startServer({channel:f.channel,token});
 t.after(()=>new Promise(resolve=>service.server.close(resolve)));
 const headers={Authorization:'Bearer '+token,'X-Ordiweft-Job':r.jobId,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile};
 const status=await (await fetch(service.url+'/v1/status/'+r.jobId,{headers})).json();
 assert.deepEqual(status,{id:r.jobId,state:'failed',route:'subscription',submission:'unknown',errorCode:expected});
 assert.equal(posts,1);
 assert.deepEqual(f.calls,[]);
});

test('Design review rejects ambiguous claims and retains generic denial for unrecognized digests',async()=>{
 const {reviewReason,denialCode}=await import('./moderation.mjs');
 const error={type:'content_blocked',message:'text blocked by safety check'};
 assert.equal(reviewReason({error}),'prompt_content_filter');
 assert.equal(reviewReason({error:{...error,message:'prompt blocked by safety check'}}),'prompt_content_filter');
 assert.equal(reviewReason({error:{...error,message:'image blocked by safety check'}}),'reference_image_content_filter');
 for(const value of [{error:{...error,user_message:'image blocked by safety check'}},{error:{...error,message:'private'}},{error:{...error,type:'other'}},{error,task_id:'existing'},{error,output:{task_id:'existing'}}])assert.equal(reviewReason(value),undefined);
 assert.equal(denialCode({responseDigest:'8987b90c62f659c9e43f6936013bc9fdc3649ec4822fa6c01cf5db9f95ed4b7a'}),'reference_image_content_filter');
 assert.equal(denialCode({responseDigest:'other'}),'subscription_provider_http_451');
});
