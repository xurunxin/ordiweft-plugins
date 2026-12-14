// Real Chromium upload events on a throttled loopback socket only.
import {createServer} from 'node:http'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {watchFileTransfers} from '../native/mediatrack/transfer.mjs'
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE))
const server=createServer((req,res)=>{
 if(req.method!=='PUT'){res.writeHead(200,{'content-type':'text/html'}).end('<title>fixture</title>');return}
 req.on('data',()=>{req.pause();setTimeout(()=>req.resume(),7)})
 req.on('end',()=>res.end())
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN})
try{
 const page=await browser.newPage(),samples=[],size=16*1024**2
 await page.exposeFunction('reportFileBytes',n=>samples.push(n))
 await page.addInitScript(watchFileTransfers,size)
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.evaluate(async size=>{
  const body=new Blob([new Uint8Array(size/2)])
  for(const i of [1,1,2])await new Promise((resolve,reject)=>{
   const xhr=new XMLHttpRequest()
   xhr.open('PUT','/part?partNumber='+i)
   xhr.onload=resolve;xhr.onerror=reject;xhr.send(body)
  })
 },size)
 assert.equal(samples.at(-1),size)
 assert.ok(samples.length>2&&samples.some(n=>n>0&&n<size/2))
 assert.ok(samples.every((n,i)=>i===0||samples[i-1]<n))
 console.log('PASS throttled Chromium multipart upload, duplicate part and byte totals',samples.length)
}finally{await browser.close();server.close()}
