import {chromium} from './runtime.mjs'
const b=await chromium.launch({headless:true})
try{
 const c=await b.newContext()
 const p=await c.newPage()
 const r=await p.goto('https://app.mediatrack.cn/',{waitUntil:'domcontentloaded',timeout:20000})
 console.log('App',r.status())
 const check=await c.request.get('https://app.mediatrack.cn/',{timeout:12000})
 console.log('API transport',check.status())
 if(!r.ok()||!check.ok())process.exitCode=1
} finally{await b.close()}
