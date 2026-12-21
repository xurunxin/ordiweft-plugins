import test from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionDriver} from './drivers.mjs';
import {startServer} from './server.mjs';
import {advertisement} from './contract.mjs';

const ids=['happywan','happywan-prime','wan3.0-video','wan3.0-video-prime'];
const models=ids.map(id=>({id,backend:'wan_i2v'}));
const driver=(fetcher,clientVersion)=>subscriptionDriver({token:'test',userID:'test',fetcher,clientVersion});
test('negotiated Wan compatibility probe only reads the Design catalog',async t=>{
 const calls=[];
 const subscription=driver(async(url,init)=>{
  calls.push([init.method,url]);
  return Response.json({videoModels:models});
 });
 const token='x'.repeat(32);
 const service=await startServer({channel:{drivers:{subscription},close:async()=>{}},token});
 t.after(()=>service.close());
 const probe=headers=>fetch(service.url+'/v1/wan-catalog',{headers});
 assert.equal((await probe({})).status,401);
 const headers={authorization:'Bearer '+token};
 assert.equal((await probe(headers)).status,409);
 const res=await probe({...headers,'X-Ordiweft-Channel-Protocol':'1','X-Ordiweft-Channel-Profile':advertisement.profile});
 assert.deepEqual(await res.json(),{clientVersion:'4.0.24',models:ids.map(id=>({id,available:true}))});
 assert.deepEqual(calls,[['GET','https://design.minimax.cn/api/v1/models/config?version_code=4.0.24']]);
});
test('old overrides, missing models and wrong backends do not substitute other Wan variants',async()=>{
 const old=driver(async url=>Response.json({videoModels:url.endsWith('=4.0.10')?[{id:ids[0],backend:'other'},...models.slice(2)]:models}),'4.0.10');
 assert.deepEqual((await old.checkWanCatalog()).models.map(m=>m.available),[false,false,true,true]);
 for(const model of ids.slice(0,2))assert.equal((await old.preflight({model,channel:'subscription'})).reason,'subscription_model_unavailable');
});
test('invalid, ambiguous and unavailable catalogs fail explicitly',async()=>{
 for(const videoModels of [null,[...models,models[0]]])
  await assert.rejects(driver(async()=>Response.json({videoModels})).checkWanCatalog(),{code:'subscription_catalog_invalid'});
 await assert.rejects(driver(async()=>Response.json({},{status:503})).checkWanCatalog(),{code:'subscription_catalog_unavailable'});
});
