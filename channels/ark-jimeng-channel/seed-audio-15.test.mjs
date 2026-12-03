import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {Channel} from './channel.mjs';
import {seedAudio15Model} from './contract.mjs';
import {arkDriver} from './drivers.mjs';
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
 const rejected=await channel.submit({...separate,jobId:'wrong-channel',channel:'cli'});
 assert.equal(rejected.state,'rejected');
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
