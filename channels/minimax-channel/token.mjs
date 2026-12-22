const DESIGN_ORIGIN='https://design.minimax.cn';
const RENEWAL_ORIGIN='https://hailuoai.com';
export const SUBSCRIPTION_RENEWAL_THRESHOLD_MS=7*24*60*60*1000;

export function decodeSubscriptionToken(token){
 if(typeof token!=='string')return null;
 const parts=token.split('.');
 if(parts.length!==3||parts.some(part=>!part))return null;
 try{
  const payload=JSON.parse(Buffer.from(parts[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'));
  return payload&&typeof payload==='object'&&!Array.isArray(payload)?payload:null;
 }catch{return null;}
}
export function subscriptionTokenExpiry(token){
 const payload=decodeSubscriptionToken(token);
 return Number.isFinite(payload?.exp)?payload.exp*1000:0;
}
export function subscriptionAccountID(token){
 const payload=decodeSubscriptionToken(token);
 return typeof payload?.user?.id==='string'?payload.user.id:'';
}
function normalizeVersion(value){
 const match=/^(\d+\.\d+\.\d+)/.exec(String(value??'').trim());
 return match?match[1]:String(value??'').trim();
}
// Mirrors MiniMax Design 4.0.24 AUTH_RENEW_TOKEN: POST /v1/api/user/renewal
// with the desktop common query parameters and the current token in the token header.
export async function renewSubscriptionToken(token,{appVersion='4.0.24',fetcher=fetch,now=Date.now,timeoutMs=15000}={}){
 const payload=decodeSubscriptionToken(token);
 if(!payload)return {token:null,error:'subscription_renewal_invalid_token'};
 const query=new URLSearchParams({device_platform:'desktop',app_id:'3001',version_code:normalizeVersion(appVersion),unix:String(now())});
 const deviceID=typeof payload.user?.deviceID==='string'?payload.user.deviceID:'';
 if(deviceID)query.set('device_id',deviceID);
 let response;
 try{
  response=await fetcher(RENEWAL_ORIGIN+'/v1/api/user/renewal?'+query,{method:'POST',headers:{'Content-Type':'application/json',token},signal:AbortSignal.timeout(timeoutMs)});
 }catch{return {token:null,error:'subscription_renewal_unavailable'};}
 if(response.status===401||response.status===403)return {token:null,error:'subscription_renewal_rejected'};
 if(!response.ok)return {token:null,error:'subscription_renewal_unavailable'};
 let value;try{value=await response.json();}catch{return {token:null,error:'subscription_renewal_unavailable'};}
 if(value?.statusInfo?.code!==0)return {token:null,error:'subscription_renewal_rejected'};
 const next=value?.data?.token;
 if(typeof next!=='string'||next.split('.').length!==3||next.split('.').some(part=>!part))return {token:null,error:'subscription_renewal_unavailable'};
 const nextPayload=decodeSubscriptionToken(next);
 const oldExpiry=subscriptionTokenExpiry(token),nextExpiry=subscriptionTokenExpiry(next);
 if(!nextPayload||!(nextExpiry>oldExpiry))return {token:null,error:'subscription_renewal_not_newer'};
 if(payload.user?.id&&nextPayload.user?.id&&payload.user.id!==nextPayload.user.id)return {token:null,error:'subscription_renewal_account_changed'};
 return {token:next,error:null};
}
// Read-only check used before adopting a manually supplied token.
export async function verifySubscriptionCredential(token,{clientVersion='4.0.24',fetcher=fetch,timeoutMs=15000}={}){
 try{
  const response=await fetcher(DESIGN_ORIGIN+'/api/v1/credit/balance?version_code='+encodeURIComponent(clientVersion),{headers:{'Content-Type':'application/json',token,Authorization:'Bearer '+token},signal:AbortSignal.timeout(timeoutMs)});
  if(response.status===401||response.status===403)return {ok:false,error:'subscription_credential_rejected'};
  if(!response.ok)return {ok:false,error:'subscription_credential_unverified'};
  const value=await response.json().catch(()=>null);
  const total=value?.total_credit;
  const credits=typeof total==='number'&&Number.isFinite(total)?total:typeof total==='string'&&/^\d+$/.test(total)?Number(total):undefined;
  return credits===undefined?{ok:false,error:'subscription_credential_unverified'}:{ok:true,credits};
 }catch{return {ok:false,error:'subscription_credential_unverified'};}
}
