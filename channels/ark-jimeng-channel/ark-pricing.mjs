// Reviewed public online tariffs, not account discounts or a settlement receipt.
// Sources: docs.volcengine.com/docs/ark/model-pricing and /seedance-2-5.
// The review lifetime travels with this independently installed service.
const reviewedAt=Date.parse('2026-11-15T00:00:00+08:00');
const flashReviewedAt=Date.parse('2026-11-18T00:00:00+08:00');
const miniReviewedAt=Date.parse('2026-11-27T00:00:00+08:00');
const validUntil=Date.parse('2026-12-15T00:00:00+08:00');
const dimensions={
 '480p':{'16:9':[854,480],'4:3':[752,560],'1:1':[640,640],'3:4':[560,752],'9:16':[480,854],'21:9':[992,432]},
 '720p':{'16:9':[1280,720],'4:3':[1112,834],'1:1':[960,960],'3:4':[834,1112],'9:16':[720,1280],'21:9':[1470,630]},
 '1080p':{'16:9':[1920,1080],'4:3':[1664,1248],'1:1':[1440,1440],'3:4':[1248,1664],'9:16':[1080,1920],'21:9':[2206,946]}
};

export function quoteArkBody(body){
 const now=Date.now();
 const unknown={known:false};
 if(now<reviewedAt||now>=validUntil)return unknown;
 let amount;
 const flash=body.model==='doubao-seedance-2-5-flash-261115';
 const mini=body.model==='doubao-seedance-2-0-mini-260615';
 if(flash&&now<flashReviewedAt)return unknown;
 if(mini&&now<miniReviewedAt)return unknown;
 if(mini||flash||body.model==='doubao-seedance-2-5-260628'){
  if(Object.keys(body).some(k=>!['model','content','resolution','ratio','duration','draft','output_format','watermark','seed','generate_audio','service_tier','omni_reference_task_type'].includes(k)))return unknown;
  if(!Array.isArray(body.content)||body.content.some(c=>c.type!=='text')||body.service_tier&&body.service_tier!=='default'||body.frames!==undefined||body.omni_reference_task_type&&body.omni_reference_task_type!=='reference')return unknown;
  const resolution=body.resolution??'720p',size=dimensions[resolution]?.[body.ratio];
  if(mini&&(body.ratio!=='16:9'||resolution!=='720p'||body.draft===true||body.duration>15))return unknown;
  if(!size||flash&&(!['480p','720p'].includes(resolution)||body.draft===true)||!Number.isInteger(body.duration)||body.duration<4||body.duration>30)return unknown;
  const tokens=body.duration*size[0]*size[1]*24/1024;
  const rate=mini?23:flash?46:resolution==='1080p'?77:70;
  amount=tokens*rate/1e6;
 }else{
  if(Object.keys(body).some(k=>!['model','prompt','size','response_format','stream','watermark','seed','output_format','image','tools','background','optimize_prompt_options','layer_decomposition','layer_decomposition_options','sequential_image_generation','sequential_image_generation_options'].includes(k)))return unknown;
  if(body.background!==undefined&&!['auto','opaque'].includes(body.background)||body.output_format!==undefined&&!['png','jpeg'].includes(body.output_format))return unknown;
  if(body.optimize_prompt_options!==undefined&&JSON.stringify(body.optimize_prompt_options)!=='{"mode":"standard"}')return unknown;
  if(body.layer_decomposition_options!==undefined&&body.layer_decomposition!==false)return unknown;
  if(body.image?.length||body.tools?.length||body.layer_decomposition===true||body.sequential_image_generation&&body.sequential_image_generation!=='disabled'||body.sequential_image_generation_options!==undefined)return unknown;
  const [w,h]=typeof body.size==='string'?body.size.split('x').map(Number):[];
  const pixels=Number.isFinite(w)&&Number.isFinite(h)?w*h:{'1K':1048576,'1.5K':2359296,'2K':4194304,'3K':9437184,'4K':16777216}[body.size];
  if(!Number.isFinite(pixels)||pixels<921600)return unknown;
  if(body.model==='doubao-seedream-5-5-261028'&&pixels<=4630000)amount=pixels<=2610000?0.13:0.23;
  else if(body.model==='doubao-seedream-5-0-pro-260628'&&pixels<=4630000)amount=pixels<=2610000?0.3:0.6;
  else if(body.model==='doubao-seedream-5-0-flash-260915'&&pixels<=4630000)amount=0.12;
  else if(body.model==='doubao-seedream-4-5-251128'&&pixels<=16777216)amount=0.25;
  else if(body.model==='doubao-seedream-4-0-250828'&&pixels<=16777216)amount=0.2;
 }
 if(!Number.isFinite(amount)||amount<0)return unknown;
 const source=mini?'ark.public-tariff.2026-11-27':flash?'ark.public-tariff.2026-11-18':'ark.public-tariff.2026-11-15';
 return {known:true,amount:Math.round(amount*1e6)/1e6,currency:'CNY',source,expiresAt:Math.min(now+60000,validUntil)};
}
