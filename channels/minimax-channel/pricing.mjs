import {modelID} from './contract.mjs';

// Official list rates reviewed 2026-11-15; unknown media/token facts stay unknown.
export function officialQuote(r){
 const unknown={known:false},p=r.parameters??{},id=modelID(r);
 if(Date.now()>=Date.parse('2026-12-15T00:00:00+08:00'))return unknown;
 if(id==='asr-1.0')return Number.isSafeInteger(p.source_duration_ms)&&p.source_duration_ms>0&&p.source_duration_ms<=500000?{known:true,currency:'CNY',amount:Math.ceil(p.source_duration_ms*2.5/3600000*1000000)/1000000}:unknown;
 const inputs=r.inputs??{},hasReferences=Object.values(inputs).some(v=>v?.length);
 // Standard H3: audio is free and the first five reference images are free.
 // Video references and other models require additional price facts.
 if(hasReferences&&(id!=='MiniMax-H3'||Object.entries(inputs).some(([k,v])=>v?.length&&!['image','audio','audioURLs'].includes(k))))return unknown;
 const rates={'MiniMax-H3':{'768P':0.5,'2K':0.8},'MiniMax-H3-Highspeed':{'480P':0.26,'768P':0.4},'MiniMax-H3-Lite':{'480P':0.16,'768P':0.26}};
 const rate=rates[id]?.[p.resolution];
 if(rate===undefined||!Number.isInteger(p.duration)||p.duration<4||p.duration>15||p.prompt_expansion_mode)return unknown;
 const imageCost=id==='MiniMax-H3'?Math.max(0,(inputs.image?.length??0)-5)*0.2:0;
 return {known:true,currency:'CNY',amount:Math.round((rate*p.duration+imageCost)*1000000)/1000000};
}
export function subscriptionQuote(cost,{ratePlan='unknown',unit}={}){
 const q={supported:true,known:true,route:'subscription',amount:cost,currency:'MINIMAX_CREDIT',observedAt:Date.now(),expiresAt:Date.now()+60000,...unit?{unit}:{}};
 // Workbook 【音频】模型计费 I4: 20 credits = CNY 0.0917.
 // The live account quote already includes membership discounts.
 if(ratePlan==='plus-annual')Object.assign(q,{ratePlan:'minimax-plus-annual',referenceCNY:Math.round(cost*0.004585*1000000)/1000000});
 return q;
}
