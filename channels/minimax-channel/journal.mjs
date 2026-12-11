import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ChannelError,canonical,hash,modelID} from './contract.mjs';

const stableFields=['request','receipt','originalObservation','submitRateLimit','pollRateLimit'];
const legacyFields=[...stableFields,'regeneration'];
export const draftLifetimeMS=7*86400000;
const schema=`PRAGMA synchronous=FULL;
 PRAGMA auto_vacuum=INCREMENTAL;
 CREATE TABLE observations(job TEXT NOT NULL,sequence INTEGER NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(job,sequence));
 CREATE TABLE payloads(digest TEXT PRIMARY KEY,body TEXT NOT NULL,expires_at INTEGER);
 CREATE INDEX payload_expiration ON payloads(expires_at) WHERE expires_at IS NOT NULL;`;

function requestIdentity(request){
 const p=request.parameters;
 const parameters=modelID(request)==='asr-1.0'?{source_duration_ms:p?.source_duration_ms}
  :{regeneration_draft:p?.regeneration_draft===true||undefined,resolution:p?.regeneration_draft===true?p.resolution:undefined};
 return {actor:request.actor,model:request.model,count:request.count,parameters};
}

function* snapshots(db,legacyOnly=false){
 const rows=db.prepare('SELECT job,sequence,body,digest FROM observations ORDER BY job,sequence').iterate();
 let latest;
 for(const row of rows){
  const record=JSON.parse(row.body),prior=latest?.id===row.job?latest:undefined;
  const supported=record.version===1||!legacyOnly&&record.version===2;
  const originalDigest=prior?.digest??(record.version===1?hash(canonical(record.request)):record.digest);
  if(!supported||record.id!==row.job||record.sequence!==row.sequence||
    hash(row.body)!==row.digest||record.sequence!==(prior?.sequence??0)+1||record.previous!==(prior?.journalHash??null)||
    !/^[a-f0-9]{64}$/.test(record.digest)||record.digest!==originalDigest)throw new ChannelError('invalid_journal');
  if(prior)for(const field of record.version===1?legacyFields:stableFields)if(!Object.hasOwn(record,field)&&Object.hasOwn(prior,field))record[field]=prior[field];
  if(latest&&!prior)yield latest;
  latest={...record,journalHash:row.digest};
 }
 if(latest)yield latest;
}

export function readRecords(db){
 return snapshots(db);
}

function payloadReference(db,value,expiresAt=null){
 const body=canonical(value),digest=hash(body);
 db.prepare(`INSERT INTO payloads(digest,body,expires_at) VALUES(?,?,?) ON CONFLICT(digest) DO UPDATE SET expires_at=
 CASE WHEN payloads.expires_at IS NULL OR excluded.expires_at IS NULL THEN NULL ELSE MAX(payloads.expires_at,excluded.expires_at) END
 WHERE payloads.expires_at IS NOT excluded.expires_at`).run(digest,body,expiresAt);
 return digest;
}

export function readPayload(db,digest){
 const row=db.prepare('SELECT body FROM payloads WHERE digest=? AND (expires_at IS NULL OR expires_at>?)').get(digest,Date.now());
 if(!row||hash(row.body)!==digest)throw new ChannelError('original_payload_unavailable');
 return JSON.parse(row.body);
}

function mediaReference(db,media){
 return media?.some(item=>typeof item.data==='string')?media.map(item=>{
  const {data,...metadata}=item;
  return typeof data==='string'?{...metadata,dataRef:payloadReference(db,data)}:item;
 }):media;
}

function receiptReference(db,receipt,draftExpires){
 if(!receipt||!Object.hasOwn(receipt,'input')&&!Object.hasOwn(receipt,'originalResponse'))return receipt;
 const {input,originalResponse,...result}=receipt;
 if(input&&draftExpires>Date.now())result.inputRef=payloadReference(db,input,draftExpires);
 if(typeof originalResponse==='string')result.originalResponseRef=payloadReference(db,originalResponse);
 return result;
}

export function appendRecord(db,next,previous){
 const {journalHash,regeneration,...record}=next;
 const request=record.request===previous?.request?record.request:requestIdentity(record.request);
 const draftExpires=modelID(request)==='MiniMax-H3'&&request.parameters?.regeneration_draft&&request.parameters?.resolution==='768P'&&
  !['failed','rejected'].includes(record.state)?record.createdAt+draftLifetimeMS:0;
 const receipt=receiptReference(db,record.receipt,draftExpires);
 const rejection=record.rejection?.receipt?{...record.rejection,receipt:receiptReference(db,record.rejection.receipt,0)}:record.rejection;
 let originalObservation=record.originalObservation;
 if(originalObservation?.media)originalObservation={...originalObservation,media:mediaReference(db,originalObservation.media)};
 const compact={...record,request,receipt,rejection,originalObservation,media:mediaReference(db,record.media)};
 const wire={...compact};
 if(previous)for(const field of stableFields)if(wire[field]===previous[field])delete wire[field];
 const body=canonical(wire),digest=hash(body);
 db.prepare('INSERT INTO observations(job,sequence,body,digest) VALUES(?,?,?,?)').run(record.id,record.sequence,body,digest);
 return {...compact,journalHash:digest};
}

export function expireDrafts(db,now=Date.now()){
 const {changes}=db.prepare('DELETE FROM payloads WHERE expires_at<=?').run(now);
 if(changes||db.prepare('PRAGMA freelist_count').get().freelist_count)db.exec('PRAGMA incremental_vacuum(1024)');
}

async function exists(file){
 try{if(!(await fs.lstat(file)).isFile())throw new ChannelError('unsafe_state_directory');return true;}
 catch(error){if(error.code==='ENOENT')return false;throw error;}
}

export async function createJournal(root,legacyPath){
 const compactPath=path.join(root,'journal-compact.sqlite');
 if(await exists(compactPath))throw new ChannelError('journal_already_exists');
 const stage=await fs.mkdtemp(path.join(root,'journal-migration-')),candidate=path.join(stage,'compact.sqlite');
 try{
  const db=new DatabaseSync(candidate);
  try{
   db.exec(schema);
   if(legacyPath){
    const legacy=new DatabaseSync(legacyPath,{readOnly:true});
    try{
     db.exec('BEGIN IMMEDIATE');
     for(const record of snapshots(legacy,true)){
      appendRecord(db,{...record,version:2,sequence:1,previous:null,legacySequence:record.sequence,legacyJournalHash:record.journalHash});
     }
     db.exec('COMMIT');
    }finally{legacy.close();}
   }
  }finally{db.close();}
  await fs.rename(candidate,compactPath);
 }finally{
  await fs.rm(candidate,{force:true});
  await fs.rmdir(stage);
 }
 return new DatabaseSync(compactPath);
}

export async function openJournal(root){
 const legacyPath=path.join(root,'journal.sqlite'),compactPath=path.join(root,'journal-compact.sqlite');
 if(await exists(compactPath))return new DatabaseSync(compactPath);
 return createJournal(root,await exists(legacyPath)?legacyPath:undefined);
}
