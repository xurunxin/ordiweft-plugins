import {randomUUID,createHash} from 'node:crypto'
import {client,identify,model} from './client.mjs'
import {PreviewPool} from './preview.mjs'

export class Accounts{
 constructor(db,browser){
  this.db=db;this.browser=browser;this.live=new Map()
 }
 account(actor){
  const a=this.db.get('account',actor)
  return a?{revision:a.revision,label:a.label,identity:createHash("sha256").update(a.team+":"+a.member).digest("hex")}:{}
 }
 async stop(actor){
  const slot=this.live.get(actor)
  this.live.delete(actor)
  if(slot){
   for(const id of slot.previews.sessions.keys())await slot.previews.close(id)
   await slot.context.close().catch(()=>{})
  }
 }
 async disconnect(actor){
  this.db.remove('account',actor)
  await this.stop(actor)
 }
 async start(actor,saved){
  await this.stop(actor)
  const context=await this.browser.newContext({storageState:saved?.storage,locale:'zh-CN',viewport:{width:1280,height:800},acceptDownloads:false})
  await context.addInitScript(()=>performance.setResourceTimingBufferSize(3000))
  const page=await context.newPage()
  const slot={page,context,used:Date.now(),login:!saved,previews:new PreviewPool(context)}
  this.live.set(actor,slot)
  await page.goto('https://app.mediatrack.cn/',{waitUntil:'domcontentloaded'})
  return slot
 }
 async login(actor,start=false,choice=''){
  if(start&&this.account(actor).revision)return {error:'请先断开原账号'}
  const slot=start?await this.start(actor):this.live.get(actor)
  if(!slot?.login||Date.now()-slot.used>180000)return {error:'登录已超时，请重新扫码'}
  const {page}=slot
  if(choice){
   const team=slot.teams?.find(t=>String(t.id)===choice)
   if(!team)return {error:'团队不可用'}
   await page.getByText(team.name,{exact:true}).click({timeout:5000})
  }
  const profile=await identify(page).catch(()=>null)
  if(profile){
   if(choice&&profile.team!==choice)return {error:'团队切换未确认'}
   const storage=await slot.context.storageState({indexedDB:true})
   if(this.live.get(actor)!==slot)throw Error('stale')
   this.db.put('account',actor,{...profile,storage,revision:randomUUID()})
   slot.login=false
   return this.account(actor)
  }
  const teams=await model(page,'getUserTeamList').catch(()=>[])
  if(teams.length){
   slot.teams=teams
   return {teams}
  }
  const qr=page.getByText(/使用微信扫码登录|微信\s*扫码登录/).first()
  if(!slot.qrRequested&&await qr.isVisible()){
   await qr.click({timeout:1500}).then(()=>slot.qrRequested=true).catch(()=>{})
  }
  const widget=page.locator('iframe[src*="open.weixin.qq.com"],iframe[src*="wxlogin"],img[src*="qrcode"],img[alt*="二维码"],canvas[class*="qrcode"]').first()
  if(!await widget.isVisible())return {waiting:true}
  return {qr:(await widget.screenshot({timeout:3000})).toString('base64')}
 }
 async client(actor,revision){
  const saved=this.db.get('account',actor)
  if(!saved||saved.revision!==revision)return null
  const slot=this.live.get(actor)??await this.start(actor,saved)
  slot.used=Date.now()
  let identity=null
  for(let i=0;i<5&&!identity;i++){
   if(i)await slot.page.waitForTimeout(600)
   identity=await identify(slot.page).catch(()=>null)
  }
  if(!identity||identity.team!==saved.team||identity.member!==saved.member||this.account(actor).revision!==revision)return null
  return client(slot.page,identity)
 }
 async sweep(locks){
  for(const [actor,slot] of this.live)if(!locks.has(actor)&&Date.now()-slot.used>(slot.login?180000:120000))await this.stop(actor)
 }
}
