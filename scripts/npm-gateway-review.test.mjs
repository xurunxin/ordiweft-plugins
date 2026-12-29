import {reviewPair} from './npm-gateway-review-pair.mjs'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {signingRequest} from './npm-gateway-review-signing.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gatewayPackages, reviewedCandidate, propose, gatewayIntent} from './npm-gateway-review.mjs'
import {plan} from './npm-auto-release.mjs'
const text = file => readFileSync(new URL('../' + file, import.meta.url),'utf8')
const candidates = JSON.parse(text('repository/npm-candidates.json'))
const published = JSON.parse(text('repository/npm-releases.json'))
const workflow = text('.github/workflows/npm-release.yml').replaceAll('\r\n','\n')
test('gateway dispatch requires distinct identity-only or approved stage intent', () => {
  for (const [verify,stage] of [['true','false'],['false','true']]) gatewayIntent(verify,stage)
  for (const args of [['true','true'],['false','false'],['true'],[],['false','1']]) {
    assert.throws(() => gatewayIntent(...args))
  }
  assert(workflow.includes("GATEWAY_DISPATCH: 'true'"))
  assert(workflow.includes('VERIFY_OIDC: ${{ inputs.verify_oidc }}'))
  assert(workflow.includes('STAGE_GATEWAY: ${{ inputs.stage_gateway }}'))
  assert.match(workflow,/stage_gateway:[^]+?default: false/)
})
for (const [id, version] of gatewayPackages) {
  test('manual onboarding ' + id, async () => {
    assert(workflow.includes('          - ' + id + '\n'))
    const entry = candidates.entries.find(e => e.packageId === id && e.version === version)
    const check = (items, catalog) => reviewedCandidate(id, version, entry.sha256, {...candidates,entries:items}, catalog)
    const initial = {...published, entries:published.entries.filter(e => e.packageId !== id || e.version !== version)}
    assert.equal(check(candidates.entries, initial), entry)
    const key = id + '/' + version
    for (const registration of [[], [key, key]]) {
      assert.throws(() => reviewedCandidate(id, version, entry.sha256, candidates, initial, registration), /registration/)
    }
    assert(workflow.includes('node scripts/npm-gateway-review.mjs check "$PACKAGE_ID" "$VERSION" "$REVIEWED_SHA256"'))
    const other = {...entry, version:'99.0.0', target:entry.target.replace('/'+version+'/', '/99.0.0/')}
    assert.throws(() => reviewedCandidate(id,other.version,entry.sha256,{...candidates,entries:[other]},initial))
    assert.throws(() => reviewedCandidate(id,version,'0'.repeat(64),candidates,initial))
    assert.throws(() => check([entry,entry],initial))
    assert.throws(() => check([{...entry,npmPackage:'@daoxialiuren/ordiweft-other'}],initial))
    assert.throws(() => check([{...entry,withdrawn:true}],initial))
    assert.throws(() => check([{...entry,target:'packages/other'}],initial))
    assert.throws(() => plan([entry],candidates.entries,published.entries))
    await assert.rejects(propose(initial,entry,async () => {throw Error('bad tarball')}))
    const next = await propose(initial,entry,async e => assert.equal(e, entry))
    assert.equal(next.revision,initial.revision+1)
    assert.deepEqual(next.entries,[...initial.entries,entry])
    assert.throws(() => check(candidates.entries,next))
  })
}

test('unsigned handoff rejects untrusted build, missing or altered entries and bytes', t => {
  const dir = mkdtempSync(join(tmpdir(),'gateway-offline-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const tool = 'c'.repeat(64)
  const artifacts = [...gatewayPackages].map(([packageId,version]) => {
    const {releaseDigest,sha256,bytes} = candidates.entries.find(e => e.packageId === packageId && e.version === version)
    const key = packageId + '/' + version
    return {key,packageId,version,releaseDigest,sha256,bytes,filename:key.replaceAll('/','--')+'.zip',
      runtimeImage:'sha256-'+tool,recipeDigest:tool,source:{commit:'b'.repeat(40)}}
  })
  const build = JSON.stringify({version:3,hostToolSHA256:tool,artifacts,trust:'unsigned',publication:'not_run',execution:'not_run'})
  const hash = createHash('sha256').update(build).digest('hex')
  writeFileSync(join(dir,'build-proof.json'),build)
  const run = (change={},trusted=tool) => {
    const entries = artifacts.map(e => ({...e,state:'candidate'}))
    const input = {version:1,kind:'unsigned-catalog-proposal',entries,buildSHA256:hash,
      trust:'unsigned',tufSigning:'not_run',publisherApproval:'required',publication:'not_run'}
    if (typeof change==='function') change(input)
    else Object.assign(input,change)
    writeFileSync(join(dir,'proposal.json'),JSON.stringify(input))
    return signingRequest(dir,trusted,hash,'a'.repeat(40),'b'.repeat(40))
  }
  assert.throws(() => run({},'b'.repeat(64)), {code:'ERR_ASSERTION'})
  assert.throws(() => run({buildSHA256:tool}), {code:'ERR_ASSERTION'})
  assert.throws(() => run({trust:'signed'}), {code:'ERR_ASSERTION'})
  assert.throws(() => run(p=>p.entries.pop()), {code:'ERR_ASSERTION'})
  assert.throws(() => run(p=>{p.entries[1]=p.entries[0]}), /repeated/)
  for (const field of ['source','runtimeImage','filename','bytes','releaseDigest','recipeDigest','sha256']) {
    assert.throws(() => run(p=>{p.entries[0][field]='tampered'}), /differs from build/)
  }
  writeFileSync(join(dir,artifacts[0].filename), Buffer.alloc(artifacts[0].bytes))
  assert.throws(() => run(), {code:'ERR_ASSERTION'})
})

test('offline handoff rejects stale or swapped recovery evidence', async t => {
  const dir = mkdtempSync(join(tmpdir(),'gateway-pair-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const paths = {candidate:join(dir,'new'),recovery:join(dir,'rollback'), router:join(dir,'ingress')}
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  const pins = {candidate:hash('new'), recovery:hash('rollback'), router:hash('ingress'),
    routerSource:'b'.repeat(40), repository:'ordiweft-official-npm',
    reviewID:'review-2',expiresAt:'2030-01-02T00:00:00.000Z'}
  for (const [role,path] of Object.entries(paths)) writeFileSync(path,{candidate:'new',recovery:'rollback',router:'ingress'}[role])
  const verify = (change={}) => reviewPair(paths,{...pins,...change},Date.parse('2030-01-01T00:00:00Z'))
  assert.deepEqual(await verify(),pins)
  for (const change of [{router:undefined},{router:pins.candidate},{routerSource:undefined},
    {routerSource:'short'},{repository:'other'},{reviewID:''},{reviewID:undefined},{expiresAt:'invalid'},
    {expiresAt:'2030-01-01T00:00:00.000Z'},{candidate:pins.recovery,recovery:pins.candidate}]) {
    await assert.rejects(verify(change))
  }
  writeFileSync(paths.router,'new')
  await assert.rejects(verify(),/Mismatched router/)
  await assert.rejects(verify({router:pins.candidate}),/Router archive must be distinct/)
  writeFileSync(paths.router,'ingress')
  writeFileSync(paths.recovery,'new')
  await assert.rejects(verify(),/Mismatched recovery/)
  await assert.rejects(verify({recovery:pins.candidate}),/distinct/)
})
