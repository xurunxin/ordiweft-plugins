import fs from 'node:fs/promises';
import {Channel,ChannelError,channelVersion} from './channel.mjs';
import {arkDriver,cliDriver,openCLI} from './drivers.mjs';
import {JimengLogin} from './cli-login.mjs';
import {startServer} from './server.mjs';
import {arkAssets} from './ark-assets.mjs';
import {ImageReviews} from './image-reviews.mjs';
import {openReviewPeer} from './review-peer.mjs';
import {CLIResources} from './cli-resources.mjs';
import {arkAPIKey} from './credentials.mjs';
import {seedAudioDriver} from './seed-audio.mjs';
import {seedAudioModel} from './contract.mjs';
const configPath=process.argv[2];
if(!configPath)throw Error('Provide an administrator-reviewed configuration file');
const config=JSON.parse(await fs.readFile(configPath,'utf8'));
const key=arkAPIKey();
const token=process.env.ORDIWEFT_CHANNEL_TOKEN??'';
const speechKey=process.env.VOLCENGINE_SPEECH_API_KEY?.trim();
const seedAudioEnabled=config.seedAudio?.enabled===true;
const drivers={api:arkDriver(key,config.models),audio:seedAudioDriver(speechKey,seedAudioEnabled)};
const channel=await Channel.open({root:config.stateRoot,drivers,cliConcurrency:config.cliConcurrency??3});
if(config.compatibilityOnly!==undefined&&typeof config.compatibilityOnly!=='boolean')throw Error('invalid_compatibility_mode');
channel.compatibilityOnly=config.compatibilityOnly===true;
const recoverCLI=config.cli?.recoverAccountAfterStartup===true;
let cliReady=false,closing=false,cliTimer,cliAttempt;
async function connectCLI(force=false){
 if(closing)return false;
 if(cliReady&&!force)return true;
 if(cliAttempt)return cliAttempt;
 const attempt=(async()=>{
  const cli=await cliDriver({...config.cli,stateRoot:config.stateRoot});
  if(closing)return false;
  drivers.cli=cli;
  channel.cliResources=new CLIResources(config.stateRoot,cli);
  cliReady=true;
  if(cliTimer){clearInterval(cliTimer);cliTimer=undefined;}
  return true;
 })();
 cliAttempt=attempt;
 try{return await attempt;}finally{if(cliAttempt===attempt)cliAttempt=undefined;}
}
let service,login;
try {
 const generationIdentity=config.assets?.generationIdentity??drivers.api.identity;
 if(!/^[a-f0-9]{64}$/.test(generationIdentity)||config.reviewPeer&&config.assets?.generationIdentity)throw Error('Invalid review account configuration');
 channel.reviewPeer=await openReviewPeer(config.stateRoot,config.reviewPeer,drivers.api.identity,process.env.ORDIWEFT_REVIEW_CHANNEL_TOKEN,channel.records.size);
 channel.reviews=channel.reviewPeer??await ImageReviews.open(config.stateRoot,arkAssets({accessKey:process.env.VOLCENGINE_ACCESS_KEY_ID,secretKey:process.env.VOLCENGINE_SECRET_ACCESS_KEY,project:config.assets?.project??'default',realGroupId:config.assets?.realGroupId,generationIdentity}),{ttlMS:(config.assets?.validDays??7)*86400000,capacity:config.assets?.capacity??50});
 if(config.cli){
  const binding=openCLI({...config.cli,stateRoot:config.stateRoot});
  login=new JimengLogin({command:binding.command,reconnect:()=>connectCLI(true)});
  channel.subscriptionLogin=login;
 }
 if(recoverCLI){
  drivers.cli={supports(){throw new ChannelError('cli_account_unavailable');}};
 }else if(config.cli)await connectCLI();
 service=await startServer({channel,token,port:config.port??0});
 channel.startReconciliation();
} catch(error) {login?.close();await channel.close();throw error;}
if(recoverCLI){
 const recheck=()=>void connectCLI().catch(()=>{});
 cliTimer=setInterval(recheck,60_000).unref();
 recheck();
}
console.log(JSON.stringify({version:channelVersion,url:service.url,cliConfigured:cliReady,apiConfigured:!!key,
 seedAudioConfigured:drivers.audio.supports({model:seedAudioModel})}));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;if(cliTimer)clearInterval(cliTimer);login?.close();await service.close();});
