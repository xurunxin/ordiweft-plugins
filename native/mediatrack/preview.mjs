// Play in the logged-in page. Only a poster and bounded WebM fragments cross the
// sandbox boundary. Do not hand out the account's URLs or CDN credentials.
export class PreviewPool{
 constructor(context,openPlayer){this.context=context;this.openPlayer=openPlayer;this.sessions=new Map()}
 async close(id){
  const slot=this.sessions.get(id)
  if(!slot)return
  this.sessions.delete(id)
  clearTimeout(slot.timer)
  await slot.page.close().catch(()=>{})
 }
 touch(id,slot){
  clearTimeout(slot.timer)
  slot.timer=setTimeout(()=>this.close(id),25000)
  slot.timer.unref()
 }
 async seek(scope,{videoId,session,ms,play}){
  let slot=this.sessions.get(session)
  if(slot&&slot.scope!==scope)throw Error('scope')
  if(!slot){
   if(this.sessions.size>=3)await this.close(this.sessions.keys().next().value)
   slot={scope,page:await this.context.newPage()}
   this.sessions.set(session,slot)
  }
  const page=slot.page
  this.touch(session,slot)
  try{
   if(!slot.target){
    if(this.openPlayer)slot.target=await this.openPlayer(page,videoId)
    else{
     slot.target='https://app.mediatrack.cn/player/'+videoId+'?fileFrom=file'
     await page.goto(slot.target,{waitUntil:'domcontentloaded',timeout:12000})
    }
   }
   const target=slot.target
   const media=page.locator('video:visible')
   await media.waitFor({timeout:9000})
   if(page.url().split('?')[0]!==target.split('?')[0])throw Error('unexpected player')
   const result=await media.evaluate(startPreview,{ms,play})
   slot.checked=Date.now()
   this.touch(session,slot)
   return result
  }catch(e){await this.close(session);throw e}
 }
 async next(scope,id,check){
  const slot=this.sessions.get(id)
  if(!slot||slot.scope!==scope)throw Error('expired')
  try{
   if(Date.now()-slot.checked>10000){
    if(!await check())throw Error('expired')
    slot.checked=Date.now()
   }
   this.touch(id,slot)
   return await slot.page.locator('video:visible').evaluate(async v=>{
    const state=v.__reviewPreview
    if(!state||state.error)throw Error('preview interrupted')
    for(let i=0;i<12&&!state.queue.length&&!state.finished&&!state.error;i++)await new Promise(r=>setTimeout(r,50))
    if(state.error)throw Error('preview interrupted')
    const blob=state.queue.shift()
    if(!blob)return {done:state.finished}
    const limit=384*1024
    if(blob.size>limit)state.queue.unshift(blob.slice(limit))
    const bytes=new Uint8Array(await blob.slice(0,limit).arrayBuffer())
    state.size-=bytes.length
    let binary=''
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
    return {chunk:btoa(binary),done:state.finished&&!state.queue.length}
   },undefined,{timeout:4000})
  }catch(e){await this.close(id);throw e}
 }
}

async function startPreview(v,{ms,play}){
 v.__reviewPreview?.stop()
 v.pause()
 for(let i=0;i<120&&(!Number.isFinite(v.duration)||v.readyState<1);i++)await new Promise(r=>setTimeout(r,50))
 if(!Number.isFinite(v.duration)||!v.videoWidth)throw Error('not ready')
 const duration=Math.round(v.duration*1000)
 const at=Math.max(0,Math.min(duration-1,ms))
 v.currentTime=at/1000
 for(let i=0;i<100&&(v.seeking||v.readyState<2);i++)await new Promise(r=>setTimeout(r,50))
 if(v.seeking||v.readyState<2||Math.abs(v.currentTime*1000-at)>100)throw Error('seek '+at+' at '+v.currentTime+' state '+v.readyState)
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,1152/v.videoWidth,720/v.videoHeight)
 canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale)
 canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
 const frame=canvas.toDataURL('image/jpeg',.78).split(',')[1]
 if(frame.length>950000)throw Error('poster size')
 const result={frame,duration,at,width:canvas.width,height:canvas.height}
 if(!play)return result
 const stream=v.captureStream()
 const mime='video/webm;codecs=vp8'+(stream.getAudioTracks().length?',opus':'')
 const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:1800000,audioBitsPerSecond:96000,videoKeyFrameIntervalDuration:500})
 const stop=()=>{
  v.removeEventListener('ended',stop)
  if(recorder.state!=='inactive')recorder.stop()
  stream.getTracks().forEach(t=>t.stop())
  v.pause()
 }
 const state=v.__reviewPreview={queue:[],size:0,finished:false,stop}
 recorder.ondataavailable=e=>{
  if((state.size+=e.data.size)>5*1024*1024){state.error=true;stop()}
  else if(e.data.size)state.queue.push(e.data)
 }
 recorder.onerror=()=>{state.error=true;stop()}
 recorder.onstop=()=>{state.finished=true}
 v.addEventListener('ended',stop,{once:true})
 v.playbackRate=1
 recorder.start(400)
 await v.play()
 return {...result,mime}
}
