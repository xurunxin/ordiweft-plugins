import {setTimeout as delay} from 'node:timers/promises'
import {stat} from 'node:fs/promises'
import {details} from './annotations.mjs'
import {watchFileTransfers} from './transfer.mjs'

const valid=value=>{
 if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('precision')
 const s=String(value??'')
 if(!/^[\w-]{1,128}$/.test(s))throw Error('missing id')
 return s
}
function rows(result){
 const a=[result,result?.items,result?.assets,result?.data,result?.list,result?.data?.items].find(Array.isArray)
 if(!a)throw Error('unrecognized page')
 return a
}
const title=obj=>String(obj.title||obj.name||obj.filename||'').slice(0,240)
export const comment=n=>({
 id:valid(n.id),text:String(n.text??'').slice(0,8000),
 author:String(n.org_member?.nickname??n.user?.nickname??n.nickname??'匿名'),
 begin:Number(n.begin)||0,end:Number(n.end)||0,timecode:String(n.time_entry_point||''),
 count:Number(n.replies_count??n.reply_count??n.had_replies)||0,
 updated:String(n.updated_at||n.last_reply_at||n.modified_at||n.created_at||''),...details(n)
})

// Call the authenticated site's own model methods in the isolated page. No
// authorization headers leave the browser. Never retry a failed mutation.
export async function model(page,method,args=[]){
 return page.evaluate(async({method,args})=>{
  const modules=performance.getEntriesByType('resource').map(x=>x.name).filter(name=>
   /^https:\/\/s-cdn\.mediatrack\.cn\/sona\/(team|user|index|queries)-[\w-]+\.js$/.test(name))
  for(const name of new Set(modules)){
   const lib=await import(name)
   for(const instance of Object.values(lib)){
    // Query-key factories expose the same names, but have no HTTP client.
    if(!instance||typeof instance!=='object'||typeof instance.request!=='function'||typeof instance[method]!=='function')continue
    const value=await instance[method](...args)
    if(method==='getUserIdentityInfo')return {id:value.org?.id,name:value.org?.name}
    if(method==='getUserFromTeam')return {id:value.id,nickname:value.nickname}
    if(method==='getUserTeamList')return (value.data??value).map(m=>({id:m.org.id,name:m.org.name}))
    return value
   }
  }
  throw Error('Unsupported MediaTrack client version')
 },{method,args})
}
export async function identify(page){
 const org=await model(page,'getUserIdentityInfo')
 const member=await model(page,'getUserFromTeam',[valid(org.id)])
 return {team:valid(org.id),member:valid(member.id),label:[org.name,member.nickname].filter(Boolean).join(' · ')}
}
async function pages(fetch,itemId=item=>item.id){
 const items=[],seen=new Set()
 for(let page=1;page<=100;page++){
  const result=await fetch({page,size:50,limit:50})
  const list=rows(result)
  if(!list.length)return items
  const before=items.length
  for(const item of list){
   const id=valid(itemId(item))
   if(!seen.has(id)){items.push(item);seen.add(id)}
  }
  if(items.length===before)throw Error('page did not advance')
  if(items.length>=Number(result.total)||list.length<50&&!result.has_more&&!result.hasMore&&!result.total)return items
 }
 throw Error('page limit')
}
export function client(page,identity){
 const call=(method,...args)=>model(page,method,args)
 const projects=async()=> (await pages(p=>call('getTeamProjects',{...p,self_org:1}),x=>x.project?.id??x.id)).map(x=>{
  const p=x.project??x
  return {id:valid(p.id),title:title(p),root:valid(p.root_asset_id??p.root_asset?.id??p.id)}
 })
 const project=async id=>{
  const p=(await projects()).find(p=>p.id===id)
  if(!p)throw Error('permission')
  return p
 }
 const assets=async(projectId,folderId)=>{
  const p=await project(projectId)
  const folder=folderId||p.root
  const rows=await pages(q=>call('getChildrenList',{id:folder},q))
  return {folderId:folder,items:rows.filter(v=>String(v.project_id??v.project?.id)===projectId).map(v=>({
   id:valid(v.id),title:title(v),folder:Number(v.type)===1||Number(v.type)===2,
   video:/[.](mov|mp4|webm|avi|mkv|m4v)$/i.test(title(v))||String(v.file?.mime||v.mime_type||'').startsWith('video/'),size:Number(v.size)||0
  }))}
 }
 const video=async(projectId,id)=>{
  await project(projectId)
  const value=await page.evaluate(async id=>{
   for(const {name} of performance.getEntriesByType('resource')){
    if(!/^https:\/\/s-cdn\.mediatrack\.cn\/sona\/team-[\w-]+\.js$/.test(name))continue
    const lib=await import(name)
    const model=Object.values(lib).find(m=>typeof m?.request==='function'&&typeof m?.getChildrenList==='function'&&typeof m?.get==='function')
    if(model){
     const v=await model.get(id)
     return {id:v.id,title:v.title||v.name,projectId:v.project_id??v.project?.id,type:v.type,parent:v.parent_id}
    }
   }
   throw Error('asset lookup unavailable')
  },id)
  if(valid(value.id)!==id||valid(value.projectId)!==projectId||Number(value.type)!==0)throw Error('permission')
  return {id,title:title(value),parent:value.parent}
 }
 return {
  team:identity.team,projects,assets,video,
  visible:async(p,v)=>!!await video(p,v),
  async frame(projectId,videoId,ms){
   const v=await video(projectId,videoId)
   const player=await page.context().newPage()
   try{
    // Bind the player to the verified ID, including when filenames collide.
    const url=new URL('/player/'+v.id+'?fileFrom=file','https://app.mediatrack.cn')
    await player.goto(url.href,{waitUntil:'domcontentloaded'})
    const media=player.locator('video:visible')
    await media.waitFor({timeout:6000})
    if(new URL(player.url()).pathname!==url.pathname)throw Error('video changed')
    await media.evaluate((el,ms)=>new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error('seek')),5000)
     const finish=()=>{clearTimeout(timer);resolve()}
     el.pause()
     if(Math.abs(el.currentTime-ms/1000)<.01&&el.readyState>=2)return finish()
     el.addEventListener('seeked',finish,{once:true})
     el.currentTime=ms/1000
    }),ms)
    return {frame:(await media.screenshot({type:'jpeg',quality:75})).toString('base64')}
   }finally{await player.close()}
  },
  async create(name){
   const p=await call('createProject',{title:name})
   return {id:valid(p.id??p.project?.id),title:name}
  },
  async comments(videoId){return (await pages(p=>call('getComments',videoId,p))).map(comment)},
  async replies(id){return (await pages(p=>call('getCommentReplies',id,p))).map(comment)},
  async publish(videoId,body){
   const v=await call('reply',videoId,body)
   return {id:valid(v.id??v.comment?.id),videoId}
  },
  async reply(id,text){
   const v=await call('reply',id,{text,attachments_asset_ids:[]})
   return {id:valid(v.id??v.comment?.id),parentId:id}
  },
  async upload(a,path,signal,guard,report=()=>{}){
   const p=await project(a.projectId)
   const target=a.folderId||p.root
   const before=await assets(p.id,target)
   const {size}=await stat(path)
   const upload=await page.context().newPage()
   const close=()=>upload.close().catch(()=>{})
   signal.addEventListener('abort',close,{once:true})
   let watching=false
   try{
    signal.throwIfAborted()
    await upload.exposeFunction('reportFileBytes',bytes=>{
     if(!watching||signal.aborted||!Number.isSafeInteger(bytes)||bytes<=0||bytes>size)return
     report('uploading',bytes)
     if(bytes===size){watching=false;report('checking')}
    })
    await upload.addInitScript(watchFileTransfers,size)
    // Only allow upload after the UI has loaded exactly the requested directory.
    let loaded=''
    upload.on('response',r=>{
     const m=new URL(r.url()).pathname.match(/^\/v4\/assets\/([\w-]+)\/children$/)
     if(m&&r.ok())loaded=m[1]
    })
    const url=new URL('/projects/'+p.id+'/files','https://app.mediatrack.cn')
    if(target!==p.root)url.searchParams.set('path',target)
    await upload.goto(url.href,{waitUntil:'domcontentloaded'})
    for(let i=0;i<60&&loaded!==target;i++)await delay(250,null,{signal})
    const current=await identify(upload)
    if(current.team!==identity.team||current.member!==identity.member||loaded!==target)throw Error('directory not confirmed')
    const input=upload.locator('input[type=file][multiple]:not([webkitdirectory]):not([accept*="image/"])')
    let picker=input
    if(await input.count()!==1){
     const button=upload.getByText('上传',{exact:true})
     if(await button.count()===1)await button.click({timeout:3000})
     const item=upload.getByRole('menuitem',{name:/^(上传)?文件$/})
     await item.waitFor({state:'visible',timeout:4000})
     ;[picker]=await Promise.all([upload.waitForEvent('filechooser',{timeout:4000}),item.click()])
    }
    if(loaded!==target)throw Error('directory changed')
    signal.throwIfAborted();guard()
    watching=true;report('uploading')
    if(picker===input)await input.setInputFiles(path)
    else await picker.setFiles(path)
    for(let i=0;i<160;i++){
     await delay(3000,null,{signal})
     const found=(await assets(p.id,target)).items.filter(v=>!before.items.some(x=>x.id===v.id)&&v.title===a.title&&v.size===size)
     if(found.length===1)return found[0]
     if(found.length>1)break
    }
    throw Error('upload unconfirmed')
   }finally{watching=false;signal.removeEventListener('abort',close);await close()}
  }
 }
}
