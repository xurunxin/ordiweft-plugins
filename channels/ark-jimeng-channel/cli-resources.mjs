import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ChannelError} from './channel.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
export class CLIResources {
 constructor(root,driver){this.root=path.join(root,'cli-resources');this.driver=driver;this.serial=Promise.resolve();}
 async locked(work){const prior=this.serial;let done;this.serial=new Promise(resolve=>done=resolve);await prior;try{return await work()}finally{done()}}
 async request(input){return this.locked(async()=>{
  if(typeof input.submit!=='boolean')throw new ChannelError('invalid_review_request');
  const {actor,digest}=input;
  if(!/^[a-f0-9]{64}$/.test(actor??'')||!/^[a-f0-9]{64}$/.test(digest??''))throw new ChannelError('invalid_review_request');
  const scope=this.driver.identity,key=sha(JSON.stringify([scope,actor,digest]));
  const directory=path.join(this.root,key);let record;
  try{record=JSON.parse(await fs.readFile(path.join(directory,'receipt.json'),'utf8'))}catch(e){if(e.code!=='ENOENT')throw new ChannelError('cli_resource_unconfirmed')}
  if(input.submit&&input.scope!==scope)throw new ChannelError('review_account_changed');
  if(input.submit&&!record){
   const bytes=Buffer.from(input.data??'','base64');
   if(!bytes.length||bytes.length>=30*1000*1000||sha(bytes)!==digest||bytes.toString('base64')!==input.data)throw new ChannelError('input_invalid');
   await fs.mkdir(directory,{recursive:true,mode:0o700});
   if((await fs.lstat(directory)).isSymbolicLink())throw new ChannelError('unsafe_review_directory');
   const intent=path.join(directory,'intent.json');
   let file;try{file=await fs.open(intent,'wx',0o600)}catch{record={submission:'unknown'}}
   if(file){
    try{await file.writeFile(JSON.stringify({scope,digest}));await file.sync()}finally{await file.close()}
    const response=await this.driver.prepareResource({bytes,mime:input.mime,digest});
    if(!response||typeof response.assetId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(response.assetId))throw new ChannelError('cli_resource_unconfirmed');
    record={assetId:response.assetId,submission:'accepted'};
    const receipt=await fs.open(path.join(directory,'receipt.json'),'wx',0o600);try{await receipt.writeFile(JSON.stringify(record));await receipt.sync()}finally{await receipt.close()}
   }
  }
  if(!record){try{await fs.access(path.join(directory,'intent.json'));record={submission:'unknown'}}catch{}}
  let status='unknown';
  if(record?.assetId){const out=await this.driver.resourceState(record.assetId);status=out.status==='ready'?'ready':out.status==='processing'?'processing':'unknown';}
  return {channel:'cli',scope,supported:false,canPrepare:true,status,submission:record?.submission??'not_submitted'};
 });}
 async references({actor,inputs}){return this.locked(async()=>{
  const references={};
  for(const source of inputs?.image??[]){
   const match=/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/.exec(source);if(!match)continue;
   const digest=sha(Buffer.from(match[1],'base64')),key=sha(JSON.stringify([this.driver.identity,actor,digest]));
   let record;try{record=JSON.parse(await fs.readFile(path.join(this.root,key,'receipt.json'),'utf8'))}catch(e){
    if(e.code!=='ENOENT')throw new ChannelError('cli_resource_unconfirmed');
    try{await fs.access(path.join(this.root,key,'intent.json'))}catch(intentError){if(intentError.code==='ENOENT')continue;throw new ChannelError('cli_resource_unconfirmed')}
    throw new ChannelError('cli_resource_unconfirmed');
   }
   if(!/^[A-Za-z0-9_-]{1,256}$/.test(record.assetId??''))throw new ChannelError('cli_resource_unconfirmed');
   const state=await this.driver.resourceState(record.assetId);
   if(state.status!=='ready')throw new ChannelError('cli_resource_unconfirmed');
   references[digest]='resource:'+record.assetId;
  }
  return references;
 });}
}
