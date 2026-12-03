import test from 'node:test';import assert from 'node:assert/strict';
import {arkDriver} from './drivers.mjs';
const video='doubao-seedance-2-5-260628',image='doubao-seedream-5-5-261028';
test('official API tariffs use the submitted body and never make a generation request',async t=>{
 const old=Date.now;Date.now=()=>Date.parse('2026-11-15T12:00:00+08:00');t.after(()=>{Date.now=old});
 const flash='doubao-seedance-2-5-flash-261115';
 const api=arkDriver('synthetic-never-transmitted',[video,flash,image,'doubao-seedream-5-0-260128']);
 api.call=()=>assert.fail('No provider HTTP during pricing');
 const r={model:video,prompt:'fixture',count:1,parameters:{duration:5,ratio:'16:9',resolution:'720p',watermark:false}};
 for(const [patch,expected]of [[{},7.56],[{duration:10},15.12],[{resolution:'1080p'},18.711],[{draft:true,resolution:'1080p'},3.362625]]){
  const q=await api.quote({...r,parameters:{...r.parameters,...patch}});assert.equal(q.known,true);assert.equal(q.amount,expected);assert.equal(q.currency,'CNY');
 }
 assert.equal((await api.quote({...r,prompt:'different wording'})).amount,7.56);
 const normalImage={model:image,prompt:'fixture',parameters:{size:'1.5K',aspect_ratio:'1:1',background:'auto',output_format:'png',optimize_prompt_options:{mode:'standard'},layer_decomposition:false,watermark:false}};
 assert.equal((await api.quote(normalImage)).amount,0.13);
 for(const parameters of [{...normalImage.parameters,background:'transparent'},{...normalImage.parameters,optimize_prompt_options:{mode:'standard',extra:true}}])assert.equal((await api.quote({...normalImage,parameters})).known,false);
 for(const [resolution,expected]of [['1.5K',0.13],['2K',0.23]])assert.equal((await api.quote({model:image,prompt:'fixture',parameters:{resolution,ratio:'1:1',watermark:false}})).amount,expected);
 for(const modified of [{...r,parameters:{...r.parameters,duration:-1}},{...r,parameters:{...r.parameters,ratio:'adaptive'}},{...r,inputs:{video:['https://example.com/reference.mp4']}},{...r,sourceJob:'original'},{...r,count:2},{model:'doubao-seedream-5-0-260128',parameters:{resolution:'2K'}},{model:image,parameters:{resolution:'1.5K',web_search:true}},{model:image,parameters:{resolution:'1.5K',sequential_image_generation:'auto'}}])assert.equal((await api.quote(modified)).known,false);
 assert.equal((await api.quote({...r,model:flash})).known,false);
 Date.now=()=>Date.parse('2026-11-18T12:00:00+08:00');
 assert.equal((await api.quote({...r,model:flash})).amount,4.968);
 assert.equal((await api.quote({...r,model:flash,parameters:{...r.parameters,resolution:'1080p'}})).known,false);
 const mini='doubao-seedance-2-0-mini-260615',miniAPI=arkDriver('synthetic-never-transmitted',[mini]);
 const miniRequest={...r,model:mini};
 assert.equal((await miniAPI.quote(miniRequest)).known,false);
 Date.now=()=>Date.parse('2026-11-27T12:00:00+08:00');
 assert.equal((await miniAPI.quote(miniRequest)).amount,2.484);
 for(const patch of [{duration:16},{draft:true},{resolution:'1080p'},{ratio:'adaptive'}])assert.equal((await miniAPI.quote({...miniRequest,parameters:{...r.parameters,...patch}})).known,false);
 assert.equal((await miniAPI.quote({...miniRequest,inputs:{video:['https://example.com/video.mp4']}})).known,false);
 Date.now=()=>Date.parse('2026-12-15T00:00:00+08:00');assert.equal((await api.quote(r)).known,false);
});
