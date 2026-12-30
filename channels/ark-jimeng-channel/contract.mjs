import {createHash} from 'node:crypto';

export const channelVersion='0.5.28';
export const klingPreviewModel='kling-4.5-preview';
export const seedance26Models=['doubao-seedance-2-6-261215','doubao-seedance-2-6-flash'];
export const cliOnlyVideo=model=>seedance26Models.includes(model)||model===happyWanModel||model===klingPreviewModel;
export const happyWanModel='happywan';
export const seedAudioModel='seed-audio-1.0';
export const seedAudio15Model='doubao-seed-audio-1-5-261128';
export const isSeedAudio=model=>model===seedAudioModel||model===seedAudio15Model;
export const maxAudioBytes=64*2**20;
export function canonical(value) {
 if(Array.isArray(value))return '['+value.map(x=>x===undefined?'null':canonical(x)).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
const capabilities=Object.freeze([
 ['channel.tasks',1],['channel.original-command',1],['channel.pinned-results',1],['channel.cli-draft-ticket',1],['channel.cli-image-wallet',1],['channel.explicit-rejection',1],['channel.journal',3],['channel.cli-video-parameters',1],['channel.immutable-draft',1],['channel.cli-quote-scope',1],['channel.cli-submit-fence',1],['channel.readonly-quote',1],['channel.default-parameters',1]
 ,['channel.image-review',1],['channel.subscription-settings',1],['channel.subscription-login',1]
].map(([id,version])=>Object.freeze({id,version})));
const serviceCapabilities=['channel.completed-video-receipt','channel.completed-video-refresh','channel.subscription-fallback','channel.subscription-balance','channel.subscription-connection','channel.subscription-grants','channel.api-connection-grants','channel.api-concurrency','channel.seed-audio','channel.seed-audio-1-5','channel.cli-seed-audio-1-5','channel.gateway-admission'].map(id=>Object.freeze({id,version:1}));
const offered={version:1,implementationVersion:channelVersion,capabilities:Object.freeze([...capabilities,...serviceCapabilities])};
export const channelAdvertisement=Object.freeze({...offered,profile:createHash('sha256').update(canonical(offered)).digest('hex')});
export const readerRequirement=Object.freeze({version:1,minimumVersion:'0.5.2',capabilities});
export const happyWanReaderRequirement=Object.freeze({...readerRequirement,minimumVersion:'0.5.18'});
export const audioReaderRequirement=Object.freeze({version:1,minimumVersion:'0.5.13',
 capabilities:Object.freeze([...capabilities,serviceCapabilities.find(c=>c.id==='channel.seed-audio')])});
export const audio15ReaderRequirement=Object.freeze({version:1,minimumVersion:'0.5.15',
 capabilities:Object.freeze([...capabilities,serviceCapabilities.find(c=>c.id==='channel.seed-audio-1-5')])});
export function compactReaderRequirement(model,route){
 if(seedance26Models.includes(model))return {...readerRequirement,minimumVersion:'0.5.25'};
 if(model===klingPreviewModel)return {...readerRequirement,minimumVersion:'0.5.23'};
 if(model===seedAudio15Model&&route==='cli')return {...audio15ReaderRequirement,minimumVersion:'0.5.20',
  capabilities:[...audio15ReaderRequirement.capabilities,serviceCapabilities.find(c=>c.id==='channel.cli-seed-audio-1-5')]};
 const original=model===happyWanModel?happyWanReaderRequirement:
  model===seedAudio15Model?audio15ReaderRequirement:model===seedAudioModel?audioReaderRequirement:readerRequirement;
 return {...original,minimumVersion:'0.5.19'};
}
function atLeast(value,minimum){
 const parse=v=>typeof v==='string'&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(v)?v.split('.').map(Number):null;
 const a=parse(value),b=parse(minimum);if(!a||!b||[...a,...b].some(n=>n>1000000))return false;
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];return true;
}
export function supportsRequirement(required){
 return required&&Object.keys(required).length===3&&required.version===1&&atLeast(channelVersion,required.minimumVersion)&&Array.isArray(required.capabilities)&&required.capabilities.length>0&&required.capabilities.length<=32&&new Set(required.capabilities.map(c=>c?.id+':'+c?.version)).size===required.capabilities.length&&required.capabilities.every(c=>c&&Object.keys(c).length===2&&offered.capabilities.some(known=>c.id===known.id&&c.version===known.version));
}
