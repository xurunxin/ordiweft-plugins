import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const bytes=await readFile(path.join(root,'contracts/agent/1.0.0/models.json'))
if(process.argv[2])assert.ok(bytes.equals(await readFile(process.argv[2])), 'Host and plugin contracts differ')
const catalog=JSON.parse(bytes)
assert.equal(catalog.version,'1.0.0')
assert.ok(catalog.models?.length)
const models=new Set()
let promotions=0
for(const entry of catalog.models){
  const {provider,version,id,example}=entry
  const key=[provider,version,id].join('/')
  assert.match(entry.package,/^[a-z0-9-]+\/[a-z0-9-]+$/)
  assert.match(version,/^\d+\.\d+\.\d+$/)
  assert.ok(provider&&id&&!models.has(key),key)
  models.add(key)
  // Read only the release description. No imports or calls into any package.
  const manifest=JSON.parse(await readFile(path.join(root,'plugins',entry.package,version,'source/release.json'),'utf8')).generation
  assert.equal(manifest.id,provider,key)
  assert.equal(manifest.version,version,key)
  const model=manifest.models.find(m=>m.id===id)
  assert.ok(model,key)
  const validate=values=>{
    assert.ok(values&&Object.keys(values).length,key)
    for(const [k,v] of Object.entries(values)){
      const field=model.fields[k]
      assert.ok(field,key+' '+k)
      assert.ok(field.type==='integer'?Number.isSafeInteger(v):typeof v===field.type,key+' '+k+' type')
      if(field.enum?.length)assert.ok(field.enum.includes(v),key+' '+k+' enum')
      if(field.minimum!=null)assert.ok(v>=field.minimum,key+' '+k+' minimum')
      if(field.maximum!=null)assert.ok(v<=field.maximum,key+' '+k+' maximum')
    }
  }
  validate(example)
  for(const rule of entry.exclude??[]){
    validate(rule.if)
    if(rule.require)validate(rule.require)
    assert.ok(rule.omit?.length||rule.require,key)
    for(const k of rule.omit??[])assert.ok(Object.hasOwn(model.fields,k),key+' '+k)
    if(Object.entries(rule.if).every(([k,v])=>example[k]===v)){
      for(const k of rule.omit??[])assert.ok(!Object.hasOwn(example,k),key)
      for(const [k,v] of Object.entries(rule.require??{}))assert.equal(example[k],v,key)
    }
  }
  for(const size of entry.sizes??[]){
    validate(size.when)
    assert.match(size.ratio,/^[1-9]\d*:[1-9]\d*$/)
    assert.ok(['driver','adaptive','observed'].includes(size.evidence),key)
    for(const n of [size.width,size.height])assert.ok(Number.isSafeInteger(n)&&n>0,key)
    if(size.evidence==='driver')assert.equal(size.when.aspect_ratio??size.when.ratio,size.ratio,key)
  }
  if(model.draftOutput){
    const pair=manifest.models.find(m=>m.id===model.draftOutput.finalModel)
    assert.ok(pair?.fromDraft?.models?.includes(id),key)
    assert.equal(pair.fields[pair.fromDraft.parameter].type,'string',key)
    assert.equal(model.fields[model.draftOutput.parameter].type,'boolean',key)
    promotions++
  }
}
console.log(JSON.stringify({contracts:models.size,promotions,metadata:'PASS',hostCopy:process.argv[2]?'PASS':'NOT_RUN',execution:'NOT_RUN',publication:'NOT_RUN'}))
