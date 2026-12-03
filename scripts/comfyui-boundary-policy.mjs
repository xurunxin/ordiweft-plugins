import assert from 'node:assert/strict'

const hostRoots = ['gitea.nkit.top/xurx/ordiweft', 'github.com/xurunxin/ordiweft']
const nativeModule = 'gitea.nkit.top/xurx/ordiweft/pkg/comfyui'
function assertAllowedModule(value) {
 const id = value.toLowerCase()
 if (id === nativeModule) return // This consumer retains its original module path.
 assert.ok(!hostRoots.some(root => id === root || id.startsWith(root + '/')), 'host source dependency: ' + value)
}

export function assertDependencyBoundary(modules, packages) {
 for (const line of modules) {
  const [id,, replacement] = line.split('|')
  assertAllowedModule(id)
  assert.equal(replacement, '', 'local/module replacement: ' + id)
 }
 for (const line of packages) {
  const [importPath, owner] = line.split('|')
  if (owner) assertAllowedModule(owner)
  const id = importPath.toLowerCase()
  const native = id === nativeModule || ['/', '.', '_', ' '].some(suffix => id.startsWith(nativeModule + suffix))
  assert.ok(native || !hostRoots.some(root => id === root || id.startsWith(root + '/')), 'host package dependency: ' + importPath)
 }
}

export function assertUnauthenticatedProxyEnvironment(env) {
 for (const [name, value] of Object.entries(env)) {
  if (!/^(http|https|all)_proxy$/i.test(name) || !value) continue
  let proxy
  try { proxy = new URL(value) } catch { throw Error('Invalid proxy URL; anonymous boundary verification refused') }
  assert.ok(proxy.hostname && ['http:', 'https:', 'socks4:', 'socks5:', 'socks5h:'].includes(proxy.protocol), 'Invalid proxy URL; anonymous boundary verification refused')
  assert.ok(!proxy.username && !proxy.password, 'Authenticated proxy URL; anonymous boundary verification refused')
 }
}
