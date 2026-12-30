// Offline handoff. This command cannot publish, sign or select a trust anchor.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {lstatSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gatewayPackages, reviewedCandidate} from './npm-gateway-review.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const read = path => {
  assert(lstatSync(path).isFile(), 'Expected regular file')
  return readFileSync(path)
}
const repo = file => read(new URL('../repository/' + file, import.meta.url))

export function signingRequest(dir, trustedTool, trustedBuild, host, plugins) {
  for (const ref of [host,plugins]) assert.match(ref, /^[a-f0-9]{40}$/)
  const build = read(join(dir, 'build-proof.json'))
  const raw = read(join(dir, 'proposal.json'))
  const proof = JSON.parse(build), proposal = JSON.parse(raw)
  assert.match(trustedTool, /^[a-f0-9]{64}$/)
  assert(proof.execution === 'not_run' && proof.trust === 'unsigned' && proof.publication === 'not_run')
  assert.equal(proof.hostToolSHA256, trustedTool)
  assert.equal(hash(build), trustedBuild)
  assert.equal(proposal.buildSHA256, trustedBuild)
  assert(proof.version === 3 && proposal.version === 1 && proposal.kind === 'unsigned-catalog-proposal')
  assert(proposal.trust === 'unsigned' && proposal.tufSigning === 'not_run' &&
    proposal.publisherApproval === 'required' && proposal.publication === 'not_run')
  assert.equal(proposal.entries.length, gatewayPackages.size)
  const candidates = JSON.parse(repo('npm-candidates.json'))
  const baseline = repo('npm-releases.json'), catalog = JSON.parse(baseline)
  const entries = []
  for (const [id, version] of gatewayPackages) {
    const key = id + '/' + version
    const one = list => {
      const matches = list.filter(e => e.key === key)
      assert.equal(matches.length, 1, 'Missing or repeated ' + key)
      return matches[0]
    }
    const proposed = one(proposal.entries), artifact = one(proof.artifacts)
    assert.equal(proposed.state, 'candidate')
    assert.equal(proposed.packageId, id)
    assert.equal(proposed.version, version)
    for (const field of ['packageId','version','releaseDigest','filename','bytes','sha256','runtimeImage','recipeDigest','source']) {
      assert.deepEqual(proposed[field], artifact[field], field + ' differs from build')
    }
    const entry = reviewedCandidate(id, version, artifact.sha256, candidates, catalog)
    assert.equal(artifact.filename, key.replaceAll('/', '--') + '.zip')
    assert.equal(entry.releaseDigest, artifact.releaseDigest)
    const bytes = read(join(dir,artifact.filename))
    assert.equal(bytes.length, entry.bytes)
    assert.equal(artifact.bytes, entry.bytes)
    assert.equal(hash(bytes), entry.sha256)
    entries.push({...artifact, npmPackage:entry.npmPackage, target:entry.target})
  }
  return {kind:'unsigned-gateway-review', version:1, host, plugins,
    hostToolSHA256:trustedTool, buildSHA256:trustedBuild, proposalSHA256:hash(raw),
    baselineSHA256:hash(baseline), revision:catalog.revision, entries,
    publisherApproval:'required', signing:'not_run', publication:'not_run'}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir,tool,build,host,plugins,out] = process.argv.slice(2)
  assert(out && process.argv.length === 8, 'Expected directory toolSHA256 buildSHA256 hostCommit pluginCommit output')
  const request = signingRequest(dir,tool,build,host,plugins)
  writeFileSync(out, JSON.stringify(request,null,2) + '\n', {flag:'wx'})
}
