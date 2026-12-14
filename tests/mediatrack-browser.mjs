// Run only as an isolated acceptance test, with explicit local host and Playwright paths.
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {manifest} from '../native/mediatrack/manifest.mjs'
const root=resolve(process.env.ORDIWEFT_WEB)
const {createServer}=await import(pathToFileURL(resolve(root,'node_modules/vite/dist/node/index.js')))
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE))
const main=await readFile(new URL('../native/mediatrack/panel.html',import.meta.url),'utf8')
const app={...manifest(main),revision:'a'.repeat(64)}
const fixture={name:'review-fixture',resolveId(id){if(id==='virtual:review-fixture')return id},
 load(id){if(id==='virtual:review-fixture')return `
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
 let enabled=true,done=false,reply=''
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
 page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())})
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180))})
 await page.route('**/*',async r=>{
  const url=new URL(r.request().url()),path=url.pathname
  if(url.origin!==origin)return r.abort()
  if(path==='/@vite/client')return r.fulfill({contentType:'text/javascript',body:'export const createHotContext=()=>({accept(){},dispose(){},prune(){},on(){}}),updateStyle=(id,css)=>{let s=document.createElement("style");s.textContent=css;document.head.append(s)},removeStyle=()=>{},injectQuery=p=>p'})
  if(path==='/demo')return r.fulfill({contentType:'text/html',body:`<body style="background:#16191e;--c-fg-0:#eeeeff;--c-fg-1:#bebecf;--s-1:4px;--s-2:8px;--r-lg:16px;--r-full:40px;--fs-sm:13px;font:14px system-ui"><style>.glass-surface{background:#2b303c}</style><div id="test" style="pointer-events:none"></div>
  <script type="module" src="/@id/virtual:review-fixture"></script></body>`})
  if(path.includes('review-fixture'))return r.continue()
  if(path==='/api/canvas-apps')return r.fulfill({json:enabled?[app]:[]})
  if(path.endsWith('/frame'))return r.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'"},body:main})
  if(path.includes('/apps/')){
   const op=path.split('/').at(-1);calls.push(op)
   if(op==='set_todo_status')done=r.request().postDataJSON().done
   if(op==='reply_comment')reply=r.request().postDataJSON().text
   const result=({account:{label:'示例团队 · 小周',revision:'rev'},list_uploads:{items:[]},list_projects:{items:[{id:'p',title:'影片'}]},list_assets:{items:[]},
    list_todos:{videos:[{videoId:'v',title:'夏日来信 V3',projectId:'p'}],items:[
     {videoId:'v',projectId:'p',id:'n',text:'片头字幕提前两帧',author:'审片人',unread:false,begin:8120,count:0,done},
     {videoId:'v',projectId:'p',id:'a',text:'',attachmentCount:1,author:'审片人',unread:false,begin:9200,count:0,done:true}]},
    get_thread:{items:reply?[{author:'小周',text:reply}]:[]}})[op]||{}
   return r.fulfill({json:result})
  }
  if(path.startsWith('/api/'))return r.fulfill({json:{}})
  await r.continue()
 })
 await page.goto(origin+'/demo')
 await page.getByTitle('分秒帧审片').first().click()
 const ui=page.frameLocator('iframe')
 await ui.getByText('1 个附件').waitFor()
 await ui.getByText('片头字幕提前两帧').click()
 await ui.locator('#draft').fill('已调整，请复核')
 if(process.env.MT_SCREENSHOT)await page.screenshot({path:process.env.MT_SCREENSHOT})
 await ui.locator('#send').click()
 await ui.getByText('已调整，请复核',{exact:true}).first().waitFor()
 assert.equal(reply,'已调整，请复核')
 await ui.locator('input[type=checkbox]:not(:checked)').check()
 await ui.getByText('0 项待办').waitFor()
 await page.getByLabel('最小化').click()
 await page.locator('section[role=dialog]').waitFor({state:'hidden'})
 await page.getByTitle('分秒帧审片').first().click()
 await page.setViewportSize({width:390,height:740})
 await ui.locator('#browseTab').click()
 await ui.getByText('当前目录没有视频').waitFor()
 await ui.locator('#uploadTab').click()
 if(process.env.MT_MOBILE_SCREENSHOT)await page.screenshot({path:process.env.MT_MOBILE_SCREENSHOT})
 await ui.locator('#local').setInputFiles({name:'movie.mp4',mimeType:'video/mp4',buffer:Buffer.from('fixture')})
 page.once('dialog',d=>d.accept())
 await ui.locator('#submit').click()
 await ui.locator('#review').waitFor({state:'visible'})
 assert.ok(calls.includes('upload_video'))
 enabled=false
 await page.evaluate(()=>window.dispatchEvent(new Event('canvas-apps-changed')))
 await page.locator('iframe').waitFor({state:'detached'})
 assert.deepEqual(errors,[])
 console.log('PASS',calls.join(','))
}finally{await browser.close();await vite.close()}
