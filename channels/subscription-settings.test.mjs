import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {SubscriptionSettings,SubscriptionBalances,subscriptionConnection,occupiesSubscriptionSlot} from './subscription-settings.mjs';
import {startServer as startMiniMax} from './minimax-channel/server.mjs';
import {startServer as startJimeng} from './ark-jimeng-channel/server.mjs';

test('approved API accounts fence each MiniMax family and the Ark API before any effect',async t=>{
 const scopes=[
  {purpose:'minimax-image-audio',id:'a'.repeat(64)},
  {purpose:'minimax-video',id:'b'.repeat(64)},
  {purpose:'ark-api',id:'c'.repeat(64)},
 ];
 for(const [start,items] of [[startMiniMax,scopes.slice(0,2)],[startJimeng,scopes.slice(2)]]){
  await t.test(items[0].purpose,async sub=>{
   const token='synthetic-independent-api-account-token',dispatches=[];
   const api={accountConnections:items,accountPurpose:request=>request.model==='video'&&items[1]?items[1].purpose:items[0].purpose};
   const service=await start({token,channel:{
    drivers:{api},
    quote:async request=>({channel:request.channel}),
    submit:async(request,ack)=>{dispatches.push(request);ack({id:request.jobId,state:'done'});},
    close:async()=>{},
   }});
   sub.after(()=>service.close());
   const auth={Authorization:'Bearer '+token};
   const offered=await fetch(service.url+'/v1/capabilities',{headers:auth}).then(r=>r.json());
   const headers={...auth,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':offered.profile,'X-Ordiweft-Job':'fixture'};
   assert(offered.capabilities.some(cap=>cap.id==='channel.api-connection-grants'&&cap.version===1));
   const review=start===startJimeng?{review:{mode:'unavailable'}}:{};
   assert.deepEqual(await fetch(service.url+'/v1/api-connections',{headers}).then(r=>r.json()),{version:1,items,...review});
   const post=(path,entry,model='image',channel='auto')=>fetch(service.url+path,{
    method:'POST',headers:{...headers,'X-Ordiweft-API-Connection':entry.purpose+':'+entry.id},body:JSON.stringify({jobId:'fixture',model,channel}),
   });
   assert.deepEqual(await post('/v1/quotes',items[0]).then(r=>r.json()),{channel:'api'});
   assert.equal((await post('/v1/tasks',items[0],'image',start===startMiniMax?'subscription':'cli')).status,409);
   if(items[1]){
    assert.equal((await post('/v1/tasks',items[0],'video')).status,409);
    assert.equal((await post('/v1/tasks',items[1],'video')).status,202);
   }
   api.accountConnections=items.map(entry=>({...entry,id:'f'.repeat(64)}));
   assert.equal((await post('/v1/tasks',items[0])).status,409);
   assert.deepEqual(dispatches.map(request=>[request.model,request.channel]),items[1]?[['video','api']]:[]);
  });
 }
});

test('channel servers force the granted subscription route and reject a switched account before dispatch',async t=>{
 const token='synthetic-subscription-grant-only-32-chars',id='a'.repeat(64);
 for(const [start,route] of [[startMiniMax,'subscription'],[startJimeng,'cli']]){
  await t.test(route,async sub=>{
   let connection=id;const dispatched=[];
   const channel={
    subscriptionConnection:()=>({id:connection}),
    quote:async request=>({route:request.channel}),
    submit:async(request,acknowledge)=>{dispatched.push(request.channel);acknowledge({id:request.jobId,state:'done',route:request.channel,submission:'accepted'});},
    close:async()=>{},
   };
   const app=await start({channel,token});sub.after(()=>app.close());
   const auth={Authorization:'Bearer '+token};
   const capability=await fetch(app.url+'/v1/capabilities',{headers:auth}).then(r=>r.json());
   assert(capability.capabilities.some(c=>c.id==='channel.subscription-grants'&&c.version===1));
   const headers={...auth,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':capability.profile,'X-Ordiweft-Subscription-Connection':id,'X-Ordiweft-Job':'original'};
   const post=(path,selected='auto',extra={})=>fetch(app.url+path,{method:'POST',headers,body:JSON.stringify({jobId:'original',channel:selected,...extra})});
   channel.records=new Map([['foreign',{route:'api'}],['own',{route}]]);
   assert.equal((await post('/v1/tasks','auto',{sourceJob:'foreign'})).status,409);
   assert.equal((await post('/v1/tasks','auto',{sourceJob:'missing'})).status,409);
   if(route==='subscription')assert.equal((await post('/v1/tasks','auto',{sourceJob:'own',model:'MiniMax-H3-Regeneration'})).status,409);
   assert.deepEqual(await post('/v1/quotes').then(r=>r.json()),{route});
   assert.equal((await post('/v1/tasks','api')).status,409);
   if(route==='cli')assert.equal((await post('/v1/image-review')).status,409);
   assert.equal((await post('/v1/tasks')).status,202);
   connection='b'.repeat(64);
   assert.equal((await post('/v1/tasks')).status,409);
   assert.deepEqual(dispatched,[route]);
  });
 }
});
test('subscription concurrency defaults to three, persists changes, and rejects stale or widened writes',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-subscription-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const settings=await SubscriptionSettings.open(root);assert.equal(settings.get().concurrency,3);
 assert.deepEqual(await settings.update({revision:1,concurrency:5}),{version:1,revision:2,concurrency:5,apiConcurrency:64,autoApiFallback:false});
 await assert.rejects(settings.update({revision:1,concurrency:4}),/conflict/);
 await assert.rejects(settings.update({revision:2,concurrency:65}),/invalid/);
 await assert.rejects(settings.update({revision:2,concurrency:2,arbitrary:true}),/conflict/);
 const restored=await SubscriptionSettings.open(root);assert.deepEqual(restored.get(),settings.get());
 assert.deepEqual(await Promise.allSettled([restored.update({revision:2,concurrency:2}),restored.update({revision:2,concurrency:6})]).then(v=>v.map(x=>x.status)),['fulfilled','rejected']);
});
test('exited errors and stale observations release execution capacity; live calls never expire while executing',()=>{
 const now=Date.now(),pending=new Map();
 for(const state of ['unknown','rejected','failed','done'])assert.equal(occupiesSubscriptionSlot({id:'old',state,observedAt:now},pending,now),false);
 assert.equal(occupiesSubscriptionSlot({id:'old',state:'running',observedAt:now-90001},pending,now),false);
 assert.equal(occupiesSubscriptionSlot({id:'old',state:'running',observedAt:new Date(now-1000).toISOString()},pending,now),true);
 pending.set('old',Promise.resolve());
 assert.equal(occupiesSubscriptionSlot({id:'old',state:'unknown',observedAt:now-900000},pending,now),true);
});

test('subscribers share one query and stale zero retains its original time only for the same connection',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-subscription-balances-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const readers=new SubscriptionBalances(root),currency='JIMENG_CREDIT';
 const first=subscriptionConnection('a'.repeat(64),'fixture-account-A','fixture-space-A');
 const second=subscriptionConnection('b'.repeat(64),'fixture-account-A','fixture-space-B');
 const gate=Promise.withResolvers();let calls=0;
 let driver={balanceConnection:first,balance:async()=>{calls++;return gate.promise;}};
 const current=()=>driver;
 const a=readers.observe(current,currency,first.id),b=readers.observe(current,currency,first.id);
 gate.resolve(0);
 const zero=await a;
 assert.deepEqual(await b,zero);
 assert.equal(zero.credits,0);assert.equal(zero.connectionId,first.id);assert.equal(calls,1);
 assert.deepEqual(first,{id:'a'.repeat(64),accountHint:'…ount-A',spaceHint:'…pace-A'});
 driver.balance=async()=>{throw Error('wallet_unavailable');};
 assert.deepEqual(await new SubscriptionBalances(root).observe(current,currency,first.id),{...zero,stale:true});
 driver={balanceConnection:second,balance:async()=>null};
 await assert.rejects(readers.observe(current,currency,first.id),/subscription_connection_changed/);
 await assert.rejects(readers.observe(current,currency,second.id),/subscription_balance_unavailable/);
 const slow=Promise.withResolvers();
 driver={balanceConnection:first,balance:()=>slow.promise};
 const old=readers.observe(current,currency,first.id);
 driver={balanceConnection:second,balance:async()=>42};
 assert.equal((await readers.observe(current,currency,second.id)).credits,42);
 slow.resolve(9);
 await assert.rejects(old,/subscription_connection_changed/);
});
