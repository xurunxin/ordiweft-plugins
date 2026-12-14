import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,randomBytes} from 'node:crypto'
import {Readable} from 'node:stream'
import {ReviewService} from './service.mjs'
import {Vault} from './storage.mjs'
import {transferMeter} from './transfer.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
test('resume across restart, verify bytes, survive disconnect and never dispatch twice',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'mt-parts-')),path=join(dir,'test.sqlite'),key=randomBytes(32)
 const first=Buffer.alloc(4*1024**2,123),last=Buffer.from('last'),total=first.length+last.length
 const args={projectId:'p',title:'test.mp4',total,fingerprint:hash(hash(first)+hash(last))}
 const input={actor:'actor',canvas:'canvas',account:'A',requestId:'original'}
 let sent=0,db,service
 const ctrl=new AbortController()
 const browser={account:()=>({revision:'A'}),client:async()=>({team:'t',visible:async()=>true,
  async upload(a,path,signal,guard){
   guard();sent++;ctrl.abort()
   assert.equal(signal.aborted,false)
   assert.deepEqual(await readFile(path),Buffer.concat([first,last]))
   return {id:'v',title:a.title}
  }})}
 function start(){
  db=new Vault(path,key);db.recover()
  service=new ReviewService(db,browser,path)
 }
 start()
 t.after(async()=>{db.db.close();await rm(dir,{recursive:true,force:true})})
 const send=(data,offset,over={},meta={})=>{
  const body=Readable.from([data]);body.headers={'content-length':String(data.length)}
  return service.call('upload_video',{...input,...over,arguments:{...args,partHash:hash(data),offset,...meta}},body)
 }
 await assert.rejects(send(first,0,{}, {partHash:hash(last)}))
 assert.equal((await send(first,0)).loaded,first.length)
 db.db.close();start()
 await service.parts.sweep()
 assert.equal((await send(first,0)).loaded,first.length)
 const [folder]=await readdir(service.parts.root)
 assert.ok(!(await readFile(join(service.parts.root,folder,'0'))).includes(first.subarray(0,100)))
 await assert.rejects(send(last,first.length,{canvas:'other'}))
 await assert.rejects(send(last,first.length,{}, {projectId:'different'}))
 await assert.rejects(send(last,first.length,{}, {fingerprint:hash('fake')}))
 const result=await send(last,first.length,{signal:ctrl.signal})
 assert.equal(result.state,'completed')
 assert.equal(result.bytes,total)
 assert.equal((await send(last,first.length)).result.videoId,'v')
 assert.equal(sent,1)
 assert.deepEqual(await readdir(service.parts.root),[])
 await send(first,0,{requestId:'discard'})
 assert.equal((await service.call('cancel_upload',{...input,arguments:{requestId:'discard'}})).state,'cancelled')
 assert.deepEqual(await readdir(service.parts.root),[])
})
test('late initial PUT excludes handshake and a burst cannot double the estimate',()=>{
 let now=0
 const seen=[],meter=transferMeter(1e7,r=>seen.push(r),()=>now)
 meter('uploading')
 now=6000;meter('uploading',1e6)
 assert.equal(seen.at(-1).rate,0)
 now=7000;meter('uploading',2e6)
 assert.equal(seen.at(-1).rate,1e6)
 now=7500;meter('uploading',9e6)
 assert.ok(seen.at(-1).rate<=1125000)
})
