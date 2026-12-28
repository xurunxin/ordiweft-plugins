// This is a private child entry point. There is no command, module or
// executable selection protocol on the public control socket.
import { lstat, readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';

async function minimax({ root, options, concurrency }) {
  const { Channel } = await import('../../channels/minimax-channel/channel.mjs');
  const { officialDriver, subscriptionDriver } = await import('../../channels/minimax-channel/drivers.mjs');
  const { resolveSubscriptionIdentity } = await import('../../channels/minimax-channel/subscription-identity.mjs');
  const { SubscriptionTokenKeeper } = await import('../../channels/minimax-channel/subscription-token.mjs');
  const { subscriptionAccountID } = await import('../../channels/minimax-channel/token.mjs');
  const { ChannelError } = await import('../../channels/minimax-channel/contract.mjs');
  const { startServer } = await import('../../channels/minimax-channel/server.mjs');
  const { tokenFile, userID, groupID, clientVersion, ratePlan } = options;
  let token = '';
  try {
    const metadata = await lstat(tokenFile);
    if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > 8192) throw Error('unsafe_credential');
    token = (await readFile(tokenFile, 'utf8')).trim();
    if (!token) throw Error('empty_credential');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const drivers = { api: officialDriver({ imageAudioKey: '', videoKey: '' }) };
  const connect = async credential => {
    if (subscriptionAccountID(credential) !== userID) throw new ChannelError('subscription_account_changed');
    const identity = await resolveSubscriptionIdentity({ root, token: credential, userID, groupID });
    drivers.subscription = subscriptionDriver({ token: credential, userID, groupID, clientVersion, ratePlan, identity });
    return identity;
  };
  if (token) await connect(token);
  else drivers.subscription = { setSubscriptionCredential() {} };
  const channel = await Channel.open({ root, drivers, subscriptionConcurrency: concurrency });
  // Check the same account on first enrollment, renewal, online update and
  // manual file replacement. No bearer gets authority from a claimed ID alone.
  const credentialTarget = {
    get balanceConnection() { return drivers.subscription.balanceConnection; },
    setSubscriptionCredential(next) {
      if (subscriptionAccountID(next) !== userID) throw new ChannelError('subscription_account_changed');
      drivers.subscription.setSubscriptionCredential(next);
    }
  };
  const keeper = new SubscriptionTokenKeeper({ driver: credentialTarget, tokenFile, token, appVersion: clientVersion });
  let updating = false;
  channel.subscriptionCredentialUpdater = async next => {
    if (updating) throw new ChannelError('subscription_credential_unverified');
    updating = true;
    try {
      // The channel's credential updater verifies expiry and the provider's
      // read-only balance response before writing the first credential.
      if (typeof next !== 'string' || subscriptionAccountID(next.trim()) !== userID) {
        throw new ChannelError('subscription_account_changed');
      }
      const result = await keeper.update(next);
      if (!token) {
        result.connectionId = await connect(keeper.token);
        token = keeper.token;
      }
      return result;
    } finally { updating = false; }
  };
  if (token) keeper.start();
  return { channel, startServer, dispose: () => keeper.dispose() };
}

async function jimeng({ root, options, concurrency }) {
  const { Channel, ChannelError } = await import('../../channels/ark-jimeng-channel/channel.mjs');
  const { arkDriver, cliDriver, openCLI } = await import('../../channels/ark-jimeng-channel/drivers.mjs');
  const { JimengLogin } = await import('../../channels/ark-jimeng-channel/cli-login.mjs');
  const { CLIResources } = await import('../../channels/ark-jimeng-channel/cli-resources.mjs');
  const { startServer } = await import('../../channels/ark-jimeng-channel/server.mjs');
  const cli = { ...options, stateRoot: root };
  const drivers = { api: arkDriver('', []), cli: { supports() { throw new ChannelError('cli_account_unavailable'); } } };
  const channel = await Channel.open({ root, drivers, cliConcurrency: concurrency });
  let attempt, closed = false;
  async function connect() {
    if (closed) return false;
    if (!attempt) attempt = cliDriver(cli).then(driver => {
      if (closed) return false;
      drivers.cli = driver;
      channel.cliResources = new CLIResources(root, driver);
      clearInterval(timer);
      return true;
    }).finally(() => { attempt = undefined; });
    return attempt;
  }
  const login = new JimengLogin({ command: openCLI(cli).command, reconnect: connect });
  channel.subscriptionLogin = login;
  const retry = () => { void connect().catch(() => {}); };
  const timer = setInterval(retry, 60_000).unref();
  retry();
  return { channel, startServer, dispose() { closed = true; clearInterval(timer); login.close(); } };
}

let service, runtime, identity, inFlight = 0, closing = false;
function idle() {
  const c = runtime.channel;
  // Includes "prepared" records that have no route yet and are consequently
  // absent from subscription slots. Never terminate on a released unknown.
  return !inFlight && !c.pending.size && !c.preparing?.size && !c.admitting?.size &&
    !c.observing.size && [...c.records.values()].every(r => ['done', 'failed', 'rejected'].includes(r.state));
}

async function open(options) {
  runtime = await (options.channel === 'jimeng' ? jimeng(options) : minimax(options));
  const { channel, startServer } = runtime;
  const auth = Buffer.from('Bearer ' + options.token);
  service = await startServer({ channel, token: options.token, port: options.port });
  // startServer resolves on 'listening', before the first request callback.
  // Use the original handler for negotiation, journals, grants and login.
  const { server } = service;
  const [handle] = server.listeners('request');
  if (!handle || server.listenerCount('request') !== 1) throw Error('unsupported_channel_server');
  server.off('request', handle);
  server.on('request', async (req, res) => {
    const deny = (status, errorCode) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ errorCode }));
    };
    const received = Buffer.from(req.headers.authorization ?? '');
    if (received.length !== auth.length || !timingSafeEqual(received, auth)) return deny(401, 'unauthorized');
    if (closing) return deny(503, 'channel_unavailable');
    const administrative = ['/v1/subscription-login', '/v1/subscription-credential', '/v1/settings'].includes(req.url)
      || /^\/v1\/slots\/[A-Za-z0-9_-]+\/release$/.test(req.url);
    if (req.method !== 'GET' && !administrative) {
      if (!identity || channel.subscriptionConnection()?.id !== identity) return deny(409, 'subscription_connection_changed');
      if (req.headers['x-ordiweft-subscription-connection'] !== identity || req.headers['x-ordiweft-api-connection'] !== undefined) {
        return deny(409, 'subscription_connection_changed');
      }
    }
    inFlight++;
    try { await handle(req, res); } finally { inFlight--; }
  });
  channel.startReconciliation();
}

async function shutdown() {
  if (closing) return;
  closing = true;
  runtime?.dispose();
  await service?.close();
  if (process.connected) process.disconnect();
}
if (!process.send) throw Error('private_worker');
for (const event of ['disconnect', 'SIGINT', 'SIGTERM']) process.once(event, () => { void shutdown(); });
process.on('message', async ({ command, options, grant, nonce }) => {
  if (command === 'open') {
    await open(options);
    if (closing) { runtime.dispose(); await service.close(); return; }
  } else if (command === 'gate') {
    identity = grant;
  } else if (command === 'stop') {
    if (identity || !idle()) return process.send({ nonce, busy: true });
    await shutdown();
    return;
  } else return;
  if (process.connected) process.send({ nonce });
});
