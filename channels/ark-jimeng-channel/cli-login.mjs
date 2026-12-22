import {ChannelError} from './channel.mjs';

// Safe, browser-facing projection of a device authorization flow. The device
// code and the CLI's nextCommand/hint are completion secrets and never leave
// the channel process.
const isoToMs=value=>{
 if(typeof value!=='string')return undefined;
 const ms=Date.parse(value);
 return Number.isFinite(ms)&&ms>0?ms:undefined;
};
const safeVerificationUrl=value=>{
 if(typeof value!=='string'||value.length>2048)return undefined;
 try{
  const url=new URL(value);
  return url.protocol==='https:'&&!url.username&&!url.password?url.href:undefined;
 }catch{return undefined;}
};
const cleanChallenge=(raw,now)=>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return undefined;
 const deviceCode=typeof raw.deviceCode==='string'&&/^[A-Za-z0-9_-]{16,256}$/.test(raw.deviceCode)?raw.deviceCode:undefined;
 const userCode=typeof raw.userCode==='string'&&/^[A-Za-z0-9_-]{4,128}$/.test(raw.userCode)?raw.userCode:undefined;
 const verificationUrl=safeVerificationUrl(raw.verificationUriComplete)??safeVerificationUrl(raw.verificationUri);
 const expiresAt=isoToMs(raw.expiresAt);
 const pollSeconds=Number.isInteger(raw.pollSeconds)&&raw.pollSeconds>=1&&raw.pollSeconds<=60?raw.pollSeconds:3;
 if(!deviceCode||!userCode||!verificationUrl||!expiresAt||expiresAt<=now)return undefined;
 return {deviceCode,userCode,verificationUrl,expiresAt,pollSeconds};
};
const authDetail=response=>response?.error?.details?.auth;
const internalCode=error=>error instanceof ChannelError&&/^cli_[a-z_]+$/.test(error.code)?error.code:'cli_unavailable';
const hasResumeCommand=response=>typeof response?.nextCommand==='string'&&response.nextCommand.includes('--wait')&&response.nextCommand.includes('--device-code');

export class JimengLogin{
 constructor({command,reconnect,now=()=>Date.now(),wait}){
  if(typeof command!=='function'||typeof reconnect!=='function')throw new ChannelError('invalid_login_configuration');
  this.command=command;this.reconnect=reconnect;this.now=now;this.wait=wait;
  this.serial=Promise.resolve();
  this.challenge=undefined;this.waiting=false;this.connected=false;this.lastError=undefined;
  this.closed=false;this.waitGeneration=0;this.abortController=undefined;
 }
 async locked(work){const prior=this.serial;let done;this.serial=new Promise(resolve=>{done=resolve;});await prior;try{return await work();}finally{done();}}
 view(status,extra={}){
  const value={version:1,status,loggedIn:status==='logged_in'};
  if(status==='logged_in'&&Number.isFinite(extra.expiresAt))value.expiresAt=extra.expiresAt;
  if(extra.errorCode)value.errorCode=extra.errorCode;
  return value;
 }
 pendingView(){
  const c=this.challenge;
  return {version:1,status:'authorization_required',loggedIn:false,verificationUrl:c.verificationUrl,userCode:c.userCode,pollSeconds:c.pollSeconds,expiresAt:c.expiresAt};
 }
 clearWait(){
  this.waiting=false;this.waitGeneration++;
  if(this.abortController){const controller=this.abortController;this.abortController=undefined;controller.abort();}
 }
 expireWait(){this.clearWait();this.challenge=undefined;this.lastError='authorization_expired';}
 async reconnectDriver(force=false){
  if(this.connected&&!force)return undefined;
  try{await this.reconnect();this.connected=true;return undefined;}
  catch(error){this.connected=false;return this.view('failed',{errorCode:internalCode(error)});}
 }
 defaultWait(challenge){
  const controller=new AbortController();this.abortController=controller;
  const remaining=Math.max(5,Math.min(610,Math.ceil((challenge.expiresAt-this.now())/1000)+5));
  const wait=(this.wait??(c=>this.command(['login','--wait','--device-code',c.deviceCode,'--timeout',remaining+'s'],{withTeam:false,timeoutMS:(remaining+20)*1000,signal:controller.signal})));
  return Promise.resolve().then(()=>wait(challenge)).finally(()=>{if(this.abortController===controller)this.abortController=undefined;});
 }
 beginWait(challenge){
  this.waiting=true;
  const token=++this.waitGeneration;
  this.defaultWait(challenge).then(response=>this.finishWait(token,challenge,response)).catch(()=>this.finishWait(token,challenge,undefined));
 }
 async finishWait(token,challenge,response){
  if(token!==this.waitGeneration||this.closed)return;
  this.waiting=false;
  if(!response){
   if(this.now()>=challenge.expiresAt)this.expireWait();
   return;
  }
  const data=response.data;
  if(response.status==='success'&&['logged_in','reused'].includes(data?.status)&&data?.state?.loggedIn===true){
   this.challenge=undefined;this.lastError=undefined;
   await this.reconnectDriver(true);
   return;
  }
  const auth=authDetail(response),code=auth?.code;
  if(code===40014||this.now()>=challenge.expiresAt)this.expireWait();
  else if(code===40011)this.lastError='authorization_wait_timeout';
  else {this.challenge=undefined;this.lastError=response?.error?.code==='AUTH_FAILED'?'authorization_failed':'login_wait_unavailable';}
 }
 async fromStatusResponse(response){
  if(!response||typeof response!=='object')return this.view('failed',{errorCode:'login_status_unavailable'});
  if(response.status==='logged_in'&&response.logged_in===true){
   const expiresAt=isoToMs(response.expires_at);
   const failure=await this.reconnectDriver(false);
   if(failure)return failure;
   this.clearWait();this.challenge=undefined;this.lastError=undefined;
   return this.view('logged_in',{expiresAt});
  }
  if(response.status==='authorization_required'){
   const challenge=cleanChallenge(response.challenge,this.now());
   if(!challenge)return this.view('failed',{errorCode:'authorization_expired'});
   this.challenge=challenge;
   if(!this.waiting&&hasResumeCommand(response))this.beginWait(challenge);
   return this.pendingView();
  }
  this.challenge=undefined;this.waiting=false;this.connected=false;
  if(this.lastError)return this.view('failed',{errorCode:this.lastError});
  return this.view('logged_out');
 }
 async status(){
  return this.locked(async()=>{
   if(this.closed)return this.view('failed',{errorCode:'login_unavailable'});
   if(this.waiting&&this.challenge){
    if(this.now()<this.challenge.expiresAt)return this.pendingView();
    this.expireWait();
   }
   let response;
   try{response=await this.command(['status'],{withTeam:false});}
   catch{return this.view('failed',{errorCode:'login_status_unavailable'});}
   return this.fromStatusResponse(response);
  });
 }
 async start({restart=false}={}){
  return this.locked(async()=>{
   if(this.closed)return this.view('failed',{errorCode:'login_unavailable'});
   if(this.waiting&&this.challenge){
    if(this.now()<this.challenge.expiresAt&&restart!==true)return this.pendingView();
    if(this.now()>=this.challenge.expiresAt)this.expireWait();
   }
   let response;
   try{response=await this.command(['login','--non-interactive',...(restart===true?['--restart']:[])],{withTeam:false,timeoutMS:30000});}
   catch(error){return this.view('failed',{errorCode:error?.code==='cli_command_timeout'?'authorization_start_timeout':'login_start_unavailable'});}
   const data=response?.data;
   if(response?.status==='success'&&['logged_in','reused'].includes(data?.status)&&data?.state?.loggedIn===true){
    const expiresAt=isoToMs(data.state.expiresAt);
    const failure=await this.reconnectDriver(true);
    if(failure)return failure;
    this.clearWait();this.challenge=undefined;this.lastError=undefined;
    return this.view('logged_in',{expiresAt});
   }
   if(response?.status==='success'&&data?.status==='authorization_required'){
    const challenge=cleanChallenge(data.challenge,this.now());
    if(!challenge){
     if(this.waiting&&this.challenge)return this.pendingView();
     if(data.waitActive===true)return this.view('authorization_required',{errorCode:'authorization_wait_in_progress'});
     return this.view('failed',{errorCode:'authorization_unavailable'});
    }
    if(!this.waiting||!this.challenge||this.challenge.deviceCode!==challenge.deviceCode){
     this.clearWait();this.challenge=challenge;this.lastError=undefined;this.beginWait(challenge);
    }
    return this.pendingView();
   }
   const code=authDetail(response)?.code;
   if(code===40014){this.clearWait();this.challenge=undefined;return this.view('failed',{errorCode:'authorization_expired'});}
   return this.view('failed',{errorCode:code===40011?'authorization_wait_timeout':response?.error?.code==='AUTH_FAILED'?'authorization_failed':'login_start_unavailable'});
  });
 }
 close(){
  if(this.closed)return;
  this.closed=true;this.clearWait();this.challenge=undefined;
 }
}
