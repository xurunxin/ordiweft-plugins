// The five process entry points own their route. Caller data never selects a
// driver, an executable, a journal, an upstream URL, or a fallback account.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const common = ['tasks', 'explicit-rejection', 'readonly-quote', 'gateway-admission', 'gateway-rejection'];
const generation = ['original-command', 'pinned-results', 'journal', 'immutable-draft',
  'default-parameters', 'image-review', 'completed-video-receipt', 'completed-video-refresh', 'seed-audio-1-5'];
const audio = ['voice-scope', 'audio-reference'];
const subscription = ['subscription-grants', 'subscription-settings', 'subscription-connection', 'subscription-balance'];
const api = ['api-connection-grants', 'api-concurrency'];

function target(id, family, route, extra) {
  const capabilities = [...common, 'provider-' + id, ...(route === 'api' ? api : subscription), ...extra]
    .map(name => Object.freeze({ id: 'channel.' + name, version: name === 'journal' ? 3 : 1 }));
  // Canonical JSON sorts both the offer fields and each capability's fields.
  const offer = { capabilities: Object.freeze(capabilities), implementationVersion: '1.0.0', version: 1 };
  const profile = createHash('sha256').update(JSON.stringify(offer)).digest('hex');
  const reader = Object.freeze({ version: 1, minimumVersion: offer.implementationVersion,
    capabilities: Object.freeze(capabilities.filter(c => c.id === 'channel.provider-' + id ||
      c.id === 'channel.original-command' || c.id === 'channel.journal')) });
  return Object.freeze({ id, family, route, reader, advertisement: Object.freeze({ ...offer, profile }) });
}

const providers = new Map([
  target('jimeng', 'ark', 'cli', [...generation, 'cli-draft-ticket', 'cli-image-wallet', 'cli-video-parameters',
    'cli-quote-scope', 'cli-submit-fence', 'cli-seed-audio-1-5', 'subscription-login']),
  target('volcengine-ark', 'ark', 'api', [...generation, 'seed-audio']),
  target('minimax-design', 'minimax', 'subscription', [...audio, 'minimax-subscription', 'design-models',
    'design-audio-reference', 'design-video-reference', 'subscription-credential']),
  target('minimax-asr', 'minimax', 'api', ['transcription']),
  target('minimax-api', 'minimax', 'api', [...audio, 'transcription'])
].map(item => [item.id, item]));

export function dedicatedProvider(id) {
  const item = providers.get(id);
  if (!item) throw Error('unknown_channel_provider');
  return item;
}

// Called inside the same exclusive writer transaction as journal recovery.
// An unmarked, nonempty legacy root is never adopted; an older combined
// service cannot reopen a dedicated journal through an updated entry point.
export async function bindJournal(root, id, family, drivers) {
  const marker = path.join(root, 'channel-provider.json');
  const provider = id === undefined ? undefined : dedicatedProvider(id);
  if (provider) {
    const permitted = provider.id === 'volcengine-ark' ? ['api', 'audio'] : [provider.route];
    if (provider.family !== family || !drivers?.[provider.route] ||
      Object.keys(drivers).some(name => !permitted.includes(name))) throw Error('channel_driver_mismatch');
  }
  let stat;
  try { stat = await fs.lstat(marker); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const expected = JSON.stringify({ version: 1, provider: id });
  if (stat) {
    if (!provider || !stat.isFile() || stat.nlink !== 1 || stat.size > 128 ||
        await fs.readFile(marker, 'utf8') !== expected) throw Error('channel_journal_mismatch');
  } else if (provider) {
    const lock = family === 'ark' ? 'writer-mutex.sqlite' : 'writer.sqlite';
    if ((await fs.readdir(root)).some(name => name !== lock && name !== lock + '-journal')) {
      throw Error('channel_journal_mismatch');
    }
    const file = await fs.open(marker, 'wx', 0o600);
    try { await file.writeFile(expected); await file.sync(); } finally { await file.close(); }
  }
  return provider;
}

// Capture the account scope at intent creation, before the async preflight.
// This matters even when a job is rejected before a physical receipt exists.
export function accountGrant(channel, request) {
  if (channel.provider.route !== 'api') return channel.subscriptionConnection()?.id;
  const driver = channel.drivers.api;
  const purpose = driver.accountPurpose(request);
  const connection = driver.accountConnections.find(item => item.purpose === purpose);
  return connection && purpose + ':' + connection.id;
}

// A refusal may carry a diagnostic request ID. A provider task, a media
// result or any usage evidence is materially different; keep the original
// receipt for observation and make it ineligible for gateway resubmission.
export function ambiguousRefusal(receipt, observation) {
  if (!receipt || receipt.id || receipt.taskId || receipt.task_id || receipt.runId ||
      receipt.threadId || receipt.receiptId || observation?.media?.length) return true;
  const data = receipt.submission?.data;
  for (const value of [receipt, receipt.submission, data, observation, observation?.metadata]) {
    if (value && ['task_id', 'run_id', 'thread_id', 'taskId', 'cost', 'usage', 'charge', 'billing',
      'charged', 'billedAmount', 'creditsUsed', 'output', 'media'].some(name => value[name] != null)) return true;
  }
  return false;
}

export function acceptsReceipt(req, channel, id) {
  if (!channel.provider) return true;
  const record = channel.records.get(id);
  if (!record) return true; // The original reader returns not_found.
  const { route } = channel.provider;
  const header = route === 'api' ? 'x-ordiweft-api-connection' : 'x-ordiweft-subscription-connection';
  const driver = channel.driverFor?.(route, record.request.model) ?? channel.drivers[route];
  const account = driver?.identityFor?.(record.request) ?? driver?.identity;
  return req.headers['x-ordiweft-job'] === id && !!record.grant && req.headers[header] === record.grant &&
    record.grant === accountGrant(channel, record.request) && (!record.account || record.account === account);
}

// Old voice-design results have no sourceJob in a speech command. Only the
// original channel journal can vouch for the voice, actor and model scope.
function archivedVoice(channel, request) {
  const { voices, model, actor, channel: route } = request;
  if (channel.subscriptionRoute !== 'subscription' || request.sourceJob || request.regeneration ||
      !['api', 'subscription'].includes(route) || !Array.isArray(voices) || voices.length !== 1 ||
      typeof model !== 'string' || !/^speech-2\.(?:6|8)-(?:hd|turbo)(?:-auto)?$/.test(model) ||
      typeof actor !== 'string' || !/^[a-f0-9]{64}$/.test(actor)) return false;
  const [voice] = voices;
  if (voice?.provider !== 'minimax' || (voice.kind ?? 'design') !== 'design' ||
      typeof voice.id !== 'string' || !voice.id.trim() || voice.channel !== route ||
      typeof voice.account !== 'string' || !voice.account || !Array.isArray(voice.compatibleModels) ||
      !voice.compatibleModels.includes(model)) return false;
  const driver = channel.drivers[route];
  // Older official receipts may use the original combined credential digest.
  const matches = r => driver?.matchesAccount?.(voice.account, r) ?? driver?.identity === voice.account;
  if (!matches(request)) return false;
  for (const original of channel.records.values()) {
    if (original.state !== 'done' || original.route !== route || original.account !== voice.account ||
        original.request.actor !== actor || !['voice-design', 'voice-design-auto'].includes(original.request.model) ||
        !matches(original.request)) continue;
    if (original.media?.some(({ kind, voice: stored }) => kind === 'audio' && stored?.id === voice.id &&
        stored.provider === voice.provider && (stored.kind ?? 'design') === 'design' &&
        stored.account === voice.account && stored.channel === route && Array.isArray(stored.compatibleModels) &&
        voice.compatibleModels.every(name => stored.compatibleModels.includes(name)))) return true;
  }
  return false;
}

export function acceptsRequest(channel, request, allowExisting = true) {
  const provider = channel.provider;
  if (channel.compatibilityOnly) {
    // Replays still go through the original immutable command digest check.
    if (allowExisting && channel.records.has(request?.jobId)) return true;
    if (request?.voices !== undefined && (!Array.isArray(request.voices) || request.voices.length)) {
      return archivedVoice(channel, request);
    }
    const parent = channel.records.get(request?.sourceJob);
    if (!parent || parent.state !== 'done' || !parent.account || parent.request.actor !== request.actor ||
        request.channel !== parent.route || !['api', 'cli', 'subscription'].includes(parent.route)) return false;
    if (channel.subscriptionRoute === 'subscription' && parent.route !== 'api') return false;
    const driver = channel.drivers[parent.route];
    return !!driver && (driver.matchesAccount?.(parent.account, parent.request) ?? driver.identity === parent.account);
  }
  if (!provider) return true;
  if (request?.channel !== provider.route) return false;
  if (provider.id === 'minimax-asr' && request.model !== 'asr-1.0') return false;
  if (provider.id === 'minimax-api' && request.model === 'asr-1.0' && !channel.records.has(request.jobId)) return false;
  if (typeof request.model !== 'string' || request.model.endsWith('-auto')) return false;
  const grant = accountGrant(channel, request);
  if (!grant) return false;
  const original = channel.records.get(request.jobId);
  if (original && original.grant !== grant) return false;
  if (provider.family === 'minimax' && request.voices !== undefined) {
    if (!Array.isArray(request.voices)) return false;
    const driver = channel.drivers[provider.route];
    const account = driver?.identityFor?.(request) ?? driver?.identity;
    if (request.voices.some(v => !v || v.provider !== provider.id ||
      v.kind !== 'official' && (!account || v.channel !== provider.route || v.account !== account))) return false;
  }
  if (request.sourceJob) {
    const source = channel.records.get(request.sourceJob);
    if (source?.route !== provider.route || source.grant !== grant) return false;
  }
  if (provider.id === 'minimax-design' && request.model === 'MiniMax-H3-Regeneration') return false;
  if (provider.id === 'jimeng' && request.model === 'seed-audio-1.0') return false;
  return true;
}

export function acceptsEndpoint(req, provider) {
  if (!provider) return true;
  const route = provider.route;
  const api = route === 'api';
  const grant = req.headers[api ? 'x-ordiweft-api-connection' : 'x-ordiweft-subscription-connection'];
  const other = req.headers[api ? 'x-ordiweft-subscription-connection' : 'x-ordiweft-api-connection'];
  if (other !== undefined || !req.url?.startsWith('/v1/') ||
      req.headers['x-ordiweft-review-generation'] !== undefined ||
      req.headers['x-ordiweft-review-scope'] !== undefined) return false;
  if (req.url === '/v1/tasks' || req.url === '/v1/quotes') return typeof grant === 'string';
  if (req.url === '/v1/settings') return true;
  if (req.url === '/v1/api-credential') return api && req.method === 'PUT' && grant === undefined;
  if (req.url === '/v1/api-connections') return api;
  if (req.url === '/v1/review-peer' || req.url === '/v1/image-review-inputs') return false;
  if (req.url === '/v1/image-review' || req.url === '/v1/image-review-lease') {
    return provider.family === 'ark' && typeof grant === 'string' && (req.url === '/v1/image-review' || api);
  }
  if (req.url.startsWith('/v1/audio/')) return provider.id === 'volcengine-ark';
  if (req.url === '/v1/subscription-login') return provider.id === 'jimeng';
  if (req.url === '/v1/wan-catalog' || req.url === '/v1/subscription-credential') return provider.id === 'minimax-design';
  if (req.url.startsWith('/v1/slots/') || req.url === '/v1/subscription-balance') return !api;
  return true;
}
