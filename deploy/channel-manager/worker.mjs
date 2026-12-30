// This is a private child entry point. There is no command, module or
// executable selection protocol on the public control socket.
import { timingSafeEqual } from 'node:crypto';

let service, runtime, identity, inFlight = 0, closing = false;
function idle() {
  const c = runtime.channel;
  // Includes "prepared" records that have no route yet and are consequently
  // absent from subscription slots. Never terminate on a released unknown.
  return !inFlight && !c.pending.size && !c.preparing?.size && !c.admitting?.size &&
    !c.observing.size && [...c.records.values()].every(r => ['done', 'failed', 'rejected'].includes(r.state));
}

async function open(options) {
  const module = options.channel === 'jimeng' ? await import('../../channels/jimeng-channel/runtime.mjs') :
    await import('../../channels/minimax-design-channel/runtime.mjs');
  runtime = await module.openSubscription(options);
  const { channel, startServer } = runtime;
  channel.compatibilityOnly = options.compatibilityOnly === true;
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
