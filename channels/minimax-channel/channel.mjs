import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {hash,canonical,ChannelError,terminal,capability,httpsURL,modelID} from './contract.mjs';
import {subscriptionQuote} from './pricing.mjs';
import {designModel} from './design-models.mjs';
import {SubscriptionSettings,SubscriptionBalances,activeChannelSlots,occupiesSubscriptionSlot} from '../subscription-settings.mjs';

const stableFields=['request','receipt','regeneration','originalObservation','submitRateLimit','pollRateLimit'];
const accountFor=(driver,request)=>driver.identityFor?.(request)??driver.identity;
const matchesAccount=(driver,account,request)=>driver.matchesAccount?.(account,request)??driver.identity===account;
const quotaBlock=code=>code==='subscription_credits'||code==='subscription_capacity';
const quotaRejection=code=>code==='insufficient_balance'||code==='concurrency_limit';
const officialVideoConcurrency=30;
// ASR uploads are transient. Keep an exact request digest and safe routing
// metadata, so restart/readback never needs to retain the microphone recording.
const retainedRequest=request=>capability(request)==='transcription'?{jobId:request.jobId,actor:request.actor,model:request.model,count:request.count,channel:request.channel,parameters:{language:request.parameters?.language,source_duration_ms:request.parameters?.source_duration_ms},inputRetention:'hash-only',sourceRequestHash:hash(canonical(request))}:request;

export class Channel{
 static async open({root,drivers,subscriptionConcurrency=3}){
  if(!path.isAbsolute(root))throw new ChannelError('state_directory_required');
  await fs.mkdir(root,{recursive:true,mode:0o700});
  if((await fs.lstat(root)).isSymbolicLink()||path.resolve(await fs.realpath(root)).toLowerCase()!==path.resolve(root).toLowerCase())throw new ChannelError('unsafe_state_directory');
  for(const name of ['writer.sqlite','journal.sqlite']){try{const s=await fs.lstat(path.join(root,name));if(!s.isFile()||s.isSymbolicLink())throw new ChannelError('unsafe_state_directory');}catch(e){if(e.code!=='ENOENT')throw e;}}
  const mutex=new DatabaseSync(path.join(root,'writer.sqlite'),{timeout:0});
  try{mutex.exec('BEGIN EXCLUSIVE');}catch{mutex.close();throw new ChannelError('state_directory_in_use');}
  let channel;
  try{
   const db=new DatabaseSync(path.join(root,'journal.sqlite'));
   db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS observations(job TEXT NOT NULL,sequence INTEGER NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(job,sequence))');
   channel=new Channel(db,mutex,drivers);
   channel.subscriptionSettings=await SubscriptionSettings.open(root,subscriptionConcurrency);channel.subscriptionBalances=new SubscriptionBalances(root);
   // A mature journal can be larger than the Node heap. Keep one row at a time.
   for(const row of db.prepare('SELECT job,sequence,body,digest FROM observations ORDER BY job,sequence').iterate()){
    const record=JSON.parse(row.body),prior=channel.records.get(row.job);
    if(record.version!==1||record.id!==row.job||record.sequence!==row.sequence||hash(row.body)!==row.digest||record.sequence!==(prior?.sequence??0)+1||record.previous!==(prior?.journalHash??null)||record.digest!==(prior?.digest??hash(canonical(record.request))))throw new ChannelError('invalid_journal');
    for(const field of stableFields)if(!Object.hasOwn(record,field)&&prior&&Object.hasOwn(prior,field))record[field]=prior[field];
    channel.records.set(record.id,{...record,journalHash:row.digest});
   }
   for(const record of channel.records.values())if(!terminal(record.state)&&!record.receipt&&record.state!=='unknown')channel.save(record,{state:'unknown',errorCode:'original_intent_without_receipt'});
   return channel;
  }catch(e){if(channel)channel.db.close();mutex.close();throw e;}
 }
 constructor(db,mutex,drivers){this.subscriptionRoute='subscription';this.db=db;this.mutex=mutex;this.drivers=drivers;this.records=new Map();this.preparing=new Set();this.pending=new Map();this.observing=new Map();this.nextObservation=new Map();this.serial=Promise.resolve();}
 save(record,change){
  const next={...record,...change,version:1,sequence:(record.sequence??0)+1,previous:record.journalHash??null,observedAt:Date.now()};
  const {journalHash,...wire}=next;
  if(next.sequence>1)for(const field of stableFields)if(next[field]===record[field])delete wire[field];
  const body=canonical(wire),digest=hash(body);
  this.db.prepare('INSERT INTO observations(job,sequence,body,digest) VALUES(?,?,?,?)').run(next.id,next.sequence,body,digest);
  next.journalHash=digest;this.records.set(next.id,next);return next;
 }
 view(r){
  // A duplicate original command can arrive while an official fallback is
  // still being validated. Keep the provisional Design rejection private.
  const checkingFallback=r.state==='rejected'&&r.route==='subscription'&&r.autoApiFallback&&quotaRejection(r.errorCode)&&this.pending.has(r.id);
  const http451=r.route==='subscription'&&r.state==='failed'&&r.errorCode==='subscription_provider_rejected'&&r.receipt?.status===451&&!r.receipt.id;
  return {id:r.id,state:checkingFallback?'dispatching':r.state,route:r.route??null,submission:checkingFallback||http451?'unknown':r.submission,selectionReason:r.selectionReason??null,media:r.media??[],metadata:r.metadata??{},errorCode:checkingFallback?null:http451?'subscription_provider_http_451':r.errorCode??null};
 }
 knownVoiceIDs(request){
  return (request.voices??[]).filter(v=>v.channel==='subscription'&&v.account===this.drivers.subscription?.identity&&[...this.records.values()].some(r=>r.state==='done'&&r.route==='subscription'&&r.account===v.account&&r.media?.some(m=>m.voice?.id===v.id&&m.voice.provider===v.provider&&m.voice.account===v.account&&m.voice.compatibleModels?.includes(request.model)))).map(v=>v.id);
 }
 async regeneration(request){
  const source=this.records.get(request.sourceJob),api=this.drivers.api;
  if(request.prompt||Object.values(request.inputs??{}).some(v=>v?.length)||Object.keys(request.parameters??{}).length)throw new ChannelError('original_draft_required');
  if(!source||source.state!=='done'||source.request.actor!==request.actor||modelID(source.request)!=='MiniMax-H3'||source.request.parameters?.regeneration_draft!==true||source.request.parameters?.resolution!=='768P'||!source.createdAt||Date.now()-source.createdAt>7*86400000)throw new ChannelError('original_draft_unavailable');
  const driver=this.drivers[source.route];
  if(!api||!driver||!matchesAccount(driver,source.account,source.request))throw new ChannelError('original_account_unavailable');
  const input=source.receipt?.input;
  if(!input)throw new ChannelError('original_draft_content_missing');
  let regeneration;
  if(api.regenerationSource==='task_id'){
   if(source.route!=='api'||!matchesAccount(api,source.account,source.request))throw new ChannelError('original_account_unavailable');
   regeneration={source_task_id:source.receipt.id};
  }else{
   const out=await driver.observe(source.receipt,source.request),url=out.media?.[0]?.url;
   if(out.state!=='done'||!httpsURL(url))throw new ChannelError('original_draft_unavailable');
   const content=source.route==='api'?input.content:[{type:'text',text:input.prompt},
    ...[['first_frame_image','first_frame'],['last_frame_image','last_frame']].filter(([key])=>input[key]).map(([key,role])=>({type:'image_url',role,image_url:{url:input[key]}})),
    ...(input.reference_images??[]).map(url=>({type:'image_url',role:'reference_image',image_url:{url}})),
    ...(input.reference_videos??[]).map(url=>({type:'video_url',role:'reference_video',video_url:{url}})),
    ...(input.reference_audios??[]).map(url=>({type:'audio_url',role:'reference_audio',audio_url:{url}}))];
   if(!Array.isArray(content)||!content.some(c=>c.type==='text'))throw new ChannelError('original_draft_content_missing');
   regeneration={content:[...content,{type:'video_url',role:'base_video',video_url:{url}}]};
  }
  return {...request,channel:'api',regeneration};
 }
 subscriptionReserved(){return [...this.records.values()].filter(r=>r.route==='subscription'&&r.submission!=='accepted'&&!this.subscriptionSettings.released(r.id)&&occupiesSubscriptionSlot(r,this.pending)).reduce((sum,r)=>sum+(r.quote?.cost??0),0);}
 subscriptionConnection(){return this.drivers.subscription?.balanceConnection;}
 async subscriptionBalance(expected){return this.subscriptionBalances.observe(()=>this.drivers.subscription,'MINIMAX_CREDIT',expected);}
 subscriptionActive(){return activeChannelSlots(this.records.values(),'subscription',this.pending,id=>this.subscriptionSettings.released(id));}
 apiActive(){return activeChannelSlots(this.records.values(),'api',this.pending);}
 checkApiCapacity(request){
  if(this.apiActive()>=this.subscriptionSettings.get().apiConcurrency)throw new ChannelError('api_capacity');
  if(capability(request)==='video'){
   const videos=this.records.values().filter(record=>capability(record.request)==='video');
   if(activeChannelSlots(videos,'api',this.pending)>=officialVideoConcurrency)throw new ChannelError('api_capacity');
  }
 }
 subscriptionBlockReason(quote){
  if(!quote.available)return quote.reason??'subscription_unavailable';
  if(Math.max(0,quote.balance-this.subscriptionReserved())<quote.cost)return 'subscription_credits';
  if(this.subscriptionActive()>=this.subscriptionSettings.get().concurrency)return 'subscription_capacity';
  const local=[...this.records.values()].filter(r=>r.route==='subscription'&&r.modelBucket===quote.bucket&&!this.subscriptionSettings.released(r.id)&&occupiesSubscriptionSlot(r,this.pending));
  return quote.limit!=null&&Math.max(quote.used,local.length)>=quote.limit?'subscription_capacity':null;
 }
 async quote(request){
  const unknown=route=>({supported:true,known:false,route});
  capability(request);let route=request.channel??'auto';
  if(!['auto','api','subscription'].includes(route))throw new ChannelError('invalid_channel');
  if(route!=='api'){
   const sub=this.drivers.subscription;
   if(!sub)return unknown('subscription');
   let q;try{q=await sub.preflight(request,{knownVoiceIDs:this.knownVoiceIDs(request)});}catch{return unknown('subscription');}
   const reason=this.subscriptionBlockReason(q);
   if(!reason){
    const p=request.parameters??{};
    if(modelID(request)==='music-3.0'&&!p.is_instrumental&&!p.lyrics?.trim()&&p.lyrics_optimizer)return unknown('subscription');
    if(modelID(request)==='elevenlabs-music-v2'&&p.duration==null){
     try{
      const rate=await sub.quoteRate(request);
      return subscriptionQuote(rate.cost,{ratePlan:sub.ratePlan,unit:rate.unit});
     }catch{return unknown('subscription');}
    }
    return subscriptionQuote(q.cost,{ratePlan:sub.ratePlan});
   }
   if(!await this.usesAPI(route,reason,request))return unknown('subscription');
  }
  const api=this.drivers.api;
  if(!api||!api.quote||!await api.supports(request))return unknown('api');
  const q=await api.quote(request);
  return q?.known?{supported:true,...q,route:'api',observedAt:Date.now(),expiresAt:Date.now()+60000}:unknown('api');
 }
 async usesAPI(route,reason,request){
  if(route!=='auto')return false;
  if(reason==='subscription_model_unavailable')return !!await this.drivers.api?.supports(request);
  return this.subscriptionSettings.get().autoApiFallback&&quotaBlock(reason);
 }
 async submit(request,acknowledge){
  if(this.closing)throw new ChannelError('channel_closing');
  if(!request||!/^[A-Za-z0-9_-]{1,128}$/.test(request.jobId??'')||!/^[a-f0-9]{64}$/.test(request.actor??''))throw new ChannelError('invalid_request');
  request=JSON.parse(canonical(request));capability(request);
  const savedRequest=retainedRequest(request),digest=hash(canonical(savedRequest)),prior=this.records.get(request.jobId);
  if(prior){
   if(prior.digest!==digest)throw new ChannelError('command_conflict');
   const receipt=this.view(prior);
   acknowledge?.(receipt);
   return receipt;
  }
  const record=this.save({id:request.jobId,digest,request:savedRequest},{state:'prepared',createdAt:Date.now(),submission:'not_submitted'});
  const prepared=this.prepare(request,record).finally(()=>this.preparing.delete(prepared));
  this.preparing.add(prepared);
  acknowledge?.(this.view(record));
  return prepared;
 }
 async prepare(request,record){
  // Preflight and slot reservation must remain serialized.
  let unlock;
  if(request.channel!=='api'){
   const previous=this.serial;this.serial=new Promise(r=>{unlock=r;});await previous;
  }
  try{
   if(modelID(request)==='MiniMax-H3-Regeneration')request=await this.regeneration(request);
   else if(request.sourceJob||request.regeneration)throw new ChannelError('invalid_draft_source');
   if(request.parameters?.regeneration_draft&&request.parameters.resolution!=='768P')throw new ChannelError('draft_requires_768p');
   let route=request.channel??'auto',reason='explicit';
   if(!['auto','api','subscription'].includes(route))throw new ChannelError('invalid_channel');
   const autoApiFallback=route==='auto'&&this.subscriptionSettings.get().autoApiFallback;
   if(route!=='api'){
    const sub=this.drivers.subscription;
    if(!sub)throw new ChannelError('subscription_unconfigured');
    const quote=await sub.preflight(request,{knownVoiceIDs:this.knownVoiceIDs(request)});
    record=this.save(record,{quote,modelBucket:quote.bucket});
    const blocked=this.subscriptionBlockReason(quote);
    if(blocked){
     if(!await this.usesAPI(route,blocked,request))throw new ChannelError(blocked);
     route='api';reason=blocked;
    }else{
     route='subscription';reason='subscription_preferred';
    }
   }
   const driver=this.drivers[route];
   if(!driver||!await driver.supports(request))throw new ChannelError(reason==='explicit'?'official_channel_unavailable':reason);
   await driver.validate(request);
   if(route==='api')this.checkApiCapacity(request);
   let designCreditQuote;
   if(route==='subscription'&&designModel(modelID(request))){
    if(modelID(request)==='elevenlabs-music-v2'&&request.parameters?.duration==null){
     try{
      const rate=await driver.quoteRate(request);
      if(rate.unit==='minute')designCreditQuote={amount:rate.cost,unit:'minute'};
     }catch{/* A missing rate only affects the eventual accounting estimate. */}
    }else if(record.quote?.available===true){
     designCreditQuote={amount:record.quote.cost,unit:'job'};
    }
   }
   record=this.save(record,{state:'dispatching',route,account:accountFor(driver,request),selectionReason:reason,submission:'unknown',autoApiFallback,...designCreditQuote?{designCreditQuote}:{},...request.regeneration?{regeneration:request.regeneration}:{}});
   const dispatch=this.dispatch(record,request).finally(()=>this.pending.delete(record.id));this.pending.set(record.id,dispatch);
   return this.view(record);
  }catch(e){if(record?.state==='prepared')return this.view(this.save(record,{state:'rejected',submission:'not_submitted',errorCode:e.code??'preflight_unavailable'}));throw e;}
  finally{unlock?.();}
 }
 async dispatch(record,request){
  try{
   let result=await this.drivers[record.route].submit(request);
   if(result?.submission==='not_submitted'){
    if(result.priorEffect)return this.save(record,{state:'unknown',submission:'unknown',receipt:result.receipt,errorCode:'lyrics_prepared_music_rejected'});
    record=this.save(record,{state:'rejected',submission:'not_submitted',receipt:result.receipt,errorCode:result.errorCode});
    const fallback=record.autoApiFallback&&record.route==='subscription'&&quotaRejection(result.errorCode);
    const api=this.drivers.api;
    if(!fallback||!api||!await api.supports(request))return;
    await api.validate(request);
    this.checkApiCapacity(request);
    record=this.save(record,{state:'dispatching',route:'api',account:accountFor(api,request),receipt:null,rejection:{route:'subscription',receipt:record.receipt,code:result.errorCode},selectionReason:result.errorCode,errorCode:null,submission:'unknown'});
    result=await api.submit(request);
   }
   if(!result?.receipt){this.save(record,{state:'unknown',errorCode:'submission_unconfirmed'});return;}
   record=this.save(record,{receipt:result.receipt,originalObservation:result.observation??null,submission:result.submission??'accepted',state:result.submission==='not_submitted'?'rejected':'running',errorCode:result.errorCode??null});
   if(result.observation)this.apply(record,result.observation);
  }catch(e){
   this.save(record,record.submission==='not_submitted'
    ?{state:'rejected',submission:'not_submitted',errorCode:e.code??'fallback_unavailable'}
    :{state:'unknown',submission:'unknown',errorCode:'submission_unconfirmed',...e.rateLimit?{submitRateLimit:e.rateLimit}:{}});
  }
 }
 apply(record,out){
  if(!out||!['running','done','failed','unknown'].includes(out.state))throw new ChannelError('observation_invalid');
  if(out.state==='done'){
   const capabilityKind=capability(record.request),kind=['speech','music','voice'].includes(capabilityKind)?'audio':capabilityKind==='transcription'?'transcript':capabilityKind;
   if(record.route==='subscription'&&record.designCreditQuote){
    out={...out,metadata:{...out.metadata,design_credit_quote:record.designCreditQuote}};
   }
   if(!Array.isArray(out.media)||out.media.length<1||out.media.length>(record.request.count??1)||out.media.some(m=>m.kind!==kind||!(kind!=='transcript'&&httpsURL(m.url)||['audio','transcript'].includes(kind)&&typeof m.data==='string'&&m.data.length<=(kind==='transcript'?6:56)<<20&&/^[A-Za-z0-9+/]+={0,2}$/.test(m.data))))throw new ChannelError('media_unconfirmed');
  }
  const unconfirmed=record.submission==='unknown'&&(out.state==='unknown'||out.state==='failed');
  return this.save(record,{...out,errorCode:out.errorCode??null,submission:unconfirmed?'unknown':'accepted'});
 }
 async observe(id,{waitForDispatch=true}={}){
  const pending=this.pending.get(id);
  if(pending){
   if(!waitForDispatch)return this.view(this.records.get(id));
   await pending;
  }
  const record=this.records.get(id);
  if(!record)throw new ChannelError('not_found');
  if(terminal(record.state)||!record.receipt)return this.view(record);
  const driver=this.drivers[record.route];
  if(!driver||!matchesAccount(driver,record.account,record.request))throw new ChannelError('original_account_unavailable');
  if(this.observing.has(id))return this.observing.get(id);
  const interval=driver.observationIntervalMs?.(record.request)??0;
  const now=Date.now();
  if(interval){
   if(now<(this.nextObservation.get(id)??0))return this.view(record);
   this.nextObservation.set(id,now+interval);
  }
  const work=(async()=>{
   try{
    const cached=record.originalObservation;
    const observation=capability(record.request)==='transcription'&&cached?.state==='unknown'?await driver.observe(record.receipt,record.request):cached??await driver.observe(record.receipt,record.request);
    return this.view(this.apply(record,observation));
   }catch(error){
    const current=error.code==='official_rate_limited'&&error.rateLimit?this.save(record,{pollRateLimit:error.rateLimit}):record;
    return this.view(current);
   }
  })().finally(()=>{
   this.observing.delete(id);
   if(terminal(this.records.get(id).state))this.nextObservation.delete(id);
  });
  this.observing.set(id,work);return work;
 }
 startReconciliation(intervalMS=15000){
  if(!Number.isSafeInteger(intervalMS)||intervalMS<1000||this.reconcileTimer)throw new ChannelError('invalid_reconciliation');
  let active=false;const refresh=async()=>{if(active||this.closing)return;active=true;try{for(const r of this.records.values()){if(this.closing)break;if(!terminal(r.state)&&r.receipt)try{await this.observe(r.id)}catch{}}}finally{active=false;}};
  this.reconcileTimer=setInterval(refresh,intervalMS);this.reconcileTimer.unref();void refresh();
 }
 async close(){
  this.closing=true;
  clearInterval(this.reconcileTimer);
  await Promise.allSettled(this.preparing);
  await Promise.allSettled([...this.pending.values(),...this.observing.values()]);
  await this.subscriptionSettings?.serial;
  this.db.close();
  this.mutex.close();
 }
}
