import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {verifiedPublic} from './npm-auto-release.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = name => JSON.parse(readFileSync(join(root, 'repository', name), 'utf8'))

export const gatewayPackages = new Map([
  ['ordiweft-examples/gpt-image', '1.1.7'],
  ['ordiweft-migrations/jimeng', '1.0.0'],
  ['ordiweft-migrations/volcengine-ark', '1.0.0'],
  ['ordiweft-migrations/minimax-design', '1.0.0'],
  ['ordiweft-migrations/minimax-asr', '1.0.0'],
  ['ordiweft-migrations/minimax-api', '1.0.0']
])

const packages = JSON.parse(readFileSync(join(root, 'repository.json'), 'utf8')).packages

// Missing or contradictory dispatch inputs must never select npm staging.
export function gatewayIntent(verify, stage) {
  assert((verify === 'true' && stage === 'false') || (verify === 'false' && stage === 'true'),
    'Select exactly one of verify_oidc and stage_gateway')
}

export function reviewedCandidate(id, version, digest, candidates, catalog, registry = packages) {
  assert.equal(registry.filter(key => key === id + '/' + version).length, 1, 'Missing or duplicate repository registration')
  assert(gatewayPackages.get(id) === version && /^\d+\.\d+\.\d+$/.test(version), 'Unknown gateway release')
  assert(candidates.repositoryId === 'ordiweft-official-npm' && catalog.repositoryId === candidates.repositoryId)
  const selected = candidates.entries.filter(e => e.packageId === id && e.version === version)
  assert.equal(selected.length, 1, 'Select exactly one candidate')
  const [entry] = selected
  assert.equal(entry.npmPackage, '@daoxialiuren/ordiweft-' + id.split('/')[1])
  assert(/^[0-9a-f]{64}$/.test(digest) && entry.sha256 === digest, 'Review digest mismatch')
  assert(!entry.withdrawn && Number.isSafeInteger(entry.bytes) && entry.bytes > 0 && entry.bytes <= 32 * 1024 * 1024)
  assert(/^[0-9a-f]{64}$/.test(entry.releaseDigest))
  assert.equal(entry.target, 'packages/' + id + '/' + version + '/' + entry.releaseDigest + '.zip')
  for (const e of [...candidates.entries, ...catalog.entries]) {
    assert((e.packageId === id) === (e.npmPackage === entry.npmPackage), 'Ambiguous npm mapping')
  }
  assert(!catalog.entries.some(e => e.packageId === id && e.version === version), 'Already catalogued or withdrawn')
  return entry
}

// Run only after npm approval. The output is a new review file, never the live manifest.
export async function propose(catalog, entry, verify) {
  assert(Number.isSafeInteger(catalog.revision) && catalog.revision > 0 && catalog.revision < Number.MAX_SAFE_INTEGER)
  await verify(entry)
  return {...catalog, revision:catalog.revision + 1, entries:[...catalog.entries, entry]}
}

async function verifyRegistry(entry) {
  const url = 'https://registry.npmjs.org/' + encodeURIComponent(entry.npmPackage) + '/' + entry.version
  const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(30000)})
  assert(response.ok, 'Verify the original npm receipt before retrying')
  const info = await response.json()
  const dir = mkdtempSync(join(tmpdir(), 'gateway-review-'))
  try {
    await verifiedPublic(entry, info, dir)
  } finally {
    rmSync(dir, {recursive:true, force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, id, version, digest, output] = process.argv.slice(2)
  assert(mode === 'check' || mode === 'catalog' && output, 'Use check or catalog with a new output file')
  if (process.env.GATEWAY_DISPATCH === 'true') {
    gatewayIntent(process.env.VERIFY_OIDC, process.env.STAGE_GATEWAY)
  }
  const catalog = read('npm-releases.json')
  const entry = reviewedCandidate(id, version, digest, read('npm-candidates.json'), catalog)
  if (mode === 'catalog') {
    const proposal = await propose(catalog, entry, verifyRegistry)
    writeFileSync(output, JSON.stringify(proposal, null, 2) + '\n', {flag:'wx'})
  }
  console.log(JSON.stringify({mode, packageId:id, version, sha256:digest}))
}
