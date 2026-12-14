import {randomUUID,createHash} from 'node:crypto'
import {comment} from './client.mjs'
import {PreviewPool} from './preview.mjs'

const digest=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const app='https://app.mediatrack.cn'
const api='https://kayn.api.mediatrack.cn/v1/public/reviews/'
const numeric=id=>typeof id==='string'&&/^\d{1,32}$/.test(id)
const invalid='请使用分秒帧的审阅分享链接'
const denied='审阅链接不可用，请检查有效期和访问权限'
class LinkError extends Error{}
export function parseReview(value,allowShort=true){
 let u
 try{u=new URL(String(value).trim())}catch{throw new LinkError(invalid)}
 if(u.username||u.password||u.hash||u.port||u.protocol!=='https:')throw new LinkError(invalid)
 if(allowShort&&u.hostname==='mdl.ink'&&/^\/[a-zA-Z0-9_-]{4,96}\/?$/.test(u.pathname))return {short:u.origin+u.pathname}
 const match=u.pathname.match(/^\/reviews\/(\d{1,32})(?:\/(\d{1,32}))?\/?$/)
 if(u.origin!==app||!match)throw new LinkError(invalid)
 const invite=u.searchParams.get('inviteid')
 const url=app+'/reviews/'+match[1]
 return {id:match[1],initial:match[2],url,query:invite?'?inviteid='+encodeURIComponent(invite):''}
}

async function resolveReview(request,value){
 const link=parseReview(value)
 if(!link.short)return link
 const res=await request.get(link.short,{maxRedirects:0,timeout:9000})
 try{
  if(![301,302,303,307,308].includes(res.status()))throw new LinkError(denied)
  return parseReview(res.headers().location,false)
 }finally{await res.dispose()}
}

export class GuestReview{
 constructor(context,link,password){
  this.context=context;this.link=link;this.password=password
  this.previews=new PreviewPool(context,async(page,videoId)=>{
   const target=this.link.url+'/'+videoId
   await page.goto(target+this.link.query,{waitUntil:'domcontentloaded',timeout:15000})
   const prompt=page.getByText('请输入访问密码',{exact:true})
   const video=page.locator('video:visible')
   await prompt.or(video).first().waitFor({timeout:12000})
   if(await prompt.isVisible()){
    if(new URL(page.url()).origin!==app||!this.password)throw new LinkError(denied)
    await page.locator('input[type=text]:visible,input[type=password]:visible').fill(this.password,{timeout:3000})
    await page.getByRole('button',{name:'提交',exact:true}).click({timeout:3000})
   }
   return target
  })
  this.used=Date.now()
 }
 async read(path,data){
  const url=api+this.link.id+path
  const options={maxRedirects:0,timeout:12000}
  const response=data?await this.context.request.post(url,{...options,data:{...data,password:this.password}}):await this.context.request.get(url,options)
  try{
   if(!response.ok())throw new LinkError(denied)
   const json=await response.json()
   if(Number(json.code)===10003)throw new LinkError(this.password?'访问密码不正确，请重新输入':'此链接需要访问密码')
   if(!json.data)throw new LinkError(denied)
   return json.data
  }finally{await response.dispose()}
 }
 async catalog(){
  const videos=[],folders=['0'],seen=new Set()
  for(const parent of folders){
   if(folders.length>100)throw new LinkError('目录过多，请使用单个视频的审阅链接')
   for(let page=1;page<=50;page++){
    const params=new URLSearchParams({page,size:600,sort:'rank',password:this.password})
    const data=await this.read('/assets/'+parent+'/children?'+params)
    if(!Array.isArray(data.list))throw new LinkError(denied)
    let added=0
    for(const item of data.list){
     if(!numeric(item.id)||seen.has(item.id))continue
     seen.add(item.id);added++
     if([1,2].includes(Number(item.type)))folders.push(item.id)
     else if(Number(item.type)===0&&(Number(item.category)===1||String(item.file?.mime).startsWith('video/')||/\.(mp4|mov|avi|mkv|webm|m4v)$/i.test(item.title))){
      videos.push({projectId:this.link.id,videoId:item.id,title:String(item.title||'审阅视频').slice(0,240)})
     }
    }
    if(data.list.length<Number(data.size||600))break
    if(!added||page===50)throw new LinkError('目录未加载完整，请缩小分享范围')
   }
  }
  if(this.link.initial)return videos.filter(v=>v.videoId===this.link.initial)
  return videos
 }
 async comments(videos){
  const items=[]
  for(let i=0;i<videos.length;i+=25){
   const ids=videos.slice(i,i+25).map(v=>v.videoId)
   const data=await this.read('/comments',{asset_ids:ids,sort:'begin',mention:false,tag_id:[],filter:{all_comments:true},comment_type:1})
   if(!Array.isArray(data.items)||data.items.length<Number(data.total))throw new LinkError('审阅意见不完整或无查看权限')
   for(const n of data.items){
    if(!ids.includes(n.asset_id)||n.removed_at||n.is_private)continue
    const replies=(n.replies||[]).filter(r=>!r.removed_at&&!r.is_private&&r.asset_id===n.asset_id&&r.parent_id===n.id).map(comment)
    items.push({...comment(n),count:replies.length,videoId:n.asset_id,projectId:this.link.id,replies})
   }
  }
  return items
 }
 async close(){
  for(const id of this.previews.sessions.keys())await this.previews.close(id)
  await this.context.close().catch(()=>{})
 }
}

const permitted=new Set(['list_reviews','list_todos','get_thread','set_todo_status','mark_read','preview_seek','preview_chunk','preview_close'])
export class GuestLinks{
 constructor(db,browser){this.db=db;this.browser=browser;this.sessions=new Map();this.epoch=0}
 key(actor,canvas){return digest('review-link',actor,canvas)}
 account(actor,canvas){
  const saved=this.db.get('guest',this.key(actor,canvas))
  return saved?{revision:saved.revision,label:'审阅链接 · 只读',guest:true,tools:['list_todos','list_reviews','get_thread','set_todo_status']} : null
 }
 async open(saved){
  const context=await this.browser.newContext({locale:'zh-CN',serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:800}})
  try{
   await context.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url())
    if(req.isNavigationRequest()&&req.frame()===req.frame().page().mainFrame()&&u.origin!==app)return route.abort()
    if(u.protocol!=='https:'||!/(^|\.)(mediatrack\.cn|myqcloud\.com|qcloud\.com|tencentcos\.cn)$/.test(u.hostname))return route.abort()
    if(!['GET','HEAD','OPTIONS'].includes(req.method())&&!(req.method()==='POST'&&u.origin==='https://kayn.api.mediatrack.cn'&&/^\/v1\/public\/reviews\/\d+\/comments(?:\/tags)?$/.test(u.pathname)))return route.abort()
    return route.continue()
   })
   const link=saved.link??await resolveReview(context.request,saved.url)
   return new GuestReview(context,link,saved.password)
  }catch(e){await context.close();throw e}
 }
 async stop(k){const old=this.sessions.get(k);this.sessions.delete(k);if(old)await old.close()}
 async suspend(){this.epoch++;await Promise.all([...this.sessions.keys()].map(k=>this.stop(k)))}
 async sweep(locks){
  for(const [k,s] of this.sessions)if(!locks.has(s.actor)&&Date.now()-s.used>120000)await this.stop(k)
 }
 async call(op,input){
  const {actor,canvas,account,arguments:a}=input,k=this.key(actor,canvas)
  const epoch=this.epoch
  try{
   if(op==='import_review'){
    if(typeof a.url!=='string'||a.url.length>2048||a.password!=null&&(typeof a.password!=='string'||a.password.length>128))throw new LinkError(invalid)
    const password=a.password||''
    const next=await this.open({url:a.url,password})
    try{
     const videos=await next.catalog()
     if(!videos.length)throw new LinkError('链接中没有可预览的视频')
     const notes=await next.comments(videos)
     if(epoch!==this.epoch||input.signal?.aborted)throw Error('cancel')
     await this.stop(k)
     if(epoch!==this.epoch||input.signal?.aborted)throw Error('cancel')
     this.db.put('guest',k,{revision:randomUUID(),password,link:next.link})
     next.actor=actor;this.sessions.set(k,next)
     return {...this.account(actor,canvas),videos:videos.length,comments:notes.length}
    }catch(e){await next.close();throw e}
   }
   const saved=this.db.get('guest',k)
   if(!saved||saved.revision!==account)return {expired:true,error:'请重新打开审阅链接'}
   if(op==='disconnect'){this.db.remove('guest',k);await this.stop(k);return {}}
   if(!permitted.has(op))return {error:'审阅链接只读，仅可更改画布待办状态'}
   let s=this.sessions.get(k)
   if(!s){
    if(op==='preview_close')return {}
    s=await this.open(saved)
    if(epoch!==this.epoch){await s.close();throw Error('inactive')}
    s.actor=actor;this.sessions.set(k,s)
   }
   s.used=Date.now()
   const group=digest('guest-todo',canvas,s.link.id)
   const scope=digest(k,account,a.projectId,a.videoId)
   if(op==='preview_close'||op==='preview_chunk'){
    if(s.previews.sessions.get(a.session)?.scope!==scope)return {error:'预览已结束'}
    if(op==='preview_close'){await s.previews.close(a.session);return {}}
    return await s.previews.next(scope,a.session,async()=> (await s.catalog()).some(v=>v.videoId===a.videoId))
   }
   if(op==='preview_seek'&&(!numeric(a.videoId)||a.projectId!==s.link.id))throw new LinkError(denied)
   const videos=(await s.catalog()).filter(v=>!a.videoId||v.videoId===a.videoId)
   if(!videos.length||a.projectId&&a.projectId!==s.link.id)throw new LinkError(denied)
   if(op==='preview_seek')return await s.previews.seek(scope,a)
   const rows=await s.comments(videos)
   if(epoch!==this.epoch||input.signal?.aborted)throw Error('inactive')
   if(op==='list_todos'||op==='list_reviews'){
    const items=rows.map(({replies,...note})=>{
     const key=digest(group,note.videoId,note.id),marker=digest(note,replies)
     return {...note,marker,unread:this.db.get('seen',digest(k,key))?.marker!==marker,done:!!this.db.get('todo',key)?.done}
    })
    return {videos,items,partial:false}
   }
   const n=rows.find(v=>v.id===a.commentId&&v.videoId===a.videoId)
   if(!n)throw new LinkError('这条批注已不可见')
   if(op==='get_thread')return {items:n.replies}
   const key=digest(group,n.videoId,n.id)
   if(op==='mark_read'){this.db.put('seen',digest(k,key),{marker:a.marker});return {}}
   if(op==='set_todo_status'&&typeof a.done==='boolean'){
    const receipt=digest(scope,input.requestId)
    const prior=this.db.get('receipt',receipt)
    if(prior)return prior
    this.db.put('todo',key,{done:a.done})
    const result={state:'completed',result:{done:a.done}}
    this.db.put('receipt',receipt,result);return result
   }
   return {error:'不支持此操作'}
  }catch(e){return {error:e instanceof LinkError?e.message:denied}}
 }
}
