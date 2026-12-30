import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const subscriptionGrant={'x-ordiweft-subscription-connection':'1'.repeat(64)};
export const admissionHeader={'x-ordiweft-gateway-admission':'1'};

export async function gatewayFixture(t,{Channel,startServer,drivers,model,apiPurpose}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-admission-'));
 const channel=await Channel.open({root,drivers});
 const subscription=drivers[channel.subscriptionRoute],api=drivers.api;
 subscription.balanceConnection={id:subscriptionGrant['x-ordiweft-subscription-connection']};
 api.accountConnections=[{id:'2'.repeat(64),purpose:apiPurpose}];
 api.accountPurpose=()=>apiPurpose;
 const apiGrant={'x-ordiweft-api-connection':apiPurpose+':'+'2'.repeat(64)};
 const token='synthetic-channel-only-'.repeat(2);
 const service=await startServer({channel,token});
 t.after(async()=>{await service.close();await fs.rm(root,{recursive:true,force:true});});
 const authorization='Bearer '+token;
 const ad=await fetch(service.url+'/v1/capabilities',{headers:{authorization}}).then(r=>r.json());
 assert.ok(ad.capabilities.some(c=>c.id==='channel.gateway-admission'&&c.version===1));
 await channel.subscriptionSettings.update({revision:1,concurrency:2,apiConcurrency:1,autoApiFallback:true});
 async function post(headers,body={},endpoint='/v1/quotes'){
  const request={jobId:'probe',channel:'auto',actor:'a'.repeat(64),model,prompt:'fixture',count:1,parameters:{},...body};
  const response=await fetch(service.url+endpoint,{method:'POST',headers:{authorization,
   'content-type':'application/json','x-ordiweft-channel-protocol':'1',
   'x-ordiweft-channel-profile':ad.profile,'x-ordiweft-job':request.jobId,...headers},
   body:JSON.stringify(request)});
  return {status:response.status,body:await response.json()};
 }
 const probe=async(grant=subscriptionGrant,body)=>{
  const response=await post({...admissionHeader,...grant},body);
  assert.equal(response.status,200,JSON.stringify(response.body));
  return response.body;
 };
 async function submitAndReplay(headers,body){
  const task=()=>post(headers,body,'/v1/tasks');
  assert.equal((await task()).status,202);
  // Both services acknowledge a durable intent before asynchronous dispatch.
  if(channel.preparing)await Promise.all(channel.preparing);
  if(channel.admitting)await Promise.all([...channel.admitting.values()].map(x=>x.prepared));
  await Promise.all(channel.pending.values());
  const replay=await task();
  assert.equal(replay.status,202);
  const record=channel.records.get(body.jobId);
  assert.equal(replay.body.state,record.state);
  assert.equal(replay.body.submission,record.submission);
  return record;
 }
 return {channel,post,probe,apiGrant,submitAndReplay};
}

export async function assertProbeFences({channel,post,apiGrant}){
 const pinned={...admissionHeader,...subscriptionGrant};
 assert.equal((await post(admissionHeader)).status,400);
 assert.equal((await post(pinned,{},'/v1/tasks')).status,400);
 assert.equal((await post({...pinned,'x-ordiweft-gateway-admission':'2'})).status,400);
 assert.equal((await post(pinned,{channel:'api'})).status,409);
 assert.equal((await post({...pinned,'x-ordiweft-subscription-connection':'3'.repeat(64)})).status,409);
 assert.equal((await post({...admissionHeader,'x-ordiweft-api-connection':'other:'+('2'.repeat(64))})).status,409);
 assert.equal((await post({...pinned,...apiGrant})).status,409);
 assert.equal((await post({...admissionHeader,...apiGrant},{channel:channel.subscriptionRoute})).status,409);
 assert.equal((await post(pinned,{sourceJob:'original'})).status,400);
 assert.equal((await post(pinned,{actor:'not-an-actor'})).status,400);
 assert.equal(channel.records.size,0);
}
