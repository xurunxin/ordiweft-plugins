import fs from 'node:fs/promises';
import path from 'node:path';
import {ChannelError} from './channel.mjs';
import {imageDigest} from './image-reviews.mjs';

const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const assetID=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const knownErrors=new Set(['review_account_changed','review_not_configured','review_capacity_busy','review_rate_limited','portrait_authorization_required','portrait_review_required','review_lease_released','review_lease_in_use']);

export async function openReviewPeer(root, config, generationIdentity, token, existingTasks=0) {
 const binding=path.join(root,'review-peer.json');
 let original;
 try{
  if((await fs.lstat(binding)).isSymbolicLink())throw new ChannelError('invalid_review_peer');
  original=await fs.readFile(binding,'utf8');
 }catch(error){if(error.code!=='ENOENT')throw error;}
 if(!config){
  if(original!==undefined)throw new ChannelError('original_review_peer_unavailable');
  return null;
 }
 const origin=new URL(config.origin);
 const loopback=origin.protocol==='http:'&&origin.hostname==='127.0.0.1';
 if(origin.origin!==config.origin||(!loopback&&origin.protocol!=='https:')||
    !digest(config.scope)||!digest(generationIdentity)||typeof token!=='string'||token.length<32||token.length>1024||/[\r\n\0]/.test(token))
  throw new ChannelError('invalid_review_peer');
 const expected=JSON.stringify([config.origin,config.scope,generationIdentity]);
 if(original!==undefined&&original!==expected)throw new ChannelError('original_review_peer_unavailable');
 if(original===undefined){
  let journal=[];
  try{journal=await fs.readdir(path.join(root,'image-reviews'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(existingTasks||journal.length)throw new ChannelError('original_review_peer_unavailable');
  const file=await fs.open(binding,'wx',0o600);
  try{await file.writeFile(expected);await file.sync();}finally{await file.close();}
 }
 async function request(operation,body){
  const headers={Authorization:'Bearer '+token,'X-Ordiweft-Job':body.jobId,'X-Ordiweft-Review-Scope':config.scope,'X-Ordiweft-Review-Generation':generationIdentity};
  const options={headers,redirect:'error',signal:AbortSignal.timeout(40000)};
  const capabilities=await fetch(config.origin+'/v1/capabilities',options);
  const offered=await readReply(capabilities);
  if(!digest(offered?.profile)||!offered?.capabilities?.some(item=>item.id==='channel.image-review'&&item.version===1))
   throw new ChannelError('review_not_configured');
  Object.assign(headers,{'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':offered.profile,'Content-Type':'application/json'});
  const current=await readReply(await fetch(config.origin+'/v1/review-peer',options));
  if(current.version!==1||current.scope!==config.scope||current.generationIdentity!==generationIdentity)
   throw new ChannelError('review_account_changed');
  return readReply(await fetch(config.origin+operation,{...options,method:'POST',body:JSON.stringify(body)}));
 }
 return {
  scope:config.scope,
  async proxy(operation,body){
   const result=await request(operation,body);
   if(result.channel!=='api'||result.scope!==config.scope)throw new ChannelError('review_account_changed');
   return result;
  },
  async acquire(task){
   const images=task.inputs?.image??[];
   if(!images.length)return task;
   const {assets}=await request('/v1/image-review-inputs',{actor:task.actor,jobId:task.jobId,digests:images.map(imageDigest)});
   if(!Array.isArray(assets)||assets.length!==images.length||assets.some(id=>id!==null&&!assetID(id)))throw new ChannelError('review_not_configured');
   return {...task,inputs:{...task.inputs,image:images.map((image,index)=>assets[index]?'asset://'+assets[index]:image)}};
  },
  // The host owns durable release through the original generation instance.
  async release(){},
  async sweep(){},
 };
}

async function readReply(response){
 const reader=response.body?.getReader();
 if(!reader)throw new ChannelError('review_not_configured');
 const chunks=[];let size=0;
 try{
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>65536){await reader.cancel();throw new ChannelError('review_not_configured');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!response.ok)throw new ChannelError(knownErrors.has(result?.errorCode)?result.errorCode:'review_not_configured');
 return result;
}
