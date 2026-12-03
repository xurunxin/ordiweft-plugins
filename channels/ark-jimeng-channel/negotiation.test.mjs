import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Channel,canonical} from './channel.mjs';
import {startServer} from './server.mjs';
import {channelAdvertisement,readerRequirement} from './contract.mjs';
import {arkDriver} from './drivers.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const command=id=>({jobId:id,actor:'a'.repeat(64),model:'seedance',prompt:'fixture',parameters:{watermark:false},inputs:[],channel:'cli'});
const root=()=>fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-channel-negotiation-'));

test('readonly HTTP quote keeps CLI zero distinct from API unknown without intents, submits or finalization',async t=>{
 let quoted=0,submitted=0,affordable=true,known=true;
 const cli={identity:'synthetic',supports:()=>true,quote:async()=>{quoted++;return {known,affordable,estimatedCredits:0}},submit:async()=>{submitted++;assert.fail('No generation during display refresh')}};
 const directory=await root(),channel=await Channel.open({root:directory,drivers:{cli}}),token='synthetic-only-'.repeat(3);
 const service=await startServer({channel,token});t.after(()=>service.close());
 const headers={authorization:'Bearer '+token,'content-type':'application/json','x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile,'x-ordiweft-job':'display'};
 const send=request=>fetch(service.url+'/v1/quotes',{method:'POST',headers,body:JSON.stringify({...command('display'),channel:'auto',...request})});
 let q=await(await send({})).json();assert.equal(q.route,'cli');assert.equal(q.amount,0);assert.equal(q.currency,'JIMENG_CREDIT');
 affordable=false;q=await(await send({})).json();assert.equal(q.route,'api');assert.equal(q.known,false);assert.equal(q.amount,undefined);
 known=false;q=await(await send({})).json();assert.equal(q.route,'cli');assert.equal(q.known,false);
 const before=quoted;q=await(await send({sourceJob:'missing-draft'})).json();assert.equal(q.known,false);assert.equal(quoted,before);
 assert.equal(channel.records.size,0);assert.equal(submitted,0);
 assert.equal((await fs.readdir(directory)).some(name=>/^[a-f0-9]{64}$/.test(name)),false);
});

test('official API estimates are used on explicit API and confirmed CLI insufficiency, never on unknown CLI prices',async t=>{
 const old=Date.now;Date.now=()=>Date.parse('2026-11-15T12:00:00+08:00');t.after(()=>{Date.now=old});
 const model='doubao-seedance-2-5-260628',api=arkDriver('synthetic-untransmitted',[model]);
 api.call=()=>assert.fail('Display must never call provider HTTP');
 let known=true,affordable=false;
 const cli={supports:()=>true,quote:async()=>({known,affordable,estimatedCredits:100})};
 const directory=await root(),channel=await Channel.open({root:directory,drivers:{api,cli}}),token='synthetic-only-'.repeat(3);
 const service=await startServer({channel,token});t.after(()=>service.close());
 const headers={authorization:'Bearer '+token,'content-type':'application/json','x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile,'x-ordiweft-job':'display-api'};
 const send=channel=>fetch(service.url+'/v1/quotes',{method:'POST',headers,body:JSON.stringify({jobId:'display-api',actor:'a'.repeat(64),model,channel,parameters:{duration:5,ratio:'16:9',resolution:'720p'}})}).then(r=>r.json());
 for(const route of ['api','auto']){const q=await send(route);assert.equal(q.route,'api');assert.equal(q.known,true);assert.equal(q.amount,7.56);assert.equal(q.currency,'CNY');}
 known=false;const q=await send('auto');assert.equal(q.known,false);assert.equal(q.route,'cli');assert.equal(q.amount,undefined);
 assert.equal(channel.records.size,0);assert.equal((await fs.readdir(directory)).some(name=>/^[a-f0-9]{64}$/.test(name)),false);
});

test('authenticated versioned HTTP requires agreement before intent; legacy routes only recover original commands',async t=>{
 let paid=0,observations=0;
 const submitted=Promise.withResolvers();
 const driver={identity:'synthetic',supports:()=>true,quote:async()=>({known:true,affordable:true}),submit:async()=>{paid++;submitted.resolve();return {receipt:{id:'original'}}},observe:async()=>{observations++;return {state:'done',media:[{kind:'image',url:'https://example.com/original.png'}]}}};
 const directory=await root(),token='synthetic-only-'.repeat(3);
 let channel=await Channel.open({root:directory,drivers:{cli:driver}});
 let service=await startServer({channel,token});t.after(()=>service.close());
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 let response=await fetch(service.url+'/v1/capabilities');assert.equal(response.status,401);
 response=await fetch(service.url+'/v1/capabilities',{headers});assert.equal(response.status,200);assert.deepEqual(await response.json(),channelAdvertisement);
 const post=(route,id,extra={})=>fetch(service.url+route,{method:'POST',headers:{...headers,'x-ordiweft-job':id,...extra},body:JSON.stringify(command(id))});
 for(const [route,id,extra] of [['/tasks','legacy',{}],['/v1/tasks','missing',{}],['/v1/tasks','foreign',{'x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':'f'.repeat(64)}]]){
  response=await post(route,id,extra);assert.equal(response.status,409);assert.equal(channel.records.has(id),false);
 }
 assert.equal(paid,0);
 const agreement={'x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile};
 response=await post('/v1/tasks','original',agreement);assert.equal(response.status,202);await submitted.promise;await Promise.allSettled([...channel.pending.values()]);assert.equal(paid,1);
 response=await post('/tasks','original');assert.equal(response.status,202);assert.equal(paid,1);
 response=await fetch(service.url+'/v1/tasks/original',{headers});assert.equal(response.status,409);assert.equal(observations,0);
 response=await fetch(service.url+'/tasks/original',{headers});assert.equal(response.status,200);assert.equal((await response.json()).state,'done');
 await service.close();channel=await Channel.open({root:directory,drivers:{cli:driver}});service=await startServer({channel,token});
 response=await post('/v1/tasks','original',agreement);assert.equal(response.status,202);assert.equal(paid,1);
 response=await fetch(service.url+'/v1/tasks/original',{headers:{...headers,...agreement}});assert.equal((await response.json()).state,'done');assert.equal(paid,1);assert.equal(observations,2);
});

test('HTTP status stays available during CLI submission and a transient observation failure',async t=>{
 const quoteStarted=Promise.withResolvers(), releaseQuote=Promise.withResolvers();
 const submissionStarted=Promise.withResolvers(), releaseSubmission=Promise.withResolvers();
 const observationStarted=Promise.withResolvers(), releaseObservation=Promise.withResolvers();
 let paid=0,observations=0;
 const cli={
  identity:'synthetic',supports:()=>true,quote:async()=>{
   quoteStarted.resolve();
   await releaseQuote.promise;
   return {known:true,affordable:true};
  },
  submit:async()=>{
   paid++;
   submissionStarted.resolve();
   await releaseSubmission.promise;
   return {receipt:{runId:'original-run',threadId:'original-thread'}};
  },
  observe:async receipt=>{
   assert.equal(receipt.runId,'original-run');
   if(++observations===1){
    observationStarted.resolve();
    await releaseObservation.promise;
    return {state:'unknown',errorCode:'cli_observation_unconfirmed'};
   }
    const url=observations===2?'https://example.com/original.mp4':'https://example.com/renewed.mp4';
    return {state:'done',media:[{kind:'video',url}]};
  },
 };
 const directory=await root(),channel=await Channel.open({root:directory,drivers:{cli}}),token='synthetic-only-'.repeat(3);
 const service=await startServer({channel,token});
 t.after(async()=>{
  releaseQuote.resolve();
  releaseSubmission.resolve();
  releaseObservation.resolve();
  await service.close();
  await fs.rm(directory,{recursive:true,force:true});
 });
 const id='seedance-original',headers={authorization:'Bearer '+token,'content-type':'application/json','x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile,'x-ordiweft-job':id};
 const get=()=>fetch(service.url+'/v1/tasks/'+id,{headers,signal:AbortSignal.timeout(2000)}).then(r=>{
  assert.equal(r.status,200);
  return r.json();
 });
 const post=request=>fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(request),signal:AbortSignal.timeout(2000)});
 const request={...command(id),count:1};
 const posted=await post(request);
 assert.equal(posted.status,202);
 const receipt=await posted.json();
 assert.equal(receipt.id,id);
 assert.equal(receipt.state,'prepared');
 await quoteStarted.promise;
 assert.equal((await get()).state,'prepared');
 assert.equal((await (await post(request)).json()).id,id);
 assert.equal((await post({...request,prompt:'changed'})).status,409);
 assert.equal(paid,0);
 releaseQuote.resolve();
 await submissionStarted.promise;
 assert.equal((await get()).state,'dispatching');
 releaseSubmission.resolve();
 await Promise.all([...channel.pending.values()]);
 assert.equal((await get()).state,'running');
 await observationStarted.promise;
 assert.equal((await get()).state,'running');
 releaseObservation.resolve();
 await Promise.all([...channel.observing.values()]);
 assert.equal((await get()).state,'running');
 await Promise.all([...channel.observing.values()]);
 const completed=service.url+'/v1/completed-video/'+id;
 const actor='a'.repeat(64);
 const observationCount=observations;
 const journalCount=(await fs.readdir(path.join(directory,hash(id)))).length;
 assert.equal((await fetch(completed,{headers})).status,404);
 assert.equal((await fetch(completed,{headers:{...headers,'x-ordiweft-actor':'b'.repeat(64)}})).status,404);
 const proof=await fetch(completed,{headers:{...headers,'x-ordiweft-actor':actor}});
 assert.equal(proof.status,200);
 assert.deepEqual(await proof.json(),{id,state:'done',submission:'accepted',route:'cli',model:'seedance',
  commandDigest:hash(canonical(request)),receiptDigest:hash(canonical({runId:'original-run',threadId:'original-thread'})),
  mediaURL:'https://example.com/original.mp4'});
 assert.equal(observations,observationCount);
 assert.equal((await fs.readdir(path.join(directory,hash(id)))).length,journalCount);
 assert.equal((await fetch(completed+'?refresh=1',{headers:{...headers,'x-ordiweft-actor':'b'.repeat(64)}})).status,404);
 assert.equal(observations,observationCount);
 const refreshed=await fetch(completed+'?refresh=1',{headers:{...headers,'x-ordiweft-actor':actor}});
 assert.equal(refreshed.status,200);
 assert.equal((await refreshed.json()).mediaURL,'https://example.com/renewed.mp4');
 assert.equal(observations,observationCount+1);
 assert.equal(paid,1);
});

test('unsupported journal reader semantics reject all chains before appending receiptless recovery',async()=>{
 const directory=await root(),ids=['unfinished','unsupported'];
 const before=[];
 for(const id of ids){
  const folder=path.join(directory,hash(id));await fs.mkdir(folder);
  const request=command(id),reader=structuredClone(readerRequirement);if(id==='unsupported')reader.capabilities[0].version=99;
  const record={version:3,reader,sequence:1,previous:null,id,digest:hash(canonical(request)),request,state:'submitting',submission:'unknown',route:'cli',account:'synthetic'};
  const bytes=canonical(record);await fs.writeFile(path.join(folder,'state-00000001.json'),bytes);before.push(bytes);
 }
 await assert.rejects(Channel.open({root:directory,drivers:{}}),/incompatible_journal/);
 for(let i=0;i<ids.length;i++){
  const folder=path.join(directory,hash(ids[i]));assert.deepEqual(await fs.readdir(folder),['state-00000001.json']);assert.equal(await fs.readFile(path.join(folder,'state-00000001.json'),'utf8'),before[i]);
 }
});
