import fs from 'node:fs/promises';
import {Channel} from './channel.mjs';
import {officialDriver,subscriptionDriver} from './drivers.mjs';
import {startServer} from './server.mjs';
import {version} from './contract.mjs';
const config=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const drivers={api:officialDriver({imageAudioKey:process.env.MINIMAX_IMAGE_AUDIO_API_KEY??'',videoKey:process.env.MINIMAX_VIDEO_API_KEY??'',regenerationSource:config.regenerationSource??'base_video'})};
if(config.subscriptionTokenFile){
 const token=(await fs.readFile(config.subscriptionTokenFile,'utf8')).trim();
 drivers.subscription=subscriptionDriver({token,userID:config.subscriptionUserID,groupID:config.subscriptionGroupID,clientVersion:config.subscriptionClientVersion,ratePlan:config.subscriptionRatePlan});
}
const channel=await Channel.open({root:config.stateRoot,drivers,subscriptionConcurrency:config.subscriptionConcurrency??3});
let service;
try{service=await startServer({channel,token:process.env.ORDIWEFT_MINIMAX_CHANNEL_TOKEN??'',port:config.port??0});channel.startReconciliation();}
catch(e){await channel.close();throw e;}
console.log(JSON.stringify({version,url:service.url,subscriptionConfigured:!!drivers.subscription}));
let closing=false;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await service.close();});
