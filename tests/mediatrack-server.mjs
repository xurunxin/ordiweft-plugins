// Start the service against an in-memory vault. Never request login or contact MediaTrack.
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:net'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const listener=createServer().listen(0,'127.0.0.1')
await once(listener,'listening')
const port=listener.address().port
listener.close()
await once(listener,'close')
const secret=randomBytes(32).toString('hex'),release='1'.repeat(64)
const child=spawn(process.execPath,[fileURLToPath(new URL('../native/mediatrack/server.mjs',import.meta.url))],{
 windowsHide:true,stdio:['ignore','ignore','inherit'],env:{
 ...Object.fromEntries(['HOME','PATH','USERPROFILE','TMPDIR','TEMP','TMP','SystemRoot','LOCALAPPDATA','PLAYWRIGHT_BROWSERS_PATH'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),
 MT_VAULT_KEY:randomBytes(32).toString('base64'),MT_SERVICE_SECRET:secret,MT_STORE:':memory:',MT_RELEASE:release,
 MT_PORT:String(port),MT_PLAYWRIGHT:pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
 }})
const closed=once(child,'exit')
const invoke=(op,credential=secret,digest=release)=>fetch('http://127.0.0.1:'+port+'/rpc/'+op,{
 method:'POST',headers:{Authorization:'Bearer '+credential,'X-App-Release':digest,
 'X-App-Request':Buffer.from(JSON.stringify({actor:'test',canvas:'test',arguments:{}})).toString('base64url')}})
try{
 let result
 for(let i=0;i<60&&!result&&child.exitCode===null;i++){
  await wait(200)
  result=await invoke('account','wrong').catch(()=>null)
 }
 assert.equal(result?.status,403)
 assert.equal((await invoke('account',secret,'0'.repeat(64))).status,403)
 assert.deepEqual(await (await invoke('account')).json(),{})
 assert.deepEqual(await (await invoke('suspend')).json(),{})
 console.log('PASS local worker startup, authentication, release pin and suspend')
}finally{if(child.exitCode===null)child.kill();await closed}
