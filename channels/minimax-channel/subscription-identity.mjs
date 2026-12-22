import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonical,hash,ChannelError} from './contract.mjs';
import {subscriptionAccountID} from './token.mjs';

const validIdentity=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function legacySubscriptionIdentity({token,userID,groupID}){
 return hash(canonical({userID,groupID:groupID??null,credential:hash(token)}));
}
export function stableSubscriptionIdentity({userID,groupID,accountID}){
 return hash(canonical({version:1,userID,groupID:groupID??null,accountID}));
}
// Keeps the host-bound connection identity stable across token renewals and
// re-logins of the same MiniMax Design account and space. Upgrading with an
// existing token first preserves the legacy credential-derived identity so
// current channel grants keep matching.
export async function resolveSubscriptionIdentity({root,token,userID,groupID}){
 if(typeof root!=='string'||!path.isAbsolute(root))throw new ChannelError('state_directory_required');
 const accountID=subscriptionAccountID(token);
 const key={userID,groupID:groupID??null,accountID};
 const file=path.join(root,'subscription-identity.json');
 let stored;
 try{
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2048)throw new ChannelError('unsafe_subscription_identity');
  const value=JSON.parse(await fs.readFile(file,'utf8'));
  if(value&&value.version===1&&validIdentity(value.identity)&&typeof value.userID==='string'&&(value.groupID===null||typeof value.groupID==='string')&&typeof value.accountID==='string')stored=value;
 }catch(error){
  if(error instanceof ChannelError)throw error;
  if(error.code!=='ENOENT')throw error;
 }
 if(stored&&stored.userID===key.userID&&stored.groupID===key.groupID&&stored.accountID===key.accountID)return stored.identity;
 const identity=!stored&&accountID?legacySubscriptionIdentity({token,userID,groupID}):accountID?stableSubscriptionIdentity(key):legacySubscriptionIdentity({token,userID,groupID});
 await fs.mkdir(root,{recursive:true,mode:0o700});
 await writeIdentity(file,{version:1,...key,identity});
 return identity;
}
async function writeIdentity(file,value){
 const temporary=`${file}.${randomUUID()}.tmp`;
 const handle=await fs.open(temporary,'wx',0o600);
 try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}
 await fs.rename(temporary,file);
}
