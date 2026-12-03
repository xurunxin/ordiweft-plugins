import {createHash,createHmac} from 'node:crypto';
import {ChannelError} from './channel.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const hmac=(key,value)=>createHmac('sha256',key).update(value).digest();
const endpoint='https://ark.cn-beijing.volcengineapi.com';
export function assetHeaders(action,body,accessKey,secretKey,now=new Date()) {
 const date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8);
 const query=new URLSearchParams({Action:action,Version:'2024-01-01'}).toString();
 const digest=sha(body),signed='content-type;host;x-content-sha256;x-date';
 const canonical=['POST','/',query,`content-type:application/json\nhost:ark.cn-beijing.volcengineapi.com\nx-content-sha256:${digest}\nx-date:${date}\n`,signed,digest].join('\n');
 const scope=`${day}/cn-beijing/ark/request`;
 const signing=hmac(hmac(hmac(hmac(secretKey,day),'cn-beijing'),'ark'),'request');
 const signature=createHmac('sha256',signing).update(`HMAC-SHA256\n${date}\n${scope}\n${sha(canonical)}`).digest('hex');
 return {'Content-Type':'application/json','X-Date':date,'X-Content-Sha256':digest,Authorization:`HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`};
}
export function arkAssets({accessKey,secretKey,project='default',generationIdentity,realGroupId}) {
 if(!accessKey||!secretKey)return null;
 if(typeof project!=='string'||!project||project.length>128)throw new ChannelError('invalid_asset_project');
 const scope=sha(JSON.stringify([accessKey,project,generationIdentity]));
 async function call(action,parameters){
  const body=JSON.stringify({...parameters,ProjectName:project});
  const response=await fetch(endpoint+'/?'+new URLSearchParams({Action:action,Version:'2024-01-01'}),{method:'POST',headers:assetHeaders(action,body,accessKey,secretKey),body,redirect:'error',signal:AbortSignal.timeout(30000)});
  const reader=response.body?.getReader();if(!reader)throw new ChannelError('asset_response_unconfirmed');
  let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2<<20){await reader.cancel();throw new ChannelError('asset_response_unconfirmed')}chunks.push(value)}}finally{reader.releaseLock()}
  const raw=Buffer.concat(chunks).toString('utf8');
  let out;try{out=JSON.parse(raw)}catch{throw new ChannelError('asset_response_unconfirmed')}
  if(!response.ok||out.ResponseMetadata?.Error){
   if(action==='GetAsset'&&/^(NotFound(?:\..*)?|ResourceNotFound)$/.test(out.ResponseMetadata?.Error?.Code??''))throw new ChannelError('asset_not_found');
   throw new ChannelError('asset_request_unconfirmed');
  }
  if(!out.Result||typeof out.Result!=='object')throw new ChannelError('asset_response_unconfirmed');
  return out.Result;
 }
 async function list(action,parameters={}){
  const items=[];
  for(let page=1;page<=100;page++){
   const out=await call(action,{...parameters,PageNumber:page,PageSize:100});
   if(!Array.isArray(out.Items))throw new ChannelError('asset_inventory_unconfirmed');
   items.push(...out.Items);
   if(out.Items.length<100||Number.isSafeInteger(out.TotalCount)&&items.length>=out.TotalCount)return items;
  }
  throw new ChannelError('asset_inventory_unconfirmed');
 }
 return {scope,project,realGroupId,generationIdentity,
  async listAssets(){
   const inventories=await Promise.all(['AIGC','LivenessFace'].map(GroupType=>list('ListAssets',{Filter:{GroupType}})));
   return inventories.flat();
  },
  listGroups:name=>list('ListAssetGroups',{Filter:{GroupType:'AIGC',Name:name}}),
  createGroup:async name=>(await call('CreateAssetGroup',{Name:name,GroupType:'AIGC'})).Id,
  create:async({url,name,groupId})=>(await call('CreateAsset',{URL:url,Name:name,GroupId:groupId,AssetType:'Image'})).Id,
  get:id=>call('GetAsset',{Id:id}),
  async remove(id){await call('DeleteAsset',{Id:id});},
 };
}
