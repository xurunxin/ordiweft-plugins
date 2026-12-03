import test from 'node:test';
import assert from 'node:assert/strict';
import {arkAssets,assetHeaders} from './ark-assets.mjs';

test('official inventory transport includes required group filters, both shared-quota types, project and complete pagination',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const target=new URL(url),action=target.searchParams.get('Action'),body=JSON.parse(options.body);calls.push({action,body});
  assert.equal(target.origin,'https://ark.cn-beijing.volcengineapi.com');assert.equal(target.searchParams.get('Version'),'2024-01-01');
  assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(body.ProjectName,'project-a');
  assert.match(options.headers.Authorization,/Credential=synthetic-ak\/\d{8}\/cn-beijing\/ark\/request/);
  assert.equal(options.headers.Authorization.includes('synthetic-sk'),false);
  let result;
  if(action==='ListAssets'){
   assert.ok(['AIGC','LivenessFace'].includes(body.Filter.GroupType));
   result=body.Filter.GroupType==='AIGC'&&body.PageNumber===1?{Items:Array.from({length:100},(_,i)=>({Id:'virtual-'+i})),TotalCount:101}:{Items:[{Id:body.Filter.GroupType==='AIGC'?'last-virtual':'real-original'}],TotalCount:body.Filter.GroupType==='AIGC'?101:1};
  }else if(action==='ListAssetGroups'){
   assert.deepEqual(body.Filter,{GroupType:'AIGC',Name:'managed-name'});result={Items:[],TotalCount:0};
  }else{assert.equal(action,'CreateAsset');assert.equal(body.GroupId,'original-group');assert.equal(body.AssetType,'Image');result={Id:'original-asset'};}
  return new Response(JSON.stringify({Result:result}));
 });
 const driver=arkAssets({accessKey:'synthetic-ak',secretKey:'synthetic-sk',project:'project-a',generationIdentity:'api-a'});
 assert.equal((await driver.listAssets()).length,102);await driver.listGroups('managed-name');
 assert.equal(await driver.create({url:'https://image.invalid/original.png',name:'original-name',groupId:'original-group'}),'original-asset');
 assert.equal(calls.filter(c=>c.action==='CreateAsset').length,1);
 assert.notEqual(driver.scope,arkAssets({accessKey:'synthetic-ak',secretKey:'synthetic-sk',project:'project-b',generationIdentity:'api-a'}).scope);
 assert.notEqual(driver.scope,arkAssets({accessKey:'synthetic-ak',secretKey:'synthetic-sk',project:'project-a',generationIdentity:'api-b'}).scope);
 const headers=assetHeaders('CreateAsset','{}','synthetic-ak','synthetic-sk',new Date('2026-11-16T00:00:00Z'));assert.equal(headers['X-Date'],'20261116T000000Z');
});

test('official asset errors and oversized responses fail closed without retrying mutations',async t=>{
 let calls=0,oversize=false;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return oversize?new Response('x'.repeat((2<<20)+1)):new Response(JSON.stringify({ResponseMetadata:{Error:{Code:'NotFound'}}}),{status:404})});
 const driver=arkAssets({accessKey:'synthetic-ak',secretKey:'synthetic-sk',generationIdentity:'api'});
 await assert.rejects(driver.get('missing'),/asset_not_found/);
 await assert.rejects(driver.create({url:'https://image.invalid/a',name:'a',groupId:'a'}),/asset_request_unconfirmed/);
 oversize=true;await assert.rejects(driver.get('original'),/asset_response_unconfirmed/);assert.equal(calls,3);
});
