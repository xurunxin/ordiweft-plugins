import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gatewayPackages, reviewedCandidate, propose} from './npm-gateway-review.mjs'
import {plan} from './npm-auto-release.mjs'
const text = file => readFileSync(new URL('../' + file, import.meta.url),'utf8')
const candidates = JSON.parse(text('repository/npm-candidates.json'))
const published = JSON.parse(text('repository/npm-releases.json'))
const workflow = text('.github/workflows/npm-release.yml').replaceAll('\r\n','\n')
for (const [id, version] of gatewayPackages) {
  test('manual onboarding ' + id, async () => {
    assert(workflow.includes('          - ' + id + '\n'))
    const entry = candidates.entries.find(e => e.packageId === id && e.version === version)
    const check = (items, catalog) => reviewedCandidate(id, version, entry.sha256, {...candidates,entries:items}, catalog)
    const initial = {...published, entries:published.entries.filter(e => e.packageId !== id || e.version !== version)}
    assert.equal(check(candidates.entries, initial), entry)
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
