// Run only as an isolated acceptance test, with explicit local host and Playwright paths.
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {manifest} from '../native/mediatrack/manifest.mjs'
import {PreviewPool} from '../native/mediatrack/preview.mjs'
import {comment} from '../native/mediatrack/client.mjs'
import {serveVideo} from './mediatrack-video.mjs'
const root=resolve(process.env.ORDIWEFT_WEB)
const {createServer}=await import(pathToFileURL(resolve(root,'node_modules/vite/dist/node/index.js')))
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE))
const main=await readFile(new URL('../native/mediatrack/panel.html',import.meta.url),'utf8')
const app={...manifest(main),revision:'a'.repeat(64)}
const fixture={name:'review-fixture',resolveId(id){if(id==='virtual:review-fixture')return id},
 load(id){if(id==='virtual:review-fixture')return `
 import '/src/styles/tokens.css'
 import '/src/styles/glass.css'
 import '/src/styles/ui.css'
 import {createApp} from 'vue'
 import {createPinia} from 'pinia'
 import Apps from '/src/components/canvas/CanvasApps.vue'
 createApp(Apps,{canvasId:'canvas'}).use(createPinia()).mount('#test')`}}
const vite=await createServer({root,configFile:resolve(root,'vite.config.ts'),plugins:[fixture],optimizeDeps:{include:['vue','pinia','@lucide/vue']},server:{port:0,host:'127.0.0.1',hmr:false},logLevel:'error'})
await vite.listen()
const origin='http://127.0.0.1:'+vite.httpServer.address().port
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN})
try{
 const page=await browser.newPage({viewport:{width:1200,height:800}})
 page.setDefaultTimeout(15000)
 const errors=[],calls=[]
 const context=await browser.newContext()
 const pool=new PreviewPool(context)
 const sample=process.env.MT_TEST_WEBM
 let tasks=Promise.resolve()
 const strokes=[{type:'rect',useRatio:true,data:{x:.396,y:.513,x2:.601,y2:.606},stroke:'#EC4545',strokeWidth:3},
  {type:'arrow',useRatio:true,data:{x:.727,y:.418,x2:.604,y2:.536},stroke:'#EC4545',strokeWidth:3},
  {type:'path',useRatio:true,data:[[.289,.44],[.44,.442],[.705,.447]],stroke:'#EC4545',strokeWidth:3}]
 const note=n=>({...comment(n),author:'审片人',videoId:'v',projectId:'p',done:true})
 let created
 await context.route('**/*',route=>{
  const p=new URL(route.request().url()).pathname
  if(p==='/player/v'||p==='/player/other')return route.fulfill({contentType:'text/html',body:'<video src="/clip.webm" preload="auto"></video>'})
  if(p==='/clip.webm')return serveVideo(route)
  return route.abort()
 })
 let signed=true,guest=false,enabled=true,done=false,reply=''
 let transfer,completeUpload
 let onboarding=false,linked=false
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
 page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())})
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180))})
 await page.route('**/*',async r=>{
  const url=new URL(r.request().url()),path=url.pathname
  if(url.origin!==origin)return r.abort()
  if(path==='/@vite/client')return r.fulfill({contentType:'text/javascript',body:'export const createHotContext=()=>({accept(){},dispose(){},prune(){},on(){}}),updateStyle=(id,css)=>{let s=document.createElement("style");s.textContent=css;document.head.append(s)},removeStyle=()=>{},injectQuery=p=>p'})
  if(path==='/demo')return r.fulfill({contentType:'text/html',body:`<body style="background:var(--c-bg-0);color:var(--c-fg-0);font:14px system-ui"><div id="test" style="pointer-events:none"></div>
  <script type="module" src="/@id/virtual:review-fixture"></script></body>`})
  if(path.includes('review-fixture'))return r.continue()
  if(path==='/api/canvas-apps')return r.fulfill({json:enabled?[app]:[]})
  if(path.endsWith('/frame'))return r.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; media-src blob:; connect-src 'none'; frame-ancestors 'self'"},body:main})
  if(path.includes('/apps/')){
   const op=path.split('/').at(-1);calls.push(op)
   if(op==='upload_video'){
    const requestId=r.request().headers()['x-app-request-id']
    assert.equal(r.request().resourceType(),'xhr')
    assert.equal(r.request().postDataBuffer().length,7)
    transfer={requestId,title:'样片 · 第二版.mp4',state:'pending',phase:'uploading',total:104857600,loaded:48234496,rate:2097152,at:Date.now()-23000,updatedAt:Date.now()}
    await new Promise(resolve=>completeUpload=resolve)
    transfer={...transfer,state:'completed',result:{videoId:'other'}}
    return r.fulfill({json:transfer})
   }
   if(op==='list_uploads'&&transfer)return r.fulfill({json:{items:[transfer]}})
   if(op.startsWith('preview_')&&sample){
    const a=r.request().postDataJSON()
    tasks=tasks.then(()=>op==='preview_seek'?pool.seek('actor',a):op==='preview_chunk'?pool.next('actor',a.session,()=>true):pool.close(a.session))
    const data=await tasks
    return r.fulfill({json:data||{}})
   }
   if(op==='import_review'){
    const {url,password}=r.request().postDataJSON()
    if(url.endsWith('locked')&&!password)return r.fulfill({json:{error:'此链接需要访问密码'}})
    guest=true
    return r.fulfill({json:{revision:'link',guest:true,label:'审阅链接 · 只读'}})
   }
   if(op==='disconnect'){if(!guest)signed=false;guest=false}
   if(op==='login'){
    if(r.request().postDataJSON().consent==='fixture')return r.fulfill({json:{qr:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP+KobjigAAAABJRU5ErkJggg=='}})
    if(calls.filter(op=>op==='login').length<=2)return r.fulfill({json:{consent:'fixture',documents:['协议示例','隐私示例']}})
    return r.fulfill({json:{teams:[{id:'team',name:'示例团队'}]}})
   }
   if(op==='login_status'){
    assert.equal(r.request().postDataJSON().teamId,'team')
    signed=onboarding=true
    return r.fulfill({json:{label:'示例团队 · 小周',revision:'again'}})
   }
   if(onboarding&&!guest){
    if(op==='list_todos')return r.fulfill({json:{videos:linked?[{videoId:'v',title:'样片',projectId:'p'}]:[],items:[]}})
    if(op==='list_assets')return r.fulfill({json:{items:[{video:true,id:'v',title:'样片'}]}})
    if(op==='link_asset'||op==='unlink_asset')linked=op==='link_asset'
   }
   if(op==='account'&&!signed)return r.fulfill({json:{}})
   if(guest)assert.ok(['list_todos','account','get_thread','set_todo_status','mark_read','preview_close','preview_seek'].includes(op),op)
   if(op==='create_comment'){created=r.request().postDataJSON();return r.fulfill({json:{result:{id:'created'}}})}
   if(op==='set_todo_status')done=r.request().postDataJSON().done
   if(op==='reply_comment')reply=r.request().postDataJSON().text
   const result=({account:{label:'示例团队 · 小周',revision:'rev'},list_uploads:{items:[]},list_projects:{items:[{id:'p',title:'影片'}]},list_assets:{items:[]},
    list_todos:{videos:[{videoId:'v',title:'Ordiweft · 审片测试.mp4',projectId:'p'},{videoId:'other',title:'另一个版本',projectId:'p'}],items:[
     {...note({id:'n',text:'片头字幕提前两帧',begin:1000}),done},
     note({id:'a',text:'',attachments:[{title:'参考图.png'}],begin:2000}),
     note({id:'b',text:'核对绿色转紫色时的帧号和标题位置',begin:3000,end:4733,annotation:JSON.stringify(strokes)}),
     note({id:'d',text:'片尾留白再延长一点',begin:5000,end:5800})]},
    get_thread:{items:reply?[{author:'小周',text:reply}]:[]}})[op]||{}
   return r.fulfill({json:result})
  }
  if(path.startsWith('/api/'))return r.fulfill({json:{}})
  await r.continue()
 })
 await page.goto(origin+'/demo')
 const ui=page.frameLocator('iframe')
 const status=page.getByRole('button',{name:/审阅待办，/})
 await page.emulateMedia({reducedMotion:'no-preference'})
 await status.click()
 await ui.locator('body.dock .note').first().waitFor()
 const card=page.locator('.app-window')
 const settle=()=>card.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))).then(()=>true))
 await settle()
 assert.equal(await ui.locator('#transport').isVisible(),false)
 if(sample){
  await ui.locator('.note .entry').first().hover()
  await ui.locator('#stage.peek #still').waitFor()
 }
 await ui.locator('.note input').first().check()
 await page.getByRole('button',{name:/审阅待办，0 待办/}).waitFor()
 assert.match(await ui.locator('.note input').first().evaluate(el=>getComputedStyle(el).animationName),/check-on/)
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.getByLabel('展开完整视图').click()
 assert.equal(await card.evaluate(el=>el.getAnimations().length),0)
 await page.getByLabel('停靠待办').click()
 assert.equal(await card.evaluate(el=>el.getAnimations().length),0)
 assert.equal(await page.locator('.progress circle:last-child').evaluate(el=>getComputedStyle(el).transitionProperty),'none')
 await ui.locator('.note input').first().uncheck()
 await page.getByRole('button',{name:/审阅待办，1 待办/}).waitFor()
 assert.equal(await ui.locator('.note input').first().evaluate(el=>getComputedStyle(el).animationName),'none')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await status.evaluate(el=>{el.click();requestAnimationFrame(()=>el.click())})
 await page.locator('.app-window.docked:not([inert])').waitFor()
 await page.getByRole('button',{name:'展开完整视图'}).click()
 await ui.locator('body:not(.dock) #transport').waitFor()
 await settle()
 const initial=await card.boundingBox()
 const halfway=await card.evaluate(async el=>{
  // Vite compresses 320ms into .32s in production.
  el.style.setProperty('--t-slow','.32s')
  el.querySelector('button[aria-label="最大化窗口"]').click()
  await new Promise(requestAnimationFrame)
  const motion=el.getAnimations().find(a=>a.id==='canvas-window-open')
  el.style.removeProperty('--t-slow')
  if(!motion||Number(motion.effect.getTiming().duration)!==320)throw Error('incorrect window zoom duration')
  motion.pause()
  motion.currentTime=Number(motion.effect.getTiming().duration)*.25
  const width=el.getBoundingClientRect().width
  motion.play()
  return width
 })
 await settle()
 assert.ok(initial.width<halfway&&halfway<(await card.boundingBox()).width)
 await page.getByLabel('还原窗口').click()
 await settle()
 assert.deepEqual(await card.boundingBox(),initial)
 const folding=await card.evaluate(async el=>{
  el.querySelector('button[aria-label="最小化"]').click()
  await new Promise(requestAnimationFrame)
  const motion=el.getAnimations().find(a=>a.id==='canvas-window-close')
  if(!motion||Number(motion.effect.getTiming().duration)<100)throw Error('missing minimize motion')
  motion.pause()
  motion.currentTime=Number(motion.effect.getTiming().duration)*.5
  const rect=el.getBoundingClientRect()
  motion.play()
  return {width:rect.width,inert:el.inert}
 })
 assert.ok(folding.inert&&folding.width>0&&folding.width<initial.width)
 await card.waitFor({state:'hidden'})
 await page.getByRole('button',{name:'展开视图',exact:true}).click()
 await settle()
 await page.getByLabel('停靠待办').click()
 await ui.locator('body.dock .note .time').first().click()
 await ui.locator('body:not(.dock) #transport').waitFor()
 await ui.getByText('1 个附件').waitFor()
 await settle()
 if(sample){
  await ui.locator('#videos').selectOption('other')
  await ui.getByText('还没有批注').waitFor()
  await ui.locator('#videos').selectOption('')
  await ui.getByRole('button',{name:'00:03.000 – 00:04.733',exact:true}).click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  assert.equal(await ui.locator('#cursor').inputValue(),'3000')
  assert.equal(await ui.locator('.mark').count(),4)
  assert.equal(await ui.locator('.mark.span').count(),2)
  const drawn=()=>ui.locator('#ink').evaluate(el=>el.getContext('2d').getImageData(0,0,el.width,el.height).data.some(x=>x))
  assert.ok(await drawn())
  assert.equal(await ui.locator('#videos').inputValue(),'v')
  await ui.locator('#filter').selectOption('draw')
  assert.equal(await ui.locator('.note').count(),1)
  await ui.locator('#filter').selectOption('all')
  if(process.env.MT_SCREENSHOT)await page.screenshot({path:process.env.MT_SCREENSHOT})
  await ui.locator('#compactTab').click()
  const row=ui.locator('.note[data-note=b]')
  await row.hover()
  await ui.locator('#stage.peek #still').waitFor()
  assert.equal(await ui.locator('#cursor').inputValue(),'3000')
  assert.ok(await drawn())
  if(process.env.MT_COMPACT)await page.screenshot({path:process.env.MT_COMPACT})
  const bounds=await row.boundingBox()
  await page.mouse.move(bounds.x+bounds.width*.75,bounds.y+bounds.height*.5)
  await ui.locator('#stage.ready[data-time^="00:04."]').waitFor()
  await ui.locator('#count').hover()
  await ui.locator('#stage').waitFor({state:'hidden'})
  await row.locator('.time').click()
  await ui.locator('#transport').waitFor()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  await ui.locator('#eye').click();assert.ok(!await drawn());await ui.locator('#eye').click()
  await ui.locator('#prev').click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  assert.equal(await ui.locator('#cursor').inputValue(),'2000')
  await ui.locator('#play').click()
  await ui.locator('#movie:not([hidden])').waitFor()
  const frame=page.frames().find(f=>f.url().endsWith('/frame'))
  await frame.waitForFunction(()=>document.querySelector('#movie').currentTime>.25)
  await ui.locator('#play').click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  await ui.locator('#range').click()
  await ui.locator('#next').click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  await ui.locator('#end').click()
  await ui.getByTitle('矩形',{exact:true}).click()
  const box=await ui.locator('#ink').boundingBox()
  await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();await page.mouse.move(box.x+120,box.y+75);await page.mouse.up()
  await ui.locator('#body').fill('标注测试')
  await ui.locator('#post').click()
  await ui.locator('#editor').waitFor({state:'hidden'})
  assert.equal(JSON.parse(created.annotation)[0].type,'rect')
  assert.ok(created.end>created.begin)
  await ui.locator('.mark.span').last().click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  const seeks=()=>calls.filter(op=>op==='preview_seek').length
  const before=seeks()
  await ui.locator('#loop').click()
  await ui.locator('#movie:not([hidden])').waitFor()
  for(let i=0;i<100&&seeks()<before+2;i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.ok(seeks()>=before+2,'range restarted at its beginning')
  await ui.locator('#play').click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
 }
 await ui.getByText('片头字幕提前两帧').click()
 await ui.locator('#draft').fill('已调整，请复核')
 await ui.locator('#send').click()
 await ui.getByText('已调整，请复核',{exact:true}).first().waitFor()
 assert.equal(reply,'已调整，请复核')
 await ui.locator('input[type=checkbox]:not(:checked)').check()
 await ui.getByText('0 项待办').waitFor()
 const closed=sample?page.waitForResponse(r=>r.url().endsWith('/preview_close')):null
 await page.getByLabel('最小化').click()
 await page.locator('section[role=dialog]').waitFor({state:'hidden'})
 if(sample){await closed;assert.equal(pool.sessions.size,0)}
 await page.getByRole('button',{name:'展开视图',exact:true}).click()
 await page.setViewportSize({width:390,height:740})
 if(sample){
  await ui.locator('#closeThread').click()
  await ui.locator('.mark.draw').click()
  await ui.locator('#hint:empty').waitFor({state:'attached'})
  if(process.env.MT_MOBILE_SCREENSHOT)await page.screenshot({path:process.env.MT_MOBILE_SCREENSHOT})
 }
 await ui.locator('#browseTab').click()
 await ui.getByText('当前目录没有视频').waitFor()
 await ui.locator('#uploadTab').click()
 await ui.locator('#fromLocal').click()
 assert.ok(await ui.locator('#submit').isDisabled())
 await ui.locator('#local').setInputFiles({name:'movie.mp4',mimeType:'video/mp4',buffer:Buffer.from('fixture')})
 assert.match(await ui.locator('#localSize').textContent(),/7 B/)
 await ui.locator('#filename').fill('样片 · 第二版.mp4')
 await ui.locator('#choose').click()
 await ui.locator('#useFolder').click()
 assert.equal(await ui.locator('#filename').inputValue(),'样片 · 第二版.mp4')
 await ui.locator('#upload').waitFor()
 await page.waitForTimeout(350)
 if(process.env.MT_TRANSFER_SCREENSHOT)await page.screenshot({path:process.env.MT_TRANSFER_SCREENSHOT+'-form.png'})
 page.once('dialog',d=>d.accept())
 await ui.locator('#submit').click()
 await ui.locator('#meter[aria-valuenow="46"]').waitFor()
 assert.equal(await ui.locator('#speed').textContent(),'2 MB/s')
 assert.match(await ui.locator('#estimate').textContent(),/27 秒/)
 assert.ok(await ui.locator('#submit').isDisabled())
 await page.waitForTimeout(350)
 if(process.env.MT_TRANSFER_SCREENSHOT)await page.screenshot({path:process.env.MT_TRANSFER_SCREENSHOT+'-mobile.png'})
 await page.setViewportSize({width:1200,height:850})
 await settle()
 await page.waitForTimeout(350)
 if(process.env.MT_TRANSFER_SCREENSHOT)await page.screenshot({path:process.env.MT_TRANSFER_SCREENSHOT+'.png'})
 await ui.locator('#reviewsTab').click()
 await ui.locator('main > #uploads #meter').waitFor()
 await ui.locator('#uploadTab').click()
 await ui.locator('#progressSlot #meter').waitFor()
 transfer.updatedAt-=8000
 await ui.getByText('等待进度更新…').waitFor()
 assert.equal(await ui.locator('#speed').textContent(),'')
 transfer.phase='checking'
 await ui.getByText('正在核对分秒帧文件').waitFor()
 assert.equal(await ui.locator('#meter').getAttribute('aria-valuenow'),null)
 completeUpload()
 await ui.locator('#review').waitFor({state:'visible'})
 assert.equal(await ui.locator('#videos').inputValue(),'other')
 assert.equal(calls.filter(op=>op==='upload_video').length,1)
 await ui.locator('#dismiss').click()
 await ui.locator('#videos').selectOption('v')
 if(sample)await ui.locator('#hint:empty').waitFor({state:'attached'})
 assert.ok(calls.includes('upload_video'))
 await ui.locator('#switchLink').click()
 await ui.locator('#linkUrl').fill('https://mdl.ink/locked')
 await ui.locator('#importLink').click()
 await ui.getByText('此链接需要访问密码').waitFor()
 await ui.locator('#linkPassword').fill('fixture')
 await ui.locator('#importLink').click()
 await ui.locator('.guest .note').first().waitFor()
 assert.equal(await ui.locator('#linkPassword').inputValue(),'')
 for(const id of ['compose','uploadTab','browseTab','unlink'])assert.ok(await ui.locator('#'+id).isHidden())
 await ui.locator('.note .entry').first().click()
 await ui.locator('#replies').waitFor()
 assert.ok(await ui.locator('#send').isHidden())
 await ui.locator('#compactTab').click()
 await ui.locator('input[type=checkbox]').first().uncheck()
 await ui.getByText('1 项待办').waitFor()
 await ui.locator('#switchLink').click()
 await ui.locator('#linkUrl').fill('https://mdl.ink/plain')
 await ui.locator('#importLink').click()
 await ui.locator('#linkForm').waitFor({state:'hidden'})
 await ui.locator('#disconnect').click()
 await ui.locator('#uploadTab').waitFor()
 await ui.locator('#disconnect').click()
 const add=page.getByRole('button',{name:'添加审阅',exact:true})
 await add.waitFor()
 await page.getByLabel('最小化').click()
 await card.waitFor({state:'hidden'})
 await add.click()
 await ui.locator('#connect').click()
 await ui.locator('#terms summary').first().click()
 await ui.getByText('协议示例').waitFor()
 await ui.locator('#backToGuide').click()
 assert.equal(calls.filter(op=>op==='login').length,1)
 assert.equal(await ui.locator('#terms').textContent().then(t=>t.includes('协议示例')),false)
 await ui.locator('#connect').click()
 await ui.locator('#agree').click()
 await ui.locator('#qr').waitFor()
 await ui.getByText(/扫一扫/).waitFor()
 await ui.locator('#backToGuide').click()
 assert.equal(await ui.locator('#qr').getAttribute('src'),null)
 await ui.locator('#connect').click()
 await ui.getByText('选择团队').waitFor()
 await ui.locator('#teams button').click()
 await ui.locator('#signedAs').waitFor()
 assert.match(await ui.locator('#signedAs').textContent(),/小周/)
 await add.waitFor()
 await ui.locator('#chooseVideo').click()
 await ui.locator('#backToOptions').click()
 await ui.locator('#chooseVideo').click()
 await ui.locator('#files button').click()
 await page.getByText('暂无批注').waitFor()
 assert.ok(await add.isHidden())
 await ui.locator('#unlink').click()
 await add.waitFor()
 await ui.locator('#guideDisconnect').click()
 await ui.locator('#connect').waitFor()
 await ui.locator('#openLink').click()
 await ui.locator('#importLink').click()
 await ui.getByText('请先粘贴分秒帧审阅链接。').waitFor()
 await ui.locator('#linkUrl').fill('https://example.org/')
 await ui.locator('#importLink').click()
 await ui.getByText(/请只粘贴/).waitFor()
 await ui.locator('#linkUrl').fill('https://mdl.ink/plain')
 await ui.locator('#importLink').click()
 await ui.locator('.guest .note').first().waitFor()
 assert.ok(!signed&&guest)
 await status.waitFor()
 assert.ok(await add.isHidden())
 enabled=false
 await page.evaluate(()=>window.dispatchEvent(new Event('canvas-apps-changed')))
 await page.locator('iframe').waitFor({state:'detached'})
 await tasks
 for(const session of pool.sessions.keys())await pool.close(session)
 assert.deepEqual(errors,[])
 console.log('PASS',calls.join(','))
}catch(e){console.error(e);throw e}finally{await browser.close();await vite.close()}
