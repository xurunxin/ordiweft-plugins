import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

test('catalog extraction preserves narrowed modes and defaults from a model derived from another', () => {
 const dir = mkdtempSync(join(tmpdir(), 'tapnow-catalog-test-'));
 const input = join(dir, 'models.js');
 try {
  writeFileSync(input, `
   const images = {'nano-banana-flash': {model:'nano-banana-flash', provider:'google'}};
   const h3 = {model:'MiniMax-H3', provider:'minimax', variants:[
    {key:'text', modelType:'text_to_video', options:{resolutions:['2K'], omniReference:true}, defaults:{resolution:'2K'}},
    {key:'image', modelType:'image_to_video', options:{resolutions:['2K']}, defaults:{resolution:'2K'}},
    {key:'reference', modelType:'reference_to_video'},
   ]};
   const max = {...h3, model:'MiniMax-H3-Max', variants:h3.variants?.filter(v=>v.key==='text'||v.key==='image').map(v=>({
    ...v, options:{...v.options, resolutions:['480P','768P'], omniReference:void 0},
    defaults:v.defaults?.resolution==='2K'?{...v.defaults,resolution:'768P'}:v.defaults
   }))};
   const videos = {'seedance-2.5': {model:'seedance-2.5',provider:'tapnow'},'MiniMax-H3-Max':max};
   const gptSize = {'1K':{'1:1':'1024x1024'}, '4K':{'16:9':'3840x2160'}};
   const gptFirst = {'3:2':'1536x1024','2:3':'1024x1536'};
   const dream = {'Auto(4K)':'auto','1:1':'1024x1024'};
   const flux = {'1:1':{width:1024}, '16:9':{width:1280}, extra:1, more:1, last:1};
   const wan = {'480P':{'16:9':'848x480'},'720P':{'1:1':'720x720'}};
  `);
  const script = fileURLToPath(new URL('./tapnow-catalog.mjs', import.meta.url));
  const catalog = JSON.parse(execFileSync(process.execPath, [script, '--input', input, 'https://app.tapnow.ai/assets/fixture.js'], {encoding:'utf8'}));
  const variants = catalog.models.find(model => model.id === 'MiniMax-H3-Max').variants;
  assert.deepEqual(variants.map(v => v.modelType), ['text_to_video', 'image_to_video']);
  assert.deepEqual(variants[0].options, {resolutions:['480P','768P']});
  assert.equal(variants[0].defaults.resolution, '768P');
 } finally {
  rmSync(input, {force:true});
  rmdirSync(dir);
 }
});
