import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {bindJournal,acceptsRequest,accountGrant,ambiguousRefusal} from '../dedicated.mjs';
import {eligibleIntent,localQuota,rejectionEvidence,rejectionView} from '../gateway-rejection.mjs';
import {canonical,channelVersion,compactReaderRequirement,cliOnlyVideo,klingPreviewModel,isSeedAudio,maxAudioBytes,seedAudio15Model,seedAudioModel,supportsRequirement} from './contract.mjs';
import {SubscriptionSettings,SubscriptionBalances,activeChannelSlots,tighterCapacity} from '../subscription-settings.mjs';
export {canonical,channelVersion} from './contract.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
function observationRequest({jobId,actor,model,count,sourceJob,parameters}){
  return {jobId,actor,
    model:typeof model==='string'&&model.length<=128?model:undefined,
    count:Number.isSafeInteger(count)?count:undefined,
    sourceJob:typeof sourceJob==='string'&&sourceJob.length<=128?sourceJob:undefined,
    parameters:{
      draft:parameters?.draft===true||undefined,
      input_mode:parameters?.input_mode==='separate'?'separate':undefined,
      watermark:typeof parameters?.watermark==='boolean'?parameters.watermark:undefined,
    }};
}
const requestBinding=(digest,request)=>hash(canonical([digest,request]));
const terminal = state => ['done','failed','rejected'].includes(state);
const videoModel=model=>cliOnlyVideo(model)||typeof model==='string'&&model.includes('seedance');
export class ChannelError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function submissionFailure(error) {
 const code=error instanceof ChannelError&&/^(?:portrait_input_restricted|provider_http_[45][0-9]{2}|provider_response_(?:unknown|oversize)|media_unconfirmed|task_id_unconfirmed|cli_[a-z_]+)$/.test(error.code)?error.code:'submission_unconfirmed';
 const failure={code};
 const diagnostic=error instanceof ChannelError?error.diagnostic:undefined;
 if(Number.isInteger(diagnostic?.httpStatus)&&diagnostic.httpStatus>=400&&diagnostic.httpStatus<600)failure.httpStatus=diagnostic.httpStatus;
 for(const key of ['providerCode','requestId'])if(typeof diagnostic?.[key]==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(diagnostic[key]))failure[key]=diagnostic[key];
 const transport=error?.cause?.code??error?.code;
 if(['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(transport))failure.transportCode=transport;
 if(['AbortError','TimeoutError'].includes(error?.name))failure.transportCode=error.name;
 return {code,failure};
}

// This service is an administrator-installed execution backend. Its durable
// intent precedes every paid call; observation never invokes submit.
export class Channel {
  static async open({root, drivers, cliConcurrency = 3, provider}) {
    if (!path.isAbsolute(root) || !Number.isSafeInteger(cliConcurrency) || cliConcurrency < 1 || cliConcurrency > 64) throw new ChannelError('invalid_configuration');
    await fs.mkdir(root,{recursive:true,mode:0o700});
    if ((await fs.lstat(root)).isSymbolicLink() || path.resolve(await fs.realpath(root)).toLowerCase() !== path.resolve(root).toLowerCase()) throw new ChannelError('unsafe_state_directory');
    const mutexPath=path.join(root,'writer-mutex.sqlite');
    try { if(!(await fs.lstat(mutexPath)).isFile() || (await fs.lstat(mutexPath)).isSymbolicLink())throw new ChannelError('unsafe_state_directory'); }
    catch(error) { if(error.code!=='ENOENT')throw error; }
    // The OS-backed SQLite transaction serializes stale-PID reclamation too.
    // A rename/create lock alone can let two restarting writers steal a lock.
    const mutex=new DatabaseSync(mutexPath,{timeout:0});
    try { mutex.exec('BEGIN EXCLUSIVE'); } catch { mutex.close();throw new ChannelError('state_directory_in_use'); }
    try {
    const target=await bindJournal(root,provider,'ark',drivers);
    let lock;
    const lockPath=path.join(root,'writer.json');
    try { lock=await fs.open(lockPath,'wx',0o600); }
    catch(error) {
      if(error.code!=='EEXIST') throw error;
      const prior=JSON.parse(await fs.readFile(lockPath,'utf8'));
      if(prior.version!==1 || !Number.isInteger(prior.pid)) throw new ChannelError('unverifiable_writer');
      let alive=true;
      try { process.kill(prior.pid,0); } catch(e) { if(e.code==='ESRCH') alive=false; }
      if(!prior.released && alive) throw new ChannelError('state_directory_in_use');
      await fs.rename(lockPath,path.join(root,'writer-retained-'+Date.now()+'-'+process.pid+'.json'));
      lock=await fs.open(lockPath,'wx',0o600);
    }
    await lock.writeFile(JSON.stringify({version:1,pid:process.pid,released:false})); await lock.sync();
    const service = new Channel(root,drivers,cliConcurrency,lock);
    service.mutex=mutex;
    service.provider=target;
    try { service.subscriptionSettings=await SubscriptionSettings.open(root,cliConcurrency,!target,target);service.subscriptionBalances=new SubscriptionBalances(root);await service.restore(); return service; }
    catch(e) { await service.close(); throw e; }
    } catch(error) { try { mutex.close(); } catch {} throw error; }
  }
  constructor(root,drivers,limit,lock) {
    this.subscriptionRoute='cli';
    this.root=root; this.drivers=drivers; this.limit=limit; this.lock=lock;
    this.records=new Map(); this.recordHashes=new WeakMap(); this.pending=new Map(); this.admitting=new Map(); this.observing=new Map(); this.serial=Promise.resolve(); this.apiSerial=Promise.resolve();
  }
  get limit(){return this.subscriptionSettings?.get().concurrency??this.initialLimit;}
  set limit(value){this.initialLimit=value;}
  subscriptionActive(){return activeChannelSlots(this.records.values(),'cli',this.pending,id=>this.subscriptionSettings.released(id));}
  async waitForCLIObservation(){
    if(this.subscriptionActive()<this.limit)return;
    // Only join an existing read. Never start a lookup, replay or switch routes.
    const active=[];
    for(const [id,work] of this.observing){
      const record=this.records.get(id);
      if(record?.route==='cli'&&record.state==='running')active.push(work);
    }
    if(!active.length)return;
    let timer;
    try{
      await Promise.race([Promise.allSettled(active),new Promise(resolve=>{timer=setTimeout(resolve,1500);})]);
    }finally{clearTimeout(timer);}
  }
  apiActive(){return activeChannelSlots(this.records.values(),'api',this.pending);}
  apiCapacity(request){
    const account={active:this.apiActive(),limit:this.subscriptionSettings.get().apiConcurrency};
    if(request.model!==seedAudio15Model)return account;
    const audio=[...this.records.values()].filter(task=>task.request.model===seedAudio15Model);
    return tighterCapacity(account,{active:activeChannelSlots(audio,'api',this.pending),limit:5});
  }
  async reserveDispatch(record,route,reason,account) {
    const change={state:'dispatching',route,selectionReason:reason,account,submission:'unknown'};
    if(route!=='api')return this.save(record,change);
    const previous=this.apiSerial;let unlock;this.apiSerial=new Promise(resolve=>{unlock=resolve;});await previous;
    try {
      const {active,limit}=this.apiCapacity(record.request);
      if(active>=limit)throw localQuota(new ChannelError('api_capacity'));
      return await this.save(record,change);
    } finally { unlock(); }
  }
  subscriptionConnection(){return this.drivers.cli?.balanceConnection;}
 async subscriptionBalance(expected){return this.subscriptionBalances.observe(()=>this.drivers.cli,'JIMENG_CREDIT',expected);}
  async restore() {
    for(const entry of await fs.readdir(this.root,{withFileTypes:true})) {
      if(/^[a-f0-9]{64}$/.test(entry.name)&&entry.isSymbolicLink()) throw new ChannelError('unsafe_journal');
      if(!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
      const directory=path.join(this.root,entry.name), names=(await fs.readdir(directory)).filter(x=>/^state-[0-9]{8}\.json$/.test(x)).sort();
      let prior,priorHash,originalRequest,retainedRequest,originalDigest;
      for(let i=0;i<names.length;i++) {
        const file=path.join(directory,names[i]);
        if((await fs.lstat(file)).isSymbolicLink()) throw new ChannelError('unsafe_journal');
        const record=JSON.parse(await fs.readFile(file,'utf8'));
        if(this.provider){
          if(record.version!==4||canonical(record.reader)!==canonical(this.provider.reader))throw new ChannelError('incompatible_journal');
          if(record.provider!==this.provider.id||record.route!==this.provider.route||!record.grant||
             prior&&prior.grant!==record.grant)throw new ChannelError('channel_journal_mismatch');
        }else if(record.version>=3?!supportsRequirement(record.reader):record.reader!==undefined)throw new ChannelError('incompatible_journal');
        const compact=record.version===4;
        if(i===0){
          originalRequest=record.request;
          if(!originalRequest||typeof originalRequest!=='object'||Array.isArray(originalRequest))throw new ChannelError('invalid_journal');
          retainedRequest=observationRequest(originalRequest);
          originalDigest=compact?record.digest:hash(canonical(originalRequest));
          if(compact&&(!/^[a-f0-9]{64}$/.test(originalDigest)||record.requestBinding!==requestBinding(originalDigest,retainedRequest)||
            canonical(originalRequest)!==canonical(retainedRequest)))throw new ChannelError('invalid_journal');
        }
        if(![1,2,3,4].includes(record.version)||record.sequence!==i+1||hash(record.id)!==entry.name||
          record.digest!==originalDigest||(prior&&(record.digest!==prior.digest||record.previous!==priorHash))||
          record.version>=2&&i>0&&record.request!==undefined||
          (i>0||!compact)&&record.requestBinding!==undefined)throw new ChannelError('invalid_journal');
        if(record.version===1){record.request??=originalRequest;if(hash(canonical(record.request))!==originalDigest)throw new ChannelError('invalid_journal');}
        priorHash=hash(canonical(record));
        const receipt=compact&&!Object.hasOwn(record,'receipt')?prior?.receipt:record.receipt;
        prior={...record,request:retainedRequest,receipt};
        delete prior.requestBinding;
      }
      if(!prior) throw new ChannelError('incomplete_intent');
      this.recordHashes.set(prior,priorHash);
      this.records.set(prior.id,prior);
    }
    // Validate every original chain before appending any recovery observation.
    for(const prior of this.records.values()){
      if(terminal(prior.state))continue;
      if(!prior.receipt)await this.save(prior,{state:'unknown',submission:'unknown',errorCode:'original_intent_without_receipt'});
      else if(prior.route==='api'&&isSeedAudio(prior.request.model)&&prior.state!=='unknown')
        await this.save(prior,{state:'unknown',submission:'unknown',errorCode:'original_response_unconfirmed'});
    }
  }
  async save(record,change) {
    const previous=record.sequence?this.recordHashes.get(record):null;
    if(record.sequence&&!previous)throw new ChannelError('invalid_journal');
    const request=record.sequence?record.request:observationRequest(record.request);
    const reader=this.provider?.reader??compactReaderRequirement(request.model,change.route??record.route);
    const next={...record,...change,request,version:4,reader,sequence:(record.sequence??0)+1,previous,observedAt:new Date().toISOString()};
    const directory=path.join(this.root,hash(next.id)); await fs.mkdir(directory,{recursive:true,mode:0o700});
    if((await fs.lstat(directory)).isSymbolicLink()||path.resolve(await fs.realpath(directory)).toLowerCase()!==path.resolve(directory).toLowerCase()) throw new ChannelError('unsafe_journal');
    const file=await fs.open(path.join(directory,'state-'+String(next.sequence).padStart(8,'0')+'.json'),'wx',0o600);
    // The full command participates in deduplication. Only its digest and the
    // data needed for observing the original are written to the journal.
    const body=canonical(next.sequence===1?{...next,requestBinding:requestBinding(next.digest,request)}:
      {...next,request:undefined,receipt:next.receipt===record.receipt?undefined:next.receipt});
    try { await file.writeFile(body); await file.sync(); } finally { await file.close(); }
    this.recordHashes.set(next,hash(body));
    this.records.set(next.id,next); return next;
  }
  async close() {
    if(!this.lock) return;
    this.closing=true;
    clearInterval(this.reconcileTimer);
    await Promise.allSettled([...this.admitting.values()].map(admission=>admission.prepared));
    await Promise.allSettled([...this.pending.values(),...this.observing.values()]);
    await this.reviews?.serial;await this.cliResources?.serial;
    await this.subscriptionSettings?.serial;
    await this.lock.truncate(0); await this.lock.write(JSON.stringify({version:1,pid:process.pid,released:true}),0,'utf8'); await this.lock.sync(); await this.lock.close(); this.lock=null;
    this.mutex.close();
  }
  view(record) {
    const rejection=rejectionView(this,record);
    if(rejection)return rejection;
    return {id:record.id,state:record.state,route:record.route,selectionReason:record.selectionReason,submission:record.submission,
      media:record.media??[],draft:record.draft??null,metadata:record.metadata??{},errorCode:record.errorCode??null};
  }
  driverFor(route,model){return route==='api'&&model===seedAudioModel?this.drivers.audio:this.drivers[route];}
  async openAudio(id){
    const record=this.records.get(id);
    if(record?.state!=='done'||record.request.model!==seedAudioModel||record.media?.[0]?.stored!==true)
      throw new ChannelError('not_found');
    const filename=path.join(this.root,hash(id),'audio.bin');
    const stat=await fs.lstat(filename);
    if(!stat.isFile()||stat.size<1||stat.size>maxAudioBytes||
       path.resolve(await fs.realpath(filename)).toLowerCase()!==path.resolve(filename).toLowerCase())throw new ChannelError('media_unconfirmed');
    return {size:stat.size,stream:(await fs.open(filename,'r')).createReadStream()};
  }
  readCompletedVideo(id,actor) {
    const record=this.records.get(id);
    if(!record||record.request.actor!==actor)throw new ChannelError('not_found');
    const receiptId=record.route==='cli'?record.receipt?.runId:record.receipt?.id;
    if(record.state!=='done'||record.submission!=='accepted'||!receiptId||record.request.count!==1||
       !videoModel(record.request.model)||record.media?.length!==1||record.media[0].kind!=='video')
      throw new ChannelError('completion_unavailable');
    return {id,state:record.state,submission:record.submission,model:record.request.model,route:record.route,
      commandDigest:record.digest,receiptDigest:hash(canonical(record.receipt)),mediaURL:record.media[0].url};
  }
  async refreshCompletedVideo(id,actor) {
    this.readCompletedVideo(id,actor);
    await this.observe(id,actor);
    return this.readCompletedVideo(id,actor);
  }
  async quote(request,admission) {
    if(!acceptsRequest(this,request,false))throw new ChannelError('invalid_channel');
    if(!request||!/^([a-f0-9]{64})$/.test(request.actor??''))throw new ChannelError('invalid_request');
    let route=request.channel??'auto';
    if(!['auto','cli','api'].includes(route))throw new ChannelError('invalid_channel');
    if(admission)admission.state='unavailable';
    const unknown=(route,reason)=>({supported:true,known:false,route,reason,observedAt:Date.now()});
    if(cliOnlyVideo(request.model)){
      if(route==='api')return unknown('api','api_model_unconfigured');
      route='cli';
    }
    if(request.model===seedAudioModel||request.model===seedAudio15Model&&route!=='cli'){
      const supported=await this.driverFor('api',request.model)?.supports(request);
      if(admission&&supported&&route==='api')admission.state='ready';
      return unknown('api',supported?'audio_duration_unknown':'api_channel_unavailable');
    }
    // Final quotation creates a remote node. A display refresh must never do so.
    if(request.sourceJob){
      const source=this.records.get(request.sourceJob);
      if(!source||source.request.actor!==request.actor)return unknown('unknown','draft_source_unavailable');
      return unknown(source.route,'final_quote_requires_explicit_node');
    }
    const autoApiFallback=this.subscriptionSettings.get().autoApiFallback;
    if(route==='auto'){
      if(!this.drivers.cli||!await this.drivers.cli.supports(request))route='api';
      else if(this.subscriptionActive()>=this.limit){
        if(!autoApiFallback)return unknown('cli','cli_capacity');
        route='api';
      }
    }
    const apiQuote=async()=>{
      const api=this.drivers.api;
      if(!api||!await api.supports(request)||!api.quote)return unknown('api','api_quote_unavailable');
      const q=await api.quote(request);
      if(admission)admission.state='ready';
      if(!q?.known||q.currency!=='CNY'||!Number.isFinite(q.amount)||q.amount<0||!Number.isFinite(q.expiresAt)||q.expiresAt<=Date.now())return unknown('api','api_quote_unavailable');
      return {supported:true,known:true,route:'api',amount:q.amount,currency:q.currency,source:q.source,observedAt:Date.now(),expiresAt:Math.min(q.expiresAt,Date.now()+60000)};
    };
    if(route==='api')return apiQuote();
    const driver=this.drivers.cli;
    if(!driver)return unknown('cli','cli_quote_unavailable');
    if(request.model===klingPreviewModel&&!admission){
      try{await driver.supports(request,{explain:true});}
      catch(error){if(error instanceof ChannelError)return unknown('cli',error.code);throw error;}
    }else if(!await driver.supports(request))return unknown('cli','cli_quote_unavailable');
    if(admission)admission.state='unknown';
    const quote=await driver.quote(request);
    if(request.model===seedAudio15Model&&quote?.arkTariffFallback===true)return unknown('cli','ark_audio_tariff');
    if(quote?.known!==true||typeof quote.affordable!=='boolean'||!Number.isFinite(quote.estimatedCredits)||quote.estimatedCredits<0||quote.expiresAt!==undefined&&(!Number.isFinite(quote.expiresAt)||quote.expiresAt<=Date.now()))return unknown('cli','cli_quote_unavailable');
    if(route==='auto'&&!quote.affordable)return autoApiFallback?apiQuote():unknown('cli','cli_credits');
    if(admission)admission.state=quote.affordable?'ready':'balance';
    return {supported:true,known:true,route:'cli',amount:quote.estimatedCredits,currency:'JIMENG_CREDIT',source:'credit.estimate',observedAt:Date.now(),expiresAt:Math.min(quote.expiresAt??Infinity,Date.now()+60000)};
  }
  async submit(request, acknowledge) {
    if(!acceptsRequest(this,request))throw new ChannelError('invalid_channel');
    if(this.closing) throw new ChannelError('channel_closing');
    if(!request || !/^[A-Za-z0-9_-]{1,128}$/.test(request.jobId??'') || !/^[a-f0-9]{64}$/.test(request.actor??'')) throw new ChannelError('invalid_request');
    const encoded=canonical(request);
    const id=request.jobId,digest=hash(encoded);
    let admission=this.admitting.get(id);
    if(!admission){
      const existing=this.records.get(id);
      if(existing){
        if(existing.digest!==digest) throw new ChannelError('command_conflict');
        const receipt=this.view(existing);
        acknowledge?.(receipt);
        return receipt;
      }
      request=JSON.parse(encoded);
      const accepted=this.save({id,digest,request,implementationVersion:this.provider?.advertisement.implementationVersion??channelVersion,
        ...(this.provider?{provider:this.provider.id,grant:accountGrant(this,request),reselectionEligible:eligibleIntent(request)}:{})},
        {state:'prepared',submission:'not_submitted',route:this.provider?.route??null});
      const prepared=this.prepare(request,accepted).finally(()=>this.admitting.delete(id));
      admission={digest,accepted,prepared};
      this.admitting.set(id,admission);
    }
    if(admission.digest!==digest) throw new ChannelError('command_conflict');
    const [result]=await Promise.all([admission.prepared,admission.accepted.then(record=>acknowledge?.(this.view(record)))]);
    return result;
  }
  async prepare(request,accepted) {
    // Subscription quotas and original drafts share a reservation lock.
    let unlock;
    if(request.channel!=='api'||request.sourceJob){
      const previous=this.serial;this.serial=new Promise(r=>{unlock=r;});await previous;
    }
    let record;
    try {
      record=await accepted;
      let route=request.channel??'auto',reason='explicit';
      if(!['auto','cli','api'].includes(route)) throw new ChannelError('invalid_channel');
      if(cliOnlyVideo(request.model)){
        if(route==='api')throw new ChannelError('api_model_unconfigured');
        route='cli';
      }
      if(request.sourceJob) {
        const source=this.records.get(request.sourceJob);
        if(!source || source.state!=='done' || !source.draft || source.request.actor!==request.actor || source.request.model!==request.model || Date.now()>=source.draft.expiresAt || source.account!==this.drivers[source.route]?.identity) throw new ChannelError('draft_source_unavailable');
        if(request.prompt || Object.values(request.inputs??{}).some(x=>x.length) || Object.keys(request.parameters??{}).some(x=>!['watermark','output_format'].includes(x))) throw new ChannelError('draft_parameters_forbidden');
        route=source.route; reason='original_draft';
        const previousFinalNodes=[...this.records.values()].filter(x=>x.request.sourceJob===source.id&&x.request.actor===request.actor&&x.request.model===request.model&&x.route==='cli'&&x.account===source.account&&x.finalNode).map(x=>x.finalNode);
        request={...request,parameters:{...request.parameters,...(source.request.parameters?.watermark===undefined?{}:{watermark:source.request.parameters.watermark})},originalDraft:source.draft,previousFinalNodes};
      }
      if(request.model===seedAudioModel||request.model===seedAudio15Model&&route==='auto'){
        if(route==='cli')throw new ChannelError('cli_requested_mode_unsupported');
        if(route==='auto'){route='api';reason='cli_unsupported';}
      }
      if(route==='auto') {
        const autoApiFallback=this.subscriptionSettings.get().autoApiFallback;
        if(!this.drivers.cli||!await this.drivers.cli.supports(request)) { route='api'; reason='cli_unsupported'; }
        else if(this.subscriptionActive()>=this.limit) {
          if(!autoApiFallback)throw new ChannelError('cli_capacity');
          route='api'; reason='cli_capacity';
        }
        else {
          const quote=await this.drivers.cli.quote(request);
          record=await this.save(record,{quote});
          if(!quote || quote.known!==true || typeof quote.affordable!=='boolean') throw new ChannelError('cli_quote_unknown');
          if(!quote.affordable&&!autoApiFallback)throw new ChannelError('cli_credits');
          route=quote.affordable?'cli':'api'; reason=quote.affordable?'cli_preferred':'cli_credits';
          request={...request,cliQuote:quote};
        }
      } else if(route==='cli') {
        if(!this.drivers.cli)throw new ChannelError('cli_not_configured');
        if(!await this.drivers.cli.supports(request,{explain:true}))throw new ChannelError('cli_requested_mode_unsupported');
        await this.waitForCLIObservation();
        if(this.subscriptionActive()>=this.limit) throw localQuota(new ChannelError('cli_capacity'));
        const quote=await this.drivers.cli.quote(request);
        record=await this.save(record,{quote});
        if(quote?.finalNode)record=await this.save(record,{route:'cli',account:this.drivers.cli.identity,finalNode:quote.finalNode});
        if(this.provider||request.model!==seedAudio15Model||quote?.arkTariffFallback!==true){
          if(quote?.known!==true || typeof quote.affordable!=='boolean')throw new ChannelError('cli_quote_unknown');
          if(!quote.affordable){
            const refusal=new ChannelError('cli_credits');
            const confirmed=Number.isFinite(quote.availableCredits)&&quote.availableCredits>=0&&
              Number.isFinite(quote.estimatedCredits)&&quote.estimatedCredits>quote.availableCredits&&
              (quote.expiresAt===undefined||quote.expiresAt>Date.now());
            throw confirmed?localQuota(refusal):refusal;
          }
        }
        request={...request,cliQuote:quote};
        if(quote.finalNode) {
          request={...request,finalNode:quote.finalNode};
        }
      }
      const driver=this.driverFor(route,request.model);
      if(!driver||!await driver.supports(request,{explain:true})) throw new ChannelError(route==='api'?'api_channel_unavailable':'cli_requested_mode_unsupported');
      await driver.validate?.(request);
      if(route==='cli'){
        await this.reviews?.release(record.id);
        request={...request,cliResourceInputs:await this.cliResources?.references(request)??{}};
      }
      if(route==='api'&&videoModel(request.model)&&this.reviews){
        if(this.reviews.driver?.generationIdentity&&this.reviews.driver.generationIdentity!==driver.identity)throw new ChannelError('review_account_changed');
        request=await this.reviews.acquire(request);
      }
      if(this.provider&&(driver!==this.driverFor(route,request.model)||record.grant!==accountGrant(this,request)))throw new ChannelError('channel_connection_changed');
      record=await this.reserveDispatch(record,route,reason,driver.identity);
      // The immutable dispatch intent is already durable. Even if the process
      // dies before submit starts, restarting may only observe this original.
      const dispatch=this.dispatch(record,request).finally(()=>this.pending.delete(record.id));
      this.pending.set(record.id,dispatch);
      return this.view(record);
    } catch(error) {
      if(record?.state==='prepared') {
        record=await this.save(record,{state:'rejected',errorCode:error.code??'preflight_unavailable',
          submission:'not_submitted',...rejectionEvidence(this,record,error)});
        await this.reviews?.release(record.id);
      }
      if(record) return this.view(record);
      throw error;
    } finally { unlock?.(); }
  }
  async dispatch(record,request) {
    try {
      if(this.provider&&record.grant!==accountGrant(this,request)){
        await this.save(record,{state:'rejected',submission:'not_submitted',errorCode:'channel_connection_changed'});return;
      }
      const result=await this.driverFor(record.route,record.request.model).submit(request);
      if(!result?.receipt) { await this.save(record,{state:'unknown',errorCode:'submission_unconfirmed',submission:'unknown'}); return; }
      if(['not_submitted','unknown'].includes(result.submission)){
        if(this.provider&&result.submission==='not_submitted'&&ambiguousRefusal(result.receipt,result.observation)){
          await this.save(record,{receipt:result.receipt,submission:'unknown',state:'unknown',errorCode:'submission_unconfirmed'});return;
        }
        await this.save(record,{receipt:result.receipt,submission:result.submission,state:result.submission==='not_submitted'?'rejected':'unknown',
          errorCode:result.errorCode,...rejectionEvidence(this,record,result)});return;
      }
      // A synchronous refusal has no task to poll. Persist the accepted
      // receipt and its terminal observation in one journal entry.
      if(record.route==='api'&&result.observation?.state==='failed'&&!result.audio){
        await this.apply(record,result.observation,result.receipt);
        return;
      }
      record=await this.save(record,{receipt:result.receipt,submission:'accepted',state:'running'});
      if(result.audio){
        if(record.request.model!==seedAudioModel||!Buffer.isBuffer(result.audio)||result.audio.length<1||
           result.audio.length>maxAudioBytes||result.observation?.media?.[0]?.stored!==true)throw new ChannelError('media_unconfirmed');
        const file=await fs.open(path.join(this.root,hash(record.id),'audio.bin'),'wx',0o600);
        try{await file.writeFile(result.audio);await file.sync();}finally{await file.close();}
      }
      if(result.observation) await this.apply(record,result.observation);
    } catch(error) {
      // No generic network/exit code is evidence that no paid request happened.
      const {code,failure}=submissionFailure(error);
      await this.save(record,{state:'unknown',errorCode:code,metadata:{failure},submission:'unknown'});
    }
  }
  async apply(record,observation,acceptedReceipt) {
    if(!observation || !['running','done','failed','unknown','rejected'].includes(observation.state)) throw new ChannelError('observation_invalid');
    if(record.state==='done'&&(observation.state!=='done'||canonical(record.draft)!==canonical(observation.draft)))throw new ChannelError('original_draft_changed');
    if(observation.state==='rejected'){
      if(this.provider&&ambiguousRefusal(record.receipt,observation))throw new ChannelError('submission_unconfirmed');
      if(record.route!=='cli'||observation.submission!=='not_submitted')throw new ChannelError('observation_invalid');
    }else if(observation.submission!==undefined)throw new ChannelError('observation_invalid');
    if(observation.state==='done'){
      const audio=isSeedAudio(record.request.model),legacy=record.request.model===seedAudioModel;
      const stems=record.request.model===seedAudio15Model&&record.request.parameters?.input_mode==='separate';
      const validMedia=x=>x&&(audio?x.kind==='audio'&&(legacy&&x.stored===true&&!x.url||/^https:\/\//.test(x.url??''))&&
        (!stems||typeof x.trackName==='string'&&x.trackName.length>0):
        ['image','video'].includes(x.kind)&&/^https:\/\//.test(x.url??''));
      if(!Array.isArray(observation.media)||observation.media.length<1||
         observation.media.length>(stems?6:audio?1:Math.min(record.request.count??1,100))||
         !observation.media.every(validMedia))throw new ChannelError('media_unconfirmed');
    }
    if(observation.draft && (observation.state!=='done'||typeof observation.draft.ticket!=='string'||!Number.isFinite(observation.draft.expiresAt))) throw new ChannelError('draft_unconfirmed');
    let receipt=acceptedReceipt??record.receipt;
    if(observation.receiptThreadId!==undefined){
      if(record.route!=='cli'||!receipt?.runId||typeof observation.receiptThreadId!=='string'||!observation.receiptThreadId||observation.receiptThreadId.length>256||receipt.threadId&&receipt.threadId!==observation.receiptThreadId)throw new ChannelError('original_receipt_changed');
      if(!receipt.threadId)receipt={...receipt,threadId:observation.receiptThreadId};
    }
    let metadata=observation.metadata;
    const amount=record.quote?.estimatedCredits;
    if(observation.state==='done'&&record.route==='cli'&&record.quote?.known===true&&Number.isFinite(amount)&&amount>=0){
      metadata={...metadata,jimeng_credit_quote:amount};
    }
    const change={receipt,submission:acceptedReceipt||observation.state==='done'?'accepted':observation.submission??record.submission,
      state:observation.state,media:observation.media,draft:observation.draft,metadata,errorCode:observation.errorCode};
    const unchanged=Object.entries(change).every(([key,value])=>record[key]===value||
      key!=='receipt'&&canonical(record[key])===canonical(value));
    const saved=unchanged?record:await this.save(record,change);
    if(terminal(saved.state))await this.reviews?.release(saved.id);
    return saved;
  }
  async observe(id,actor) {
    // Submission and its first observation share one immutable sequence. A
    // reader cannot append concurrently with that writer.
    if(this.pending.has(id)) await this.pending.get(id);
    let record=this.records.get(id);
    if(!record || (actor && record.request.actor!==actor)) throw new ChannelError('not_found');
    if(record.route==='api'&&isSeedAudio(record.request.model))return this.view(record);
    const refreshCompleted=record.state==='done'&&(record.receipt?.id||record.receipt?.threadId);
    if(terminal(record.state)&&!refreshCompleted||!record.receipt) return this.view(record);
    const driver=this.driverFor(record.route,record.request.model);
    if(!driver || driver.identity!==record.account) throw new ChannelError('original_account_unavailable');
    if(this.observing.has(id)) return this.observing.get(id);
    const work=(async()=>{ try { const observation=await driver.observe(record.receipt,record.request); record=await this.apply(record,observation); }
      catch { return this.view(record); } return this.view(record); })().finally(()=>this.observing.delete(id));
    this.observing.set(id,work); return work;
  }
  readTask(id) {
    const record=this.records.get(id);
    if(!record)throw new ChannelError('not_found');
    // Dispatch may stage references and wait for the original CLI receipt.
    // Give the host a status snapshot while that single submission is in flight.
    if(this.pending.has(id))return this.view(record);
    if(record.route!=='cli'||terminal(record.state)||record.submission!=='accepted'||!record.receipt?.runId)return this.observe(id);
    if(this.drivers.cli?.identity!==record.account)throw new ChannelError('original_account_unavailable');
    if(!this.observing.has(id))void this.observe(id).catch(()=>{});
    const snapshot=this.view(record);
    // An accepted run keeps being observed if one CLI lookup is inconclusive.
    if(snapshot.state==='unknown')snapshot.state='running';
    return snapshot;
  }
  async reconcile() {
    if(this.closing) return;
    // Only original receipts are observed. Receiptless unknown intents stay
    // available for verification without reserving local execution capacity.
    for(const record of this.records.values()) {
      if(this.closing) break;
      if(!terminal(record.state)&&record.receipt) {
        try { await this.observe(record.id); } catch { /* retain the original */ }
      }
    }
  }
  async collectReviews(){
    if(!this.reviews||this.closing)return;
    for(const record of this.records.values())if(terminal(record.state))await this.reviews.release(record.id);
    await this.reviews.sweep();
  }
  startReconciliation(intervalMS=15000) {
    if(!Number.isSafeInteger(intervalMS)||intervalMS<1000||this.reconcileTimer) throw new ChannelError('invalid_reconciliation');
    let active=false;
    const refresh=async()=>{if(active||this.closing)return;active=true;try{await this.reconcile();try{await this.collectReviews()}catch{/* Keep unconfirmed capacity reserved. */}}finally{active=false;}};
    this.reconcileTimer=setInterval(refresh,intervalMS);
    this.reconcileTimer.unref();
    void refresh();
  }
}
