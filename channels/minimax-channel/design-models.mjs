import {ChannelError,httpsURL,modelID} from './contract.mjs';

export const isHappyWan=id=>id==='happywan'||id==='happywan-prime';
const wanEndpoint=['video','wan_i2v','/api/v1/video/wan3/generate','/api/v1/video/wan3/tasks'];
const endpoints={
 happywan:wanEndpoint,
 'happywan-prime':wanEndpoint,
 nano_banana_2_flash:['image','nano_banana','/api/v2/image/nano_banana/generate','/api/v2/image/nano_banana/tasks'],
 nano_banana_2:['image','nano_banana','/api/v2/image/nano_banana/generate','/api/v2/image/nano_banana/tasks'],
 'midjourney-8.2':['image','midjourney','/api/v1/image/midjourney/generate','/api/v1/image/midjourney/tasks'],
 'elevenlabs-music-v2':['music','elevenlabs_music','/api/v2/audio/music/elevenlabs','/api/v2/audio/music/elevenlabs/tasks'],
 'wan3.0-video':wanEndpoint,
 'wan3.0-video-prime':wanEndpoint,
 'kling-v3-omni-video':['video','kling','/api/v1/video/kling-omni/generate','/api/v1/video/kling-omni/tasks'],
 'kling-avatar':['video','kling_avatar','/api/v1/video/kling/avatar','/api/v1/video/kling/avatar'],
 'seed-audio-1.0':['speech','seedaudio','/api/v2/audio/seedaudio/tts','/api/v2/audio/seedaudio/tts/tasks'],
 'music-cover':['music','minimax_music_cover','/api/v2/audio/music/cover/generate','/api/v2/audio/music/cover/generate/tasks']
};
export const designModel=id=>Object.hasOwn(endpoints,id)?endpoints[id]:undefined;

const within=(value,min,max)=>typeof value==='number'&&value>=min&&value<=max;
const integerWithin=(value,min,max)=>Number.isInteger(value)&&within(value,min,max);
const videoRatio=p=>p.input_mode==='text'?p.ratio:p.reference_ratio??'adaptive';
const mediaLinks=(r,kind)=>r.inputs?.[kind+'URLs']??r.inputs?.[kind]??[];
const uploadImages=(r,upload)=>Promise.all((r.inputs?.image??[]).map(image=>upload(image,'image')));

function validateVideo(r,backend,fail){
 const p=r.parameters??{},images=r.inputs?.image??[],videos=r.inputs?.video??[],audio=r.inputs?.audio??[],durations=r.inputs?.videoDurationMs??[];
 if(r.count!==1||videos.length!==durations.length||mediaLinks(r,'video').length!==videos.length||!mediaLinks(r,'video').every(httpsURL))fail();
 if(backend==='kling_avatar'){
  const clocks=r.inputs?.avatarAudioDurationMs??[];
  if(images.length!==1||audio.length!==1||videos.length||clocks.length!==1||!integerWithin(clocks[0],1,86400000)||
     !['std','pro'].includes(p.mode)||Array.from(r.prompt??'').length>2500)fail();
  return;
 }
 if(backend==='kling'){
  if(!r.prompt?.trim()||Array.from(r.prompt).length>2500||audio.length||videos.length>1||images.length>(videos.length?4:7)||
     durations.some(ms=>!integerWithin(ms,1,15000))||!integerWithin(p.duration,3,15)||
     !['std','pro','4k'].includes(p.mode)||!['16:9','9:16','1:1'].includes(p.ratio)||!['on','off'].includes(p.sound))fail();
  return;
 }
 if(isHappyWan(modelID(r))){
  const mode=p.input_mode,frames={first_frame:1,last_frame:1,first_last_frame:2};
  if(!['reference','edit','extend',...Object.keys(frames)].includes(mode)||
     !['480P','720P','1080P'].includes(p.resolution)||typeof p.generate_audio!=='boolean'||
     typeof (p.aigc_watermark??false)!=='boolean'||Array.from(r.prompt??'').length>22500||
     mode!=='edit'&&!integerWithin(p.duration,2,45)||
     !['adaptive','21:9','16:9','4:3','1:1','3:4','9:16'].includes(p.ratio??'adaptive')||
     images.length>50||videos.length>10||audio.length>10||
     durations.some(ms=>!integerWithin(ms,2000,45000))||durations.reduce((a,b)=>a+b,0)>45000)fail();
  if(frames[mode]&&(images.length!==frames[mode]||videos.length||audio.length))fail();
  if(mode==='reference'&&!images.length&&!videos.length&&!audio.length&&!r.prompt?.trim())fail();
  if((mode==='edit'||mode==='extend')&&(!videos.length||p.ratio&&p.ratio!=='adaptive'))fail();
  if(mode==='extend'&&(images.length||audio.length))fail();
  return;
 }
 if(!integerWithin(p.duration,2,30)||!['480P','720P','1080P'].includes(p.resolution)||
    !['adaptive','16:9','4:3','1:1','3:4','9:16'].includes(videoRatio(p))||typeof p.generate_audio!=='boolean')fail();
 if(p.input_mode==='text'){
  if(images.length||videos.length||audio.length||!r.prompt?.trim())fail();
 }else if(p.input_mode==='first_frame'||p.input_mode==='first_last_frame'){
  if(images.length!==(p.input_mode==='first_frame'?1:2)||videos.length||audio.length)fail();
 }else if(p.input_mode==='reference'){
  const total=durations.reduce((sum,ms)=>sum+ms,0);
  if(images.length>10||videos.length>5||audio.length>5||images.length+videos.length+audio.length===0||
     durations.some(ms=>!integerWithin(ms,1000,15000))||total>15000||total+p.duration*1000>30000||
     videos.length&&videoRatio(p)!=='adaptive')fail();
 }else fail();
}

export function validateDesignRequest(r){
 const id=modelID(r),profile=designModel(id);if(!profile)return;
 const p=r.parameters??{},images=r.inputs?.image??[],audios=r.inputs?.audio??[];
 const fail=()=>{throw new ChannelError('subscription_parameters_incompatible')};
 if(r.channel==='api'||!isHappyWan(id)&&p.aigc_watermark===true)fail();
 if(profile[0]==='video'){validateVideo(r,profile[1],fail);return;}
 if(r.inputs?.video?.length)fail();
 if(profile[1]==='seedaudio'){
  if(!r.prompt?.trim()||Array.from(r.prompt).length>3000||images.length>1||audios.length>3||images.length&&audios.length||r.count!==1||r.voices?.length||
     !within(p.speed,0.5,2)||!within(p.volume,0.5,2)||!integerWithin(p.pitch,-12,12)||![8000,16000,24000,32000,44100,48000].includes(p.sample_rate))fail();
  return;
 }
 if(profile[1]==='minimax_music_cover'){
  if(images.length||audios.length!==1||r.count!==1||Array.from(r.prompt??'').length>2000)fail();
  return;
 }
 if(audios.length)fail();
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
 if(profile[1]==='wan_i2v'){
  const images=await uploadImages(r,upload),videos=mediaLinks(r,'video');
  const audio=await Promise.all((r.inputs?.audio??[]).map(value=>upload(value,'audio')));
  const body={model:id,prompt:r.prompt,ratio:videoRatio(p),resolution:p.resolution,duration:p.duration,audio:p.generate_audio};
  if(isHappyWan(id)){
   const mode=p.input_mode;
   body.reference_task_type=mode==='edit'||mode==='extend'?mode:
    mode==='reference'&&(images.length||videos.length||audio.length)?'reference':'auto';
   body.ratio=p.ratio??'adaptive';
   body.watermark=p.aigc_watermark??false;
   if(mode==='edit')body.duration=-1;
  }
  if(p.input_mode==='last_frame')body.last_frame_image=images[0];
  else if(p.input_mode==='first_frame'||p.input_mode==='first_last_frame'){
   body.first_frame_image=images[0];
   if(images[1])body.last_frame_image=images[1];
  }else if(images.length)body.reference_images=images;
  if(videos.length){body.reference_videos=videos;body.reference_video_durations_ms=r.inputs.videoDurationMs;}
  if(audio.length)body.reference_audios=audio;
  return body;
 }
 if(profile[1]==='kling'){
  const images=await uploadImages(r,upload),videos=mediaLinks(r,'video');
  return {model_name:'kling-v3-omni',prompt:r.prompt,mode:p.mode,aspect_ratio:p.ratio,duration:String(p.duration),
   ...images.length?{image_list:images.map(image_url=>({image_url}))}:{},
   ...videos.length?{video_list:videos.map(video_url=>({video_url}))}:{sound:p.sound}};
 }
 if(profile[1]==='kling_avatar'){
  const [[image],soundFile]=await Promise.all([uploadImages(r,upload),upload(r.inputs.audio[0],'audio')]);
  return {image,sound_file:soundFile,prompt:r.prompt,mode:p.mode};
 }
 if(profile[1]==='seedaudio'){
  const images=await uploadImages(r,upload),audio=await Promise.all((r.inputs?.audio??[]).map(value=>upload(value,'audio')));
  const references=[...images.map(image_url=>({image_url})),...audio.map(audio_url=>({audio_url}))];
  const speechRate=Math.round((p.speed-1)*100),loudnessRate=Math.round((p.volume-1)*100);
  return {model:id,text_prompt:r.prompt,pitch_rate:p.pitch,sample_rate:p.sample_rate,
   ...speechRate?{speech_rate:speechRate}:{},...loudnessRate?{loudness_rate:loudnessRate}:{},...references.length?{references}:{}};
 }
 if(profile[1]==='minimax_music_cover')return {model:id,prompt:r.prompt,audio_url:await upload(r.inputs.audio[0],'audio'),...p.lyrics?.trim()?{lyrics:p.lyrics.trim()}:{}};
 const urls=[];for(const image of r.inputs?.image??[])urls.push(await upload(image,'image'));
 let prompt=[...urls,r.prompt].join(' ');
 if(p.aspect_ratio!=='auto'&&!/(?:^|\s)--ar(?:\s|=)/i.test(prompt))prompt+=' --ar '+p.aspect_ratio;
 for(const key of ['stylize','chaos','weird'])if(!new RegExp('(?:^|\\s)--'+key+'(?:\\s|=)','i').test(prompt))prompt+=' --'+key+' '+p[key];
 prompt+=' --v 8.2';
 return {prompt,params:{aspect_ratio:p.aspect_ratio,clarity:p.clarity,stylize:String(p.stylize),chaos:String(p.chaos),weird:String(p.weird),version:'8.2'},aigc_watermark:false};
}

export function designTask(out,model){
 const backend=designModel(model)?.[1];
 if(backend==='wan_i2v')return {id:out.output?.task_id,status:out.output?.task_status,url:out.output?.video_url};
 if(backend==='kling'||backend==='kling_avatar'){
  const task=out.data;
  return {id:task?.task_id,status:task?.task_status,url:task?.task_result?.videos?.[0]?.url};
 }
 return {id:out.task_id??out.task?.id,status:out.status};
}
