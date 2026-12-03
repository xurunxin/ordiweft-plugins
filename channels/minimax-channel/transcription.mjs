import {ChannelError,hash} from './contract.mjs';

export const asrLanguages=['zh','yue','en','ja','ko','th','vi','id','ms','fil','ar','tr','fr','de','es','it','pt','pl','ru','uk'];
export function transcriptionInput(r){
 const p=r.parameters??{},inputs=r.inputs??{};
 // Host public-url encoding retains an empty placeholder for unpublished audio.
 // It is not another source; an actual URL alongside the fixed bytes is rejected.
 const extraInput=Object.entries(inputs).some(([k,v])=>k!=='audio'&&(k==='audioURLs'?(!Array.isArray(v)||v.length>1||v.some(url=>url!=='')):v?.length));
 if(r.model!=='asr-1.0'||r.prompt||r.count!==1||r.channel!=='api'||Object.keys(p).some(k=>!['language','source_duration_ms'].includes(k))||p.language!==undefined&&p.language!==''&&!asrLanguages.includes(p.language)||!Number.isSafeInteger(p.source_duration_ms)||p.source_duration_ms<1||p.source_duration_ms>500000||inputs.audio?.length!==1||extraInput)throw new ChannelError('asr_input_unsupported');
 const match=/^data:(audio\/(?:wav|x-wav|mpeg|flac|aac|ogg|opus|mp4));base64,([A-Za-z0-9+/]+={0,2})$/.exec(inputs.audio[0]);
 if(!match||match[2].length>Math.ceil(50_000_000/3)*4)throw new ChannelError('asr_input_unsupported');
 const data=Buffer.from(match[2],'base64');
 if(!data.length||data.length>50_000_000||data.toString('base64')!==match[2])throw new ChannelError('asr_input_unsupported');
 return {data,mime:match[1],durationMS:p.source_duration_ms,language:p.language??''};
}

// MiniMax word mode returns timestamped Chinese characters / English words as
// segments. Keep those units intact and derive readable subtitle groups only by
// merging their original boundaries, speaker changes and punctuation.
export function normalizeTranscription(body,maxDurationMS){
 const durationMs=Math.round(body?.duration*1000);
 const units=body?.segments??(body?.text===''&&body?.n_speakers===0?[]:undefined);
 if(typeof body?.duration!=='number'||!Number.isFinite(body.duration)||!Number.isSafeInteger(durationMs)||durationMs<=0||durationMs>maxDurationMS||typeof body.text!=='string'||Buffer.byteLength(body.text)>200000||!Array.isArray(units)||units.length>20000||body.trace_id!==undefined&&(typeof body.trace_id!=='string'||body.trace_id.length>256||/[\x00\r\n]/.test(body.trace_id)))throw new ChannelError('asr_result_unconfirmed');
 const words=[],segments=[];let last=-1;
 for(const s of units){
  const startMs=Math.round(s.start*1000),endMs=Math.round(s.end*1000);
  if(typeof s.start!=='number'||typeof s.end!=='number'||!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs<last||startMs<0||endMs<=startMs||endMs>durationMs||typeof s.text!=='string'||!s.text.trim()||Buffer.byteLength(s.text)>4000||typeof s.speaker!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(s.speaker))throw new ChannelError('asr_result_unconfirmed');
  const word={startMs,endMs,text:s.text,speaker:s.speaker};words.push(word);last=startMs;
  const current=segments.at(-1);
  if(current&&current.speaker===word.speaker&&word.startMs-current.endMs<=650&&Math.max(current.endMs,word.endMs)-current.startMs<=6000&&!/[。！？!?…]$/.test(current.text)&&current.text.length+word.text.length<=120){current.endMs=Math.max(current.endMs,word.endMs);current.text+=word.text}
  else segments.push({...word});
 }
 if(words.map(w=>w.text).join('')!==body.text)throw new ChannelError('asr_result_unconfirmed');
 return {schemaVersion:1,text:body.text,durationMs,granularity:'word',segments,words,requestId:body.trace_id};
}

export async function submitTranscription(r,key,fetcher){
 const input=transcriptionInput(r),form=new FormData();
 const extensions={'audio/wav':'wav','audio/x-wav':'wav','audio/mpeg':'mp3','audio/flac':'flac','audio/aac':'aac','audio/ogg':'ogg','audio/opus':'opus','audio/mp4':'m4a'};
 form.set('model','asr-1.0');form.set('file',new Blob([input.data],{type:input.mime}),'source.'+extensions[input.mime]);form.set('response_format','verbose_json');form.set('timestamp_level','word');form.set('stream','false');
 const response=await fetcher('https://api.minimax.cn/v1/speech_to_text',{method:'POST',headers:{Authorization:'Bearer '+key,...input.language?{language:input.language}:{}},body:form,redirect:'error',signal:AbortSignal.timeout(180000)});
 let bytes=0;const parts=[];for await(const part of response.body??[]){bytes+=part.length;if(bytes>4<<20)throw new ChannelError('asr_result_oversize');parts.push(part)}
 const body=Buffer.concat(parts);
 let raw;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{}
 // Preserve the bounded original response even when normalization fails. A
 // later read can reparse these exact bytes without uploading or paying again.
 const receipt={kind:'transcription',httpStatus:response.status,responseDigest:hash(body),originalResponse:body.toString('base64'),requestId:typeof raw?.trace_id==='string'?raw.trace_id:typeof raw?.request_id==='string'?raw.request_id:undefined};
 if(!response.ok){if([400,401,402,403,413,422,429].includes(response.status))return {submission:'not_submitted',receipt,errorCode:'asr_http_'+response.status};return {receipt,submission:'unknown',observation:{state:'unknown',errorCode:'asr_submission_unknown'}}}
 try{return {receipt,observation:transcriptionObservation(receipt,input.durationMS)}}catch{return {receipt,observation:{state:'unknown',errorCode:'asr_result_unconfirmed'}}}
}

export function transcriptionObservation(receipt,maxDurationMS){
 if(receipt.kind!=='transcription'||receipt.httpStatus<200||receipt.httpStatus>=300||typeof receipt.originalResponse!=='string'||receipt.originalResponse.length>Math.ceil((4<<20)/3)*4)throw new ChannelError('asr_result_unconfirmed');
 const bytes=Buffer.from(receipt.originalResponse,'base64');
 if(bytes.toString('base64')!==receipt.originalResponse||hash(bytes)!==receipt.responseDigest)throw new ChannelError('asr_result_unconfirmed');
 let raw;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{throw new ChannelError('asr_result_unconfirmed')}
 const transcript=normalizeTranscription(raw,maxDurationMS);
 return {state:'done',media:[{kind:'transcript',data:Buffer.from(JSON.stringify(transcript)).toString('base64')}],metadata:{model:'asr-1.0',endpoint:'/v1/speech_to_text',requestId:transcript.requestId,usage:{audioMillis:transcript.durationMs},acousticForcedAlignment:false}};
}
