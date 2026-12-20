import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync, cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inflateSync, crc32} from 'node:zlib'
import {runFixture, readOriginal, runOnce} from '../scripts/offline-demo.mjs'

const image = process.env.ORDIWEFT_PLUGIN_SANDBOX_IMAGE
const request = (parameters = {}, prompt = '晨光', inputs = []) => ({
  jobId: 'synthetic-test', inputs, payload: {provider: 'isolated-image',
    capability: 'image.generate', model: 'studio', prompt, parameters}
})
const sandbox = (name, fn) => test(name, {skip: image ? false : 'Set ORDIWEFT_PLUGIN_SANDBOX_IMAGE to a local Node 24 image ID'}, fn)

function png(data, width, height) {
  const buf = Buffer.from(data, 'base64')
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(buf.readUInt32BE(16), width)
  assert.equal(buf.readUInt32BE(20), height)
  const idat = []
  for (let i = 8; i < buf.length;) {
    const length = buf.readUInt32BE(i)
    const chunk = buf.subarray(i + 4, i + 8 + length)
    assert.equal(crc32(chunk), buf.readUInt32BE(i + 8 + length))
    if (chunk.subarray(0, 4).toString() === 'IDAT') idat.push(chunk.subarray(4))
    i += length + 12
  }
  const rgb = inflateSync(Buffer.concat(idat))
  assert.equal(rgb.length, height * (1 + width * 3))
  assert.ok(new Set(rgb).size > 50, 'not a flat placeholder')
}

test('run requires a digest, and an incomplete admission remains unconfirmed', t => {
  assert.throws(() => runFixture('node:latest', request()), /pinned/)
  const dir = mkdtempSync(join(tmpdir(), 'demo-interrupted-'))
  t.after(() => rmSync(dir, {recursive: true}))
  writeFileSync(join(dir, 'admitted.json'), '{}')
  assert.deepEqual(readOriginal(dir), {state: 'unconfirmed', settled: null})
  assert.throws(() => runOnce(dir, image, request()), {code: 'EEXIST'})
})

sandbox('old pixel and configurable landscape, checkpoints, duration and simulated settlement', () => {
  const old = request()
  old.payload.model = 'pixel'
  const original = runFixture(image, old).at(-1)
  const reference = original.result.media[0]
  assert.equal(Buffer.from(reference.data, 'base64').readUInt32BE(16), 1)
  const start = Date.now()
  const p = {ratio: '16:9', size: 256, count: 2, delayMs: 250}
  const frames = runFixture(image, request(p))
  assert.ok(Date.now() - start >= p.delayMs)
  assert.deepEqual(frames.map(frame => frame.result.metadata.progress), [0, 10, 52, 95, 100])
  const {media, metadata} = frames.at(-1).result
  assert.equal(media.length, 2)
  assert.equal(metadata.quoted, 2)
  assert.equal(metadata.settled, 2)
  assert.equal(metadata.unit, 'demo')
  assert.equal(metadata.network, 'none')
  for (const entry of media) png(entry.data, 256, 144)
  assert.ok(media[0].data !== media[1].data)
  const changed = runFixture(image, request(p, '山海')).at(-1).result
  const edited = runFixture(image, request(p, '晨光', [{...reference, kind: 'image'}])).at(-1).result
  assert.ok(changed.media[0].data !== media[0].data)
  assert.ok(edited.media[0].data !== media[0].data)
  assert.equal(edited.metadata.quoted, 4)
  const portrait = runFixture(image, request({ratio: '9:16', size: 768, count: 4})).at(-1).result
  assert.equal(portrait.media.length, 4)
  for (const entry of portrait.media) png(entry.data, 432, 768)
})

sandbox('refuse malformed input, missing approval and budget, and simulate provider failures', () => {
  for (const [patch, fault] of [
    [{count: 5}, 'invalid_request'], [{size: 999999}, 'invalid_request'],
    [{approved: false}, 'approval_required'], [{budget: 0}, 'quota_exceeded'],
    [{scenario: 'quota'}, 'quota_exceeded'], [{scenario: 'timeout'}, 'timeout'],
    [{scenario: 'moderation'}, 'moderation_blocked']
  ]) {
    const final = runFixture(image, request(patch)).at(-1)
    assert.equal(final.error, fault)
    assert.equal(final.result.media, undefined)
    if (fault !== 'invalid_request') assert.equal(final.result.metadata.settled, 0)
  }
  for (const invalid of [
    {...request(), secrets: {API_KEY: 'synthetic'}},
    request({}, 'url', [{kind: 'image', url: 'https://example.invalid/'}])
  ]) assert.equal(runFixture(image, invalid).at(-1).error, 'invalid_request')
})

sandbox('read saved images or unresolved receipts without replay, reject duplicate admission and corruption', t => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-history-'))
  t.after(() => rmSync(dir, {recursive: true}))
  for (const scenario of ['success', 'unknown']) {
    const path = join(dir, scenario)
    const original = runOnce(path, image, request({scenario}))
    assert.deepEqual(readOriginal(path), original)
    assert.throws(() => runOnce(path, image, request()), {code: 'EEXIST'})
    if (scenario === 'unknown') {
      assert.equal(original.error, 'upstream_unconfirmed')
      assert.equal(original.settled, null)
      assert.deepEqual(original.images, [])
      assert.equal(original.checkpoints.at(-1).state, 'unconfirmed')
    } else {
      assert.equal(original.settled, 4)
      png(readFileSync(join(path, '0.png')).toString('base64'), 512, 512)
      writeFileSync(join(path, '0.png'), 'damaged')
      assert.throws(() => readOriginal(path), /changed/)
    }
  }
})
const cli = process.env.ORDIWEFT_PLUGIN_CLI
test('host verifies exact release, refuses overwrite and rejects changed plugin code', {
  skip: cli ? false : 'Provide a trusted ORDIWEFT_PLUGIN_CLI and ORDIWEFT_PLUGIN_CLI_SHA256'
}, t => {
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  assert.equal(sha(readFileSync(cli)), process.env.ORDIWEFT_PLUGIN_CLI_SHA256?.toLowerCase())
  const source = fileURLToPath(new URL('../plugins/example/offline-image/1.1.0/source', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'demo-package-'))
  t.after(() => rmSync(dir, {recursive: true}))
  const target = join(dir, 'bundle.zip')
  const altered = join(dir, 'altered')
  function invoke(...args) {
    const result = spawnSync(cli, args, {encoding: 'utf8', timeout: 30000})
    assert.ifError(result.error)
    return result
  }
  const verify = invoke('verify', '-root', source)
  assert.equal(verify.status, 0, verify.stderr)
  const release = JSON.parse(verify.stdout)
  assert.equal(release.packageId, 'example/offline-image')
  assert.equal(release.version, '1.1.0')
  assert.equal(release.execution, 'not_run')
  const pack = () => invoke('pack', '-root', source, '-out', target)
  const result = pack()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).digest, release.digest)
  const original = sha(readFileSync(target))
  assert.notEqual(pack().status, 0)
  assert.equal(sha(readFileSync(target)), original)
  cpSync(source, altered, {recursive: true})
  appendFileSync(join(altered, 'landscape.mjs'), '\n// changed\n')
  assert.notEqual(invoke('verify', '-root', altered).status, 0)
})
