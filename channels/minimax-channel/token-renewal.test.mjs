import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {subscriptionDriver} from './drivers.mjs';
import {decodeSubscriptionToken,subscriptionTokenExpiry,subscriptionAccountID,renewSubscriptionToken,verifySubscriptionCredential,SUBSCRIPTION_RENEWAL_THRESHOLD_MS} from './token.mjs';
import {legacySubscriptionIdentity,stableSubscriptionIdentity,resolveSubscriptionIdentity} from './subscription-identity.mjs';
import {SubscriptionTokenKeeper} from './subscription-token.mjs';
import {Channel} from './channel.mjs';
import {startServer} from './server.mjs';
import {advertisement} from './contract.mjs';

const NOW=Date.parse('2026-12-22T12:00:00Z');
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt=payload=>encode({alg:'HS256',typ:'JWT'})+'.'+encode(payload)+'.'+'s'.repeat(43);
const token=(exp,id='421390953843695624',deviceID='')=>jwt({exp,user:{id,name:'',avatar:'',deviceID,isAnonymous:false}});
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});

test('renewal mirrors the Design desktop protocol and validates the new token',async()=>{
 const old=token(NOW/1000+100,'account-a','device-1'),next=token(NOW/1000+86400*30,'account-a','device-1');
 const calls=[];
 const result=await renewSubscriptionToken(old,{appVersion:'4.0.24',now:()=>NOW,fetcher:async(url,init)=>{
  calls.push({url,init});
  return response({statusInfo:{code:0,message:'ok'},data:{token:next}});
 }});
 assert.equal(result.error,null);assert.equal(result.token,next);
 assert.equal(calls.length,1);
 const url=new URL(calls[0].url);
 assert.equal(url.origin,'https://hailuoai.com');assert.equal(url.pathname,'/v1/api/user/renewal');
 assert.equal(url.searchParams.get('device_platform'),'desktop');assert.equal(url.searchParams.get('app_id'),'3001');
 assert.equal(url.searchParams.get('version_code'),'4.0.24');assert.equal(url.searchParams.get('unix'),String(NOW));
 assert.equal(url.searchParams.get('device_id'),'device-1');
 assert.equal(calls[0].init.method,'POST');assert.equal(calls[0].init.headers.token,old);
});

test('renewal reports rejected, unavailable, stale and switched-account results',async()=>{
 const old=token(NOW/1000+100,'account-a');
 assert.deepEqual(await renewSubscriptionToken(old,{fetcher:async()=>response({statusInfo:{code:1000021}},401)}),{token:null,error:'subscription_renewal_rejected'});
 assert.deepEqual(await renewSubscriptionToken(old,{fetcher:async()=>response({statusInfo:{code:1000021}}) }),{token:null,error:'subscription_renewal_rejected'});
 assert.deepEqual(await renewSubscriptionToken(old,{fetcher:async()=>response({},503)}),{token:null,error:'subscription_renewal_unavailable'});
 const same=token(NOW/1000+100,'account-a');
 assert.deepEqual(await renewSubscriptionToken(old,{fetcher:async()=>response({statusInfo:{code:0},data:{token:same}})}),{token:null,error:'subscription_renewal_not_newer'});
 const other=token(NOW/1000+200,'account-b');
 assert.deepEqual(await renewSubscriptionToken(old,{fetcher:async()=>response({statusInfo:{code:0},data:{token:other}})}),{token:null,error:'subscription_renewal_account_changed'});
});

test('credential verification calls the Design balance endpoint and rejects 401',async()=>{
 const value=token(NOW/1000+86400,'account-a');
 const calls=[];
 const ok=await verifySubscriptionCredential(value,{clientVersion:'4.0.24',fetcher:async(url,init)=>{calls.push({url,init});return response({total_credit:'37172'});}});
 assert.deepEqual(ok,{ok:true,credits:37172});
 assert.equal(new URL(calls[0].url).pathname,'/api/v1/credit/balance');
 assert.equal(new URL(calls[0].url).searchParams.get('version_code'),'4.0.24');
 assert.equal(calls[0].init.headers.token,value);
 assert.deepEqual(await verifySubscriptionCredential(value,{fetcher:async()=>response({},401)}),{ok:false,error:'subscription_credential_rejected'});
 assert.deepEqual(await verifySubscriptionCredential(value,{fetcher:async()=>response({},500)}),{ok:false,error:'subscription_credential_unverified'});
});

test('stable identity preserves the legacy identity across token renewals and changes with the account',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-identity-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const first=token(NOW/1000+100,'account-a'),renewed=token(NOW/1000+86400*30,'account-a'),other=token(NOW/1000+86400*30,'account-b');
 const legacy=legacySubscriptionIdentity({token:first,userID:'user-1',groupID:undefined});
 const stored=await resolveSubscriptionIdentity({root,token:first,userID:'user-1'});
 assert.equal(stored,legacy);
 const saved=JSON.parse(await fs.readFile(path.join(root,'subscription-identity.json'),'utf8'));
 assert.deepEqual(saved,{version:1,userID:'user-1',groupID:null,accountID:'account-a',identity:legacy});
 assert.equal(await resolveSubscriptionIdentity({root,token:renewed,userID:'user-1'}),legacy);
 const changed=await resolveSubscriptionIdentity({root,token:other,userID:'user-1'});
 assert.notEqual(changed,legacy);
 assert.equal(changed,stableSubscriptionIdentity({userID:'user-1',groupID:undefined,accountID:'account-b'}));
 assert.equal(await resolveSubscriptionIdentity({root,token:other,userID:'user-1'}),changed);
});

test('driver updates credentials in place, keeps its identity and guards expiry and accounts',async()=>{
 const old=token(NOW/1000-1,'account-a'),fresh=token(NOW/1000+3600,'account-a'),other=token(NOW/1000+3600,'account-b'),expired=token(NOW/1000-1,'account-a');
 const ident='a'.repeat(64),headers=[],updates=[];
 const driver=subscriptionDriver({token:old,userID:'user',identity:ident,fetcher:async(url,init)=>{headers.push({path:new URL(url).pathname,token:init.headers.token});return response({videoModels:[]});},now:()=>NOW,onCredential:value=>updates.push(value)});
 assert.equal(driver.identity,ident);
 await assert.rejects(driver.checkWanCatalog(),{code:'subscription_login_expired'});
 assert.deepEqual(await driver.submit({jobId:'expired',actor:'a'.repeat(64),model:'MiniMax-H3-auto',prompt:'p',count:1,parameters:{input_mode:'text',resolution:'768P',duration:5,ratio:'16:9'},inputs:{image:[],video:[],audio:[]}}),{submission:'not_submitted',errorCode:'subscription_login_expired',receipt:{kind:'video'}});
 assert.equal(headers.length,0);
 assert.throws(()=>driver.setSubscriptionCredential(other),{code:'subscription_account_changed'});
 assert.throws(()=>driver.setSubscriptionCredential(expired),{code:'subscription_credential_expired'});
 assert.equal(driver.credential,old);
 driver.setSubscriptionCredential(fresh);
 assert.equal(driver.credential,fresh);assert.equal(driver.identity,ident);assert.deepEqual(updates,[fresh]);
 await driver.checkWanCatalog();
 assert.deepEqual(headers,[{path:'/api/v1/models/config',token:fresh}]);
 assert.equal(subscriptionExpiryText(driver.expiresAt),subscriptionExpiryText((NOW/1000+3600)*1000));
});
function subscriptionExpiryText(value){return String(value);}

test('token keeper renews inside the renewal window and persists the new token',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-token-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'design-token.secret');
 const old=token(NOW/1000+SUBSCRIPTION_RENEWAL_THRESHOLD_MS/1000-60,'account-a'),next=token(NOW/1000+86400*30,'account-a');
 await fs.writeFile(file,old);
 const applied=[],logs=[];
 const driver={identity:'b'.repeat(64),balanceConnection:{id:'b'.repeat(64)},setSubscriptionCredential:value=>applied.push(value)};
 const keeper=new SubscriptionTokenKeeper({driver,tokenFile:file,token:old,now:()=>NOW,logger:{error:line=>logs.push(JSON.parse(line))},fetcher:async(url,init)=>{
  assert.equal(new URL(url).pathname,'/v1/api/user/renewal');assert.equal(init.headers.token,old);
  return response({statusInfo:{code:0},data:{token:next}});
 }});
 t.after(()=>keeper.dispose());
 await keeper.check();
 assert.deepEqual(applied,[next]);
 assert.equal((await fs.readFile(file,'utf8')).trim(),next);
 assert.equal(keeper.token,next);
 assert.ok(logs.some(entry=>entry.event==='subscription_token_renewed'));
});

test('token keeper keeps the old token on renewal failure and adopts same-account file edits',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-token-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'design-token.secret');
 const old=token(NOW/1000+SUBSCRIPTION_RENEWAL_THRESHOLD_MS/1000-60,'account-a'),fresh=token(NOW/1000+86400*30,'account-a'),other=token(NOW/1000+86400*30,'account-b');
 await fs.writeFile(file,old);
 const applied=[],logs=[];
 const driver={identity:'b'.repeat(64),balanceConnection:{id:'b'.repeat(64)},setSubscriptionCredential:value=>applied.push(value)};
 const keeper=new SubscriptionTokenKeeper({driver,tokenFile:file,token:old,now:()=>NOW,logger:{error:line=>logs.push(JSON.parse(line))},fetcher:async()=>response({statusInfo:{code:1000021}},401)});
 t.after(()=>keeper.dispose());
 await keeper.check();
 assert.deepEqual(applied,[]);assert.equal(keeper.token,old);
 assert.ok(logs.some(entry=>entry.event==='subscription_token_renewal_failed'&&entry.error==='subscription_renewal_rejected'));
 await fs.writeFile(file,other);
 await keeper.check();
 assert.deepEqual(applied,[]);assert.equal(keeper.token,old);
 assert.ok(logs.some(entry=>entry.event==='subscription_token_file_ignored'&&entry.error==='subscription_account_changed'));
 await fs.writeFile(file,fresh);
 await keeper.check();
 assert.deepEqual(applied,[fresh]);assert.equal(keeper.token,fresh);
});

test('token keeper validates admin supplied credentials before replacing the file',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-token-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'design-token.secret');
 const old=token(NOW/1000+86400,'account-a'),fresh=token(NOW/1000+86400*30,'account-a'),expired=token(NOW/1000-1,'account-a'),other=token(NOW/1000+86400*30,'account-b');
 await fs.writeFile(file,old);
 const applied=[];
 const driver={identity:'c'.repeat(64),balanceConnection:{id:'c'.repeat(64)},setSubscriptionCredential:value=>applied.push(value)};
 const keeper=new SubscriptionTokenKeeper({driver,tokenFile:file,token:old,now:()=>NOW,logger:{error:()=>{}},fetcher:async(url)=>{
  assert.equal(new URL(url).pathname,'/api/v1/credit/balance');return response({total_credit:'37172'});
 }});
 t.after(()=>keeper.dispose());
 await assert.rejects(keeper.update(expired),{code:'subscription_credential_expired'});
 await assert.rejects(keeper.update(other),{code:'subscription_account_changed'});
 await assert.rejects(keeper.update('not-a-token'),{code:'subscription_credential_invalid'});
 const result=await keeper.update(fresh);
 assert.deepEqual(result,{version:1,connectionId:'c'.repeat(64),expiresAt:(NOW/1000+86400*30)*1000,credits:37172});
 assert.deepEqual(applied,[fresh]);assert.equal(keeper.token,fresh);assert.equal((await fs.readFile(file,'utf8')).trim(),fresh);
});

test('credential endpoint updates through the channel and rejects invalid requests',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'minimax-credential-'));
 const identity='d'.repeat(64),calls=[];
 const driver={identity,balanceConnection:{id:identity},supports:()=>false,validate:async()=>{},preflight:async()=>{throw Error('unused');},submit:async()=>{throw Error('unused');},observe:async()=>{throw Error('unused');}};
 const channel=await Channel.open({root,drivers:{subscription:driver}});
 channel.subscriptionCredentialUpdater=async value=>{calls.push(value);return {version:1,connectionId:identity,expiresAt:123,credits:42};};
 const token='t'.repeat(32),service=await startServer({channel,token});
 t.after(async()=>{service.server.closeAllConnections?.();await service.close().catch(()=>{});await fs.rm(root,{recursive:true,force:true});});
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile};
 const ok=await fetch(service.url+'/v1/subscription-credential',{method:'PUT',headers,body:JSON.stringify({token:'fresh-token'})});
 assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{version:1,connectionId:identity,expiresAt:123,credits:42});
 assert.deepEqual(calls,['fresh-token']);
 const bad=await fetch(service.url+'/v1/subscription-credential',{method:'PUT',headers,body:JSON.stringify({token:'x',extra:1})});
 assert.equal(bad.status,400);assert.deepEqual(await bad.json(),{errorCode:'invalid_subscription_credential'});
 const unauthorized=await fetch(service.url+'/v1/subscription-credential',{method:'PUT',headers:{...headers,Authorization:'Bearer wrong'},body:JSON.stringify({token:'x'})});
 assert.equal(unauthorized.status,401);await unauthorized.text();
 service.server.closeAllConnections?.();
});
