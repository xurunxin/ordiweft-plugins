// One-shot, local-only development instance. No HTTP origin, account or DSN
// is accepted. The host fixture owns the canvas, queue, ACLs and task ledger.
import {spawnSync} from 'node:child_process'
import {createHash, randomBytes} from 'node:crypto'
import {mkdirSync, readFileSync, realpathSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'

const repo = fileURLToPath(new URL('../', import.meta.url))
const localPipe = /^(?:npipe:\/\/\/\/\.\/pipe\/(?:docker_engine|dockerDesktopLinuxEngine)|unix:\/\/\/(?:var\/)?run\/docker\.sock)$/
const pinned = /^sha256:[a-f0-9]{64}$/
let stage = 'checking local-only settings'

function check(ok) {
  if (!ok) throw Error('Demo validation failed')
}

function local(path) {
  check(path && !/^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(path))
  const actual = realpathSync(path)
  check(!/^[\\/]{2}/.test(actual))
  return actual
}

function run(command, args, env, cwd = repo) {
  const call = spawnSync(command, args, {cwd, env, encoding: 'utf8', timeout: 12 * 60000, maxBuffer: 2 << 20})
  check(!call.error && call.status === 0)
  return call.stdout.trim()
}

async function main() {
  const options = Object.fromEntries(['host', 'host-cli', 'cli-sha256', 'node-image', 'postgres-image', 'out']
    .map(key => [key, {type: 'string'}]))
  const {values: v} = parseArgs({options})
  check(!process.env.ORDIWEFT_MIGRATION_TEST_DSN && !process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT)
  check(pinned.test(v['node-image']) && pinned.test(v['postgres-image']))
  check(/^[a-f0-9]{64}$/i.test(v['cli-sha256']))
  const host = local(v.host)
  const cli = local(v['host-cli'])
  check(createHash('sha256').update(readFileSync(cli)).digest('hex') === v['cli-sha256'].toLowerCase())
  check(readFileSync(join(host, 'internal/httpapi/plugin_offline_demo_test.go'), 'utf8')
    .includes('func TestOfflineDemoPackageThroughCanvas('))
  check(v.out && !/^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(v.out))
  const out = resolve(v.out)
  local(dirname(out))
  const zip = join(out, 'offline-image.zip')
  const preview = join(out, 'canvas.png')
  const keep = /^(?:PATH|SystemRoot|WINDIR|USERPROFILE|HOMEDRIVE|HOMEPATH|HOME|LOCALAPPDATA|APPDATA|TMP|TEMP|TMPDIR|PATHEXT|COMSPEC|ProgramFiles|ProgramFiles\(x86\)|ProgramData|GOPATH|GOCACHE|GOMODCACHE|GOROOT|LANG|LC_ALL|XDG_RUNTIME_DIR)$/i
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => keep.test(key)))
  const endpoint = run('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], env)
  check(localPipe.test(endpoint))
  env.DOCKER_HOST = endpoint
  const docker = (...args) => run('docker', args, env)
  for (const id of [v['node-image'], v['postgres-image']]) {
    check(docker('image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', id) === 'linux/amd64')
  }

  stage = 'verifying the sandbox and packing a fresh development ZIP'
  mkdirSync(out, {mode: 0o700})
  console.log('Running the offline SDK checks and packaging the plugin...')
  run('pwsh', ['-NoProfile', '-File', join(repo, 'scripts/test-offline-demo.ps1'),
    '-HostCli', cli, '-HostCliSHA256', v['cli-sha256'], '-NodeImage', v['node-image'], '-NewZip', zip], env)
  stage = 'starting the disposable local PostgreSQL instance'
  const nonce = randomBytes(12).toString('hex')
  const password = randomBytes(24).toString('hex')
  const name = 'ordiweft-demo-' + nonce
  const label = 'ordiweft_demo=' + nonce
  try {
    const id = run('docker', ['run', '--detach', '--pull=never', '--name', name, '--label', label,
      '--publish', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data:rw,nosuid,nodev,size=768m',
      '-e', 'POSTGRES_USER=migration_test', '-e', 'POSTGRES_DB=migration_test', '-e', 'POSTGRES_PASSWORD',
      v['postgres-image']], {...env, POSTGRES_PASSWORD: password})
    check(/^[a-f0-9]{64}$/.test(id))
    const port = /^127\.0\.0\.1:(\d{1,5})$/.exec(docker('port', id, '5432/tcp'))?.[1]
    check(port && Number(port) > 0 && Number(port) <= 65535)
    for (let i = 0; i < 60; i++) {
      const ready = spawnSync('docker', ['exec', id, 'pg_isready', '-h', '127.0.0.1',
        '-U', 'migration_test', '-d', 'migration_test'], {env, timeout: 5000})
      if (ready.status === 0) break
      check(i !== 59)
      await wait(500)
    }
    stage = 'running the host canvas smoke test with cached Go dependencies'
    console.log('Installing in the temporary host and verifying canvas output, quota and pending receipts...')
    const report = run('go', ['test', '-v', '-count=1', '-run', '^TestOfflineDemoPackageThroughCanvas$', './internal/httpapi'], {
      ...env, GOWORK: 'off', GOENV: 'off', GOPROXY: 'off', GOTOOLCHAIN: 'local', GOFLAGS: '-mod=readonly',
      ORDIWEFT_MIGRATION_TEST_DSN: 'postgres://migration_test:' + password + '@127.0.0.1:' + port + '/migration_test?sslmode=disable',
      ORDIWEFT_TEST_DEMO_ZIP: zip, ORDIWEFT_TEST_DEMO_IMAGE_OUT: preview,
      ORDIWEFT_PLUGIN_SANDBOX_IMAGE: v['node-image'], ORDIWEFT_AGENT_CONTRACT_CATALOG: repo,
      ORDIWEFT_CONTENT_STATE: join(out, 'content')
    }, host)
    check(/^--- PASS: TestOfflineDemoPackageThroughCanvas /m.test(report))
    const png = readFileSync(preview)
    check(png.readUInt32BE(16) === 256 && png.readUInt32BE(20) === 144)
  } finally {
    const previous = stage
    stage = 'cleaning up the isolated container with label ' + label
    const owned = docker('ps', '-aq', '--no-trunc', '--filter', 'name=^/' + name + '$', '--filter', 'label=' + label)
    if (owned) {
      check(/^[a-f0-9]{64}$/.test(owned))
      docker('rm', '--force', '--volumes', owned)
    }
    stage = previous
  }
  console.log('PASS. Open canvas.png in the new directory. offline-image.zip is ready for a local development installation.')
}

main().catch(() => {
  // Do not echo untrusted argument values, environment data or child stderr.
  console.error('Offline demo stopped while ' + stage + '. See the offline-image README.')
  process.exitCode = 1
})
