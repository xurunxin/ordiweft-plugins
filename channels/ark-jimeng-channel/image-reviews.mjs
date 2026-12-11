import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ChannelError,canonical} from './channel.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const lifetime=7*86400000;
export function imageDigest(source){
 const match=/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/.exec(source??'');
 if(!match)return null;
 const bytes=Buffer.from(match[1],'base64');
 return bytes.length&&bytes.toString('base64')===match[1]?sha(bytes):null;
}
export class ImageReviews {
 static async open(root,driver,{ttlMS=lifetime,capacity=50}={}){
  if(!Number.isSafeInteger(ttlMS)||ttlMS<60000||!Number.isSafeInteger(capacity)||capacity<1||capacity>50)throw new ChannelError('invalid_review_configuration');
  const directory=path.join(root,'image-reviews');await fs.mkdir(directory,{recursive:true});
  if((await fs.lstat(directory)).isSymbolicLink())throw new ChannelError('unsafe_review_directory');
  const service=new ImageReviews(directory,driver,ttlMS,capacity);
  const windowStart=Date.now()-60000;
  for(const name of (await fs.readdir(directory)).filter(n=>/^review-[0-9]{10}\.json$/.test(n)).sort()){
   const file=path.join(directory,name);if((await fs.lstat(file)).isSymbolicLink())throw new ChannelError('unsafe_review_directory');
   const record=JSON.parse(await fs.readFile(file,'utf8'));
   if(record.version!==1||!hex(record.key)||!Array.isArray(record.leases))throw new ChannelError('invalid_review_journal');
   if(Number.isSafeInteger(record.createdAt)&&record.createdAt>windowStart&&service.records.get(record.key)?.createdAt!==record.createdAt)service.createTimes.push(record.createdAt);
   service.records.set(record.key,record);service.sequence++;
  }
  return service;
 }
 constructor(root,driver,ttlMS,capacity){Object.assign(this,{root,driver,ttlMS,capacity,records:new Map(),sequence:0,serial:Promise.resolve(),createTimes:[]});}
 async locked(work){const prior=this.serial;let release;this.serial=new Promise(done=>{release=done});await prior;try{return await work()}finally{release()}}
 key(actor,digest){return sha(canonical([this.driver?.scope,actor,digest]));}
 async save(record,changes={}){
  if(this.records.get(record.key)===record&&Object.entries(changes).every(([key,value])=>record[key]===value))return record;
  const next={...record,...changes,version:1};
  const file=await fs.open(path.join(this.root,'review-'+String(++this.sequence).padStart(10,'0')+'.json'),'wx',0o600);
  try{await file.writeFile(canonical(next));await file.sync()}finally{await file.close()}
  if(Number.isSafeInteger(next.createdAt)&&this.records.get(next.key)?.createdAt!==next.createdAt)this.createTimes.push(next.createdAt);
  this.records.set(next.key,next);return next;
 }
 view(record){
  if(!record)return {status:'unknown',submission:'not_submitted'};
  const expired=record.status==='approved'&&Date.now()>=record.expiresAt;
  return {status:expired?'expired':record.status,expiresAt:record.expiresAt,submission:record.submission};
 }
 async refresh(record){
  if(!record||!this.driver||record.scope!==this.driver.scope||record.status==='expired')return record;
  if(!record.remoteId&&record.submission==='unknown'){
   const found=(await this.driver.listAssets()).filter(a=>a.Name===record.name&&a.GroupId===record.groupId);
   if(found.length===1&&id(found[0].Id))record=await this.save(record,{remoteId:found[0].Id});
  }
  if(!record.remoteId)return record;
  let remote;try{remote=await this.driver.get(record.remoteId)}catch(e){if(e.code==='asset_not_found')return this.save(record,{status:'expired',removed:true,deleting:false});throw e}
  if(remote.Id!==record.remoteId)throw new ChannelError('asset_identity_unconfirmed');
  if(remote.Status==='Active'){
   if(record.status==='approved')return record;
   const now=Date.now();return this.save(record,{status:'approved',approvedAt:now,expiresAt:now+this.ttlMS,submission:'accepted'});
  }
  if(remote.Status==='Processing')return this.save(record,{status:'processing',submission:'accepted'});
  if(remote.Status==='Failed'){
   const code=remote.Error?.Code??'';
   const status=/^(ContentRestricted|InputImageSensitiveContentDetected(?:\.PolicyViolation)?)$/.test(code)?'rejected':/^(FaceMismatch|TypeMismatch|FormatUnsupported|FormatUndetectable|WidthTooSmall|HeightTooSmall|WidthTooLarge|HeightTooLarge|FileSizeTooLarge|AspectRatioTooSmall|AspectRatioTooLarge)$/.test(code)?'rejected_invalid':'unknown';
   return this.save(record,{status,submission:'accepted'});
  }
  throw new ChannelError('asset_state_unconfirmed');
 }
 async read({actor,digest}){
  if(!hex(actor)||!hex(digest))throw new ChannelError('invalid_review_request');
  return this.locked(async()=>this.view(await this.refresh(this.records.get(this.key(actor,digest)))));
 }
 async group(){
  const name='Ordiweft-'+this.driver.scope.slice(0,20),groups=await this.driver.listGroups(name);
  const matches=groups.filter(g=>g.Name===name&&g.GroupType==='AIGC');
  if(matches.length===1&&id(matches[0].Id))return matches[0].Id;
  if(matches.length)throw new ChannelError('asset_group_unconfirmed');
  const key=sha('group:'+this.driver.scope);
  if(this.records.has(key))throw new ChannelError('asset_group_unconfirmed');
  await this.save({key,scope:this.driver.scope,status:'group',leases:[],submission:'unknown'});
  const groupId=await this.driver.createGroup(name);
  if(!id(groupId))throw new ChannelError('asset_group_unconfirmed');
  return groupId;
 }
 async remove(record){
  record=await this.save(record,{status:'expired',deleting:true});
  if(!record.remoteId)return false;
  await this.driver.remove(record.remoteId);
  // Inventory confirmation also recovers a lost DeleteAsset response, without
  // repeating the destructive call or treating a timeout as freed capacity.
  if((await this.driver.listAssets()).some(a=>a.Id===record.remoteId))return false;
  await this.save(record,{deleting:false,removed:true});return true;
 }
 async collect(required=false){
  if(!this.driver)return;
  const remote=await this.driver.listAssets();
  const present=new Set(remote.map(a=>a.Id));
  for(const r of this.records.values()){
   if(r.scope!==this.driver.scope||!r.remoteId||r.removed||present.has(r.remoteId))continue;
   // A missing list entry alone may be an incomplete inventory. Confirm the
   // original ID is gone before reclaiming capacity or creating a replacement.
   try{await this.driver.get(r.remoteId);throw new ChannelError('asset_inventory_unconfirmed')}
   catch(e){if(e.code!=='asset_not_found')throw e}
   await this.save(r,{removed:true,deleting:false,status:'expired'});
  }
  let count=remote.length;
  const candidates=[...this.records.values()].filter(r=>r.scope===this.driver.scope&&r.remoteId&&!r.removed&&!r.leases.length).sort((a,b)=>a.createdAt-b.createdAt);
  for(const r of candidates){
   if(!r.deleting&&Date.now()<(r.expiresAt??r.createdAt+this.ttlMS)&&(!required||count<this.capacity))continue;
   if(r.deleting)continue;
   if(await this.remove(r))count--;
  }
  if(required&&count>=this.capacity)throw new ChannelError('review_capacity_busy');
 }
 async submit({actor,digest,url,portrait='virtual'}){
  if(!this.driver)throw new ChannelError('review_not_configured');
  if(!hex(actor)||!hex(digest))throw new ChannelError('invalid_review_request');
  const source=new URL(url);if(source.protocol!=='https:'||source.username||source.password)throw new ChannelError('review_public_url_required');
  return this.locked(async()=>{
   const key=this.key(actor,digest);let record=this.records.get(key);
   if(record&&!record.removed&&this.view(record).status!=='expired')return this.view(await this.refresh(record));
   // The limiter is persisted via the original intent's timestamp and restored
   // from history, so restarts do not reset the account's 3 QPM allowance.
   this.createTimes=this.createTimes.filter(at=>at>Date.now()-60000);
   if(this.createTimes.length>=3)throw new ChannelError('review_rate_limited');
   if(portrait!=='virtual'&&(portrait!=='real'||!id(this.driver.realGroupId)))throw new ChannelError('portrait_authorization_required');
   await this.collect(true);
   record=this.records.get(key);if(record&&!record.removed)throw new ChannelError('review_capacity_busy');
   const groupId=portrait==='real'?this.driver.realGroupId:portrait==='virtual'?await this.group():null;
   if(!id(groupId))throw new ChannelError('portrait_authorization_required');
   record=await this.save({key,scope:this.driver.scope,actor,digest,name:'ordiweft-'+key.slice(0,48),groupId,createdAt:Date.now(),status:'pending',submission:'unknown',leases:[]});
   try{const remoteId=await this.driver.create({url,name:record.name,groupId});if(!id(remoteId))throw new ChannelError('asset_identity_unconfirmed');record=await this.save(record,{remoteId,submission:'accepted',status:'processing'});return this.view(await this.refresh(record));}
   catch{ return this.view(record); }
  });
 }
 releaseMarker(actor,jobId){return path.join(this.root,'released-'+sha(JSON.stringify([actor,jobId])));}
 async released(actor,jobId){
  try{
   const file=await fs.lstat(this.releaseMarker(actor,jobId));
   if(!file.isFile())throw new ChannelError('invalid_review_journal');
   return true;
  }catch(error){if(error.code==='ENOENT')return false;throw error;}
 }
 async reserve({actor,digest,jobId,optional=false}){
  if(!hex(actor)||!hex(digest)||!id(jobId))throw new ChannelError('invalid_review_request');
  return this.locked(async()=>{
   if(await this.released(actor,jobId))throw new ChannelError('review_lease_released');
   const record=this.records.get(this.key(actor,digest));if(!record)return;
   if(this.view(record).status!=='approved'||record.deleting||record.removed){if(optional)return;throw new ChannelError('portrait_review_required');}
   if(!record.leases.includes(jobId))await this.save(record,{leases:[...record.leases,jobId]});
  });
 }
 async acquire(request){
  const sources=request.inputs?.image??[];
  const references=await this.assetReferences({actor:request.actor,jobId:request.jobId,digests:sources.map(imageDigest)});
  return {...request,inputs:{...request.inputs,image:sources.map((source,index)=>references[index]?'asset://'+references[index]:source)}};
 }
 async assetReferences({actor,jobId,digests}){
  if(!hex(actor)||!id(jobId)||!Array.isArray(digests)||digests.length>30||digests.some(digest=>digest!==null&&!hex(digest)))throw new ChannelError('invalid_review_request');
  return this.locked(async()=>{
   if(digests.length&&await this.released(actor,jobId))throw new ChannelError('review_lease_released');
   const replacements=[],keys=[];
   for(const digest of digests){
    const record=digest&&this.records.get(this.key(actor,digest));
    if(!record){replacements.push(null);continue}
    if(record.status!=='approved'||(this.view(record).status!=='approved'&&!record.leases.includes(jobId))||record.deleting||record.removed||!id(record.remoteId))throw new ChannelError('portrait_review_required');
    keys.push(record.key);replacements.push(record.remoteId);
   }
   for(const key of new Set(keys)){const record=this.records.get(key);if(!record.leases.includes(jobId))await this.save(record,{leases:[...record.leases,jobId]});}
   return replacements;
  });
 }
 async release(jobId,actor){
  return this.locked(async()=>{
   if(actor){
    if(!hex(actor)||!id(jobId))throw new ChannelError('invalid_review_request');
    // Persist the terminal decision before removing holds. A delayed reserve cannot reopen this job.
    if(!await this.released(actor,jobId)){
     const file=await fs.open(this.releaseMarker(actor,jobId),'wx',0o600);
     try{await file.sync();}finally{await file.close();}
    }
   }
   for(const record of this.records.values()){
    if((!actor||record.actor===actor)&&record.leases.includes(jobId)){
     await this.save(record,{leases:record.leases.filter(j=>j!==jobId)});
    }
   }
  });
 }
 async sweep(){return this.locked(()=>this.collect());}
}
