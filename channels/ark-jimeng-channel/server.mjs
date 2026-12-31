import http from 'node:http';
import {serveCredential} from '../api-credentials.mjs';
import {acceptsEndpoint,acceptsRequest,acceptsReceipt} from '../dedicated.mjs';
import {timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {ChannelError} from './channel.mjs';
import {channelAdvertisement,seedAudioModel} from './contract.mjs';
import {validGatewayProbe,gatewayQuote,applyChannelAccount,applySubscriptionGrant,serveSubscriptionSettings} from '../subscription-settings.mjs';
const equal=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export async function startServer({channel,token,port=0}){
 if(typeof token!=='string'||token.length<32||!Number.isSafeInteger(port)||port<0||port>65535)throw new ChannelError('invalid_server_configuration');
 const server=http.createServer(async(req,res)=>{
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
  if(!equal(req.headers.authorization??'','Bearer '+token)){send(401,{errorCode:'unauthorized'});return;}
  try{
   const gateway=req.headers['x-ordiweft-gateway-admission']!==undefined;
   if(gateway&&(req.method!=='POST'||req.url!=='/v1/quotes'))throw new ChannelError('gateway_quote_required');
   const advertisement=channel.provider?.advertisement??channelAdvertisement;
   if(req.method==='GET'&&req.url==='/v1/capabilities'){send(200,advertisement);return;}
   if(!acceptsEndpoint(req,channel.provider)){send(409,{errorCode:'channel_scope_mismatch'});return;}
   const read=/^\/v1\/(?:tasks|status|completed-video|audio)\/([A-Za-z0-9_-]{1,128})(?:\?refresh=1)?$/.exec(req.url);
   if(req.method==='GET'&&read&&!acceptsReceipt(req,channel,read[1])){send(409,{errorCode:'channel_connection_changed'});return;}
   const negotiated=req.url?.startsWith('/v1/');
   if(negotiated&&(req.headers['x-ordiweft-channel-protocol']!=='1'||req.headers['x-ordiweft-channel-profile']!==advertisement.profile)){send(409,{errorCode:'channel_negotiation_required'});return;}
   if(req.url==='/v1/subscription-login'&&(req.method==='GET'||req.method==='POST')){
    if(!channel.subscriptionLogin){send(409,{errorCode:'subscription_login_unavailable'});return;}
    if(req.method==='GET'){send(200,await channel.subscriptionLogin.status());return;}
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>1024)throw new ChannelError('invalid_login_request');chunks.push(chunk);}
    let input={};const raw=Buffer.concat(chunks).toString('utf8');
    if(raw.trim()){try{input=JSON.parse(raw);}catch{throw new ChannelError('invalid_login_request');}}
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='restart')||input.restart!==undefined&&typeof input.restart!=='boolean')throw new ChannelError('invalid_login_request');
    send(200,await channel.subscriptionLogin.start({restart:input.restart===true}));return;
   }
   if(await serveCredential(req,send,channel))return;
   if(req.method==='GET'&&req.url==='/v1/api-connections'){
    const driver=channel.reviews?.driver,scope=channel.reviewPeer?.scope??(driver?.generationIdentity===channel.drivers.api?.identity?driver?.scope:undefined);
    const review=scope?{mode:channel.reviewPeer?'external':'local',scopeHint:'…'+scope.slice(-6)}:{mode:'unavailable'};
    send(200,{version:1,...(channel.configureAPI?{credentialWritable:true}:{}),items:channel.drivers.api?.accountConnections??[],review});return;
   }
   if(req.method==='GET'&&req.url==='/v1/review-peer'){
    const driver=channel.reviews?.driver;
    if(!driver?.generationIdentity){send(409,{errorCode:'review_not_configured'});return;}
    send(200,{version:1,scope:driver.scope,generationIdentity:driver.generationIdentity});return;
   }
   if(await serveSubscriptionSettings(req,res,channel))return;
   if(req.method==='POST'&&['/v1/image-review','/v1/image-review-lease','/v1/image-review-inputs'].includes(req.url)){
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>41*1000*1000)throw new ChannelError('request_oversize');chunks.push(chunk);}
    const request=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(req.headers['x-ordiweft-job']!==request.jobId)throw new ChannelError('original_job_mismatch');
    const reviewDriver=channel.reviews?.driver;
    const peerIdentity=req.headers['x-ordiweft-review-generation'],peerScope=req.headers['x-ordiweft-review-scope'];
    const peer=peerIdentity!==undefined||peerScope!==undefined;
    if(peer&&(!reviewDriver||peerIdentity!==reviewDriver.generationIdentity||peerScope!==reviewDriver.scope||
      request.route!==undefined&&request.route!=='api')){
     send(409,{errorCode:'review_account_changed'});return;
    }
    if(req.url==='/v1/image-review-inputs'){
     if(!peer){send(409,{errorCode:'review_account_changed'});return;}
     send(200,{assets:await channel.reviews.assetReferences(request)});return;
    }
    if(req.headers['x-ordiweft-subscription-connection']!==undefined&&(
     req.url!=='/v1/image-review'||request.route!=='cli'||
     !applySubscriptionGrant(req,channel,{channel:'cli'},'cli')
    )){send(409,{errorCode:'subscription_review_scope_changed'});return;}
    if(req.headers['x-ordiweft-api-connection']!==undefined&&(
     req.url==='/v1/image-review'&&request.route!=='api'||
     !applyChannelAccount(req,channel,{channel:'api'},'cli')
    )){send(409,{errorCode:'channel_connection_changed'});return;}
    if(!/^[a-f0-9]{64}$/.test(request.actor??'')||!/^[a-f0-9]{64}$/.test(request.digest??'')||!/^[-A-Za-z0-9_]{1,128}$/.test(request.jobId??''))throw new ChannelError('invalid_review_request');
    if(req.url==='/v1/image-review-lease'){
     if(request.route!=='api'||typeof request.release!=='boolean')throw new ChannelError('invalid_review_request');
     if(request.release){
      const original=channel.records.get(request.jobId);
      if(original&&original.request.actor!==request.actor)throw new ChannelError('not_found');
      if(original&&!['done','failed','rejected'].includes(original.state)){send(409,{errorCode:'review_lease_in_use'});return;}
     }
    }
    if(request.route==='api'){
     if(channel.reviewPeer){send(200,await channel.reviewPeer.proxy(req.url,request));return;}
     if(reviewDriver?.generationIdentity&&reviewDriver.generationIdentity!==channel.drivers.api?.identity&&!peer){
      send(409,{errorCode:'review_account_changed'});return;
     }
    }
    if(req.url==='/v1/image-review-lease'){
     if(request.release){
      if(!channel.reviews){send(503,{errorCode:'review_unavailable'});return;}
      await channel.reviews.release(request.jobId,request.actor);
      send(200,{channel:'api',supported:true,status:'unknown',released:true,...(peer?{scope:reviewDriver.scope}:{})});return;
     }
     await channel.reviews?.reserve(request);
     send(200,{channel:'api',supported:true,status:'unknown',...(peer?{scope:reviewDriver.scope}:{})});return;
    }
    if(request.submit!==false&&request.submit!==true)throw new ChannelError('invalid_review_request');
    if(request.route==='cli'){
      if(!channel.drivers.cli)throw new ChannelError('review_not_configured');
      if(channel.cliResources){send(200,await channel.cliResources.request(request));return;}
      send(200,{channel:'cli',supported:false,status:'unsupported',submission:'not_submitted'});return;
    }
    if(request.route!=='api'||!channel.reviews?.driver)throw new ChannelError('review_not_configured');
    if(request.submit&&request.scope!==channel.reviews.driver.scope)throw new ChannelError('review_account_changed');
    const result=request.submit?await channel.reviews.submit(request):await channel.reviews.read(request);
    send(200,{channel:'api',supported:true,scope:channel.reviews.driver.scope,...result});return;
   }
   if(req.method==='POST'&&(req.url==='/v1/tasks'||req.url==='/tasks'||req.url==='/v1/quotes')){
    let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>64<<20)throw new ChannelError('request_oversize');chunks.push(chunk);}
    const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!acceptsRequest(channel,payload,req.url!=='/v1/quotes')){send(409,{errorCode:'channel_scope_mismatch'});return;}
    if(!channel.provider&&payload?.model===seedAudioModel&&(req.headers['x-ordiweft-api-connection']!==undefined||
       req.headers['x-ordiweft-subscription-connection']!==undefined)){
     send(409,{errorCode:'seed_audio_channel_connection_unsupported'});return;
    }
    const request=applyChannelAccount(req,channel,payload,'cli');
    if(request===null){send(409,{errorCode:req.headers['x-ordiweft-api-connection']===undefined?'subscription_connection_changed':'channel_connection_changed'});return;}
    if(req.headers['x-ordiweft-job']!==request.jobId)throw new ChannelError('original_job_mismatch');
    if(req.url==='/v1/quotes'){
     if(gateway&&!validGatewayProbe(req,channel,request))throw new ChannelError('gateway_channel_required');
     const result=gateway?await gatewayQuote(channel,request):await channel.quote(request);
     if(channel.provider&&!applyChannelAccount(req,channel,request,'cli')){send(409,{errorCode:'channel_connection_changed'});return;}
     send(200,result);return;
    }
    if(!negotiated&&!channel.records.has(request.jobId)){send(409,{errorCode:'channel_negotiation_required'});return;}
    await channel.submit(request,record=>send(202,record));return;
   }
   const completed=/^\/v1\/completed-video\/([A-Za-z0-9_-]{1,128})(\?refresh=1)?$/.exec(req.url??'');
   if(req.method==='GET'&&completed){
    const id=completed[1],actor=req.headers['x-ordiweft-actor'];
    if(req.headers['x-ordiweft-job']!==id||typeof actor!=='string'||!/^[a-f0-9]{64}$/.test(actor))
     throw new ChannelError('not_found');
    const proof=completed[2]?await channel.refreshCompletedVideo(id,actor):channel.readCompletedVideo(id,actor);
    send(200,proof);return;
   }
   const match=/^(?:\/v1)?\/tasks\/([A-Za-z0-9_-]{1,128})$/.exec(req.url??'');
   if(req.method==='GET'&&match){
    if(channel.provider&&req.headers['x-ordiweft-job']!==match[1])throw new ChannelError('original_job_mismatch');
    send(200,await channel.readTask(match[1]));return;
   }
   const audio=/^\/v1\/audio\/([A-Za-z0-9_-]{1,128})$/.exec(req.url??'');
   if(req.method==='GET'&&audio){
    if(req.headers['x-ordiweft-job']!==audio[1])throw new ChannelError('not_found');
    const {size,stream}=await channel.openAudio(audio[1]);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':size,'Cache-Control':'no-store'});
    await pipeline(stream,res);return;
   }
   send(404,{errorCode:'not_found'});
  }catch(error){
   if(res.headersSent)return;
   const code=error instanceof ChannelError?error.code:'channel_unavailable';
   send(code==='not_found'?404:code==='command_conflict'?409:400,{errorCode:code});
  }
 });
 server.requestTimeout=180000;server.headersTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 return {server,url:'http://127.0.0.1:'+server.address().port,async close(){await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));await channel.close();}};
}
