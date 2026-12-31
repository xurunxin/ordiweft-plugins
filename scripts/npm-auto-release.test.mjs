import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {approvedMetadata, plan, verifiedPublic, waitForPublishedVersion} from './npm-auto-release.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const sha256 = 'b'.repeat(64)
const candidate = {
  packageId:'ordiweft-migrations/comfyui', npmPackage:'@daoxialiuren/ordiweft-comfyui',
  version:'1.1.0', releaseDigest:'a'.repeat(64), target:'example.zip', sha256, bytes:100
}
const old = {...candidate,version:'1.0.0'}
const {packageId,version} = candidate
const request = {packageId,version,sha256}

test('accepted publication can become visible minutes later without a second write', async () => {
  let elapsed = 0
  const info = await waitForPublishedVersion(
    () => elapsed >= 120000 ? candidate : null,
    ms => { elapsed += ms }
  )
  assert.equal(info, candidate)
  assert.equal(elapsed, 120000)
})

test('publication readback is bounded and surfaces unexpected registry errors', async () => {
  let elapsed = 0
  await assert.rejects(waitForPublishedVersion(() => null, ms => { elapsed += ms }), /not yet readable/)
  assert.equal(elapsed, 300000)
  await assert.rejects(waitForPublishedVersion(() => { throw Error('HTTP 403') }, () => assert.fail()), /HTTP 403/)
})

test('empty approval queue never selects existing candidates', () => {
  assert.deepEqual(plan([], [candidate], [old]), [])
})
test('selects only reviewed, explicitly pinned configured versions', () => {
  assert.deepEqual(plan([request], [candidate, {...candidate,version:'1.2.0'}], [old]), [candidate])
  assert.throws(() => plan([request],[],[old]), /one reviewed candidate/)
  assert.throws(() => plan([{...request,sha256:'1'.repeat(64)}],[candidate],[old]), /digest/)
  assert.throws(() => plan([request,request],[candidate],[old]), /Duplicate/)
  assert.throws(() => plan([request],[candidate],[]), /manual onboarding/)
})
test('keeps unconfigured speech packages manual and allows SeedAudio', () => {
  for (const name of ['doubao-speech','fish-audio','breeze-tts-local']) {
    const tts = {...candidate,npmPackage:'@daoxialiuren/ordiweft-'+name}
    assert.throws(() => plan([request],[tts],[{...tts,version:'1.0.0'}]), /not enabled/)
  }
  const seed = {...candidate,npmPackage:'@daoxialiuren/ordiweft-doubao-audio'}
  assert.deepEqual(plan([request],[seed],[{...seed,version:'1.0.0'}]),[seed])
})
test('Breeze online requires an explicit pinned request and an existing npm release', () => {
  const next = {...candidate,packageId:'ordiweft-migrations/breeze-tts-api',npmPackage:'@daoxialiuren/ordiweft-breeze-tts-api'}
  const before = {...next,version:'1.0.0'}
  const approval = {packageId:next.packageId,version:next.version,sha256:next.sha256}
  assert.deepEqual(plan([], [next], [before]), [])
  assert.throws(() => plan([approval], [next], []), /manual onboarding/)
  assert.throws(() => plan([{...approval,sha256:'1'.repeat(64)}], [next], [before]), /digest/)
  assert.deepEqual(plan([approval], [next], [before]), [next])
})
test('MiniMax direct release is bound to the reviewed ZIP and a published predecessor',()=>{
  const next = {...candidate,packageId:'ordiweft-migrations/minimax',npmPackage:'@daoxialiuren/ordiweft-minimax',version:'2.2.10'}
  const before = {...next,version:'2.2.8'}
  const approval = {packageId:next.packageId,version:next.version,sha256:next.sha256}
  assert.deepEqual(plan([], [next], [before]), [])
  assert.throws(() => plan([approval],[next],[]), /manual onboarding/)
  assert.throws(() => plan([{...approval,sha256:'c'.repeat(64)}],[next],[before]), /digest/)
  assert.deepEqual(plan([approval],[next],[before]), [next])
})

test('MediaTrack requires a catalogued predecessor and explicit matching approval', () => {
  const mt = {...candidate,packageId:'ordiweft-migrations/mediatrack',npmPackage:'@daoxialiuren/ordiweft-mediatrack',version:'1.5.0'}
  const before = {...mt,version:'1.4.1'}
  const approval = {packageId:mt.packageId,version:mt.version,sha256:mt.sha256}
  assert.deepEqual(plan([], [mt], [before]), [])
  assert.throws(() => plan([approval],[mt],[]), /manual onboarding/)
  assert.deepEqual(plan([approval],[mt],[before]), [mt])
})

test('catalogued versions and withdrawals never republish or resurrect', () => {
  assert.deepEqual(plan([request],[candidate],[old,candidate]), [])
  assert.deepEqual(plan([request],[candidate],[old,{...candidate,withdrawn:true}]), [])
  assert.throws(() => plan([request],[candidate],[old,{...candidate,bytes:999}]), /Cannot rewrite/)
})
test('refuses registry redirects to untrusted domains and mismatched names/versions', () => {
  const dist = {tarball:'https://registry.npmjs.org/test/-/test.tgz',integrity:'sha512-aaa'}
  const info = {name:candidate.npmPackage,version:candidate.version,dist}
  assert.equal(approvedMetadata(candidate,info).url.host,'registry.npmjs.org')
  assert.throws(() => approvedMetadata(candidate,{...info,version:'0.0.1'}),/version mismatch/)
  assert.throws(() => approvedMetadata(candidate,{...info,dist:{...dist,tarball:'https://example.com/test.tgz'}}),/Untrusted/)
})
test('registry response needs exact tarball integrity, package and ZIP bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(),'npm-auto-fixture-'))
  const savedFetch = globalThis.fetch
  try {
    const files = join(dir,'package')
    mkdirSync(files)
    const data = Buffer.from('approved prebuilt bytes')
    writeFileSync(join(files,'plugin.zip'),data)
    writeFileSync(join(files,'LICENSE'),'LICENSE')
    writeFileSync(join(files,'NOTICE'),'NOTICE')
    writeFileSync(join(files,'package.json'),JSON.stringify({name:candidate.npmPackage,version:candidate.version}))
    const tgz = join(dir,'fixture.tgz')
    execFileSync('tar',['-czf',tgz,'package/LICENSE','package/NOTICE','package/package.json','package/plugin.zip'],{cwd:dir})
    const body = readFileSync(tgz)
    globalThis.fetch = async (url, options) => {
      assert.equal(url,'https://registry.npmjs.org/test/-/test.tgz')
      assert.equal(options.redirect,'error')
      return new Response(body)
    }
    const info = {name:candidate.npmPackage, version:candidate.version, dist:{
      tarball:'https://registry.npmjs.org/test/-/test.tgz',
      integrity:'sha512-' + createHash('sha512').update(body).digest('base64')
    }}
    const entry = {...candidate,bytes:data.length,sha256:hash(data)}
    await verifiedPublic(entry,info,dir)
    await assert.rejects(verifiedPublic({...entry,sha256},info,dir),/not the approved ZIP/)
    await assert.rejects(verifiedPublic(entry,{...info,dist:{...info.dist,integrity:'sha512-aaa'}},dir),/tarball integrity mismatch/)
  } finally {
    globalThis.fetch = savedFetch
    rmSync(dir,{recursive:true,force:true})
  }
})
