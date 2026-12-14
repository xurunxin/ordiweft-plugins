import {createHash} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {VideoParts,validTitle} from './parts.mjs'
import {transferMeter} from './transfer.mjs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {newComment} from './annotations.mjs'
import {GuestLinks} from './guest.mjs'

const key=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const writes=new Set(['create_comment','reply_comment','create_project','upload_video','set_todo_status','link_asset','unlink_asset'])
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v)
export class ReviewService {
 constructor(db,browser,store){
  this.parts=new VideoParts(db,store)
  this.db=db
  this.browser=browser
  this.active=new Map()
  this.guests=new GuestLinks(db,browser.browser)
 }
 async call(op,input,stream){
  const {actor,canvas,account,requestId,arguments:a}=input
  if(!id(actor)||!id(canvas)||!id(requestId)&&op!=='account')throw Error('invalid')
  const guest=this.guests.account(actor,canvas)
  if(op==='account')return guest??this.browser.account(actor)
  if(op==='import_review'||guest)return this.guests.call(op,input)
  if(op==='login'||op==='login_status')return this.browser.login(actor,op==='login',a.teamId,a.consent)
  const current=this.browser.account(actor)
  if(!account||account!==current.revision)return {error:'请重新连接分秒帧账号',expired:true}
  if(op==='disconnect'){await this.browser.disconnect(actor);return {}}
  const scope=key(actor,current.identity||account,canvas)
  const operation=key(scope,requestId)
  if(op==='get_upload_status'||op==='cancel_upload'){
   const k=key(scope,a.requestId)
   if(op==='cancel_upload'){
    this.active.get(k)?.abort()
    if(!this.parts.busy.has(k)&&this.db.get('stage',k)){
     await this.parts.discard(k)
     return {state:'cancelled'}
    }
   }
   return this.db.get('receipt',k)??this.db.get('stage',k)??{state:'missing'}
  }
  if(op==='list_uploads'){
   const rows=this.db.list('receipt',scope).filter(x=>x.op==='upload_video').slice(-20)
   const staged=this.db.list('stage',scope).filter(x=>!this.db.get('receipt',key(scope,x.requestId)))
   return {items:rows.concat(staged)}
  }
  if(op==='upload_video'&&a.offset!==undefined){
   const existing=this.db.get('receipt',operation)
   if(existing)return existing
   if(this.parts.busy.has(operation))return {error:'正在处理该文件，请稍后核对进度'}
   this.parts.busy.add(operation)
   try{
    const {row,source}=await this.parts.accept(operation,scope,requestId,a,stream)
    if(!source)return row
    // Once all bytes are here, browser disconnects no longer own this job.
    // The normal receipt claim, provider guard, explicit stop and suspend still apply.
    const {title,projectId,folderId}=row
    return await this.call(op,{...input,signal:undefined,assembled:true,arguments:{title,projectId,folderId}},source)
   }finally{
    if(this.db.get('receipt',operation))await this.parts.discard(operation).catch(()=>{})
    this.parts.busy.delete(operation)
   }
  }
  const previewScope=key(scope,account,a.projectId,a.videoId)
  if(op==='preview_chunk'||op==='preview_close'){
   const slot=this.browser.live.get(actor)
   const session=slot?.previews.sessions.get(a.session)
   if(!session||session.scope!==previewScope)return {error:'预览已结束'}
   if(op==='preview_close'){await slot.previews.close(a.session);return {}}
   const group=key(canvas,this.db.get('account',actor).team)
   if(!this.db.get('link',key(group,a.projectId,a.videoId))){
    await slot.previews.close(a.session)
    return {error:'关联已移除'}
   }
   slot.used=Date.now()
   return slot.previews.next(previewScope,a.session,async()=>{
    const client=await this.browser.client(actor,account)
    return !!client&&await client.visible(a.projectId,a.videoId)
   })
  }
  const remote=await this.browser.client(actor,account)
  if(!remote){if(this.browser.account(actor).revision===account)await this.browser.disconnect(actor);return {error:'会话已过期，请重新登录',expired:true}}
  const team=remote.team
  const group=key(canvas,team)
  const reader=key(actor,current.identity||account)
  const linkKey=key(group,a.projectId,a.videoId)
  const link=this.db.get('link',linkKey)
  const allowed=async row=>{
   if(!row)return false
   try{return await remote.visible(row.projectId,row.videoId)}catch{return false}
  }
  if(op==='list_projects')return {items:await remote.projects(),team}
  if(op==='list_assets')return remote.assets(a.projectId,a.folderId)
  if(op==='preview_seek'||op==='create_comment'){
   if(!await allowed(link))return {error:'素材已不可见'}
   if(op==='preview_seek')return this.browser.live.get(actor).previews.seek(previewScope,a)
  }
  if(op==='list_reviews'||op==='list_todos'){
   const items=[],videos=[]
   let partial=false
   for(const row of this.db.list('link',group)){
    if(a.videoId&&a.videoId!==row.videoId)continue
    if(!await allowed(row)){partial=true;continue}
    videos.push(row)
    try{
     const comments=await remote.comments(row.videoId)
     for(const note of comments){
      const k=key(group,row.videoId,note.id)
      const status=this.db.get('todo',k)
      const marker=key(note.text,note.count,note.updated,note.begin,note.end,note.shapes,note.attachments)
      const unread=this.db.get('seen',key(reader,k))?.marker!==marker
      items.push({...note,projectId:row.projectId,videoId:row.videoId,done:!!status?.done,unread,marker})
     }
    }catch{partial=true}
   }
   return {videos,items:items.sort((a,b)=>a.begin-b.begin),partial}
  }
  const todo=key(group,a.videoId,a.commentId)
  if(op==='preview_frame'||op==='get_thread'||op==='mark_read'||op==='reply_comment'||op==='set_todo_status'||op==='unlink_asset'){
   if(!await allowed(link))return {error:'素材已不可见'}
   if(op!=='unlink_asset'){
    const notes=await remote.comments(a.videoId)
    const note=notes.find(n=>n.id===a.commentId)
    if(!note)return {error:'原批注已变化'}
    if(op==='preview_frame')return remote.frame(a.projectId,a.videoId,note.begin)
   }
   if(op==='get_thread')return {items:await remote.replies(a.commentId)}
   if(op==='mark_read'){this.db.put('seen',key(reader,todo),{marker:a.marker});return {}}
  }
  if(!writes.has(op))throw Error('unsupported')
  const receipt={scope,op,requestId,at:Date.now(),state:'pending',title:a.title}
  if(!this.db.claim('receipt',operation,receipt))return this.db.get('receipt',operation)
  const save=update=>{Object.assign(receipt,update);this.db.put('receipt',operation,receipt);return receipt}
  const bind=async(videoId,title,assetId,nodeId)=>{
   if(!id(videoId)||!await remote.visible(a.projectId,videoId))throw Error('unconfirmed')
   const k=key(group,a.projectId,videoId)
   const row={scope:group,projectId:a.projectId,videoId,title,assetId,nodeId}
   this.db.put('link',k,row)
   return {videoId,title}
  }
  let dispatched=false,received=false
  const guard=()=>{
   if(this.browser.account(actor).revision!==account||!received&&input.signal?.aborted)throw Error('stale')
   dispatched=true
  }
  try{
   let result
   switch(op){
    case 'create_comment':{
     const payload=newComment(a)
     guard();result=await remote.publish(a.videoId,payload);break
    }
    case 'create_project':
     guard(); result=await remote.create(a.title);break
    case 'reply_comment':
     guard(); result=await remote.reply(a.commentId,a.text);break
    case 'set_todo_status':
     guard();this.db.put('todo',todo,{done:a.done});result={done:a.done};break
    case 'unlink_asset':
     guard();this.db.remove('link',linkKey);result={removed:true};break
    case 'link_asset':{
     const video=await remote.video(a.projectId,a.videoId)
     guard();result=await bind(a.videoId,video.title);break
    }
    case 'upload_video':{
     if(!stream||!validTitle(a.title))return save({state:'failed',error:'请使用有效的视频文件名及扩展名'})
     const dir=await mkdtemp(join(tmpdir(),'ow-review-'))
     const path=join(dir,a.title)
     const ctrl=new AbortController()
     this.active.set(operation,ctrl)
     input.signal?.addEventListener('abort',()=>{if(!received)ctrl.abort()},{once:true})
     try{
      if(input.signal?.aborted)ctrl.abort()
      ctrl.signal.throwIfAborted()
      let bytes=0
      const total=Number(stream.headers?.['content-length']||0)
      if(!Number.isSafeInteger(total)||total<0||total>4*1024**3)return save({state:'failed',error:'请选择不超过 4 GiB 的视频'})
      const receive=transferMeter(total,sample=>save({...sample,bytes}))
      if(input.assembled)save({phase:'preparing',bytes:total,total,loaded:0,updatedAt:Date.now()})
      else receive('receiving')
      const hash=createHash('sha256')
      stream.on('data',chunk=>{
       hash.update(chunk);bytes+=chunk.length
       if(bytes>4*1024**3)ctrl.abort()
       if(!input.assembled)receive('receiving',bytes)
      })
      await pipeline(stream,createWriteStream(path,{flags:'wx',mode:0o600}),{signal:ctrl.signal})
      if(!bytes||total&&total!==bytes||a.assetId&&hash.digest('hex')!==a.sha256)throw Error('mismatch')
      received=true
      const report=transferMeter(bytes,sample=>save({...sample,bytes}))
      report('preparing')
      const video=await remote.upload(a,path,ctrl.signal,guard,report)
      report('binding')
      result=await bind(video.id,video.title,a.assetId,a.nodeId)
     }catch(e){
      if(ctrl.signal.aborted&&!dispatched)return save({state:'cancelled'})
      throw e
     }finally{this.active.delete(operation);await rm(dir,{recursive:true,force:true})}
     break
    }
   }
   return save({state:'completed',result})
  }catch{
   return save(dispatched?{state:'unknown',error:'结果待核对，未重发'}:{state:'failed',error:'操作未提交，请核对目标、账号及权限'})
  }
 }
}
