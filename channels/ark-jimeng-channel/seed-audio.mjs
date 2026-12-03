import {createHash} from 'node:crypto';
import {ChannelError} from './channel.mjs';
import {maxAudioBytes,seedAudioModel} from './contract.mjs';
const endpoint='https://openspeech.bytedance.com/api/v3/tts/create';
const maxResponseBytes=96*2**20;
const maxReferenceBytes=10_000_000;
const sampleRates=[8000,16000,24000,32000,44100,48000];
const rates={speech_rate:[-50,100],loudness_rate:[-50,100],pitch_rate:[-12,12]};
const referenceMime={image:['png','jpeg','webp'],audio:['wav','mpeg']};

function reference(value,kind){
 const parts=typeof value==='string'?/^data:([^/]+)\/([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value):null;
 if(!parts||parts[1]!==kind||!referenceMime[kind].includes(parts[2])||parts[3].length%4!==0||
    Buffer.byteLength(parts[3],'base64')>maxReferenceBytes)throw new ChannelError('seed_audio_invalid_reference');
 return {[kind+'_data']:parts[3]};
}

function audioRequest(request){
 const {model,prompt,count,parameters={},inputs={}}=request;
 if(model!==seedAudioModel||typeof prompt!=='string'||!prompt.trim()||[...prompt].length>3000||
    (count??1)!==1||request.sourceJob!==undefined)throw new ChannelError('seed_audio_invalid_request');
 const {image=[],audio=[],video=[],videoURLs=[]}=inputs;
 if(![image,audio,video,videoURLs].every(Array.isArray)||image.length>1||audio.length>3||
    image.length&&audio.length||video.length||videoURLs.length)throw new ChannelError('seed_audio_invalid_reference');
 const mode=image.length?'image_reference':audio.length?'audio_reference':'text';
 if(parameters.input_mode!==undefined&&parameters.input_mode!==mode)throw new ChannelError('seed_audio_invalid_reference');
 if([...prompt.matchAll(/@音频(\d+)/gu)].some(([,n])=>Number(n)<1||Number(n)>audio.length)||
    audio.some((_,i)=>!new RegExp('@音频'+(i+1)+'(?![0-9])','u').test(prompt)))throw new ChannelError('seed_audio_reference_number');
 const {format='mp3',sample_rate=48000,aigc_watermark=false,metadata_watermark=true}=parameters;
 if(!['mp3','wav'].includes(format)||!sampleRates.includes(sample_rate)||
    typeof aigc_watermark!=='boolean'||typeof metadata_watermark!=='boolean')throw new ChannelError('seed_audio_invalid_parameters');
 const audio_config={format,sample_rate};
 for(const [name,[min,max]] of Object.entries(rates)){
  const value=parameters[name]??0;
  if(!Number.isInteger(value)||value<min||value>max)throw new ChannelError('seed_audio_invalid_parameters');
  audio_config[name]=value;
 }
 const references=[...image.map(value=>reference(value,'image')),...audio.map(value=>reference(value,'audio'))];
 return {model,text_prompt:prompt,audio_config,...(references.length?{references}:{}),
   watermark:{aigc_watermark,aigc_metadata:{enable:metadata_watermark}}};
}

function providerError(code,diagnostic){
 const error=new ChannelError(code);error.diagnostic=diagnostic;return error;
}

async function readResponse(response){
 const chunks=[];let size=0;
 for await(const chunk of response.body??[]){
  size+=chunk.length;
  if(size>maxResponseBytes)throw new ChannelError('provider_response_oversize');
  chunks.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(chunks,size).toString('utf8'));}
 catch{return null;}
}

function decodeAudio(value){
 if(typeof value!=='string'||!value)return;
 const encoded=value.replace(/\s/g,'').replace(/-/g,'+').replace(/_/g,'/');
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4===1||Buffer.byteLength(encoded,'base64')>maxAudioBytes)
  throw new ChannelError('media_unconfirmed');
 const bytes=Buffer.from(encoded,'base64');
 if(!bytes.length)throw new ChannelError('media_unconfirmed');
 return bytes;
}

export function seedAudioDriver(key,enabled,{fetcher=fetch}={}){
 return {
  identity:createHash('sha256').update('volcengine-speech\0'+(key??'')).digest('hex'),
  supports:request=>Boolean(key&&enabled&&request.model===seedAudioModel),
  validate:audioRequest,
  async submit(request){
   const response=await fetcher(endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(240_000),
    headers:{'X-Api-Key':key,'X-Api-Request-Id':request.jobId,'Content-Type':'application/json'},
    body:JSON.stringify(audioRequest(request))
   });
   const requestId=response.headers.get('x-tt-logid')??request.jobId;
   const result=await readResponse(response);
   const providerCode=Number.isInteger(result?.code)?String(result.code):undefined;
   const diagnostic={httpStatus:response.status,requestId,providerCode};
   if(!response.ok)throw providerError('provider_http_'+response.status,diagnostic);
   if(!result||result.code!==undefined&&![0,20000000].includes(result.code))throw providerError('provider_response_unknown',diagnostic);
   const audio=decodeAudio(result.audio);
   const url=typeof result.url==='string'&&result.url.startsWith('https://')?result.url:undefined;
   if(!audio&&!url)throw providerError('media_unconfirmed',diagnostic);
   const usage={};
   if(Number.isFinite(result.duration)&&result.duration>0)usage.duration=result.duration;
   if(Number.isFinite(result.original_duration)&&result.original_duration>0&&result.original_duration<=120)usage.original_duration=result.original_duration;
   return {
    receipt:{requestId},audio,
    observation:{state:'done',media:[audio?{kind:'audio',stored:true}:{kind:'audio',url}],metadata:{model:request.model,requestId,usage}}
   };
  }
 };
}
