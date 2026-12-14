// Only keep known primitives. No HTML, URLs, arbitrary SVG, or download credentials.
const finite=n=>typeof n==='number'&&Number.isFinite(n)
const unit=n=>finite(n)&&n>=0&&n<=1
export function drawing(raw,strict=false){
 if(!raw)return []
 try{
  if(typeof raw!=='string'||raw.length>128000)throw Error('size')
  const list=JSON.parse(raw)
  if(!Array.isArray(list)||list.length>80)throw Error('shapes')
  let budget=4096
  return list.map(s=>{
   const {type,stroke,data}=s
   if(!s.useRatio||typeof stroke!=='string'||!/^#[0-9a-f]{6}$/i.test(stroke))throw Error('style')
   const shape={type,stroke,useRatio:true}
   if(type==='path'){
    if(!Array.isArray(data)||!data.length||(budget-=data.length)<0)throw Error('path')
    shape.data=data.map(p=>{
     if(!Array.isArray(p)||!unit(p[0])||!unit(p[1]))throw Error('point')
     return [p[0],p[1]]
    })
   }else{
    const {x,y,x2,y2}=data
    if(!['rect','arrow','text'].includes(type)||![x,y,x2,y2].every(unit))throw Error('geometry')
    shape.data={x,y,x2,y2}
    if(type==='text'){
     if(typeof data.text!=='string'||data.text.length>500)throw Error('text')
     shape.fontSize=shape.data.fontSize=Math.min(80,Math.max(8,Number(data.fontSize)||16))
     shape.data.text=data.text
    }
   }
   if(type!=='text')shape.strokeWidth=Math.max(1,Math.min(24,Number(s.strokeWidth)||3))
   return shape
  })
 }catch{
  if(strict)throw Error('标注格式不受支持')
  return []
 }
}
export function newComment(a){
 const {begin,end}=a
 if(!Number.isSafeInteger(begin)||!Number.isSafeInteger(end)||begin<0||end<begin||end>86400000)throw Error('invalid range')
 const text=String(a.text??'').trim(),shapes=drawing(a.annotation,true)
 if(!text&&!shapes.length||text.length>1800)throw Error('invalid content')
 return {begin,end,text,annotation:shapes.length?JSON.stringify(shapes):'',tag_id:[],attachments_asset_ids:[],mentions:{},is_private:0}
}
export function details(n){
 const attachmentCount=Array.isArray(n.attachments)?n.attachments.length:0
 const shapes=drawing(n.annotation)
 const timed=n.begin!=null&&Number(n.begin)>=0
 return {
  timed,kind:!timed?'general':Number(n.end)>Number(n.begin)?'range':'point',
  annotated:!!n.annotation&&n.annotation!=='[]',shapes,attachmentCount,
  attachments:attachmentCount?n.attachments.slice(0,10).map(a=>({name:String(a?.title||'附件').slice(0,120),mime:String(a?.file?.mime||'').slice(0,64)})):[],
  remoteCompleted:!!n.completed
 }
}
