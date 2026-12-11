import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const apiFixture=JSON.parse(await readFile(new URL('../fixtures/verification-audio.json',import.meta.url),'utf8'));
const cliFixture=JSON.parse(await readFile(new URL('../fixtures/verification-audio15-stems.json',import.meta.url),'utf8'));
cliFixture.generation.parameters.channel='cli';
const {compatibility}=JSON.parse(await readFile(new URL('../release.template.json',import.meta.url),'utf8'));

for(const [name,fixture,cli] of [
 ['reads and stages the original private API WAV',apiFixture,false],
 ['stages all named stems from the original CLI receipt',cliFixture,true],
]){
 test('compiled Seed Audio adapter '+name,async t=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../dist/adapter.mjs',import.meta.url))],
   {stdio:['pipe','pipe','pipe']});
  t.after(()=>{if(child.exitCode===null)child.kill();});
  const exited=once(child,'close');
  const assets=new Map();
  const calls=[];
  let errors='',completed;
  child.stderr.on('data',bytes=>{errors+=bytes;});
  function send(message){child.stdin.write(JSON.stringify(message)+'\n');}
  function assetHandle(id,data,mime){
   const handle={id,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),mime};
   assets.set(id,{data,handle});
   return handle;
  }
  function asset(operation,mime){
   const exchange=fixture.exchanges.find(item=>item.operation===operation);
   let data=Buffer.from(exchange.body,'base64');
   if(cli&&operation==='observe'){
    const observed=JSON.parse(data);
    observed.route='cli';
    delete observed.metadata;
    data=Buffer.from(JSON.stringify(observed));
   }
   return {status:exchange.status,body:assetHandle(operation,data,mime)};
  }
  const inputs=cli?[{kind:'audio',role:'reference_audio',asset:assetHandle('source',Buffer.from(fixture.inputs[0].data,'base64'),'audio/wav')}]:[];
  const profile='a'.repeat(64);
  send({hostProtocol:1,apiVersion:2,generation:fixture.generation,inputs,
   compatibility:{version:1,profile,host:compatibility.host,required:compatibility}});
  for await(const line of createInterface({input:child.stdout})){
   const frame=JSON.parse(line);
   if(frame.kind==='complete'){completed=frame;child.stdin.end();continue;}
   const {id,service,operation,input}=frame;
   calls.push(id);
   let result;
   switch(service+'.'+operation){
    case 'runtime.negotiate': result={version:1,profile}; break;
    case 'connections.request':
     assert.ok((cli?['generate-audio15']:['generate','audio-result']).includes(input.operation));
     result=asset(input.operation,input.operation==='audio-result'?'application/octet-stream':'application/json');
     break;
    case 'jobs.checkpoint':
     assert.equal(input.metadata.originalCall,'original-submit');
     result={accepted:true};
     break;
    case 'jobs.wait':
     assert.equal(input.name,'result');
     result={receipt:{callId:'original-observation-0'},response:asset('observe','application/json')};
     break;
    case 'assets.read': {
     const {data}=assets.get(input.id);
     const chunk=data.subarray(input.offset,input.offset+input.limit);
     result={data:chunk.toString('base64'),nextOffset:input.offset+chunk.length,eof:input.offset+chunk.length===data.length};
     break;
    }
    case 'transfers.download': {
     assert.ok(cli);
     assert.equal(input.callId,'original-observation-0');
     const download=fixture.downloads.find(item=>item.name===input.name);
     result={asset:assetHandle(download.name,Buffer.from(download.body,'base64'),'audio/wav')};
     break;
    }
    case 'media.inspect': {
     const {data,handle}=assets.get(input.id);
     assert.equal(data.toString('ascii',8,12),'WAVE');
     result={...handle,durationMs:1000*data.readUInt32LE(40)/data.readUInt32LE(28)};
     break;
    }
    case 'media.derive': {
     assert.equal(input.operation,'audio.normalize-wav');
     const original=assets.get(input.id);
     const handle={...original.handle,id:'normalized',mime:'audio/wav'};
     assets.set(handle.id,{data:original.data,handle});
     result={asset:handle};
     break;
    }
    case 'outputs.stage': {
     const {handle}=assets.get(input.id);
     const output=cli?fixture.outputs[Number(id.at(-1))]:{sha256:fixture.outputSha256};
     assert.equal(handle.sha256,output.sha256);
     assert.equal(handle.mime,'audio/wav');
     assert.equal(input.trackName,output.trackName);
     result={output:{...handle,id:cli?'stem-'+id.at(-1):'mixed-output'}};
     break;
    }
    case 'assets.release':
     assert.ok(assets.delete(input.id));
     result={released:true};
     break;
    default: assert.fail('Unexpected host operation '+service+'.'+operation);
   }
   send({version:1,id,result});
  }
  const [code]=await exited;
  assert.equal(code,0,errors);
  assert.deepEqual(completed.outputs,cli?['stem-0','stem-1','stem-2']:['mixed-output']);
  assert.equal(completed.metadata.channel,cli?'cli':'api');
  assert.equal(calls.filter(id=>id==='original-submit').length,1);
  assert.equal(calls.filter(id=>id.startsWith('original-stage-')).length,cli?3:1);
  assert.equal(assets.size,cli?1:0);
 });
}
