import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { dedicatedProvider } from './dedicated.mjs';

function check(condition) {
  if (!condition) throw Error('invalid_channel_configuration');
}
function fields(value, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(name => allowed.includes(name)));
}
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);

async function open(provider, root, options, concurrency, env) {
  switch (provider) {
    case 'jimeng': {
      fields(options, ['executable', 'digest', 'runtimeDigests', 'teamId', 'isolatedHomeVerified']);
      check(options.isolatedHomeVerified === true && path.isAbsolute(options.executable) &&
        /^[a-f0-9]{64}$/.test(options.digest) && typeof options.teamId === 'string' && /^\d+$/.test(options.teamId));
      const { openSubscription } = await import('./jimeng-channel/runtime.mjs');
      return openSubscription({ root, options, concurrency, provider });
    }
    case 'minimax-design': {
      fields(options, ['tokenFile', 'userID', 'groupID', 'clientVersion', 'ratePlan']);
      check(identifier(options.userID) && (options.groupID === undefined || identifier(options.groupID)) &&
        (options.clientVersion === undefined || /^\d+\.\d+\.\d+$/.test(options.clientVersion)) &&
        (options.ratePlan === undefined || identifier(options.ratePlan)));
      const tokenFile = options.tokenFile ?? path.join(root, 'subscription.token');
      check(path.isAbsolute(tokenFile));
      const { openSubscription } = await import('./minimax-design-channel/runtime.mjs');
      return openSubscription({ root, options: { ...options, tokenFile }, concurrency, provider });
    }
    case 'volcengine-ark': {
      fields(options, ['models', 'assets', 'seedAudio']);
      check(Array.isArray(options.models) && options.models.length && options.models.every(identifier));
      if (options.assets !== undefined) fields(options.assets, ['project', 'realGroupId', 'validDays', 'capacity']);
      if (options.seedAudio !== undefined) check(typeof options.seedAudio === 'boolean');
      const { openAPI } = await import('./volcengine-ark-channel/runtime.mjs');
      return openAPI({ root, options, env });
    }
    case 'minimax-asr': {
      fields(options, []);
      const { openASR } = await import('./minimax-asr-channel/runtime.mjs');
      return openASR({ root, env });
    }
    case 'minimax-api': {
      fields(options, ['regenerationSource']);
      check(['base_video', 'task_id'].includes(options.regenerationSource ?? 'base_video'));
      const { openAPI } = await import('./minimax-api-channel/runtime.mjs');
      return openAPI({ root, options, env });
    }
    default: throw Error('unknown_channel_provider');
  }
}

// A reviewed local entry point fixes the provider. Only the adapter for that
// target sees its credentials. The HTTP listener has no lifecycle methods.
export async function startDedicated(provider, config, env = process.env) {
  const target = dedicatedProvider(provider);
  fields(config, ['stateRoot', 'options', 'port', ...(target.route === 'api' ? [] : ['concurrency'])]);
  const { stateRoot, options = {}, port = 0, concurrency = 3 } = config;
  const token = env.ORDIWEFT_CHANNEL_TOKEN;
  check(path.isAbsolute(stateRoot) && typeof token === 'string' && /^[!-~]{32,1024}$/.test(token) &&
    Number.isInteger(port) && port >= 0 && port <= 65535 &&
    Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 64);
  const runtime = await open(provider, stateRoot, options, concurrency, env);
  const { channel, startServer, dispose } = runtime;
  let service;
  try {
    check(channel.provider === target);
    service = await startServer({ channel, token, port });
    channel.startReconciliation();
  } catch (error) {
    dispose?.();
    if (service) await service.close(); else await channel.close();
    throw error;
  }
  let closing;
  return {
    url: service.url,
    close() {
      if (!closing) {
        dispose?.();
        closing = service.close();
      }
      return closing;
    }
  };
}

export async function runDedicated(provider) {
  try {
    const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const service = await startDedicated(provider, config);
    console.log(JSON.stringify({ provider, version: dedicatedProvider(provider).advertisement.implementationVersion, url: service.url }));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void service.close(); });
  } catch {
    console.error('channel_start_failed');
    process.exitCode = 1;
  }
}
