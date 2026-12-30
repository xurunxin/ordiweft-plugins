import { fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';

export const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
export const bearer = value => typeof value === 'string' && /^[!-~]{32,1024}$/.test(value);
export const objectWith = (value, allowed) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key => allowed.includes(key));
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hash = value => createHash('sha256').update(value).digest('hex');
const port = value => Number.isInteger(value) && value >= 1024 && value <= 65535;

function requireSafe(valid) {
  if (!valid) throw Error('invalid_configuration');
}

function privatePath(file, directory) {
  requireSafe(typeof file === 'string' && path.isAbsolute(file));
  if (directory) mkdirSync(file, { recursive: true, mode: 0o700 });
  const stat = lstatSync(file);
  requireSafe(!stat.isSymbolicLink() && (directory ? stat.isDirectory() :
    stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 8192));
  requireSafe(process.platform === 'win32' || (stat.mode & 0o077) === 0);
  return realpathSync.native(file);
}

export function configuration(config, controlToken) {
  requireSafe(objectWith(config, ['stateRoot', 'port', 'templates']) && port(config.port) &&
    Array.isArray(config.templates) && config.templates.length && bearer(controlToken));
  const stateRoot = privatePath(config.stateRoot, true);
  const templates = new Map(), ports = new Set([config.port]), tokens = new Set([controlToken]), files = new Set();
  const accounts = new Set();
  const credential = file => {
    const normalized = privatePath(file, false);
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    requireSafe(!files.has(key));
    files.add(key);
    return normalized;
  };
  for (const raw of config.templates) {
    const item = { ...raw };
    if (item.provider !== undefined) {
      requireSafe(item.channel === undefined && ['jimeng', 'minimax-design'].includes(item.provider));
      item.channel = item.provider === 'jimeng' ? 'jimeng' : 'minimax';
    }
    requireSafe(item.compatibilityOnly === undefined || typeof item.compatibilityOnly === 'boolean' &&
      item.mode === 'managed' && !item.provider);
    requireSafe(objectWith(item, ['name', 'mode', 'provider', 'channel', 'port', 'bearerFile', 'options', 'concurrency', 'compatibilityOnly']) &&
      identifier(item.name) && !templates.has(item.name) && ['managed', 'external'].includes(item.mode) &&
      ['jimeng', 'minimax'].includes(item.channel) && port(item.port) && !ports.has(item.port));
    ports.add(item.port);
    const token = readFileSync(credential(item.bearerFile), 'utf8').trim();
    requireSafe(bearer(token) && !tokens.has(token));
    tokens.add(token);
    const options = item.options, concurrency = item.concurrency ?? 3;
    requireSafe(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 64);
    if (item.mode === 'external') {
      requireSafe(options === undefined && item.concurrency === undefined);
    } else if (item.channel === 'jimeng') {
      requireSafe(objectWith(options, ['executable', 'digest', 'runtimeDigests', 'teamId', 'isolatedHomeVerified']) &&
        options.isolatedHomeVerified === true && path.isAbsolute(options.executable) && digest(options.digest) &&
        typeof options.teamId === 'string' && /^\d+$/.test(options.teamId));
    } else {
      requireSafe(objectWith(options, ['tokenFile', 'userID', 'groupID', 'clientVersion', 'ratePlan']) &&
        identifier(options.userID) && (options.groupID === undefined || identifier(options.groupID)));
      const owner = JSON.stringify([options.userID, options.groupID]);
      requireSafe(!accounts.has(owner));
      accounts.add(owner);
      if (options.tokenFile !== undefined) credential(options.tokenFile);
      requireSafe((options.clientVersion === undefined || /^\d+\.\d+\.\d+$/.test(options.clientVersion)) &&
        (options.ratePlan === undefined || identifier(options.ratePlan)));
    }
    // Never repoint a journal to another endpoint, runtime type or account
    // configuration during recovery. Credential contents may rotate in place.
    const binding = hash(JSON.stringify([item.name, item.mode, item.provider ? 'dedicated:' + item.provider : item.channel, item.port,
      item.bearerFile, options?.userID, options?.groupID, options?.tokenFile, options?.teamId]));
    templates.set(item.name, { ...item, token, concurrency, binding, origin: 'http://127.0.0.1:' + item.port });
  }
  return { stateRoot, templates, port: config.port };
}

function readChannel(template, route, profile) {
  return new Promise((resolve, reject) => {
    const headers = { authorization: 'Bearer ' + template.token };
    if (profile) {
      headers['x-ordiweft-channel-protocol'] = '1';
      headers['x-ordiweft-channel-profile'] = profile;
    }
    const req = http.get({ host: '127.0.0.1', port: template.port, path: route, headers,
      agent: false, signal: AbortSignal.timeout(3500) }, async res => {
      try {
        if (res.statusCode !== 200) throw Error('probe_failed');
        const parts = [];
        let size = 0;
        for await (const chunk of res) {
          if ((size += chunk.length) > 128 * 1024) throw Error('probe_failed');
          parts.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(parts)));
      } catch (e) { res.destroy(); reject(e); }
    });
    req.on('error', reject);
  });
}

// This probe cannot request a login, refresh a balance or submit a job.
export async function probe(template) {
  const ad = await readChannel(template, '/v1/capabilities');
  const family = template.channel === 'jimeng' ? 'channel.cli-video-parameters' : 'channel.minimax-subscription';
  const expected = template.provider ? ['channel.provider-' + template.provider] : [];
  if (ad?.version !== 1 || !digest(ad.profile) || !Array.isArray(ad.capabilities) ||
      ad.capabilities.some(c => c?.id?.startsWith('channel.provider-') && !expected.includes(c.id)) ||
      ![...expected, family, 'channel.subscription-connection', 'channel.subscription-settings'].every(id =>
        ad.capabilities.some(c => c?.id === id && c.version === 1))) throw Error('incompatible_channel');
  const value = await readChannel(template, '/v1/settings', ad.profile);
  if (value?.version !== 1 || !Array.isArray(value.slots) ||
    ![value.active, value.apiActive, value.uncertain].every(n => Number.isSafeInteger(n) && n >= 0) ||
    (value.subscriptionConnection != null && !digest(value.subscriptionConnection.id))) throw Error('invalid_settings');
  return { identity: value.subscriptionConnection?.id,
    idle: !value.active && !value.apiActive && !value.uncertain && !value.slots.length };
}

export async function launch(stateRoot, id, template) {
  const dir = privatePath(path.join(stateRoot, 'worker-' + hash(id)), true);
  const folder = name => privatePath(path.join(dir, name), true);
  const root = folder('journal'), home = folder('home'), tmp = folder('tmp');
  const env = { HOME: home, USERPROFILE: home, APPDATA: folder('roaming'), LOCALAPPDATA: folder('local'),
    TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CONFIG_HOME: folder('config'), XDG_DATA_HOME: folder('data') };
  for (const name of ['SystemRoot', 'WINDIR', 'PATH']) if (process.env[name]) env[name] = process.env[name];
  const child = fork(new URL('./worker.mjs', import.meta.url), [], {
    cwd: dir, env, execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  let dead = false;
  const exited = new Promise(resolve => child.once('exit', () => { dead = true; resolve(); }));
  child.on('error', () => { dead = true; });
  function command(command, values = {}) {
    return new Promise((resolve, reject) => {
      if (dead || !child.connected) return reject(Error('worker_unavailable'));
      const nonce = randomUUID();
      const finish = (error, value) => {
        clearTimeout(timer);
        child.off('message', onMessage);
        child.off('exit', onExit);
        if (error) reject(error); else resolve(value);
      };
      const onExit = () => finish(command === 'stop' && child.exitCode === 0 ? null : Error('worker_exited'));
      const onMessage = response => { if (response?.nonce === nonce) finish(null, response); };
      const timer = setTimeout(() => finish(Error('worker_timeout')), 12_000);
      child.on('message', onMessage);
      child.once('exit', onExit);
      child.send({ command, nonce, ...values }, error => { if (error) finish(error); });
    });
  }
  const disconnect = () => { if (child.connected) child.disconnect(); };
  try {
    const { channel, provider, token, port, concurrency } = template;
    const options = { ...template.options };
    if (channel === 'minimax') {
      if (options.tokenFile) privatePath(options.tokenFile, false);
      else options.tokenFile = path.join(dir, 'subscription.token');
    }
    await command('open', { options: { root, channel, provider, token, options, port, concurrency,
      compatibilityOnly: template.compatibilityOnly } });
  } catch (e) { disconnect(); throw e; }
  return {
    get dead() { return dead; },
    gate: grant => command('gate', { grant }),
    async stop() { return !(await command('stop'))?.busy; },
    async close() { disconnect(); if (!dead) await exited; }
  };
}
