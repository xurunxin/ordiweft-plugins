import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const root = new URL('../plugins/ordiweft-migrations/product-skills/', import.meta.url)
const read = (version, path) => readFile(new URL(`${version}/source/${path}`, root))
const previous = '1.2.0'
const current = '1.4.0'
const release = JSON.parse(await read(current, 'release.json'))
const workflows = ['workflow-character-series', 'workflow-finished-video', 'workflow-product-visual', 'workflow-shot-design']

// These immutable releases use simple scalar and inline list headers.
// The host is responsible for validating the complete SKILL.md grammar.
async function skill(version, id) {
  const raw = (await read(version, `skills/${id}/SKILL.md`)).toString()
  const [start, header, body] = raw.split(/^---\n/m)
  assert.equal(start, '', id)
  assert.ok(body?.trim(), id)
  const field = key => {
    const row = header.split('\n').find(line => line.trimStart().startsWith(key + ':'))
    assert.ok(row, `${id} is missing ${key}`)
    return row.slice(row.indexOf(':') + 1).trim()
  }
  assert.equal(field('name'), id)
  return {raw, header, body, version: JSON.parse(field('version')), domain: field('domain'),
    models: JSON.parse(field('models')), scopes: JSON.parse(field('scopes'))}
}

test('creative skills are data-only and every licensed file is pinned', async () => {
  assert.equal(release.version, current)
  assert.equal(release.runtime, 'data')
  assert.deepEqual(release.requirements, [])
  const ids = Object.keys(release.definitions)
  assert.equal(ids.length, 72)
  assert.deepEqual(release.contributions, ids.map(id => ({id, kind:'content'})))
  const expected = ['LICENSE', 'NOTICE']
  for (const id of ids) {
    const path = `definitions/${id}.json`
    const entry = `skills/${id}/SKILL.md`
    expected.push(path, entry)
    assert.equal(release.definitions[id], path)
    assert.deepEqual(JSON.parse(await read(current, path)), {version:1, id, kind:'content', content:{type:'agent-skill', entry}})
  }
  assert.deepEqual(release.files.map(file => file.path).sort(), expected.sort())
  for (const {path, bytes, sha256} of release.files) {
    const file = await read(current, path)
    assert.equal(file.length, bytes, path)
    assert.equal(createHash('sha256').update(file).digest('hex'), sha256, path)
  }
})

test('previous skill IDs and bindings survive the upgrade, changed texts have newer versions', async () => {
  const old = JSON.parse(await read(previous, 'release.json'))
  for (const id of Object.keys(old.definitions)) {
    const a = await skill(previous, id)
    const b = await skill(current, id)
    for (const key of ['domain', 'models', 'scopes']) assert.deepEqual(b[key], a[key], id)
    if (a.raw !== b.raw) {
      assert.ok(b.version.localeCompare(a.version, 'en', {numeric:true}) > 0, id)
    }
  }
})

test('workflows stay optional and model guides contain a bounded rewrite and sources', async () => {
  const ids = Object.keys(release.definitions)
  assert.deepEqual(ids.filter(id => id.startsWith('workflow-')).sort(), workflows)
  for (const id of ids) {
    const doc = await skill(current, id)
    if (workflows.includes(id)) {
      assert.equal(doc.domain, 'planning', id)
      assert.deepEqual(doc.models, [], id)
      assert.deepEqual(doc.scopes, ['canvas'], id)
      assert.match(doc.header, /https:\/\//, id)
    }
    if (!doc.models.length) continue
    assert.match(doc.header, /https:\/\//, id)
    const sections = doc.body.split(/^## Quick rewrite\s*$/m)
    assert.equal(sections.length, 2, id)
    const short = sections[1].split(/^## /m)[0].trim()
    assert.ok(short && Buffer.byteLength(short) <= 1024, id)
    if (doc.domain === 'video') assert.match(doc.body, /^## Reference production$/m, id)
  }
})

test('each model example links to its own guide and cites a matching primary source', async () => {
  const handbook = new URL('../docs/creative-examples.md', import.meta.url)
  const text = await readFile(handbook, 'utf8')
  const examples = text.split(/^### /m).slice(1)
  const ids = []
  for (const example of examples) {
    const link = example.match(/^\[[^\]]+\]\(([^)]+\/skills\/([^/]+)\/SKILL.md)\)/)
    assert.ok(link, example.split('\n')[0])
    const id = link[2]
    const guide = await skill(current, id)
    assert.ok(guide.models.length, id)
    assert.equal(await readFile(new URL(link[1], handbook), 'utf8'), guide.raw, id)
    const primary = example.match(/\[(?:厂商|项目)说明\]\((https:\/\/[^)]+)\)/)
    assert.ok(primary && guide.header.includes(primary[1]), id)
    for (const [, url] of example.matchAll(/\[社区示例\]\(([^)]+)\)/g)) {
      assert.match(url, /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\//, id)
    }
    ids.push(id)
  }
  const expected = []
  for (const id of Object.keys(release.definitions)) {
    if ((await skill(current, id)).models.length) expected.push(id)
  }
  assert.deepEqual(ids.sort(), expected.sort())
})

test('patch release keeps the 64-skill catalog and the H3 quick and reference contracts', async () => {
  const current = '1.3.1'
  const release = JSON.parse(await read(current, 'release.json'))
  const original = '1.3.0'
  const before = JSON.parse(await read(original, 'release.json'))
  assert.deepEqual(release.definitions, before.definitions)
  const changed = release.files.filter(file => {
    const old = before.files.find(entry => entry.path === file.path)
    return !old || old.bytes !== file.bytes || old.sha256 !== file.sha256
  })
  assert.deepEqual(changed.map(f => f.path), ['skills/prompt-h3/SKILL.md'])
  const a = await skill(original, 'prompt-h3')
  const b = await skill(current, 'prompt-h3')
  assert.equal(b.version, '1.3.4')
  assert.equal(b.header, a.header.replace('version: "1.3.3"', 'version: "1.3.4"'))
  assert.equal(b.body.split('## Quick rewrite')[1], a.body.split('## Quick rewrite')[1])
  for (const term of ['modelInputPorts', 'patch.order', 'ReferencePlan', 'referenceRole=last_frame',
    'Frame alignment:', 'retention_analysis', 'overall_soundscape', 'non_diegetic_music', 'N/A']) {
    assert.ok(b.body.includes(term), term)
  }
  // Actual serialized size is verified against the host catalog and its
  // metadata. Keep enough room here for both a workflow and video rules.
  assert.ok(Buffer.byteLength(b.raw) <= 10500)
})

test('motion guidance updates only the workbench and final video skills', async () => {
  const current = '1.3.2'
  const release = JSON.parse(await read(current, 'release.json'))
  const prior = JSON.parse(await read('1.3.1', 'release.json'))
  assert.deepEqual(release.definitions, prior.definitions)
  const changed = release.files.filter(f => !prior.files.some(p => p.path === f.path && p.sha256 === f.sha256))
  const updates = ['workbench-assets', 'workbench-editing', 'workflow-finished-video']
  assert.deepEqual(changed.map(f => f.path), updates.map(id => `skills/${id}/SKILL.md`))
  for (const id of updates) {
    const doc = await skill(current, id)
    const old = await skill('1.3.1', id)
    assert.ok(doc.version.localeCompare(old.version, 'en', {numeric:true}) > 0)
    for (const field of id === 'workbench-assets' ? ['motion.import_media','offset','sound','volume'] : ['threeD','rotationX','rotationY','blend']) {
      assert.ok(doc.body.includes(field), field)
    }
  }
})

test('motion guides keep the 64 existing bindings and supply self-contained validation examples', async () => {
  const last = '1.3.2'
  const prior = JSON.parse(await read(last, 'release.json'))
  const scopes = ['canvas']
  const additions = ['audio', 'composite', 'expressions', 'particles', 'preview', 'shader', 'space', 'timing'].map(k => 'workbench-motion-' + k)
  const updated = ['workbench-assets', 'workbench-editing', 'workflow-finished-video']
  assert.deepEqual(Object.keys(release.definitions).filter(id => !(id in prior.definitions)), additions)
  for (const [id, path] of Object.entries(prior.definitions)) {
    assert.equal(release.definitions[id], path)
    assert.deepEqual(await read(current, path), await read(last, path))
    const a = await skill(last, id), b = await skill(current, id)
    for (const key of ['scopes', 'domain', 'models']) assert.deepEqual(b[key], a[key], id)
    if (!updated.includes(id)) assert.equal(a.raw, b.raw, id)
    else {
      assert.ok(b.version.localeCompare(a.version, 'en', {numeric:true}) > 0)
      assert.match(b.body, /motion\.validate/)
    }
  }
  for (const id of additions) {
    const guide = await skill(current, id)
    assert.equal(guide.domain, 'storyboard')
    assert.deepEqual(guide.scopes, scopes)
    assert.deepEqual(guide.models, [])
    assert.match(guide.header, /motion-workbench\.md/)
    assert.ok(Buffer.byteLength(guide.raw) <= 4500)
    assert.match(guide.body, /motion\.validate/)
    const blocks = [...guide.body.matchAll(/```json\n([\s\S]*?)\n```/g)]
    assert.equal(blocks.length, 1, id)
    const {settings, layers, checkFrames = [], nodeId} = JSON.parse(blocks[0][1])
    assert.equal(nodeId, undefined)
    const ids = new Set(layers.map(l => l.id))
    assert.equal(ids.size, layers.length)
    assert.ok(layers.length > 0 && layers.every(l => l.kind && l.name && !('src' in l) && !('locked' in l)))
    assert.ok(checkFrames.length <= 8 && checkFrames.every(f => Number.isInteger(f) && f >= 0 && f < settings.frames))
  }
})
