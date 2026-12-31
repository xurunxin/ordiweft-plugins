import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Channel} from './channel.mjs';
import {cliProtocol} from './drivers.mjs';
import {startServer} from './server.mjs';
import {channelAdvertisement} from './contract.mjs';

const success=data=>({status:'success',context:{teamId:'0'},data});
const model='doubao-seedance-2-5-260628';
const specification=id=>({modelId:id,type:'video',team_id:'0',defaultResolution:'720p',resolutions:['480p','720p','1080p'],ratios:['16:9','1:1'],ratioOptional:true,durations:{min:4,max:30,step:1,default:10},references:{image:30,total:50}});

test('video quote and paid command agree on effective duration, adaptive ratio and Draft resolution',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-video-options-')),calls=[];
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  calls.push(args);
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model')return success(specification(args.at(-1)));
  if(args[1]==='get')return success({balance:100,unit:'credit',team_id:'0'});
  if(args[1]==='estimate')return success({modelId:args[args.indexOf('--model')+1],estimatedCredits:45,priceStatus:'reference'});
  if(args[0]==='generate-video')return {status:'running',data:{thread_id:'original-thread',run_id:'original-run',projectId:'project',nodeId:'node'}};
  assert.fail('unexpected command '+args[0]);
 }});
 for(const draft of [false,true]){
  const r={jobId:'video-'+draft,model,prompt:'将 {{Image 2}} 放在 {{Image 1}} 左侧',inputs:{image:['data:image/png;base64,YQ==','data:image/png;base64,Yg==']},parameters:{draft,ratio:'adaptive',resolution:'1080p',watermark:false}};
  assert.equal(await cli.supports(r),true);
  const quote=await cli.quote(r);assert.equal(quote.known,true);
  for(const changed of [{...r,cliQuote:{...quote,expiresAt:0}},{...r,parameters:{...r.parameters,duration:6},cliQuote:quote}]){const rejected=await cli.submit(changed);assert.equal(rejected.submission,'not_submitted');assert.equal(rejected.errorCode,'cli_video_quote_changed');}
  const unbound=await cli.submit({...r,prompt:'参考 {{Image 3}}',cliQuote:quote});
  assert.equal(unbound.submission,'not_submitted');assert.equal(unbound.errorCode,'cli_prompt_reference_unbound');
  await cli.submit({...r,cliQuote:quote});
  const estimate=calls.findLast(a=>a[1]==='estimate'),paid=calls.findLast(a=>a[0]==='generate-video');
  assert.equal(paid[paid.indexOf('--prompt')+1],'将 Image 2 放在 Image 1 左侧');
  const sentImages=paid.flatMap((arg,i)=>arg==='--image'?[paid[i+1]]:[]);
  assert.deepEqual(await Promise.all(sentImages.map(file=>fs.readFile(file,'utf8'))),['a','b']);
  assert.equal(estimate[estimate.indexOf('--duration')+1],'10');
  assert.equal(paid[paid.indexOf('--duration')+1],'10');
  assert.equal(paid.includes('--ratio'),false);assert.equal(estimate.includes('ratio=adaptive'),false);
  assert.equal(estimate.includes('--resolution'),!draft);assert.equal(paid.includes('--resolution'),!draft);
  if(!draft)assert.equal(paid[paid.indexOf('--resolution')+1],'1080p');
 }
 assert.equal(await cli.supports({model,parameters:{duration:-1}}),false);
 assert.equal(await cli.supports({model,parameters:{ratio:'3:2'}}),false);
 assert.equal(await cli.supports({model,parameters:{duration:31}}),false);
 assert.equal(calls.filter(a=>a[0]==='generate-video').length,2);
});

test('only an explicit local Node bootstrap refusal proves non-submission',async()=>{
 const cli=cliProtocol({stateRoot:'',identity:'cli',watermark:false,teamId:'0',command:async()=>assert.fail('no resubmission or probing')});
 const error={code:'DEPENDENCY_MISSING',message:'Node.js executable not found in PATH',retryable:false,submitted:false,details:{}};
 const submission={status:'error',context:{command:'generate-image'},data:{},error};
 const saved={submission,teamId:'0',createdAt:1};
 assert.deepEqual(await cli.observe(saved,{}),{state:'rejected',submission:'not_submitted',errorCode:'cli_dependency_missing'});
 for(const patch of [{error:{...error,submitted:true}},{error:{...error,submitted:undefined}},{error:{...error,retryable:true}},
  {error:{...error,message:'ambiguous'}},{data:{run_id:'id'}},{usage:{}},{context:{command:'generate-image',taskId:'x'}}]){
  assert.equal((await cli.observe({...saved,submission:{...submission,...patch}},{})).state,'unknown');
 }
 for(const patch of [{runId:'id'},{nodeId:'id'},{usage:{}}])assert.equal((await cli.observe({...saved,...patch},{})).state,'unknown');
});

test('an original CLI reference validation refusal is terminal only without a run receipt',async()=>{
 const cli=cliProtocol({stateRoot:'',identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async()=>assert.fail('must not call CLI for a saved refusal')});
 const submission={status:'error',error:{code:'INVALID_ARGUMENT',submitted:false,details:{referenceNames:[],unbound:['Image 1','Image 2']}}};
 assert.deepEqual(await cli.observe({submission},{}),{state:'rejected',submission:'not_submitted',errorCode:'cli_prompt_reference_unbound'});
 for(const receipt of [
  {submission:{...submission,data:{run_id:'accepted-run'}}},
  {submission,runId:'accepted-run'},
  {submission:{...submission,error:{...submission.error,submitted:undefined}}},
 ]){
  assert.deepEqual(await cli.observe(receipt,{}),{state:'unknown',errorCode:'cli_submission_unconfirmed'});
 }
});

test('Seedance and HappyWan quote the original reference footage and pass mixed media in order',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-mixed-')),paid=[];
 const calls=[],normalized=[];
 const cli=cliProtocol({normalizeVideo:file=>{normalized.push(file);return file},stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  calls.push(args);
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model')return success({...specification(args.at(-1)),references:{image:9,audio:3,video:3,total:12}});
  if(args[1]==='get')return success({balance:200,unit:'credit',team_id:'0'});
  if(args[1]==='estimate'){
   assert.equal(args[args.indexOf('--references')+1],'2');
   assert.equal(args[args.indexOf('--reference-seconds')+1],'6.225');
   assert.ok(args.includes('sourceSeconds=4.125'));
   return success({modelId:args[args.indexOf('--model')+1],estimatedCredits:100,priceStatus:'available',referenceVideoSeconds:6.225});
  }
  if(args[0]==='generate-video'){
   paid.push(args);
   return {status:'running',data:{thread_id:'original-thread',run_id:'original-run'}};
  }
  assert.fail('unexpected command '+args[0]);
 }});
 const api={supports:()=>assert.fail('must stay on the subscription channel')};
 const channel=await Channel.open({root:path.join(root,'journal'),drivers:{cli,api}});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 for(const [id,cliID,mode,duration] of [
  ['doubao-seedance-2-0-260128','seedance2.0_vision','reference',5],
  ['happywan','happywan','edit',-1],
 ]){
  const r={jobId:id,actor:'a'.repeat(64),model:id,prompt:'按 @图片1、@Video2 和 @音频2 生成',
   parameters:{input_mode:mode,duration,resolution:'720p'},
   inputs:{image:['data:image/png;base64,aW1hZ2U='],audio:['data:audio/wav;base64,YQ==','data:audio/mpeg;base64,Yg=='],
    video:['data:video/mp4;base64,Yw==','data:video/quicktime;base64,ZA=='],videoDurationMs:[2100,4125]}};
  assert.equal(await cli.supports({...r,inputs:{...r.inputs,videoDurationMs:[]}}),false);
  assert.equal((await channel.quote(r)).route,'cli');
  assert.equal((await channel.submit(r)).route,'cli');
  await channel.pending.get(r.jobId);
  assert.equal((await channel.submit(r)).route,'cli');
  const args=paid.at(-1);
  assert.equal(args[args.indexOf('--model')+1],cliID);
  assert.equal(args[args.indexOf('--task-type')+1],mode);
  assert.equal(args[args.indexOf('--prompt')+1],'按 Image 1、Video 2 和 Audio 2 生成');
  const files=args.flatMap((arg,i)=>['--image','--video','--audio'].includes(arg)?[args[i+1]]:[]);
  assert.deepEqual(await Promise.all(files.map(file=>fs.readFile(file,'utf8'))),['image','c','d','a','b']);
  assert.equal(files[2].endsWith('.mov'),true);
  assert.deepEqual(normalized,id==='happywan'?files.slice(1,3):[]);
 }
 assert.equal((await channel.submit({jobId:'bad-api',actor:'a'.repeat(64),model:'happywan',channel:'api'})).errorCode,'api_model_unconfigured');
 assert.equal(paid.length,2);
 assert.ok(calls.some(args=>args.includes('taskType=edit')));
});

test('live Seedance 2.0 capability shape and Flash limits work with only metadata queries',async()=>{
 for(const [id,cliID,limit,duration] of [
  ['doubao-seedance-2-0-260128','seedance2.0_vision',9,15],
  ['doubao-seedance-2-5-flash-261115','Seedance_2.5_flash',10,30],
 ]){
  let refs={image:limit,audio:3,video:3};
  const cli=cliProtocol({stateRoot:'',identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
   assert.deepEqual(args,['model','describe','--model-id',cliID]);
   return success({...specification(cliID),resolutions:['480p','720p'],durations:{min:4,max:duration,step:1,default:10},references:refs});
  }});
  const request={model:id,channel:'cli',parameters:{input_mode:'reference_image',duration,ratio:'16:9',resolution:'720p'},inputs:{image:Array(limit).fill('fixture')}};
  assert.equal(await cli.supports(request),true);
  assert.equal(await cli.supports({...request,parameters:{...request.parameters,resolution:'1080p'}}),false);
  await assert.rejects(cli.supports({...request,parameters:{...request.parameters,resolution:'1080p'}},{explain:true}),{code:'cli_video_resolution_unsupported'});
  await assert.rejects(cli.supports({...request,inputs:{image:[...request.inputs.image,'one more']}},{explain:true}),{code:'cli_video_image_limit_exceeded'});
  refs={...refs,total:limit-1};
  assert.equal(await cli.supports(request),false);
  refs={...refs,total:null};
  await assert.rejects(cli.supports(request),{code:'cli_model_reference_limits_invalid'});
 }
});

test('final quotation rechecks the free node after pricing and refuses another quoted model',async()=>{
 let mutate=false,wrongModel=false,wrongTicket=false,reads=0;
 const cli=cliProtocol({stateRoot:'',identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='credit'&&args[1]==='get')return success({balance:100,unit:'credit',team_id:'0'});
  if(args[0]==='credit'){if(mutate)reads=99;return success({items:[{nodeId:'final',modelId:wrongModel?'Seedance_2.5':'Seedance_2.5_draft',priceStatus:'reference',estimatedCredits:90}],unknownCount:0});}
  if(args[1]==='finalize')return success([{nodeId:'final',created:true}]);
  if(args.includes('draft'))return success({nodeId:'draft',state:{runId:'draft-run',threadId:'thread'}});
  reads++;return success({nodeId:'final',config:{type:'video',generation:{draftTaskId:wrongTicket?'another-ticket':'ticket'},name:reads>90?'changed':'original'},state:{}});
 }});
 const r={model,sourceJob:'source',originalDraft:{projectId:'project',nodeId:'draft',ticket:'ticket',runId:'draft-run',threadId:'thread',expiresAt:Date.now()+60000}};
 mutate=true;await assert.rejects(cli.quote(r),/cli_final_node_changed/);
 mutate=false;reads=0;wrongModel=true;assert.equal((await cli.quote(r)).known,false);
 wrongModel=false;wrongTicket=true;await assert.rejects(cli.quote(r),/cli_final_node_source_unconfirmed/);
});

test('a slow wallet check cannot renew an already expired video price or authorize API fallback',async t=>{
 const now=Date.now;let clock=now(),apiPaid=0;
 Date.now=()=>clock;t.after(()=>{Date.now=now});
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-video-price-age-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model')return success(specification(args.at(-1)));
  if(args[1]==='get'){clock+=60001;return success({balance:0,unit:'credit',team_id:'0'});}
  if(args[1]==='estimate')return success({modelId:'Seedance_2.5',estimatedCredits:100,priceStatus:'reference'});
  assert.fail('expired price must not submit');
 }});
 const api={identity:'api',supports:()=>true,submit:async()=>{apiPaid++;assert.fail('expired wallet is unknown')}};
 const c=await Channel.open({root,drivers:{cli,api}});t.after(()=>c.close());
 const v=await c.submit({jobId:'expired-price',actor:'a'.repeat(64),model,prompt:'fixture',parameters:{watermark:false},channel:'auto'});
 assert.equal(v.state,'rejected');assert.equal(v.submission,'not_submitted');assert.equal(apiPaid,0);
});

test('completed Draft observations cannot replace the immutable ticket or downgrade the original success',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-draft-ticket-'));let submissions=0,mode='original';
 const draft={ticket:'immutable-ticket',runId:'original-run',threadId:'original-thread',model,route:'cli',createdAt:1,expiresAt:Date.now()+60000};
 const media=[{kind:'video',url:'https://example.com/original.mp4'}];
 const driver={identity:'cli',supports:()=>true,quote:async()=>({known:true,affordable:true}),submit:async()=>{submissions++;return {receipt:{runId:'original-run',threadId:'original-thread'},observation:{state:'done',media,draft}}},observe:async()=>mode==='unknown'?{state:'unknown'}:{state:'done',media,draft:{...draft,ticket:mode==='changed'?'replacement':draft.ticket}}};
 let c=await Channel.open({root,drivers:{cli:driver}});t.after(()=>c.close());
 const r={jobId:'original-draft',actor:'a'.repeat(64),model,prompt:'fixture',parameters:{draft:true},channel:'cli'};
 await c.submit(r);await c.observe(r.jobId);
 for(const next of ['changed','unknown']){mode=next;const view=await c.observe(r.jobId);assert.equal(view.state,'done');assert.equal(view.draft.ticket,'immutable-ticket');assert.deepEqual(view.media,media);}
 await c.close();c=await Channel.open({root,drivers:{cli:driver}});
 assert.equal((await c.observe(r.jobId)).draft.ticket,'immutable-ticket');assert.equal(submissions,1);
});

for(const [model,providerModel,ratio] of [
 ['doubao-seedance-2-5-260628','Seedance_2.5_draft','adaptive'],
 ['kling-4.5-preview','kling_4.5_preview_draft','16:9']
])test(model+' HTTP runs one synthetic draft and its immutable-ticket final, then only reads after restart',async t=>{
 const kling=model==='kling-4.5-preview',expiresAt=Date.now()+3600000;
 const resolutionArgs=kling?['--resolution','1080p']:[];
 const scene='web_novel_canvas';
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-draft-http-'));let paid=0,apiPaid=0,account='original-account';const queries=[];
 const cli=cliProtocol({stateRoot:root,identity:'original-account',watermark:false,teamId:'0',verifyAccount:async()=>{if(account!=='original-account')throw Error('account changed')},command:async args=>{
  if(args[0]==='watermark')return success({enabled:false});
  if(args[1]==='list')return success({models:[{modelId:providerModel,key:providerModel,kind:'video',scene}],team_id:'0'});
  if(args[0]==='model')return success({...specification(args.at(-1)),scene});
  if(args[0]==='credit'&&args[1]==='get')return success({balance:1000,unit:'credit',team_id:'0'});
  if(args[0]==='credit')return args.includes('--node-id')?success({items:[{nodeId:'free-final',modelId:providerModel,estimatedCredits:90,priceStatus:kling?'available':'reference'}],unknownCount:0,team_id:'0'}):success({modelId:providerModel,estimatedCredits:45,priceStatus:'available',team_id:'0',billedUnit:'second',billedAmount:5,outputSeconds:5});
  if(args[1]==='finalize'){
   assert.deepEqual(args,['node','finalize','--project-id','project','--node-id','draft-node',...resolutionArgs]);
   return success([{nodeId:'free-final',created:true}]);
  }
  if(args[0]==='node')return args.includes('free-final')?success({nodeId:'free-final',model:providerModel,config:{generation:{resolution:'1080p',draftTaskId:'immutable-ticket'}},state:{}}):success({nodeId:'draft-node',model:providerModel,state:{threadId:'draft-thread',runId:'draft-run'}});
  if(args[0]==='generate-video'){
   paid++;const final=args.includes('--draft-task-id');
   if(final)assert.deepEqual(args,['generate-video','--model',providerModel,'--draft-task-id','immutable-ticket',...resolutionArgs,'--wait','0']);
   else{
    assert.equal(args[2],providerModel);
    assert.equal(args.includes('--draft'),!kling);
    if(kling)assert.equal(args[args.indexOf('--resolution')+1],'480p');
   }
   return {status:'running',data:{thread_id:final?'final-thread':'draft-thread',run_id:final?'final-run':'draft-run',projectId:'project',nodeId:final?'paid-final':'draft-node'}};
  }
  if(args[0]==='query-result'){
   queries.push(args);const final=args.includes('final-run');
   return success({thread_id:final?'final-thread':'draft-thread',run_id:final?'final-run':'draft-run',completed:true,status:'succeeded',videos:[{download_url:'https://example.com/'+(final?'final':'draft')+'.mp4',...(final?{}:{draft_task_id:'immutable-ticket',...(kling?{draft_expires_at_ms:expiresAt}:{})})}]});
  }
  assert.fail('unexpected command');
 }});
 const api={identity:'api',supports:()=>true,submit:async()=>{apiPaid++;assert.fail('must keep original CLI route')}};
 let c=await Channel.open({root,drivers:{cli,api}}),service=await startServer({channel:c,token:'synthetic-token-'.repeat(3)});t.after(()=>service.close());
 const headers={authorization:'Bearer '+'synthetic-token-'.repeat(3),'content-type':'application/json','x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile};
 const post=r=>fetch(service.url+'/v1/tasks',{method:'POST',headers:{...headers,'x-ordiweft-job':r.jobId},body:JSON.stringify(r)});
 const get=id=>fetch(service.url+'/v1/tasks/'+id,{headers}).then(r=>r.json());
 const terminalResult=async id=>{
  for(let attempt=0;attempt<100;attempt++){
   const result=await get(id);
   if(['done','failed','rejected','unknown'].includes(result.state))return result;
   await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.fail('original task did not reach a terminal state: '+id);
 };
 const draft={jobId:'draft',actor:'a'.repeat(64),model,prompt:'synthetic fixture',parameters:{draft:true,duration:5,ratio,resolution:'1080p',watermark:false},channel:'auto'};
 assert.equal((await post(draft)).status,202);const original=await terminalResult('draft');assert.equal(original.state,'done');assert.equal(original.route,'cli');assert.equal(original.draft.ticket,'immutable-ticket');
 if(kling){
  assert.equal(original.draft.expiresAt,expiresAt);
  assert.equal(original.draft.providerModel,providerModel);
  for(const bad of [{providerModel:'Seedance_2.5_draft'},{model:'other'},{route:'api'}])
   assert.equal(await cli.supports({model,sourceJob:'draft',originalDraft:{...original.draft,...bad}}),false);
  await assert.rejects(cli.quote({model,sourceJob:'draft',originalDraft:{...original.draft,expiresAt:1}}),/cli_original_draft_expired/);
 }
 const final={jobId:'final',actor:draft.actor,model,sourceJob:'draft',prompt:'',parameters:{},channel:kling?'cli':'api'};
 assert.equal((await post(final)).status,202);assert.equal((await terminalResult('final')).state,'done');assert.equal(paid,2);assert.equal(apiPaid,0);
 for(const r of [{...final,jobId:'wrong-model',model:kling?'doubao-seedance-2-5-260628':'kling-4.5-preview',channel:'cli'},{...final,jobId:'foreign',actor:'b'.repeat(64)},{...final,jobId:'changed-content',prompt:'new story'}]){await post(r);assert.equal((await terminalResult(r.jobId)).submission,'not_submitted');}
 const protectedFiles=[];
 for(const entry of await fs.readdir(root,{withFileTypes:true}))if(entry.isDirectory()&&/^[a-f0-9]{64}$/.test(entry.name))for(const name of await fs.readdir(path.join(root,entry.name)))protectedFiles.push([path.join(root,entry.name,name),await fs.readFile(path.join(root,entry.name,name))]);
 await service.close();c=await Channel.open({root,drivers:{cli,api}});service=await startServer({channel:c,token:'synthetic-token-'.repeat(3)});
 await post(draft);await post(final);assert.equal((await get('final')).state,'done');assert.equal((await get('draft')).draft.ticket,'immutable-ticket');
 account='changed';assert.equal((await get('final')).state,'done');
 const unknown={...draft,jobId:'unknown-account'};await post(unknown);assert.equal((await terminalResult(unknown.jobId)).submission,'not_submitted');
 for(const [name,bytes]of protectedFiles)assert.deepEqual(await fs.readFile(name),bytes);
 assert.equal(paid,2);assert.equal(apiPaid,0);assert.ok(queries.every(a=>a.includes('draft-run')&&a.includes('draft-thread')||a.includes('final-run')&&a.includes('final-thread')));
});

test('Kling Preview requires live catalog and itemized space pricing for each resolution',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-kling-'));
 const model='kling-4.5-preview',name='Kling 4.5 Preview',scene='web_novel_canvas';
 const entry=(key,name)=>({key,modelId:key,name,scene,kind:'video'});
 const models=[entry('kling_4.0','Kling 4.0')],paid=[];
 let seconds=5,space='0';
 const cli=cliProtocol({stateRoot:root,identity:'cli',teamId:'0',watermark:false,verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:false});
  if(args[1]==='list')return success({models,team_id:'0'});
  if(args[1]==='describe')return success({...specification(args[3]),scene,name,durations:{min:3,max:45,step:1,default:5}});
  if(args[1]==='get')return success({balance:500,unit:'credit',team_id:'0'});
  if(args[1]==='estimate')return success({modelId:args[3],priceStatus:'available',team_id:space,
   billedAmount:seconds,billedUnit:'second',outputSeconds:seconds,estimatedCredits:args.includes('480p')?31:97});
  if(args[0]==='generate-video'){
   paid.push(args);
   return {status:'running',data:{thread_id:'thread',run_id:'run'}};
  }
  assert.fail(args[0]);
 }});
 const channel=await Channel.open({root:path.join(root,'journal'),drivers:{cli,api:{supports:()=>assert.fail('no API fallback')}}});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 const r={model,prompt:'test',actor:'a'.repeat(64),channel:'auto',parameters:{duration:5,resolution:'480p'}};
 assert.equal((await channel.quote(r)).known,false);
 assert.equal((await channel.submit({...r,jobId:'missing'})).errorCode,'cli_model_unavailable');
 assert.equal((await channel.submit({...r,channel:'api',jobId:'api'})).errorCode,'api_model_unconfigured');
 models.push(entry('kling_4.5_preview',name));
 assert.equal(await cli.supports(r),false);
 models.push(entry('kling_4.5_preview_draft',name+'（样片模式）'));
 for(const parameters of [{duration:46},{resolution:'720p'},{draft:'true'},{input_mode:'first_frame'}])
  assert.equal(await cli.supports({...r,parameters}),false);
 assert.equal(await cli.supports({...r,sourceJob:'other'}),false);
 assert.equal(await cli.supports({...r,inputs:{image:['image']}}),false);
 seconds=4;assert.equal((await channel.quote(r)).known,false);
 seconds=5;space='1';assert.equal((await channel.quote(r)).known,false);
 space='0';
 const quote=await cli.quote(r);
 const draft=models.pop();
 assert.equal((await cli.submit({...r,cliQuote:quote})).errorCode,'cli_video_parameters_unavailable');
 models.push(draft);
 assert.equal((await cli.submit({...r,parameters:{resolution:'1080p'},cliQuote:quote})).errorCode,'cli_video_quote_changed');
 assert.equal(paid.length,0);
 for(const [resolution,credits] of [['480p',31],['1080p',97]]){
  const req={...r,jobId:'test-'+resolution,parameters:{resolution,duration:5}};
  const price=await channel.quote(req);
  assert.equal(price.amount,credits);
  assert.equal(price.currency,'JIMENG_CREDIT');
  await channel.submit(req);await channel.pending.get(req.jobId);
  await channel.submit(req);
  const args=paid.at(-1);
  assert.equal(args[2],resolution==='480p'?'kling_4.5_preview_draft':'kling_4.5_preview');
  assert.equal(args[args.indexOf('--resolution')+1],resolution);
  assert.ok(!args.includes('--draft'));
 }
 assert.equal(paid.length,2);
});

test('a paid preview without an authenticated promotion lifetime remains playable but cannot be promoted',async()=>{
 const model='kling-4.5-preview',media={download_url:'https://example.com/preview.mp4'};
 for(const fields of [{draft_task_id:'ticket'},{draft_expires_at_ms:Date.now()+60000},{draft_task_id:'ticket',draft_expires_at_ms:1}]){
  const cli=cliProtocol({identity:'account',teamId:'0',verifyAccount:async()=>{},command:async args=>{
   assert.equal(args[0],'query-result');
   return success({completed:true,run_id:'r',thread_id:'t',videos:[{...media,...fields}]});
  }});
  const o=await cli.observe({runId:'r',threadId:'t',projectId:'p',nodeId:'n',createdAt:Date.now()},{model,parameters:{draft:true}});
  assert.equal(o.state,'done');assert.equal(o.media[0].url,media.download_url);
  assert.equal(o.draft,undefined);assert.equal(o.metadata.draftPromotion,'unavailable');
  assert.equal(await cli.supports({model,sourceJob:'sample',originalDraft:o.draft}),false);
 }
});

test('Seedance 2.6 and Flash bind exact CLI models for quote and submission',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'seedance26-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 for(const [model,key,resolutions] of [['doubao-seedance-2-6-261215','Seedance_2.6',['720p','1080p','4k']],['doubao-seedance-2-6-flash','Seedance_2.6_flash',['720p','1080p']]]){
  const calls=[];
  const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async args=>{
   if(args[0]==='model'){assert.equal(args.at(-1),key);return success({...specification(key),resolutions});}
   if(args[0]==='watermark')return success({enabled:false});
   if(args[1]==='get')return success({balance:1000,unit:'credit',team_id:'0'});
   calls.push(args[args.indexOf('--model')+1]);
   if(args[1]==='estimate')return success({modelId:key,estimatedCredits:45,priceStatus:'available'});
   if(args[0]==='generate-video')return {status:'running',data:{thread_id:'t',run_id:'r'}};
   assert.fail(args[0]);
  }});
  const r={model,jobId:model,prompt:'fixture',parameters:{duration:5,resolution:resolutions.at(-1),input_mode:'text'}};
  assert.equal(await cli.supports({...r,parameters:{resolution:'480p'}}),false);
  assert.equal(await cli.supports({...r,parameters:{draft:true}}),false);
  const cliQuote=await cli.quote(r);assert.equal(cliQuote.known,true);
  assert.equal((await cli.submit({...r,cliQuote})).receipt.runId,'r');
  assert.deepEqual(calls,[key,key]);
 }
});
