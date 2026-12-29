import assert from 'node:assert/strict';
import test from 'node:test';
import {Channel} from './channel.mjs';
import {startServer} from './server.mjs';
import {officialDriver,subscriptionDriver} from './drivers.mjs';
import {gatewayFixture,assertProbeFences,subscriptionGrant} from '../gateway-admission-fixture.mjs';

const model='MiniMax-H3-auto';
const ready={available:true,bucket:'MiniMax-H3',balance:9,cost:4,used:0,limit:1};

test('Design quotes keep prices with exhausted credits and model slots, without a second dispatch',async t=>{
 let info=ready,apiCalls=0,designCalls=0;
 const subscription={identity:'fixture',ratePlan:'plus-annual',supports:()=>true,validate:()=>{},
  preflight:()=>info,submit:()=>{designCalls++;return {submission:'not_submitted',receipt:{status:400,code:1008},errorCode:'insufficient_balance'};}};
 const api={identity:'fixture-api',supports:()=>true,quote:()=>{apiCalls++;return {known:false};},submit:()=>{apiCalls++;}};
 const fixture=await gatewayFixture(t,{Channel,startServer,drivers:{subscription,api},model,apiPurpose:'minimax-video'});
 const {post,probe,channel,apiGrant}=fixture;
 await assertProbeFences(fixture);
 assert.deepEqual((await probe()).gatewayAdmission,{state:'ready',active:0,limit:1});
 info={...ready,used:1};
 const legacy=(await post(subscriptionGrant)).body;
 assert.equal(legacy.gatewayAdmission,undefined);assert.equal(legacy.known,false);
 const full=await probe();
 assert.equal(full.route,'subscription');assert.equal(full.amount,4);
 assert.deepEqual(full.gatewayAdmission,{state:'capacity',active:1,limit:1});
 assert.ok(full.expiresAt<=full.observedAt+60000);
 info=ready;
 const local={id:'reserved',route:'subscription',request:{model},state:'dispatching',observedAt:Date.now(),modelBucket:ready.bucket,quote:{cost:6}};
 channel.records.set(local.id,local);
 assert.equal((await probe()).gatewayAdmission.state,'balance');
 local.submission='accepted';
 assert.equal((await probe()).gatewayAdmission.state,'capacity');
 info={...ready,limit:null};
 assert.deepEqual((await probe()).gatewayAdmission,{state:'ready',active:1,limit:2});
 channel.records.clear();
 info={...ready,balance:1};
 const blocked=await probe({},{channel:'subscription'});
 assert.equal(blocked.amount,4);assert.equal(blocked.gatewayAdmission.state,'balance');
 assert.equal(blocked.referenceCNY,0.01834);assert.equal(Object.hasOwn(blocked,'balance'),false);
 info={...ready,balance:NaN};
 assert.equal((await probe()).gatewayAdmission.state,'unknown');
 info={...ready,used:undefined};
 assert.equal((await probe()).gatewayAdmission.state,'unknown');
 info={available:false,reason:'subscription_model_unavailable'};
 assert.equal((await probe()).gatewayAdmission.state,'unavailable');
 subscription.preflight=()=>{throw Error('private provider detail');};
 const failed=await probe();
 assert.equal(failed.gatewayAdmission.state,'unknown');assert.doesNotMatch(JSON.stringify(failed),/private provider detail/);
 assert.equal(channel.records.size,0);
 assert.equal(apiCalls,0);assert.equal(designCalls,0);
 subscription.preflight=()=>ready;
 const task=await post(subscriptionGrant,{jobId:'pinned'},'/v1/tasks');
 assert.equal(task.status,202);
 await Promise.all(channel.preparing);await Promise.all(channel.pending.values());
 assert.equal(channel.records.get('pinned').errorCode,'insufficient_balance');
 assert.equal(designCalls,1);assert.equal(apiCalls,0);
 subscription.submit=()=>{designCalls++;return {submission:'not_submitted',errorCode:'insufficient_balance'};};
 const ambiguous=await fixture.submitAndReplay({},{jobId:'missing-quota-receipt'});
 assert.equal(ambiguous.submission,'unknown');assert.equal(ambiguous.state,'unknown');
 assert.equal(designCalls,2);assert.equal(apiCalls,0);
 const unpriced=await probe(apiGrant);
 assert.equal(unpriced.route,'api');assert.equal(unpriced.known,false);
 assert.deepEqual(unpriced.gatewayAdmission,{state:'ready',active:0,limit:1});
});

test('official video cooldown is visible without consuming an additional upstream request',async t=>{
 let calls=0;
 const api=officialDriver({videoKey:'synthetic',fetcher:async()=>{
  calls++;return Response.json({},{status:429,headers:{'Retry-After':'120'}});
 }});
 const {probe,apiGrant,channel}=await gatewayFixture(t,{Channel,startServer,drivers:{subscription:{},api},model,apiPurpose:'minimax-video'});
 const now=Date.now();
 const rejection=await api.submit({model,jobId:'prior',prompt:'fixture',channel:'api',parameters:{input_mode:'text',resolution:'768P',duration:5,ratio:'16:9'},inputs:{}});
 assert.equal(rejection.errorCode,'official_rate_limited');
 const {gatewayAdmission:first}=await probe(apiGrant);
 assert.equal(first.state,'capacity');assert.ok(first.retryAt>=now+120000);
 assert.deepEqual((await probe(apiGrant)).gatewayAdmission,first);
 assert.equal(calls,1);assert.equal(channel.records.size,0);
});

const h3={jobId:'h3-fault',parameters:{input_mode:'text',resolution:'768P',ratio:'16:9',duration:5}};
const disconnect=()=>{throw new TypeError('synthetic connection reset after POST');};
const timeout=()=>{throw new DOMException('synthetic deadline','TimeoutError');};
const rejected=(body,status=429)=>()=>Response.json(body,{status,headers:{'Retry-After':'0'}});

async function h3Fixture(t){
 const posts=[];
 const cloud={balance:90,used:0,design:()=>Response.json({task_id:'design-original'}),official:()=>Response.json({task_id:'api-original'})};
 const subscription=subscriptionDriver({token:'synthetic',userID:'mock',fetcher:async(url,init)=>{
  if(new URL(url).pathname===cloud.faultPath)return new Response(cloud.fault);
  switch(new URL(url).pathname){
   case '/api/v1/models/config':return Response.json({videoModels:[{id:'MiniMax-H3',backend:'minimax_v3'}]});
   case '/api/v1/credit/balance':return Response.json({total_credit:cloud.balance});
   case '/api/v1/models/concurrency/limits':return Response.json({items:[{model:'MiniMax-H3',total_concurrency:1}]});
   case '/api/v1/models/concurrency/usage':return Response.json({items:[{model:'MiniMax-H3',used_concurrency:cloud.used}]});
   case '/api/v1/credit/calculate-cost':return Response.json({estimated_credits:40});
   case '/api/v1/video/minimax-v3/generate':
    posts.push(['subscription',init.headers['X-Submission-Id']]);return cloud.design();
   default:throw Error('Unexpected Design request');
  }
 }});
 const api=officialDriver({videoKey:'synthetic',fetcher:async(url,init)=>{
  posts.push(['api',init.headers['X-Submission-Id']]);
  assert.equal(new URL(url).pathname,'/v2/video_generation');
  return cloud.official();
 }});
 return {...await gatewayFixture(t,{Channel,startServer,drivers:{subscription,api},model,apiPurpose:'minimax-video'}),cloud,posts};
}

for(const [path,fault] of [
 ['credit/balance','{"total_credit":90,"total_credit":0}'],
 ['credit/calculate-cost','{"estimated_credits":200,"error_code":401}'],
 ['models/concurrency/limits','{"items":[{"model":"MiniMax-H3","total_concurrency":5,"total_concurrency":0}]}'],
 ['models/concurrency/usage','{"items":[{"model":"MiniMax-H3","used_concurrency":0,"used_concurrency":1}]}'],
]){
 test('H3 ambiguous '+path+' cannot cause a paid auto fallback',async t=>{
  const {cloud,posts,probe,submitAndReplay}=await h3Fixture(t);
  Object.assign(cloud,{faultPath:'/api/v1/'+path,fault});
  assert.equal((await probe(subscriptionGrant,h3)).gatewayAdmission.state,'unknown');
  assert.equal((await submitAndReplay({},h3)).submission,'not_submitted');
  assert.deepEqual(posts,[]);
 });
}

for(const [state,values] of [['capacity',{used:1}],['balance',{balance:2}],['unknown',{balance:null}]]){
 test('H3 synthetic '+state+' only permits legacy auto routing on confirmed shortages',async t=>{
  const {cloud,posts,probe,submitAndReplay}=await h3Fixture(t);
  assert.equal((await probe(subscriptionGrant,h3)).gatewayAdmission.state,'ready');
  Object.assign(cloud,values);
  assert.equal((await probe(subscriptionGrant,h3)).gatewayAdmission.state,state);
  const fixed=await submitAndReplay(subscriptionGrant,{...h3,jobId:'fixed'});
  assert.equal(fixed.submission,'not_submitted');
  assert.deepEqual(posts,[]);
  const auto=await submitAndReplay({},h3);
  if(state==='unknown'){
   assert.equal(auto.submission,'not_submitted');assert.deepEqual(posts,[]);
  }else{
   assert.equal(auto.route,'api');assert.equal(auto.receipt.id,'api-original');
   assert.deepEqual(posts,[['api',h3.jobId]]);
  }
 });
}

for(const [name,reply] of [
 ['balance',rejected({base_resp:{status_code:1008}},400)],
 ['concurrency',rejected({error_code:'concurrency_limit'})],
]){
 test('H3 confirmed '+name+' rejection keeps a fixed Design route and lets auto fall back once',async t=>{
  const {cloud,posts,submitAndReplay}=await h3Fixture(t);
  cloud.design=reply;
  const fixed=await submitAndReplay({},{...h3,jobId:'fixed',channel:'subscription'});
  assert.equal(fixed.state,'rejected');assert.equal(fixed.submission,'not_submitted');
  const auto=await submitAndReplay({},h3);
  assert.equal(auto.route,'api');assert.equal(auto.receipt.id,'api-original');
  assert.equal(auto.rejection.route,'subscription');
  assert.deepEqual(posts,[['subscription','fixed'],['subscription',h3.jobId],['api',h3.jobId]]);
 });
}

for(const [name,reply] of [
 ['timeout',timeout],['disconnect',disconnect],['empty receipt',()=>Response.json({})],
 ['unavailable with quota code',rejected({error_code:'concurrency_limit'},503)],
 ['nested task and quota code',rejected({error_code:'concurrency_limit',data:{task_id:'issued'}})],
 ['conflicting codes',rejected({error_code:1045,base_resp:{status_code:1008}})],
 ['wrong balance status',rejected({error_code:1008},429)],
 ['wrong capacity status',rejected({error_code:1045},402)],
 ['scalar error',rejected({error_code:1045,error:'possible receipt'},429)],
 ['incompatible error type',rejected({error_code:1045,error:{type:'authentication_error'}},429)],
 ['inconsistent request IDs',rejected({error_code:1045,requestId:'one',request_id:'two'})],
]){
 test('H3 ambiguous Design '+name+' does not cross to a paid account on dispatch or replay',async t=>{
  const {cloud,posts,submitAndReplay}=await h3Fixture(t);
  cloud.design=reply;
  const result=await submitAndReplay({},h3);
  assert.equal(result.state,'unknown');assert.equal(result.submission,'unknown');
  assert.deepEqual(posts,[['subscription',h3.jobId]]);
 });
}

for(const [name,reply] of [
 ['timeout',timeout],['disconnect',disconnect],
 ['rate limit with task',rejected({error:{type:'rate_limit_error'},output:{task_id:'issued'}})],
]){
 test('H3 ambiguous official '+name+' does not retry a pinned API submission',async t=>{
  const {cloud,posts,apiGrant,submitAndReplay}=await h3Fixture(t);
  cloud.official=reply;
  const result=await submitAndReplay(apiGrant,h3);
  assert.equal(result.state,'unknown');assert.equal(result.submission,'unknown');
  assert.deepEqual(posts,[['api',h3.jobId]]);
 });
}
