import {setTimeout as delay} from 'node:timers/promises';
import {subscriptionConnection} from '../subscription-settings.mjs';
import {hash,canonical,ChannelError,capability,modelID,httpsURL} from './contract.mjs';
import {subscriptionTokenExpiry,subscriptionAccountID} from './token.mjs';
import {isHappyWan,designModel,validateDesignRequest,designBody,designTask} from './design-models.mjs';
import {reviewReason} from './moderation.mjs';
import {officialQuote} from './pricing.mjs';
import {transcriptionInput,submitTranscription,transcriptionObservation} from './transcription.mjs';
import {checkedRefusal,unambiguousDocument,uniqueMembers} from '../gateway-rejection.mjs';

const safeID=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const refs=r=>r.inputs??{image:[],video:[],audio:[]};
function voice(r){return r.voices?.[0];}
function selectedVoice(r){return voice(r)?.id??r.parameters?.voice_id??'male-qn-qingse';}
function bodyParameters(r){const p={...r.parameters,aigc_watermark:r.parameters?.aigc_watermark??false};delete p.access;delete p.regeneration_draft;return p;}

const verifiedDocuments=new WeakSet();
const quotaPaths=new Set(['/api/v1/credit/balance','/api/v1/credit/calculate-cost',
 '/api/v1/models/concurrency/limits','/api/v1/models/concurrency/usage']);
async function responseJSON(response,quota){
 let size=0;const parts=[];
 for await(const part of response.body??[]){size+=part.length;if(size>64<<20)throw new ChannelError('provider_response_oversize');parts.push(part);}
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)),data=JSON.parse(text);
  if(quota&&(size>256<<10||!uniqueMembers(text,data,8)||data?.error!=null||data?.success===false||
    data?.error_code!=null&&![0,'0'].includes(data.error_code)))throw new ChannelError('provider_response_unknown');
  if(unambiguousDocument(text,data,response.headers))verifiedDocuments.add(data);
  return data;
 }catch{throw new ChannelError('provider_response_unknown');}
}
function transport(origin,headers,fetcher,commonParameters={}){return async(method,path,body,extra={},timeout=120000)=>{
 const url=new URL(origin+path);for(const [key,value]of Object.entries(commonParameters))url.searchParams.set(key,value);
 const response=await fetcher(url.toString(),{method,headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeout)});
 let data;
 try{data=await responseJSON(response,quotaPaths.has(path));}
 catch(error){error.httpStatus=response.status;throw error;}
 return {status:response.status,data,requestId:response.headers.get('x-request-id'),headers:response.headers};
};}
function ok(reply){if(reply.status<200||reply.status>=300||reply.data?.base?.code||reply.data?.base_resp?.status_code)throw new ChannelError('provider_http_'+reply.status);return reply.data;}
function credits(value){
 if(typeof value==='string'&&/^\d+$/.test(value))value=Number(value);
 if(!Number.isSafeInteger(value)||value<0)throw new ChannelError('subscription_quote_unknown');
 return value;
}
function media(data,kind){
 if(httpsURL(data))return {kind,url:data};
 if(typeof data==='string'&&/^[0-9a-f]+$/i.test(data)&&data.length%2===0&&data.length<=80<<20)return {kind,data:Buffer.from(data,'hex').toString('base64')};
 throw new ChannelError('provider_media_unknown');
}
function voiceScope(r,route,...identities){
 const source=voice(r);
 return !source||source.kind==='official'||(!source.channel||source.channel===route)&&(!source.account||identities.includes(source.account))&&!(route==='subscription'&&!source.channel);
}
const videoRatio=p=>p.input_mode==='text'?p.ratio:p.reference_ratio??'adaptive';
const designImageRatio=(p,model)=>p.aspect_ratio==='auto'&&!designModel(model)?undefined:p.aspect_ratio;
const officialRejectionCodes={
 1002:'official_rate_limited',1004:'official_authentication_failed',1008:'official_insufficient_balance',
 2056:'official_plan_usage_limit',
 1045:'official_concurrency_limited',2013:'official_invalid_parameters',2061:'official_feature_unavailable',2153:'official_music_access_denied'
};
const officialHTTPRejections={
 400:'official_invalid_parameters',401:'official_authentication_failed',402:'official_payment_required',
 403:'official_access_denied',422:'official_invalid_parameters',429:'official_rate_limited'
};
const videoRequestsPerMinute=300;
const videoRateWindowMs=60_000;
const videoDefaultCooldownMs=10_000;
const quotaStatuses=new Map([[1008,[200,400,402]],[1045,[200,400,429]],[1002,[200,429]]]);

function officialErrorCode(data){
 const code=data?.base_resp?.status_code??data?.error?.code;
 if(Number.isSafeInteger(code))return code;
 if(typeof code==='string'&&/^\d{4}$/.test(code))return Number(code);
 return officialMessageCode(data);
}

function officialMessageCode(data){
 const match=typeof data?.error?.message==='string'&&data.error.message.match(/\((\d{4})\)\s*$/);
 return match?Number(match[1]):undefined;
}

// Only an unambiguous refusal can justify a second, potentially paid POST.
// A nested task, output or conflicting code makes the original outcome unknown.
function plainRefusal({data,requestId},expectedCode,quota=true){
 if(!verifiedDocuments.has(data))return false;
 const scalar=x=>x==null||typeof x==='string'||Number.isSafeInteger(x);
 const allowed=['error_code','error_msg','message','request_id','requestId','trace_id'];
 const detail=['code','status_code','message','msg','type','param','status_msg','request_id','requestId'];
 const codes=[expectedCode,data.error_code,officialMessageCode(data)],ids=[requestId,data.request_id,data.requestId];
 const types=[];
 for(const [name,value] of Object.entries(data)){
  if(name==='data'&&(value==null||Array.isArray(value)&&!value.length))continue;
  if(['error','base','base_resp'].includes(name)){
   if(value==null)continue;
   if(typeof value!=='object'||Array.isArray(value))return false;
   if(!Object.entries(value).every(([k,v])=>detail.includes(k)&&scalar(v)))return false;
   if(value.type!=null)types.push(value.type);
   codes.push(value.code,value.status_code);
   ids.push(value.request_id,value.requestId);
  }else if(!allowed.includes(name)||!scalar(value))return false;
 }
 const consistent=values=>new Set(values.filter(x=>x!=null).map(String)).size<=1;
 if(quota&&types.length){
  const code=codes.find(c=>c!=null);
  if(!types.every(t=>t==='rate_limit_error')||!['1002','1045','2056','concurrency_limit','PROVIDER_CONCURRENCY'].includes(String(code)))return false;
 }
 return !codes.some(code=>code===0||code==='0')&&consistent(codes)&&consistent(ids);
}

// A payment refusal is terminal. It is never quota proof for another POST.
// MiniMax can return an error-only envelope with an outer type or a
// non-numeric error code. Preserve conflict guards for task/billing evidence.
function paymentRefusal(reply) {
 const {data,requestId}=reply;
 if(reply.status!==402||!verifiedDocuments.has(data))return false;
 const ids=new Set([requestId,data.request_id,data.requestId].filter(v=>v!=null));
 if(ids.size>1)return false;
 const fields=new Set(['message','msg','error_msg','detail','status_msg','param','request_id','requestId','trace_id']);
 const codes=new Set();
 function clean(record,top){
  return Object.entries(record).every(([name,value])=>{
   if(top&&name==='data')return value==null||Array.isArray(value)&&!value.length;
   if(top&&['error','base','base_resp'].includes(name)&&value&&typeof value==='object'&&!Array.isArray(value))return clean(value,false);
   if(value!=null&&typeof value!=='string'&&!Number.isSafeInteger(value))return false;
   if(name==='type')return !value||/error|payment|balance|credit|billing/i.test(value);
   if(['status','statusCode','status_code','error_code','code'].includes(name)){
    if(value==null||String(value)==='402')return true;
    if(!/^(1008|payment_required|insufficient_(balance|credit|funds)|billing_error|credit_balance_exhausted)$/i.test(value))return false;
    codes.add(String(value));return codes.size===1;
   }
   if(name==='request_id'||name==='requestId'){if(value)ids.add(value);return ids.size<=1;}
   if(top&&name==='error')return typeof value==='string';
   return fields.has(name);
  });
 }
 return clean(data,true);
}

function officialRejection(reply){
 const data=reply.data;
 if(reply.status>=500||reply.status===408)return;
 const accepted=data?.task_id||data?.task?.id||data?.voice_id||data?.trial_audio||data?.data?.audio||Array.isArray(data?.data)&&data.data.length;
 if(accepted)return;
 if(paymentRefusal(reply))return {errorCode:'official_payment_required',receipt:{status:402}};
 const code=officialErrorCode(data),type=data?.error?.type;
 // Text-derived codes are diagnostics only. Never replay a POST solely
 // because its message happens to end with a rate-limit number.
 const rawCode=data?.base_resp?.status_code??data?.error?.code;
 const explicitRate=rawCode===1002||rawCode==='1002';
 const typedRate=type==='rate_limit_error'&&rawCode==null&&(code===undefined||code===1002);
 const confirmedRateLimit=reply.status===429&&(explicitRate||typedRate)||reply.status===200&&explicitRate;
 const errorCode=officialRejectionCodes[code]??officialHTTPRejections[reply.status];
 if(!errorCode)return;
 // A second status field or message may contradict the apparent refusal.
 const proseOnly=rawCode==null&&code!==undefined&&!(reply.status===429&&type==='rate_limit_error');
 const statuses=quotaStatuses.get(code);
 if(proseOnly||!plainRefusal(reply,confirmedRateLimit?1002:code,!!statuses||confirmedRateLimit)||
    statuses&&!statuses.includes(reply.status))throw new ChannelError('submission_unconfirmed');
 const requestId=data?.request_id??reply.requestId;
 const retryAfter=reply.headers.get('retry-after');
 const retryAt=retryAfter&&(/^\d{1,10}$/.test(retryAfter)?Date.now()+Number(retryAfter)*1000:Date.parse(retryAfter));
 const retryAfterMs=Number.isFinite(retryAt)?Math.max(0,retryAt-Date.now()):undefined;
 const receipt={status:reply.status,code,...safeID(type)?{type}:{},...safeID(requestId)?{requestId}:{},...retryAfterMs!==undefined?{retryAfterMs}:{}};
 for(const [header,field] of [['x-ratelimit-limit','rateLimit'],['x-ratelimit-remaining','rateRemaining']]){
  const value=reply.headers.get(header);
  if(value&&/^\d{1,9}$/.test(value))receipt[field]=Number(value);
 }
 return {errorCode,receipt,confirmedRateLimit};
}

// Creation, regeneration and status reads all use the same video credential.
function officialVideoRateWindow(){
 const starts=[];
 let cooldownUntil=0;
 function readyAt(now){
  while(starts.length&&starts[0]+videoRateWindowMs<=now)starts.shift();
  const windowEnd=starts.length>=videoRequestsPerMinute?starts[0]+videoRateWindowMs:now;
  return Math.max(cooldownUntil,windowEnd);
 }
 return {
  retryAt(){
   // Ignore old starts without consuming a token or advancing the window.
   const last=starts[starts.length-videoRequestsPerMinute];
   return Math.max(cooldownUntil,last===undefined?0:last+videoRateWindowMs);
  },
  throttled(receipt){
   const now=Date.now();
   readyAt(now);
   cooldownUntil=Math.max(cooldownUntil,now+(receipt.retryAfterMs??videoDefaultCooldownMs));
   return {...receipt,channelRequestsLastMinute:starts.length};
  },
  async reserve(deadline,wait=true){
   while(true){
    const now=Date.now(),at=readyAt(now);
    if(at<=now){starts.push(now);return true;}
    if(!wait||at>deadline)return false;
    await delay(at-now);
    if(Date.now()>deadline)return false;
   }
  },
 };
}
export function officialBody(r){
 const p=bodyParameters(r),kind=capability(r),model=modelID(r),inputs=refs(r);
 if(model==='MiniMax-H3-Regeneration'){
  if(!r.regeneration)throw new ChannelError('original_draft_required');
  return {model:'MiniMax-H3',...r.regeneration,resolution:'2K',aigc_watermark:false};
 }
 if(kind==='image'){
  const body={model,...p,prompt:r.prompt,response_format:'url',stream:false};delete body.input_mode;
  if(body.size!=='auto'){delete body.aspect_ratio;delete body.area;}
  if(inputs.image?.length)body.images=inputs.image.map(image_url=>({image_url}));
  return body;
 }
 if(kind==='video'){
  const content=[{type:'text',text:r.prompt}];
  for(const k of ['image','video','audio'])for(const [i,original]of (inputs[k]??[]).entries()){
   const url=k==='image'?original:inputs[k+'URLs']?.[i];
   if(!url)throw new ChannelError('public_reference_required');
   let role='reference_'+k;
   if(k==='image'&&['first_frame','last_frame','first_last_frame'].includes(p.input_mode))role=p.input_mode==='last_frame'?'last_frame':i===0?'first_frame':'last_frame';
   content.push({type:k+'_url',role,[k+'_url']:{url}});
  }
  const body={model,content,resolution:p.resolution,duration:p.duration,ratio:p.input_mode==='text'?p.ratio:p.input_mode.startsWith('first')||p.input_mode==='last_frame'?'adaptive':p.reference_ratio??p.ratio??'adaptive',aigc_watermark:p.aigc_watermark??false};
  if(model==='MiniMax-H3-Max'&&p.prompt_expansion_mode)body.extra={prompt_expansion_mode:p.prompt_expansion_mode};
  return body;
 }
 if(kind==='voice')return {prompt:r.prompt,preview_text:p.preview_text,aigc_watermark:p.aigc_watermark,...p.voice_id?{voice_id:p.voice_id}:{}};
 if(kind==='music')return {model,prompt:r.prompt,stream:false,output_format:'hex',aigc_watermark:p.aigc_watermark,is_instrumental:p.is_instrumental,audio_setting:{format:'mp3',sample_rate:p.sample_rate,bitrate:p.bitrate},...p.is_instrumental?{}:{lyrics:p.lyrics,lyrics_optimizer:p.lyrics_optimizer}};
 const voice_setting={voice_id:selectedVoice(r),speed:p.speed,vol:p.vol,pitch:p.pitch,...p.emotion&&p.emotion!=='auto'?{emotion:p.emotion}:{}};
 return {model,text:r.prompt,stream:false,output_format:'hex',aigc_watermark:p.aigc_watermark,voice_setting,audio_setting:{format:p.format,sample_rate:p.sample_rate,channel:p.channel,...p.format==='mp3'?{bitrate:p.bitrate}:{}},language_boost:p.language_boost,text_normalization_mode:p.text_normalization,voice_modify:p.voice_modify,...p.pronunciation?.length?{pronunciation_dict:{tone:p.pronunciation}}:{}};
}
// Provider messages can contain signed URLs or user text. Keep only closed fields.
function videoFailure(error){
 const code=String(error?.code??'');
 if(!/^\d{1,8}$/.test(code))return {};
 const failure={providerCode:code};
 const match=typeof error.message==='string'&&/^content\[(\d{1,3})\]\.(audio|video|image)_url: media not accessible \(HTTP ([45]\d\d)\)/i.exec(error.message);
 if(match)Object.assign(failure,{contentIndex:Number(match[1]),referenceKind:match[2].toLowerCase(),httpStatus:Number(match[3])});
 return {metadata:{failure}};
}
export function officialDriver({imageAudioKey='',videoKey='',regenerationSource='base_video',retryRateLimit=true,fetcher=fetch}={}){
 if(!['base_video','task_id'].includes(regenerationSource))throw new ChannelError('regeneration_source_invalid');
 const keys={image:imageAudioKey,speech:imageAudioKey,music:imageAudioKey,voice:imageAudioKey,transcription:imageAudioKey,video:videoKey};
 const identity=hash(canonical({imageAudio:hash(imageAudioKey),video:hash(videoKey)}));
 const identities={imageAudio:hash(canonical({family:'image-audio',credential:hash(imageAudioKey)})),video:hash(canonical({family:'video',credential:hash(videoKey)}))};
 const identityFor=r=>identities[capability(r)==='video'?'video':'imageAudio'];
 const calls={};
 for(const kind of Object.keys(keys))calls[kind]=transport(['speech','music','voice'].includes(kind)?'https://api.minimaxi.com':'https://api.minimax.cn',{'Content-Type':'application/json',Authorization:'Bearer '+keys[kind]},fetcher);
 const videoRate=officialVideoRateWindow();
 return {
  identity,identityFor,matchesAccount:(account,r)=>account===identityFor(r)||account===identity,regenerationSource,
  accountConnections:[
   ...(imageAudioKey?[{purpose:'minimax-image-audio',id:identities.imageAudio}]:[]),
   ...(videoKey?[{purpose:'minimax-video',id:identities.video}]:[]),
  ],
  accountPurpose:r=>capability(r)==='video'?'minimax-video':'minimax-image-audio',
  observationIntervalMs:r=>capability(r)==='video'?10_000:0,
  retryAt:r=>capability(r)==='video'?videoRate.retryAt():undefined,
  quote:officialQuote,
  supports(r){return !designModel(modelID(r))&&!!keys[capability(r)]&&voiceScope(r,'api',identityFor(r),identity)&&r.parameters?.input_mode!=='extend'&&r.parameters?.generate_audio!==false;},
  async validate(r){
   if(capability(r)==='transcription'){transcriptionInput(r);return;}
   officialBody(r);
   // An auto route must not assume the subscription's voice IDs exist in the API account.
   if(capability(r)==='speech'&&r.channel==='auto'){
    const catalog=ok(await calls.speech('POST','/v1/get_voice',{voice_type:'all'}));
    const voices=[...(catalog.system_voice??[]),...(catalog.voice_generation??[]),...(catalog.voice_cloning??[])];
    if(!voices.some(v=>v.voice_id===selectedVoice(r)))throw new ChannelError('official_voice_unavailable');
   }
  },
  async submit(r){
   if(capability(r)==='transcription')return submitTranscription(r,imageAudioKey,fetcher);
   const kind=capability(r),body=officialBody(r),path=modelID(r)==='MiniMax-H3-Regeneration'?'/v2/video_regeneration':kind==='video'?'/v2/video_generation':kind==='image'?(refs(r).image?.length?'/v1/images/edits':'/v1/images/generations'):kind==='voice'?'/v1/voice_design':kind==='speech'?'/v1/t2a_v2':'/v1/music_generation';
   const headers={'X-Submission-Id':r.jobId};
   const video=kind==='video',deadline=Date.now()+videoRateWindowMs;
   // A dedicated channel leaves queueing and account selection to the host.
   if(video&&!await videoRate.reserve(deadline,retryRateLimit))return checkedRefusal('minimax-api',
    {submission:'not_submitted',receipt:{reason:'local_rate_window'},errorCode:'api_rate_capacity'});
   let reply;
   try{
   reply=await calls[kind]('POST',path,body,headers,video?240000:undefined);
   let refusal=officialRejection(reply);
   let initialRateLimit;
   if(video&&refusal?.errorCode==='official_rate_limited'){
    refusal.receipt=videoRate.throttled(refusal.receipt);
    if(retryRateLimit&&refusal.confirmedRateLimit&&Date.now()<=deadline&&await videoRate.reserve(deadline)){
     initialRateLimit=refusal.receipt;
     try{
      reply=await calls.video('POST',path,body,headers,240000);
     }catch{
      throw Object.assign(new ChannelError('submission_unconfirmed'),{rateLimit:initialRateLimit});
     }
     refusal=officialRejection(reply);
     if(refusal?.errorCode==='official_rate_limited')refusal.receipt=videoRate.throttled(refusal.receipt);
    }
   }
   const retry=initialRateLimit?{initialRateLimit}:{};
   const taskID=reply.data?.task_id??reply.data?.task?.id;
   if(video&&safeID(taskID))return {receipt:{id:taskID,kind,input:body,...retry}};
   if(refusal){
    const result={submission:'not_submitted',receipt:{...refusal.receipt,...retry},errorCode:refusal.errorCode};
    // Do not authorize another request from an HTTP status, a bare
    // rate_limit_error type or a number extracted from free-form prose.
    const code=reply.data?.base_resp?.status_code??reply.data?.error?.code;
    if(!retryRateLimit&&refusal.errorCode==='official_rate_limited'&&Number(code)!==1002)throw new ChannelError('submission_unconfirmed');
    return !initialRateLimit&&quotaStatuses.has(Number(code))&&refusal.receipt.code===Number(code)
      ?checkedRefusal('minimax-api',result):result;
   }
   const out=ok(reply);
   if(kind==='video'){
    const id=out.task_id??out.task?.id;
    if(!safeID(id))throw new ChannelError('task_id_unconfirmed');
    return {receipt:{id,kind,input:body}};
   }
   if(kind==='image'&&(!Array.isArray(out?.data)||!out.data.length))throw new ChannelError('image_result_missing');
   const outputs=kind==='image'?(out.data??[]).map(x=>media(x.url,'image')):[media(kind==='voice'?out.trial_audio:out.data?.audio,'audio')];
   if(kind==='voice'){
    if(typeof out.voice_id!=='string'||!out.voice_id)throw new ChannelError('voice_id_unconfirmed');
    outputs[0].voice={provider:'minimax',id:out.voice_id,kind:'design',channel:'api',account:identityFor(r),compatibleModels:['speech-2.8-hd','speech-2.8-turbo','speech-2.6-hd','speech-2.6-turbo',...['speech-2.8-hd','speech-2.8-turbo','speech-2.6-hd','speech-2.6-turbo'].map(m=>m+'-auto')]};
   }
   return {receipt:{responseDigest:hash(canonical(out)),kind},observation:{state:'done',media:outputs,metadata:{model:modelID(r),endpoint:path,requestId:out.request_id??out.trace_id,usage:out.usage??out.extra_info??{},aigc_watermark:body.aigc_watermark}}};
   }catch(error){
    // Whitelist diagnostic fields only. A provider error or a transport
    // failure never establishes non-submission and cannot authorize a retry.
    const status=reply?.status??error?.httpStatus;
    const code=reply?.data?.base_resp?.status_code??reply?.data?.error?.code;
    const reason=['provider_response_unknown','provider_response_oversize','image_result_missing',
     'provider_media_unknown','task_id_unconfirmed','voice_id_unconfirmed','submission_unconfirmed'].includes(error?.code)
     ?error.code:reply?'upstream_response':error?.name==='TimeoutError'?'timeout':'transport';
    const failure=new ChannelError(error instanceof ChannelError?error.code:'submission_unconfirmed');
    failure.diagnostic={reason};
    if(Number.isInteger(status)&&status>=100&&status<600)failure.diagnostic.httpStatus=status;
    if((typeof code==='number'||typeof code==='string')&&/^\d{1,8}$/.test(String(code)))failure.diagnostic.providerCode=String(code);
    if(error?.rateLimit)failure.rateLimit=error.rateLimit;
    throw failure;
   }
  },
  async observe(receipt,r){
   if(capability(r)==='transcription')return transcriptionObservation(receipt,r.parameters?.source_duration_ms);
   if(!safeID(receipt.id)||receipt.kind!=='video')throw new ChannelError('task_id_unconfirmed');
   if(!await videoRate.reserve(Date.now()))throw new ChannelError('official_rate_limited');
   const reply=await calls.video('GET','/v2/query/video_generation/'+receipt.id);
   const refusal=officialRejection(reply);
   if(refusal?.errorCode==='official_rate_limited'){
    throw Object.assign(new ChannelError(refusal.errorCode),{rateLimit:videoRate.throttled(refusal.receipt)});
   }
   const out=ok(reply),task=out.task??out;
   const regeneration=modelID(r)==='MiniMax-H3-Regeneration';
   if(task.id!==receipt.id||task.model&&task.model!==(regeneration?'MiniMax-H3':modelID(r))||regeneration&&task.task_type!=='regeneration')throw new ChannelError('task_identity_mismatch');
   if(task.status==='succeeded')return {state:'done',media:[media(task.content?.url,'video')],metadata:{model:modelID(r),endpoint:regeneration?'/v2/video_regeneration':'/v2/video_generation',taskId:receipt.id,usage:task.usage??{}}};
   if(task.status==='failed')return {state:'failed',errorCode:'original_task_failed',...videoFailure(task.error)};
   if(task.status==='cancelled')return {state:'failed',errorCode:'original_task_cancelled'};
   if(['running','queued'].includes(task.status))return {state:'running'};
   throw new ChannelError('task_state_unknown');
  }
 };
}

function subscriptionPath(kind,model){if(designModel(model))return designModel(model)[2];return {image:'/api/v2/image/minimax/generate',video:'/api/v1/video/minimax-v3/generate',speech:'/api/v2/audio/tts',music:'/api/v2/audio/music/minimax',voice:'/api/v2/audio/voice_design'}[kind];}
function queryPath(kind,model){if(designModel(model))return designModel(model)[3];return {image:'/api/v2/image/minimax/tasks',video:'/api/v1/video/minimax-v3/tasks',speech:'/api/v2/audio/tts/tasks',music:'/api/v2/audio/music/minimax/tasks',voice:'/api/v2/audio/voice_design/tasks'}[kind];}
function rejection(reply){
 if(reply.data?.task_id||reply.data?.task?.id||reply.status>=500||[401,403,408].includes(reply.status))return null;
 const code=reply.data?.base?.code??reply.data?.base_resp?.status_code??reply.data?.error?.code??reply.data?.error_code;
 if([1008,'1008','billing_insufficient_balance','BILLING_INSUFFICIENT_BALANCE'].includes(code))return 'insufficient_balance';
 if([1045,'1045','concurrency_limit','PROVIDER_CONCURRENCY'].includes(code))return 'concurrency_limit';
 return null;
}
function rejectedObservation(reply,kind,input){
 if(reply.status>=500||reply.status===408)return null;
 const code=reply.data?.base?.code??reply.data?.base_resp?.status_code??reply.data?.error_code??reply.data?.error?.code;
 if(reply.data?.task_id||reply.data?.task?.id)return null;
 if(!(reply.status>=400&&reply.status<500)&&!code)return null;
 const requestId=reply.data?.request_id??reply.data?.requestId??reply.requestId;
 const reason=reply.status===451?reviewReason(reply.data):undefined;
 const receipt={kind,status:reply.status,...reason?{reviewReason:reason}:{},responseDigest:hash(canonical(reply.data)),
  ...(Number.isSafeInteger(code)||typeof code==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(code)?{code}:{}),
  ...(safeID(requestId)?{requestId}:{}),...kind==='video'?{input}:{}};
 return {receipt,observation:{state:'failed',errorCode:'subscription_provider_rejected'}};
}
function catalogOptions(item,name){
 const options=item.params?.[name]?.options;
 if(options===undefined)return undefined;
 if(!Array.isArray(options)||options.some(value=>typeof value!=='string'&&!Number.isSafeInteger(value)))throw new ChannelError('subscription_catalog_options_invalid');
 return options.map(String);
}
export function subscriptionDriver({token,userID,groupID,clientVersion='4.0.24',ratePlan='unknown',fetcher=fetch,identity:stableIdentity,onCredential,now=Date.now}){
 if(!token||!userID||!/^\d+\.\d+\.\d+$/.test(clientVersion))throw new ChannelError('subscription_identity_required');
 if(stableIdentity!==undefined&&(typeof stableIdentity!=='string'||!/^[a-f0-9]{64}$/.test(stableIdentity)))throw new ChannelError('subscription_identity_invalid');
 let credential=token;
 const identity=stableIdentity??hash(canonical({userID,groupID:groupID??null,credential:hash(credential)}));
 const subscriptionHeaders=()=>({'Content-Type':'application/json',token:credential,Authorization:'Bearer '+credential,...groupID?{'X-Group-Id':groupID}:{}});
 const call=(method,path,body,extra={},timeout=120000)=>transport('https://design.minimax.cn',subscriptionHeaders(),fetcher,{version_code:clientVersion})(method,path,body,extra,timeout);
 const loginExpired=()=>{const expiry=subscriptionTokenExpiry(credential);return expiry>0&&expiry<=now();};
 const requireLogin=()=>{if(loginExpired())throw new ChannelError('subscription_login_expired');};
 const compatible=r=>voiceScope(r,'subscription',identity)&&!(r.voices?.length>1);
 async function catalog(){
  try{return ok(await call('GET','/api/v1/models/config'));}
  catch{throw new ChannelError('subscription_catalog_unavailable');}
 }
 async function mapped(r){
  const kind=capability(r),model=modelID(r);
  // Voice design has a dedicated endpoint and is not a catalog entry.
  if(kind==='voice')return {id:model,backend:'minimax_tts'};
  return matchModel(await catalog(),kind,model);
 }
 function matchModel(config,kind,model){
  const models=kind==='video'?config?.videoModels:kind==='image'?config?.imageModels:config?.audioModels;
  if(!Array.isArray(models)||models.some(m=>typeof m?.id!=='string'||typeof m.backend!=='string'))throw new ChannelError('subscription_catalog_invalid');
  const design=designModel(model);
  const matches=models.filter(m=>{
   if(design?.[1]==='nano_banana')return m.backend===design[1]&&(m.model_name===undefined?m.id===model:m.model_name===model);
   return m.id===model&&(design?m.backend===design[1]:['minimax','minimax_image','minimax_v3','minimax_tts','minimax_music'].includes(m.backend));
  });
  if(matches.length>1)throw new ChannelError('subscription_catalog_invalid');
  return matches[0];
 }
 async function upload(raw,kind){
  if(!raw.startsWith('data:')||raw.length>60<<20)throw new ChannelError('reference_encoding_invalid');
  const out=ok(await call('POST','/api/v1/files/upload',{file_data:raw,file_prefix:kind}));
  if(!httpsURL(out.url))throw new ChannelError('reference_upload_unknown');return out.url;
 }
 const readBalance=async()=>credits(ok(await call('GET','/api/v1/credit/balance')).total_credit);
 return {
  async checkWanCatalog(){
   requireLogin();
   const config=await catalog();
   const ids=['happywan','happywan-prime','wan3.0-video','wan3.0-video-prime'];
   return {clientVersion,models:ids.map(id=>({id,available:!!matchModel(config,'video',id)}))};
  },
  identity,ratePlan,balance:readBalance,balanceConnection:subscriptionConnection(identity,userID,groupID),
  get credential(){return credential;},
  get expiresAt(){return subscriptionTokenExpiry(credential);},
  setSubscriptionCredential(next){
   if(typeof next!=='string'||!next||next.split('.').length!==3||next.split('.').some(part=>!part))throw new ChannelError('subscription_credential_invalid');
   const expiry=subscriptionTokenExpiry(next);
   if(!(expiry>now()))throw new ChannelError('subscription_credential_expired');
   const currentAccount=subscriptionAccountID(credential),nextAccount=subscriptionAccountID(next);
   if(currentAccount&&nextAccount&&currentAccount!==nextAccount)throw new ChannelError('subscription_account_changed');
   credential=next;onCredential?.(next);
  },
  async quoteRate(r){
   requireLogin();
   if(modelID(r)!=='elevenlabs-music-v2'||r.parameters?.duration!=null)throw new ChannelError('subscription_rate_unavailable');
   const cost=ok(await call('POST','/api/v1/credit/calculate-cost',{media_type:'music',model:'music_v2',seconds:60,quantity:1}));
   return {unit:'minute',cost:credits(cost.estimated_credits)};
  },
  supports:r=>compatible(r)&&modelID(r)!=='MiniMax-H3-Regeneration',
  async validate(r){
   if(!compatible(r))throw new ChannelError('voice_scope_incompatible');
   if(modelID(r)==='MiniMax-H3-Regeneration')throw new ChannelError('subscription_model_unavailable');
   const kind=capability(r),p=r.parameters??{};
   if(designModel(modelID(r))){validateDesignRequest(r);return;}
   const input=refs(r),standardH3=kind==='video'&&modelID(r)==='MiniMax-H3';
   const videos=input.video??[],audioCount=input.audio?.length??0;
   if((videos.length||audioCount)&&(!standardH3||p.input_mode!=='reference'))throw new ChannelError('subscription_reference_mode_not_adapted');
   if(videos.length+audioCount>3||standardH3&&p.input_mode==='reference'&&(input.image?.length??0)>9)throw new ChannelError('subscription_reference_limit_exceeded');
   if(videos.length){
    const durations=input.videoDurationMs;
    if(!Array.isArray(durations)||durations.length!==videos.length||videos.some(url=>!httpsURL(url))||
       durations.some(ms=>!Number.isSafeInteger(ms)||ms<2000||ms>15000)||durations.reduce((total,ms)=>total+ms,0)>15000){
     throw new ChannelError('subscription_reference_video_unavailable');
    }
   }
   if(kind==='speech'&&['format','sample_rate','channel','bitrate','text_normalization','pronunciation','voice_modify'].some(k=>p[k]!==undefined))throw new ChannelError('subscription_speech_options_unsupported');
   if(kind==='music'&&(p.sample_rate!==undefined||p.bitrate!==undefined))throw new ChannelError('subscription_music_options_unsupported');
   if(kind==='voice'&&p.voice_id)throw new ChannelError('subscription_voice_id_unsupported');
   if(kind==='image'&&(r.count!==1||p.size!=='auto'||p.output_format!==undefined||p.output_compression!==undefined||p.disable_prompt_enhanced===true))throw new ChannelError('subscription_image_options_unsupported');
   if(p.aigc_watermark===true)throw new ChannelError('subscription_watermark_unsupported');
  },
  async preflight(r,{knownVoiceIDs=[]}={}){
   if(!compatible(r))return {available:false,reason:'voice_scope_incompatible'};
   if(modelID(r)==='MiniMax-H3-Regeneration')return {available:false,reason:'subscription_model_unavailable'};
   requireLogin();
   const item=await mapped(r);
   if(!item)return {available:false,reason:'subscription_model_unavailable'};
   try{await this.validate(r);}catch(error){if(!(error instanceof ChannelError))throw error;return {available:false,reason:error.code};}
   const kind=capability(r),p=r.parameters??{},bucket=modelID(r),design=designModel(bucket);
   const originalVoice=voice(r),known=originalVoice?.channel==='subscription'&&originalVoice.account===identity&&knownVoiceIDs.includes(originalVoice.id);
   if(kind==='speech'&&!design&&!known&&!catalogOptions(item,'voice_id')?.includes(selectedVoice(r))){
    let found=false;
    for(let page=1;page<=20;page++){
     const out=ok(await call('GET','/api/v1/audio/voices?page='+page+'&page_size=200'));
     found=(out.voices??[]).some(v=>(v.voice_id??v.id)===selectedVoice(r));
     if(found||!out.has_more||!out.voices?.length)break;
    }
    if(!found)return {available:false,reason:'subscription_voice_unavailable'};
   }
   const backend=design?.[1];
   const editing=isHappyWan(bucket)&&p.input_mode==='edit';
   const aspectRatio=isHappyWan(bucket)?p.ratio??'adaptive':backend==='kling'?p.ratio:backend==='kling_avatar'?undefined:videoRatio(p);
   const options=kind==='video'?{resolution:p.resolution,duration:editing?undefined:p.duration,aspect_ratio:aspectRatio,mode:p.mode,sound:p.sound}:
    kind==='image'?{resolution:p.resolution??p.area,aspect_ratio:designImageRatio(p,bucket)}:{duration:p.duration};
   for(const [name,value]of Object.entries(options)){
    if(value==null)continue;
    const allowed=catalogOptions(item,name);
    if(allowed&&!allowed.includes(String(value)))return {available:false,reason:'subscription_'+name+'_unsupported'};
   }
   const pricingModel=({'midjourney-8.2':'midjourney','elevenlabs-music-v2':'music_v2'})[bucket]??(design?(item.pricingId||item.model_name||bucket):bucket);
   const input=refs(r),imageCount=input.image?.length??0;
   // Design accepts whole seconds for Avatar quotes. Round up the measured track length.
   // Design bills edits using the longest source, truncated to tenths then rounded up.
   const seconds=editing?Math.max(...input.videoDurationMs.map(ms=>Math.ceil(Math.floor(ms/100)/10))):
    backend==='kling_avatar'?Math.ceil(input.avatarAudioDurationMs[0]/1000):p.duration;
   const videoPricing=input.video?.length?{seconds,has_reference_video:true,reference_video_durations_ms:input.videoDurationMs,...imageCount?{image_count:imageCount}:{}}:{};
   const pricing=kind==='voice'?{media_type:'voice',operation:'voice_design',quantity:1}:
    design?.[1]==='seedaudio'?{media_type:'voice',operation:'seed_audio',model:pricingModel,seconds:50}:
    {media_type:kind,model:pricingModel,quantity:bucket==='midjourney-8.2'?1:r.count??1,
     resolution:p.resolution??p.area??(design&&kind==='video'?p.mode:undefined),duration:seconds||undefined,
     ...design&&kind==='video'?{seconds,...p.sound==='on'&&!input.video?.length?{has_sound:true}:{},...imageCount?{image_count:imageCount}:{}}:{},
     ...bucket==='elevenlabs-music-v2'&&p.duration?{seconds:p.duration}:{},...kind==='speech'?{char_count:r.prompt.length}:{},
     ...imageCount?{ref_count:imageCount}:{},...videoPricing};
   const [balance,limits,usage,cost]=await Promise.all([
    readBalance(),call('GET','/api/v1/models/concurrency/limits').then(ok),
    call('POST','/api/v1/models/concurrency/usage',{models:[bucket]}).then(ok),
    call('POST','/api/v1/credit/calculate-cost',pricing).then(ok)
   ]);
   const estimated=credits(cost.estimated_credits);
   if(!Array.isArray(limits.items)||!Array.isArray(usage.items)||limits.items.some(x=>!x||typeof x.model!=='string')||usage.items.some(x=>!x||typeof x.model!=='string'))throw new ChannelError('subscription_capacity_unknown');
   const matchedLimits=limits.items.filter(x=>x.model===bucket),matchedUsage=usage.items.filter(x=>x.model===bucket);
   const limit=matchedLimits[0]?.total_concurrency,used=matchedUsage[0]?.used_concurrency;
   // These Design video models have usage rows but no per-model limit row.
   // The channel-wide subscription limit still applies when no model limit is published.
   const withoutModelLimit=backend==='wan_i2v'||backend==='kling'||backend==='kling_avatar';
   if(matchedLimits.length>1||matchedUsage.length>1||
    kind==='video'&&(!matchedUsage.length||!withoutModelLimit&&!matchedLimits.length)||
    matchedLimits.length&&(!Number.isSafeInteger(limit)||limit<0||!Number.isSafeInteger(used)||used<0)||
    matchedUsage.length&&(!Number.isSafeInteger(used)||used<0))throw new ChannelError('subscription_capacity_unknown');
   return {available:true,bucket,balance,cost:estimated,limit:limit??null,used:used??0};
  },
  async submit(r){
   if(loginExpired())return {submission:'not_submitted',errorCode:'subscription_login_expired',receipt:{kind:capability(r)}};
   await this.validate(r);
   const kind=capability(r),p=r.parameters??{},model=modelID(r),design=designModel(model);let body,priorEffect=false,preparedLyrics;
   if(design)body=await designBody(r,upload);
   else if(kind==='video'){
    const input=refs(r),images=await Promise.all((input.image??[]).map(v=>upload(v,'image')));
    const audios=await Promise.all((input.audio??[]).map(v=>upload(v,'audio')));
    body={model,prompt:r.prompt,resolution:p.resolution,duration:p.duration,ratio:videoRatio(p)};
    if(model!=='MiniMax-H3-Max')body.generate_audio=p.generate_audio??true;
    if(p.input_mode==='first_frame')body.first_frame_image=images[0];
    else if(p.input_mode==='last_frame')body.last_frame_image=images[0];
    else if(p.input_mode==='first_last_frame'){body.first_frame_image=images[0];body.last_frame_image=images[1];}
    else if(images.length)body.reference_images=images;
    if(input.video?.length){
     body.reference_videos=input.video;
     body.reference_video_durations_ms=input.videoDurationMs;
    }
    if(audios.length)body.reference_audios=audios;
    if(model==='MiniMax-H3-Max'&&p.prompt_expansion_mode)body.prompt_expansion_mode=p.prompt_expansion_mode;
   }else if(kind==='image'){
    body={model,prompt:r.prompt,aspect_ratio:designImageRatio(p,model),resolution:p.area,image_paths:await Promise.all((refs(r).image??[]).map(v=>upload(v,'image')))};
   }else if(kind==='speech')body={model,text:r.prompt,voice_id:selectedVoice(r),speed:p.speed,vol:p.vol,pitch:p.pitch,language_boost:p.language_boost??'auto',...p.emotion&&p.emotion!=='auto'?{emotion:p.emotion}:{}};
   else if(kind==='music'){
    let lyrics=p.lyrics;
    if(!p.is_instrumental&&!lyrics?.trim()&&p.lyrics_optimizer){
     priorEffect=true;
     const written=ok(await call('POST','/api/v1/audio/lyrics/generate',{mode:'write_full_song',prompt:r.prompt},{'X-Submission-Id':r.jobId+'-lyrics'}));
     if(typeof written.lyrics!=='string'||!written.lyrics.trim())throw new ChannelError('lyrics_result_unconfirmed');
     lyrics=preparedLyrics=written.lyrics;
    }
    body={model,prompt:r.prompt,is_instrumental:p.is_instrumental,...p.is_instrumental?{}:{lyrics}};
   }
   else body={prompt:r.prompt,preview_text:p.preview_text};
   if(!design)body.aigc_watermark=p.aigc_watermark??false;
   const reply=await call('POST',subscriptionPath(kind,model),body,{'X-Submission-Id':r.jobId,'X-Client-Task-Id':r.jobId},kind==='video'?240000:undefined);
   const taskID=reply.data&&designTask(reply.data,model).id;
   if(safeID(taskID))return {receipt:{id:taskID,kind,queryPath:queryPath(kind,model),endpoint:subscriptionPath(kind,model),...preparedLyrics?{preparedLyrics}:{},...kind==='video'?{input:body}:{}}};
   const blocked=reply.status===451;
   const rejected=blocked?null:rejection(reply);
   if(rejected){
    const statuses=rejected==='insufficient_balance'?[200,400,402,422]:[200,400,422,429];
    if(!plainRefusal(reply)||!statuses.includes(reply.status))throw new ChannelError('submission_unconfirmed');
    const result={priorEffect,submission:'not_submitted',errorCode:rejected,receipt:{...preparedLyrics?{preparedLyrics}:{},status:reply.status,responseDigest:hash(canonical(reply.data)),requestId:reply.data?.request_id,code:reply.data?.base?.code??reply.data?.base_resp?.status_code??reply.data?.error_code??reply.data?.error?.code}};
    return !priorEffect&&!refs(r).image?.length&&!refs(r).audio?.length
     ?checkedRefusal('minimax-design',result):result;
   }
   const failure=rejectedObservation(reply,kind,body);
   if(failure)return blocked?{...failure,submission:'unknown'}:failure;
   const out=ok(reply);
   if(!safeID(out.task_id))throw new ChannelError('task_id_unconfirmed');
   return {receipt:{id:out.task_id,kind,...kind==='video'?{input:body}:{}}};
  },
  async observe(receipt,r){
   if(!safeID(receipt.id))throw new ChannelError('task_id_unconfirmed');
   const expected=queryPath(receipt.kind,modelID(r)),original=receipt.queryPath??expected;
   if(original!==expected)throw new ChannelError('original_endpoint_unavailable');
   const reply=await call('GET',original+'/'+receipt.id);
   const design=designModel(modelID(r));
   const task=designTask(reply.data??{},modelID(r)),status=task.status?.toLowerCase();
   if(task.id&&task.id!==receipt.id)throw new ChannelError('task_identity_mismatch');
   if(reply.status<200||reply.status>=300)ok(reply);
   if(['failed','fail','cancelled','canceled'].includes(status)){
    if(!design)ok(reply);
    return {state:'failed',errorCode:'original_task_'+status};
   }
   const out=ok(reply);
   if(['processing','pending','queued','running','submitted'].includes(status))return {state:'running'};
   if(!['success','succeed','succeeded','completed'].includes(status))throw new ChannelError('task_state_unknown');
   let outputs;
   if(receipt.kind==='video'&&design)outputs=[media(task.url,'video')];
   else if(receipt.kind==='video'){
    const file=ok(await call('GET','/api/v1/video/minimax/files/'+encodeURIComponent(out.file_id)));
    outputs=[media(file.file?.download_url,'video')];
   }else if(receipt.kind==='image'&&modelID(r)==='midjourney-8.2')outputs=(out.image_urls??(out.image_url?[out.image_url]:[])).map(url=>media(url,'image'));
   else if(receipt.kind==='image')outputs=out.image_url?[media(out.image_url,'image')]:(out.images??out.data??[]).map(x=>media(typeof x==='string'?x:x.url,'image'));
   else outputs=[media(out.audio_url??out.trial_audio_url??out.trial_audio,'audio')];
   if(receipt.kind==='voice'){
    if(!out.voice_id)throw new ChannelError('voice_id_unconfirmed');
    outputs[0].voice={provider:'minimax',id:out.voice_id,kind:'design',channel:'subscription',account:identity,compatibleModels:['speech-2.8-hd-auto']};
   }
   return {state:'done',media:outputs,metadata:{model:modelID(r),endpoint:receipt.endpoint??subscriptionPath(receipt.kind,modelID(r)),taskId:receipt.id}};
  }
 };
}
