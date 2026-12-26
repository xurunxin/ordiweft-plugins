import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Channel,ChannelError,canonical} from './channel.mjs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {arkDriver,cliProtocol,parseCLIResponse} from './drivers.mjs';
const actor='a'.repeat(64);
function request(id){return {jobId:id,actor,model:'seedance',prompt:'fixture',parameters:{},inputs:[],channel:'auto'};}
function driver(identity){return {identity,supports:()=>true,quote:async()=>({known:true,affordable:true}),submit:async()=>({receipt:{id:'original'}}),observe:async()=>({state:'running'})};}
async function fixture(t,drivers,limit=1){const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-channel-'));const c=await Channel.open({root,drivers,cliConcurrency:limit});t.after(()=>c.close());return c;}

test('Ark journals a withheld output once and never replays it or a conflicting receipt after restart',async t=>{
 const model='doubao-seedream-5-0-flash-260915';
 let calls=0;
 const api=arkDriver('fixture',[model],{fetcher:async()=>{
  const body={error:{code:'OutputImageSensitiveContentDetected',message:'NOT_FOR_STORAGE'}};
  if(++calls===2)body.task_id='conflict';
  return new Response(JSON.stringify(body),{status:400,headers:{'x-request-id':'req-'+calls}});
 }});
 const c=await fixture(t,{api});
 const blocked={...request('withheld'),model,inputs:{},channel:'api'};
 const uncertain={...blocked,jobId:'uncertain'};
 const recorded=[];
 const save=c.save.bind(c);
 c.save=async(...args)=>{const next=await save(...args);recorded.push(next);return next;};
 for(const r of [blocked,uncertain]){
  await c.submit(r);await c.observe(r.jobId);
 }
 assert.deepEqual(recorded.filter(r=>r.receipt).map(r=>r.state),['failed']);
 assert.equal(JSON.stringify(recorded).includes('NOT_FOR_STORAGE'),false);
 await c.close();
 const restored=await Channel.open({root:c.root,drivers:{api}});t.after(()=>restored.close());
 for(const r of [blocked,uncertain]){
  await restored.submit(r);
  const view=await restored.observe(r.jobId);
  assert.equal(view.state,r===blocked?'failed':'unknown');
  assert.equal(view.submission,r===blocked?'accepted':'unknown');
 }
 assert.equal(restored.records.get(blocked.jobId).receipt.requestId,'req-1');
 assert.equal(restored.records.get(blocked.jobId).errorCode,'output_moderation_blocked');
 assert.equal(calls,2);
});

test('Ark auto routes a model absent from the bound CLI catalog to API before any CLI effect',async t=>{
 let sameSpace=true,submits=0;
 const cli=cliProtocol({stateRoot:'',identity:'cli',watermark:true,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  assert.equal(args[0],'model');
  return {status:'error',context:{teamId:sameSpace?'0':'other'},data:null,error:{
   code:'INVALID_ARGUMENT',retryable:false,message:`unknown or disabled model "${args[3]}"; use model list`,
  }};
 }});
 const api=driver('api');
 api.quote=()=>({known:true,currency:'CNY',amount:3,expiresAt:Date.now()+60000});
 api.submit=async()=>{submits++;return {receipt:{id:'original'}};};
 const c=await fixture(t,{cli,api});
 for(const [model,parameters] of [['doubao-seedance-2-5-flash-261115',{}],['doubao-seedream-5-5-261028',{size:'1.5K',aspect_ratio:'1:1'}]]){
  const auto={...request(model),model,inputs:{},parameters};
  assert.equal((await c.quote(auto)).route,'api');
  assert.equal((await c.submit(auto)).route,'api');
  assert.equal((await c.submit({...auto,jobId:model+'-cli',channel:'cli'})).errorCode,'cli_model_unavailable');
 }
 sameSpace=false;
 assert.equal((await c.submit({...request('wrong-space'),model:'doubao-seedance-2-5-flash-261115',inputs:{}})).errorCode,'cli_model_description_unavailable');
 assert.equal(submits,2);
});

test('Ark API contention does not consume a subscription slot',async t=>{
 const api=driver('api'),cli=driver('cli');
 let calls=0;
 api.submit=async()=>{calls++;return {receipt:{id:'api-original'}};};
 api.observe=async()=>({state:'done',media:[{kind:'video',url:'https://media.example/original.mp4'}]});
 const c=await fixture(t,{api,cli});
 await c.subscriptionSettings.update({revision:1,concurrency:1,apiConcurrency:1});
 const statuses=await Promise.all(['ark-first','ark-second'].map(id=>c.submit({...request(id),channel:'api'})));
 const original=statuses.find(r=>r.state==='dispatching'), rejected=statuses.find(r=>r.state==='rejected');
 assert.equal(rejected.errorCode,'api_capacity');assert.equal(rejected.submission,'not_submitted');
 assert.equal((await c.submit(request('cli-first'))).route,'cli');
 assert.equal((await c.submit(request('cli-fallback'))).errorCode,'api_capacity');
 assert.equal(c.apiActive(),1);
 await c.observe(original.id);
 assert.equal(c.apiActive(),0);
 assert.equal((await c.submit({...request('ark-next'),channel:'api'})).route,'api');
 assert.equal(calls,2);
});

test('Ark failure diagnostics survive restart without treating HTTP or transport failures as safe to resubmit',async t=>{
 let submits=0;
 const api=driver('api');
 api.submit=async()=>{submits++;const error=new ChannelError('provider_http_403');error.diagnostic={httpStatus:403,providerCode:'ModelNotOpen',requestId:'request-123',message:'sensitive content',key:'secret'};throw error;};
 const c=await fixture(t,{api});const r={...request('ark-failed'),channel:'api'};
 await c.submit(r);await c.observe(r.jobId);
 assert.deepEqual(c.view(c.records.get(r.jobId)),{id:r.jobId,state:'unknown',route:'api',selectionReason:'explicit',submission:'unknown',media:[],draft:null,metadata:{failure:{code:'provider_http_403',httpStatus:403,providerCode:'ModelNotOpen',requestId:'request-123'}},errorCode:'provider_http_403'});
 await c.close();
 const restored=await Channel.open({root:c.root,drivers:{api}});t.after(()=>restored.close());
 await restored.submit(r);await restored.reconcile();
 assert.equal(submits,1);assert.equal((await restored.observe(r.jobId)).submission,'unknown');
 api.submit=async()=>{submits++;throw Object.assign(new Error('secret host and key'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}})};
 await restored.submit({...r,jobId:'transport-failed'});const view=await restored.observe('transport-failed');
 assert.deepEqual(view.metadata,{failure:{code:'submission_unconfirmed',transportCode:'UND_ERR_CONNECT_TIMEOUT'}});
 assert.equal(view.submission,'unknown');assert.equal(submits,2);
});

test('explicit CLI non-submission preserves its full receipt across restart, never falls back or queries nonexistent task IDs',async t=>{
 let paid=0,queries=0,apiPaid=0;
 const rejected={status:'error',error:{code:'SUBMIT_REJECTED',submitted:false,message:'当前空间需要会员权限才能提交短剧生成任务'},data:{submissionRejected:true,submissionStatus:'rejected',thread_id:'provisional-thread',run_id:'provisional-run',projectId:'project',nodeId:'node'}};
 const success=data=>({status:'success',context:{teamId:'0'},data});
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-rejected-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:true,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:true});
  if(args[0]==='model')return success({modelId:'seedream_5.5',type:'image',team_id:'0',resolutions:['1.5K'],ratios:['1:1'],references:{image:10,total:10}});
  if(args[1]==='get')return success({balance:40,unit:'credit',team_id:'0'});
  if(args[1]==='estimate')return success({estimatedCredits:4,priceStatus:'reference',affordable:false});
  if(args[0]==='generate-image'){paid++;return structuredClone(rejected)}
  queries++;return {status:'error',error:{code:'16027',submitted:null}};
 }});
 const api=driver('api');api.submit=async()=>{apiPaid++;throw Error('Must not fall back')};
 const c=await fixture(t,{cli,api}),r={...request('membership-rejection'),model:'doubao-seedream-5-5-261028',parameters:{size:'1.5K',aspect_ratio:'1:1',watermark:true}};
 await c.submit(r);let view=await c.observe(r.jobId);assert.equal(view.state,'rejected');assert.equal(view.submission,'not_submitted');assert.deepEqual(c.records.get(r.jobId).receipt.submission,rejected);
 await c.submit(r);await c.close();const restored=await Channel.open({root:c.root,drivers:{cli,api}});t.after(()=>restored.close());
 await restored.reconcile();view=await restored.observe(r.jobId);assert.equal(view.submission,'not_submitted');assert.equal(paid,1);assert.equal(apiPaid,0);assert.equal(queries,0);
});

test('zero CLI quote remains a quote across restart and cannot fabricate an actual debit',async t=>{
 let submits=0,apiCalls=0;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-zero-'));
 const success=data=>({status:'success',context:{teamId:'0'},data});
 const original={status:'success',data:{thread_id:'original-thread',run_id:'original-run',projectId:'project',nodeId:'node'}};
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model')return success({modelId:'seedream_5.5',type:'image',team_id:'0',resolutions:['1.5K'],ratios:['1:1'],references:{image:10,total:10}});
  if(args[0]==='credit')return args[1]==='get'?success({balance:40,unit:'credit',team_id:'0'}):success({modelId:'seedream_5.5',estimatedCredits:0,priceStatus:'available',team_id:'0'});
  if(args[0]==='generate-image'){submits++;return structuredClone(original)}
  if(args[0]==='query-result')return success({completed:true,status:'succeeded',images:[{download_url:'https://example.com/original.png'}]});
  assert.fail('Unexpected command');
 }});
 const api=driver('api');api.submit=async()=>{apiCalls++;assert.fail('Unexpected fallback')};
 const c=await fixture(t,{cli,api});
 const r={...request('zero-quote'),model:'doubao-seedream-5-5-261028',parameters:{size:'1.5K',aspect_ratio:'1:1',watermark:false}};
 await c.submit(r);assert.equal((await c.observe(r.jobId)).state,'done');
 const saved=c.records.get(r.jobId);
 assert.equal(saved.quote.estimatedCredits,0);assert.equal(saved.quote.priceSource,'credit.estimate');
 assert.deepEqual(saved.receipt.submission,original);
 assert.deepEqual(saved.metadata,{jimeng_credit_quote:0});
 await c.close();
 const restored=await Channel.open({root:c.root,drivers:{cli,api}});t.after(()=>restored.close());
 await restored.submit(r);await restored.observe(r.jobId);
 assert.deepEqual(restored.records.get(r.jobId).quote,saved.quote);
 assert.deepEqual(restored.records.get(r.jobId).receipt,saved.receipt);
 assert.equal(submits,1);assert.equal(apiCalls,0);
});

test('CLI thread discovery persists across restart and cannot replace the original receipt',async t=>{
 let submits=0;const cli=driver('cli');
 cli.submit=async()=>{submits++;return {receipt:{projectId:'project',nodeId:'node',runId:'original'}}};
 cli.observe=async()=>({state:'running',receiptThreadId:'thread-original'});
 const c=await fixture(t,{cli});await c.submit(request('thread'));await c.observe('thread');await c.close();
 const restored=await Channel.open({root:c.root,drivers:{cli}});t.after(()=>restored.close());
 assert.equal(restored.records.get('thread').receipt.threadId,'thread-original');
 cli.observe=async()=>({state:'done',receiptThreadId:'different',media:[{kind:'video',url:'https://example.com/wrong.mp4'}]});
 assert.equal((await restored.observe('thread')).state,'running');
 assert.deepEqual(restored.records.get('thread').receipt,{projectId:'project',nodeId:'node',runId:'original',threadId:'thread-original'});
 assert.equal(submits,1);
});
test('CLI preferred; original replay does not submit again, capacity selects API before any CLI call',async t=>{
let cliCalls=0,apiCalls=0;const cli=driver('cli'),api=driver('api');
cli.submit=async()=>{cliCalls++;return {receipt:{thread:'original',run:'original'}}};api.submit=async()=>{apiCalls++;return {receipt:{task:'api-original'}}};
const c=await fixture(t,{cli,api});await c.submit(request('first'));await Promise.allSettled([...c.pending.values()]);
assert.equal(cliCalls,1);await c.submit(request('first'));assert.equal(cliCalls,1);
const second=await c.submit(request('second'));assert.equal(second.route,'api');assert.equal(second.selectionReason,'cli_capacity');await Promise.allSettled([...c.pending.values()]);assert.equal(apiCalls,1);
await c.subscriptionSettings.update({revision:1,concurrency:1,autoApiFallback:false});
assert.equal((await c.quote(request('capacity-fallback-off'))).route,'cli');
assert.equal((await c.submit(request('capacity-fallback-off'))).errorCode,'cli_capacity');
assert.equal(cliCalls,1);assert.equal(apiCalls,1);
await assert.rejects(c.submit({...request('first'),prompt:'changed'}),/command_conflict/);
});
test('known insufficient credits chooses API; unknown quote and CLI uncertain submission never fall back',async t=>{
let apiCalls=0;const api=driver('api');api.submit=async()=>{apiCalls++;return {receipt:{task:'original'}}};
const cli=driver('cli');cli.quote=async()=>({known:true,affordable:false});const c=await fixture(t,{cli,api});
assert.equal((await c.submit(request('credits'))).selectionReason,'cli_credits');await Promise.allSettled([...c.pending.values()]);assert.equal(apiCalls,1);
cli.quote=async()=>({known:false});assert.equal((await c.submit(request('quote-unknown'))).state,'rejected');assert.equal(apiCalls,1);
cli.supports=async()=>{throw Error('capability metadata unavailable')};assert.equal((await c.submit(request('capabilities-unknown'))).submission,'not_submitted');assert.equal(apiCalls,1);
cli.supports=async()=>true;
cli.quote=async()=>({known:true,affordable:true});cli.submit=async()=>{throw Error('lost response')};
await c.submit(request('submission-unknown'));await Promise.allSettled([...c.pending.values()]);
assert.equal((await c.observe('submission-unknown')).state,'unknown');assert.equal(apiCalls,1);
await c.subscriptionSettings.update({revision:1,concurrency:1,autoApiFallback:false});
cli.quote=async()=>({known:true,affordable:false,estimatedCredits:4});
assert.equal((await c.quote(request('credits-fallback-off'))).route,'cli');
assert.equal((await c.submit(request('credits-fallback-off'))).errorCode,'cli_credits');
assert.equal(apiCalls,1);
});
test('restart keeps original receipt and account; observation cannot dispatch a second submission',async t=>{
let calls=0;const cli=driver('cli');cli.submit=async()=>{calls++;return {receipt:{thread:'one',run:'one'}}};const c=await fixture(t,{cli,api:driver('api')});
await c.submit(request('restart'));await Promise.allSettled([...c.pending.values()]);await c.close();
let restored=await Channel.open({root:c.root,drivers:{cli,api:driver('api')}});t.after(()=>restored.close());
assert.equal((await restored.observe('restart')).state,'running');assert.equal(calls,1);
await restored.close();restored=await Channel.open({root:c.root,drivers:{cli,api:driver('api')}});
assert.equal((await restored.observe('restart')).state,'running');assert.equal(calls,1);
restored.drivers.cli=driver('different-account');await assert.rejects(restored.observe('restart'),/original_account_unavailable/);
await assert.rejects(restored.observe('restart','b'.repeat(64)),/not_found/);
});
test('finalization keeps original channel, rejects foreign/expired source and changed generation arguments',async t=>{
const cli=driver('cli'),api=driver('api');let paid=0;
cli.submit=async()=>({receipt:{run:'draft-original'},observation:{state:'done',media:[{kind:'video',url:'https://example.com/draft.mp4'}],draft:{ticket:'draft-original',expiresAt:Date.now()+60000}}});
const c=await fixture(t,{cli,api});await c.submit(request('draft'));await Promise.allSettled([...c.pending.values()]);
cli.submit=async r=>{paid++;assert.equal(r.originalDraft.ticket,'draft-original');return {receipt:{run:'final-original'}}};
const final={...request('final'),sourceJob:'draft',prompt:'',channel:'api'};
assert.equal((await c.submit(final)).route,'cli');await Promise.allSettled([...c.pending.values()]);assert.equal(paid,1);
assert.equal((await c.submit({...final,jobId:'foreign',actor:'b'.repeat(64)})).state,'rejected');
assert.equal((await c.submit({...final,jobId:'modified',prompt:'new story'})).state,'rejected');
const expired=c.records.get('draft');await c.save(expired,{draft:{...expired.draft,expiresAt:Date.now()-1}});
assert.equal((await c.submit({...final,jobId:'expired'})).state,'rejected');
assert.equal(paid,1);
});

test('unpaid CLI quote-node binding survives restart; request fields cannot replace trusted history',async t=>{
 const cli=driver('cli');cli.submit=async()=>({receipt:{threadId:'draft-thread',runId:'draft-run'},observation:{state:'done',media:[{kind:'video',url:'https://example.com/draft.mp4'}],draft:{ticket:'draft',expiresAt:Date.now()+60000}}});
 const c=await fixture(t,{cli});await c.submit(request('source'));await Promise.allSettled([...c.pending.values()]);
 const binding={projectId:'project',nodeId:'quotation-only',configDigest:'a'.repeat(64)};
 cli.quote=async r=>{assert.deepEqual(r.previousFinalNodes,[]);return {known:true,affordable:false,finalNode:binding}};
 const final={...request('no-credit-final'),sourceJob:'source',prompt:'',channel:'cli',previousFinalNodes:[{nodeId:'spoofed'}]};
 assert.equal((await c.submit(final)).submission,'not_submitted');assert.deepEqual(c.records.get(final.jobId).finalNode,binding);await c.close();
 let paid=0;cli.quote=async r=>{assert.deepEqual(r.previousFinalNodes,[binding]);return {known:true,affordable:true,finalNode:binding}};
 cli.submit=async r=>{paid++;assert.deepEqual(r.finalNode,binding);return {receipt:{threadId:'paid-thread',runId:'paid-run'}}};
 const restored=await Channel.open({root:c.root,drivers:{cli}});t.after(()=>restored.close());
 await restored.submit({...final,jobId:'explicit-new-final'});await Promise.allSettled([...restored.pending.values()]);assert.equal(paid,1);
});

test('invalid payload is rejected before dispatch and completion releases CLI capacity without a caller',async t=>{
 let paid=0;const cli=driver('cli');
 cli.validate=r=>{if(r.prompt==='invalid')throw Error('invalid payload')};
 cli.submit=async()=>{paid++;return {receipt:{run:'original'}}};
 const c=await fixture(t,{cli,api:driver('api')});
 assert.equal((await c.submit({...request('invalid'),prompt:'invalid'})).submission,'not_submitted');
 assert.equal(paid,0);
 await c.submit(request('original'));await Promise.allSettled([...c.pending.values()]);
 cli.observe=async()=>({state:'done',media:[{kind:'video',url:'https://example.com/original.mp4'}]});
 await c.reconcile();assert.equal(c.records.get('original').state,'done');
 assert.equal((await c.submit(request('next'))).route,'cli');await Promise.allSettled([...c.pending.values()]);
 assert.equal(paid,2);
});

test('receiptless unknown survives restart without permanently occupying an exited execution slot or replaying the original',async t=>{
 let submitted=0,observed=0;const cli=driver('cli');
 cli.submit=async()=>{submitted++;throw Error('lost receipt')};cli.observe=async()=>{observed++;return {state:'running'}};
 const c=await fixture(t,{cli,api:driver('api')});await c.submit(request('uncertain'));await Promise.allSettled([...c.pending.values()]);await c.close();
 const restored=await Channel.open({root:c.root,drivers:{cli,api:driver('api')}});t.after(()=>restored.close());
 await restored.reconcile();await restored.submit(request('uncertain'));
 assert.equal(submitted,1);assert.equal(observed,0);
 assert.equal((await restored.submit(request('new'))).selectionReason,'cli_preferred');
 await restored.observe('new');assert.equal(submitted,2);assert.equal(observed,0);
 assert.equal(restored.records.get('uncertain').state,'unknown');
});

test('hard process exit cannot repeat an intent and two live writers cannot share a directory',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-channel-crash-'));
 const module=new URL('./channel.mjs',import.meta.url).href;
 const script=`import {Channel} from ${JSON.stringify(module)};const driver={identity:'cli',supports:()=>true,quote:async()=>({known:true,affordable:true}),submit:async()=>process.exit(17)};const c=await Channel.open({root:${JSON.stringify(root)},drivers:{cli:driver}});await c.submit(${JSON.stringify(request('crashed'))});await new Promise(()=>{});`;
 const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:'ignore',windowsHide:true,cwd:path.dirname(fileURLToPath(import.meta.url))});
 assert.equal(await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)}),17);
 let paid=0;const cli=driver('cli');cli.submit=async()=>{paid++;throw Error('must not submit')};
 const c=await Channel.open({root,drivers:{cli}});t.after(()=>c.close());
 assert.equal((await c.submit(request('crashed'))).state,'unknown');
 await assert.rejects(Channel.open({root,drivers:{cli}}),/state_directory_in_use/);
 await c.reconcile();assert.equal(paid,0);
 await c.close();
 const files=await fs.readdir(path.join(root,(await import('node:crypto')).createHash('sha256').update('crashed').digest('hex')));
 const record=files.filter(x=>x.startsWith('state-')).sort().at(-1);
 await fs.writeFile(path.join(root,(await import('node:crypto')).createHash('sha256').update('crashed').digest('hex'),record),'{');
 await assert.rejects(Channel.open({root,drivers:{cli}}));
});

test('v1 original journals remain readable and immutable when appending compact observations',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-channel-v1-'));
 const source=fileURLToPath(new URL('./fixtures/journal-v1',import.meta.url));
 await fs.cp(source,root,{recursive:true});
 const directory=(await fs.readdir(root))[0],files=(await fs.readdir(path.join(root,directory))).sort();
 const originalBodies=await Promise.all(files.map(x=>fs.readFile(path.join(root,directory,x),'utf8')));
 const original=JSON.parse(originalBodies[0]).request;let paid=0;
 const cli=driver('legacy-driver');cli.submit=async()=>{paid++;throw Error('must never resubmit')};
 const media=[{kind:'video',url:'https://media.example/legacy.mp4'}];
 cli.observe=async receipt=>{assert.equal(receipt.id,'legacy-ticket');return {state:'done',media};};
 let c=await Channel.open({root,drivers:{cli}});t.after(()=>c.close());
 assert.equal(c.records.get(original.jobId).request.inputs,undefined);
 assert.equal((await c.submit(original)).state,'running');
 assert.deepEqual((await c.observe(original.jobId)).media,media);
 const all=(await fs.readdir(path.join(root,directory))).sort();
 assert.equal(JSON.parse(await fs.readFile(path.join(root,directory,all.at(-1)),'utf8')).version,4);
 assert.deepEqual(await Promise.all(files.map(x=>fs.readFile(path.join(root,directory,x),'utf8'))),originalBodies);
 await c.close();c=await Channel.open({root,drivers:{cli}});
 assert.deepEqual((await c.observe(original.jobId)).media,media);assert.equal(paid,0);
 await assert.rejects(c.submit({...original,inputs:{image:['changed']}}),/command_conflict/);
});

test('Ark keeps media out of new journals and observes the original receipt without repeating stable snapshots',async t=>{
 const origin='data:image/png;base64,'+'YQ=='.repeat(1024*1024);
 const full={...request('large-original'),inputs:{image:[origin]},parameters:{draft:true,watermark:false}};
 const receipt={runId:'original-run',threadId:'original-thread',submission:{notice:'original receipt evidence'}};
 const cli=driver('cli');let submissions=0,complete=false;
 cli.submit=async value=>{assert.equal(value.inputs.image[0],origin);submissions++;return {receipt};};
 const media=[{kind:'video',url:'https://media.example/original.mp4'}];
 cli.observe=async (original,query)=>{
  assert.deepEqual(original,receipt);
  assert.equal(query.parameters.draft,true);
  return complete?{state:'done',media}:{state:'running',receiptThreadId:'original-thread'};
 };
 const c=await fixture(t,{cli});await c.submit(full);await c.observe(full.jobId);
 const directory=path.join(c.root,createHash('sha256').update(full.jobId).digest('hex'));
 const settled=await fs.readdir(directory);
 assert.ok((await fs.stat(path.join(directory,settled[0]))).size<4096,'the initial intent retained the original media');
 for(let i=0;i<6;i++)assert.equal((await c.observe(full.jobId)).state,'running');
 assert.deepEqual(await fs.readdir(directory),settled);
 complete=true;
 assert.deepEqual((await c.observe(full.jobId)).media,media);
 const bodies=await Promise.all((await fs.readdir(directory)).map(file=>fs.readFile(path.join(directory,file),'utf8')));
 assert.ok(bodies.every(body=>body.length<4096),'a journal snapshot retained the original media');
 assert.equal(bodies.filter(body=>body.includes('original receipt evidence')).length,1);
 await c.close();const restored=await Channel.open({root:c.root,drivers:{cli}});t.after(()=>restored.close());
 assert.deepEqual((await restored.observe(full.jobId)).media,media);
 assert.equal((await restored.submit(full)).state,'done');
 await assert.rejects(restored.submit({...full,inputs:{image:[origin+'A']}}),/command_conflict/);
 assert.equal(submissions,1);
});

test('CLI accepts one BOM, rejects mixed output and distinguishes a command timeout',()=>{
 assert.deepEqual(parseCLIResponse({stdout:'\uFEFF{"status":"success"}'}),{status:'success'});
 assert.throws(()=>parseCLIResponse({stdout:'warning {}'}),/cli_response_unknown/);
 assert.throws(()=>parseCLIResponse({stdout:'',timedOut:true}),/cli_command_timeout/);
 assert.deepEqual(parseCLIResponse({stdout:'{"id":"original"}',timedOut:true}),{id:'original'});
});

test('explicit CLI joins a finishing observation before refusing a full lane',async t=>{
 const cli=driver('cli');
 let submits=0,reads=0;
 cli.submit=async()=>({receipt:{runId:String(++submits)}});
 cli.observe=async()=>{
  reads++;
  await new Promise(resolve=>setTimeout(resolve,100));
  return {state:'done',media:[{kind:'video',url:'https://example.invalid/test.mp4'}]};
 };
 const c=await fixture(t,{cli});
 const explicit=id=>({...request(id),channel:'cli'});
 await c.submit(explicit('active'));
 await Promise.all(c.pending.values());
 assert.equal((await c.submit(explicit('full'))).errorCode,'cli_capacity');
 const read=c.observe('active');
 assert.equal((await c.submit(explicit('next'))).state,'dispatching');
 await read;
 await Promise.all(c.pending.values());
 assert.equal(submits,2);assert.equal(reads,1);
});
