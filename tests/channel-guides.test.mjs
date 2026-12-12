import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'

const root = new URL('../examples/plugin-content/channel-guides/1.0.0/', import.meta.url)
const source = fileURLToPath(new URL('source/', root))
const read = name => readFile(join(source, name))
const release = JSON.parse(await read('release.json'))
const {routes} = JSON.parse(await readFile(new URL('routes.review.json', root)))
const sha = file => createHash('sha256').update(file).digest('hex')

test('optional channel guides contain only pinned skills and licenses', async () => {
  assert.equal(release.packageId, 'ordiweft-examples/channel-guides')
  assert.equal(release.version, '1.0.0')
  assert.equal(release.runtime, 'data')
  assert.deepEqual(release.requirements, [])
  const ids = Object.keys(release.definitions)
  assert.equal(ids.length, 31)
  assert.deepEqual(release.contributions, ids.map(id => ({id, kind:'content'})))
  const files = ['LICENSE', 'NOTICE']
  for (const id of ids) {
    assert.match(id, /^[a-z][a-z0-9-]{0,63}$/)
    const path = 'definitions/' + id + '.json'
    const entry = 'skills/' + id + '/SKILL.md'
    files.push(path, entry)
    assert.equal(release.definitions[id], path)
    assert.deepEqual(JSON.parse(await read(path)), {version:1, id, kind:'content', content:{type:'agent-skill', entry}})
  }
  assert.deepEqual(release.files.map(f => f.path).sort(), files.sort())
  for (const {path, bytes, sha256} of release.files) {
    const file = await read(path)
    assert.equal(file.length, bytes, path)
    assert.equal(sha(file), sha256, path)
  }
})

test('review maps unique, case-sensitive channel IDs to the right field guide', async () => {
  const pairs = new Set()
  const ids = new Set()
  const counts = {image:0, video:0, music:0, speech:0}
  for (const {reference,scope,provider,models,domain} of routes) {
    assert.match(reference, /^plugin:[a-f0-9]{64}:[a-z0-9-]+$/)
    const id = reference.split(':')[2]
    assert.ok(Object.hasOwn(release.definitions, id) && !ids.has(id), id)
    ids.add(id)
    assert.equal(scope, 'canvas')
    assert.ok(provider && models.length && models.length <= 12, id)
    const file = await read('skills/' + id + '/SKILL.md')
    assert.ok(file.length <= 12000, id)
    const [, header, body] = file.toString().split(/^---\n/m)
    assert.ok(header.includes('name: ' + id + '\n') && header.includes('domain: ' + domain + '\n'), id)
    assert.match(header, /^  scopes: \[canvas\]$/m)
    assert.deepEqual(JSON.parse(/^  models: (.*)$/m.exec(header)[1]), models.map(m => m.toLowerCase()))
    const parts = body.split(/^## Quick rewrite$/m)
    assert.equal(parts.length, 2, id)
    assert.ok(parts[1].trim() && Buffer.byteLength(parts[1]) <= 1024, id)
    if (domain === 'video') assert.match(parts[0], /^## Reference production$/m)
    const links = [...header.matchAll(/^    - (https:\/\/\S+)$/gm)].map(match => match[1])
    assert.ok(links.length >= 2, id)
    const pinned = /^https:\/\/github\.com\/xurunxin\/ordiweft-plugins\/blob\/[a-f0-9]{40}\/(plugins\/[a-z0-9-]+\/[a-z0-9-]+\/\d+\.\d+\.\d+\/source\/release\.json)$/.exec(links.at(-1))
    assert.ok(pinned, id)
    const {generation} = JSON.parse(await readFile(new URL('../' + pinned[1], import.meta.url)))
    assert.equal(generation.id, provider)
    for (const model of models) {
      const key = provider + '/' + model
      assert.ok(!pairs.has(key), key)
      pairs.add(key)
      const declared = generation.models.find(m => m.id === model)
      assert.ok(declared && !declared.hidden, key)
      assert.equal(declared.capability === 'voice.design' ? 'speech' : declared.capability.split('.')[0], domain, key)
      counts[domain]++
    }
  }
  assert.equal(ids.size, release.contributions.length)
  assert.deepEqual(counts, {image:16, video:51, music:8, speech:7})
})

const tool = process.env.ORDIWEFT_PLUGIN_CLI
const toolHash = process.env.ORDIWEFT_PLUGIN_CLI_SHA256
test('host packs the exact reviewed digest once and refuses overwrite', {skip:!tool || !toolHash}, async t => {
  assert.equal(sha(await readFile(tool)), toolHash)
  const dir = await mkdtemp(join(tmpdir(), 'channel-guides-'))
  t.after(() => rm(dir, {recursive:true,force:true}))
  const out = join(dir, 'guides.zip')
  const pack = () => spawnSync(tool, ['pack','-root',source,'-out',out], {encoding:'utf8'})
  const first = pack()
  assert.equal(first.status, 0, first.stderr)
  const {digest,execution} = JSON.parse(first.stdout)
  assert.equal(execution, 'not_run')
  for (const r of routes) assert.equal(r.reference.split(':')[1], digest)
  const before = sha(await readFile(out))
  assert.notEqual(pack().status, 0)
  assert.equal(sha(await readFile(out)), before)
})
