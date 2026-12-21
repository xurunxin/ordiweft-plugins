import fs from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
const {generation}=JSON.parse(await fs.readFile(new URL('../release.template.json',import.meta.url),'utf8'));
test('new image and video nodes use canonical models and prefer CLI without duplicate alias choices',()=>{
 const nodes=generation.nodes.filter(node=>['image.generate','video.generate'].includes(node.capability));
 assert.equal(nodes.length,2);
 for(const node of nodes){
  const model=generation.models.find(m=>m.id===node.model);
  assert.ok(model&&!model.hidden);
  assert.equal(model.fields.channel.default,'auto');
 }
 const visible=generation.models.filter(m=>!m.hidden);
 assert.equal(new Set(visible.map(m=>m.label)).size,visible.length);
  for(const m of visible.filter(m=>m.capability!=='music.generate'&&!m.id.startsWith('doubao-seedance-2-6-')&&!['happywan','kling-4.5-preview'].includes(m.id)))assert.equal(m.fields.channel.default,'auto');
 for(const id of ['seedream-5.5-auto','seedance-2.5-auto'])assert.equal(generation.models.find(m=>m.id===id).hidden,true);
});
test('Seed Audio 1.0 has its own model entry, modes and one mixed audio output',()=>{
 const node=generation.nodes.find(node=>node.capability==='music.generate');
 assert.equal(node.model,'seed-audio-1.0');
 const model=generation.models.find(model=>model.id===node.model);
 assert.deepEqual(model.inputKinds,['image','audio']);
 assert.deepEqual(model.outputKinds,['audio']);
 assert.deepEqual(model.fields.channel.enum,['api']);
 const modes=model.fields.input_mode.inputModes;
 assert.deepEqual(Object.values(modes).map(mode=>[mode.images.max,mode.audios.max,mode.videos.max]),
  [[0,0,0],[1,0,0],[0,3,0]]);
 assert.ok(!generation.models.some(model=>model.id==='seed-audio-1.5'));
});
test('Seed Audio 1.5 declares independent image, audio, video, separation and dubbing inputs',async()=>{
 const id='doubao-seed-audio-1-5-261128';
 const model=generation.models.find(m=>m.id===id);
 assert.deepEqual(model.fields.channel.enum,['api','cli']);
 assert.equal(model.fields.channel.default,'api');
 const modes=model.fields.input_mode.inputModes;
 assert.deepEqual(Object.values(modes).map(mode=>[mode.images.max,mode.audios.max,mode.videos.max]),
  [[0,0,0],[1,0,0],[0,6,0],[0,0,1],[0,6,1],[0,1,0],[0,0,1]]);
 assert.deepEqual(model.outputCount,[{when:{input_mode:'separate'},maximum:6}]);
 const policy=JSON.parse(await fs.readFile(new URL('../fixtures/policies/generate-audio15.json',import.meta.url),'utf8'));
 assert.deepEqual(policy.models,{[id]:id});
 assert.equal(policy.body.inputs.audio.encoding,'public-or-data-url');
 assert.equal(policy.body.inputs.videoURLs.encoding,'public-url');
});
test('Flash has its own model ID, reference limits and published video options',async()=>{
 const id='doubao-seedance-2-5-flash-261115',m=generation.models.find(x=>x.id===id);
 assert.equal(m.label,'Seedance 2.5 Flash');
 assert.equal(m.maxInputs,20);
 assert.deepEqual(m.fields.resolution.enum,['480p','720p']);
 assert.deepEqual(m.fields.duration.enum,[-1,...Array.from({length:27},(_,i)=>i+4)]);
 const {images,videos,audios}=m.fields.input_mode.inputModes.reference;
 assert.deepEqual([images.max,videos.max,audios.max],[10,5,5]);
 assert.equal(m.fields.draft,undefined);
 assert.equal(m.draftOutput,undefined);
 for(const name of ['generate','quote']){
  const p=JSON.parse(await fs.readFile(new URL('../fixtures/policies/'+name+'.json',import.meta.url),'utf8'));
  assert.equal(p.models[id],id);
 }
});

test('API-capable Seedance models declare sound while finalization stays tied to its Draft',()=>{
 for(const m of generation.models.filter(m=>m.id.includes('seedance')&&m.fields.channel?.enum.includes('api')&&!m.fromDraft))assert.deepEqual(m.fields.generate_audio,{type:'boolean',label:'生成音频'});
 const final=generation.models.find(m=>m.fromDraft);
 assert.ok(final.hidden);
 assert.ok(final.fromDraft.models.includes('doubao-seedance-2-5-260628'));
 assert.equal(final.fields.channel,undefined);
 assert.equal(final.fields.generate_audio,undefined);
});

test('CLI-only catalog entries keep API generation and duration facts distinct',async()=>{
 const happyWan=generation.models.find(m=>m.id==='happywan');
 assert.deepEqual(happyWan.fields.channel.enum,['cli']);
 assert.equal(happyWan.fields.duration.enum.at(-1),45);
 assert.deepEqual(happyWan.fields.input_mode.enum,['text','reference','edit','extend']);
 for(const model of generation.models.filter(m=>m.id.startsWith('doubao-seedance-2-0-'))){
  assert.equal(model.audioRequiresVisual,true);
  assert.equal(model.fields.input_mode.inputModes.reference.audios.max,3);
 }
 for(const name of ['generate','quote']){
  const p=JSON.parse(await fs.readFile(new URL('../fixtures/policies/'+name+'.json',import.meta.url),'utf8'));
  assert.equal(p.models.happywan,'happywan');
  assert.equal(p.body.inputs.videoDurationMs.encoding,'video-duration-ms');
 }
});

test('Kling Preview stays disabled by default and has its own CLI-only promotion pair',async()=>{
 const m=generation.models.find(m=>m.id==='kling-4.5-preview');
 assert.ok(!m.hidden);
 assert.deepEqual(m.fields.channel.enum,['cli']);
 assert.deepEqual(m.fields.resolution.enum,['480p','1080p']);
 assert.equal(m.maxInputs,0);
 assert.equal(m.fields.duration.enum.at(-1),45);
 assert.equal(m.defaultDisabled,true);
 assert.equal(m.fields[m.draftOutput.parameter].type,'boolean');
 const final=generation.models.find(x=>x.id===m.draftOutput.finalModel);
 assert.equal(final.hidden,true);
 assert.deepEqual(final.fromDraft.models,[m.id]);
 assert.deepEqual(Object.keys(final.fields),['sourceJob']);
 for(const policy of ['generate','quote']){
  const p=JSON.parse(await fs.readFile(new URL('../fixtures/policies/'+policy+'.json',import.meta.url),'utf8'));
  assert.equal(p.models[m.id],m.id);
  assert.equal(p.models[final.id],m.id);
 }
});

test('every synthetic channel response satisfies the release minimum version and required capabilities',async()=>{
 const root=new URL('../',import.meta.url);
 const release=JSON.parse(await fs.readFile(new URL('release.template.json',root),'utf8'));
 const required=release.compatibility.channel;
 for(const file of (await fs.readdir(new URL('fixtures/',root))).filter(x=>x.startsWith('verification')&&x.endsWith('.json'))){
  const fixture=JSON.parse(await fs.readFile(new URL('fixtures/'+file,root),'utf8'));
  const probes=fixture.exchanges.filter(e=>e.channelProbe);
  assert.ok(probes.length,file);
  for(const e of probes){
   const ad=JSON.parse(Buffer.from(e.body,'base64').toString());
   assert.ok(ad.implementationVersion.localeCompare(required.minimumVersion,'en',{numeric:true})>=0,file);
   for(const cap of required.capabilities)assert.ok(ad.capabilities.some(c=>c.id===cap.id&&c.version===cap.version),cap.id);
  }
 }
});

test('Seedance 2.6 bindings are CLI-only and preserve per-model limits',async()=>{
 for(const [id,resolutions,limits] of [['doubao-seedance-2-6-261215',['720p','1080p','4k'],[30,10,10]],['doubao-seedance-2-6-flash',['720p','1080p'],[10,5,5]]]){
  const m=generation.models.find(x=>x.id===id);
  const {images,videos,audios}=m.fields.input_mode.inputModes.reference;
  assert.deepEqual([images.max,videos.max,audios.max],limits);
  assert.deepEqual(m.fields.channel.enum,['cli']);
  assert.deepEqual(m.fields.resolution.enum,resolutions);
  assert.equal(m.draftOutput,undefined);
  for(const name of ['generate','quote'])assert.equal(JSON.parse(await fs.readFile(new URL('../fixtures/policies/'+name+'.json',import.meta.url),'utf8')).models[id],id);
 }
});
