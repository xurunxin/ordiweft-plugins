// Browser integration against a completely synthetic site. No provider traffic.
import {pathToFileURL} from 'node:url'
import {randomBytes,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {Vault} from '../native/mediatrack/storage.mjs'
import {Accounts} from '../native/mediatrack/browser.mjs'
import {ReviewService} from '../native/mediatrack/service.mjs'
import {serveVideo} from './mediatrack-video.mjs'
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE))
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN})
const db=new Vault(':memory:',randomBytes(32))
const accounts=new Accounts(db,{async newContext(options){
 const context=await browser.newContext({...options,serviceWorkers:'block'})
 await context.route('**/*',async route=>{
  const target=new URL(route.request().url())
  if(target.href==='https://s-cdn.mediatrack.cn/sona/team-fixture.js')return route.fulfill({
   headers:{'Access-Control-Allow-Origin':'*'},contentType:'text/javascript',body:`
   const key=(...args)=>['key','query',...args]
   export const aKeys={getUserFromTeam:key,getTeamProjects:key,getChildrenList:key,get:key,getComments:key,getCommentReplies:key}
   export const api={
    request(){throw Error('unexpected request')},
    getUserIdentityInfo:()=>({org:{id:'team',name:'Synthetic'}}),
    getUserFromTeam:()=>({id:'member',nickname:'Reviewer'}),
    getTeamProjects:({page,size})=>Array.from({length:71},(_,i)=>({project:{
     id:i?'p'+i:'p',title:'Test '+i,root_asset_id:'folder'+(i||'')
    }})).slice((page-1)*size,page*size),
    createProject:({title})=>({id:'new',title}),
    getChildrenList:({id})=>{
     if(id!=='folder')throw Error('wrong project root')
     const assets=[{id:'other',type:0,title:'Sample',file:{mime:'video/mp4'},project:{id:'p'}},
      ...JSON.parse(localStorage.getItem('videos')||'[]').map(item=>({...item,project:{id:'p'}}))]
     return {total:assets.length,assets}
    },
    get:id=>({id,type:0,project_id:'p',title:'clip.mp4'}),
    getComments:()=>({items:[{id:'c',text:'Note',begin:500},{id:'d',text:'',begin:1600,
     attachments:[{url:'private'}],modified_at:'date',org_member:{nickname:'Author'}}],total:2}),
    reply:(id,{text})=>{localStorage.setItem('reply',text);return {id:'r'}},
    getCommentReplies:()=>[{id:'r',text:localStorage.getItem('reply')}]
   }
   document.querySelector('input').onchange=async e=>{
    const f=e.target.files[0]
    for(const i of [1,1,2])await new Promise(resolve=>{
     const xhr=new XMLHttpRequest()
     xhr.open('PUT','/part?partNumber='+i)
     xhr.onload=resolve
     const part=i===1?f.slice(0,4):f.slice(4)
     xhr.send(part)
     // Intercepted requests never reach a socket.
     xhr.upload.dispatchEvent(new ProgressEvent('progress',{loaded:part.size,total:part.size,lengthComputable:true}))
    })
    localStorage.setItem('videos',JSON.stringify([{id:'v',title:f.name,size:f.size,type:0,project_id:'p'}]))
   }
   if(location.pathname.includes('projects'))fetch('/v4/assets/folder/children')
  `})
  assert.equal(target.origin,'https://app.mediatrack.cn')
  if(target.pathname==='/part')return route.fulfill({body:'ok'})
  if(target.pathname.includes('children'))return route.fulfill({json:[]})
  if(target.pathname==='/player/v')return route.fulfill({contentType:'text/html',body:'<video muted src="/sample.webm"></video>'})
  if(target.pathname==='/sample.webm')return serveVideo(route)
  await route.fulfill({contentType:'text/html; charset=utf-8',body:`
   <input hidden id="target" type="file" multiple><input hidden type="file" multiple accept="">
   <button onclick="document.querySelector('menu').hidden=false">上传</button>
   <menu hidden role="menu">
    <button role="menuitem" onclick="document.getElementById('target').click()">文件</button>
    <button role="menuitem">文件夹</button>
   </menu>
   <script type="module" src="https://s-cdn.mediatrack.cn/sona/team-fixture.js"></script>`})
 })
 return context
}})
try{
 const consentFlow=new Accounts(db,{async newContext(options){
  const ctx=await browser.newContext(options)
  await ctx.route('**/*',route=>{
   const path=new URL(route.request().url()).pathname
   const body=path==='/'?`
    <button onclick="document.querySelector('dialog').showModal()">使用微信扫码登录</button>
    <dialog>请阅读并同意<a href="/static/agreement.html">用户协议</a>和<a href="/static/privacy.html">隐私政策</a>
    <button onclick="document.querySelector('dialog').close();document.querySelector('canvas').hidden=false">已阅读并同意</button></dialog>
    <canvas class="qrcode" hidden></canvas>`:path.repeat(12)
   return route.fulfill({contentType:'text/html; charset=utf-8',body})
  })
  return ctx
 }})
 const challenge=await consentFlow.login('fixture',true)
 assert.ok(challenge.consent)
 assert.match(challenge.documents[1],/privacy/)
 assert.ok((await consentFlow.login('fixture',true,'','wrong')).error)
 assert.ok((await consentFlow.login('other',true,'',challenge.consent)).error)
 assert.ok((await consentFlow.login('fixture',true,'',challenge.consent)).waiting)
 assert.ok((await consentFlow.login('fixture',true,'',challenge.consent)).error)
 assert.ok((await consentFlow.login('fixture')).qr)
 await consentFlow.stop('fixture')
 const teamFlow=new Accounts(db,{async newContext(options){
  const ctx=await browser.newContext(options)
  await ctx.route('**/*',route=>{
   if(new URL(route.request().url()).hostname==='s-cdn.mediatrack.cn')return route.fulfill({
    headers:{'Access-Control-Allow-Origin':'*'},contentType:'text/javascript',body:`
    export const api={request(){},getUserTeamList:()=>['A','B'].map(id=>({org:{id,name:'Team '+id}})),
     getUserIdentityInfo:()=>({org:{id:document.body.dataset.team}}),getUserFromTeam:()=>({id:'member'})}
   `})
   return route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <div><span>Team A</span><button onclick="document.body.dataset.team='A'">进入团队</button></div>
    <div><span>Team B</span><button onclick="document.body.dataset.chosen='B'">进入团队</button></div>
    <script type="module" src="https://s-cdn.mediatrack.cn/sona/team-login.js"></script>`})
  })
  return ctx
 }})
 assert.equal((await teamFlow.login('fixture',true)).teams.length,2)
 assert.ok((await teamFlow.login('fixture',false,'nope')).error)
 assert.ok((await teamFlow.login('fixture',false,'B')).waiting)
 const picker=teamFlow.live.get('fixture').page
 assert.equal(await picker.locator('body').getAttribute('data-chosen'),'B')
 await picker.evaluate(()=>document.body.dataset.team='A')
 assert.ok((await teamFlow.login('fixture')).waiting)
 assert.ok(!teamFlow.account('fixture').revision)
 await picker.evaluate(()=>document.body.dataset.team='B')
 assert.ok((await teamFlow.login('fixture')).revision)
 await teamFlow.disconnect('fixture')
 console.log('PASS delayed team confirmation, mismatched identity and scoped entry button')
 const service=new ReviewService(db,accounts)
 let account=''
 const call=(op,args={},stream)=>service.call(op,{actor:'alice',canvas:'canvas',account,requestId:randomUUID(),arguments:args},stream)
 const auth=await call('login')
 account=auth.revision
 assert.ok(account)
 const projects=(await call('list_projects')).items
 assert.equal(projects[0].id,'p')
 assert.equal(projects.length,71)
 assert.equal(projects[70].id,'p70')
 assert.equal((await call('create_project',{title:'test'})).result.id,'new')
 const phases=[]
 const put=db.put.bind(db)
 db.put=(table,k,row)=>{if(table==='receipt'&&row.op==='upload_video')phases.push(row.phase);return put(table,k,row)}
 const upload=await call('upload_video',{projectId:'p',title:'clip.mp4'},Readable.from([Buffer.from('synthetic')]))
 assert.equal(upload.state,'completed',JSON.stringify(upload))
 assert.deepEqual([...new Set(phases)],['receiving','preparing','uploading','checking','binding'])
 const assets=await call('list_assets',{projectId:'p'})
 assert.deepEqual(assets.items.map(a=>a.id),['other','v'])
 assert.equal(assets.items[0].video,true)
 const {items:[root,attachment],partial}=await call('list_todos')
 assert.equal(partial,false)
 assert.equal(attachment.attachmentCount,1)
 assert.equal(attachment.author,'Author')
 assert.equal(attachment.updated,'date')
 assert.ok(!JSON.stringify(attachment).includes('private'))
 const args={projectId:root.projectId,videoId:root.videoId,commentId:root.id}
 if(process.env.MT_TEST_WEBM){
  const {frame}=await call('preview_frame',args)
  assert.ok(Buffer.from(frame,'base64').subarray(0,3).equals(Buffer.from([255,216,255])))
  const preview={session:'testing',projectId:'p',videoId:'v'}
  const poster=await call('preview_seek',{...preview,ms:800,play:false})
  assert.equal(poster.at,800)
  assert.ok(poster.duration>=1000)
  assert.equal((await call('preview_chunk',{...preview,videoId:'other'})).error,'预览已结束')
  assert.equal((await call('preview_seek',{...preview,videoId:'other',ms:800,play:true})).error,'素材已不可见')
  await call('preview_close',preview)
  assert.equal((await call('preview_chunk',preview)).error,'预览已结束')
  console.log('PASS synthetic video ID, seek and JPEG preview')
 }
 assert.equal((await call('reply_comment',{...args,text:'done'})).state,'completed')
 assert.equal((await call('get_thread',args)).items[0].text,'done')
 await accounts.stop('alice')
 assert.equal((await call('list_projects')).items.length,71)
 await call('disconnect')
 assert.ok(!(await call('account')).revision)
 console.log('PASS synthetic web session, restore, project, file input, new asset, thread, disconnect')
}finally{await browser.close();db.db.close()}
