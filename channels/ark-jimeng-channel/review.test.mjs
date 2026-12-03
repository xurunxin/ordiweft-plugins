import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Channel,ChannelError} from './channel.mjs';
import {cliProtocol} from './drivers.mjs';

const model='doubao-seedance-2-5-260628';
const success=(data,teamId='0')=>({status:'success',context:{teamId},data});
const spec={modelId:'Seedance_2.5',type:'video',team_id:'0',durations:{min:4,max:30,step:1,default:5},resolutions:['720p'],defaultResolution:'720p',ratios:['1:1'],ratioOptional:true,references:{image:30,total:50}};
const request=jobId=>({jobId,actor:'a'.repeat(64),model,prompt:'fixture',channel:'auto',parameters:{duration:5,ratio:'1:1',resolution:'720p',watermark:false}});

test('a foreign-space or unknown-status estimate cannot select CLI or paid API fallback',async t=>{
 let mode='context',cliPaid=0,apiPaid=0;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-quote-scope-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async a=>{
  if(a[0]==='watermark')return success({enabled:false});
  if(a[0]==='model')return success(spec);
  if(a[1]==='get')return success({balance:1000,unit:'credit',team_id:'0'});
  if(a[1]==='estimate')return success({modelId:'Seedance_2.5',team_id:mode==='body'?'other':'0',estimatedCredits:mode==='status'?0:100,priceStatus:mode==='status'?'unavailable':'reference'},mode==='context'?'other':'0');
  if(a[0]==='generate-video'){cliPaid++;return {status:'running',data:{thread_id:'thread',run_id:'run'}};}
  return {status:'running',data:{thread_id:'thread',run_id:'run',completed:false}};
 }});
 const api={identity:'api',supports:()=>true,submit:async()=>{apiPaid++;return {receipt:{id:'paid'}}}};
 const c=await Channel.open({root,drivers:{cli,api}});t.after(()=>c.close());
 for(const value of ['context','body','status']){mode=value;const original=await c.submit(request('quote-'+value));const v=await c.observe(original.id);assert.equal(v.submission,'not_submitted');assert.equal(v.state,'rejected');}
 assert.equal(cliPaid,0);assert.equal(apiPaid,0);
});

test('quote expiration during the last local check is proven not submitted and releases the CLI slot',async t=>{
 const now=Date.now;let clock=now(),watermarkReads=0,expire=true,paid=0,apiPaid=0;
 Date.now=()=>clock;t.after(()=>{Date.now=now});
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-local-reject-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async a=>{
  if(a[0]==='watermark'){if(++watermarkReads===2&&expire)clock+=60001;return success({enabled:false});}
  if(a[0]==='model')return success(spec);
  if(a[1]==='get')return success({balance:1000,unit:'credit',team_id:'0'});
  if(a[1]==='estimate')return success({modelId:'Seedance_2.5',team_id:'0',estimatedCredits:100,priceStatus:'reference'});
  if(a[0]==='generate-video'){paid++;return {status:'running',data:{thread_id:'thread',run_id:'run'}};}
  return {status:'running',data:{thread_id:'thread',run_id:'run',completed:false}};
 }});
 const api={identity:'api',supports:()=>true,submit:async()=>{apiPaid++;return {receipt:{id:'api'}}}};
 let c=await Channel.open({root,drivers:{cli,api},cliConcurrency:1});t.after(()=>c.close());
 const first=request('expired-before-generate');await c.submit(first);const rejected=await c.observe(first.jobId);
 assert.equal(rejected.state,'rejected');assert.equal(rejected.submission,'not_submitted');assert.equal(paid,0);assert.equal(apiPaid,0);
 await c.close();c=await Channel.open({root,drivers:{cli,api},cliConcurrency:1});
 await c.submit(first);assert.equal(paid,0);expire=false;
 const next=await c.submit(request('explicit-next'));await c.observe(next.id);assert.equal(next.route,'cli');assert.equal(paid,1);assert.equal(apiPaid,0);
});

test('an original Draft expiring during quotation cannot reach the paid immutable-ticket command',async t=>{
 const now=Date.now;let clock=now(),paid=0;
 Date.now=()=>clock;t.after(()=>{Date.now=now});
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-final-expiry-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async a=>{
  if(a[0]==='watermark')return success({enabled:false});
  if(a[1]==='get'&&a[0]==='credit')return success({balance:1000,unit:'credit',team_id:'0'});
  if(a[0]==='credit'){clock+=2000;return success({items:[{nodeId:'final',modelId:'Seedance_2.5_draft',estimatedCredits:90,priceStatus:'available'}],unknownCount:0,team_id:'0'});}
  if(a[1]==='finalize')return success([{nodeId:'final',created:true}]);
  if(a[0]==='node')return a.includes('draft')?success({nodeId:'draft',state:{runId:'draft-run',threadId:'draft-thread'}}):success({nodeId:'final',config:{generation:{draftTaskId:'ticket'}},state:{}});
  paid++;return {status:'running',data:{thread_id:'paid-thread',run_id:'paid-run'}};
 }});
 const r={...request('final'),sourceJob:'source',originalDraft:{model,route:'cli',projectId:'project',nodeId:'draft',ticket:'ticket',runId:'draft-run',threadId:'draft-thread',expiresAt:clock+1000},prompt:'',parameters:{}};
 const quote=await cli.quote(r);assert.equal(quote.known,false);
 const rejected=await cli.submit({...r,finalNode:quote.finalNode,cliQuote:quote});
 assert.equal(rejected.submission,'not_submitted');assert.equal(rejected.errorCode,'cli_original_draft_expired');
 assert.equal(paid,0);
});

test('losing the generation response remains unknown even when the transport throws a typed local error',async()=>{
 let attempts=0;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ordiweft-cli-lost-response-'));
 const cli=cliProtocol({stateRoot:root,identity:'cli',watermark:false,teamId:'0',verifyAccount:async()=>{},command:async a=>{
  if(a[0]==='watermark')return success({enabled:false});
  if(a[0]==='model')return success(spec);
  if(a[1]==='get')return success({balance:1000,unit:'credit',team_id:'0'});
  if(a[1]==='estimate')return success({modelId:'Seedance_2.5',team_id:'0',estimatedCredits:100,priceStatus:'reference'});
  attempts++;throw new ChannelError('cli_response_unknown');
 }});
 const r=request('original-lost'),quote=await cli.quote(r);
 await assert.rejects(cli.submit({...r,cliQuote:quote}),/cli_response_unknown/);
 assert.equal(attempts,1);
});
