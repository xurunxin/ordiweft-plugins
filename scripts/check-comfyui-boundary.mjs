// Clean-consumer regression for the ComfyUI module boundary. Public proxy and
// sumdb by default; optional fixed file proxy for repeatable offline refusal.
// No host checkout, workspace, local replace or provider configuration.
import assert from 'node:assert/strict'
import {spawnSync, execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const [first, second] = process.argv.slice(2)
if (!first) throw Error('Usage: node scripts/check-comfyui-boundary.mjs [offline module proxy] <new external evidence directory>')
const proxy = second ? fs.realpathSync(first) : null, evidence = path.resolve(second ?? first)
const relative = path.relative(root, evidence)
if (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..') throw Error('Evidence must be outside the repository')
fs.mkdirSync(evidence) // Preserve every attempt.
const report = {status: 'FAIL', commands: [], realComfyUI: 'NOT_RUN'}
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function run(name, args, cwd, env) {
 const result = spawnSync('go', args, {cwd, env, encoding: 'utf8', maxBuffer: 32 << 20})
 fs.writeFileSync(path.join(evidence, name + '.log'), (result.stdout ?? '') + (result.stderr ?? ''))
 report.commands.push({name, command: ['go', ...args], exitCode: result.status})
 if (result.error || result.status !== 0) throw result.error ?? Error(name + ' failed; see preserved log')
 return result.stdout
}
try {
 if (proxy) {
 const inventory = JSON.parse(fs.readFileSync(path.join(proxy, 'inventory.json')))
 assert.ok(inventory.files.length > 0)
 for (const file of inventory.files) {
  const target = path.resolve(proxy, file.path)
  assert.ok(target.startsWith(proxy + path.sep))
  assert.equal(hash(fs.readFileSync(target)), file.sha256, 'offline input digest: ' + file.path)
 }
 report.proxyInventorySHA256 = hash(fs.readFileSync(path.join(proxy, 'inventory.json')))
 }
 report.sourceHead = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim()
 assert.equal(execFileSync('git', ['status', '--porcelain', '--', 'native/comfyui'], {cwd: root, encoding: 'utf8'}).trim(), '', 'Commit the candidate source before boundary verification')
 const archive = execFileSync('git', ['archive', '--format=tar', 'HEAD', 'native/comfyui'], {cwd: root, maxBuffer: 16 << 20})
 const tar = path.join(evidence, 'candidate.tar'), consumer = path.join(evidence, 'consumer')
 fs.writeFileSync(tar, archive); fs.mkdirSync(consumer)
 execFileSync('tar', ['-xf', tar, '-C', consumer])
 report.sourceArchiveSHA256 = hash(archive)
 const cwd = path.join(consumer, 'native/comfyui')
 assert.doesNotMatch(fs.readFileSync(path.join(cwd, 'go.mod'), 'utf8'), /^replace\s/m)
 const emptyGitConfig = path.join(evidence, 'empty-gitconfig')
 fs.writeFileSync(emptyGitConfig, '')
 fs.mkdirSync(path.join(evidence, 'home'), {recursive: true})
 const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SystemRoot|WINDIR|TEMP|TMP|TMPDIR|GOROOT|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|CURL_CA_BUNDLE|GIT_SSL_CAINFO)$/i.test(key)))
 Object.assign(env, {GOENV: 'off', GOTOOLCHAIN: 'local', GOWORK: 'off', GOPATH: path.join(evidence, 'gopath'), GOCACHE: path.join(evidence, 'build-cache'), GOMODCACHE: path.join(evidence, 'module-cache'), GOPROXY: proxy ? pathToFileURL(proxy).href : 'https://proxy.golang.org', GOSUMDB: proxy ? 'off' : 'sum.golang.org', GOVCS: '*:off', CGO_ENABLED: '0', HOME: path.join(evidence, 'home'), XDG_CONFIG_HOME: path.join(evidence, 'home/.config'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: emptyGitConfig, GIT_TERMINAL_PROMPT: '0'})
 report.environment = {GOWORK: env.GOWORK, GOENV: env.GOENV, GOPROXY: env.GOPROXY, GOSUMDB: env.GOSUMDB, GOVCS: env.GOVCS, clientCredentials: 'absent; fresh HOME and empty global Git config', cleanCaches: true, hostCheckout: false, localReplace: false}
 run('build', ['build', '-buildvcs=false', '-mod=readonly', './...'], cwd, env)
 run('test', ['test', '-buildvcs=false', '-mod=readonly', '-count=1', '-v', './...'], cwd, env)
 const modules = run('modules', ['list', '-m', '-mod=readonly', '-f', '{{.Path}}|{{.Version}}|{{if .Replace}}{{.Replace.Path}}{{end}}', 'all'], cwd, env).trim().split('\n')
 const packages = run('packages', ['list', '-buildvcs=false', '-mod=readonly', '-deps', '-test', '-f', '{{.ImportPath}}|{{if .Module}}{{.Module.Path}}{{end}}', './...'], cwd, env).trim().split('\n')
 for (const line of modules) {
  const [id,, replacement] = line.split('|')
  assert.notEqual(id, 'gitea.nkit.top/xurx/Ordiweft')
  assert.ok(!id.startsWith('github.com/xurunxin/Ordiweft'), 'host source dependency: ' + id)
  assert.equal(replacement, '')
 }
 for (const line of packages) assert.doesNotMatch(line, /(?:gitea\.nkit\.top\/xurx|github\.com\/xurunxin)\/Ordiweft\/internal\//)
 report.modules = modules
 report.packageCount = packages.length
 report.skippedTests = fs.readFileSync(path.join(evidence, 'test.log'), 'utf8').split('\n').filter(line => line.startsWith('--- SKIP:'))
 report.status = 'PASS'
 console.log('PASS independent ComfyUI build/test and dependency boundary')
} catch (error) {
 report.error = error.message
 console.error(error.message)
 process.exitCode = 1
} finally {
 fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2) + '\n')
}
