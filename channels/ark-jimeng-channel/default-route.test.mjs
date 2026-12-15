import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {Channel} from './channel.mjs';import {arkDriver,buildArkBody,cliProtocol} from './drivers.mjs';
const image='doubao-seedream-5-5-261028',video='doubao-seedance-2-5-260628';
const request=(model,parameters={},jobId='display')=>({jobId,actor:'a'.repeat(64),channel:'auto',model,prompt:'fixture',parameters:{watermark:false,...parameters}});
const imageParameters={size:'2K',aspect_ratio:'1:1',output_format:'auto',background:'auto',layer_decomposition:false,web_search:false,sequential_image_generation:'disabled'};
const videoParameters={duration:5,ratio:'16:9',resolution:'720p',draft:false,input_mode:'text'};
// Route selection depends on a known tariff. Expiry itself is covered by ark-pricing.test.mjs.
test.beforeEach(t=>t.mock.method(Date,'now',()=>Date.parse('2026-12-01T12:00:00+08:00')));
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-default-route-')),calls=[];let balance=1000;
 const cli=cliProtocol({stateRoot:root,identity:'synthetic-cli',teamId:'0',watermark:false,verifyAccount:async()=>{},command:async args=>{
  calls.push(args);const success=data=>({status:'success',context:{teamId:'0'},data});
  if(args[0]==='watermark')return success({enabled:false});
  if(args[0]==='model'){const modelId=args.at(-1);return success({modelId,type:modelId.startsWith('seedream')?'image':'video',team_id:'0',resolutions:['1.5K','2K','720p'],defaultResolution:'720p',ratios:['1:1','16:9'],ratioOptional:true,durations:{min:4,max:30,step:1,default:5},references:{image:30,total:50}});}
  if(args[0]==='credit'&&args[1]==='get')return success({unit:'credit',team_id:'0',balance});
  if(args[0]==='credit')return success({modelId:args[args.indexOf('--model')+1],priceStatus:'reference',estimatedCredits:4});
  if(args[0].startsWith('generate-'))return {status:'running',data:{thread_id:'original-thread',run_id:'original-run'}};
  if(args[0]==='query-result')return {status:'running',data:{thread_id:'original-thread',run_id:'original-run',completed:false}};
  assert.fail('unexpected CLI operation '+args[0]);
 }});
 const api=arkDriver('synthetic-never-transmitted',[image,video]);api.call=()=>assert.fail('No real provider HTTP');
 const channel=await Channel.open({root,drivers:{cli,api}});t.after(()=>channel.close());
 return {channel,api,calls,setBalance:value=>{balance=value}};
}
test('channel defaults actually quote and submit via CLI without inventing audio or format flags',async t=>{
 for(const [model,parameters,id]of [[image,imageParameters,'default-image'],[video,videoParameters,'default-video']]){
  const {channel,calls,api}=await fixture(t);api.submit=()=>assert.fail('Default must not submit to API');
  await channel.subscriptionSettings.update({revision:1,concurrency:1});
  const original=request(model,parameters,id);delete original.channel;
  const quote=await channel.quote(original);assert.equal(quote.route,'cli');assert.equal(quote.known,true);
  const result=await channel.submit(original);assert.equal(result.route,'cli');
  await Promise.allSettled([...channel.pending.values()]);
  await channel.submit(original);
  const full=await channel.quote(request(model,parameters,'capacity-preview'));assert.equal(full.route,'api');assert.equal(full.known,true);
  assert.equal(calls.filter(a=>a[0].startsWith('generate-')).length,1);
  assert.equal(calls.some(a=>a.includes('--generate-audio')||a.includes('--output-format')),false);
 }
});
test('explicit PNG and sound choices retain API meaning; unknown wallet does not imply an API fallback',async t=>{
 const {channel,setBalance}=await fixture(t);
 for(const r of [request(image,{...imageParameters,output_format:'png'}),request(image,{...imageParameters,output_format:'jpeg'}),...([false,true].map(generate_audio=>request(video,{...videoParameters,generate_audio})))]){
  const q=await channel.quote(r);assert.equal(q.route,'api');assert.equal(q.known,true);
  const body=buildArkBody(r);if(r.model===image)assert.equal(body.output_format,r.parameters.output_format);else assert.equal(body.generate_audio,r.parameters.generate_audio);
  const only=await channel.quote({...r,channel:'cli'});assert.equal(only.route,'cli');assert.equal(only.known,false);
 }
 assert.equal(buildArkBody(request(image,imageParameters)).output_format,undefined);
 assert.equal(buildArkBody(request(image,imageParameters)).background,undefined);
 setBalance(NaN);const unknown=await channel.quote(request(image,imageParameters));assert.equal(unknown.route,'cli');assert.equal(unknown.known,false);
 setBalance(0);const insufficient=await channel.quote(request(image,imageParameters));assert.equal(insufficient.route,'api');assert.equal(insufficient.known,true);
 assert.equal(channel.records.size,0);
});
