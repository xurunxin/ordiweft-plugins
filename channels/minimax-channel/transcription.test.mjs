import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {normalizeTranscription,submitTranscription,transcriptionInput} from './transcription.mjs';
import {officialDriver} from './drivers.mjs';import {officialQuote} from './pricing.mjs';import {Channel} from './channel.mjs';
const request=()=>({jobId:'original-transcription',actor:'a'.repeat(64),model:'asr-1.0',prompt:'',count:1,channel:'api',parameters:{language:'zh',source_duration_ms:2000},inputs:{audio:['data:audio/wav;base64,'+Buffer.from('synthetic fixed audio').toString('base64')]}});
const raw=()=>({text:'你好！来。',duration:2,trace_id:'trace-original',n_speakers:2,segments:[{start:.1,end:.3,text:'你',speaker:'S1'},{start:.3,end:.6,text:'好！',speaker:'S1'},{start:1,end:1.5,text:'来。',speaker:'S2'}]});

test('ASR accepts the host unpublished URL placeholder, never a second audio source',()=>{
 const r=request();r.inputs={...r.inputs,image:[],video:[],audioURLs:['']};
 assert.equal(transcriptionInput(r).mime,'audio/wav');
 for(const value of [['https://example.com/other.wav'],['',''],null]){
  r.inputs.audioURLs=value;assert.throws(()=>transcriptionInput(r),/asr_input_unsupported/);
 }
});

test('ASR sends one multipart verbose word request and preserves exact speaker boundaries',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-11-20T00:00:00Z'));
 let calls=0;
 const out=await submitTranscription(request(),'synthetic-key',async(url,init)=>{
  calls++;assert.equal(url,'https://api.minimax.cn/v1/speech_to_text');assert.equal(init.headers.Authorization,'Bearer synthetic-key');assert.equal(init.headers.language,'zh');assert.equal(init.headers['Content-Type'],undefined);
  assert.equal(init.body.get('response_format'),'verbose_json');assert.equal(init.body.get('timestamp_level'),'word');assert.equal(init.body.get('stream'),'false');assert.equal(init.body.get('model'),'asr-1.0');assert.equal(await init.body.get('file').text(),'synthetic fixed audio');
  return new Response(JSON.stringify(raw()),{status:200});
 });
 assert.equal(calls,1);const transcript=JSON.parse(Buffer.from(out.observation.media[0].data,'base64'));
 assert.deepEqual(transcript.words.map(w=>[w.startMs,w.endMs,w.speaker]),[[100,300,'S1'],[300,600,'S1'],[1000,1500,'S2']]);
 assert.deepEqual(transcript.segments.map(s=>s.text),['你好！','来。']);assert.equal(transcript.durationMs,2000);assert.equal(out.observation.metadata.usage.audioMillis,2000);
 assert.equal(officialQuote(request()).amount,.001389);
});

test('ASR never fabricates missing or invalid timestamps and allows actual silence',()=>{
 for(const change of [v=>v.segments[0].start=null,v=>v.segments[1].end=3,v=>v.text='错字',v=>v.segments[2].speaker='bad\nspeaker',v=>v.segments[2].start=.01]){const v=raw();change(v);assert.throws(()=>normalizeTranscription(v,2000),/asr_result_unconfirmed/)}
 assert.deepEqual(normalizeTranscription({text:'',duration:2,segments:[]},2000).words,[]);
 assert.deepEqual(normalizeTranscription({text:'',duration:4,n_speakers:0,trace_id:'original-silent'},4000).words,[]);
 assert.throws(()=>normalizeTranscription({text:'有声音',duration:4,n_speakers:0},4000),/asr_result_unconfirmed/);
});

test('ASR merged subtitles retain the full extent of overlapping word timestamps',()=>{
 const source={text:'你好',duration:2,segments:[{start:.1,end:1.5,text:'你',speaker:'S1'},{start:.3,end:.6,text:'好',speaker:'S1'}]};
 const normalized=normalizeTranscription(source,2000);
 assert.deepEqual(normalized.segments,[{startMs:100,endMs:1500,text:'你好',speaker:'S1'}]);
 assert.deepEqual(normalized.words.map(w=>[w.startMs,w.endMs]),[[100,1500],[300,600]]);
});

test('ASR channel keeps original success across duplicate submission and restart',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ordiweft-asr-channel-'));t.after(()=>rm(root,{recursive:true,force:true}));let calls=0;
 const drivers={api:officialDriver({imageAudioKey:'synthetic',fetcher:async()=>{calls++;return new Response(JSON.stringify(raw()),{status:200})}})};
 let channel=await Channel.open({root,drivers});await channel.submit(request());const done=await channel.observe(request().jobId);assert.equal(done.state,'done');assert.equal(done.media[0].kind,'transcript');await channel.submit(request());await channel.close();
 channel=await Channel.open({root,drivers});try{assert.equal((await channel.observe(request().jobId)).state,'done');await channel.submit(request());assert.equal(calls,1);for(const row of channel.db.prepare('SELECT body FROM observations').all()){assert.equal(row.body.includes('data:audio/'),false,'recorded source leaked into durable journal');assert.equal(row.body.includes(request().inputs.audio[0]),false)}}finally{await channel.close()}
});

test('ASR explicit rejection and lost response are never retried',async()=>{
 let rejected=0;const out=await submitTranscription(request(),'synthetic',async()=>{rejected++;return new Response(JSON.stringify({error:{message:'rate limit'},request_id:'original-rejection'}),{status:429})});assert.equal(out.submission,'not_submitted');assert.equal(rejected,1);
 let lost=0;await assert.rejects(submitTranscription(request(),'synthetic',async()=>{lost++;throw Error('lost response')}));assert.equal(lost,1);
});

test('ASR retains an incompatible original response across restart without another upload',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ordiweft-asr-raw-'));t.after(()=>rm(root,{recursive:true,force:true}));let calls=0;
 const original=JSON.stringify({...raw(),segments:[{text:'无时间戳的原始回复'}]});
 const drivers={api:officialDriver({imageAudioKey:'synthetic',fetcher:async()=>{calls++;return new Response(original,{status:200})}})};
 let channel=await Channel.open({root,drivers});await channel.submit(request());assert.equal((await channel.observe(request().jobId)).state,'unknown');await channel.close();
 channel=await Channel.open({root,drivers});try{
  assert.equal((await channel.observe(request().jobId)).state,'unknown');await channel.submit(request());assert.equal(calls,1);
  const {body}=channel.db.prepare('SELECT body FROM payloads').get();
  assert.equal(Buffer.from(JSON.parse(body),'base64').toString(),original);
  assert.equal(JSON.stringify(channel.view(channel.records.get(request().jobId))).includes('originalResponse'),false);
 }finally{await channel.close()}
});
