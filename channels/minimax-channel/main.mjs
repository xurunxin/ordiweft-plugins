import fs from 'node:fs/promises';
import {Channel} from './channel.mjs';
import {officialDriver,subscriptionDriver} from './drivers.mjs';
import {startServer} from './server.mjs';
import {version} from './contract.mjs';
import {resolveSubscriptionIdentity} from './subscription-identity.mjs';
import {SubscriptionTokenKeeper} from './subscription-token.mjs';
const config=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const drivers={api:officialDriver({imageAudioKey:process.env.MINIMAX_IMAGE_AUDIO_API_KEY??'',videoKey:process.env.MINIMAX_VIDEO_API_KEY??'',regenerationSource:config.regenerationSource??'base_video'})};
let tokenKeeper;
const channel=await Channel.open({root:config.stateRoot,drivers,subscriptionConcurrency:config.subscriptionConcurrency??3});
if(config.compatibilityOnly!==undefined&&typeof config.compatibilityOnly!=='boolean')throw Error('invalid_compatibility_mode');
channel.compatibilityOnly=config.compatibilityOnly===true;
let service;
try {
if(config.subscriptionTokenFile){
 await channel.lockCredential(config.subscriptionTokenFile);
 const token=(await fs.readFile(config.subscriptionTokenFile,'utf8')).trim();
 const identity=await resolveSubscriptionIdentity({root:config.stateRoot,token,userID:config.subscriptionUserID,groupID:config.subscriptionGroupID});
 drivers.subscription=subscriptionDriver({token,userID:config.subscriptionUserID,groupID:config.subscriptionGroupID,clientVersion:config.subscriptionClientVersion,ratePlan:config.subscriptionRatePlan,identity});
 tokenKeeper=new SubscriptionTokenKeeper({driver:drivers.subscription,tokenFile:config.subscriptionTokenFile,token,appVersion:config.subscriptionClientVersion??'4.0.24'});
}
if(tokenKeeper){
 channel.credentialKeeper=tokenKeeper;
 channel.subscriptionCredentialUpdater=token=>tokenKeeper.update(token);
}
service=await startServer({channel,token:process.env.ORDIWEFT_MINIMAX_CHANNEL_TOKEN??'',port:config.port??0});channel.startReconciliation();tokenKeeper?.start();}
catch(e){tokenKeeper?.dispose();await channel.close();throw e;}
console.log(JSON.stringify({version,url:service.url,subscriptionConfigured:!!drivers.subscription}));
let closing=false;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;tokenKeeper?.dispose();await service.close();});
