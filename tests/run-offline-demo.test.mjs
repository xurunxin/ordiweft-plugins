import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync, existsSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const runner = fileURLToPath(new URL('../scripts/run-offline-demo.mjs', import.meta.url))
const fakeCli = createHash('sha256').update(readFileSync(runner)).digest('hex')
const id = 'sha256:' + 'a'.repeat(64)

test('one-shot demo refuses external targets before executing any tool and never echoes inputs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'offline-negative-'))
  t.after(() => rmSync(dir, {recursive: true}))
  const out = join(dir, 'must-not-exist')
  const secret = 'must-not-appear-762249'
  const args = ['--node-image', id, '--postgres-image', id, '--host-cli', runner, '--cli-sha256', fakeCli, '--out', out]
  const base = {...process.env, PATH: '', DOCKER_HOST: '', DOCKER_CONTEXT: '', ORDIWEFT_MIGRATION_TEST_DSN: ''}
  for (const [extra, patch] of [
    [['--host', 'https://' + secret + '.invalid'], {}],
    [['--host', '//' + secret + '/share'], {}],
    [['--host', dir, '--url', 'https://example.invalid/' + secret], {}],
    [['--host', dir], {DOCKER_HOST: 'tcp://' + secret + ':2375'}],
    [['--host', dir], {DOCKER_CONTEXT: secret}],
    [['--host', dir], {ORDIWEFT_MIGRATION_TEST_DSN: 'postgres://user:' + secret + '@example.invalid/db'}],
    [['--host', dir], {ORDIWEFT_MIGRATION_TEST_DSN: 'postgres://127.0.0.1:5432/production'}]
  ]) {
    const result = spawnSync(process.execPath, [runner, ...args, ...extra], {env: {...base, ...patch}, encoding: 'utf8'})
    assert.equal(result.status, 1)
    assert.match(result.stderr, /checking local-only settings/)
    assert.equal((result.stdout + result.stderr).includes(secret), false)
    assert.equal(existsSync(out), false)
  }
})
