import https from 'node:https';
import http from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {Channel} from './channel.mjs';
import {seedAudio15Model} from './contract.mjs';
import {arkDriver,cliProtocol} from './drivers.mjs';
import {buildSeedAudio15Body,seedAudio15Result} from './seed-audio-15.mjs';

const audio='data:audio/wav;base64,AAAA';
const image='data:image/png;base64,AAAA';
const video='https://input.invalid/source.mp4?signature=fixture';
const command={jobId:'seed-audio-15-fixture',actor:'a'.repeat(64),model:seedAudio15Model,channel:'api',prompt:'分离人声、背景音乐和音效'};
const separate={...command,parameters:{input_mode:'separate',output_format:'mp3'},inputs:{audio:[audio]}};
const dubbing={...command,prompt:'',parameters:{input_mode:'dubbing',target_language:'en'},inputs:{videoURLs:[video]}};
const original={id:'audio-fixture-123',model:seedAudio15Model,content:{audios:[
 {type:'speaker',url:'https://media.invalid/voice.mp3',description:'旁白'},
 {type:'bgm',url:'https://media.invalid/music.mp3'},
 {type:'sfx',url:'https://media.invalid/sfx.mp3'}
]},usage:{duration_ms:12345,final_duration_ms:12000}};

test('Seed Audio 1.5 keeps creation, separation and dubbing on their official content roles',()=>{
 const roles=value=>buildSeedAudio15Body(value).content.map(v=>v.role??v.type);
 assert.deepEqual(roles(command),['text']);
 assert.deepEqual(roles({...command,parameters:{input_mode:'image_reference'},inputs:{image:[image]}}),['text','reference_image']);
 const av={...command,parameters:{input_mode:'audiovisual_reference',speaker_references:'speaker://fixture\nfile://file-fixture'},inputs:{audio:[audio],videoURLs:[video]}};
 assert.deepEqual(roles(av),['text','reference_audio','reference_audio','reference_audio','reference_video']);
 assert.deepEqual(roles(separate),['text','separate_audio']);
 assert.deepEqual(roles(dubbing),['dubbing_video']);
 assert.deepEqual(buildSeedAudio15Body(dubbing).dubbing_config,{target_language:'en'});
 assert.deepEqual(buildSeedAudio15Body(separate).audio_config,{sample_rate:44100});
 assert.deepEqual(roles({...separate,inputs:{audio:['https://input.invalid/mix.wav?signature=fixture']}}),['text','separate_audio']);
 for(const invalid of [
  {...separate,inputs:{audio:[audio,audio]}},{...separate,inputs:{audio:['speaker://fixture']}},
  {...separate,parameters:{...separate.parameters,pitch_rate:2}},{...command,prompt:''},{...command,count:2},
  {...av,inputs:{...av.inputs,image:[image]}},{...av,inputs:{...av.inputs,audio:Array(5).fill(audio)}},
  {...dubbing,prompt:'transcription'},{...dubbing,inputs:{videoURLs:['http://input.invalid/clip.mp4']}}
 ])assert.throws(()=>buildSeedAudio15Body(invalid),/seed_audio_/);
 assert.equal(seedAudio15Result(original,command).observation.state,'unknown');
 const unsupported={...original,content:{audios:[{...original.content.audios[0],type:'unrecognized'}]}};
 assert.deepEqual(seedAudio15Result(unsupported,separate).receipt,{requestId:original.id});
 assert.equal(seedAudio15Result(unsupported,separate).observation.state,'unknown');
});

test('Ark result positions keep separate track identities even when signed URLs repeat',()=>{
 const speaker=original.content.audios[0];
 const repeated={...original,content:{audios:[speaker,{type:'sfx',url:speaker.url}]}};
 const {observation}=seedAudio15Result(repeated,separate);
 assert.equal(observation.state,'done');
 assert.deepEqual(observation.media,[
  {kind:'audio',url:speaker.url,trackName:'1. 人声 · 旁白'},
  {kind:'audio',url:speaker.url,trackName:'2. 音效'}
 ]);
});

test('Ark receives one original submission and its named tracks survive channel restart',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-seed-audio-15-'));
 let calls=0;
 const api=arkDriver('fixture-key',[seedAudio15Model],{fetcher:async(url,init)=>{
  calls++;
  assert.equal(url,'https://ark.cn-beijing.volces.com/api/v3/contents/generations');
  assert.equal(init.method,'POST');
  assert.equal(init.headers.Authorization,'Bearer fixture-key');
  assert.deepEqual(JSON.parse(init.body),buildSeedAudio15Body(separate));
  return Response.json(original);
 }});
 const drivers={api,cli:{supports:()=>assert.fail('Seed Audio 1.5 must not call CLI')}};
 let channel=await Channel.open({root,drivers});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 await channel.submit(separate);
 const result=await channel.observe(separate.jobId);
 assert.equal(result.state,'done');
 assert.equal(result.route,'api');
 assert.deepEqual(result.media.map(track=>track.trackName),['1. 人声 · 旁白','2. 背景音乐','3. 音效']);
 assert.equal(result.metadata.requestId,original.id);
 assert.deepEqual(result.metadata.usage,original.usage);
 await channel.close();
 channel=await Channel.open({root,drivers});
 assert.deepEqual(await channel.submit(separate),result);
 assert.deepEqual(await channel.observe(separate.jobId),result);
 assert.equal(calls,1);
});

test('ambiguous synchronous Ark submission is never replayed',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-seed-audio-15-'));
 let calls=0;
 const api=arkDriver('fixture-key',[seedAudio15Model],{fetcher:async()=>{calls++;throw Error('transport disconnected');}});
 let channel=await Channel.open({root,drivers:{api}});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 await channel.submit(command);
 assert.equal((await channel.observe(command.jobId)).state,'unknown');
 await channel.close();
 channel=await Channel.open({root,drivers:{api}});
 assert.equal((await channel.submit(command)).state,'unknown');
 assert.equal(calls,1);
});

test('an empty audio quote keeps the original CLI run and named stems without submitting to Ark',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-jimeng-audio-'));
 const request={...separate,count:6,jobId:'jimeng-original-stems',channel:'cli'};
 let mode='empty',completed=false,submissions=0,reads=0;
 const cli=cliProtocol({identity:'verified-account',accountID:'fixture',teamId:'0',stateRoot:root,
  verifyAccount:async()=>{},command:async args=>{
   const [verb,sub]=args;
   if(verb==='model'&&sub==='describe')return {status:'success',data:{modelId:'seedaudio_1.5',team_id:'0',type:'audio',taskTypes:[{value:'separate'}]}};
   if(verb==='credit'&&sub==='estimate'){
    if(mode==='error')return {status:'error',error:{code:'TEMPORARY_FAILURE'}};
    const data=mode==='priced'?{estimatedCredits:40,priceStatus:'available'}:
     {estimatedCredits:null,priceStatus:'unknown',reason:'audio output duration and final billing quantity are unknown'};
    return {status:'success',context:{teamId:'0'},data:{...data,team_id:'0',modelId:'seedaudio_1.5'}};
   }
   if(verb==='credit'&&sub==='get')return {status:'success',data:{team_id:'0',unit:'credit',balance:25}};
   if(verb==='generate-audio'){
    submissions++;
    assert.ok(args.includes('--no-canvas'));
    assert.deepEqual(JSON.parse(args[args.indexOf('--parameters')+1]),{task_type:'separate',output_format:'mp3',sample_rate:'44100'});
    assert.deepEqual(await fs.readFile(args[args.indexOf('--audio')+1]),Buffer.from('AAAA','base64'));
    return {status:'running',data:{thread_id:'original-thread',run_id:'original-run'}};
   }
   if(verb==='query-result'){
    reads++;
    assert.equal(args[args.indexOf('--thread-id')+1],'original-thread');
    assert.equal(args[args.indexOf('--run-id')+1],'original-run');
    return {status:completed?'success':'running',data:{thread_id:'original-thread',run_id:'original-run',completed,
     audios:original.content.audios.map(track=>({...track,download_url:track.url}))}};
   }
   assert.fail('Unexpected CLI command '+args.join(' '));
  }});
 const drivers={cli,api:{supports:()=>assert.fail('Explicit Jimeng must not use Ark')}};
 let channel=await Channel.open({root,drivers});
 t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 const quoted=await channel.quote(request);
 assert.deepEqual([quoted.route,quoted.known,quoted.reason],['cli',false,'ark_audio_tariff']);
 await channel.submit(request);
 assert.equal((await channel.observe(request.jobId)).state,'running');
 await channel.close();
 channel=await Channel.open({root,drivers});
 completed=true;
 const finished=await channel.observe(request.jobId);
 assert.equal(finished.route,'cli');
 assert.equal(finished.state,'done');
 assert.deepEqual(finished.media.map(track=>track.trackName),['1. 人声 · 旁白','2. 背景音乐','3. 音效']);
 assert.equal(finished.metadata.jimeng_credit_quote,undefined);
 assert.deepEqual(await channel.submit(request),finished);
 assert.ok(reads>=2);
 mode='error';
 assert.equal((await channel.submit({...request,jobId:'failed-quote'})).errorCode,'cli_quote_unknown');
 mode='priced';
 assert.equal((await channel.submit({...request,jobId:'insufficient-credits'})).errorCode,'cli_credits');
 assert.equal(submissions,1);
});

test('synchronous Ark audio uses one direct POST under the full deadline, without redirects',async t=>{
 let calls=0,mode='success';
 const server=http.createServer((req,res)=>{
  calls++;req.resume();
  assert.equal(req.method,'POST');
  assert.equal(req.headers.authorization,'Bearer fixture');
  if(mode==='redirect')res.writeHead(307,{Location:'/forbidden'}).end('{}');
  else if(mode==='invalid')res.writeHead(200,{'x-request-id':'trace-only'}).end('{');
  else if(mode==='slow')res.writeHead(200).write('{');
  else res.end(JSON.stringify(original));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close()});
 const timeout=AbortSignal.timeout.bind(AbortSignal);
 t.mock.method(AbortSignal,'timeout',ms=>{
  assert.equal(ms,600000);
  return timeout(mode==='slow'?100:ms);
 });
 t.mock.method(globalThis,'fetch',()=>assert.fail('must bypass fetch headers deadline'));
 t.mock.method(https,'request',(url,options,callback)=>{
  assert.equal(url,'https://ark.cn-beijing.volces.com/api/v3/contents/generations');
  assert.equal(options.agent,false);
  return http.request('http://127.0.0.1:'+server.address().port,options,callback);
 });
 const api=arkDriver('fixture',[seedAudio15Model]);
 assert.equal((await api.submit(separate)).receipt.requestId,original.id);
 mode='redirect';await assert.rejects(api.submit(separate),/provider_http_307/);
 mode='invalid';await assert.rejects(api.submit(separate),e=>e.diagnostic.requestId==='trace-only');
 mode='slow';await assert.rejects(api.submit(separate));
 assert.equal(calls,4);
});
