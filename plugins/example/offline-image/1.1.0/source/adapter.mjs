// SPDX-License-Identifier: Apache-2.0
// Public AIGC v2 WireCall. No network, credential, storage or accounting services.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {landscape} from './landscape.mjs'

const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXx8AAAAASUVORK5CYII='
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const manifest = JSON.parse(readFileSync(new URL('./release.json', import.meta.url))).generation
const model = manifest.models.find(item => item.id === 'studio')

function parameters(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).some(key => !Object.hasOwn(model.fields, key))) throw Error()
  const result = {}
  for (const [key, field] of Object.entries(model.fields).sort(([a], [b]) => a < b ? -1 : 1)) {
    const value = Object.hasOwn(raw, key) ? raw[key] : field.default
    if (field.type === 'integer' ? !Number.isInteger(value) : typeof value !== field.type) throw Error()
    if (value < field.minimum || value > field.maximum || (field.enum && !field.enum.includes(value))) throw Error()
    result[key] = value
  }
  return result
}

function reference(input) {
  if (input.kind !== 'image' || input.url || !input.data || typeof input.data !== 'string' ||
      input.data.length > 4 << 20) throw Error()
  const bytes = Buffer.from(input.data, 'base64')
  if (!bytes.length || bytes.toString('base64') !== input.data ||
      bytes.length > model.referenceMedia.image.maxBytes) throw Error()
  return digest(bytes)
}

function reply(kind, result, error) {
  process.stdout.write(JSON.stringify({apiVersion: 2, kind, result, error}) + '\n')
}

async function execute({apiVersion, method, request}) {
  if (apiVersion !== 2 || method !== 'execute' || Object.keys(request.secrets ?? {}).length) throw Error()
  const {payload, inputs = [], jobId} = request
  if (payload.provider !== manifest.id || payload.capability !== 'image.generate' || !Array.isArray(inputs)) throw Error()
  if (payload.model === 'pixel' && !inputs.length) {
    return reply('result', {media: [{data: pixel}], metadata: {fixture: true, network: 'none'}})
  }
  if (!jobId || typeof jobId !== 'string' || payload.model !== model.id || typeof payload.prompt !== 'string' ||
      inputs.length > model.maxInputs) throw Error()
  const p = parameters(payload.parameters ?? {})
  const seed = digest(JSON.stringify([payload.prompt, inputs.map(reference)]))
  const receipt = digest(JSON.stringify([manifest.id, manifest.version, jobId, seed, p]))
  const quoted = p.count * ((p.size / 256) ** 2 + inputs.length)
  const base = {fixture: true, network: 'none', receipt, unit: 'demo', quoted}
  const checkpoint = (state, progress) => reply('checkpoint', {metadata: {...base, state, progress}})
  const reject = (state, pending = false) => reply('result',
    {metadata: {...base, state, settled: pending ? null : 0}}, state)

  checkpoint('quoted', 0)
  if (!p.approved) return reject('approval_required')
  if (p.budget < quoted || p.scenario === 'quota') return reject('quota_exceeded')
  if (p.scenario === 'moderation') return reject('moderation_blocked')
  checkpoint('accepted', 10)
  await wait(p.delayMs / 2)
  if (p.scenario === 'timeout') return reject('timeout')
  if (p.scenario === 'unknown') {
    checkpoint('unconfirmed', 50)
    return reject('upstream_unconfirmed', true)
  }
  const width = p.ratio === '9:16' ? p.size * 9 / 16 : p.size
  const height = p.ratio === '16:9' ? p.size * 9 / 16 : p.size
  const media = []
  for (let i = 0; i < p.count; i++) {
    await wait(p.delayMs / (2 * p.count))
    const png = landscape(width, height, seed, i)
    media.push({kind: 'image', data: png.toString('base64')})
    checkpoint('rendered', 10 + Math.floor(85 * media.length / p.count))
  }
  reply('result', {media, metadata: {...base, state: 'completed', settled: quoted, progress: 100}})
}

try {
  await execute(JSON.parse(readFileSync(0, 'utf8')))
} catch {
  reply('result', {metadata: {fixture: true, state: 'invalid_request'}}, 'invalid_request')
}
