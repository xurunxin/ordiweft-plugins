import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'

// Single service instance. All account state and review records are ciphertext.
export class Vault{
 constructor(path,key){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Expected 32-byte key')
  this.key=key
  this.db=new DatabaseSync(path)
  this.db.exec('CREATE TABLE IF NOT EXISTS records(kind TEXT, id TEXT, scope TEXT, body BLOB NOT NULL, PRIMARY KEY(kind,id)); CREATE INDEX IF NOT EXISTS group_idx ON records(kind,scope)')
 }
 seal(kind,id,value){
  const nonce=randomBytes(12)
  const c=createCipheriv('aes-256-gcm',this.key,nonce)
  c.setAAD(Buffer.from(kind+':'+id))
  const data=Buffer.concat([c.update(JSON.stringify(value)),c.final()])
  return Buffer.concat([nonce,c.getAuthTag(),data])
 }
 open(kind,id,body){
  const c=createDecipheriv('aes-256-gcm',this.key,body.slice(0,12))
  c.setAAD(Buffer.from(kind+':'+id))
  c.setAuthTag(body.slice(12,28))
  return JSON.parse(Buffer.concat([c.update(body.slice(28)),c.final()]).toString())
 }
 get(kind,id){
  const row=this.db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id)
  return row&&this.open(kind,id,row.body)
 }
 list(kind,scope){
  return this.db.prepare('SELECT id,body FROM records WHERE kind=? AND scope=? ORDER BY rowid').all(kind,scope).map(r=>this.open(kind,r.id,r.body))
 }
 put(kind,id,value){
  this.db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?)').run(kind,id,value.scope||'',this.seal(kind,id,value))
 }
 claim(kind,id,value){
  return this.db.prepare('INSERT OR IGNORE INTO records VALUES(?,?,?,?)').run(kind,id,value.scope||'',this.seal(kind,id,value)).changes===1
 }
 remove(kind,id){this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id)}
 recover(){
  for(const {id,body} of this.db.prepare("SELECT id,body FROM records WHERE kind='receipt'").all()){
   const r=this.open('receipt',id,body)
   if(r.state==='pending')this.put('receipt',id,{...r,state:'unknown',error:'服务重启，请核对原始操作'})
  }
 }
}
