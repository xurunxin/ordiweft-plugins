import https from 'node:https';
import {Readable} from 'node:stream';
import {subscriptionConnection} from '../subscription-settings.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ChannelError,canonical} from './channel.mjs';
import {checkedRefusal,localQuota,unambiguousDocument} from '../gateway-rejection.mjs';
import {quoteArkBody} from './ark-pricing.mjs';
import {verifyCLIInstallation} from './cli-installation.mjs';
import {runCLICommand} from './cli-command.mjs';
import {normalizeHappyWan,frameRateFailure} from './happywan-video.mjs';
import {happyWanModel,klingPreviewModel,cliOnlyVideo,seedAudio15Model} from './contract.mjs';
import {buildSeedAudio15Body,seedAudio15Result} from './seed-audio-15.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const arkOrigin='https://ark.cn-beijing.volces.com/api/v3';
function portraitFailure(error){return error?.code==='InputImageSensitiveContentDetected'&&typeof error.message==='string'&&/real.?person|real.?people|real.?human|human.?face|真人人脸|真人肖像|真人人像/i.test(error.message);}
const cliModels={
 [happyWanModel]:'happywan',
 [seedAudio15Model]:'seedaudio_1.5',
 'doubao-seedance-2-6-261215':'Seedance_2.6','doubao-seedance-2-6-flash':'Seedance_2.6_flash',
 'doubao-seedance-2-5-260628':'Seedance_2.5','doubao-seedance-2-5-flash-261115':'Seedance_2.5_flash',
 'doubao-seedance-2-0-260128':'seedance2.0_vision',
 'doubao-seedance-2-0-fast-260128':'seedance2.0_fast_vision','doubao-seedance-2-0-mini-260615':'Seedance_2.0_mini',
 'doubao-seedream-5-5-261028':'seedream_5.5','doubao-seedream-5-0-pro-260628':'seedream_5.0_pro',
 'doubao-seedream-5-0-flash-260915':'seedream_5.0_flash','doubao-seedream-5-0-260128':'seedream_5.0',
 'doubao-seedream-4-5-251128':'seedream_4.5','doubao-seedream-4-0-250828':'seedream_4'
};
function audio15(r){return r.model===seedAudio15Model;}
function audioOptions(r){
 const p=r.parameters??{},mode=p.input_mode??'text';
 if(r.sourceJob||!['text','image_reference','audio_reference','video_reference','audiovisual_reference','separate','dubbing'].includes(mode)||
    (mode==='separate'?![1,6].includes(r.count??1):(r.count??1)!==1)||
    p.watermark===true||['speech_rate','loudness_rate','pitch_rate'].some(key=>(p[key]??0)!==0))return null;
 const rawSpeaker=p.speaker_references??'';
 if(typeof rawSpeaker!=='string')return null;
 const speaker=rawSpeaker.trim(),format=p.output_format??'wav',rate=p.sample_rate??44100;
 if(speaker&&(!/^speaker:\/\/[A-Za-z0-9_-]{1,128}$/.test(speaker)||mode!=='audio_reference'&&mode!=='audiovisual_reference')||
    !['wav','mp3'].includes(format)||![8000,16000,24000,32000,44100,48000].includes(rate)||
    (mode==='dubbing'?!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(p.target_language??''):p.target_language!==undefined))return null;
 const parameters={task_type:mode==='dubbing'||mode==='separate'?mode:'reference',output_format:format,sample_rate:String(rate)};
 if(mode==='dubbing')parameters.target_language=p.target_language;
 return {parameters,speaker:speaker.slice('speaker://'.length)};
}
function audioTrackName(item,index){
 const label={speaker:'人声',sfx:'音效',bgm:'背景音乐',composite:'复合轨'}[item.type];
 const name=typeof (item.description??item.name)==='string'?(item.description??item.name).replace(/[\p{Cc}\u2028\u2029]/gu,' ').trim():'';
 return [...(index+1+'. '+(label??'分轨')+(name?' · '+name:''))].slice(0,62).join('').trim();
}
function video(r){return cliOnlyVideo(r.model)||r.model.includes('seedance');}
function media(data,kind){return (data??[]).map(x=>({kind,url:x?.url??x?.video_url??x?.image_url})).filter(x=>typeof x.url==='string'&&x.url.startsWith('https://'));}
// Only trusted profiles select the paid model, resolution and expiry policy.
const draftProfiles=new Map([
 ['doubao-seedance-2-5-260628',{model:'Seedance_2.5_draft',expiresAt:created=>created+7*86400000,legacy:true}],
 [klingPreviewModel,{model:'kling_4.5_preview_draft',resolution:'1080p',expiresAt:(_,sample)=>sample.draft_expires_at_ms}]
]);
function cliModel(r){
 if(r.sourceJob||r.parameters?.draft===true)return draftProfiles.get(r.model)?.model;
 return r.model===klingPreviewModel?klingPreviewModel:cliModels[r.model];
}
function promotion(r){
 const profile=draftProfiles.get(r.model),s=r.originalDraft;
 if(!profile||!s||s.model!==undefined&&s.model!==r.model||s.route!==undefined&&s.route!=='cli')return;
 if(!profile.legacy&&(s.model!==r.model||s.route!=='cli'||s.providerModel!==profile.model))return;
 return profile;
}
function finalResolution(r){
 const profile=promotion(r);
 if(!profile)throw new ChannelError('draft_source_unavailable');
 return profile.resolution?['--resolution',profile.resolution]:[];
}
function inputs(r){return r.inputs??{image:[],video:[],audio:[]};}
// generate-video takes ordered media flags and does not declare named aliases.
function cliVideoPrompt(r){
 const media=inputs(r);
 const labels={图片:'Image',视频:'Video',音频:'Audio'};
 return r.prompt.replace(/\{\{(Image|Video|Audio) ([1-9]\d*)\}\}|@(Image|Video|Audio)([1-9]\d*)\b|@?(图片|视频|音频)([1-9]\d*)(?![\dA-Za-z]|秒|分钟|帧|毫秒|张|个)/g,(_,tokenKind,tokenIndex,english,englishIndex,label,labelIndex)=>{
  const kind=tokenKind??english??labels[label],index=tokenIndex??englishIndex??labelIndex;
  if(Number(index)>(media[kind.toLowerCase()]??[]).length)throw new ChannelError('cli_prompt_reference_unbound');
  return kind+' '+index;
 });
}
// These CLI paths only handle still images. The model can declare the image
// limit without declaring an aggregate cross-modality limit.
function imageReferenceLimit(spec){
 const {image,total}=spec.references??{};
 if(!Number.isSafeInteger(image)||image<0||total!==undefined&&(!Number.isSafeInteger(total)||total<0))throw new ChannelError('cli_model_reference_limits_invalid');
 return Math.min(image,total??image);
}
function cliRejectionCode(out,receipt){
 if(out?.status!=='error'||out.error?.submitted!==false)return;
 if(out.error.code==='DEPENDENCY_MISSING'){
  // Only the local bootstrap failure has this shape. Never infer a refusal
  // from stderr, a timeout, or an error accompanying a task or usage record.
  const only=(obj,keys)=>obj!=null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));
  if(out.error.retryable!==false||out.error.message!=='Node.js executable not found in PATH'||
     !only(out,['status','error','context','data'])||!only(out.error,['code','message','retryable','submitted','hint','details'])||
     (out.data!=null&&!only(out.data,[]))||(out.error.details!=null&&!only(out.error.details,[]))||
     !only(out.context,['command','invocation_id','projectId','teamId'])||!['generate-image','generate-video','generate-audio'].includes(out.context.command)||
     !only(receipt,['createdAt','teamId','submission','threadId','runId','projectId','nodeId'])||
     [receipt.threadId,receipt.runId,receipt.projectId,receipt.nodeId].some(v=>v!=null))return;
  return 'cli_dependency_missing';
 }
 if(out.error.code==='SUBMIT_REJECTED'&&out.data?.submissionRejected===true&&out.data.submissionStatus==='rejected')return 'cli_submission_rejected';
 if(out.error.code!=='INVALID_ARGUMENT'||receipt.runId||receipt.threadId)return;
 if(out.data!=null&&(typeof out.data!=='object'||Array.isArray(out.data)||Object.keys(out.data).length!==0))return;
 const {referenceNames,unbound}=out.error.details??{};
 if(Array.isArray(referenceNames)&&referenceNames.every(x=>typeof x==='string')&&
    Array.isArray(unbound)&&unbound.length>0&&unbound.every(x=>typeof x==='string'&&x.trim()))return 'cli_prompt_reference_unbound';
}
function imageParameters(parameters={}){
 const p={...parameters};
 for(const [alias,name]of [['resolution','size'],['ratio','aspect_ratio']]){
  if(p[alias]===undefined)continue;
  if(p[name]!==undefined&&p[name]!==p[alias])throw new ChannelError('image_parameter_conflict');
  p[name]=p[alias];delete p[alias];
 }
 for(const key of ['output_format','background'])if(p[key]==='auto')delete p[key];
 return p;
}
function cliImageOptions(r){
 let p;try{p=imageParameters(r.parameters)}catch{return null}
 for(const key of ['layer_decomposition','web_search'])if(p[key]===false)delete p[key];
 if(p.sequential_image_generation==='disabled')delete p.sequential_image_generation;
 if(Object.keys(p).some(k=>!['size','aspect_ratio','watermark'].includes(k)))return null;
 const resolution=p.size??'2K',ratio=p.aspect_ratio??'adaptive';
 if(typeof resolution!=='string'||typeof ratio!=='string'||resolution==='custom')return null;
 return {resolution,ratio:ratio==='adaptive'?undefined:ratio};
}
function imageSize(model,p){
 if(p.layer_decomposition===true)return p.layer_size;
 const size=p.size??'2K',ratio=p.aspect_ratio??'adaptive';if(size!=='custom'&&ratio==='adaptive')return size;
 let w,h;if(size==='custom'){w=p.width;h=p.height;}else{const [a,b]=ratio.split(':').map(Number),pixels={'1K':1048576,'1.5K':2359296,'2K':4194304,'3K':9437184,'4K':16777216}[size];w=Math.floor(Math.sqrt(pixels*a/b)/16)*16;h=Math.floor(pixels/w/16)*16;}
 const modern=/5-5-|5-0-(pro|flash)/.test(model),minimum=modern||model.includes('4-0-')?921600:3686400,maximum=modern?4624220:16777216;
 if(!Number.isFinite(w)||!Number.isFinite(h)||w*h<minimum||w*h>maximum||w/h<1/16||w/h>16)throw new ChannelError('image_size_invalid');return w+'x'+h;
}
export function buildArkBody(r){
 if(cliOnlyVideo(r.model))throw new ChannelError('api_model_unconfigured');
 const parameters=video(r)?r.parameters??{}:imageParameters(r.parameters);
 const p={...parameters};for(const key of ['input_mode','channel','aspect_ratio','width','height','web_search','layer_size'])delete p[key];
 if(r.sourceJob) {
   if(!r.originalDraft?.ticket)throw new ChannelError('draft_source_unavailable');
   return {model:r.model,content:[{type:'draft_task',draft_task:{id:r.originalDraft.ticket}}],resolution:'1080p',output_format:'mp4',...(p.watermark!==undefined?{watermark:p.watermark}:{})};
 }
 if(!video(r)) {
   const body={model:r.model,...p,size:imageSize(r.model,parameters),response_format:'url',stream:false};
   if(r.prompt?.trim())body.prompt=r.prompt;
   if(r.parameters?.web_search===true)body.tools=[{type:'web_search'}];
   const images=inputs(r).image??[];if(images.length)body.image=images;
   if((inputs(r).video??[]).length||(inputs(r).audio??[]).length)throw new ChannelError('image_input_invalid');
   return body;
 }
 const content=r.prompt?[{type:'text',text:r.prompt}]:[];
 for(const kind of ['image','video','audio'])for(const [index,original]of (inputs(r)[kind]??[]).entries()){
   const url=kind==='video'?(inputs(r).videoURLs?.[index]||original):original;
   if(kind==='video'&&!url.startsWith('https://'))throw new ChannelError('public_video_reference_required');
   let role='reference_'+kind;
   if(kind==='image'&&['first_frame','first_last_frame'].includes(r.parameters?.input_mode))role=index===0?'first_frame':'last_frame';
   content.push({type:kind+'_url',role,[kind+'_url']:{url}});
 }
 if(p.draft===true)p.resolution='480p';
 if(r.model.startsWith('doubao-seedance-2-5-')){
   const mode=r.parameters?.input_mode;
   if(mode==='edit'||mode==='extend')p.omni_reference_task_type=mode;
   else if(mode?.startsWith('reference'))p.omni_reference_task_type='reference';
 }
 return {model:r.model,content,...p,output_format:'mp4'};
}
const arkRejectionCodes={
 'InputImageSensitiveContentDetected.PrivacyInformation':'ark_input_privacy_rejected',
 ModelNotOpen:'ark_model_access_denied',
 ModelIDAccessDisabled:'ark_model_access_denied',
 'InvalidEndpointOrModel.NotFound':'ark_model_unavailable',
 InvalidParameter:'ark_invalid_parameters',
 MissingParameter:'ark_invalid_parameters',
 AuthenticationError:'ark_authentication_failed',
 AccountOverdueError:'ark_payment_required',
};
function audioDurationRejection(error){
 const message=error?.message;
 return error?.code==='InvalidParameter'&&typeof message==='string'&&
  /(?:\baudio(?:_url)?\b|参考音频|音频)/i.test(message)&&/(?:\bduration\b|时长)/i.test(message)&&
  /(?:\btoo (?:long|short)\b|\bexceed(?:s|ed)?\b|\b(?:must|should) be (?:between|within|at (?:least|most))\b|\bout of range\b|超出|不得超过|过长|过短|时长.{0,12}范围)/i.test(message);
}
// Unexpected fields can carry an accepted task, an output, or a conflicting
// request ID. Such responses cannot establish either kind of rejection.
function plainArkFailure(body,requestId){
 const detail=body?.error;
 return !!detail&&typeof detail==='object'&&!Array.isArray(detail)&&
  Object.keys(body).every(k=>['error','data','request_id','requestId'].includes(k))&&
  (body.data==null||Array.isArray(body.data)&&body.data.length===0)&&
  Object.keys(detail).every(k=>['code','message','type','param','request_id','requestId'].includes(k)&&
    (detail[k]==null||typeof detail[k]==='string'))&&
  [body.request_id,body.requestId,detail.request_id,detail.requestId].every(id=>id==null||id===requestId);
}
async function jsonResponse(response){
 const chunks=[];let size=0;const reader=response.body?.getReader();
 if(!reader)throw new ChannelError('provider_response_unknown');
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2<<20){await reader.cancel();throw new ChannelError('provider_response_oversize')}chunks.push(value)}}finally{reader.releaseLock()}
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))}catch{throw new ChannelError('provider_response_unknown')}
 let data;try{data=JSON.parse(text)}catch{throw new ChannelError('provider_response_unknown')}
 if(!response.ok){
  const error=new ChannelError(portraitFailure(data?.error)?'portrait_input_restricted':'provider_http_'+response.status);
  error.plainFailure=plainArkFailure(data,response.headers.get('x-request-id'))&&unambiguousDocument(text,data,response.headers);
  error.providerType=data?.error?.type;
  error.diagnostic={httpStatus:response.status};
  if(response.status===400&&audioDurationRejection(data?.error))error.diagnostic.reason='audio_duration';
  for(const [key,value] of [['providerCode',data?.error?.code],['requestId',response.headers.get('x-request-id')]])if(typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(value))error.diagnostic[key]=value;
  throw error;
 }
 return data;
}
// Node 24 fetch has a separate 300s headers deadline. Keep one absolute
// deadline through body consumption for the synchronous audio POST.
// No redirects, pooled socket reuse or retries.
function synchronousAudioPost(url,{headers,body,signal}){
 return new Promise((resolve,reject)=>{
  const req=https.request(url,{method:'POST',agent:false,signal,
   headers:{...headers,'Content-Length':Buffer.byteLength(body)}},res=>{
   resolve({ok:res.statusCode>=200&&res.statusCode<300,status:res.statusCode,
    headers:{get:name=>res.headers[name]},body:Readable.toWeb(res)});
  });
  req.once('error',reject);
  req.end(body);
 });
}

export function arkDriver(key,models,{fetcher}={}){
 const identity=sha('ark-key:'+key);
 return {
  identity,
  accountConnections:key?[{purpose:'ark-api',id:identity}]:[],
  accountPurpose:()=> 'ark-api',
  supports(r,{explain=false}={}){
   const unavailable=!key?'api_credentials_unconfigured':
    cliOnlyVideo(r.model)||!models.includes(r.model)?'api_model_unconfigured':
    (inputs(r).video??[]).some((x,i)=>!(inputs(r).videoURLs?.[i]||x).startsWith('https://'))?'api_video_url_unavailable':null;
   if(unavailable&&explain)throw new ChannelError(unavailable);
   return !unavailable;
  },
  validate(r){ return r.model===seedAudio15Model?buildSeedAudio15Body(r):buildArkBody(r); },
  async quote(r){
   if(r.model===seedAudio15Model||!await this.supports(r)||r.sourceJob||(r.count??1)!==1)return {known:false};
   return quoteArkBody(buildArkBody(r));
  },
  async call(method,route,body){
   const syncAudio=method==='POST'&&route==='/contents/generations';
   const transport=fetcher??(syncAudio?synchronousAudioPost:fetch);
   const timeoutMS=syncAudio?600000:method==='POST'&&route==='/contents/generations/tasks'?240000:120000;
   const response=await transport(arkOrigin+route,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeoutMS)});
   if(!syncAudio)return jsonResponse(response);
   // A partial/invalid response may still carry a trace ID. It is not a task ticket.
   const requestId=response.headers.get('x-request-id');
   try{return await jsonResponse(response);}
   catch(error){
    if(error instanceof ChannelError&&/^[A-Za-z0-9_.:-]{1,128}$/.test(requestId??'')){
     error.diagnostic={...error.diagnostic,requestId};
    }
    throw error;
   }
  },
  async submit(r){
   const body=this.validate(r);
   const audio15=r.model===seedAudio15Model;
   let out;
   try{out=await this.call('POST',audio15?'/contents/generations':video(r)?'/contents/generations/tasks':'/images/generations',body);}
   catch(error){
    const {httpStatus,providerCode,requestId,reason}=error.diagnostic??{};
    // A withheld synchronous output is a terminal observation, not a
    // refusal to accept the request. Never imply anything about billing.
    if(!audio15&&!video(r)&&httpStatus===400&&providerCode==='OutputImageSensitiveContentDetected'&&
       requestId&&error.plainFailure===true){
      return {receipt:{httpStatus,providerCode,requestId},observation:{state:'failed',errorCode:'output_moderation_blocked'}};
    }
    const errorCode=reason==='audio_duration'&&video(r)&&inputs(r).audio?.length
     ? 'ark_audio_duration_invalid'
     : Object.hasOwn(arkRejectionCodes,providerCode)?arkRejectionCodes[providerCode]:undefined;
    if(!errorCode||!error.plainFailure||httpStatus<400||httpStatus>=500||httpStatus===408||errorCode==='ark_input_privacy_rejected'&&httpStatus!==400)throw error;
    const overdue=providerCode==='AccountOverdueError';
    if(overdue&&(![400,402,403].includes(httpStatus)||error.providerType&&error.providerType!==providerCode))throw error;
    const result={receipt:{httpStatus,providerCode,requestId},submission:'not_submitted',errorCode};
    return overdue
      ?checkedRefusal('volcengine-ark',result):result;
   }
   if(audio15)return seedAudio15Result(out,r);
   if(video(r)){if(!/^[A-Za-z0-9_-]{1,128}$/.test(out.id??''))throw new ChannelError('task_id_unconfirmed');return {receipt:{id:out.id,createdAt:Date.now()}};}
   const result=media(out.data,'image');if(!result.length)throw new ChannelError('media_unconfirmed');
   const metadata={};if(r.parameters?.layer_decomposition===true)metadata.layers=out.data.map(({z_index,name,description,bounding_box,text_recognition})=>({z_index,name,description,bounding_box,text_recognition}));
   return {receipt:{imageResponse:sha(canonical(out))},observation:{state:'done',media:result,metadata}};
  },
  async observe(receipt,r){
   if(!receipt.id)throw new ChannelError('task_id_unconfirmed');
   const out=await this.call('GET','/contents/generations/tasks/'+receipt.id);
   if(out.id!==receipt.id)throw new ChannelError('task_identity_mismatch');
   if(out.status==='succeeded'){
    const result={state:'done',media:media([out.content],'video')};
    const tokens=out.usage?.completion_tokens;
    if(Number.isSafeInteger(tokens)&&tokens>0)result.metadata={usage:{completion_tokens:tokens}};
    if(r.parameters?.draft===true){
     const created=Number(out.created_at)*1000;
     if(!Number.isFinite(created)||created<1)throw new ChannelError('draft_creation_time_unconfirmed');
     const days=created>=Date.parse('2026-10-28T10:00:00+08:00')?14:7;
     result.draft={ticket:receipt.id,createdAt:created,expiresAt:created+days*86400000,model:r.model,route:'api'};
    }return result;
   }
   if(['failed','cancelled','canceled','expired'].includes(out.status))return {state:'failed',errorCode:portraitFailure(out.error)?'portrait_input_restricted':'original_provider_'+out.status};
   if(['queued','running'].includes(out.status))return {state:'running'};
   return {state:'unknown',errorCode:'provider_state_unknown'};
  }
 };
}
export function parseCLIResponse(out){
 // A valid original receipt can arrive before the wrapper exits.
 try{return JSON.parse(out.stdout.replace(/^\uFEFF/,''));}
 catch{throw new ChannelError(out.timedOut?'cli_command_timeout':'cli_response_unknown');}
}

export function openCLI({executable,digest,runtimeDigests={},teamId='0',stateRoot,isolatedProfile}){
 if(!path.isAbsolute(executable)||!/^[a-f0-9]{64}$/.test(digest)||!/^[0-9]+$/.test(teamId))throw new ChannelError('invalid_cli_binding');
 const env={};for(const key of ['PATH','Path','SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','HOME','APPDATA','LOCALAPPDATA'])if(process.env[key])env[key]=process.env[key];env.METRICS_LOG_LEVEL='none';
 if(isolatedProfile){
  const {home,roaming,local,tmp}=isolatedProfile;
  Object.assign(env,{HOME:home,USERPROFILE:home,APPDATA:roaming,LOCALAPPDATA:local,TEMP:tmp,TMP:tmp,TMPDIR:tmp,
   XDG_CONFIG_HOME:roaming,XDG_DATA_HOME:local});
 }
 async function command(args,options={}){
  const {timeoutMS,withTeam=true,signal}=options;
  await verifyCLIInstallation(executable,digest,runtimeDigests);
  let out;
  const limit=timeoutMS??(['generate-video','generate-audio'].includes(args[0])?240000:undefined);
  try{out=await runCLICommand(executable,[...args,...(withTeam&&args[0]!=='watermark'?['--team-id',teamId]:[]),'-j'],{env,cwd:stateRoot,...(signal?{signal}:{})},limit);}
  catch(error){out={stdout:error.stdout??'',stderr:''};}
  return parseCLIResponse(out);
 }
 return {command,env};
}

export async function cliDriver(options){
 const {teamId,stateRoot}=options;
 const {command}=openCLI(options);
 const account=await command(['account','get']);
 if(account.status!=='success'||typeof account.data?.sec_uid!=='string')throw new ChannelError('cli_account_unavailable');
 const identity=sha(canonical({account:account.data.sec_uid,teamId}));
 const watermark=await command(['watermark']);
 if(watermark.status!=='success'||typeof watermark.data?.enabled!=='boolean')throw new ChannelError('cli_watermark_unconfirmed');
 async function verifyAccount(){
  const current=await command(['account','get']);
  if(current.status!=='success'||typeof current.data?.sec_uid!=='string')throw new ChannelError('cli_account_unavailable');
  if(sha(canonical({account:current.data.sec_uid,teamId}))!==identity)throw new ChannelError('cli_account_changed');
 }
 return cliProtocol({command,verifyAccount,identity,accountID:account.data.sec_uid,watermark:watermark.data.enabled,teamId,stateRoot});
}

// The command transport owns binary/account verification; this adapter owns
// the official CLI's task, node and resource contracts.
export function cliProtocol({normalizeVideo=normalizeHappyWan,command,verifyAccount,identity,accountID,watermark,teamId,stateRoot}){
 const priced=item=>Number.isFinite(item?.estimatedCredits)&&item.estimatedCredits>=0&&['available','reference'].includes(item.priceStatus);
 async function verifyWatermark(){const current=await command(['watermark']);if(current.status!=='success'||current.data?.enabled!==watermark)throw new ChannelError('cli_watermark_changed');}
 async function readBalance(){
  const wallet=await command(['credit','get']);await verifyAccount();
  const w=wallet.data;
  return wallet.status==='success'&&w?.team_id===teamId&&w.unit==='credit'&&Number.isFinite(w.balance)&&w.balance>=0?w.balance:null;
 }
 async function affordability(response,price){
  const data=response?.data;
  if(response?.context?.teamId!==teamId||!data||data.team_id!==undefined&&data.team_id!==teamId||!priced(price))return {known:false};
  // Model-only estimates carry no wallet balance. Their affordable flag is
  // not evidence about the authenticated space's available credits.
  if(data.balance!==undefined&&(!Number.isFinite(data.balance)||data.balance<0||typeof data.affordable!=='boolean'||data.affordable!==(data.balance>=price.estimatedCredits)))return {known:false};
  const balance=await readBalance();
  if(balance===null)return {known:false};
  return {known:true,affordable:balance>=price.estimatedCredits,estimatedCredits:price.estimatedCredits,availableCredits:balance,priceStatus:price.priceStatus,priceSource:'credit.estimate',balanceSource:'credit.get',teamId,observedAt:new Date().toISOString()};
 }
 function assertAudioQuote(r,options){
  const q=r.cliQuote;
  if(!q||!Number.isFinite(q.expiresAt)||Date.now()>=q.expiresAt||
     canonical(q.binding)!==canonical(quoteBinding(r,options))||
     (q.arkTariffFallback===true?q.known!==false||!(q.availableCredits>0):q.known!==true||q.affordable!==true))
   throw new ChannelError('cli_audio_quote_changed');
 }
 async function node(projectId,nodeId){
  const out=await command(['node','get','--project-id',projectId,'--node-id',nodeId]);
  if(out.status!=='success'||out.data?.nodeId!==nodeId)throw new ChannelError('cli_node_unconfirmed');
  return out.data;
 }
 async function finalReady(r){
  assertDraftDeadline(r);
  if(!r.finalNode?.projectId||!r.finalNode?.nodeId)throw new ChannelError('final_node_unconfirmed');
  const fresh=await node(r.finalNode.projectId,r.finalNode.nodeId);
  if(!fresh.config||fresh.state?.runId||sha(canonical(fresh.config))!==r.finalNode.configDigest)throw new ChannelError('cli_final_node_changed');
  if(promotion(r)?.resolution&&fresh.model!==cliModel(r))throw new ChannelError('cli_final_node_changed');
  if(fresh.config.generation?.draftTaskId!==r.originalDraft?.ticket)throw new ChannelError('cli_final_node_source_unconfirmed');
 }
 function assertDraftDeadline(r){
  if(!Number.isFinite(r.originalDraft?.expiresAt)||Date.now()>=r.originalDraft.expiresAt)throw new ChannelError('cli_original_draft_expired');
 }
 async function describeModel(model){
  await verifyAccount();
  return command(['model','describe','--model-id',model]);
 }
 function modelUnavailable(response,model){
  return response?.status==='error'&&response.context?.teamId===teamId&&response.data==null&&
    response.error?.code==='INVALID_ARGUMENT'&&response.error.retryable===false&&
    response.error.message===`unknown or disabled model "${model}"; use model list`;
 }
 // Resolve the provider key in the authenticated space. A matching version
 // number alone cannot distinguish Preview from other Kling variants.
 async function klingOptions(r,unsupported){
  const p=r.parameters??{},media=inputs(r);
  if(r.sourceJob||(p.input_mode!==undefined&&p.input_mode!=='text')||['image','video','audio'].some(k=>media[k]?.length)||
     Object.keys(p).some(k=>!['input_mode','duration','ratio','resolution','watermark','draft'].includes(k)))
   return unsupported('cli_video_mode_unsupported');
  if(p.draft!==undefined&&typeof p.draft!=='boolean')return unsupported('cli_video_mode_unsupported');
  const {duration=5,ratio='16:9'}=p;
  const resolution=p.draft===true?'480p':p.resolution??'1080p';
  if(p.resolution!==undefined&&!['480p','1080p'].includes(p.resolution))return unsupported('cli_video_resolution_unsupported');
  await verifyAccount();
  const list=await command(['model','list','--type','video','--full']);
  if(list.status!=='success'||list.context?.teamId!==teamId||list.data?.team_id!==teamId||!Array.isArray(list.data?.models))
   throw new ChannelError('cli_capabilities_unknown');
  const providerModel=resolution==='480p'?draftProfiles.get(r.model).model:'kling_4.5_preview';
  const matches=list.data.models.filter(m=>m.modelId===providerModel);
  if(matches.length!==1||matches[0].key!==providerModel||matches[0].kind!=='video'||
     matches[0].scene!=='web_novel_canvas')return unsupported('cli_model_unavailable');
  const out=await describeModel(providerModel),s=out.data,d=s?.durations;
  if(modelUnavailable(out,providerModel))return unsupported('cli_model_unavailable');
  if(out.status!=='success'||out.context?.teamId!==teamId||s?.team_id!==teamId||s.modelId!==providerModel||
     s.type!=='video'||s.scene!=='web_novel_canvas')throw new ChannelError('cli_model_description_mismatch');
  if(!Array.isArray(s.resolutions)||!s.resolutions.includes(resolution))return unsupported('cli_video_resolution_unsupported');
  if(!['16:9','9:16','1:1','21:9'].includes(ratio)||!Array.isArray(s.ratios)||!s.ratios.includes(ratio))return unsupported('cli_video_ratio_unsupported');
  if(![duration,d?.min,d?.max,d?.step].every(Number.isSafeInteger)||d.min<1||d.step<1||
     duration<Math.max(3,d.min)||duration>Math.min(45,d.max)||(duration-d.min)%d.step)return unsupported('cli_video_duration_unsupported');
  if(typeof r.prompt!=='string'||!r.prompt.trim()||[...r.prompt].length>Math.min(11000,s.maxPromptLength??11000))return unsupported('cli_video_mode_unsupported');
  return {providerModel,duration,ratio,resolution};
 }
 async function videoOptions(r,unsupported=()=>null){
  if(r.model===klingPreviewModel)return klingOptions(r,unsupported);
  const p=r.parameters??{},model=cliModel(r);
  if(!model)return null;
  const mode=p.input_mode;
  if(model.startsWith('Seedance_2.6')&&(p.draft||[...(r.prompt??'')].length>15000))return unsupported('cli_video_mode_unsupported');
  if(Object.keys(p).some(k=>!['duration','ratio','resolution','draft','seed','input_mode','watermark'].includes(k))||mode&&!['text','reference','reference_image','edit','extend'].includes(mode))return unsupported('cli_video_mode_unsupported');
  const {image=[],video=[],audio=[],videoDurationMs}=inputs(r);
  if((mode==='edit'||mode==='extend')&&!video.length||mode==='text'&&(image.length||video.length||audio.length)||
     mode==='reference_image'&&(video.length||audio.length))return unsupported('cli_video_mode_unsupported');
  if(audio.length&&!image.length&&!video.length&&r.model.startsWith('doubao-seedance-2-0-'))return unsupported('cli_video_mode_unsupported');
  if(video.length&&(!Array.isArray(videoDurationMs)||videoDurationMs.length!==video.length||
     videoDurationMs.some(ms=>!Number.isSafeInteger(ms)||ms<=0)))return unsupported('cli_video_mode_unsupported');
  const out=await describeModel(model),s=out.data,d=s?.durations;
  if(modelUnavailable(out,model))return unsupported('cli_model_unavailable');
  if(out.status!=='success')throw new ChannelError('cli_model_description_unavailable');
  if(s?.modelId!==model||s.type!=='video'||s.team_id!==teamId)throw new ChannelError('cli_model_description_mismatch');
  if(!d||!['min','max','step','default'].every(k=>Number.isSafeInteger(d[k]))||d.min<1||d.max<d.min||d.step<1||d.default<d.min||d.default>d.max||(d.default-d.min)%d.step!==0)throw new ChannelError('cli_model_duration_limits_invalid');
  if(!Array.isArray(s.ratios)||!s.ratios.every(x=>typeof x==='string')||typeof s.ratioOptional!=='boolean')throw new ChannelError('cli_model_ratio_limits_invalid');
  const imageLimit=imageReferenceLimit(s);
  const duration=p.duration??d.default,ratio=p.ratio??'adaptive';
  if(mode==='edit'?duration!==-1:!Number.isSafeInteger(duration)||duration<d.min||duration>d.max||(duration-d.min)%d.step!==0)return unsupported('cli_video_duration_unsupported');
  if(image.length>imageLimit)return unsupported('cli_video_image_limit_exceeded');
  for(const [kind,count] of [['video',video.length],['audio',audio.length]]){
   if(count&&(!Number.isSafeInteger(s.references[kind])||s.references[kind]<0))throw new ChannelError('cli_model_reference_limits_invalid');
   if(count>s.references[kind])return unsupported('cli_video_mode_unsupported');
  }
  if(s.references.total!==undefined&&image.length+video.length+audio.length>s.references.total)return unsupported('cli_video_mode_unsupported');
  if(ratio==='adaptive'?!s.ratioOptional:!s.ratios.includes(ratio))return unsupported('cli_video_ratio_unsupported');
  if(mode==='edit'&&ratio!=='adaptive')return unsupported('cli_video_ratio_unsupported');
  const taskType=mode==='edit'||mode==='extend'?mode:mode?.startsWith('reference')||video.length||audio.length?'reference':undefined;
  const options={duration,...(ratio==='adaptive'?{}:{ratio}),...(p.seed===undefined?{}:{seed:p.seed}),...(taskType?{taskType}:{})};
  if(video.length){
   options.references=video.length;
   options.referenceSeconds=videoDurationMs.reduce((sum,ms)=>sum+ms,0)/1000;
   options.sourceSeconds=Math.max(...videoDurationMs)/1000;
  }
  if(p.draft===true)return {...options,draft:true};
  if(!Array.isArray(s.resolutions)||!s.resolutions.every(x=>typeof x==='string')||!s.resolutions.includes(s.defaultResolution))throw new ChannelError('cli_model_resolution_limits_invalid');
  const resolution=p.resolution??s.defaultResolution;
  return s.resolutions.includes(resolution)?{...options,resolution}:unsupported('cli_video_resolution_unsupported');
 }
 function quoteBinding(r,options){return {model:options?.providerModel??cliModel(r),account:identity,teamId,...(r.sourceJob?{sourceJob:r.sourceJob,ticket:r.originalDraft?.ticket,finalNode:r.finalNode}: {options})};}
 function assertVideoQuote(r,options){
  if(r.sourceJob)assertDraftDeadline(r);
  if(r.cliQuote?.known!==true||r.cliQuote.affordable!==true||!Number.isFinite(r.cliQuote.expiresAt)||Date.now()>=r.cliQuote.expiresAt||canonical(r.cliQuote.binding)!==canonical(quoteBinding(r,options)))throw new ChannelError('cli_video_quote_changed');
 }
 async function quotedVideoOptions(r){
  const options=r.sourceJob?undefined:await videoOptions(r);
  if(!r.sourceJob&&!options)throw new ChannelError('cli_video_parameters_unavailable');
  assertVideoQuote(r,options);
  return options;
 }
 return {
  identity,balance:readBalance,balanceConnection:subscriptionConnection(identity,accountID,teamId),
  async prepareResource({bytes,mime,digest}){
   await verifyAccount();const ext={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','image/gif':'.gif'}[mime];if(!ext)throw new ChannelError('input_type_unavailable');
   const file=path.join(stateRoot,'resource-'+digest+ext);
   try{await fs.writeFile(file,bytes,{flag:'wx',mode:0o600})}catch(error){if(error.code!=='EEXIST'||sha(await fs.readFile(file))!==digest)throw new ChannelError('cli_resource_unconfirmed')}
   const response=await command(['resource','upload','--file',file,'--wait','0']);
   if(response.status!=='success')throw new ChannelError('cli_resource_unconfirmed');return response.data;
  },
  async resourceState(assetId){
   await verifyAccount();const response=await command(['resource','get','--asset-id',assetId]);
   if(response.status!=='success'||response.data?.assetId!==assetId)throw new ChannelError('cli_resource_unconfirmed');return response.data;
  },
  async supports(r,{explain=false}={}){
   const unsupported=code=>{if(explain)throw new ChannelError(code);return false;};
   const model=cliModel(r);
   if(!model)return unsupported('cli_model_unavailable');
   if(audio15(r)){
    const options=audioOptions(r);if(!options)return unsupported('cli_audio_mode_unsupported');
    const response=await describeModel(model),spec=response.data;
    if(modelUnavailable(response,model))return unsupported('cli_model_unavailable');
    if(response.status!=='success'||spec?.modelId!==model||spec.type!=='audio'||spec.team_id!==teamId)throw new ChannelError('cli_capabilities_unknown');
    return spec.taskTypes?.some(task=>task.value===options.parameters.task_type)===true||unsupported('cli_audio_mode_unsupported');
   }
   if((r.count??1)!==1)return unsupported('cli_count_unsupported');
   if(r.parameters?.watermark!==undefined&&r.parameters.watermark!==watermark)return unsupported('cli_watermark_unsupported');
   if(r.sourceJob)return !!promotion(r)&&r.originalDraft?.model===r.model&&r.originalDraft?.route==='cli';
   if(video(r))return !!await videoOptions(r,unsupported);
   if((inputs(r).video??[]).length||(inputs(r).audio??[]).length)return unsupported('cli_video_mode_unsupported');
   const options=cliImageOptions(r);if(!options)return false;
   const response=await describeModel(model),spec=response.data;
   if(modelUnavailable(response,model))return unsupported('cli_model_unavailable');
   if(response.status!=='success'||spec?.modelId!==model||spec.type!=='image'||spec.team_id!==teamId||!Array.isArray(spec.resolutions)||!Array.isArray(spec.ratios))throw new ChannelError('cli_capabilities_unknown');
   return spec.resolutions.includes(options.resolution)&&(options.ratio?spec.ratios.includes(options.ratio):spec.ratioOptional===true)&&(inputs(r).image??[]).length<=imageReferenceLimit(spec);
  },
  async validate(r){
   if(audio15(r)){
    const options=audioOptions(r);
    if(!options||typeof r.prompt!=='string'||[...r.prompt].length>10000)throw new ChannelError('cli_audio_mode_unsupported');
    const dubbing=options.parameters.task_type==='dubbing';
    buildSeedAudio15Body({...r,channel:'api',...(dubbing?{prompt:''}:{})});
    assertAudioQuote(r,options);
   }
   if(r.sourceJob&&!promotion(r))throw new ChannelError('cli_video_mode_unsupported');
   if(r.sourceJob)await finalReady(r);
   if(video(r))await quotedVideoOptions(r);
  },
  async quote(r){
   if(!audio15(r))await verifyWatermark();
   if(r.sourceJob&&!promotion(r))return {known:false};
   await verifyAccount();const args=['credit','estimate','--model',cliModel(r)];
   if(audio15(r)){
    const options=audioOptions(r);if(!options)return {known:false};
    args.push('--type','audio','--param','task_type='+options.parameters.task_type,'--count','1');
    const expiresAt=Date.now()+60000;
    const out=await command(args),data=out.data;
    if(out.status!=='success'||out.context?.teamId!==teamId||data?.team_id!==teamId||data.modelId!==cliModel(r))return {known:false};
    const binding=quoteBinding(r,options);
    if(priced(data))return {...await affordability(out,data),binding,expiresAt};
    // The CLI explicitly reports this case as unpriceable before output. A
    // request or account failure is never a reason to bypass the quote gate.
    if(data.priceStatus!=='unknown'||data.estimatedCredits!==null||
       data.reason!=='audio output duration and final billing quantity are unknown')return {known:false};
    const availableCredits=await readBalance();
    if(availableCredits===0)throw localQuota(new ChannelError('cli_credits'));
    if(availableCredits===null||Date.now()>=expiresAt)return {known:false};
    return {known:false,arkTariffFallback:true,availableCredits,binding,expiresAt};
   }
   // Final quotes must use the original successful Draft node. Model-only
   // sample pricing is not proof of the cost/affordability of finalization.
   if(r.sourceJob){
    const source=r.originalDraft;
    if(!source?.projectId||!source?.nodeId||!source?.ticket||!source?.runId)return {known:false};
    assertDraftDeadline(r);
    const original=await node(source.projectId,source.nodeId);
    const profile=promotion(r);
    if(profile.resolution&&original.model!==profile.model)throw new ChannelError('cli_original_draft_changed');
    if(original.state?.runId!==source.runId||source.threadId&&original.state?.threadId!==source.threadId)throw new ChannelError('cli_original_draft_changed');
    const finalized=await command(['node','finalize','--project-id',source.projectId,'--node-id',source.nodeId,...finalResolution(r)]);
    const rows=Array.isArray(finalized.data)?finalized.data:finalized.data?.items;
    if(finalized.status!=='success'||rows?.length!==1||typeof rows[0].nodeId!=='string')return {known:false};
    const finalNode={projectId:source.projectId,nodeId:rows[0].nodeId};
    const fresh=await node(finalNode.projectId,finalNode.nodeId);
    if(!fresh.config||fresh.state?.runId)throw new ChannelError('cli_final_node_already_submitted');
    if(profile.resolution&&(fresh.model!==profile.model||fresh.config.generation?.resolution!==profile.resolution))throw new ChannelError('cli_final_node_changed');
    if(fresh.config.generation?.draftTaskId!==source.ticket)throw new ChannelError('cli_final_node_source_unconfirmed');
    finalNode.configDigest=sha(canonical(fresh.config));
    if(rows[0].created!==true&&!(r.previousFinalNodes??[]).some(x=>x.projectId===finalNode.projectId&&x.nodeId===finalNode.nodeId&&x.configDigest===finalNode.configDigest))throw new ChannelError('cli_final_node_origin_unconfirmed');
    const expiresAt=Math.min(Date.now()+60000,source.expiresAt);
    const quote=await command(['credit','estimate','--project-id',finalNode.projectId,'--node-id',finalNode.nodeId]);
    const data=quote.data;
    const item=data?.items?.[0];
    if(!profile.legacy&&(quote.context?.teamId!==teamId||data?.team_id!==teamId||item?.priceStatus!=='available'))return {known:false,finalNode};
    if(quote.status!=='success'||data?.items?.length!==1||item?.nodeId!==finalNode.nodeId||item.modelId!==cliModel(r)||data.unknownCount!==0)return {known:false,finalNode};
    const priced=await affordability(quote,item);
    if(Date.now()>=expiresAt)return {...priced,known:false,finalNode,binding:quoteBinding({...r,finalNode}),expiresAt};
    await finalReady({...r,finalNode});
    return {...priced,...(Date.now()>=expiresAt?{known:false}:{}),finalNode,binding:quoteBinding({...r,finalNode}),expiresAt};
   }else {
    if(video(r)){
     const options=await videoOptions(r);if(!options)return {known:false};
     if(options.providerModel)args[args.indexOf('--model')+1]=options.providerModel;
     for(const key of ['duration','resolution'])if(options[key]!==undefined)args.push('--'+key,String(options[key]));
     for(const key of ['ratio','taskType'])if(options[key]!==undefined)args.push('--param',key+'='+options[key]);
     if(options.references)args.push('--references',String(options.references),'--reference-seconds',String(options.referenceSeconds),'--param','sourceSeconds='+options.sourceSeconds);
     args.push('--count','1');
     const expiresAt=Date.now()+60000;
     const out=await command(args),data=out.data;
     if(out.status!=='success'||data?.modelId!==(options.providerModel??cliModel(r))||
        options.providerModel&&(data.team_id!==teamId||data.outputSeconds!==options.duration||
         data.billedUnit!=='second'||data.billedAmount!==options.duration||data.priceStatus!=='available')||
        options.references&&data.referenceVideoSeconds!==options.referenceSeconds)return {known:false};
     const priced=await affordability(out,data);
     return {...priced,...(Date.now()>=expiresAt?{known:false}:{}),binding:quoteBinding(r,options),expiresAt};
    }else{
     const options=cliImageOptions(r);if(!options)return {known:false};
     args.push('--resolution',options.resolution);if(options.ratio)args.push('--param','ratio='+options.ratio);
    }
    args.push('--count','1');
   }
   const out=await command(args),d=out.data;
   if(out.status!=='success'||d?.modelId!==undefined&&d.modelId!==cliModel(r))return {known:false};
   return affordability(out,d);
  },
  async submit(r){
   let submissionStarted=false,effectiveVideoOptions,effectiveAudioOptions;
   try {
   await verifyAccount();if(!audio15(r))await verifyWatermark();
   if(r.sourceJob&&!promotion(r))throw new ChannelError('cli_video_mode_unsupported');
   let args=[audio15(r)?'generate-audio':video(r)?'generate-video':'generate-image','--model',cliModel(r),'--wait','0'];
   if(r.sourceJob){
    await finalReady(r);
    await quotedVideoOptions(r);
    if(typeof r.originalDraft?.ticket!=='string'||!r.originalDraft.ticket)throw new ChannelError('draft_source_unavailable');
    // The paid command pins immutable source content. A concurrent editor of
    // the separate quotation node cannot change this generation's parameters.
    args=['generate-video','--model',cliModel(r),'--draft-task-id',r.originalDraft.ticket,...finalResolution(r),'--wait','0'];
   }
   else{
    if(audio15(r)){
     effectiveAudioOptions=audioOptions(r);
     if(!effectiveAudioOptions)throw new ChannelError('cli_audio_mode_unsupported');
     assertAudioQuote(r,effectiveAudioOptions);
     args.push('--no-canvas','--count','1','--parameters',JSON.stringify(effectiveAudioOptions.parameters));
     if(effectiveAudioOptions.speaker)args.push('--speaker',effectiveAudioOptions.speaker);
    }else if(!video(r)){
     const options=cliImageOptions(r);if(!options)throw new ChannelError('cli_image_parameters_unavailable');
     args.push('--generate-image-count','1','--resolution',options.resolution);if(options.ratio)args.push('--ratio',options.ratio);
    }
    args.push('--prompt',video(r)?cliVideoPrompt(r):r.prompt);
    if(video(r)){
     const options=await quotedVideoOptions(r);effectiveVideoOptions=options;
     if(options.providerModel)args[args.indexOf('--model')+1]=options.providerModel;
     for(const key of ['duration','ratio','resolution','seed'])if(options[key]!==undefined)args.push('--'+key,String(options[key]));
     if(options.draft)args.push('--draft');
     if(options.taskType)args.push('--task-type',options.taskType);
    }
    const directory=path.join(stateRoot,'inputs-'+sha(r.jobId));await fs.mkdir(directory,{mode:0o700});
    const media=inputs(r);
    for(const kind of ['image','video','audio'])for(const [i,data]of (audio15(r)&&kind==='video'?media.videoURLs??[]:media[kind]??[]).entries()){
     if(audio15(r)&&typeof data==='string'&&data.startsWith('https://')){
      const url=new URL(data);
      if(url.username||url.password||url.hash)throw new ChannelError('input_invalid');
      args.push('--'+kind,data);continue;
     }
     const match=/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(data);
     if(!match)throw new ChannelError('cli_input_requires_host_bytes');
     const bytes=Buffer.from(match[2],'base64');if(bytes.toString('base64')!==match[2]||bytes.length>64<<20)throw new ChannelError('input_invalid');
     const resource=kind==='image'&&r.cliResourceInputs?.[sha(bytes)];
     if(resource){if(!/^resource:[A-Za-z0-9_-]{1,256}$/.test(resource))throw new ChannelError('cli_resource_unconfirmed');args.push('--image',resource);continue;}
     const ext={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','image/gif':'.gif','video/mp4':'.mp4','video/quicktime':'.mov','audio/wav':'.wav','audio/mpeg':'.mp3'}[match[1]];
     if(!ext)throw new ChannelError('input_type_unavailable');
     const file=path.join(directory,kind+'-'+i+ext);await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});
     const normalize=r.model===happyWanModel&&kind==='video';
     args.push('--'+kind,normalize?await normalizeVideo(file):file);
    }
   }
   if(video(r))assertVideoQuote(r,effectiveVideoOptions);
   if(audio15(r))assertAudioQuote(r,effectiveAudioOptions);
   // After this boundary, even a typed transport error cannot prove no charge.
   submissionStarted=true;
   const out=await command(args),d=out.data;
   const receipt={threadId:d?.thread_id,runId:d?.run_id,projectId:d?.projectId,nodeId:d?.nodeId,teamId,createdAt:Date.now(),submission:out};
   const rejection=cliRejectionCode(out,receipt);
   if(rejection)return {receipt,submission:'not_submitted',errorCode:rejection};
   if(!['success','running'].includes(out.status)||out.error||d?.submissionRejected===true||d?.submissionStatus==='rejected'||!receipt.threadId||!receipt.runId)return {receipt,submission:'unknown',errorCode:'cli_submission_unconfirmed'};
   return {receipt};
   }catch(error){
    if(submissionStarted)throw error;
    const errorCode=error instanceof ChannelError?error.code:'cli_preflight_unavailable';
    return {receipt:{teamId,createdAt:Date.now(),localRejection:{submission:'not_submitted',errorCode}},submission:'not_submitted',errorCode};
   }
  },
  async observe(receipt,r){
   const rejection=cliRejectionCode(receipt.submission,receipt);
   if(rejection)return {state:'rejected',submission:'not_submitted',errorCode:rejection};
   if(!receipt.runId||!receipt.threadId&&(!receipt.projectId||!receipt.nodeId))return {state:'unknown',errorCode:'cli_submission_unconfirmed'};
   await verifyAccount();let threadId=receipt.threadId;
   if(!threadId){
    const original=await node(receipt.projectId,receipt.nodeId);
    if(original.state?.runId!==receipt.runId||typeof original.state?.threadId!=='string'||!original.state.threadId)throw new ChannelError('cli_original_result_unconfirmed');
    threadId=original.state.threadId;
   }
   // node result follows a mutable node. Only query-result can pin both IDs.
   const observed={receiptThreadId:threadId};
   try {
   const out=await command(['query-result','--thread-id',threadId,'--run-id',receipt.runId,'--wait','0',...(audio15(r)||r.model===happyWanModel?['--no-canvas']:[])]);
   if(!['success','running'].includes(out.status)||out.error)return {...observed,state:'unknown',errorCode:'cli_observation_unconfirmed'};
   const d=out.data;
   if(d?.run_id!==undefined&&d.run_id!==receipt.runId||d?.thread_id!==undefined&&d.thread_id!==threadId)return {...observed,state:'unknown',errorCode:'cli_observation_unconfirmed'};
   if(['failed','canceled','cancelled'].includes(d?.status))return {...observed,state:'failed',errorCode:'cli_original_failed',
    metadata:r.model===happyWanModel&&d.status==='failed'?frameRateFailure(d.error_message):undefined};
   if(d?.completed!==true)return {...observed,state:'running'};
   const result=[];
   const outputTypes=audio15(r)?[['audios','audio']]:[['videos','video'],['images','image']];
   for(const [key,kind]of outputTypes)for(const item of d[key]??[]){
    let url=item.download_url??item.url??item[kind+'_url'];
    if(!url){
     if(typeof item.assetId!=='string'||!item.assetId)throw new ChannelError('cli_media_unconfirmed');
     const resource=await command(['resource','get','--asset-id',item.assetId]);
     if(resource.status!=='success'||resource.data?.assetId!==item.assetId||resource.data?.type!==kind)throw new ChannelError('cli_resource_unconfirmed');
     url=resource.data.previewUrl;
    }
    if(typeof url!=='string'||!url.startsWith('https://'))throw new ChannelError('cli_media_unconfirmed');
    result.push({kind,url,...(kind==='audio'&&r.parameters?.input_mode==='separate'?{trackName:audioTrackName(item,result.length)}:{})});
   }
   if(result.length){
    const observation={...observed,state:'done',media:result};
    if(r.parameters?.draft===true){
     const profile=draftProfiles.get(r.model),sample=d.videos?.[0],ticket=sample?.draft_task_id;
     if(!profile||d.videos?.length!==1||result.length!==1)throw new ChannelError('draft_unconfirmed');
     const expiresAt=profile.expiresAt(receipt.createdAt,sample);
     if(!receipt.projectId||!receipt.nodeId||!Number.isSafeInteger(receipt.createdAt)||
        !Number.isSafeInteger(expiresAt)||expiresAt<=receipt.createdAt||typeof ticket!=='string'||!ticket.trim()){
      // Never lose an already-paid preview when a new provider omits a promotion receipt.
      if(!profile.legacy)return {...observation,metadata:{draftPromotion:'unavailable'}};
      throw new ChannelError('draft_unconfirmed');
     }
     observation.draft={ticket,runId:receipt.runId,threadId,createdAt:receipt.createdAt,expiresAt,
      ...(profile.legacy?{}:{providerModel:profile.model}),projectId:receipt.projectId,nodeId:receipt.nodeId,model:r.model,route:'cli'};
    }return observation;
   }
   return {...observed,state:'unknown',errorCode:'cli_media_unconfirmed'};
   } catch { return {...observed,state:'unknown',errorCode:'cli_observation_unconfirmed'}; }
  }
 };
}
