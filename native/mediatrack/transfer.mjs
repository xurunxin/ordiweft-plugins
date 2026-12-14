// Only persist numeric samples, never storage URLs, file bodies or headers.
export function transferMeter(total,publish,now=Date.now){
 let phase='',last=0,loaded=0,rate=0,window=[]
 return (next,value=0)=>{
  const stamp=now()
  if(phase!==next){
   phase=next;last=stamp;loaded=rate=0;window=[[stamp,0]]
   publish({phase,total,loaded,rate,updatedAt:stamp})
  }
  if(!Number.isSafeInteger(value)||value<=loaded||total&&value>total)return
  const ms=stamp-last
  if(ms<400&&value!==total)return
  // Ignore connection setup for the provider estimate. Smooth a rolling
  // window, not a single progress burst after a stalled PUT.
  if(next==='uploading'&&!loaded&&ms>1200)window=[[stamp,value]]
  while(window.length>1&&window[1][0]<stamp-6000)window.shift()
  const [start,from]=window[0],duration=stamp-start
  const sample=duration>0?(value-from)*1000/duration:0
  if(duration>=400)rate=Math.round(rate?rate*.75+Math.min(rate*1.5,Math.max(rate*.5,sample))*.25:sample)
  window.push([stamp,value])
  loaded=value;last=stamp
  publish({phase,total,loaded,rate,updatedAt:stamp})
 }
}

// Runs only on the short-lived uploader page. Count the highest observed
// offset for each numbered part so that retries do not inflate the total.
export function watchFileTransfers(size){
 if(window!==window.top)return
 const {open,send}=XMLHttpRequest.prototype,parts=new Map(),requests=new WeakMap()
 let bytes=0,last=0
 XMLHttpRequest.prototype.open=function(method,target,...rest){
  requests.delete(this)
  if(String(method).toUpperCase()==='PUT'){
   const params=new URL(target,location.href).searchParams
   requests.set(this,params.get('partNumber')||params.get('partnumber')||'')
  }
  return open.call(this,method,target,...rest)
 }
 XMLHttpRequest.prototype.send=function(body){
  const part=requests.get(this)
  const length=body instanceof Blob?body.size:body?.byteLength
  if(part!==undefined&&length>0&&length<=size&&(length===size||/^[1-9]\d{0,4}$/.test(part))){
   const update=e=>{
    const prev=parts.get(part)||0
    if(!e.lengthComputable||e.total!==length||e.loaded<=prev||bytes+e.loaded-prev>size)return
    bytes+=e.loaded-prev;parts.set(part,e.loaded)
    if(bytes===size||Date.now()-last>=250){
     last=Date.now()
     window.reportFileBytes(bytes).catch(()=>{})
    }
   }
   this.upload.addEventListener('progress',update)
   this.addEventListener('loadend',()=>this.upload.removeEventListener('progress',update),{once:true})
  }
  return send.apply(this,arguments)
 }
}
