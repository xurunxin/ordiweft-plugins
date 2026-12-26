import test from 'node:test';import assert from 'node:assert/strict';import {buildArkBody,arkDriver,cliProtocol} from './drivers.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';

test('only a definitive synchronous output refusal is terminal, never not_submitted',async()=>{
 const model='doubao-seedream-5-0-flash-260915',request={model,prompt:'landscape',parameters:{}};
 const code='OutputImageSensitiveContentDetected';
 const submit=(extra={},status=400,id='req-1')=>arkDriver('test',[model],{fetcher:async()=>
  new Response(JSON.stringify({error:{code,message:'PRIVATE'},...extra}),{status,headers:{'x-request-id':id}})}).submit(request);
 assert.deepEqual(await submit(),{receipt:{requestId:'req-1',httpStatus:400,providerCode:code},
  observation:{state:'failed',errorCode:'output_moderation_blocked'}});
 for(const args of [[{id:'task'}],[{task_id:'task'}],[{data:[{url:'image'}]}],[{data:{}}],
  [{output:{url:'asset'}}],[{images:['asset']}],[{request_id:'other'}],[{error:{code,task_id:'queued'}}],
  [{error:{code,requestId:'other'}}],[{error:{code,message:{url:'image'}}}],[{},500],[{},400,''],[{error:{code:code+'.other'}}]])
  await assert.rejects(submit(...args),/provider_http_/);
});

test('only explicit portrait restrictions get admission guidance; generic policy errors retain their classification',async t=>{
 let error={code:'InputImageSensitiveContentDetected',message:'The input image contains real people.'};
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({error}),{status:400}));
 const driver=arkDriver('synthetic-only',['doubao-seedance-2-0-260128']);
 await assert.rejects(driver.call('POST','/contents/generations/tasks',{}),/portrait_input_restricted/);
 error={code:'InputImageSensitiveContentDetected.PolicyViolation',message:'Real people content violates policy'};
 await assert.rejects(driver.call('POST','/contents/generations/tasks',{}),/provider_http_400/);
 error={code:'InputImageSensitiveContentDetected',message:'Unsafe image content'};
 await assert.rejects(driver.call('POST','/contents/generations/tasks',{}),/provider_http_400/);
});

test('Ark HTTP failures retain bounded vendor code and request ID without copying raw response messages',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({error:{code:'InvalidApiKey',message:'secret credential text'}}),{status:401,headers:{'x-request-id':'request-123'}}));
 const driver=arkDriver('synthetic-only',['doubao-seedream-5-5-261028']);
 await assert.rejects(driver.submit({model:'doubao-seedream-5-5-261028',prompt:'fixture',parameters:{size:'2K'}}),error=>{
  assert.equal(error.code,'provider_http_401');
  assert.deepEqual(error.diagnostic,{httpStatus:401,providerCode:'InvalidApiKey',requestId:'request-123'});
  assert.equal(JSON.stringify(error).includes('secret credential'),false);return true;
 });
});

test('Ark privacy rejection is terminal only for an explicit HTTP 400 without an accepted task',async t=>{
 const code='InputImageSensitiveContentDetected.PrivacyInformation';
 let status=400,body={error:{code,message:'private provider detail'}};
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify(body),{status,headers:{'x-request-id':'original-request'}}));
 const model='doubao-seedance-2-0-260128';
 const driver=arkDriver('synthetic-only',[model]);
 const request={model,capability:'video.generate',prompt:'fixture',parameters:{duration:5}};
 assert.deepEqual(await driver.submit(request),{
  submission:'not_submitted',errorCode:'ark_input_privacy_rejected',
  receipt:{httpStatus:400,providerCode:code,requestId:'original-request'},
 });
 for(const extra of [{task_id:'queued'},{taskId:'queued'},{output:'result'},{data:{url:'img'}}]){
  body={...extra,error:{code}};
  await assert.rejects(driver.submit(request),/provider_http_400/);
 }
 body={id:'accepted-task',error:{code}};
 await assert.rejects(driver.submit(request),/provider_http_400/);
 status=429;
 body={error:{code}};
 await assert.rejects(driver.submit(request),/provider_http_429/);
});

test('Ark reports an explicit reference audio duration rejection without retaining provider text',async()=>{
 const model='doubao-seedance-2-0-260128';
 let response={error:{code:'InvalidParameter',message:'The audio_url duration must be between 2 and 15 seconds. PRIVATE context.'}};
 const driver=arkDriver('synthetic-only',[model],{fetcher:async()=>Response.json(response,{status:400})});
 const request={model,capability:'video.generate',prompt:'fixture',parameters:{duration:5},inputs:{audio:['data:audio/wav;base64,YXVkaW8=']}};
 const rejection=await driver.submit(request);
 assert.equal(rejection.errorCode,'ark_audio_duration_invalid');
 assert.equal(rejection.submission,'not_submitted');
 assert.equal(JSON.stringify(rejection).includes('PRIVATE'),false);
 assert.equal((await driver.submit({...request,inputs:{}})).errorCode,'ark_invalid_parameters');
 response={error:{code:'InvalidParameter',message:'Video duration exceeds the model limit.'}};
 assert.equal((await driver.submit(request)).errorCode,'ark_invalid_parameters');
 response={id:'accepted-task',error:{code:'InvalidParameter',message:'Reference audio duration is too long.'}};
 await assert.rejects(driver.submit(request),/provider_http_400/);
});

test('CLI generation reuses a prepared resource reference instead of uploading the original image again',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-resource-')),calls=[];
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:true,teamId:'0',verifyAccount:async()=>{},command:async args=>{calls.push(args);return args[0]==='watermark'?success({enabled:true}):success({thread_id:'original',run_id:'original'})}});
 const digest=createHash('sha256').update('image').digest('hex');
 await cli.submit({jobId:'resource-reference',model:'doubao-seedream-5-5-261028',prompt:'fixture',parameters:{size:'1.5K',aspect_ratio:'1:1'},inputs:{image:['data:image/png;base64,aW1hZ2U=']},cliResourceInputs:{[digest]:'resource:original-team-asset'}});
 const paid=calls.find(args=>args[0]==='generate-image');assert.ok(paid);assert.equal(paid[paid.indexOf('--image')+1],'resource:original-team-asset');
 assert.deepEqual(await fs.readdir(path.join(root,'inputs-'+createHash('sha256').update('resource-reference').digest('hex'))),[]);
});
test('Ark final body uses only original draft and fixed final specification',()=>{
 const body=buildArkBody({model:'doubao-seedance-2-5-260628',sourceJob:'source',originalDraft:{ticket:'original'},parameters:{watermark:true}});
 assert.deepEqual(body,{model:'doubao-seedance-2-5-260628',content:[{type:'draft_task',draft_task:{id:'original'}}],resolution:'1080p',output_format:'mp4',watermark:true});
});

function cliFixture(reply){
 const calls=[];
 const cli=cliProtocol({command:async args=>{calls.push(args);return reply(args)},verifyAccount:async()=>{},identity:'synthetic-cli',watermark:true,teamId:'0',stateRoot:''});
 return {cli,calls};
}
const success=data=>({status:'success',context:{teamId:'0'},data});

test('Seedance multimodal submissions preserve original audio order and bypass an incompatible CLI before submission',async t=>{
 const image='data:image/png;base64,aW1hZ2U=',audio=['data:audio/wav;base64,Zmlyc3Q=','data:audio/mpeg;base64,c2Vjb25k'];
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(String(url),'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks');
  sent.push(JSON.parse(options.body));
  return new Response(JSON.stringify({id:'original-seedance-'+sent.length}),{status:200});
 });
 const {cli,calls}=cliFixture(()=>assert.fail('audio reference must not be discarded to call CLI'));
 for(const model of ['doubao-seedance-2-0-260128','doubao-seedance-2-5-260628']){
  const request={model,prompt:'Match the original voices',parameters:{input_mode:'reference',generate_audio:true},inputs:{image:[image],video:[],audio}};
  assert.equal(await cli.supports(request),false);
  const driver=arkDriver('synthetic-key',[model]);
  const result=await driver.submit(request);
  assert.equal(result.receipt.id,'original-seedance-'+sent.length);
  const body=sent.at(-1);
  assert.equal(body.generate_audio,true);
  assert.deepEqual(body.content.filter(c=>c.type==='audio_url'),audio.map(url=>({type:'audio_url',role:'reference_audio',audio_url:{url}})));
  assert.equal(body.content.find(c=>c.type==='image_url').image_url.url,image);
 }
 assert.equal(sent.length,2);
 assert.equal(calls.length,0);
});
test('sound preferences are never discarded to fit a CLI without an audio control',async()=>{
 const {cli,calls}=cliFixture(()=>assert.fail('unsupported sound control must not call CLI'));
 for(const generate_audio of [false,true]){
  const request={model:'doubao-seedance-2-5-260628',prompt:'fixture',parameters:{generate_audio}};
  assert.equal(await cli.supports(request),false);
  assert.equal(buildArkBody(request).generate_audio,generate_audio);
 }
 assert.equal(calls.length,0);
});
test('CLI formal receipt captures its original thread once, resolves original asset IDs, never follows latest node result',async()=>{
 const {cli,calls}=cliFixture(args=>{
  if(args[0]==='node')return success({nodeId:'final-node',state:{runId:'original-run',threadId:'original-thread'}});
  if(args[0]==='query-result')return success({completed:true,status:'succeeded',videos:[{assetId:'original-asset',output_path:'C:/untrusted.mp4'}]});
  if(args[0]==='resource')return success({assetId:'original-asset',type:'video',previewUrl:'https://example.com/original.mp4'});
  assert.fail('unexpected command');
 });
 const receipt={projectId:'project',nodeId:'final-node',runId:'original-run',createdAt:1};
 const first=await cli.observe(receipt,{parameters:{}});
 assert.equal(first.state,'done');assert.equal(first.receiptThreadId,'original-thread');assert.equal(first.media[0].url,'https://example.com/original.mp4');
 calls.length=0;
 await cli.observe({...receipt,threadId:first.receiptThreadId},{parameters:{}});
 assert.deepEqual(calls[0],['query-result','--thread-id','original-thread','--run-id','original-run','--wait','0']);
 assert.equal(calls.some(args=>args[0]==='node'),false);
});
test('CLI refuses another run, wrong asset, or completed output without transferable media',async()=>{
 let mode='wrong-run';
 const {cli,calls}=cliFixture(args=>{
  if(args[0]==='node')return success({nodeId:'node',state:{runId:'replacement',threadId:'replacement-thread'}});
  if(args[0]==='query-result')return success({completed:true,videos:[mode==='local-only'?{output_path:'C:/local.mp4'}:{assetId:'original'}]});
  return success({assetId:'replacement',type:'video',previewUrl:'https://example.com/replacement.mp4'});
 });
 const receipt={projectId:'project',nodeId:'node',runId:'original-run'};
 await assert.rejects(cli.observe(receipt,{parameters:{}}),/cli_original_result_unconfirmed/);
 assert.equal(calls.length,1);
 mode='wrong-asset';let result=await cli.observe({...receipt,threadId:'original-thread'},{parameters:{}});
 assert.equal(result.state,'unknown');assert.equal(result.receiptThreadId,'original-thread');assert.equal(result.media,undefined);
 mode='local-only';result=await cli.observe({...receipt,threadId:'original-thread'},{parameters:{}});
 assert.equal(result.state,'unknown');assert.equal(calls.some(args=>args.includes('download')||args.includes('run')),false);
});
test('CLI Draft provenance keeps the documented draft ticket separate from original run identity',async()=>{
 const {cli}=cliFixture(()=>success({completed:true,videos:[{url:'https://example.com/draft.mp4',draft_task_id:'draft-ticket'}]}));
 const result=await cli.observe({projectId:'project',nodeId:'draft-node',threadId:'thread',runId:'draft-run',createdAt:123},{model:'doubao-seedance-2-5-260628',parameters:{draft:true}});
 assert.equal(result.draft.ticket,'draft-ticket');assert.equal(result.draft.runId,'draft-run');assert.equal(result.draft.nodeId,'draft-node');assert.equal(result.draft.threadId,'thread');
 assert.equal(await cli.supports({model:'doubao-seedance-2-5-260628',parameters:{input_mode:'first_frame'}}),false);
});
test('CLI formal quotation rejects changed Draft or previously submitted final node; quoted config remains pinned',async()=>{
 let changedDraft=true,usedFinal=false,changedFinal=false,created=true;let runs=0;
 const config={type:'video',generation:{draftTaskId:'draft-ticket'}};
 const {cli,calls}=cliFixture(args=>{
  if(args[0]==='watermark')return success({enabled:true});
  if(args[0]==='credit'&&args[1]==='get')return success({balance:100,unit:'credit',team_id:'0'});
  if(args[0]==='credit')return success({items:[{nodeId:'final',modelId:'Seedance_2.5_draft',priceStatus:'reference',estimatedCredits:45}],unknownCount:0,affordable:true});
  if(args[1]==='finalize')return success([{nodeId:'final',created}]);
  if(args[0]==='generate-video'){runs++;return success({thread_id:'final-thread',run_id:'final-run',projectId:'paid-project',nodeId:'paid-node'})}
  if(args.includes('draft'))return success({nodeId:'draft',state:{runId:changedDraft?'new-run':'draft-run',threadId:'thread'}});
  return success({nodeId:'final',config:changedFinal?{...config,name:'changed'}:config,state:usedFinal?{runId:'paid-before'}:{}});
 });
 const request={sourceJob:'source',model:'doubao-seedance-2-5-260628',originalDraft:{projectId:'project',nodeId:'draft',ticket:'draft-ticket',runId:'draft-run',threadId:'thread',expiresAt:Date.now()+60000}};
 await assert.rejects(cli.quote(request),/cli_original_draft_changed/);assert.equal(calls.some(args=>args[1]==='finalize'),false);
 changedDraft=false;usedFinal=true;await assert.rejects(cli.quote(request),/cli_final_node_already_submitted/);
 usedFinal=false;const quote=await cli.quote(request);assert.equal(quote.known,true);
 created=false;await assert.rejects(cli.quote(request),/cli_final_node_origin_unconfirmed/);
 assert.equal((await cli.quote({...request,previousFinalNodes:[quote.finalNode]})).known,true);
 changedFinal=true;await assert.rejects(cli.validate({...request,finalNode:quote.finalNode}),/cli_final_node_changed/);const rejected=await cli.submit({...request,finalNode:quote.finalNode});assert.equal(rejected.submission,'not_submitted');assert.equal(rejected.errorCode,'cli_final_node_changed');assert.equal(runs,0);
 changedFinal=false;const submitted=await cli.submit({...request,finalNode:quote.finalNode,cliQuote:quote});assert.equal(submitted.receipt.runId,'final-run');assert.equal(submitted.receipt.nodeId,'paid-node');assert.equal(runs,1);
 const paid=calls.find(args=>args[0]==='generate-video');assert.deepEqual(paid,['generate-video','--model','Seedance_2.5_draft','--draft-task-id','draft-ticket','--wait','0']);assert.equal(calls.some(args=>args[1]==='run'),false);
});
test('CLI affordability without a known numeric price remains unknown',async()=>{
 let price={affordable:true};const {cli}=cliFixture(args=>args[0]==='watermark'?success({enabled:true}):args[0]==='credit'&&args[1]==='get'?success({balance:40,unit:'credit',team_id:'0'}):success(price));
 const r={model:'doubao-seedream-5-5-261028',parameters:{size:'1.5K',aspect_ratio:'1:1'}};
 assert.equal((await cli.quote(r)).known,false);
 price={affordable:true,estimatedCredits:45,priceStatus:'unknown'};assert.equal((await cli.quote(r)).known,false);
 price={affordable:false,estimatedCredits:45,priceStatus:'reference'};const quote=await cli.quote(r);assert.equal(quote.known,true);assert.equal(quote.affordable,false);
});

test('model-only reference affordability uses the original space wallet when the quote has no balance',async()=>{
 let balance=40,unit='credit',team='0',price={modelId:'seedream_5.5',affordable:false,estimatedCredits:4,priceStatus:'reference'};
 const {cli}=cliFixture(args=>{
  if(args[0]==='watermark')return success({enabled:true});
  if(args[0]==='credit'&&args[1]==='get')return success({balance,unit,team_id:team});
  return success(price);
 });
 const r={model:'doubao-seedream-5-5-261028',parameters:{resolution:'1.5K',ratio:'1:1'}};
 let q=await cli.quote(r);assert.equal(q.known,true);assert.equal(q.affordable,true);assert.equal(q.availableCredits,40);
 balance=3;q=await cli.quote(r);assert.equal(q.known,true);assert.equal(q.affordable,false);
 balance=40;unit='other';assert.equal((await cli.quote(r)).known,false);
 unit='credit';team='different';assert.equal((await cli.quote(r)).known,false);
 team='0';price={...price,balance:40};assert.equal((await cli.quote(r)).known,false);
});

test('API image size/ratio map to CLI options only when the selected CLI model supports them',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-image-map-')),calls=[];let watermark=true;
 const cli=cliProtocol({command:async args=>{
  calls.push(args);
  if(args[0]==='watermark')return success({enabled:watermark});
  if(args[0]==='model')return success({modelId:'seedream_5.5',type:'image',team_id:'0',resolutions:['1.5K','2K'],ratios:['1:1','16:9'],ratioOptional:true,references:{image:10,total:10}});
  return success({thread_id:'original-thread',run_id:'original-run',projectId:'project',nodeId:'node'});
 },verifyAccount:async()=>{},identity:'fixture',watermark:true,teamId:'0',stateRoot:root});
 const r={jobId:'mapping',model:'doubao-seedream-5-5-261028',prompt:'fixture',count:1,parameters:{size:'1.5K',aspect_ratio:'1:1',watermark:true}};
 assert.equal(await cli.supports(r),true);
 for(const parameters of [{...r.parameters,size:'custom',width:1536,height:1536},{...r.parameters,output_format:'png'},{...r.parameters,background:'transparent'},{...r.parameters,layer_decomposition:true},{...r.parameters,size:'4K'},{...r.parameters,aspect_ratio:'3:2'},{...r.parameters,resolution:'2K'},{...r.parameters,seed:1},{...r.parameters,draft:true}])assert.equal(await cli.supports({...r,parameters}),false);
 await cli.submit(r);const paid=calls.find(args=>args[0]==='generate-image');assert.equal(paid[paid.indexOf('--resolution')+1],'1.5K');assert.equal(paid[paid.indexOf('--ratio')+1],'1:1');assert.equal(paid[paid.indexOf('--generate-image-count')+1],'1');
 const body=buildArkBody({...r,parameters:{resolution:'1.5K',ratio:'1:1',watermark:true}});
 assert.equal(body.size,'1536x1536');assert.equal('ratio'in body,false);assert.equal('resolution'in body,false);
 watermark=false;const rejected=await cli.submit({...r,jobId:'changed-watermark'});assert.equal(rejected.submission,'not_submitted');assert.equal(rejected.errorCode,'cli_watermark_changed');assert.equal(calls.filter(args=>args[0]==='generate-image').length,1);
});
test('Ark preserves image roles and rejects private video bytes before any paid submission',()=>{
 const r={model:'doubao-seedance-2-5-260628',prompt:'fixture',parameters:{input_mode:'first_last_frame',draft:true},inputs:{image:['data:image/png;base64,YQ==','data:image/png;base64,Yg==']}};
 const body=buildArkBody(r);assert.equal(body.content[1].role,'first_frame');assert.equal(body.content[2].role,'last_frame');assert.equal(body.resolution,'480p');assert.equal(body.draft,true);assert.equal('input_mode'in body,false);
 assert.throws(()=>buildArkBody({...r,inputs:{video:['data:video/mp4;base64,YQ==']}}),/public_video_reference_required/);
});

test('only Seedance 2.5 sends the task type for a video extension',()=>{
 const prompt='Continue the action from the end of video 1';
 const inputs={video:['https://example.com/source.mp4']};
 const parameters={input_mode:'extend',ratio:'adaptive',duration:5};
 for(const [model,expected] of [['doubao-seedance-2-5-260628','extend'],['doubao-seedance-2-5-flash-261115','extend'],['doubao-seedance-2-0-260128',undefined]]){
  const body=buildArkBody({model,prompt,parameters,inputs});
  assert.equal(body.omni_reference_task_type,expected);
  assert.deepEqual(body.content,[{type:'text',text:prompt},{type:'video_url',role:'reference_video',video_url:{url:inputs.video[0]}}]);
 }
});

test('partial or contradictory CLI rejection and task-not-found never prove non-submission; parsed original response is retained',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-submit-status-'));let response,queries=0;
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:true,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:true});
  if(args[0]==='query-result'){queries++;return {status:'error',error:{code:'16027',submitted:null}}}
  return response;
 }});
 const ids={thread_id:'original-thread',run_id:'original-run'};
 const variants=[{status:'error',error:{code:'SUBMIT_REJECTED',submitted:null},data:{...ids,submissionRejected:true,submissionStatus:'rejected'}},{status:'error',error:{code:'SUBMIT_REJECTED',submitted:false},data:ids},{status:'success',data:{...ids,submissionRejected:true,submissionStatus:'rejected'}},{status:'success',data:{}}];
 for(const [i,out]of variants.entries()){
  response=out;const result=await cli.submit({jobId:'ambiguous-'+i,model:'doubao-seedream-5-5-261028',prompt:'fixture',parameters:{size:'1.5K',aspect_ratio:'1:1'}});
  assert.equal(result.submission,'unknown');assert.deepEqual(result.receipt.submission,out);
  assert.equal((await cli.observe(result.receipt,{parameters:{}})).state,'unknown');
 }
 assert.equal(queries,3);
});

test('official running envelope is accepted, original IDs stay pinned and completed image uses download_url',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-running-'));let completed=false,changed=false,contradictory=false,generated=0,resources=0;
 const ids={thread_id:'original-thread',run_id:'original-run'};
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:true,teamId:'0',verifyAccount:async()=>{},command:async args=>{
  if(args[0]==='watermark')return success({enabled:true});
  if(args[0]==='generate-image'){generated++;return {status:'running',error:null,data:{...ids,completed:false,status:'running'}}}
  if(args[0]==='resource'){resources++;throw Error('Original download URL must be used')}
  return {status:completed?'success':'running',error:contradictory?{code:'error'}:null,data:{...ids,run_id:changed?'replacement-run':ids.run_id,completed,status:completed?'succeeded':'running',images:completed?[{assetId:'asset',download_url:'https://example.com/original-image.jpeg'}]:[]}};
 }});
 const r={jobId:'original-running',model:'doubao-seedream-5-5-261028',prompt:'fixture',parameters:{size:'1.5K',aspect_ratio:'1:1'}};
 const submitted=await cli.submit(r);assert.notEqual(submitted.submission,'unknown');assert.equal((await cli.observe(submitted.receipt,r)).state,'running');
 completed=true;changed=true;assert.equal((await cli.observe(submitted.receipt,r)).state,'unknown');
 changed=false;contradictory=true;assert.equal((await cli.observe(submitted.receipt,r)).state,'unknown');
 contradictory=false;const observed=await cli.observe(submitted.receipt,r);assert.equal(observed.state,'done');assert.equal(observed.media[0].url,'https://example.com/original-image.jpeg');assert.equal(generated,1);assert.equal(resources,0);
});

test('provider response bytes are bounded while streaming, before constructing the JSON text',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original});let canceled=false,pulls=0;
 globalThis.fetch=async()=>new Response(new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(1<<20))},cancel(){canceled=true}}));
 await assert.rejects(arkDriver('synthetic-only',[]).call('GET','/contents/generations/tasks/original'),/provider_response_oversize/);
 assert.equal(canceled,true);assert.ok(pulls<=4);
 globalThis.fetch=async()=>new Response(JSON.stringify({id:'original'}));
 assert.deepEqual(await arkDriver('synthetic-only',[]).call('GET','/contents/generations/tasks/original'),{id:'original'});
});
