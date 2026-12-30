import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { start } from './main.mjs';
import { Controller } from './controller.mjs';
import { configuration } from './runtime.mjs';

const key = () => randomBytes(24).toString('hex');
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = port => 'http://127.0.0.1:' + port;
async function reservedPort() {
  const server = http.createServer();
  await listen(server);
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function fixture(t) {
  const stateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-manager-test-'));
  t.after(() => fs.rmSync(stateRoot, { recursive: true, force: true, maxRetries: 5 }));
  const secret = value => {
    const file = path.join(stateRoot, key());
    fs.writeFileSync(file, value, { mode: 0o600 });
    return file;
  };
  const config = { stateRoot, port: await reservedPort(), templates: [] };
  const auth = key();
  async function request(input, credential = auth) {
    const res = await fetch(origin(config.port) + '/v1/instances', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential },
      body: JSON.stringify(input)
    });
    return { status: res.status, ...await res.json() };
  }
  async function managed(name) {
    const token = key();
    // Synthetic, long-lived token. No renewal, account checks, quotes or paid provider calls.
    const data = Buffer.from(JSON.stringify({ user: { id: name }, exp: 4_102_444_800 })).toString('base64url');
    const tokenFile = secret('fixture.' + data + '.synthetic');
    const template = { name, mode: 'managed', channel: 'minimax', port: await reservedPort(),
      bearerFile: secret(token), options: { userID: name, tokenFile } };
    config.templates.push(template);
    return { template, token };
  }
  return { config, secret, auth, request, managed };
}

async function channel(instance, token) {
  const headers = { authorization: 'Bearer ' + token };
  const cap = await fetch(instance.origin + '/v1/capabilities', { headers });
  assert.equal(cap.status, 200);
  headers['x-ordiweft-channel-profile'] = (await cap.json()).profile;
  headers['x-ordiweft-channel-protocol'] = '1';
  const settings = await (await fetch(instance.origin + '/v1/settings', { headers })).json();
  return { settings, headers };
}

test('two isolated channel processes, admission grants, drain/restart, durable receipts and bindings', async t => {
  const { config, auth, request, managed } = await fixture(t);
  const first = await managed('first'), second = await managed('second');
  let service = await start(config, auth);
  try {
    assert.equal((await request({ action: 'list' }, key())).status, 401);
    const create = { action: 'create', id: 'one', template: 'first', operationId: 'create-one' };
    for (const invalid of [{ ...create, id: '../key' }, { ...create, executable: 'anything' },
      { ...create, token: key() }, { ...create, template: 'http://example.org' }]) {
      assert.equal((await request(invalid)).error, 'invalid_request');
    }
    const [a, duplicate] = await Promise.all([request(create), request(create)]);
    assert.equal(a.instance.state, 'ready');
    assert.deepEqual(duplicate, a);
    assert.deepEqual(await request({ action: 'getOperation', operationId: 'create-one' }), a);
    assert.equal((await request({ ...create, id: 'two' })).error, 'operation_conflict');
    assert.equal((await request({ ...create, id: 'two', operationId: 'bad' })).error, 'template_in_use');
    const b = await request({ ...create, id: 'two', template: 'second', operationId: 'create-two' });
    const one = await channel(a.instance, first.token), two = await channel(b.instance, second.token);
    assert.notEqual(one.settings.subscriptionConnection.id, two.settings.subscriptionConnection.id);
    assert.equal((await fetch(a.instance.origin + '/v1/settings', { headers: two.headers })).status, 401);
    const invoke = (action, operationId = action) => request({ action, id: 'one', operationId });
    const denyDetach = async () => {
      const status = () => request({ action: 'status', id: 'one' });
      const before = await status(), operationId = key();
      const denied = await invoke('detach', operationId);
      assert.deepEqual(denied, { status: 409, ok: false, error: 'invalid_transition' });
      assert.deepEqual(await request({ action: 'getOperation', operationId }), denied);
      assert.deepEqual(await status(), before);
    };
    await denyDetach();
    const attempt = id => fetch(a.instance.origin + '/v1/quotes', {
      method: 'POST', headers: { ...one.headers, 'x-ordiweft-subscription-connection': id }, body: '{}'
    });
    assert.equal((await (await attempt(two.settings.subscriptionConnection.id)).json()).errorCode, 'subscription_connection_changed');
    assert.equal((await invoke('stop', 'early')).error, 'drain_required');
    assert.equal((await invoke('drain')).instance.state, 'draining');
    await denyDetach();
    assert.equal((await (await attempt(one.settings.subscriptionConnection.id)).json()).errorCode, 'subscription_connection_changed');
    assert.deepEqual((await channel(a.instance, first.token)).settings, one.settings);
    assert.equal((await invoke('restart')).instance.state, 'ready');
    assert.equal((await invoke('drain', 'drain2')).instance.state, 'draining');
    assert.equal((await invoke('stop')).instance.state, 'stopped');
    await denyDetach();
    assert.equal((await invoke('drain', 'already-stopped')).error, 'invalid_transition');
    await service.close();
    service = await start(config, auth);
    assert.deepEqual(await request(create), a);
    const list = await request({ action: 'list' });
    assert.deepEqual(list.instances.map(i => i.state), ['stopped', 'ready']);
    assert.equal((await invoke('start')).instance.state, 'ready');
    assert.deepEqual((await channel(a.instance, first.token)).settings, one.settings);
    assert.deepEqual((await channel(b.instance, second.token)).settings, two.settings);
    const projection = JSON.stringify(list);
    for (const value of [config.stateRoot, auth, first.token, one.settings.subscriptionConnection.id]) {
      assert.equal(projection.includes(value), false);
    }
    assert.equal(fs.readdirSync(config.stateRoot).filter(s => s.startsWith('worker-')).length, 2);
  } finally { await service.close(); }
  const db = fs.readFileSync(path.join(config.stateRoot, 'instances.sqlite'));
  for (const value of [auth, first.token, second.token, config.stateRoot]) assert.equal(db.includes(value), false);
});

test('recovery refuses swapped Design credentials and preserves both original journals', async t => {
  const { config, auth, request, managed } = await fixture(t);
  const a = await managed('primary'), b = await managed('alternate');
  const create = item => request({ action: 'create', template: item.template.name, id: item.template.name, operationId: key() });
  let service = await start(config, auth);
  try {
    const first = (await create(a)).instance, second = (await create(b)).instance;
    const prior = await channel(first, a.token), other = await channel(second, b.token);
    await service.close();
    const dirs = fs.readdirSync(config.stateRoot).filter(name => name.startsWith('worker-'));
    assert.equal(dirs.length, 2);
    for (const name of ['journal', 'home', 'local', 'roaming', 'tmp']) {
      const actual = dirs.map(dir => fs.realpathSync(path.join(config.stateRoot, dir, name)));
      assert.notEqual(actual[0], actual[1]);
    }
    const file = a.template.options.tokenFile;
    const original = fs.readFileSync(file);
    fs.writeFileSync(file, fs.readFileSync(b.template.options.tokenFile));
    service = await start(config, auth);
    assert.equal((await request({ action: 'status', id: first.id })).instance.state, 'unavailable');
    assert.deepEqual((await channel(second, b.token)).settings, other.settings);
    fs.writeFileSync(file, original);
    assert.equal((await request({ action: 'refresh', id: first.id, operationId: key() })).instance.state, 'ready');
    assert.deepEqual((await channel(first, a.token)).settings, prior.settings);
  } finally { await service.close(); }
});

test('new Design instance waits for its own account without accepting an unrelated credential', async t => {
  const { config, auth, request, managed } = await fixture(t);
  const { template, token } = await managed('design-a');
  delete template.options.tokenFile;
  const service = await start(config, auth);
  try {
    const { instance } = await request({ action: 'create', id: 'design', template: 'design-a', operationId: key() });
    assert.equal(instance.state, 'awaiting_login');
    const { headers } = await channel(instance, token);
    const foreign = Buffer.from(JSON.stringify({ user: { id: 'design-b' } })).toString('base64url');
    const response = await fetch(instance.origin + '/v1/subscription-credential', {
      method: 'PUT', headers, body: JSON.stringify({ token: 'fixture.' + foreign + '.synthetic' })
    });
    assert.equal((await response.json()).errorCode, 'subscription_account_changed');
    assert.equal((await request({ action: 'refresh', id: 'design', operationId: key() })).instance.state, 'awaiting_login');
  } finally { await service.close(); }
});

test('single-provider templates retain their own profiles and cannot be converted into combined services', async t => {
  const { config, auth, request, managed, secret } = await fixture(t);
  const { template, token } = await managed('design');
  delete template.channel;
  template.provider = 'minimax-design';
  const jimeng = key();
  config.templates.push({ name: 'cli', mode: 'managed', provider: 'jimeng', bearerFile: secret(jimeng),
    port: await reservedPort(), options: { executable: path.join(config.stateRoot, 'nonexistent-cli'),
      isolatedHomeVerified: true, digest: '0'.repeat(64), teamId: '0' } });
  let service = await start(config, auth);
  try {
    for (const [spec, credential] of [[template, token], [config.templates[1], jimeng]]) {
      const result = await request({ action: 'create', id: spec.name, template: spec.name, operationId: key() });
      assert.equal(result.instance.state, spec === template ? 'ready' : 'awaiting_login');
      const ad = await fetch(result.instance.origin + '/v1/capabilities', {
        headers: { authorization: 'Bearer ' + credential }
      }).then(r => r.json());
      assert.ok(ad.capabilities.some(c => c.id === 'channel.provider-' + spec.provider));
      assert.equal(ad.capabilities.some(c => c.id === 'channel.api-connection-grants'), false);
    }
    await service.close();
    delete template.provider;
    template.channel = 'minimax';
    service = await start(config, auth);
    assert.equal((await request({ action: 'refresh', id: 'design', operationId: key() })).error, 'template_changed');
  } finally { await service.close(); }
});

test('Jimeng starts unbound and restores an intentionally drained environment after child exit', async t => {
  const { config, auth, secret } = await fixture(t);
  const token = key();
  config.templates.push({ name: 'jimeng', mode: 'managed', channel: 'jimeng', bearerFile: secret(token),
    port: await reservedPort(), options: { executable: path.join(config.stateRoot, 'nonexistent-cli'),
      isolatedHomeVerified: true, digest: '0'.repeat(64), teamId: '0' } });
  const manager = new Controller(configuration(config, auth));
  const run = async action => (await manager.dispatch({ action, id: 'demo', operationId: key(),
    ...(action === 'create' ? { template: 'jimeng' } : {}) })).body;
  try {
    const created = await run('create');
    assert.equal(created.instance.state, 'awaiting_login');
    assert.equal((await channel(created.instance, token)).settings.subscriptionConnection, undefined);
    assert.equal((await run('drain')).instance.state, 'draining');
    const original = manager.workers.get('demo');
    await original.close();
    await manager.recover();
    assert.notEqual(manager.workers.get('demo'), original);
    assert.equal((await run('refresh')).instance.state, 'draining');
    assert.equal((await run('stop')).instance.state, 'stopped');
  } finally { await manager.close(); }
});

test('external registry only probes trusted loopback endpoints and never takes over another identity', async t => {
  const { config, auth, secret, request } = await fixture(t);
  let current, redirected = false;
  const token = key(), observed = [];
  const fake = http.createServer((req, res) => {
    observed.push(req.method + ' ' + req.url);
    assert.equal(req.headers.authorization, 'Bearer ' + token);
    if (redirected) { res.writeHead(302, { location: '/should-never-follow' }); res.end(); return; }
    if (req.url === '/v1/capabilities') return res.end(JSON.stringify({
      version: 1, profile: 'a'.repeat(64),
      capabilities: ['channel.cli-video-parameters', 'channel.subscription-connection', 'channel.subscription-settings']
        .map(id => ({ id, version: 1 }))
    }));
    assert.equal(req.headers['x-ordiweft-channel-profile'], 'a'.repeat(64));
    res.end(JSON.stringify({ version: 1, active: 0, apiActive: 0, uncertain: 0, slots: [],
      subscriptionConnection: current && { id: current, accountHint: 'hidden' } }));
  });
  await listen(fake);
  t.after(() => fake.close());
  config.templates.push({ name: 'existing', mode: 'external', channel: 'jimeng',
    port: fake.address().port, bearerFile: secret(token) });
  const service = await start(config, auth);
  try {
    const change = action => request({ action, id: 'remote', operationId: key(), ...(action === 'attach' ? { template: 'existing' } : {}) });
    assert.equal((await change('attach')).instance.state, 'awaiting_login');
    current = 'e'.repeat(64);
    assert.equal((await change('refresh')).instance.state, 'ready');
    current = 'f'.repeat(64);
    assert.equal((await change('refresh')).instance.state, 'identity_changed');
    for (const action of ['stop', 'restart', 'start', 'drain']) assert.equal((await change(action)).error, 'external_instance');
    redirected = true;
    assert.equal((await change('refresh')).instance.state, 'unavailable');
    assert.equal((await change('detach')).instance.state, 'detached');
    assert.equal((await change('detach')).error, 'invalid_transition');
    assert.equal((await change('refresh')).error, 'invalid_transition');
    redirected = false;
    assert.equal((await change('attach')).instance.state, 'identity_changed');
    current = 'e'.repeat(64);
    assert.equal((await change('refresh')).instance.state, 'ready');
    assert.equal(fake.listening, true);
    assert.ok(observed.every(s => ['GET /v1/capabilities', 'GET /v1/settings'].includes(s)));
  } finally { await service.close(); }
});

test('unknown receipts, exclusive ownership, busy slots and template drift fail closed', async t => {
  const { config, auth, managed } = await fixture(t);
  const { template } = await managed('primary');
  const settings = configuration(config, auth);
  let stops = 0;
  const runtime = { async launch() { return { async gate() {}, async close() {}, async stop() { stops++; } }; },
    async probe() { return { identity: 'a'.repeat(64), idle: false }; } };
  const manager = new Controller(settings, runtime);
  try {
    assert.throws(() => new Controller(settings, runtime));
    const write = action => manager.dispatch({ action, id: 'a', operationId: action, ...(action === 'create' ? { template: 'primary' } : {}) });
    await write('create');
    await write('drain');
    assert.equal((await write('stop')).body.error, 'instance_busy');
    assert.equal(stops, 0);
  } finally { await manager.close(); }
  const db = new DatabaseSync(path.join(config.stateRoot, 'instances.sqlite'));
  db.prepare('INSERT INTO operations VALUES (?,?,NULL)').run('interrupted', JSON.stringify(['restart', 'a', null]));
  db.close();
  template.port = await reservedPort();
  const next = new Controller(configuration(config, auth), runtime);
  try {
    await next.recover();
    assert.equal((await next.dispatch({ action: 'status', id: 'a' })).body.instance.state, 'unavailable');
    assert.equal((await next.dispatch({ action: 'restart', id: 'a', operationId: 'interrupted' })).body.error, 'operation_unconfirmed');
    assert.equal((await next.dispatch({ action: 'start', id: 'a', operationId: 'changed' })).body.error, 'template_changed');
  } finally { await next.close(); }
});

test('a repeated managed subscription identity never adds execution capacity', async t => {
  const { config, auth, managed } = await fixture(t);
  await managed('primary');
  await managed('shadow');
  const grants = new Map();
  const runtime = {
    async launch(root, id) { return { async gate(grant) { grants.set(id, grant); }, async close() {} }; },
    async probe() { return { identity: 'b'.repeat(64), idle: true }; }
  };
  const manager = new Controller(configuration(config, auth), runtime);
  try {
    for (const template of ['primary', 'shadow']) {
      await manager.dispatch({ action: 'create', template, id: template, operationId: key() });
    }
    await manager.recover();
    const status = await manager.dispatch({ action: 'status', id: 'shadow' });
    assert.equal(status.body.instance.state, 'identity_changed');
    assert.equal(grants.get('shadow'), null);
    assert.equal(grants.get('primary'), 'b'.repeat(64));
  } finally { await manager.close(); }
});

test('deny duplicate credentials, arbitrary runtime fields and supplied destinations', async t => {
  const { config, auth, managed } = await fixture(t);
  const a = await managed('first'), b = await managed('second');
  for (const modification of [{ port: a.template.port }, { bearerFile: a.template.bearerFile },
    { options: a.template.options }, { options: { ...b.template.options, tokenFile: a.template.options.tokenFile } },
    { origin: 'http://example.org' }, { command: 'node' }]) {
    assert.throws(() => configuration({ ...config, templates: [a.template, { ...b.template, ...modification }] }, auth));
  }
  assert.throws(() => configuration(config, a.token));
});
