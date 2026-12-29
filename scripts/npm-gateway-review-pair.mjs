// Offline only. The release reviewer supplies independently pinned artifact digests.
// This file never grants approval and never calls a registry or a signing service.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createReadStream, lstatSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {signingRequest} from './npm-gateway-review-signing.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const read = file => {
  assert(lstatSync(file).isFile(), 'Expected regular file')
  return readFileSync(file)
}

export async function reviewPair(paths, pins, now = Date.now()) {
  assert.equal(pins.repository, 'ordiweft-official-npm')
  assert.equal(typeof pins.reviewID, 'string')
  assert.match(pins.reviewID, /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/)
  const expires = Date.parse(pins.expiresAt)
  assert(Number.isFinite(expires) && new Date(expires).toISOString() === pins.expiresAt && expires > now,
    'A future UTC review deadline is required')
  const hashes = {}
  assert.match(pins.routerSource, /^[a-f0-9]{40}$/, 'Expected the reviewed router commit')
  for (const role of ['candidate', 'recovery', 'router']) {
    const file = paths[role]
    const stat = lstatSync(file)
    assert(stat.isFile() && stat.size > 0, 'Expected non-empty archive')
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file)) hash.update(chunk)
    hashes[role] = hash.digest('hex')
    assert.equal(hashes[role], pins[role], 'Mismatched ' + role)
  }
  assert.notEqual(hashes.candidate, hashes.recovery, 'Rollback must be distinct')
  assert(![hashes.candidate, hashes.recovery].includes(hashes.router), 'Router archive must be distinct')
  return {...hashes, routerSource:pins.routerSource, repository:pins.repository, reviewID:pins.reviewID, expiresAt:pins.expiresAt}
}

export async function releaseReview(dir, paths, pins) {
  const request = read(join(dir,'unsigned-request.json'))
  assert.equal(digest(request), pins.request, 'Request drift')
  const reviewed = signingRequest(join(dir,'plugins'), pins.tool, pins.build, pins.host, pins.plugins)
  assert.deepEqual(JSON.parse(request), reviewed, 'Rebuild the request against the current catalog')
  const proof = read(join(dir, 'proof.json'))
  assert.equal(digest(proof), pins.proof, 'Rollback proof drift')
  const guard = JSON.parse(proof)
  assert.equal(guard.host, reviewed.host)
  assert.equal(guard.platform, 'linux/amd64')
  assert.equal(guard.base, '9c9536d55fc4e5cb44d88ad3bb0fa4413e409767')
  assert.equal(guard.signing, 'not_run')
  for (const field of ['accountingSHA256','binarySHA256','regressionSHA256']) {
    assert.match(guard[field], /^[a-f0-9]{64}$/)
  }
  const pair = await reviewPair(paths, pins)
  return {kind:'unsigned-gateway-release-review',version:2,...pair,request:pins.request,
    proof:pins.proof,host:reviewed.host,plugins:reviewed.plugins,baseline:reviewed.baselineSHA256,
    targets:reviewed.entries.map(({npmPackage,version,target,sha256}) => ({npmPackage,version,target,sha256})),
    publisherApproval:'required',signing:'not_run',publication:'not_run'}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir,candidate,recovery,router,pinFile,out] = process.argv.slice(2)
  assert(out && process.argv.length === 8, 'Expected directory candidate recovery router pins new-output')
  const review = await releaseReview(dir,{candidate,recovery,router},JSON.parse(read(pinFile)))
  writeFileSync(out, JSON.stringify(review,null,2)+'\n',{flag:'wx'})
}
