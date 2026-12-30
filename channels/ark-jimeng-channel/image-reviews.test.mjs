import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ImageReviews} from './image-reviews.mjs';
import {Channel} from './channel.mjs';
import {startServer} from './server.mjs';
import {channelAdvertisement} from './contract.mjs';
import {CLIResources} from './cli-resources.mjs';
import {openReviewPeer} from './review-peer.mjs';

const actor='a'.repeat(64),source='data:image/png;base64,aW1hZ2U=',digest=createHash('sha256').update('image').digest('hex');
async function fixture(t,capacity=2){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-image-review-'));
 const remote=new Map(),deleted=[],groups=[];let creates=0,lose=false;
 const driver={scope:'b'.repeat(64),
  listAssets:async()=>[...remote.values()],listGroups:async()=>groups,
  createGroup:async Name=>{groups.push({Id:'group-managed',Name,GroupType:'AIGC'});return 'group-managed'},
  create:async({name,groupId})=>{const Id='asset-'+(++creates);remote.set(Id,{Id,Name:name,GroupId:groupId,Status:'Active'});if(lose)throw Error('lost response');return Id},
  get:async id=>{if(!remote.has(id))throw Object.assign(Error('asset_not_found'),{code:'asset_not_found'});return remote.get(id)},remove:async id=>{deleted.push(id);remote.delete(id)},
 };
 const reviews=await ImageReviews.open(root,driver,{capacity});
 return {root,driver,reviews,remote,deleted,get creates(){return creates},set lose(value){lose=value},input:{actor,digest,url:'https://synthetic.example/image.png'}};
}
test('separate Ark review instance owns submission, reference lease and original release',async t=>{
 const f=await fixture(t,1);
 const identity='e'.repeat(64),token='synthetic-'.repeat(4);
 f.driver.generationIdentity=identity;
 const reviewAPI={identity:'f'.repeat(64)};
 let review=await Channel.open({root:f.root,drivers:{api:reviewAPI}});
 review.reviews=f.reviews;
 let reviewServer=await startServer({channel:review,token});
 const reviewPort=Number(new URL(reviewServer.url).port);
 const generationRoot=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-review-peer-'));
 const grant={origin:reviewServer.url,scope:f.driver.scope};
 await assert.rejects(openReviewPeer(generationRoot,grant,identity,token,1),/original_review_peer_unavailable/);
 let sent;
 const api={identity,supports:()=>true,submit:async task=>{
  sent=task;
  return {receipt:{id:'synthetic'},observation:{state:'failed'}};
 }};
 let generation=await Channel.open({root:generationRoot,drivers:{api}});
 generation.reviewPeer=await openReviewPeer(generationRoot,grant,identity,token);
 generation.reviews=generation.reviewPeer;
 let generationServer=await startServer({channel:generation,token});
 t.after(async()=>{
  await generationServer?.close();
  await reviewServer?.close();
 });
 const {review:settings}=await fetch(generationServer.url+'/v1/api-connections',{headers:{
  Authorization:'Bearer '+token,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':channelAdvertisement.profile
 }}).then(response=>response.json());
 assert.deepEqual(settings,{mode:'external',scopeHint:'…'+grant.scope.slice(-6)});
 const post=(service,endpoint,body)=>fetch(service.url+endpoint,{method:'POST',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Job':body.jobId,
   'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':channelAdvertisement.profile},
  body:JSON.stringify(body)});
 const portrait={...f.input,jobId:'review',route:'api',submit:false};
 assert.equal((await post(reviewServer,'/v1/image-review',portrait)).status,409);
 const original=await (await post(generationServer,'/v1/image-review',portrait)).json();
 assert.equal(original.scope,grant.scope);assert.equal(original.status,'unknown');assert.equal(f.creates,0);
 const approved=await (await post(generationServer,'/v1/image-review',{...portrait,scope:original.scope,submit:true})).json();
 assert.equal(approved.status,'approved');assert.equal(f.creates,1);
 const lease={actor,digest,jobId:'original',route:'api',release:false};
 assert.equal((await post(generationServer,'/v1/image-review-lease',lease)).status,200);
 await generation.submit({jobId:lease.jobId,actor,model:'doubao-seedance-2-0-260128',channel:'api',parameters:{},inputs:{image:[source]},count:1});
 assert.equal((await generation.observe(lease.jobId)).state,'failed');
 assert.equal(sent.inputs.image[0],'asset://asset-1');
 await assert.rejects(f.reviews.submit({...f.input,digest:'c'.repeat(64)}),/review_capacity_busy/);
 const reopened=await openReviewPeer(generationRoot,grant,identity,token);
 await assert.rejects(openReviewPeer(generationRoot,{...grant,scope:'3'.repeat(64)},identity,token),/original_review_peer_unavailable/);
 await assert.rejects(openReviewPeer(generationRoot,null,identity,token),/original_review_peer_unavailable/);
 await generationServer.close();generationServer=undefined;
 await reviewServer.close();reviewServer=undefined;
 review=await Channel.open({root:f.root,drivers:{api:reviewAPI}});
 review.reviews=await ImageReviews.open(f.root,f.driver,{capacity:1});
 reviewServer=await startServer({channel:review,token,port:reviewPort});
 generation=await Channel.open({root:generationRoot,drivers:{api}});
 generation.reviewPeer=await openReviewPeer(generationRoot,grant,identity,token,generation.records.size);
 generation.reviews=generation.reviewPeer;
 generationServer=await startServer({channel:generation,token});
 assert.equal((await generation.readTask(lease.jobId)).state,'failed');
 await assert.rejects(review.reviews.submit({...f.input,digest:'c'.repeat(64)}),/review_capacity_busy/);
 f.driver.generationIdentity='4'.repeat(64);
 await assert.rejects(reopened.acquire({actor,jobId:lease.jobId,inputs:{image:[source]}}),/review_account_changed/);
 f.driver.generationIdentity=identity;
 assert.equal((await (await post(generationServer,'/v1/image-review-lease',{...lease,release:true})).json()).released,true);
 await assert.rejects(reopened.acquire({actor,jobId:lease.jobId,inputs:{image:[source]}}),/review_lease_released/);
 assert.equal(f.creates,1);
});
test('unknown reads do not create assets; lost creation is recovered by its original name after restart',async t=>{
 const f=await fixture(t);assert.equal((await f.reviews.read(f.input)).status,'unknown');assert.equal(f.creates,0);
 f.lose=true;assert.equal((await f.reviews.submit(f.input)).submission,'unknown');assert.equal(f.creates,1);
 const recovered=await ImageReviews.open(f.root,f.driver);
 assert.equal((await recovered.read(f.input)).status,'approved');
 assert.equal((await recovered.submit(f.input)).status,'approved');assert.equal(f.creates,1);
 assert.equal((await recovered.read({...f.input,actor:'c'.repeat(64)})).status,'unknown');
 const other=await ImageReviews.open(f.root,{...f.driver,scope:'d'.repeat(64)});
 assert.equal((await other.read(f.input)).status,'unknown');
});
test('FIFO frees only the necessary idle material, preserves local history and protects unknown generation across restart',async t=>{
 const f=await fixture(t,1);
 await f.reviews.submit(f.input);
 let sent;const api={identity:'api',supports:()=>true,submit:async r=>{sent=r;throw Error('generation response lost')}};
 let channel=await Channel.open({root:f.root,drivers:{api}});channel.reviews=f.reviews;
 const request={jobId:'original',actor,model:'doubao-seedance-2-0-260128',channel:'api',parameters:{},inputs:{image:[source]},count:1};
 await channel.submit(request);const result=await channel.observe('original');assert.equal(result.state,'unknown');assert.equal(sent.inputs.image[0],'asset://asset-1');
 await channel.close();
 channel=await Channel.open({root:f.root,drivers:{api}});channel.reviews=await ImageReviews.open(f.root,f.driver,{capacity:1});t.after(()=>channel.close());
 await assert.rejects(channel.reviews.submit({...f.input,digest:'c'.repeat(64)}),/review_capacity_busy/);assert.deepEqual(f.deleted,[]);
 // No provider receipt means a restart or another submit cannot release it.
 await channel.submit(request);assert.equal((await channel.observe('original')).state,'unknown');
 assert.equal((await channel.reviews.read(f.input)).status,'approved');
});
test('oldest idle material is evicted when full; expiration is visible before deletion and blocks new generation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-16T00:00:00Z')});
 const f=await fixture(t,1);await f.reviews.submit(f.input);
 t.mock.timers.tick(61000);
 await f.reviews.submit({...f.input,digest:'c'.repeat(64)});
 assert.deepEqual(f.deleted,['asset-1']);assert.equal((await f.reviews.read(f.input)).status,'expired');
 t.mock.timers.tick(7*86400000);
 assert.equal((await f.reviews.read({...f.input,digest:'c'.repeat(64)})).status,'expired');
 await assert.rejects(f.reviews.acquire({actor,jobId:'too-late',inputs:{image:[source]}}),/portrait_review_required/);
 await f.reviews.sweep();assert.deepEqual(f.deleted,['asset-1','asset-2']);
});
test('a failed or unconfirmed delete does not free capacity or repeat the destructive request',async t=>{
 const f=await fixture(t,1);await f.reviews.submit(f.input);let attempts=0;
 f.driver.remove=async()=>{attempts++;throw Error('lost deletion')};
 await assert.rejects(f.reviews.submit({...f.input,digest:'c'.repeat(64)}));
 assert.equal((await f.reviews.read(f.input)).status,'expired');
 await assert.rejects(f.reviews.submit({...f.input,digest:'c'.repeat(64)}),/review_capacity_busy/);assert.equal(attempts,1);
 f.remote.clear();await f.reviews.submit({...f.input,digest:'c'.repeat(64)});assert.equal(f.creates,2);
});
test('the authenticated review endpoint separates CLI readiness from Ark approval and checks account scope before upload',async t=>{
 const f=await fixture(t);const channel=await Channel.open({root:f.root,drivers:{cli:{identity:'cli'}}});channel.reviews=f.reviews;
 const token='synthetic-'.repeat(4),service=await startServer({channel,token});t.after(()=>service.close());
 const request=async body=>fetch(service.url+'/v1/image-review',{method:'POST',headers:{Authorization:'Bearer '+token,'X-Ordiweft-Job':'review','X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':channelAdvertisement.profile},body:JSON.stringify({jobId:'review',...f.input,...body})});
 const cli=await (await request({route:'cli',submit:false})).json();assert.equal(cli.status,'unsupported');assert.equal(cli.supported,false);
 const read=await (await request({route:'api',submit:false})).json();assert.equal(read.status,'unknown');assert.equal(f.creates,0);
 assert.equal((await request({route:'api',submit:true,scope:'wrong'})).status,400);assert.equal(f.creates,0);
 assert.equal((await (await request({route:'api',submit:true,scope:read.scope})).json()).status,'approved');assert.equal(f.creates,1);
});

test('concurrent review requests recover a lost upload receipt once across HTTP and restart',async t=>{
 const f=await fixture(t,1);
 const channel=await Channel.open({root:f.root,drivers:{cli:{identity:'cli'}}});
 channel.reviews=f.reviews;
 const token='synthetic-'.repeat(4),service=await startServer({channel,token});
 t.after(()=>service.close());
 const request=async(jobId,submit,scope)=>{
  const response=await fetch(service.url+'/v1/image-review',{method:'POST',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Job':jobId,
    'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':channelAdvertisement.profile},
   body:JSON.stringify({...f.input,jobId,route:'api',submit,scope})});
  assert.equal(response.status,200);
  return response.json();
 };
 const {scope}=await request('initial',false);
 assert.equal(scope,f.driver.scope);
 f.lose=true;
 const attempts=await Promise.all(Array.from({length:8},(_,i)=>request('review-'+i,true,scope)));
 assert.equal(attempts.filter(row=>row.submission==='unknown').length,1);
 assert.equal(attempts.filter(row=>row.status==='approved').length,7);
 assert.equal(f.creates,1);
 channel.reviews=await ImageReviews.open(f.root,f.driver,{capacity:1});
 assert.equal((await request('initial',false)).status,'approved');
 assert.equal((await request('review-0',true,scope)).status,'approved');
 assert.equal(f.creates,1);
 assert.deepEqual(f.deleted,[]);
});

test('a durable queue lease protects approval across expiration and restart until the original task ends',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-16T00:00:00Z')});
 const f=await fixture(t,1);await f.reviews.submit(f.input);
 await f.reviews.reserve({...f.input,jobId:'queued'});
 t.mock.timers.tick(7*86400000+1);
 const reviews=await ImageReviews.open(f.root,f.driver,{capacity:1});
 await reviews.sweep();assert.deepEqual(f.deleted,[]);
 assert.equal((await reviews.read(f.input)).status,'expired');
 assert.equal((await reviews.acquire({actor,jobId:'queued',inputs:{image:[source]}})).inputs.image[0],'asset://asset-1');
 await assert.rejects(reviews.reserve({...f.input,jobId:'new-job'}),/portrait_review_required/);
 await reviews.reserve({...f.input,jobId:'auto-cli',optional:true});
 await assert.rejects(reviews.acquire({actor,jobId:'auto-cli',inputs:{image:[source]}}),/portrait_review_required/);
 await reviews.release('queued');await reviews.sweep();assert.deepEqual(f.deleted,['asset-1']);
});

test('repeated portrait status reads only write the original acceptance and real state changes',async t=>{
 const f=await fixture(t);
 const get=f.driver.get;
 f.driver.get=async id=>({...await get(id),Status:'Processing'});
 assert.equal((await f.reviews.submit(f.input)).status,'processing');
 const state=path.join(f.root,'image-reviews');
 const initial=await fs.readdir(state);
 for(let i=0;i<6;i++)assert.equal((await f.reviews.read(f.input)).status,'processing');
 assert.deepEqual(await fs.readdir(state),initial);
 f.driver.get=get;
 assert.equal((await f.reviews.read(f.input)).status,'approved');
 assert.equal((await fs.readdir(state)).length,initial.length+1);
 const restored=await ImageReviews.open(f.root,f.driver);
 assert.equal((await restored.read(f.input)).status,'approved');
 assert.equal(f.creates,1);
});

test('a durable release precedes a late reserve and cannot be reopened after restart',async t=>{
 const f=await fixture(t);
 await f.reviews.submit(f.input);
 await f.reviews.release('closed-before-reserve',actor);
 const restored=await ImageReviews.open(f.root,f.driver);
 await restored.release('closed-before-reserve',actor);
 await assert.rejects(restored.reserve({...f.input,jobId:'closed-before-reserve'}),/review_lease_released/);
 await assert.rejects(restored.acquire({actor,jobId:'closed-before-reserve',inputs:{image:[source]}}),/review_lease_released/);
 await restored.reserve({...f.input,jobId:'other-job'});
});

test('recycling the same material cannot reset the persisted 3 QPM limiter or evict before a rate rejection',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-16T00:00:00Z')});
 const f=await fixture(t,1),second={...f.input,digest:'e'.repeat(64)};
 await f.reviews.submit(f.input);t.mock.timers.tick(1);
 await f.reviews.submit(second);t.mock.timers.tick(1);
 await f.reviews.submit(f.input);
 const recovered=await ImageReviews.open(f.root,f.driver,{capacity:1});
 await assert.rejects(recovered.submit(second),/review_rate_limited/);
 assert.equal(f.creates,3);assert.deepEqual(f.deleted,['asset-1','asset-2']);
});

test('CLI resource preparation is account/actor scoped, restart-safe and never becomes approval',async t=>{
 const f=await fixture(t);let uploads=0;
 const driver={identity:'cli-team-a',prepareResource:async()=>{uploads++;return {assetId:'cli-original'}},resourceState:async()=>({status:'ready'})};
 let resources=new CLIResources(f.root,driver);
 const input={actor,digest,submit:false};assert.equal((await resources.request(input)).status,'unknown');assert.equal(uploads,0);
 await assert.rejects(resources.request({...input,submit:true,scope:'another-team',data:'aW1hZ2U='}),/review_account_changed/);
 const prepared=await resources.request({...input,submit:true,scope:driver.identity,data:'aW1hZ2U=',mime:'image/png'});
 assert.equal(prepared.status,'ready');assert.equal(prepared.supported,false);
 resources=new CLIResources(f.root,driver);await resources.request({...input,submit:true,scope:driver.identity});assert.equal(uploads,1);
 assert.deepEqual(await resources.references({actor,inputs:{image:[source]}}),{[digest]:'resource:cli-original'});
 assert.deepEqual(await resources.references({actor:'e'.repeat(64),inputs:{image:[source]}}),{});
 assert.equal((await new CLIResources(f.root,{...driver,identity:'cli-team-b'}).request(input)).status,'unknown');
 const lost=new CLIResources(f.root,{...driver,identity:'cli-team-c',prepareResource:async()=>{uploads++;throw Error('lost upload response')}});
 await assert.rejects(lost.request({...input,submit:true,scope:'cli-team-c',data:'aW1hZ2U='}));
 assert.equal((await lost.request({...input,submit:true,scope:'cli-team-c',data:'aW1hZ2U='})).submission,'unknown');assert.equal(uploads,2);
 let generated=0;
 const cli={...lost.driver,supports:()=>true,quote:async()=>({known:true,affordable:true}),submit:async()=>{generated++;return {receipt:{runId:'unexpected-generation'}}}};
 const channel=await Channel.open({root:f.root,drivers:{cli}});channel.cliResources=new CLIResources(f.root,cli);t.after(()=>channel.close());
 const task=await channel.submit({jobId:'after-unknown-upload',actor,channel:'cli',model:'doubao-seedance-2-0-260128',parameters:{},inputs:{image:[source]}});
 assert.equal(task.state,'rejected');assert.equal(task.submission,'not_submitted');assert.equal(generated,0);assert.equal(uploads,2);
});

test('a queue lease preserves capacity but cannot override a later official rejection',async t=>{
 const f=await fixture(t);await f.reviews.submit(f.input);await f.reviews.reserve({...f.input,jobId:'queued-before-rejection'});
 f.remote.set('asset-1',{Id:'asset-1',Status:'Failed',Error:{Code:'ContentRestricted'}});
 assert.equal((await f.reviews.read(f.input)).status,'rejected');
 await assert.rejects(f.reviews.acquire({actor,jobId:'queued-before-rejection',inputs:{image:[source]}}),/portrait_review_required/);
 assert.deepEqual(f.deleted,[]);
});

test('externally deleted material can be readmitted without repeating deletion or undercounting shared capacity',async t=>{
 for(const observeMissing of [false,true])await t.test(String(observeMissing),async t=>{
  const f=await fixture(t,1);await f.reviews.submit(f.input);f.remote.delete('asset-1');
  f.remote.set('unmanaged',{Id:'unmanaged'});
  if(observeMissing)assert.equal((await f.reviews.read(f.input)).status,'expired');
  await assert.rejects(f.reviews.submit({...f.input,digest:'c'.repeat(64)}),/review_capacity_busy/);
  assert.equal(f.creates,1);assert.deepEqual(f.deleted,[]);
  f.remote.delete('unmanaged');assert.equal((await f.reviews.submit(f.input)).status,'approved');
  assert.equal(f.creates,2);assert.deepEqual(f.deleted,[]);assert.equal(f.remote.size,1);
 });
});

test('an incomplete inventory cannot prove deletion while the original asset still exists',async t=>{
 const f=await fixture(t,1);await f.reviews.submit(f.input);
 f.driver.listAssets=async()=>[];
 await assert.rejects(f.reviews.submit({...f.input,digest:'c'.repeat(64)}),/asset_inventory_unconfirmed/);
 assert.equal(f.creates,1);assert.deepEqual(f.deleted,[]);
 assert.equal((await f.reviews.read(f.input)).status,'approved');
});
