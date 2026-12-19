// Offline development harness. This is a separate synthetic run, never a build hook.
// Only the pinned, unprivileged container may load the plugin's executable code.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync, mkdirSync, lstatSync, realpathSync, readdirSync, renameSync} from 'node:fs'
import {resolve, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'

const source = fileURLToPath(new URL('../plugins/example/offline-image/1.1.0/source', import.meta.url))
const sha256 = data => createHash('sha256').update(data).digest('hex')
const exclusive = {flag: 'wx', mode: 0o600}

function validateBundle() {
  const raw = readFileSync(join(source, 'release.json'))
  if (sha256(raw) !== 'eacf791deb363b3fa9f5d0912d198b39b11abe88889835315784748184dde836' ||
      readdirSync(source).length !== 5 || !lstatSync(join(source, 'release.json')).isFile()) {
    throw Error('Unexpected development release')
  }
  const manifest = JSON.parse(raw)
  if (manifest.packageId !== 'example/offline-image' || manifest.version !== '1.1.0' ||
      realpathSync(source) !== source || source.includes(',')) throw Error('Unexpected fixture')
  for (const entry of manifest.files) {
    const file = join(source, entry.path)
    if (!['adapter.mjs', 'landscape.mjs', 'LICENSE', 'NOTICE'].includes(entry.path) ||
        !lstatSync(file).isFile() || sha256(readFileSync(file)) !== entry.sha256) throw Error('Fixture changed')
  }
}

export function runFixture(image, request) {
  if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw Error('Pass a pinned, local Node 24 image ID')
  validateBundle()
  const result = spawnSync('docker', ['run', '--rm', '--pull=never', '--platform=linux/amd64',
    '-i', '--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
    '--user=65534:65534', '--pids-limit=32', '--cpus=1', '--memory=256m', '--memory-swap=256m',
    '--mount', 'type=bind,source=' + source + ',target=/plugin,readonly',
    '--entrypoint=/usr/local/bin/node', image, '/plugin/adapter.mjs'],
  {input: JSON.stringify({apiVersion: 2, method: 'execute', request}), encoding: 'utf8', maxBuffer: 12 << 20, timeout: 45000})
  if (result.error || result.status !== 0) throw Error('Sandbox unavailable. Check the local image and Docker file sharing.')
  const frames = result.stdout.trim().split('\n').map(line => JSON.parse(line))
  if (frames.length > 65 || frames.some((f, i) => f.apiVersion !== 2 ||
      f.kind !== (i === frames.length - 1 ? 'result' : 'checkpoint'))) throw Error('Invalid response')
  return frames
}

export function readOriginal(directory) {
  // A missing final write is inconclusive. Never submit again to fill that gap.
  const file = join(directory, 'receipt.json')
  let record
  try {
    record = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT' && lstatSync(join(directory, 'admitted.json')).isFile()) {
      return {state: 'unconfirmed', settled: null}
    }
    throw e
  }
  for (const [i, expected] of record.images.entries()) {
    if (sha256(readFileSync(join(directory, i + '.png'))) !== expected) throw Error('Original image changed')
  }
  return record
}

export function runOnce(directory, image, request) {
  // An exclusive directory is the synthetic job's admission token, even after a crash.
  mkdirSync(directory, {mode: 0o700})
  writeFileSync(join(directory, 'admitted.json'), JSON.stringify({jobId: request.jobId, image}), exclusive)
  const frames = runFixture(image, request)
  const {result, error} = frames.at(-1)
  const images = (result.media ?? []).map(({data}, i) => {
    const png = Buffer.from(data, 'base64')
    writeFileSync(join(directory, i + '.png'), png, exclusive)
    return sha256(png)
  })
  const record = {...result.metadata, error, images, checkpoints: frames.slice(0, -1).map(f => f.result.metadata)}
  writeFileSync(join(directory, 'receipt.pending'), JSON.stringify(record, null, 2) + '\n', exclusive)
  renameSync(join(directory, 'receipt.pending'), join(directory, 'receipt.json'))
  return readOriginal(directory)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {positionals, values} = parseArgs({allowPositionals: true, options: {
    image: {type: 'string'}, scenario: {type: 'string', default: 'success'},
    prompt: {type: 'string', default: '晨光'}, budget: {type: 'string', default: '100'},
    decline: {type: 'boolean'}, count: {type: 'string', default: '1'}
  }})
  const [mode, directory] = positionals
  if (positionals.length !== 2 || !['run', 'read'].includes(mode)) {
    throw Error('Use run <new directory> --image sha256:... or read <existing directory>')
  }
  const record = mode === 'read' ? readOriginal(directory) : runOnce(directory, values.image, {
    jobId: sha256(resolve(directory)), inputs: [], payload: {
      provider: 'isolated-image', capability: 'image.generate', model: 'studio', prompt: values.prompt,
      parameters: {count: Number(values.count), budget: Number(values.budget), approved: !values.decline, scenario: values.scenario}
    }
  })
  console.log(JSON.stringify(record, null, 2))
}
