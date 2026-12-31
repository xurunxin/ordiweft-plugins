import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dedicatedProvider } from './dedicated.mjs';
import { startDedicated } from './dedicated-service.mjs';
import { Channel as Ark, canonical } from './ark-jimeng-channel/channel.mjs';
import { supportsRequirement } from './ark-jimeng-channel/contract.mjs';
import { startServer as serveArk } from './ark-jimeng-channel/server.mjs';
import { Channel as MiniMax } from './minimax-channel/channel.mjs';
import { startServer as serveMiniMax } from './minimax-channel/server.mjs';

const token = 'synthetic-channel-credential-for-tests-only';
const auth = { authorization: 'Bearer ' + token };
const actor = 'a'.repeat(64), identity = 'b'.repeat(64);
const providers = ['jimeng', 'volcengine-ark', 'minimax-design', 'minimax-api'];
const rootFor = async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dedicated-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
};
async function client(url, provider) {
  const offer = await fetch(url + '/v1/capabilities', { headers: auth }).then(r => r.json());
  assert.deepEqual(offer, dedicatedProvider(provider).advertisement);
  const { profile, ...rest } = offer;
  assert.equal(profile, createHash('sha256').update(canonical(rest)).digest('hex'));
  assert.equal(offer.implementationVersion, '1.0.0');
  const capabilities = new Set(offer.capabilities.map(c => c.id));
  assert.ok(capabilities.has('channel.provider-' + provider));
  assert.ok(!capabilities.has('channel.subscription-fallback'));
  assert.equal(capabilities.has('channel.api-connection-grants'), dedicatedProvider(provider).route === 'api');
  assert.equal(capabilities.has('channel.subscription-grants'), dedicatedProvider(provider).route !== 'api');
  const headers = { ...auth, 'x-ordiweft-channel-profile': profile, 'x-ordiweft-channel-protocol': '1' };
  return async function call(route, body, extra, method = body ? 'POST' : 'GET') {
    const result = await fetch(url + route, { method, headers: { ...headers, ...extra }, body: body && JSON.stringify(body) });
    return { status: result.status, data: await result.json() };
  };
}

for (const provider of providers) {
  const { route, family } = dedicatedProvider(provider);
  const api = route === 'api', ark = family === 'ark';
  const Channel = ark ? Ark : MiniMax, serve = ark ? serveArk : serveMiniMax;
  const purpose = ark ? 'ark-api' : 'minimax-image-audio';
  const model = ark ? 'doubao-seedream-5-5-261028' : 'MiniMax-H3-Image';
  const grant = api ? { 'x-ordiweft-api-connection': purpose + ':' + identity } :
    { 'x-ordiweft-subscription-connection': identity };

  test(provider + ' admits only its explicit account, preserves original receipt and never replays unknown', async t => {
    const root = await rootFor(t);
    let submissions = 0;
    const driver = {
      identity, balanceConnection: { id: identity }, accountConnections: [{ id: identity, purpose }],
      accountPurpose: () => purpose, ratePlan: 'plus-annual',
      supports: () => true, validate() {},
      preflight: () => ({ available: true, bucket: 'fixture', balance: 10, used: 0, limit: 2, cost: 4 }),
      quote: () => ({ known: true, amount: 1, currency: 'CNY', source: 'fixture', affordable: true,
        estimatedCredits: 4, expiresAt: Date.now() + 45_000 }),
      async submit(request) {
        submissions++;
        if (request.jobId === 'unknown') throw Error('fixture transport failure');
        return { receipt: { digest: 'fixture' }, observation: { state: 'done',
          media: [{ kind: 'image', url: 'https://fixture.invalid/example' }] } };
      }
    };
    const options = { provider, root, drivers: { [route]: driver } };
    let channel = await Channel.open(options);
    let service = await serve({ channel, token });
    try {
      await assert.rejects(Channel.open(options), /state_directory_in_use/);
      let call = await client(service.url, provider);
      const request = { jobId: 'fixed', model, actor, count: 1, prompt: 'fixture', channel: route, parameters: {} };
      const headers = { ...grant, 'x-ordiweft-job': request.jobId };
      const probeHeaders = { ...headers, 'x-ordiweft-gateway-admission': '1' };
      const quote = await call('/v1/quotes', request, probeHeaders);
      assert.equal(quote.status, 200);
      assert.equal(quote.data.gatewayAdmission.state, 'ready');
      assert.equal(quote.data.route, route);
      assert.equal(quote.data.known, true);
      const peerHeaders = { ...headers, 'x-ordiweft-review-generation': identity, 'x-ordiweft-review-scope': actor };
      assert.equal((await call('/v1/review-peer', null, headers)).status, 409);
      assert.equal((await call('/v1/image-review-inputs', request, peerHeaders)).status, 409);
      assert.equal((await call('/v1/image-review', request, peerHeaders)).status, 409);
      assert.equal((await call('/v1/image-review', request, { 'x-ordiweft-job': request.jobId })).status, 409);
      for (const channel of ['auto', undefined, api ? 'cli' : 'api']) {
        assert.equal((await call('/v1/tasks', { ...request, channel }, headers)).status, 409);
      }
      assert.equal((await call('/v1/tasks', request, { 'x-ordiweft-job': 'fixed' })).status, 409);
      assert.equal((await call('/v1/tasks', request, { ...headers, 'x-ordiweft-subscription-connection': 'c'.repeat(64) })).status, 409);
      assert.equal((await call('/v1/quotes', { ...request, model: model + '-auto' }, probeHeaders)).status, 409);
      assert.equal((await call('/v1/tasks', { ...request, sourceJob: 'unrelated' }, headers)).status, 409);
      assert.equal((await call('/v1/quotes', request, { ...headers,
        'x-ordiweft-channel-profile': dedicatedProvider(ark ? 'minimax-api' : 'jimeng').advertisement.profile })).status, 409);
      assert.equal((await call('/tasks', request, headers)).status, 409);
      assert.equal((await call('/v1/settings', { revision: 1, concurrency: 2, autoApiFallback: true }, {}, 'PUT')).status, 400);
      const field = api ? 'apiConcurrency' : 'concurrency';
      const settings = await call('/v1/settings', { revision: 1, [field]: 2 }, {}, 'PUT');
      assert.equal(settings.status, 200);
      assert.equal(settings.data[field], 2);
      assert.equal(Object.hasOwn(settings.data, 'autoApiFallback'), false);
      assert.equal(Object.hasOwn(settings.data, api ? 'concurrency' : 'apiConcurrency'), false);
      assert.equal(submissions, 0);
      assert.equal(channel.records.size, 0);
      for (const jobId of ['fixed', 'unknown']) {
        const submit = () => call('/v1/tasks', { ...request, jobId }, { ...headers, 'x-ordiweft-job': jobId });
        assert.equal((await submit()).status, 202);
        await Promise.all(channel.preparing ?? [...channel.admitting.values()].map(item => item.prepared));
        await Promise.all(channel.pending.values());
        const record = channel.records.get(jobId);
        assert.equal(record.provider, provider);
        assert.equal(record.account, identity);
        assert.equal(record.route, route);
        if (ark) assert.equal(supportsRequirement(record.reader), false, 'combined reader must reject dedicated logs');
        assert.equal(record.state, jobId === 'fixed' ? 'done' : 'unknown');
        assert.equal((await submit()).data.state, record.state);
      }
      assert.equal(submissions, 2);
      await service.close();
      service = undefined;
      await assert.rejects(Channel.open({ root, drivers: options.drivers }), /channel_journal_mismatch/);
      const sibling = ark ? api ? 'jimeng' : 'volcengine-ark' : api ? 'minimax-design' : 'minimax-api';
      await assert.rejects(Channel.open({ root, provider: sibling, drivers: { [dedicatedProvider(sibling).route]: driver } }),
        /channel_journal_mismatch/);
      channel = await Channel.open(options);
      service = await serve({ channel, token });
      call = await client(service.url, provider);
      assert.equal((await call('/v1/tasks/fixed', null, headers)).data.state, 'done');
      assert.equal((await call('/v1/tasks/fixed', null, { 'x-ordiweft-job': 'fixed' })).status, 409);
      const otherAccount = api ? { 'x-ordiweft-api-connection': purpose + ':' + actor } :
        { 'x-ordiweft-subscription-connection': actor };
      assert.equal((await call('/v1/tasks/fixed', null, { ...headers, ...otherAccount })).status, 409);
      assert.equal((await call('/v1/tasks/unknown', null, { ...headers, 'x-ordiweft-job': 'unknown' })).data.submission, 'unknown');
      assert.equal((await call('/v1/tasks', request, headers)).data.state, 'done');
      assert.equal(submissions, 2);
    } finally { await service?.close(); }
  });

  test(provider + ' keeps the physical route on refusal without reclassifying uncertain submissions', async t => {
    const driver = {
      identity, balanceConnection: { id: identity }, accountConnections: [{ id: identity, purpose }],
      accountPurpose: () => purpose, supports: () => true,
      preflight: () => ({ available: true, bucket: 'fixture', balance: 10, used: 0, limit: 2, cost: 4 }),
      quote: () => ({ known: true, affordable: true, estimatedCredits: 4 }),
      validate(request) { if (request.jobId === 'early') throw Error('invalid'); },
      submit(request) {
        const receipt = request.jobId === 'charged' ? { usage: { cost: 2 } } :
          request.jobId === 'task' ? { id: 'paid-job' } : { requestId: 'private-diagnostic' };
        return { receipt, submission: 'not_submitted', errorCode: 'insufficient_balance' };
      }
    };
    const channel = await Channel.open({ root: await rootFor(t), provider, drivers: { [route]: driver } });
    try {
      for (const jobId of ['early', 'charged', 'task', 'refused']) {
        const request = { jobId, actor, model, count: 1, prompt: 'fixture', channel: route, parameters: {} };
        await channel.submit(request, value => assert.equal(value.route, route));
        await Promise.all(channel.pending.values());
        const view = channel.view(channel.records.get(jobId));
        const uncertain = ['charged', 'task'].includes(jobId);
        assert.equal(view.state, uncertain ? 'unknown' : 'rejected');
        assert.equal(view.submission, uncertain ? 'unknown' : 'not_submitted');
        assert.equal(view.route, route);
        assert.doesNotMatch(JSON.stringify(view), /private-diagnostic|paid-job|usage/);
      }
    } finally { await channel.close(); }
  });

  test(provider + ' boots its own runtime and exposes only its own connection operations', async t => {
    const stateRoot = await rootFor(t);
    const options = {
      'jimeng': { executable: path.join(stateRoot, 'missing-cli'), digest: 'c'.repeat(64), teamId: '0', isolatedHomeVerified: true },
      'volcengine-ark': { models: [model] },
      'minimax-design': { userID: 'fixture' },
      'minimax-api': {}
    }[provider];
    const allowed = new Set(['ORDIWEFT_CHANNEL_TOKEN', ...(provider === 'volcengine-ark' ? ['ARK_API_KEY', 'VOLCENGINE_API_KEY'] :
      provider === 'minimax-api' ? ['MINIMAX_IMAGE_AUDIO_API_KEY', 'MINIMAX_VIDEO_API_KEY'] : [])]);
    const env = new Proxy({ ORDIWEFT_CHANNEL_TOKEN: token, ARK_API_KEY: token, MINIMAX_IMAGE_AUDIO_API_KEY: token }, {
      get(object, key) { assert.ok(allowed.has(key), 'foreign credential accessed'); return object[key]; }
    });
    await assert.rejects(startDedicated(provider, { stateRoot, options: { ...options, autoApiFallback: true } }, env));
    const service = await startDedicated(provider, { stateRoot, options }, env);
    try {
      const call = await client(service.url, provider);
      assert.equal((await call('/v1/settings')).status, 200);
      assert.equal((await call('/v1/api-connections')).status, api ? 200 : 409);
      if (api) {
        assert.equal((await call('/v1/subscription-balance')).status, 409);
        assert.deepEqual((await call('/v1/api-connections')).data.items.map(item => item.purpose), [purpose]);
      }
      if (provider !== 'minimax-design') assert.equal((await call('/v1/subscription-credential', {}, {}, 'PUT')).status, 409);
      if (provider !== 'jimeng') assert.equal((await call('/v1/subscription-login')).status, 409);
      assert.equal((await call('/v1/settings', null, { authorization: 'Bearer ' + 'x'.repeat(32) })).status, 401);
    } finally { await service.close(); }
  });
}

test('dedicated roots cannot adopt an unmarked combined journal or combine drivers', async t => {
  for (const [Channel, provider, drivers] of [[Ark, 'jimeng', { cli: {} }], [MiniMax, 'minimax-design', { subscription: {} }]]) {
    const root = await rootFor(t);
    const old = await Channel.open({ root, drivers });
    await old.close();
    await assert.rejects(Channel.open({ root, drivers, provider }), /channel_journal_mismatch/);
    await assert.rejects(Channel.open({ root, drivers: { ...drivers, api: {} }, provider }), /channel_driver_mismatch/);
    await (await Channel.open({ root, drivers })).close();
  }
});

test('Design credential writer remains exclusive across separate journals', async t => {
  const stateRoot = await rootFor(t), second = await rootFor(t), credentials = await rootFor(t);
  const tokenFile = path.join(credentials, 'fixture.token');
  const env = { ORDIWEFT_CHANNEL_TOKEN: token }, options = { userID: 'fixture', tokenFile };
  const first = await startDedicated('minimax-design', { stateRoot, options }, env);
  try {
    await assert.rejects(startDedicated('minimax-design', { stateRoot: second, options }, env), /credential_in_use/);
  } finally { await first.close(); }
  await (await startDedicated('minimax-design', { stateRoot: second, options }, env)).close();
});

test('all four reviewed 1.0.0 manifests match the capabilities on the wire', async () => {
  for (const id of providers) {
    const file = new URL('../plugins/ordiweft-migrations/' + id + '/1.0.0/source/release.json', import.meta.url);
    const release = JSON.parse(await fs.readFile(file, 'utf8'));
    const ad = dedicatedProvider(id).advertisement;
    assert.equal(release.packageId, 'ordiweft-migrations/' + id);
    assert.equal(release.compatibility.channel.minimumVersion, ad.implementationVersion);
    for (const item of release.compatibility.channel.capabilities) {
      assert.ok(ad.capabilities.some(c => c.id === item.id && c.version === item.version), id + ' lacks ' + item.id);
    }
  }
});

test('legacy compatibility mode admits only immutable replay and dependent work on the original route', async t => {
  for (const Channel of [Ark, MiniMax]) {
    const root = await rootFor(t);
    let sent = 0;
    const model = Channel === Ark ? 'doubao-seedream-5-5-261028' : 'MiniMax-H3-Image';
    const api = { identity, supports: () => true, validate() {}, submit() {
      sent++;
      return { receipt: { digest: 'fixture' }, observation: { state: 'done',
        media: [{ kind: 'image', url: 'https://fixture.invalid/original' }] } };
    } };
    const request = { channel: 'api', actor, count: 1, model, jobId: 'legacy', parameters: {} };
    const old = await Channel.open({ root, drivers: { api } });
    await old.submit(request);
    await old.close();
    assert.equal(sent, 1);
    const recovery = await Channel.open({ root, drivers: { api } });
    recovery.compatibilityOnly = true;
    try {
      assert.equal((await recovery.submit(request)).state, 'done');
      assert.equal((await recovery.observe('legacy')).state, 'done');
      await assert.rejects(recovery.submit({ ...request, jobId: 'new' }), /invalid_channel/);
      await assert.rejects(recovery.submit({ ...request, jobId: 'new', sourceJob: 'legacy', channel: 'auto' }), /invalid_channel/);
      await assert.rejects(recovery.submit({ ...request, jobId: 'new', sourceJob: 'legacy', actor: identity }), /invalid_channel/);
      await assert.rejects(recovery.quote(request), /invalid_channel/);
      assert.equal(sent, 1);
    } finally { await recovery.close(); }
  }
});

for (const route of ['api', 'subscription']) {
  test('legacy ' + route + ' permits only archived private voices pinned to the same actor, account and model', async t => {
    const root = await rootFor(t), other = 'c'.repeat(64);
    const model = route === 'api' ? 'speech-2.6-hd' : 'speech-2.8-hd-auto';
    const voice = { provider: 'minimax', channel: route, kind: 'design', account: identity,
      id: 'private', compatibleModels: [model] };
    const sent = [];
    const driver = {
      identity, supports: () => true, validate() {},
      preflight: () => ({ available: true, bucket: 'fixture', balance: 10, cost: 1, used: 0, limit: 2 }),
      quote: () => ({ known: true, amount: 1, currency: 'CNY' }),
      submit(request) {
        sent.push(request.jobId);
        return { receipt: { id: request.jobId }, observation: { state: 'done',
          media: [{ kind: 'audio', data: 'YQ==', ...(request.jobId === 'create' ? { voice } : {}) }] } };
      }
    };
    const drivers = { [route]: driver, [route === 'api' ? 'subscription' : 'api']: {
      ...driver, submit() { sent.push('wrong-route'); throw Error('wrong route'); }
    } };
    const original = await MiniMax.open({ root, drivers });
    try {
      await original.submit({ jobId: 'create', actor, channel: route, parameters: {},
        model: route === 'api' ? 'voice-design' : 'voice-design-auto' });
      assert.equal((await original.observe('create')).state, 'done');
    } finally { await original.close(); }
    const channel = await MiniMax.open({ root, drivers });
    channel.compatibilityOnly = true;
    const request = { actor, jobId: 'speak', channel: route, model, parameters: {}, voices: [voice] };
    try {
      assert.equal((await channel.quote(request)).route, route);
      for (const invalid of [{ actor: other }, { channel: 'auto' }, { channel: undefined },
        { sourceJob: 'create' }, { model: 'voice-design' }, { voices: [] }, { voices: undefined },
        { voices: [voice, voice] }, { model: 'speech-2.8-turbo',
          voices: [{ ...voice, compatibleModels: ['speech-2.8-turbo'] }] },
        ...[{ kind: 'official' }, { kind: 'clone' }, { provider: 'minimax-design' }, { id: 'other' },
          { compatibleModels: [] }, { account: other }, { channel: route === 'api' ? 'subscription' : 'api' }]
          .map(change => ({ voices: [{ ...voice, ...change }] }))]) {
        await assert.rejects(channel.submit({ ...request, ...invalid }), /invalid_channel/);
        await assert.rejects(channel.quote({ ...request, ...invalid }), /invalid_channel/);
      }
      driver.identity = other;
      await assert.rejects(channel.submit(request), /invalid_channel/);
      driver.identity = identity;
      await channel.submit(request);
      assert.equal((await channel.observe('speak')).state, 'done');
      await channel.submit(request);
      assert.deepEqual(sent, ['create', 'speak']);
    } finally { await channel.close(); }
  });
}

test('new voice outputs and re-use are scoped to one provider, account and concrete model', async t => {
  for (const provider of ['minimax-api', 'minimax-design']) {
    const { route } = dedicatedProvider(provider);
    const driver = {
      identity, balanceConnection: { id: identity }, supports: () => true, validate() {},
      accountConnections: [{ id: identity, purpose: 'minimax-image-audio' }], accountPurpose: () => 'minimax-image-audio',
      preflight: () => ({ available: true, balance: 20, cost: 1, used: 0, limit: 3 }),
      submit: () => ({ receipt: { id: 'voice' }, observation: { state: 'done',
        media: [{ kind: 'audio', data: 'YQ==', voice: { id: 'created', account: identity, channel: route,
          kind: 'design', provider: 'minimax', compatibleModels: ['speech-2.8-hd-auto', 'speech-2.8-hd'] } }] } })
    };
    const channel = await MiniMax.open({ root: await rootFor(t), provider, drivers: { [route]: driver } });
    const request = { actor, model: 'voice-design', parameters: {}, jobId: 'voice', channel: route };
    try {
      await channel.submit(request);
      await Promise.all(channel.pending.values());
      const { media } = await channel.observe('voice');
      assert.equal(media[0].voice.provider, provider);
      assert.deepEqual(media[0].voice.compatibleModels, ['speech-2.8-hd']);
      for (const mismatch of [{ provider: 'minimax' }, { account: actor }, { channel: 'other' }]) {
        await assert.rejects(channel.submit({ ...request, model: 'speech-2.8-hd', jobId: 'denied',
          voices: [{ ...media[0].voice, ...mismatch }] }), /invalid_channel/);
      }
    } finally { await channel.close(); }
  }
});

for (const [provider, purpose, options] of [
  ['minimax-asr', 'minimax-asr', {}], ['minimax-api', 'minimax-image-audio', {}],
  ['volcengine-ark', 'ark-api', { models: ['doubao-seedream-5-5-261028'] }]
]) {
  test(provider + ' authenticates setup, isolates secrets and restores exactly the enrolled connection', async t => {
    const stateRoot = await rootFor(t);
    const env = { ORDIWEFT_CHANNEL_TOKEN: token, MINIMAX_API_KEY: 'wrong-legacy-only-key' };
    if (provider === 'minimax-asr') env.MINIMAX_VIDEO_API_KEY = 'wrong-generation-key';
    const input = { purpose, apiKey: 'synthetic-account-key-for-' + purpose };
    let service = await startDedicated(provider, { stateRoot, options }, env);
    try {
      const call = await client(service.url, provider);
      const initial = await call('/v1/api-connections');
      assert.deepEqual(initial.data.items, []);
      assert.equal(initial.data.credentialWritable, true);
      const put = (body, headers = {}) => call('/v1/api-credential', body, headers, 'PUT');
      assert.equal((await put(input, { authorization: 'Bearer wrong' })).status, 401);
      assert.equal((await put({ ...input, purpose: 'other' })).status, 409);
      const saved = await put(input);
      assert.equal(saved.status, 200);
      assert.equal(saved.data.purpose, purpose);
      assert.ok(!JSON.stringify(saved).includes(input.apiKey));
      assert.equal((await put({ ...input, apiKey: input.apiKey + 'other' })).status, 409);
      await service.close();
      service = await startDedicated(provider, { stateRoot, options }, env);
      const current = await (await client(service.url, provider))('/v1/api-connections');
      assert.deepEqual(current.data.items, [saved.data]);
      assert.ok(!JSON.stringify(current).includes(input.apiKey));
    } finally { await service.close(); }
  });
}

test('standalone transcription accepts only its own grant and submits original bytes once', async t => {
  const root = await rootFor(t);
  const {openASR} = await import('./minimax-asr-channel/runtime.mjs');
  const key = 'synthetic-asr-key-only';
  const {channel} = await openASR({root,env:{MINIMAX_ASR_API_KEY:key,MINIMAX_VIDEO_API_KEY:'unused'}});
  const service = await serveMiniMax({channel,token});
  const original = globalThis.fetch;
  let submits = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).startsWith(service.url + '/')) return original(url, init);
    assert.equal(url,'https://api.minimax.cn/v1/speech_to_text');
    assert.equal(init.headers.Authorization,'Bearer '+key);
    assert.equal(await init.body.get('file').text(),'fixture');
    submits++;
    return Response.json({text:'你好',duration:2,trace_id:'synthetic',segments:[{start:.1,end:.5,text:'你好',speaker:'S1'}]});
  });
  try {
    const call=await client(service.url,'minimax-asr');
    const id=(await call('/v1/api-connections')).data.items[0].id;
    const r={jobId:'asr1',actor,model:'asr-1.0',prompt:'',count:1,channel:'api',parameters:{language:'zh',source_duration_ms:2000},inputs:{audio:['data:audio/wav;base64,'+Buffer.from('fixture').toString('base64')]}};
    const headers={'x-ordiweft-job':r.jobId,'x-ordiweft-api-connection':'minimax-asr:'+id};
    assert.equal((await call('/v1/tasks',r,{...headers,'x-ordiweft-api-connection':'minimax-image-audio:'+id})).status,409);
    assert.equal((await call('/v1/tasks',{...r,model:'MiniMax-H3-Image'},headers)).status,409);
    assert.equal((await call('/v1/tasks',r,headers)).status,202);
    await Promise.all(channel.pending.values());
    assert.equal(channel.records.get(r.jobId)?.state,'done');
    assert.equal((await call('/v1/tasks',r,headers)).data.state,'done');
    assert.equal(submits,1);
  } finally {await service.close();}
});

test('unknown image response exposes only bounded diagnostics, no response or credential',async () => {
  const {officialDriver}=await import('./minimax-channel/drivers.mjs');
  let calls=0;
  const driver=officialDriver({imageAudioKey:'synthetic-api-credential',retryRateLimit:false,
    fetcher:async()=>{calls++;return new Response('sensitive diagnostic text',{status:502});}});
  await assert.rejects(driver.submit({model:'MiniMax-H3-Image',channel:'api',jobId:'fixture',actor,prompt:'test',count:1,parameters:{}}), error=>{
    assert.equal(error.diagnostic?.httpStatus,502);
    assert.doesNotMatch(JSON.stringify(error),/sensitive|credential/);
    return true;
  });
  assert.equal(calls,1);
});
