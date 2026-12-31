import http from 'node:http';
import {serveCredential} from '../api-credentials.mjs';
import {acceptsEndpoint,acceptsRequest,acceptsReceipt} from '../dedicated.mjs';
import {timingSafeEqual} from 'node:crypto';
import {advertisement,ChannelError} from './contract.mjs';
import {validGatewayProbe,gatewayQuote,applyChannelAccount,serveSubscriptionSettings} from '../subscription-settings.mjs';
const equal=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function statusView({id,state,route,errorCode,submission,metadata,gatewayRejection}){
 if(gatewayRejection)return {id,state,route,submission,errorCode,media:[],gatewayRejection};
 if(route==='api'&&state==='failed'&&submission==='accepted'&&errorCode==='original_task_failed'&&metadata?.failure){
  const {providerCode,referenceKind,httpStatus,contentIndex}=metadata.failure;
  const failure={};
  if(typeof providerCode==='string'&&/^\d{1,8}$/.test(providerCode)){
   failure.providerCode=providerCode;
   if(['audio','video','image'].includes(referenceKind)&&Number.isInteger(httpStatus)&&httpStatus>=400&&httpStatus<600&&Number.isInteger(contentIndex)&&contentIndex>=0&&contentIndex<=999)
    Object.assign(failure,{referenceKind,httpStatus,contentIndex});
   return {id,state,route,errorCode,submission,metadata:{failure}};
  }
 }
 return {id,state,route,errorCode,submission,...state==='rejected'&&submission==='not_submitted'?{media:[]}:{}};
}
export async function startServer({channel,token,port=0}){
 if(typeof token!=='string'||token.length<32||!Number.isSafeInteger(port)||port<0||port>65535)throw new ChannelError('invalid_server_configuration');
 const server=http.createServer(async(req,res)=>{
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
  if(!equal(req.headers.authorization??'','Bearer '+token)){send(401,{errorCode:'unauthorized'});return;}
  try{
   const gateway=req.headers['x-ordiweft-gateway-admission']!==undefined;
   if(gateway&&(req.method!=='POST'||req.url!=='/v1/quotes'))throw new ChannelError('gateway_quote_required');
   const offer=channel.provider?.advertisement??advertisement;
   if(req.method==='GET'&&req.url==='/v1/capabilities'){send(200,offer);return;}
   if(!acceptsEndpoint(req,channel.provider)){send(409,{errorCode:'channel_scope_mismatch'});return;}
   const read=/^\/v1\/(?:tasks|status|completed-video|audio)\/([A-Za-z0-9_-]{1,128})(?:\?refresh=1)?$/.exec(req.url);
   if(req.method==='GET'&&read&&!acceptsReceipt(req,channel,read[1])){send(409,{errorCode:'channel_connection_changed'});return;}
   if(req.headers['x-ordiweft-channel-protocol']!=='1'||req.headers['x-ordiweft-channel-profile']!==offer.profile){send(409,{errorCode:'channel_negotiation_required'});return;}
   if(req.method==='GET'&&req.url==='/v1/wan-catalog'){
    if(!channel.drivers.subscription){send(503,{errorCode:'subscription_unconfigured'});return;}
    send(200,await channel.drivers.subscription.checkWanCatalog());return;
   }
   if(await serveCredential(req,send,channel))return;
   if(req.method==='GET'&&req.url==='/v1/api-connections'){send(200,{version:1,...(channel.configureAPI?{credentialWritable:true}:{}),items:channel.drivers.api?.accountConnections??[]});return;}
   if(req.method==='PUT'&&req.url==='/v1/subscription-credential'){
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw new ChannelError('request_oversize');chunks.push(chunk);}
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!input||Object.keys(input).some(key=>key!=='token'))throw new ChannelError('invalid_subscription_credential');
    send(200,await channel.updateSubscriptionCredential(input.token));return;
   }
   if(await serveSubscriptionSettings(req,res,channel))return;
   if(req.method==='POST'&&(req.url==='/v1/tasks'||req.url==='/v1/quotes')){
    const limit=req.url==='/v1/quotes'?64<<10:64<<20;
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw new ChannelError('request_oversize');chunks.push(chunk);}
    const payload=JSON.parse(Buffer.concat(chunks));
    if(!acceptsRequest(channel,payload,req.url!=='/v1/quotes')){send(409,{errorCode:'channel_scope_mismatch'});return;}
    const request=applyChannelAccount(req,channel,payload,'subscription');
    if(request===null){send(409,{errorCode:req.headers['x-ordiweft-api-connection']===undefined?'subscription_connection_changed':'channel_connection_changed'});return;}
    if(req.headers['x-ordiweft-job']!==request.jobId)throw new ChannelError('original_job_mismatch');
    if(req.url==='/v1/quotes'){
     if(gateway&&!validGatewayProbe(req,channel,request))throw new ChannelError('gateway_channel_required');
     const result=gateway?await gatewayQuote(channel,request):await channel.quote(request);
     if(channel.provider&&!applyChannelAccount(req,channel,request,'subscription')){send(409,{errorCode:'channel_connection_changed'});return;}
     send(200,result);return;
    }
    await channel.submit(request,original=>send(202,statusView(original)));return;
   }
   const match=/^\/v1\/(tasks|status)\/([A-Za-z0-9_-]{1,128})$/.exec(req.url??'');
   if(req.method==='GET'&&match){
    if(req.headers['x-ordiweft-job']!==match[2])throw new ChannelError('original_job_mismatch');
    const original=await channel.observe(match[2],{waitForDispatch:match[1]==='tasks'});
    send(200,match[1]==='status'?statusView(original):original);return;
   }
   send(404,{errorCode:'not_found'});
  }catch(e){if(!res.headersSent)send(e.code==='not_found'?404:e.code==='command_conflict'?409:400,{errorCode:e instanceof ChannelError?e.code:'channel_unavailable'});}
 });
 server.requestTimeout=180000;server.headersTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 return {server,url:'http://127.0.0.1:'+server.address().port,async close(){await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await channel.close();}};
}
