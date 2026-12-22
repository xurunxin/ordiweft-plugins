import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ChannelError} from './contract.mjs';
import {subscriptionAccountID,subscriptionTokenExpiry,renewSubscriptionToken,verifySubscriptionCredential,SUBSCRIPTION_RENEWAL_THRESHOLD_MS} from './token.mjs';

const FILE_POLL_MS=60*1000;
const RENEW_RETRY_MS=15*60*1000;
const DEPENDENCY_TIMEOUT_MS=15000;

// Owns the subscription token file and keeps the in-memory driver credential in
// sync: renews before expiry like MiniMax Design 4.0.24, adopts manual file
// replacements for the same account without restarting, and validates tokens
// supplied from the admin console before persisting them.
export class SubscriptionTokenKeeper{
 constructor({driver,tokenFile,token,appVersion='4.0.24',fetcher=fetch,now=Date.now,logger=console,filePollMs=FILE_POLL_MS,renewRetryMs=RENEW_RETRY_MS,thresholdMs=SUBSCRIPTION_RENEWAL_THRESHOLD_MS,autoRenew=true}){
  this.driver=driver;this.tokenFile=tokenFile??'';this.token=token;this.appVersion=appVersion;this.fetcher=fetcher;this.now=now;this.logger=logger;
  this.filePollMs=filePollMs;this.renewRetryMs=renewRetryMs;this.thresholdMs=thresholdMs;this.autoRenew=autoRenew;
  this.timer=null;this.disposed=false;this.renewing=null;
 }
 log(event,details={}){try{this.logger.error?.(JSON.stringify({event,...details}));}catch{}}
 expiry(){return subscriptionTokenExpiry(this.token);}
 async writeToken(next){
  if(!this.tokenFile)return;
  const temporary=`${this.tokenFile}.${randomUUID()}.tmp`;
  const handle=await fs.open(temporary,'wx',0o600);
  try{await handle.writeFile(next);await handle.sync();}finally{await handle.close();}
  await fs.rename(temporary,this.tokenFile);
 }
 // Validates and adopts a token for the same Design account. Identity stays
 // stable; a different account requires a new connection registration.
 adopt(next,source){
  if(typeof next!=='string'||!next)throw new ChannelError('subscription_credential_invalid');
  if(next===this.token)return false;
  const expiry=subscriptionTokenExpiry(next);
  if(!(expiry>this.now()))throw new ChannelError('subscription_credential_expired');
  const currentAccount=subscriptionAccountID(this.token),nextAccount=subscriptionAccountID(next);
  if(currentAccount&&nextAccount&&currentAccount!==nextAccount)throw new ChannelError('subscription_account_changed');
  this.driver.setSubscriptionCredential(next);
  this.token=next;
  this.log('subscription_token_updated',{source,expiresAt:expiry});
  return true;
 }
 async readFileToken(){
  if(!this.tokenFile)return null;
  try{
   const stat=await fs.lstat(this.tokenFile);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8192)return null;
   return (await fs.readFile(this.tokenFile,'utf8')).trim();
  }catch{return null;}
 }
 async check(){
  if(this.disposed)return;
  let nextDelay=this.filePollMs;
  try{
   const fileToken=await this.readFileToken();
   if(fileToken&&fileToken!==this.token){
    try{this.adopt(fileToken,'file');}
    catch(error){this.log('subscription_token_file_ignored',{error:error.code??'invalid_token'});}
   }
   const expiry=this.expiry(),now=this.now();
   if(this.autoRenew&&expiry>0&&expiry-now<=this.thresholdMs&&!this.renewing){
    this.renewing=this.renew().finally(()=>{this.renewing=null;});
    await this.renewing;
    nextDelay=this.expiry()>this.now()+this.thresholdMs?this.filePollMs:this.renewRetryMs;
   }
  }catch(error){
   this.log('subscription_token_check_failed',{error:error.code??'check_failed'});
   nextDelay=this.renewRetryMs;
  }finally{
   this.schedule(nextDelay);
  }
 }
 async renew(){
  const token=this.token;
  const result=await renewSubscriptionToken(token,{appVersion:this.appVersion,fetcher:this.fetcher,now:this.now,timeoutMs:DEPENDENCY_TIMEOUT_MS});
  if(result.error||!result.token){this.log('subscription_token_renewal_failed',{error:result.error,expiresAt:subscriptionTokenExpiry(token)});return;}
  try{
   if(!this.adopt(result.token,'renewal'))return;
   await this.writeToken(result.token);
   this.log('subscription_token_renewed',{expiresAt:subscriptionTokenExpiry(result.token)});
  }catch(error){this.log('subscription_token_persist_failed',{error:error.code??'persist_failed'});}
 }
 async update(input){
  if(typeof input!=='string')throw new ChannelError('subscription_credential_invalid');
  const token=input.trim();
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw new ChannelError('subscription_credential_invalid');
  const expiry=subscriptionTokenExpiry(token);
  if(!(expiry>this.now()))throw new ChannelError('subscription_credential_expired');
  const currentAccount=subscriptionAccountID(this.token),nextAccount=subscriptionAccountID(token);
  if(currentAccount&&nextAccount&&currentAccount!==nextAccount)throw new ChannelError('subscription_account_changed');
  const verified=await verifySubscriptionCredential(token,{clientVersion:this.appVersion,fetcher:this.fetcher,timeoutMs:DEPENDENCY_TIMEOUT_MS});
  if(!verified.ok)throw new ChannelError(verified.error);
  this.driver.setSubscriptionCredential(token);
  this.token=token;
  await this.writeToken(token);
  this.log('subscription_token_updated',{source:'admin',expiresAt:expiry});
  this.schedule(this.filePollMs);
  return {version:1,connectionId:this.driver.balanceConnection?.id??this.driver.identity??'',expiresAt:expiry,...verified.credits!==undefined?{credits:verified.credits}:{}};
 }
 schedule(delayMs){
  if(this.disposed)return;
  if(this.timer)clearTimeout(this.timer);
  this.timer=setTimeout(()=>{this.timer=null;void this.check();},Math.max(1000,delayMs));
  this.timer.unref?.();
 }
 start(){if(!this.disposed)this.schedule(0);}
 dispose(){this.disposed=true;if(this.timer){clearTimeout(this.timer);this.timer=null;}}
}
