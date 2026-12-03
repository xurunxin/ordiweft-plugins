import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Channel} from './channel.mjs';
import {channelAdvertisement,seedAudioModel} from './contract.mjs';
import {startServer} from './server.mjs';
import {seedAudioDriver} from './seed-audio.mjs';

const command={jobId:'original-audio',actor:'a'.repeat(64),model:seedAudioModel,count:1,prompt:'一句对白与鸟鸣。'};
const image='data:image/png;base64,AAAA';
const audio='data:audio/wav;base64,AAAA';

test('Seed Audio 1.0 accepts independent reference modes and refuses video and cross-version use',()=>{
 const driver=seedAudioDriver('fixture',true);
 assert.equal(driver.supports(command),true);
 assert.equal(driver.supports({...command,model:'seed-audio-1.5'}),false);
 assert.equal(seedAudioDriver('fixture',false).supports(command),false);
 assert.equal(driver.validate(command).references,undefined);
 assert.deepEqual(driver.validate({...command,inputs:{image:[image]}}).references,[{image_data:'AAAA'}]);
 assert.deepEqual(driver.validate({...command,prompt:'用 @音频1 及 @音频2',inputs:{audio:[audio,audio]}}).references,
  [{audio_data:'AAAA'},{audio_data:'AAAA'}]);
 for(const invalid of [
  {inputs:{video:['attached.mp4']}},{inputs:{image:[image],audio:[audio]}},
  {inputs:{audio:[audio]}},{prompt:'@音频2',inputs:{audio:[audio]}},
  {parameters:{input_mode:'text'},inputs:{image:[image]}},{count:2}
 ])assert.throws(()=>driver.validate({...command,...invalid}),/seed_audio_/);
});

test('Seed Audio stays on its original API and serves stored bytes after restart',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-seed-audio-'));
 const token='synthetic-seed-audio-token-'.repeat(2);
 const bytes=Buffer.from('exact provider audio bytes fixture');
 let calls=0;
 const driver=seedAudioDriver('fixture',true,{fetcher:async (url,init)=>{
  calls++;
  assert.equal(url,'https://openspeech.bytedance.com/api/v3/tts/create');
  assert.equal(init.headers['X-Api-Request-Id'],command.jobId);
  assert.deepEqual(JSON.parse(init.body).audio_config,{format:'mp3',sample_rate:48000,speech_rate:0,loudness_rate:0,pitch_rate:0});
  return Response.json({code:0,audio:bytes.toString('base64'),duration:2.5,original_duration:2.5},
   {headers:{'x-tt-logid':'fixture-server-request'}});
 }});
 const drivers={audio:driver,cli:{supports:()=>assert.fail('Seed Audio must not touch the CLI')}};
 let channel=await Channel.open({root,drivers});
 let service=await startServer({channel,token});
 t.after(()=>service.close());
 const headers={authorization:'Bearer '+token,'content-type':'application/json','x-ordiweft-job':command.jobId,
  'x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile};
 const get=(pathname,overrides={})=>fetch(service.url+pathname,{headers:{...headers,...overrides}});
 const submit=()=>fetch(service.url+'/v1/tasks',{method:'POST',headers,body:JSON.stringify(command)});
 assert.equal((await submit()).status,202);
 let result;
 for(let attempt=0;attempt<50;attempt++){
  result=await get('/v1/tasks/'+command.jobId).then(r=>r.json());
  if(!['prepared','running','dispatching'].includes(result.state))break;
  await delay(20);
 }
 assert.equal(result.route,'api');
 assert.equal(result.state,'done');
 assert.deepEqual(result.media,[{kind:'audio',stored:true}]);
 assert.equal(result.metadata.requestId,'fixture-server-request');
 await service.close();
 channel=await Channel.open({root,drivers});
 service=await startServer({channel,token});
 assert.equal((await submit()).status,202);
 assert.equal((await get('/v1/audio/'+command.jobId,{'x-ordiweft-job':'other'})).status,404);
 assert.equal((await get('/v1/audio/'+command.jobId,{authorization:'Bearer other'})).status,401);
 const fetched=await get('/v1/audio/'+command.jobId);
 assert.equal(fetched.status,200);
 assert.deepEqual(Buffer.from(await fetched.arrayBuffer()),bytes);
 assert.equal(calls,1);
});
