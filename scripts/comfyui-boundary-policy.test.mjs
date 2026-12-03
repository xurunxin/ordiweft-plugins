import assert from 'node:assert/strict'
import test from 'node:test'
import {assertDependencyBoundary, assertUnauthenticatedProxyEnvironment} from './comfyui-boundary-policy.mjs'

test('host roots and subpaths are rejected case-insensitively without rejecting the public plugin SDK', () => {
 const native = 'gitea.nkit.top/xurx/Ordiweft/pkg/comfyui'
 const sdk = 'github.com/xurunxin/ordiweft-plugins/sdk/aigc'
 assertDependencyBoundary([native + '||', sdk + '|v0.0.0-test|'], [native + '|' + native, native + '.test|' + native, sdk + '|' + sdk])
 for (const host of ['github.com/xurunxin/Ordiweft', 'GITHUB.COM/XURUNXIN/ORDIWEFT', 'gitea.nkit.top/xurx/OrDiWeFt']) {
  for (const suffix of ['', '/pkg/aigc', '/internal/canvas']) {
   assert.throws(() => assertDependencyBoundary([host + suffix + '||'], []), /host source dependency/)
   assert.throws(() => assertDependencyBoundary([], [host + suffix + '|']), /host package dependency/)
  }
 }
 assert.throws(() => assertDependencyBoundary([sdk + '|v0.0.0-test|../sdk'], []), /replacement/)
})

test('authenticated or malformed proxy URLs are refused without echoing proxy secrets', () => {
 assertUnauthenticatedProxyEnvironment({HTTPS_PROXY: 'http://proxy.example:8080', NO_PROXY: 'localhost'})
 for (const name of ['HTTPS_PROXY', 'http_proxy', 'ALL_PROXY']) {
  for (const value of ['http://user:secret@proxy.example:8080', 'http://secret@proxy.example:8080', 'user:secret@proxy.example']) {
   assert.throws(() => assertUnauthenticatedProxyEnvironment({[name]: value}), error => /proxy URL/.test(error.message) && !error.message.includes('secret'))
  }
 }
})
