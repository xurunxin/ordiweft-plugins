// The dedicated journal already holds the exclusive process lock. A credential
// is immutable once installed. A different identity gets its own instance,
// journal and grants. A restart cannot silently repoint a stored credential.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const valid = key => typeof key === 'string' && /^[!-~]{16,4096}$/.test(key);

export async function installCredentials(channel, root, defaults, build) {
  const keys = Object.create(null);
  const filename = purpose => path.join(root, 'api-' + purpose + '.key');
  for (const [purpose, initial] of Object.entries(defaults)) {
    let key = initial || '';
    const file = filename(purpose);
    try {
      const st = await fs.lstat(file);
      if (!st.isFile() || st.nlink !== 1 || st.size > 4096 || (process.platform !== 'win32' && (st.mode & 0o077))) {
        throw Error('unsafe_api_credential');
      }
      const stored = await fs.readFile(file, 'utf8');
      if (!valid(stored) || (key && key !== stored)) throw Error('api_credential_conflict');
      key = stored;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    keys[purpose] = key;
  }
  channel.drivers.api = build(keys);
  let saving = false;
  channel.configureAPI = async (purpose, key) => {
    if (saving || !Object.hasOwn(keys, purpose) || !valid(key)) return;
    const current = keys[purpose];
    if (current) return current === key ? channel.drivers.api.accountConnections.find(c => c.purpose === purpose) : undefined;
    const next = build({ ...keys, [purpose]: key });
    const connection = next.accountConnections.find(c => c.purpose === purpose);
    if (!connection) return;
    // Restoring a lost file must not bind an unrelated account to old work.
    for (const record of channel.records.values()) {
      if (record.grant?.startsWith(purpose + ':') && record.grant !== purpose + ':' + connection.id) return;
    }
    saving = true;
    const file = filename(purpose);
    const staged = file + '.' + randomUUID();
    try {
      const handle = await fs.open(staged, 'wx', 0o600);
      try { await handle.writeFile(key); await handle.sync(); } finally { await handle.close(); }
      // Publish only complete bytes, never replace an existing file.
      await fs.link(staged, file);
      await fs.unlink(staged);
      keys[purpose] = key;
      channel.drivers.api = next;
      return connection;
    } finally {
      await fs.unlink(staged).catch(() => {});
      saving = false;
    }
  };
}

export async function serveCredential(req, send, channel) {
  if (req.url !== '/v1/api-credential') return false;
  if (!channel.configureAPI || req.method !== 'PUT' || channel.provider?.route !== 'api') {
    send(404, { errorCode: 'credential_unsupported' });
    return true;
  }
  let size = 0;
  const body = [];
  try {
    for await (const chunk of req) {
      if ((size += chunk.length) > 8192) throw Error();
      body.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(body).toString('utf8'));
    if (typeof value?.purpose !== 'string' || Object.keys(value).some(k => !['purpose','apiKey'].includes(k))) throw Error();
    const result = await channel.configureAPI(value.purpose, value.apiKey);
    if (result) send(200, { purpose: result.purpose, id: result.id });
    else send(409, { errorCode: 'credential_conflict' });
  } catch { send(503, { errorCode: 'credential_unconfirmed' }); }
  return true;
}
