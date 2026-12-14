import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {Vault} from './storage.mjs'
import {ReviewService} from './service.mjs'
import {comment} from './client.mjs'
import {newComment} from './annotations.mjs'
import {transferMeter} from './transfer.mjs'

function fixture(t){
 const db=new Vault(':memory:',randomBytes(32))
 t.after(()=>db.db.close())
 let replies=[],visible=true,unknown=false
 const posts=[]
 const remote={
  publish:async(videoId,payload)=>{posts.push({videoId,payload});return {id:'created',videoId}},
  team:'team',visible:async()=>visible,video:async()=>({title:'剪辑 V1'}),
  comments:async()=>[comment({id:'1877654321098765432',text:'提前两帧',begin:1040,replies_count:replies.length})],
  replies:async()=>replies,
  reply:async(_,text)=>{replies.push({text});if(unknown)throw Error('disconnect');return {id:'r1'}},
  upload:async(_,path,signal,guard)=>{guard();return {id:'uploaded',title:'clip.mp4'}}
 }
 const service=new ReviewService(db,{account:actor=>({revision:actor}),client:async()=>remote})
 const call=(op,args={},over={},body)=>service.call(op,{actor:'A',canvas:'c',account:'A',requestId:randomUUID(),arguments:args,...over},body)
 return {db,call,posts,remote,hide:()=>visible=false,drop:()=>unknown=true}
}
test('rates use observed bytes per stage and ignore stale or out-of-range offsets',()=>{
 let now=0
 const samples=[],report=transferMeter(1000,s=>samples.push(s),()=>now)
 report('receiving');now=500;report('receiving',250)
 assert.equal(samples.at(-1).rate,500)
 report('uploading')
 assert.equal(samples.at(-1).rate,0)
 now=1500;report('uploading',600)
 now=2500;report('uploading',500);report('uploading',1001)
 assert.deepEqual(samples.at(-1),{phase:'uploading',total:1000,loaded:600,rate:600,updatedAt:1500})
})
test('partial upload stays private, cancellation after dispatch is uncertain and never replays',async t=>{
 const {call,remote}=fixture(t)
 const args={projectId:'p',title:'clip.mp4'},requestId='sample'
 const body=Readable.from([Buffer.from('video')])
 body.headers={'content-length':'5'}
 let attempts=0
 const progress=Promise.withResolvers()
 remote.upload=async(_,path,signal,guard,report)=>{
  attempts++;guard();report('uploading',5)
  progress.resolve()
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  throw Error('aborted')
 }
 const task=call('upload_video',args,{requestId},body)
 await progress.promise
 const row=await call('get_upload_status',{requestId})
 assert.equal(row.state,'pending');assert.equal(row.phase,'uploading')
 assert.equal(row.total,5);assert.equal(row.loaded,5)
 assert.equal((await call('get_upload_status',{requestId},{canvas:'other'})).state,'missing')
 await call('cancel_upload',{requestId})
 assert.equal((await task).state,'unknown')
 assert.equal((await call('upload_video',args,{requestId},body)).state,'unknown')
 assert.equal(attempts,1)
})
const video={projectId:'project',videoId:'v1'},thread={...video,commentId:'1877654321098765432'}
test('timed review, native drawings, attachment privacy and original write receipt',async t=>{
 const {call,posts,hide}=fixture(t)
 const data={x:.1,y:.2,x2:.7,y2:.8}
 const annotation=JSON.stringify(['rect','arrow','path','text'].map(type=>({
  type,stroke:'#EC4545',strokeWidth:3,useRatio:true,data:type==='path'?[[.1,.2],[.3,.4]]:{...data,text:'说明',fontSize:16}
 })))
 const a={...video,begin:3000,end:4733,text:'',annotation}
 assert.equal(comment({id:'a',begin:0,end:0}).kind,'point')
 assert.equal(comment({id:'b',begin:null}).kind,'general')
 const mapped=comment({...a,id:'c',attachments:[{title:'附件',url:'secret',file:{mime:'image/png',src:'secret'}}]})
 assert.equal(mapped.kind,'range')
 assert.equal(mapped.shapes.length,4)
 assert.ok(!JSON.stringify(mapped).includes('secret'))
 assert.throws(()=>newComment({...a,end:2000}))
 assert.throws(()=>newComment({...a,annotation:annotation.replace('0.1','-2')}))
 assert.deepEqual(comment({id:'c',annotation:'<svg>'}).shapes,[])
 assert.ok((await call('create_comment',a)).error)
 await call('link_asset',video)
 for(let i=0;i<2;i++)assert.equal((await call('create_comment',a,{requestId:'post'})).result.id,'created')
 assert.equal(posts.length,1)
 assert.deepEqual(posts[0].payload.mentions,{})
 assert.equal(posts[0].payload.end,4733)
 assert.equal(posts[0].videoId,video.videoId)
 hide()
 assert.ok((await call('create_comment',a)).error)
 assert.equal(posts.length,1)
})
test('shared checks, private read markers, original thread and remote visibility',async t=>{
 const {call,hide}=fixture(t)
 await call('link_asset',video)
 const first=(await call('list_todos')).items[0]
 assert.equal(first.begin,1040)
 await call('set_todo_status',{...thread,done:true})
 await call('mark_read',{...thread,marker:first.marker})
 assert.equal((await call('list_todos')).items[0].unread,false)
 const second=(await call('list_todos',{},{actor:'B',account:'B'})).items
 assert.equal(second[0].done,true)
 assert.equal(second[0].unread,true)
 assert.equal((await call('list_todos',{},{canvas:'different'})).items.length,0)
 assert.ok((await call('list_todos',{},{actor:'B'})).expired)
 await call('reply_comment',{...thread,text:'收到'})
 assert.equal((await call('list_todos')).items[0].unread,true)
 assert.equal((await call('get_thread',thread)).items[0].text,'收到')
 hide()
 assert.equal((await call('list_todos')).items.length,0)
 assert.ok((await call('get_thread',thread)).error)
})
test('unknown writes retain exact receipt and do not replay',async t=>{
 const {call,drop}=fixture(t)
 await call('link_asset',video)
 drop()
 for(let i=0;i<2;i++)assert.equal((await call('reply_comment',{...thread,text:'确认'},{requestId:'same'})).state,'unknown')
 assert.equal((await call('get_thread',thread)).items.length,1)
})
test('video uploads, result reconciliation and encrypted storage',async t=>{
 const {call,db}=fixture(t)
 const result=await call('upload_video',{projectId:'p',title:'clip.mp4'},{requestId:'upload'},Readable.from([Buffer.from('test clip')]))
 assert.equal(result.state,'completed')
 assert.equal((await call('get_upload_status',{requestId:'upload'})).result.videoId,'uploaded')
 assert.equal((await call('list_todos')).videos.length,1)
 assert.equal((await call('upload_video',{title:'../another.mp4'},{},Readable.from([]))).state,'failed')
 db.put('account','key',{label:'private-fixture'})
 assert.ok(!Buffer.from(db.db.prepare("SELECT body FROM records WHERE kind='account'").get().body).includes('private-fixture'))
 db.put('receipt','stale',{state:'pending'});db.recover()
 assert.equal(db.get('receipt','stale').state,'unknown')
 assert.throws(()=>comment({id:9007199254740992}))
})
