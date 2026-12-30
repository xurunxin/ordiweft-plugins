import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const defaultApiConcurrency=64;
const validConcurrency=value=>Number.isSafeInteger(value)&&value>=1&&value<=64;
const validConnection=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validCurrency=value=>value==='JIMENG_CREDIT'||value==='MINIMAX_CREDIT';
const maskHint=value=>{
 const tail=typeof value==='string'&&value.length>1?value.slice(1).match(/[A-Za-z0-9_-]{1,6}$/)?.[0]:undefined;
 return tail?'…'+tail:undefined;
};

export function subscriptionConnection(id,account,space){
 if(!validConnection(id))return undefined;
 return {id,accountHint:maskHint(account),spaceHint:maskHint(space)};
}

export function applySubscriptionGrant(req, channel, request, route){
 const id=req.headers['x-ordiweft-subscription-connection'];
 if(id===undefined)return request;
 if(!validConnection(id)||channel.subscriptionConnection()?.id!==id)return null;
 const selected=request?.channel??'auto';
 if(selected!=='auto'&&selected!==route)return null;
 return {...request,channel:route};
}

export function applyChannelAccount(req, channel, request, subscriptionRoute){
 const grant=req.headers['x-ordiweft-api-connection'];
 // A receipt-bound operation must not override a host grant by replaying
 // a parent from another route in this channel's shared journal.
 if(request?.sourceJob&&req.headers['x-ordiweft-gateway-admission']===undefined&&(grant!==undefined||req.headers['x-ordiweft-subscription-connection']!==undefined)){
  const route=grant===undefined?subscriptionRoute:'api';
  if(channel.records?.get(request.sourceJob)?.route!==route)return null;
  if(route==='subscription'&&request.model==='MiniMax-H3-Regeneration')return null;
 }
 if(grant===undefined)return applySubscriptionGrant(req,channel,request,subscriptionRoute);
 if(typeof grant!=='string'||req.headers['x-ordiweft-subscription-connection']!==undefined)return null;
 const api=channel.drivers.api;
 const purpose=api?.accountPurpose?.(request);
 const identity=api?.accountConnections?.find(entry=>entry.purpose===purpose)?.id;
 const route=request?.channel??'auto';
 if(!validConnection(identity)||grant!==purpose+':'+identity||route!=='auto'&&route!=='api')return null;
 return {...request,channel:'api'};
}

// Resolve the grant before checking the route. Never let a draft or an
// unpinned auto request choose a different account during a probe.
export function validGatewayProbe(req,channel,request){
 return req.headers['x-ordiweft-gateway-admission']==='1'&&req.url==='/v1/quotes'&&
  [channel.subscriptionRoute,'api'].includes(request.channel)&&
  typeof request.jobId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(request.jobId)&&
  validConnection(request.actor)&&typeof request.model==='string'&&request.model.length>0&&
  !request.sourceJob&&!request.originalDraft&&!request.finalNode&&!request.regeneration;
}

export function tighterCapacity(account,model){
 return model.limit-model.active<account.limit-account.active?model:account;
}

export async function gatewayQuote(channel,request){
 const route=request.channel,admission={state:'unknown'};
 const unknown={supported:true,route,known:false,observedAt:Date.now()};
 let quote=unknown;
 try{
  const result=await channel.quote(request,admission);
  if(result.route!==route)admission.state='unavailable';
  else if(result.known===true&&Number.isFinite(result.amount)&&result.amount>=0&&result.expiresAt>Date.now()){
   // The host measures the 60s maximum from observedAt, even when two
   // adjacent clock reads in a price adapter straddle a millisecond.
   quote={...result,expiresAt:Math.min(result.expiresAt,result.observedAt+60000)};
  }
 }catch(error){
  // Provider errors may contain account information. Return only a bounded
  // admission decision. An observation failure is never evidence of low funds.
  const code=error?.code;
  if(code==='cli_credits')admission.state='balance';
  else if(['subscription_login_expired','cli_account_changed','cli_watermark_changed','model_unsupported'].includes(code))admission.state='unavailable';
  else admission.state='unknown';
 }
 if(admission.state==='unknown'||admission.state==='unavailable')return {...quote,gatewayAdmission:{state:admission.state}};
 const account=route==='api'?channel.apiCapacity(request):
  {active:channel.subscriptionActive(),limit:channel.subscriptionSettings.get().concurrency};
 const capacity=admission.capacity?tighterCapacity(account,admission.capacity):account;
 const retryAt=route==='api'?channel.drivers.api?.retryAt?.(request):undefined;
 const cooling=retryAt>Date.now();
 let state=admission.state;
 if(state==='ready'&&(capacity.active>=capacity.limit||cooling))state='capacity';
 return {...quote,gatewayAdmission:{state,...capacity,...cooling?{retryAt}:{}}};
}

export class SubscriptionBalances {
 constructor(root){
  this.root=root;this.pending=new Map();
 }
 async observe(current,currency,expected){
  const driver=current(),id=driver?.balanceConnection?.id;
  if(expected!==undefined&&(!validConnection(expected)||id!==expected))throw Error('subscription_connection_changed');
  if(typeof driver?.balance!=='function'||!validCurrency(currency))throw Error('subscription_balance_unavailable');
  if(!validConnection(id)){
   const credits=await driver.balance();
   if(!Number.isFinite(credits)||credits<0)throw Error('subscription_balance_unavailable');
   return {credits,currency,observedAt:Date.now()};
  }
  const key=currency+'-'+id;
  let pending=this.pending.get(key);
  if(!pending){
   pending=this.read(driver,currency,id,key);
   this.pending.set(key,pending);
  }
  try{
   const result=await pending;
   if(current()?.balanceConnection?.id!==id)throw Error('subscription_connection_changed');
   return result;
  }finally{
   if(this.pending.get(key)===pending)this.pending.delete(key);
  }
 }
 async read(driver,currency,id,key){
  const file=path.join(this.root,'balance-'+key+'.json');
  let credits;
  try{credits=await driver.balance();}catch{/* Source failure permits the last observation for this login only. */}
  if(Number.isFinite(credits)&&credits>=0){
   const value={credits,currency,observedAt:Date.now(),connectionId:id};
   const temporary=file+'.'+randomUUID()+'.tmp';
   try{
    const handle=await fs.open(temporary,'wx',0o600);
    try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}
    await fs.rename(temporary,file);
   }catch{await fs.unlink(temporary).catch(()=>{});}
   return value;
  }
  try{
   const metadata=await fs.lstat(file);
   if(!metadata.isFile()||metadata.isSymbolicLink()||metadata.size>512)throw Error('invalid_balance_observation');
   const value=JSON.parse(await fs.readFile(file,'utf8'));
   if(value.connectionId!==id||value.currency!==currency||!Number.isFinite(value.credits)||value.credits<0||
      !Number.isSafeInteger(value.observedAt)||value.observedAt<=0)throw Error('invalid_balance_observation');
   return {credits:value.credits,currency,observedAt:value.observedAt,connectionId:id,stale:true};
  }catch{throw Error('subscription_balance_unavailable');}
 }
}

function validate(v){if(!v||v.version!==1||!Number.isSafeInteger(v.revision)||v.revision<1||!validConcurrency(v.concurrency)||v.apiConcurrency!==undefined&&!validConcurrency(v.apiConcurrency)||v.autoApiFallback!==undefined&&typeof v.autoApiFallback!=='boolean'||v.released!==undefined&&(!Array.isArray(v.released)||v.released.length>1024||v.released.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))))throw Error('invalid_subscription_settings');return v;}
export class SubscriptionSettings {
 static async open(root,concurrency=3,autoApiFallback=false,provider){
  const file=path.join(root,'subscription-settings.json');let value;
  try{if(!(await fs.lstat(file)).isFile()||(await fs.lstat(file)).isSymbolicLink())throw Error('unsafe_subscription_settings');value=validate(JSON.parse(await fs.readFile(file,'utf8')));}catch(e){if(e.code!=='ENOENT')throw e;value=validate({version:1,revision:1,concurrency});}
  if(provider&&value.autoApiFallback)throw Error('invalid_subscription_settings');
  const settings=new SubscriptionSettings(file,{...value,apiConcurrency:value.apiConcurrency??defaultApiConcurrency,autoApiFallback:value.autoApiFallback??autoApiFallback});
  settings.provider=provider;
  return settings;
 }
 constructor(file,value){this.file=file;this.value=value;this.serial=Promise.resolve();}
 get(){
  const {released,...value}=this.value;
  if(this.provider){
   delete value.autoApiFallback;
   if(this.provider.route==='api')delete value.concurrency;
   else delete value.apiConcurrency;
  }
  return value;
 }
 released(id){return this.value.released?.includes(id)??false;}
 async update(input,releaseID){
  const previous=this.serial;let release;this.serial=new Promise(resolve=>{release=resolve;});await previous;
  try{
   if(!input||Object.keys(input).some(key=>!['revision','concurrency','apiConcurrency','autoApiFallback'].includes(key))||input.revision!==this.value.revision)throw Error('subscription_settings_conflict');
   if(this.provider&&Object.hasOwn(input,'autoApiFallback'))throw Error('invalid_subscription_settings');
   if(this.provider&&this.provider.route!=='api'&&Object.hasOwn(input,'apiConcurrency'))throw Error('invalid_subscription_settings');
   if(this.provider?.route==='api'){
    if(!Object.hasOwn(input,'apiConcurrency')||Object.hasOwn(input,'concurrency'))throw Error('invalid_subscription_settings');
   }else if(!releaseID&&!Object.hasOwn(input,'concurrency'))throw Error('invalid_subscription_settings');
   if(Object.hasOwn(input,'apiConcurrency')&&!validConcurrency(input.apiConcurrency))throw Error('invalid_subscription_settings');
   if(Object.hasOwn(input,'autoApiFallback')&&typeof input.autoApiFallback!=='boolean')throw Error('invalid_subscription_settings');
   const value=validate({...this.value,revision:this.value.revision+1,concurrency:input.concurrency??this.value.concurrency,apiConcurrency:input.apiConcurrency??this.value.apiConcurrency,autoApiFallback:input.autoApiFallback??this.value.autoApiFallback});
   if(releaseID)value.released=[...new Set([...(value.released??[]),releaseID])];validate(value);
   const temporary=this.file+'.'+randomUUID()+'.tmp';
   const file=await fs.open(temporary,'wx',0o600);try{await file.writeFile(JSON.stringify(value));await file.sync();}finally{await file.close();}
   await fs.rename(temporary,this.file);this.value=value;return this.get();
  }finally{release();}
 }
}

// An expired local observation is not proof of provider termination or billing.
// It only stops reserving an execution lane; the original task remains readable.
export function occupiesSubscriptionSlot(record,pending,now=Date.now()){
 if(pending.has(record.id))return true;
 if(!['dispatching','running'].includes(record.state))return false;
 const observed=typeof record.observedAt==='string'?Date.parse(record.observedAt):record.observedAt;
 return Number.isFinite(observed)&&now-observed<90000;
}

export function activeChannelSlots(records,route,pending,isReleased=()=>false){
 let count=0;
 for(const record of records){
  if(record.route===route&&!isReleased(record.id)&&occupiesSubscriptionSlot(record,pending))count++;
 }
 return count;
}

export async function serveSubscriptionSettings(req,res,channel){
 const release=/^\/v1\/slots\/([A-Za-z0-9_-]{1,128})\/release$/.exec(req.url??'');
 const balance=req.url==='/v1/subscription-balance'&&req.method==='GET';
 if(!(balance||req.url==='/v1/settings'&&['GET','PUT'].includes(req.method)||release&&req.method==='POST'))return false;
 const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 if(balance){
  try{
   const value=await channel.subscriptionBalance(req.headers['x-ordiweft-subscription-connection']);
   send(200,{version:1,...value});
  }catch(error){
   const changed=error.message==='subscription_connection_changed';
   send(changed?409:503,{errorCode:changed?'subscription_connection_changed':'subscription_balance_unavailable'});
  }
  return true;
 }
 try{
  if(req.method==='PUT'||release){
   let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>1024)throw Error('invalid_subscription_settings');chunks.push(chunk);}
   const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(release){
    const record=channel.records.get(release[1]);
    if(!record||record.route!==channel.subscriptionRoute)throw Error('subscription_slot_not_found');
    if(channel.pending.has(record.id))throw Error('subscription_slot_executing');
    if(Object.keys(input).some(key=>key!=='revision'))throw Error('invalid_subscription_settings');
   }
   await channel.subscriptionSettings.update(input,release?.[1]);
  }
  const records=[...channel.records.values()].filter(r=>r.route===channel.subscriptionRoute&&!['done','failed','rejected'].includes(r.state));
  const slots=records.map(r=>({id:r.id,model:r.request.model,state:r.state,occupied:!channel.subscriptionSettings.released(r.id)&&occupiesSubscriptionSlot(r,channel.pending),executing:channel.pending.has(r.id),released:channel.subscriptionSettings.released(r.id)})).sort((a,b)=>Number(b.occupied)-Number(a.occupied)||a.id.localeCompare(b.id)).slice(0,100);
  send(200,{...channel.subscriptionSettings.get(),active:channel.subscriptionActive(),apiActive:channel.apiActive(),uncertain:records.filter(r=>r.state==='unknown').length,slots,subscriptionConnection:channel.subscriptionConnection()});
 }catch(e){const code=['subscription_settings_conflict','subscription_slot_executing','subscription_slot_not_found'].includes(e.message)?e.message:'invalid_subscription_settings';send(code==='subscription_slot_not_found'?404:code==='invalid_subscription_settings'?400:409,{errorCode:code});}
 return true;
}
