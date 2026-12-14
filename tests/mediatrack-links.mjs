import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {parseReview} from '../native/mediatrack/guest.mjs'
import {Vault} from '../native/mediatrack/storage.mjs'
import {ReviewService} from '../native/mediatrack/service.mjs'
import {tools} from '../native/mediatrack/manifest.mjs'

const url='https://app.mediatrack.cn/reviews/123/456?inviteid=test&ignored=1'
const ref={projectId:'123',videoId:'456',commentId:'789'}
test('only canonical review pages and first-party short links',()=>{
 assert.deepEqual(parseReview(url),{id:'123',initial:'456',url:url.split('/456')[0],query:'?inviteid=test'})
 assert.equal(parseReview('https://mdl.ink/Abc1234').short,'https://mdl.ink/Abc1234')
 for(const value of ['http://mdl.ink/Abc1234','https://mdl.ink:9292/test','https://mdl.ink@localhost/test','https://other.example/reviews/123','https://app.mediatrack.cn/player/123',url+'#hash'])assert.throws(()=>parseReview(value))
 assert.ok(!tools.some(t=>t.name==='import_review'))
})

function fixture(t){
 const db=new Vault(':memory:',randomBytes(32))
 let required='',revoked=false,contexts=0
 const send=(data,location)=>({status:()=>302,headers:()=>({location}),ok:()=>true,json:()=>data,dispose:async()=>{}})
 const api='https://kayn.api.mediatrack.cn/v1/public/reviews/123'
 const request={
  async get(target,opts){
   assert.equal(opts.maxRedirects,0)
   if(target.startsWith('https://mdl.ink/'))return send({},target.endsWith('unsafe')?'https://other.example/':url)
   assert.ok(target.startsWith(api+'/assets/0/children?'))
   if(revoked)return send({code:403})
   if(new URL(target).searchParams.get('password')!==required)return send({code:10003})
   return send({data:{list:[{type:0,id:'456',category:1,title:'合成视频'},{type:0,id:'111',category:1,title:'其他视频'}]}})
  },
  async post(target,opts){
   assert.equal(target,api+'/comments')
   assert.equal(opts.data.password,required)
   assert.deepEqual(opts.data.asset_ids,['456'])
   const reply={asset_id:'456',parent_id:'789',id:'1',text:'收到'}
   const note={asset_id:'456',id:'789',begin:1234,end:4321,text:'建议',replies:[reply,{...reply,is_private:true}]}
   return send({data:{total:4,items:[note,{...note,is_private:1},{...note,removed_at:'now'},{...note,asset_id:'111'}]}})
  }
 }
 const browser={newContext:async()=>{contexts++;return {request,route:async()=>{},close:async()=>{contexts--}}}}
 const service=new ReviewService(db,{browser,account:()=>({revision:'signed'})})
 const call=(op,args={},actor='A',canvas='C',account,requestId=randomUUID())=>service.call(op,{actor,canvas,requestId,account:account??service.guests.account(actor,canvas)?.revision,arguments:args})
 t.after(async()=>{await service.guests.suspend();db.db.close();assert.equal(contexts,0)})
 return {db,service,call,lock:()=>{required='test-secret'},revoke:()=>{revoked=true}}
}

test('short links, optional password, no downgrade to signed-in writes',async t=>{
 const {db,call,lock}=fixture(t)
 assert.ok((await call('import_review',{url:'https://mdl.ink/unsafe'})).error)
 const plain=await call('import_review',{url:'https://mdl.ink/public'})
 assert.equal(plain.comments,1)
 assert.equal(plain.videos,1)
 lock()
 assert.match((await call('import_review',{url})).error,/需要访问密码/)
 assert.match((await call('import_review',{url,password:'bad'})).error,/不正确/)
 assert.equal((await call('account')).revision,plain.revision)
 const guest=await call('import_review',{url,password:'test-secret'})
 assert.notEqual(guest.revision,plain.revision)
 assert.deepEqual(guest.tools,['list_todos','list_reviews','get_thread','set_todo_status'])
 assert.equal((await call('list_todos',{},'A','C',plain.revision)).expired,true)
 assert.equal((await call('reply_comment',ref,'A','C','signed')).expired,true)
 for(const op of ['login','upload_video','create_project','link_asset','reply_comment','create_comment','unlink_asset'])assert.match((await call(op,ref)).error,/只读/)
 assert.ok((await call('preview_seek',{...ref,videoId:'111'})).error)
 const list=await call('list_reviews')
 assert.equal(list.items.length,1)
 assert.equal(list.items[0].kind,'range')
 assert.equal(list.items[0].count,1)
 assert.equal((await call('get_thread',ref)).items[0].text,'收到')
 assert.doesNotMatch(JSON.stringify([guest,list]),/test-secret|inviteid/)
 assert.ok(!Buffer.from(db.db.prepare("SELECT body FROM records WHERE kind='guest'").get().body).includes('test-secret'))
 await call('disconnect')
 assert.equal((await call('account')).revision,'signed')
})

test('todo is local, shared only within the linked canvas, survives restart, respects revocation',async t=>{
 const {call,service,revoke}=fixture(t)
 await call('import_review',{url})
 const [note]=(await call('list_todos')).items
 await call('mark_read',{...ref,marker:note.marker})
 const id=randomUUID()
 assert.equal((await call('set_todo_status',{...ref,done:true},'A','C',undefined,id)).state,'completed')
 await service.guests.suspend()
 const [updated]=(await call('list_todos')).items
 assert.ok(updated.done&&!updated.unread)
 assert.equal((await call('account',{},'B')).revision,'signed')
 await call('import_review',{url},'B')
 const [shared]=(await call('list_todos',{},'B')).items
 assert.ok(shared.done&&shared.unread)
 await call('import_review',{url},'B','D')
 assert.equal((await call('list_todos',{},'B','D')).items[0].done,false)
 await call('set_todo_status',{...ref,done:false})
 await call('set_todo_status',{...ref,done:true},'A','C',undefined,id)
 assert.equal((await call('list_todos')).items[0].done,false)
 revoke()
 for(const op of ['list_todos','get_thread','set_todo_status','preview_seek'])assert.ok((await call(op,{...ref,done:true})).error)
})
