import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const registry = 'https://registry.npmjs.org'
const pkg = /^@daoxialiuren\/ordiweft-[a-z0-9-]+$/
const packageId = /^[a-z0-9-]+\/[a-z0-9-]+$/
const version = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/
const digest = /^[a-f0-9]{64}$/
const allowed = new Set([
  'apimart', 'breeze-tts-api', 'comfyui', 'dashscope', 'doubao-audio', 'higgsfield',
  'indextts', 'mediatrack', 'minimax', 'product-skills', 'tapnow', 'tapnow-web', 'volcengine'
].map(name => '@daoxialiuren/ordiweft-' + name))
const key = entry => entry.packageId + '@' + entry.version
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'))
const writeJSON = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
const compare = (a,b) => {
  const rhs = b.split('.').map(BigInt)
  for (const [i,x] of a.split('.').map(BigInt).entries()) if (x !== rhs[i]) return x > rhs[i] ? 1 : -1
  return 0
}
const sameRelease = (a,b) => ['packageId','npmPackage','version','releaseDigest','target','sha256','bytes'].every(k => a[k] === b[k])

export function plan(requests, candidates, published) {
  const seen = new Set()
  const npmVersions = new Set()
  const result = []
  assert(Array.isArray(requests) && Array.isArray(candidates) && Array.isArray(published))
  for (const request of requests) {
    assert(request && typeof request === 'object'
      && typeof request.packageId === 'string' && packageId.test(request.packageId)
      && typeof request.version === 'string' && version.test(request.version)
      && typeof request.sha256 === 'string' && digest.test(request.sha256), 'Invalid explicit release request')
    assert(!seen.has(key(request)), 'Duplicate release request')
    seen.add(key(request))
    const matches = candidates.filter(entry => key(entry) === key(request))
    assert(matches.length === 1, 'Request must select exactly one reviewed candidate')
    const [candidate] = matches
    assert(candidate.sha256 === request.sha256 && Number.isSafeInteger(candidate.bytes)
      && candidate.bytes > 0 && candidate.bytes <= 32 * 1024 * 1024, 'Candidate digest/size mismatch')
    assert(pkg.test(candidate.npmPackage) && allowed.has(candidate.npmPackage), 'Package not enabled for direct publishing')
    const npmKey = candidate.npmPackage + '@' + candidate.version
    assert(!npmVersions.has(npmKey), 'Duplicate npm package/version')
    npmVersions.add(npmKey)
    assert(published.some(entry => entry.npmPackage === candidate.npmPackage && entry.packageId === candidate.packageId
      && !entry.withdrawn), 'A new package must use manual onboarding')
    const existing = published.find(entry => key(entry) === key(request))
    if (existing) {
      assert(sameRelease(candidate, existing), 'Cannot rewrite a catalogued release')
      continue // includes catalogued withdrawals; never reinstate one
    }
    result.push(candidate)
  }
  return result.sort((a,b) => a.npmPackage.localeCompare(b.npmPackage) || compare(a.version,b.version))
}

async function upstream(path, optional404 = false, mime = 'application/json') {
  const response = await fetch(registry + path, {redirect:'error', signal:AbortSignal.timeout(30_000), headers:{Accept:mime}})
  if (optional404 && response.status === 404) return null
  if (!response.ok) throw Error('npm registry returned HTTP ' + response.status)
  return response
}
const pathFor = (entry, v = entry.version) => '/' + encodeURIComponent(entry.npmPackage) + '/' + v
const metadata = async (entry, v, optional404) => {
  const response = await upstream(pathFor(entry,v), optional404)
  return response ? response.json() : null
}

// npm can accept a publication several minutes before the version is readable.
// Poll only the exact version after npm publish succeeds, for up to 5 min of delays.
// A registry error other than a missing version still fails closed.
export async function waitForPublishedVersion(read, sleep = delay) {
  const waits = [0, 1000, 2000, 4000, 8000, 15000, ...Array(9).fill(30000)]
  for (const ms of waits) {
    if (ms) await sleep(ms)
    const info = await read()
    if (info) return info
  }
  throw Error('Published version not yet readable; recheck the same version before acting')
}

export function approvedMetadata(entry, value) {
  assert(value?.name === entry.npmPackage && value?.version === entry.version, 'Registry package/version mismatch')
  const url = new URL(value.dist.tarball)
  assert(url.origin === registry && !url.username && !url.password && !url.hash
    && !url.search && url.pathname.endsWith('.tgz'), 'Untrusted npm tarball URL')
  assert(/^sha512-[A-Za-z0-9+/=]+$/.test(value.dist.integrity), 'Missing npm integrity')
  return {url, integrity:value.dist.integrity}
}

export async function verifiedPublic(entry, info, scratch) {
  const {url, integrity} = approvedMetadata(entry, info)
  const response = await upstream(url.pathname, false, 'application/octet-stream')
  const chunks = []
  let n = 0
  for await (const chunk of response.body) {
    n += chunk.byteLength
    assert(n <= 40 * 1024 * 1024, 'npm tarball exceeds release limit')
    chunks.push(chunk)
  }
  const archive = Buffer.concat(chunks, n)
  assert('sha512-' + createHash('sha512').update(archive).digest('base64') === integrity, 'npm tarball integrity mismatch')
  const file = join(scratch, 'published.tgz')
  writeFileSync(file, archive)
  const members = execFileSync('tar',['-tzf',file],{maxBuffer:65536, encoding:'utf8'}).trim().split(/\r?\n/).sort()
  assert.deepEqual(members, ['package/LICENSE','package/NOTICE','package/package.json','package/plugin.zip'].sort(), 'Unexpected npm archive files')
  const manifest = JSON.parse(execFileSync('tar',['-xOzf',file,'package/package.json'],{maxBuffer:65536,encoding:'utf8'}))
  assert(manifest.name === entry.npmPackage && manifest.version === entry.version, 'Packaged name/version mismatch')
  const zip = execFileSync('tar',['-xOzf',file,'package/plugin.zip'],{maxBuffer:entry.bytes + 1})
  assert(zip.length === entry.bytes && sha256(zip) === entry.sha256, 'Published ZIP is not the approved ZIP')
}

function inputs() {
  const requests = readJSON(join(root,'repository/npm-auto-release-requests.json')).entries
  const candidates = readJSON(join(root,'repository/npm-candidates.json')).entries
  const catalog = readJSON(join(root,'repository/npm-releases.json'))
  return {requested:plan(requests,candidates,catalog.entries), catalog}
}

async function main(mode, out) {
  assert(['check','publish','catalog'].includes(mode), 'Use check, publish or catalog')
  const {requested,catalog} = inputs()
  if (mode === 'check') {
    console.log(JSON.stringify(requested.map(key)))
    return
  }
  if (mode === 'publish' && requested.length) {
    assert(process.env.GITHUB_REPOSITORY === 'xurunxin/ordiweft-plugins' && process.env.GITHUB_REF === 'refs/heads/main'
      && process.env.ACTIONS_ID_TOKEN_REQUEST_URL && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
      && !process.env.NODE_AUTH_TOKEN && !process.env.NPM_TOKEN, 'Direct publishing requires the main OIDC workflow and no legacy token')
  }
  const scratch = mkdtempSync(join(tmpdir(),'ordiweft-auto-npm-'))
  try {
    const verified = []
    const failures = []
    for (const entry of requested) {
      const dir = join(scratch, entry.sha256)
      if (!existsSync(dir)) mkdirSync(dir)
      try {
        let info = await metadata(entry, undefined, true)
        if (!info && mode === 'publish') {
          const latest = await metadata(entry, 'latest', false)
          assert(version.test(latest.version) && compare(entry.version, latest.version) > 0, 'Requested version must be newer than npm latest')
          const zip = join(dir,'candidate.zip')
          const staging = join(dir,'package')
          execFileSync('go',['run','scripts/npm-pack.go',`plugins/${entry.packageId}/${entry.version}/source`,zip],{cwd:root,stdio:'inherit'})
          execFileSync(process.execPath,['scripts/npm-release.mjs',entry.packageId,entry.version,zip,staging],{cwd:root,stdio:'inherit'})
          // Never retry a publish command with an uncertain outcome. On rerun consult npm first.
          execFileSync('npm',['publish','--ignore-scripts','--access','public','--registry',registry],{cwd:staging,stdio:'inherit'})
          info = await waitForPublishedVersion(() => metadata(entry, undefined, true))
        }
        if (!info) continue // catalog job lists only verifiably public versions
        await verifiedPublic(entry,info,dir)
        verified.push(entry)
        console.log('Verified public npm bytes: ' + entry.npmPackage + '@' + entry.version)
      } catch (error) {
        failures.push(key(entry))
        console.error(key(entry) + ': ' + error.message)
      }
    }
    if (mode === 'catalog' && verified.length) {
      catalog.revision++
      catalog.entries.push(...verified)
      writeJSON(out,catalog)
    }
    if (failures.length) {
      console.error('Release(s) blocked: ' + failures.join(', '))
      // Permit the workflow to save verified catalog work before flagging blockers.
      if (mode === 'catalog' && verified.length) writeFileSync(out + '.blocked', failures.join('\n') + '\n')
      else process.exitCode = 1
    }
  } finally {
    rmSync(scratch,{recursive:true,force:true})
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv[2],process.argv[3]).catch(error => { console.error(error.message); process.exitCode = 1 })
}
