import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readdir, readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

// Include historical copies outside the current registry. No package code runs.
async function contentReleases() {
  const releases = []
  const manifests = []
  for (const folder of ['plugins', 'examples/plugin-content', 'channels']) {
    for (const file of await readdir(path.join(root, folder), {recursive:true})) {
      if (path.basename(file) === 'release.json') manifests.push(path.join(folder, file))
    }
  }
  for (const file of manifests) {
    const manifest = JSON.parse(await readFile(path.join(root, file)))
    if (!manifest.contributions?.some(c => c.kind === 'content')) continue
    const {packageId, version} = manifest
    const [publisher,name] = packageId.split('/')
    if (file.startsWith('channels' + path.sep)) {
      assert.equal(publisher, 'ordiweft-migrations')
      assert.equal(file, path.join('channels', name, 'release.json'))
    } else if (file.startsWith('examples' + path.sep)) {
      assert.equal(publisher, 'ordiweft-examples')
      assert.equal(file, path.join('examples/plugin-content', name, version, 'source', 'release.json'))
    } else {
      assert.equal(file, path.join('plugins', packageId, version, 'source', 'release.json'))
    }
    assert.equal(manifest.runtime, 'data')
    assert.deepEqual(manifest.requirements, [])
    assert.ok(!manifest.generation && !manifest.gatewayMappings)
    const files = new Map()
    for (const entry of manifest.files) {
      assert.ok(!files.has(entry.path) && /^[\w.-]+(?:\/[\w.-]+)*$/.test(entry.path) &&
        !entry.path.split('/').some(part => part === '.' || part === '..'))
      const bytes = await readFile(path.join(root, path.dirname(file), entry.path))
      assert.equal(bytes.length, entry.bytes, file + '/' + entry.path)
      assert.equal(digest(bytes), entry.sha256, file + '/' + entry.path)
      files.set(entry.path, bytes)
    }
    releases.push({manifest, files})
  }
  return releases.sort((a,b) => a.manifest.version.localeCompare(b.manifest.version, 'en', {numeric:true}))
}

function references({manifest, files}) {
  const {packageId, contributions, definitions} = manifest
  const refs = new Set()
  function pin(key) {
    assert.ok(!refs.has(key), 'duplicate reference ' + key)
    refs.add(key)
  }
  // Legacy model and streaming profiles predate typed content definitions.
  if (packageId === 'ordiweft-migrations/dashscope-asr') {
    assert.deepEqual(contributions, [{id:'speech-stream', kind:'content'}])
    const config = JSON.parse(files.get('speech-stream.json'))
    assert.equal(config.provider, 'dashscope-asr')
    assert.equal(config.model, 'paraformer-realtime-v2')
    assert.equal(config.start.payload.model, '$model')
    assert.equal(config.start.header.task_id, '$task')
    pin(config.provider + '/' + config.model)
    return refs
  }
  if (packageId === 'ordiweft-migrations/morpheus-models') {
    assert.deepEqual(contributions, [{id:'model-directory', kind:'content'}])
    const {messages, ...bindings} = JSON.parse(files.get('model-directory.json'))
    assert.deepEqual(bindings, {version:1, runtime:'morpheus-code', agentView:'agent', modelsField:'models',
      readyField:'agentReady', modesField:'agentModes', documentProvider:'dashscope-ocr'})
    assert.ok(Object.keys(messages).length)
    pin(JSON.stringify(bindings))
    return refs
  }
  assert.equal(Object.keys(definitions).length, contributions.length)
  for (const {kind, id} of contributions) {
    assert.equal(kind, 'content')
    assert.equal(definitions[id], 'definitions/' + id + '.json')
    const definition = JSON.parse(files.get(definitions[id]))
    const {type,entry} = definition.content
    assert.deepEqual(definition, {version:1, id, kind, content:{type, entry}})
    pin([id, type, entry].join('/'))
    assert.ok(files.has(entry), 'entry outside pinned release ' + entry)
    if (type === 'agent-skill') {
      assert.equal(entry, 'skills/' + id + '/SKILL.md')
      const [,header,body] = files.get(entry).toString().split(/^---\r?\n/m)
      assert.ok(body?.trim())
      assert.equal(header.match(/^name:\s*(.+)$/m)?.[1], id)
      // Skill tags are discovery references, not physical supplier IDs.
      const models = JSON.parse(header.match(/^\s+models:\s*(.+)$/m)[1])
      assert.ok(Array.isArray(models))
      for (const model of models) pin('tag/' + id + '/' + model)
      continue
    }
    const data = JSON.parse(files.get(entry))
    if (type === 'canvas-app') {
      assert.equal(data.id, id)
      assert.equal(data.accounts, true)
      const services = new Set()
      for (const service of data.services) {
        assert.ok(!services.has(service.name))
        services.add(service.name)
        pin('service/' + service.name + '/' + service.readOnly)
      }
      for (const tool of data.mcp) {
        assert.ok(services.has(tool), 'unbound MCP service ' + tool)
        pin('mcp/' + tool)
      }
    } else if (type === 'asset-bundle') {
      for (const model of data.models) {
        assert.ok(files.has(model.file))
        pin(model.id + '/' + model.file)
      }
    } else if (type === 'prompt-template') {
      for (const [,field] of data.body.matchAll(/\{\{(\w+)\}\}/g)) {
        assert.ok(data.fields.some(item => item.id === field))
      }
    } else {
      assert.ok(['json','preset'].includes(type))
    }
  }
  return refs
}

test('D8 all archived content references resolve locally and survive every version pair', async t => {
  const releases = await contentReleases()
  const history = new Map()
  let pairs = 0
  for (const release of releases) {
    const {packageId,version} = release.manifest
    const previous = history.get(packageId) ?? []
    const current = references(release)
    for (const old of previous) {
      for (const ref of old.refs) assert.ok(current.has(ref), packageId + ' ' + old.version + ' -> ' + version + ': ' + ref)
      pairs++
    }
    previous.push({version,refs:current})
    history.set(packageId, previous)
  }
  assert.deepEqual([history.size, releases.length, pairs], [10,25,66])
  t.diagnostic(JSON.stringify(Object.fromEntries([...history].map(([id, list]) => [id, list.map(v => v.version)]))))

  const latest = releases.find(r => r.manifest.packageId.endsWith('/product-skills') && r.manifest.version === '1.4.0')
  const files = new Map(latest.files)
  const key = 'definitions/canvas-layout.json', definition = JSON.parse(files.get(key))
  definition.content.entry = '../../1.0.0/source/' + definition.content.entry
  files.set(key, Buffer.from(JSON.stringify(definition)))
  assert.throws(() => references({...latest, files}), /entry outside pinned release/)
  const app = releases.find(r => r.manifest.packageId.endsWith('/mediatrack'))
  const data = JSON.parse(app.files.get('app.json'))
  data.mcp.push('nonexistent')
  assert.throws(() => references({...app, files:new Map(app.files).set('app.json', Buffer.from(JSON.stringify(data)))}),
    /unbound MCP service/)
})

test('D8 Higgsfield stays excluded in the offline inventory', async () => {
  const inventory = await readFile(new URL('../docs/model-gateway-inventory.tsv', import.meta.url), 'utf8')
  const disabled = inventory.split(/\r?\n/).filter(row => row.startsWith('higgsfield\t'))
  assert.equal(disabled.length, 108)
  for (const row of disabled) assert.deepEqual(row.split('\t').slice(4), ['disabled', '-', '-'])
})
