import {createHash} from 'node:crypto';
export const version='0.4.15';
export const hash=value=>createHash('sha256').update(value).digest('hex');
export function canonical(value){
 if(Array.isArray(value))return '['+value.map(v=>canonical(v)??'null').join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
const offered={version:1,implementationVersion:version,capabilities:[{id:'channel.tasks',version:1},{id:'channel.minimax-subscription',version:1},{id:'channel.explicit-rejection',version:1},{id:'channel.voice-scope',version:1},{id:'channel.readonly-quote',version:1},{id:'channel.design-models',version:1},{id:'channel.audio-reference',version:1},{id:'channel.design-audio-reference',version:1},{id:'channel.design-video-reference',version:1},{id:'channel.transcription',version:1},{id:'channel.subscription-settings',version:1},{id:'channel.subscription-fallback',version:1},{id:'channel.subscription-balance',version:1},{id:'channel.subscription-connection',version:1},{id:'channel.subscription-grants',version:1},{id:'channel.api-connection-grants',version:1},{id:'channel.api-concurrency',version:1},{id:'channel.subscription-credential',version:1},{id:'channel.gateway-admission',version:1}]};
export const advertisement=Object.freeze({...offered,profile:hash(canonical(offered))});
export class ChannelError extends Error{constructor(code){super(code);this.code=code;}}
export const terminal=state=>['done','failed','rejected'].includes(state);
export function modelID(request){return request.model.replace(/-auto$/,'');}
export function capability(request){
 const model=modelID(request);
 if(/^MiniMax-H3(?:-(?:Highspeed|Lite|Max|Regeneration))?$/.test(model)||['happywan','happywan-prime','wan3.0-video','wan3.0-video-prime','kling-v3-omni-video','kling-avatar'].includes(model))return 'video';
 if(['nano_banana_2_flash','nano_banana_2','midjourney-8.2'].includes(model)||/^MiniMax-H3-Image(?:-Highspeed)?$/.test(model))return 'image';
 if(/^speech-2\.(?:8|6)-(?:hd|turbo)$/.test(model)||model==='seed-audio-1.0')return 'speech';
 if(['music-3.0','elevenlabs-music-v2','music-cover'].includes(model))return 'music';
 if(model==='voice-design')return 'voice';
 if(model==='asr-1.0')return 'transcription';
 throw new ChannelError('model_unsupported');
}
export function httpsURL(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&value.length<=4096;}catch{return false;}}
