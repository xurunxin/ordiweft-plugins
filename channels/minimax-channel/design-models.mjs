import {ChannelError,modelID} from './contract.mjs';

const endpoints={
 nano_banana_2_flash:['image','nano_banana','/api/v2/image/nano_banana/generate','/api/v2/image/nano_banana/tasks'],
 nano_banana_2:['image','nano_banana','/api/v2/image/nano_banana/generate','/api/v2/image/nano_banana/tasks'],
 'midjourney-8.2':['image','midjourney','/api/v1/image/midjourney/generate','/api/v1/image/midjourney/tasks'],
 'elevenlabs-music-v2':['music','elevenlabs_music','/api/v2/audio/music/elevenlabs','/api/v2/audio/music/elevenlabs/tasks']
};
export const designModel=id=>endpoints[id];
export function validateDesignRequest(r){
 const id=modelID(r),profile=designModel(id);if(!profile)return;
 const p=r.parameters??{},images=r.inputs?.image??[];
 const fail=()=>{throw new ChannelError('subscription_parameters_incompatible')};
 if(r.channel==='api'||p.aigc_watermark===true||(r.inputs?.video?.length??0)||(r.inputs?.audio?.length??0))fail();
 if(profile[0]==='image'){
  if(typeof r.prompt!=='string'||!r.prompt.trim()||Array.from(r.prompt).length>(profile[1]==='midjourney'?2000:5000))fail();
  if(images.length>(profile[1]==='midjourney'?4:10)||r.count!==(profile[1]==='midjourney'?4:1))fail();
  if(profile[1]==='nano_banana'&&!['auto','1K','2K','4K'].includes(p.resolution))fail();
  if(profile[1]==='midjourney'){
   if(!['1k','2k'].includes(p.clarity)||!Number.isInteger(p.stylize)||p.stylize<0||p.stylize>1000||!Number.isInteger(p.chaos)||p.chaos<0||p.chaos>100||!Number.isInteger(p.weird)||p.weird<0||p.weird>3000)fail();
   if(/(?:^|\s)--(?:v|version|niji)(?:\s|=|$)/i.test(r.prompt))fail();
  }
 }else{
  if(!r.prompt?.trim()||Array.from(r.prompt).length>2000||images.length||r.count!==1||p.is_instrumental!==true)fail();
  if(p.duration!==undefined&&(!Number.isInteger(p.duration)||p.duration<3||p.duration>600))fail();
 }
}
export async function designBody(r,upload){
 validateDesignRequest(r);const id=modelID(r),profile=designModel(id),p=r.parameters;
 if(profile[1]==='nano_banana')return {model_name:id,prompt:r.prompt,aspect_ratio:p.aspect_ratio,resolution:p.resolution,image_paths:r.inputs?.image??[],aigc_watermark:false};
 if(profile[1]==='elevenlabs_music')return {model_id:'music_v2',prompt:r.prompt.trim(),force_instrumental:true,...p.duration?{music_length_ms:p.duration*1000}:{},aigc_watermark:false};
 const urls=[];for(const image of r.inputs?.image??[])urls.push(await upload(image,'image'));
 let prompt=[...urls,r.prompt].join(' ');
 if(p.aspect_ratio!=='auto'&&!/(?:^|\s)--ar(?:\s|=)/i.test(prompt))prompt+=' --ar '+p.aspect_ratio;
 for(const key of ['stylize','chaos','weird'])if(!new RegExp('(?:^|\\s)--'+key+'(?:\\s|=)','i').test(prompt))prompt+=' --'+key+' '+p[key];
 prompt+=' --v 8.2';
 return {prompt,params:{aspect_ratio:p.aspect_ratio,clarity:p.clarity,stylize:String(p.stylize),chaos:String(p.chaos),weird:String(p.weird),version:'8.2'},aigc_watermark:false};
}
