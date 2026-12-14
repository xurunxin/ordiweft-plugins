import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {dirname,join} from 'node:path'
import {mkdir,readFile,writeFile,rename,rm,readdir} from 'node:fs/promises'
import {Readable} from 'node:stream'

const size=4*1024**2, ttl=24*3600_000
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)
export const validTitle=t=>typeof t==='string'&&t.length<=160&&!/[\\/<>:"|?*\x00-\x1f]/.test(t)&&/[.](mp4|mov|webm|mkv|avi|m4v)$/i.test(t)

// Acknowledgements only follow an atomic rename. The encrypted ledger owns the
// confirmed offset. A crash before the ledger update can only orphan one part.
export class VideoParts{
 constructor(db,store){
  this.db=db
  this.root=store&&join(dirname(store),'video-parts-v1')
  this.busy=new Set()
 }
 async discard(key){
  this.db.remove('stage',key)
  if(this.root)await rm(join(this.root,key),{recursive:true,force:true})
 }
 async sweep(){
  if(!this.root)return
  for(const key of await readdir(this.root).catch(()=>[])){
   if(!hex(key)||this.busy.has(key))continue
   const row=this.db.get('stage',key)
   if(!row||Date.now()-row.updatedAt>ttl||this.db.get('receipt',key))await this.discard(key)
  }
 }
 async accept(key,scope,requestId,a,stream){
  const {title,projectId,folderId,total,fingerprint,offset,partHash}=a
  if(!this.root||!validTitle(title)||a.assetId||a.nodeId||a.sha256||
     !hex(fingerprint)||!hex(partHash)||!Number.isSafeInteger(total)||total<1||total>4*1024**3||
     !Number.isSafeInteger(offset)||offset<0||offset>=total||offset%size)throw Error('分片参数无效')
  const count=Math.min(size,total-offset)
  if(Number(stream.headers?.['content-length'])!==count)throw Error('分片大小不符')
  let row=this.db.get('stage',key)
  if(row&&Date.now()-row.updatedAt>ttl){await this.discard(key);row=null}
  if(!row){
   if(offset)throw Error('续传已过期，请重新上传')
   const usage=this.db.db.prepare("SELECT id,body FROM records WHERE kind='stage'").all().map(r=>this.db.open('stage',r.id,r.body))
   if(usage.filter(x=>x.scope===scope).length>=3||usage.length>=64||usage.reduce((n,x)=>n+x.total,0)+total>16*1024**3)
    throw Error('续传空间不足，请先清理暂停的上传')
   row={scope,op:'upload_video',requestId,title,projectId,folderId,total,fingerprint,loaded:0,at:Date.now(),phase:'receiving',state:'paused'}
  }
  if(row.total!==total||row.fingerprint!==fingerprint||row.title!==title||row.projectId!==projectId||row.folderId!==folderId||offset>row.loaded)
   throw Error('文件或目标位置不符，请从最近上传中继续')
  const buffers=[]
  let bytes=0
  for await(const chunk of stream){
   bytes+=chunk.length
   if(bytes>count)throw Error('分片过长')
   buffers.push(chunk)
  }
  const data=Buffer.concat(buffers)
  if(bytes!==count||digest(data)!==partHash)throw Error('分片校验失败，请重新选择原文件')
  const dir=join(this.root,key)
  if(offset<row.loaded){
   if(row.loaded!==offset+bytes||row.lastHash!==partHash)throw Error('请刷新续传进度')
   return {row}
  }
  if(offset+bytes<total){
   await mkdir(dir,{recursive:true,mode:0o700})
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.db.key,iv)
   cipher.setAAD(Buffer.from('part:'+key+':'+offset))
   const body=Buffer.concat([cipher.update(data),cipher.final()])
   const dest=join(dir,String(offset))
   await writeFile(dest+'.tmp',Buffer.concat([iv,cipher.getAuthTag(),body]),{mode:0o600})
   await rename(dest+'.tmp',dest)
   Object.assign(row,{updatedAt:Date.now(),loaded:offset+bytes,bytes:offset+bytes,lastHash:partHash})
   this.db.put('stage',key,row)
   return {row}
  }
  const secret=this.db.key
  async function* assemble(){
   const hashes=[]
   for(let n=0;n<offset;n+=size){
    const sealed=await readFile(join(dir,String(n)))
    const dec=createDecipheriv('aes-256-gcm',secret,sealed.subarray(0,12))
    dec.setAAD(Buffer.from('part:'+key+':'+n))
    dec.setAuthTag(sealed.subarray(12,28))
    const part=Buffer.concat([dec.update(sealed.subarray(28)),dec.final()])
    hashes.push(digest(part))
    yield part
   }
   hashes.push(partHash)
   if(digest(hashes.join(''))!==fingerprint)throw Error('视频完整性校验失败')
   yield data
  }
  const source=Readable.from(assemble(),{highWaterMark:1})
  source.headers={'content-length':String(total)}
  return {row,source}
 }
}
