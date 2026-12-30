import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Channel as Ark } from './ark-jimeng-channel/channel.mjs';
import { arkDriver, cliProtocol } from './ark-jimeng-channel/drivers.mjs';
import { startServer as arkServer } from './ark-jimeng-channel/server.mjs';
import { Channel as MiniMax } from './minimax-channel/channel.mjs';
import { officialDriver, subscriptionDriver } from './minimax-channel/drivers.mjs';
import { startServer as minimaxServer } from './minimax-channel/server.mjs';
import { dedicatedProvider } from './dedicated.mjs';

const token = 'synthetic-bearer-never-sent-to-a-supplier';
const actor = 'a'.repeat(64);
const seedance = 'doubao-seedance-2-5-260628';
const targets = ['jimeng', 'volcengine-ark', 'minimax-design', 'minimax-api'];
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'retry-after': '0' } });

function fixtureDriver(provider, root, cloud) {
  const generate = (_url, init) => {
    if (init?.method === 'GET') return reply({ task_id: 'original-task', status: 'running' });
    cloud.submissions++;
    return cloud.reply();
  };
  if (provider === 'volcengine-ark') return arkDriver('fixture', [seedance], { fetcher: generate });
  if (provider === 'minimax-api') return officialDriver({ videoKey: 'fixture', retryRateLimit: false, fetcher: generate });
  if (provider === 'minimax-design') {
    return subscriptionDriver({ token: 'fixture', userID: 'fixture', fetcher: async url => {
      switch (new URL(url).pathname) {
        case '/api/v1/models/config': return reply({ videoModels: [{ id: 'MiniMax-H3', backend: 'minimax_v3' }] });
        case '/api/v1/credit/balance': return reply({ total_credit: cloud.balance });
        case '/api/v1/models/concurrency/limits': return reply({ items: [{ model: 'MiniMax-H3', total_concurrency: 2 }] });
        case '/api/v1/models/concurrency/usage': return reply({ items: [{ model: 'MiniMax-H3', used_concurrency: 0 }] });
        case '/api/v1/credit/calculate-cost': return reply({ estimated_credits: 4 });
        case '/api/v1/video/minimax-v3/generate': return generate();
        default: throw Error('unexpected Design request');
      }
    } });
  }
  return cliProtocol({ stateRoot: root, identity: 'b'.repeat(64), accountID: 'fixture', teamId: '0',
    verifyAccount: async () => {}, watermark: false, command: async args => {
      const success = data => ({ status: 'success', context: { teamId: '0' }, data });
      switch (args[0]) {
        case 'watermark': return success({ enabled: false });
        case 'model': return success({ modelId: args.at(-1), type: 'video', team_id: '0',
          resolutions: ['720p'], defaultResolution: '720p', ratios: ['16:9'], ratioOptional: true,
          durations: { min: 4, max: 30, step: 1, default: 5 }, references: { image: 30, total: 50 } });
        case 'credit': return args[1] === 'get' ? success({ unit: 'credit', team_id: '0', balance: cloud.balance }) :
          success({ modelId: args[args.indexOf('--model') + 1], priceStatus: 'reference', estimatedCredits: 4 });
        case 'generate-video': return generate();
        default: throw Error('unexpected CLI request');
      }
    } });
}

async function fixture(t, provider) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'synthetic-rejection-'));
  const { route, family } = dedicatedProvider(provider);
  const ark = family === 'ark', api = route === 'api', Channel = ark ? Ark : MiniMax;
  const fixture = new URL('../plugins/ordiweft-migrations/' + provider + '/1.0.0/source/fixtures/connection.json', import.meta.url);
  const policy = JSON.parse(await fs.readFile(fixture, 'utf8'));
  const wait = policy.waits.result, observe = policy.operations[wait.operation];
  assert.equal(wait.statePointer, '/state');
  assert.ok(wait.pending.includes('prepared') && wait.failed.includes('rejected'));
  assert.equal(observe.method, 'GET');
  assert.deepEqual(observe.receiptPath, { ref: 'original-submit', pointer: '/id' });
  assert.equal(observe.path, ark ? '/v1/tasks' : '/v1/status');
  const cloud = { submissions: 0, balance: 20, reply: () => { throw Error('unexpected submission'); } };
  const driver = fixtureDriver(provider, root, cloud);
  const grant = api ? driver.accountConnections[0].purpose + ':' + driver.accountConnections[0].id :
    driver.balanceConnection.id;
  const grantDigest = createHash('sha256').update(grant).digest('hex');
  const grantName = api ? 'x-ordiweft-api-connection' : 'x-ordiweft-subscription-connection';
  const authorization = 'Bearer ' + token;
  let channel, service, headers;
  t.after(async () => {
    await service?.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  async function start() {
    await service?.close();
    channel = await Channel.open({ provider, root, drivers: { [route]: driver } });
    service = await (ark ? arkServer : minimaxServer)({ channel, token });
    const offer = await fetch(service.url + '/v1/capabilities', { headers: { authorization } }).then(r => r.json());
    assert.ok(offer.capabilities.some(c => c.id === 'channel.gateway-rejection' && c.version === 1));
    headers = { authorization, 'x-ordiweft-channel-protocol': '1', 'x-ordiweft-channel-profile': offer.profile,
      [grantName]: grant };
  }
  await start();
  async function request(jobId, endpoint = '', wrong = false) {
    const command = { actor, jobId, prompt: 'fixture', channel: route, count: 1, model: ark ? seedance : 'MiniMax-H3',
      parameters: { input_mode: 'text', resolution: ark ? '720p' : '768P', ratio: '16:9', duration: 5,
        ...(ark ? { watermark: false, draft: false } : {}) }, inputs: { image: [], video: [], audio: [] } };
    const response = await fetch(service.url + '/v1/' + (endpoint ? endpoint + '/' + jobId : 'tasks'), {
      method: endpoint ? 'GET' : 'POST', headers: { ...headers, 'x-ordiweft-job': jobId, ...(wrong ? { [grantName]: actor } : {}) },
      body: endpoint ? undefined : JSON.stringify(command)
    });
    assert.equal(response.status, wrong ? 409 : endpoint ? 200 : 202);
    return response.json();
  }
  async function submit(job) {
    const first = await request(job);
    // Any unexpected field here would make the original submission
    // ambiguous to the host, even if the final wait reports a refusal.
    assert.deepEqual(first, { id: job, state: 'prepared', submission: 'not_submitted',
      route, errorCode: null, ...(ark ? { media: [], draft: null, metadata: {} } : {}) });
    await Promise.all(channel.preparing ?? [...channel.admitting.values()].map(x => x.prepared));
    await Promise.all(channel.pending.values());
    const result = await request(job, observe.path.slice('/v1/'.length));
    assert.ok(Buffer.byteLength(JSON.stringify(result)) <= observe.maxResponseBytes);
    return result;
  }
  function expect(id, errorCode, stage, reason) {
    return { id, state: 'rejected', route, submission: 'not_submitted', errorCode, media: [],
      gatewayRejection: { version: 1, provider, stage, reason, grantDigest } };
  }
  return { cloud, start, request, submit, expect, driver, get channel() { return channel; } };
}

for (const provider of targets) {
  test(provider + ' retains a verified refusal through restart, with no cross-account replay', async t => {
    const f = await fixture(t, provider);
    f.cloud.balance = 1;
    f.cloud.reply = () => provider === 'volcengine-ark' ?
      reply({ error: { code: 'AccountOverdueError' } }, 402) :
      reply({ base_resp: { status_code: 1008 }, request_id: 'private-diagnostic' }, 400);
    const { route } = dedicatedProvider(provider);
    const code = { 'jimeng': 'cli_credits', 'volcengine-ark': 'ark_payment_required',
      'minimax-design': 'subscription_credits', 'minimax-api': 'official_insufficient_balance' }[provider];
    const expected = f.expect('original', code, route === 'api' ? 'provider' : 'preflight', 'balance');
    assert.deepEqual(await f.submit('original'), expected);
    f.cloud.balance = 20;
    await f.start();
    assert.deepEqual(await f.request('original', 'tasks'), expected);
    assert.deepEqual(await f.request('original'), expected);
    if (provider.startsWith('minimax')) assert.deepEqual(await f.request('original', 'status'), expected);
    assert.equal((await f.request('original', 'tasks', true)).gatewayRejection, undefined);
    assert.equal(f.cloud.submissions, route === 'api' ? 1 : 0);
  });

  test(provider + ' admits no resend after timeout, canceled transport or an arbitrary matching error code', async t => {
    const f = await fixture(t, provider);
    const code = { 'jimeng': 'cli_capacity', 'volcengine-ark': 'api_capacity',
      'minimax-design': 'subscription_capacity', 'minimax-api': 'api_capacity' }[provider];
    const supports = f.driver.supports;
    f.driver.supports = () => { throw Object.assign(new Error('untrusted'), { code }); };
    assert.equal((await f.submit('fake')).gatewayRejection, undefined);
    f.driver.supports = supports;
    for (const name of ['TimeoutError', 'AbortError']) {
      f.cloud.reply = () => { throw new DOMException('synthetic', name); };
      const result = await f.submit(name);
      assert.equal(result.submission, 'unknown');
      assert.equal(result.gatewayRejection, undefined);
    }
    await f.start();
    for (const name of ['TimeoutError', 'AbortError']) {
      assert.equal((await f.request(name)).submission, 'unknown');
      assert.equal((await f.request(name, 'tasks')).gatewayRejection, undefined);
    }
    assert.equal(f.cloud.submissions, 2);
  });

  test(provider + ' confirms a full local queue without a generation request', async t => {
    const f = await fixture(t, provider), { route } = dedicatedProvider(provider);
    const field = route === 'api' ? 'apiConcurrency' : 'concurrency';
    await f.channel.subscriptionSettings.update({ revision: 1, [field]: 1 });
    f.channel.records.set('busy', { id: 'busy', state: 'running', route, observedAt: Date.now(),
      request: { model: provider.startsWith('minimax') ? 'MiniMax-H3' : seedance } });
    assert.deepEqual(await f.submit('queue'), f.expect('queue', route + '_capacity', 'preflight', 'capacity'));
    assert.equal(f.cloud.submissions, 0);
  });
}

for (const provider of ['minimax-design', 'minimax-api', 'volcengine-ark']) {
  test(provider + ' rejects ambiguous, conflicting, duplicate-key or unstructured supplier evidence', async t => {
    const f = await fixture(t, provider);
    const ark = provider === 'volcengine-ark';
    const rejected = ark ? { error: { code: 'AccountOverdueError' } } : { base_resp: { status_code: 1008 } };
    const cases = [
      ...['x-generation-task-id','X-Task_Id','x-upstream-receipt','X-Provider-JobId','X-Credits-Consumed',
        'X-Transaction-Id','X-Request-Cost','X-Token-Usage','X-Billable-Units','X-Operation-Token',
        'x-upstream-request-id'].map(name => [name, () => Response.json(rejected,
          { status: 400, headers: { 'x-request-id': 'one', [name]: 'two' } })]),
      ['type', () => reply({ error: { code: ark ? 'AccountOverdueError' : 1008, type: 'authentication_error' } }, 400)],
      ['wrong-status', () => reply(rejected, 429)],
      ['operation', () => Response.json(rejected, { status: 400, headers: { 'operation-location': '/tasks/accepted' } })],
      ['billing', () => Response.json(rejected, { status: 400, headers: { 'x-billed-amount': '27' } })],
      ['upstream', () => Response.json(rejected, { status: 400, headers: { 'x-upstream-job-id': 'accepted' } })],
      ['duplicate-id', () => Response.json(rejected, { status: 400, headers: [['x-request-id','one'],['x-request-id','two']] })],
      ['usage', () => reply({ ...rejected, usage: { credits: 2 } }, 400)],
      ['ticket', () => Response.json(rejected, { status: 400, headers: { 'x-task-id': 'possible' } })],
      ['task', () => reply({ ...rejected, task_id: 'original-task' }, 400)],
      ['timeout', () => reply(rejected, 408)],
      ['unavailable', () => reply(rejected, 503)],
      ['http-only', () => reply({}, 429)],
      ['message', () => reply({ error: { message: 'balance (1008)' } }, 400)],
      ['duplicate', () => new Response(ark ? '{"error":{"code":"invalid","code":"AccountOverdueError"}}' :
        '{"base_resp":{"status_code":0,"status_code":1008}}', { status: 400 })]
    ];
    for (const [id, make] of cases) {
      f.cloud.reply = make;
      assert.equal((await f.submit(id)).gatewayRejection, undefined, id);
    }
    assert.equal(f.cloud.submissions, cases.length);
  });
}

for (const provider of ['minimax-design', 'minimax-api']) {
  test(provider + ' maps only structured provider quota refusals', async t => {
    const f = await fixture(t, provider);
    const design = provider === 'minimax-design';
    f.cloud.reply = () => reply({ base_resp: { status_code: 1045 } }, 429);
    assert.deepEqual(await f.submit('limit'), f.expect('limit', design ? 'concurrency_limit' : 'official_concurrency_limited',
      'provider', 'capacity'));
    f.cloud.reply = () => reply({ base_resp: { status_code: design ? 1008 : 1002 } }, design ? 400 : 429);
    assert.deepEqual(await f.submit('next'), f.expect('next', design ? 'insufficient_balance' : 'official_rate_limited',
      'provider', design ? 'balance' : 'capacity'));
    assert.equal(f.cloud.submissions, 2);
  });
}

test('a bare API 429 remains unresolved on restart and cannot authorize a replay', async t => {
  const f = await fixture(t, 'minimax-api');
  f.cloud.reply = () => reply({}, 429);
  const first = await f.submit('bare');
  assert.equal(first.submission, 'unknown');
  assert.equal(first.gatewayRejection, undefined);
  await f.start();
  assert.equal((await f.request('bare')).submission, 'unknown');
  assert.equal(f.cloud.submissions, 1);
});

test('a confirmed API cooldown prevents a second provider request during the local admission window', async t => {
  const f = await fixture(t, 'minimax-api');
  f.cloud.reply = () => Response.json({ base_resp: { status_code: 1002 } },
    { status: 429, headers: { 'retry-after': '30' } });
  assert.deepEqual(await f.submit('first'), f.expect('first', 'official_rate_limited', 'provider', 'capacity'));
  assert.deepEqual(await f.submit('blocked'), f.expect('blocked', 'api_rate_capacity', 'preflight', 'capacity'));
  assert.equal(f.cloud.submissions, 1);
});

test('an older rejection with the same error string cannot acquire new authorization on restart', async t => {
  const f = await fixture(t, 'minimax-api');
  f.driver.submit = async () => ({ submission: 'not_submitted',
    receipt: { status: 400, code: 1008 }, errorCode: 'official_insufficient_balance' });
  const original = await f.submit('old');
  assert.equal(original.state, 'rejected');
  assert.equal(original.gatewayRejection, undefined);
  await f.start();
  assert.deepEqual(await f.request('old', 'status'), original);
});
