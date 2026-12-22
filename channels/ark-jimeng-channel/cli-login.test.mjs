import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Channel,ChannelError} from './channel.mjs';
import {channelAdvertisement} from './contract.mjs';
import {startServer} from './server.mjs';
import {JimengLogin} from './cli-login.mjs';

const fixedNow=Date.parse('2026-12-22T22:00:00+08:00');
const expiresAt=new Date(fixedNow+5*60*1000).toISOString();
const expiresMs=Date.parse(expiresAt);
const deviceCode='d'.repeat(32);
const rawChallenge=()=>({deviceCode,userCode:'u'.repeat(32),
 verificationUri:'https://jimeng.jianying.com/ai-tool/cli-auth?verification_uri=scan',verificationUriComplete:'https://jimeng.jianying.com/ai-tool/cli-auth?verification_uri=scan&user_code=u',pollSeconds:3,expiresAt});
const deferred=()=>{let resolve,reject;const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function loginHarness({command,wait,reconnect}){
 const calls=[],waits=[];let reconnects=0;
 const login=new JimengLogin({now:()=>fixedNow,reconnect:reconnect??(async()=>{reconnects++;}),
  command:async(args,options)=>{calls.push({args,options});return command(args,options);},
  wait:async challenge=>{waits.push(challenge);return wait?wait(challenge):new Promise(()=>{});}});
 return {login,calls,waits,get reconnects(){return reconnects;}};
}

test('Jimeng login start returns only a browser-safe challenge and never exposes the device code or CLI hint',async()=>{
 const done=deferred();
 const h=loginHarness({command:args=>args[0]==='login'?{status:'success',data:{status:'authorization_required',challenge:rawChallenge(),
  nextCommand:"jimeng-novel login --wait --device-code '"+deviceCode+"' --timeout 180s -j"}}:{status:'logged_in',logged_in:true,expires_at:expiresAt},wait:()=>done.promise});
 const started=await h.login.start();
 assert.deepEqual(started,{version:1,status:'authorization_required',loggedIn:false,
  verificationUrl:rawChallenge().verificationUriComplete,userCode:'u'.repeat(32),pollSeconds:3,expiresAt:expiresMs});
 const serialized=JSON.stringify(started);
 assert.equal(serialized.includes(deviceCode),false);
 assert.equal(serialized.includes('nextCommand'),false);
 assert.equal(serialized.includes('--device-code'),false);
 assert.deepEqual(h.calls[0],{args:['login','--non-interactive'],options:{withTeam:false,timeoutMS:30000}});
 assert.equal(h.waits.length,1);
 assert.equal(h.waits[0].deviceCode,deviceCode);
 assert.equal((await h.login.start()).status,'authorization_required');
 assert.equal(h.waits.length,1,'pending flow must not spawn another wait');
 done.resolve({status:'success',data:{status:'logged_in',state:{loggedIn:true,expiresAt}}});
 await tick();
 assert.equal(h.reconnects,1);
 const status=await h.login.status();
 assert.equal(status.status,'logged_in');
 assert.equal(status.expiresAt,expiresMs);
});

test('Jimeng login status distinguishes logged out, pending resumption, expiry and reconnect failure',async()=>{
 let responses=[{status:'not_logged_in',logged_in:false},{status:'authorization_required',logged_in:false,renewal:'wait',
  challenge:rawChallenge(),nextCommand:"jimeng-novel login --wait --device-code '"+deviceCode+"' -j"}];
 const second=deferred();
 const h=loginHarness({command:()=>responses.shift(),wait:()=>second.promise});
 assert.deepEqual(await h.login.status(),{version:1,status:'logged_out',loggedIn:false});
 const pending=await h.login.status();
 assert.equal(pending.status,'authorization_required');
 assert.equal(pending.verificationUrl,rawChallenge().verificationUriComplete);
 assert.equal(h.waits.length,1);
 second.resolve({status:'error',data:null,error:{code:'AUTH_FAILED',hint:'jimeng-novel login --wait --device-code '+deviceCode,details:{auth:{code:40014,reason:'authorization_expired'}}}});
 await tick();
 responses=[{status:'not_logged_in',logged_in:false}];
 const expired=await h.login.status();
 assert.deepEqual(expired,{version:1,status:'failed',loggedIn:false,errorCode:'authorization_expired'});

 const failing=loginHarness({command:()=>({status:'logged_in',logged_in:true,expires_at:expiresAt}),
  reconnect:async()=>{throw new ChannelError('cli_account_unavailable');}});
 assert.deepEqual(await failing.login.status(),{version:1,status:'failed',loggedIn:false,errorCode:'cli_account_unavailable'});
});

test('Jimeng login rejects incomplete or insecure challenges and maps auth failures to safe codes',async()=>{
 const insecure=loginHarness({command:()=>({status:'success',data:{status:'authorization_required',
  challenge:{...rawChallenge(),verificationUri:'http://example.test/login',verificationUriComplete:'javascript:alert(1)'}}})});
 assert.deepEqual(await insecure.login.start(),{version:1,status:'failed',loggedIn:false,errorCode:'authorization_unavailable'});

 const expired=loginHarness({command:()=>({status:'success',data:{status:'authorization_required',challenge:{...rawChallenge(),expiresAt:new Date(fixedNow-1).toISOString()}}})});
 assert.equal((await expired.login.start()).errorCode,'authorization_unavailable');

 const restart=loginHarness({command:()=>({status:'error',error:{code:'AUTH_FAILED',details:{auth:{code:40014}},hint:'secret hint'}})});
 const failed=await restart.login.start({restart:true});
 assert.deepEqual(failed,{version:1,status:'failed',loggedIn:false,errorCode:'authorization_expired'});
 assert.deepEqual(restart.calls[0].args,['login','--non-interactive','--restart']);
 assert.equal(JSON.stringify(failed).includes('secret hint'),false);

 const reused=loginHarness({command:()=>({status:'success',data:{status:'reused',state:{loggedIn:true,expiresAt}}})});
 assert.deepEqual(await reused.login.start(),{version:1,status:'logged_in',loggedIn:true,expiresAt:expiresMs});
 assert.equal(reused.reconnects,1);
});

test('Jimeng channel exposes subscription-login only with channel authentication and negotiation',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-jimeng-login-'));
 const channel=await Channel.open({root,drivers:{},cliConcurrency:1});
 channel.subscriptionLogin=new JimengLogin({now:()=>fixedNow,reconnect:async()=>{},
  command:()=>({status:'success',data:{status:'authorization_required',challenge:rawChallenge()}}),
  wait:async()=>new Promise(()=>{})});
 const token='synthetic-channel-token-only-123456789';
 const service=await startServer({channel,token,port:0});t.after(()=>service.close());
 const headers={authorization:'Bearer '+token,'content-type':'application/json','x-ordiweft-channel-protocol':'1','x-ordiweft-channel-profile':channelAdvertisement.profile};
 assert.equal(channelAdvertisement.capabilities.some(c=>c.id==='channel.subscription-login'&&c.version===1),true);
 assert.equal((await fetch(service.url+'/v1/subscription-login')).status,401);
 assert.equal((await fetch(service.url+'/v1/subscription-login',{headers:{authorization:headers.authorization}})).status,409);
 const started=await fetch(service.url+'/v1/subscription-login',{method:'POST',headers,body:'{}'});
 assert.equal(started.status,200);
 const body=await started.json();
 assert.equal(body.status,'authorization_required');
 assert.equal(JSON.stringify(body).includes(deviceCode),false);
 assert.equal((await fetch(service.url+'/v1/subscription-login',{method:'POST',headers,body:'{"restart":"yes"}'})).status,400);
 assert.equal((await fetch(service.url+'/v1/subscription-login',{method:'POST',headers,body:'{"extra":1}'})).status,400);
});
