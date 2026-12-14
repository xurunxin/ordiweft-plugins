import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {Vault} from './storage.mjs'
import {ReviewService} from './service.mjs'
import {Accounts} from './browser.mjs'

const {MT_SERVICE_SECRET:secret,MT_RELEASE:release,MT_VAULT_KEY:key,MT_STORE:path,MT_PORT:port='18471'}=process.env
if(!path||!key||!secret||secret.length<32||!/^[0-9a-f]{64}$/.test(release||''))throw Error('Missing pinned release or deployment credentials')
const db=new Vault(path,Buffer.from(key,'base64'))
db.recover()
const {chromium}=await import(process.env.MT_PLAYWRIGHT||'playwright-core')
const browser=await chromium.launch({headless:true,chromiumSandbox:true,env:Object.fromEntries(['HOME','PATH','TMPDIR','TEMP','TMP','SystemRoot','LOCALAPPDATA'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
const accounts=new Accounts(db,browser)
const service=new ReviewService(db,accounts,path)
await service.parts.sweep()
const prune=setInterval(()=>service.parts.sweep().catch(()=>{}),15*60_000)
prune.unref()
const auth=Buffer.from('Bearer '+secret)
const locks=new Map()
let generation=0
const sweep=setInterval(()=>{accounts.sweep(locks);service.guests.sweep(locks)},30000)
const server=createServer({maxHeaderSize:24576,requestTimeout:600000},async(req,res)=>{
 const sent=Buffer.from(req.headers.authorization||'')
 if(req.method!=='POST'||req.headers['x-app-release']!==release||sent.length!==auth.length||!timingSafeEqual(sent,auth)){res.writeHead(403).end();return}
 const send=data=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
 try{
  const op=req.url.match(/^\/rpc\/([a-z_]+)$/)?.[1]
  const input=JSON.parse(Buffer.from(req.headers['x-app-request'],'base64url'))
  const abort=new AbortController()
  res.on('close',()=>abort.abort())
  input.signal=abort.signal
  const epoch=generation
  if(op==='suspend'){
   generation++
   for(const ctrl of service.active.values())ctrl.abort()
   await service.guests.suspend()
   await Promise.all([...accounts.live.keys()].map(actor=>accounts.stop(actor)))
   send({});return
  }
  const run=()=>{if(epoch!==generation)throw Error('inactive');return service.call(op,input,req)}
  if(['get_upload_status','list_uploads','cancel_upload','account'].includes(op)){send(await run());return}
  const prior=locks.get(input.actor)??Promise.resolve()
  const task=prior.catch(()=>{}).then(()=>{abort.signal.throwIfAborted();return run()})
  locks.set(input.actor,task)
  try{send(await task)}finally{if(locks.get(input.actor)===task)locks.delete(input.actor)}
 }catch{res.writeHead(502).end()}
})
server.listen(Number(port),'127.0.0.1')
async function shutdown(){clearInterval(sweep);server.close();await service.guests.suspend();await browser.close();db.db.close()}
process.once('SIGTERM',shutdown)
process.once('SIGINT',shutdown)
