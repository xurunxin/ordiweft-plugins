import {ChannelError} from './channel.mjs';
import {seedAudio15Model} from './contract.mjs';

const languages=new Set('zh en ja ko de fr pt-BR th id vi ms fil it ru nl pl tr sv es-ES es-MX ar pt-PT fi da no cs hu el ro hi'.split(' '));
const sampleRates=[8000,16000,24000,32000,44100,48000];
const adjustments={speech_rate:[-50,100],loudness_rate:[-50,100],pitch_rate:[-12,12]};
const trackLabels={speaker:'人声',sfx:'音效',bgm:'背景音乐',composite:'复合轨'};

function httpsURL(value){
 try{const u=new URL(value);return typeof value==='string'&&value.length<=8192&&u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password&&!u.hash;}
 catch{return false;}
}

function dataURL(value,pattern,limit){
 const m=typeof value==='string'?pattern.exec(value):null;
 if(!m||m[1].length%4!==0||Buffer.byteLength(m[1],'base64')>limit)throw new ChannelError('seed_audio_invalid_reference');
 return value;
}

function input(kind,url,role){
 const type=kind+'_url';
 return {type,[type]:{url},role};
}

export function buildSeedAudio15Body(request){
 const {model,prompt='',count=1,parameters:p={},inputs={},channel='api'}=request;
 if(model!==seedAudio15Model||channel!=='api'||request.sourceJob!==undefined||typeof prompt!=='string'||[...prompt].length>10000)
  throw new ChannelError('seed_audio_invalid_request');
 const mode=p.input_mode??'text',separate=mode==='separate',dubbing=mode==='dubbing';
 if((separate?!(count===1||count===6):count!==1)||(dubbing?!!prompt.trim():!prompt.trim()))throw new ChannelError('seed_audio_invalid_request');
 const {image=[],audio=[],videoURLs=[],video=[]}=inputs;
 if(![image,audio,videoURLs,video].every(Array.isArray)||video.length||image.length>1||videoURLs.length>1)
  throw new ChannelError('seed_audio_invalid_reference');
 const rawSpeakers=p.speaker_references??'';
 if(typeof rawSpeakers!=='string'||rawSpeakers.length>1024)throw new ChannelError('seed_audio_invalid_reference');
 const speakers=rawSpeakers.trim()?rawSpeakers.trim().split(/\s+/u):[];
 if(speakers.some(v=>!/^(?:speaker:\/\/[A-Za-z0-9_-]{1,128}|file:\/\/file-[A-Za-z0-9_-]{1,125})$/.test(v)))throw new ChannelError('seed_audio_invalid_reference');
 const audios=audio.length+speakers.length;
 const expected=image.length?'image_reference':videoURLs.length?(audios?'audiovisual_reference':'video_reference'):audios?'audio_reference':'text';
 if(audios>6||image.length&&(audios||videoURLs.length)||
    (separate?audios!==1||speakers.length!==0||image.length!==0||videoURLs.length!==0:
     dubbing?audios!==0||image.length!==0||videoURLs.length!==1:mode!==expected))throw new ChannelError('seed_audio_invalid_reference');
 if(videoURLs.some(v=>!httpsURL(v)))throw new ChannelError('seed_audio_invalid_reference');
 const output_format=p.output_format??'wav',sample_rate=p.sample_rate??44100,watermark=p.watermark??false;
 if(!['wav','mp3'].includes(output_format)||!sampleRates.includes(sample_rate)||typeof watermark!=='boolean')throw new ChannelError('seed_audio_invalid_parameters');
 const audio_config={sample_rate};
 for(const [name,[min,max]] of Object.entries(adjustments)){
  if(dubbing||separate){if(p[name]!==undefined)throw new ChannelError('seed_audio_invalid_parameters');continue;}
  const value=p[name]??0;
  if(!Number.isInteger(value)||value<min||value>max)throw new ChannelError('seed_audio_invalid_parameters');
  audio_config[name]=value;
 }
 if(dubbing?!languages.has(p.target_language):p.target_language!==undefined)throw new ChannelError('seed_audio_invalid_parameters');
 const audioRole=separate?'separate_audio':'reference_audio';
 const content=[
  ...(!dubbing?[{type:'text',text:prompt}]:[]),
  ...image.map(v=>input('image',dataURL(v,/^data:image\/(?:png|jpeg|webp|gif|bmp|tiff|heic|heif);base64,([A-Za-z0-9+/]+={0,2})$/,10_000_000),'reference_image')),
  ...audio.map(v=>input('audio',httpsURL(v)?v:dataURL(v,/^data:audio\/(?:wav|mpeg);base64,([A-Za-z0-9+/]+={0,2})$/,separate?90_000_000:15_000_000),audioRole)),
  ...speakers.map(v=>input('audio',v,'reference_audio')),
  ...videoURLs.map(v=>input('video',v,dubbing?'dubbing_video':'reference_video')),
 ];
 return {model,content,output_format,audio_config,watermark,...(dubbing?{dubbing_config:{target_language:p.target_language}}:{})};
}

export function seedAudio15Result(response,request){
 const separate=request.parameters?.input_mode==='separate';
 const tracks=response?.content?.audios,id=response?.id;
 if(typeof id!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(id))throw new ChannelError('media_unconfirmed');
 const receipt={requestId:id};
 const incomplete={receipt,observation:{state:'unknown',errorCode:'media_unconfirmed',metadata:{requestId:id}}};
 if(response.model!==seedAudio15Model||!Array.isArray(tracks)||tracks.length<1||tracks.length>(separate?6:1)||
    tracks.some(track=>!httpsURL(track?.url)||separate&&!Object.hasOwn(trackLabels,track.type)))return incomplete;
 const media=tracks.map((track,index)=>{
  if(!separate)return {kind:'audio',url:track.url};
  const label=trackLabels[track.type];
  const description=typeof track.description==='string'?track.description.replace(/[\p{Cc}\u2028\u2029]/gu,' ').trim():'';
  const trackName=[...`${index+1}. ${label}${description?' · '+description:''}`].slice(0,62).join('').trim();
  return {kind:'audio',url:track.url,trackName};
 });
 const usage={};
 for(const key of ['duration_ms','final_duration_ms']){
  const value=response.usage?.[key];
  if(Number.isSafeInteger(value)&&value>0&&value<=(separate?2160000:360000))usage[key]=value;
 }
 return {receipt,observation:{state:'done',media,metadata:{model:response.model,requestId:id,usage}}};
}
