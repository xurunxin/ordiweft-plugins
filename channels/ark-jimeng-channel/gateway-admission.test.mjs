import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Channel} from './channel.mjs';
import {arkDriver,cliProtocol} from './drivers.mjs';
import {startServer} from './server.mjs';
import {gatewayFixture,assertProbeFences,subscriptionGrant} from '../gateway-admission-fixture.mjs';

test('Jimeng quote is account-bound, read-only, and keeps a blocked price without Ark fallback',async t=>{
 let affordable=true,submitted=0,apiQuotes=0;
 const cli={identity:'synthetic',supports:()=>true,quote:async()=>({known:true,affordable,estimatedCredits:4}),
  submit:()=>{submitted++;}};
 const api={identity:'synthetic-api',supports:()=>true,submit:()=>{submitted++;},
  quote:async()=>{apiQuotes++;return {known:true,amount:1.25,currency:'CNY',expiresAt:Date.now()+60000};}};
 const fixture=await gatewayFixture(t,{Channel,startServer,drivers:{cli,api},model:'seedance',apiPurpose:'ark-api'});
 const {channel,post,probe,apiGrant}=fixture;
 await assertProbeFences(fixture);
 assert.equal((await post(subscriptionGrant)).body.gatewayAdmission,undefined);
 assert.deepEqual((await probe()).gatewayAdmission,{state:'ready',active:0,limit:2});
 affordable=false;
 const q=await probe();
 assert.equal(q.route,'cli');assert.equal(q.amount,4);assert.equal(q.gatewayAdmission.state,'balance');
 assert.equal(apiQuotes,0);
 affordable=true;
 for(const id of ['x','y'])channel.records.set(id,{id,route:'cli',state:'running',observedAt:Date.now()});
 const full=await probe({},{channel:'cli'});
 assert.equal(full.amount,4);assert.deepEqual(full.gatewayAdmission,{state:'capacity',active:2,limit:2});
 channel.records.clear();
 channel.records.set('api',{id:'api',route:'api',state:'running',observedAt:Date.now()});
 const paid=await probe(apiGrant);
 assert.equal(paid.route,'api');assert.equal(paid.amount,1.25);
 assert.deepEqual(paid.gatewayAdmission,{state:'capacity',active:1,limit:1});
 channel.records.clear();
 cli.quote=()=>{throw Error('private provider detail');};
 const failed=await probe();
 assert.equal(failed.gatewayAdmission.state,'unknown');assert.equal(failed.known,false);
 assert.doesNotMatch(JSON.stringify(failed),/private provider detail/);
 cli.supports=()=>false;
 assert.equal((await probe()).gatewayAdmission.state,'unavailable');
 assert.equal(channel.records.size,0);
 cli.supports=()=>true;cli.quote=()=>({known:true,estimatedCredits:4,affordable:false});
 const task=await post(subscriptionGrant,{jobId:'fixed'},'/v1/tasks');
 assert.equal(task.status,202);
 await Promise.all([...channel.admitting.values()].map(entry=>entry.prepared));
 assert.equal(channel.records.get('fixed').errorCode,'cli_credits');
 assert.equal(submitted,0);
});

const model='doubao-seedance-2-5-260628';
const seedance={jobId:'seedance-fault',parameters:{watermark:false,duration:5,ratio:'16:9',resolution:'720p',draft:false,input_mode:'text'}};

async function seedanceFixture(t){
 const stateRoot=await fs.mkdtemp(path.join(os.tmpdir(),'mock-jimeng-'));
 t.after(()=>fs.rm(stateRoot,{recursive:true,force:true}));
 const posts=[];
 const cloud={balance:9,cli:()=>({status:'running',data:{thread_id:'original-thread',run_id:'original-run'}}),
  api:()=>Response.json({id:'original-ark'})};
 const cli=cliProtocol({stateRoot,identity:'mock',teamId:'0',watermark:false,verifyAccount:async()=>{},command:async args=>{
  const success=data=>({status:'success',context:{teamId:'0'},data});
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model')return success({modelId:args.at(-1),type:'video',team_id:'0',resolutions:['720p'],defaultResolution:'720p',
   ratios:['16:9'],ratioOptional:true,durations:{min:4,max:30,step:1,default:5},references:{image:30,total:50}});
  if(args[0]==='credit'&&args[1]==='get')return success({unit:'credit',team_id:'0',balance:cloud.balance});
  if(args[0]==='credit'&&args[1]==='estimate')return success({modelId:args[args.indexOf('--model')+1],priceStatus:'reference',estimatedCredits:4});
  if(args[0]==='generate-video'){posts.push('cli');return cloud.cli();}
  throw Error('Unexpected CLI request');
 }});
 const api=arkDriver('synthetic',[model],{fetcher:async(url,init)=>{
  posts.push('api');
  assert.equal(init.method,'POST');assert.ok(url.endsWith('/contents/generations/tasks'));
  return cloud.api();
 }});
 return {...await gatewayFixture(t,{Channel,startServer,drivers:{cli,api},model,apiPurpose:'ark-api'}),cloud,posts};
}

for(const state of ['capacity','balance','unknown']){
 test('Seedance synthetic '+state+' keeps a fixed account and lets auto route only on confirmed shortages',async t=>{
  const {channel,posts,cloud,probe,submitAndReplay}=await seedanceFixture(t);
  assert.equal((await probe(subscriptionGrant,seedance)).gatewayAdmission.state,'ready');
  if(state==='capacity'){
   for(const id of ['lane-a','lane-b'])channel.records.set(id,{id,state:'running',observedAt:Date.now(),route:'cli',request:{model}});
  }else cloud.balance=state==='balance'?0:null;
  assert.equal((await probe(subscriptionGrant,seedance)).gatewayAdmission.state,state);
  const fixed=await submitAndReplay(subscriptionGrant,{...seedance,jobId:'fixed'});
  assert.equal(fixed.submission,'not_submitted');assert.deepEqual(posts,[]);
  const auto=await submitAndReplay({},seedance);
  if(state==='unknown'){
   assert.equal(auto.submission,'not_submitted');assert.deepEqual(posts,[]);
  }else{
   assert.equal(auto.route,'api');assert.equal(auto.receipt.id,'original-ark');
   assert.deepEqual(posts,['api']);
  }
 });
}

const timeout=()=>{throw new DOMException('synthetic deadline','TimeoutError');};
const disconnect=()=>{throw new TypeError('synthetic connection reset after POST');};
for(const [route,reason,reply,state] of [
 ['cli','timeout',timeout,'unknown'],['cli','disconnect',disconnect,'unknown'],
 ['cli','missing receipt',()=>({status:'success',data:{}}),'unknown'],
 ['cli','explicit refusal',()=>({status:'error',error:{code:'SUBMIT_REJECTED',submitted:false},data:{submissionRejected:true,submissionStatus:'rejected'}}),'rejected'],
 ['api','timeout',timeout,'unknown'],['api','disconnect',disconnect,'unknown'],
 ['api','empty response',()=>Response.json({}),'unknown'],
 ['api','overdue account',()=>Response.json({error:{code:'AccountOverdueError'}},{status:402}),'rejected'],
 ['api','conflicting task',()=>Response.json({id:'possible',error:{code:'AccountOverdueError'}},{status:402}),'unknown'],
]){
 test('Seedance '+route+' '+reason+' cannot trigger a second submission',async t=>{
  const {cloud,posts,apiGrant,submitAndReplay}=await seedanceFixture(t);
  cloud[route]=reply;
  const result=await submitAndReplay(route==='api'?apiGrant:{},seedance);
  assert.equal(result.route,route);assert.equal(result.state,state);
  assert.equal(result.submission,state==='unknown'?'unknown':'not_submitted');
  assert.deepEqual(posts,[route]);
 });
}
