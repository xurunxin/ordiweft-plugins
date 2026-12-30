import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Controller } from './controller.mjs';
import { configuration } from './runtime.mjs';

export async function start(config, token) {
  const settings = configuration(config, token);
  const manager = new Controller(settings);
  const auth = Buffer.from('Bearer ' + token);
  let ready = false;
  const server = http.createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const fail = (status, error) => send(status, { ok: false, error });
    const received = Buffer.from(req.headers.authorization ?? '');
    if (received.length !== auth.length || !timingSafeEqual(received, auth)) return fail(401, 'unauthorized');
    if (!ready) return fail(503, 'instance_unavailable');
    if (req.method !== 'POST' || req.url !== '/v1/instances' ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return fail(400, 'invalid_request');
    }
    let input;
    try {
      const parts = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 4096) return fail(400, 'invalid_request');
        parts.push(chunk);
      }
      input = JSON.parse(Buffer.concat(parts));
    } catch { return fail(400, 'invalid_request'); }
    try {
      const { status, body } = await manager.dispatch(input);
      send(status, body);
    } catch { fail(503, 'instance_unavailable'); }
  });
  let timer, closing = false, recovery;
  function schedule() {
    if (!closing) timer = setTimeout(() => {
      recovery = manager.recover().catch(() => console.error('instance_recovery_failed')).finally(schedule);
    }, 30_000).unref();
  }
  async function close() {
    if (closing) return;
    closing = true;
    ready = false;
    clearTimeout(timer);
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await recovery;
    await manager.close();
  }
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(settings.port, '127.0.0.1', resolve);
    });
    await manager.recover();
    ready = true;
    schedule();
    return { close };
  } catch (e) { await close(); throw e; }
}

if (import.meta.main) {
  try {
    const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const service = await start(config, process.env.ORDIWEFT_GATEWAY_MANAGER_TOKEN);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void service.close(); });
    console.log('channel_manager_ready');
  } catch {
    console.error('channel_manager_start_failed');
    process.exitCode = 1;
  }
}
