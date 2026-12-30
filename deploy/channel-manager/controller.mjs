import { DatabaseSync } from 'node:sqlite';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { identifier, objectWith, launch, probe } from './runtime.mjs';

const fail = (status, error) => ({ status, body: { ok: false, error } });
const ok = fields => ({ status: 200, body: { ok: true, ...fields } });
const conflict = code => fail(409, code);
const unavailable = () => fail(503, 'instance_unavailable');
const view = ({ id, template, mode, state, origin, revision, updatedAt }) =>
  ({ id, template, mode, state, origin, revision, updatedAt });
const creates = action => action === 'create' || action === 'attach';

function validate(input) {
  if (!objectWith(input, ['action', 'id', 'template', 'operationId'])) return false;
  const { action, id, template, operationId } = input;
  const length = Object.keys(input).length;
  if (action === 'list') return length === 1;
  if (action === 'status') return length === 2 && identifier(id);
  if (action === 'getOperation') return length === 2 && identifier(operationId);
  if (!identifier(id) || !identifier(operationId)) return false;
  if (creates(action)) return length === 4 && identifier(template);
  return length === 3 && ['start', 'stop', 'restart', 'drain', 'detach', 'refresh'].includes(action);
}

// Administrative intents are durable before side effects. An interruption
// leaves a queryable unknown receipt, never a reason to retry a mutation.
export class Controller {
  constructor(config, runtime = { launch, probe }) {
    this.config = config;
    this.runtime = runtime;
    this.workers = new Map();
    this.serial = Promise.resolve();
    const file = path.join(config.stateRoot, 'instances.sqlite');
    const existing = lstatSync(file, { throwIfNoEntry: false });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) throw Error('unsafe_registry');
    this.db = new DatabaseSync(file);
    try {
      this.db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE; ' +
        'CREATE TABLE IF NOT EXISTS instances(id TEXT PRIMARY KEY, template TEXT UNIQUE, data TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, intent TEXT NOT NULL, result TEXT); COMMIT;');
    } catch (e) { this.db.close(); throw e; }
  }
  rows() {
    return this.db.prepare('SELECT data FROM instances ORDER BY id').all().map(r => JSON.parse(r.data));
  }
  row(id) {
    const data = this.db.prepare('SELECT data FROM instances WHERE id=?').get(id)?.data;
    return data && JSON.parse(data);
  }
  save(row, state) {
    row.state = state;
    row.updatedAt = Date.now();
    row.revision++;
    this.db.prepare('INSERT INTO instances VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data')
      .run(row.id, row.template, JSON.stringify(row));
  }
  receipt(id, intent) {
    const prior = this.db.prepare('SELECT intent,result FROM operations WHERE id=?').get(id);
    if (!prior) return undefined;
    if (intent && prior.intent !== intent) return conflict('operation_conflict');
    return prior.result ? JSON.parse(prior.result) : conflict('operation_unconfirmed');
  }
  enqueue(work) {
    const pending = this.serial.then(work);
    this.serial = pending.catch(() => {});
    return pending;
  }
  async dispatch(input) {
    if (!validate(input)) return fail(400, 'invalid_request');
    const { action, id, template, operationId } = input;
    if (action === 'list') return ok({ instances: this.rows().map(view) });
    if (action === 'status') {
      const row = this.row(id);
      return row ? ok({ instance: view(row) }) : fail(404, 'instance_not_found');
    }
    if (action === 'getOperation') return this.receipt(operationId) ?? fail(404, 'operation_not_found');
    const intent = JSON.stringify([action, id, template]);
    return this.enqueue(async () => {
      const prior = this.receipt(operationId, intent);
      if (prior) return prior;
      this.db.prepare('INSERT INTO operations VALUES (?,?,NULL)').run(operationId, intent);
      const result = await this.apply(input);
      if (result.body.ok) result.body.operationId = operationId;
      this.db.prepare('UPDATE operations SET result=? WHERE id=?').run(JSON.stringify(result), operationId);
      return result;
    });
  }
  async apply({ id, action, template }) {
    let row = this.row(id);
    if (creates(action)) {
      const spec = this.config.templates.get(template);
      if (!spec) return fail(404, 'template_not_found');
      if ((action === 'attach') !== (spec.mode === 'external')) return conflict('invalid_transition');
      if (row && !(action === 'attach' && row.template === template && row.state === 'detached')) {
        return conflict('instance_exists');
      }
      if (!row && this.rows().some(r => r.template === template || r.origin === spec.origin)) {
        return conflict('template_in_use');
      }
      row ??= { id, template, mode: spec.mode, binding: spec.binding, origin: spec.origin, revision: 0 };
      if (row.binding !== spec.binding) return conflict('template_changed');
      row.desired = 'running';
      this.save(row, 'unavailable');
    }
    if (!row) return fail(404, 'instance_not_found');
    const success = () => ok({ instance: view(row) });
    if (row.mode === 'external' && !['attach', 'detach', 'refresh'].includes(action)) return conflict('external_instance');
    if (row.desired === 'detached') return conflict('invalid_transition');
    if (action === 'detach') {
      if (row.mode !== 'external') return conflict('invalid_transition');
      row.desired = 'detached';
      this.save(row, 'detached');
      return success();
    }
    const spec = this.config.templates.get(row.template);
    if (row.binding !== spec?.binding) return conflict('template_changed');
    if (action === 'drain') {
      if (row.desired === 'stopped') return conflict('invalid_transition');
      row.desired = 'draining';
      this.save(row, 'draining');
      const worker = this.workers.get(id);
      if (!worker || worker.dead) return unavailable();
      try { await worker.gate(null); } catch { return unavailable(); }
      return success();
    }
    if (action === 'stop' || action === 'restart') {
      if (row.desired !== 'draining') return conflict('drain_required');
      const worker = this.workers.get(id);
      if (!worker || worker.dead) return unavailable();
      try {
        await worker.gate(null);
        if (!(await this.runtime.probe(spec)).idle || !(await worker.stop())) return conflict('instance_busy');
      } catch { return unavailable(); }
      this.workers.delete(id);
      row.desired = 'stopped';
      this.save(row, 'stopped');
      if (action === 'stop') return success();
    }
    if (action === 'start' || action === 'restart') {
      row.desired = 'running';
      this.save(row, 'unavailable');
    }
    await this.reconcile(row);
    return success();
  }
  async reconcile(row) {
    if (['stopped', 'detached'].includes(row.desired)) return;
    const spec = this.config.templates.get(row.template);
    let worker = this.workers.get(row.id);
    try {
      if (spec?.binding !== row.binding) throw Error('template_changed');
      if (row.mode === 'managed' && (!worker || worker.dead)) {
        worker = await this.runtime.launch(this.config.stateRoot, row.id, spec);
        this.workers.set(row.id, worker);
      }
      const { identity } = await this.runtime.probe(spec);
      // A second login to an already managed account must never manufacture
      // additional capacity. Keep the original binding, even while stopped.
      const duplicate = identity && row.mode === 'managed' && !row.identity &&
        this.rows().some(other => other.id !== row.id && other.mode === 'managed' && other.identity === identity);
      if (identity && !row.identity && !duplicate) row.identity = identity;
      const state = row.desired === 'draining' ? 'draining' : !identity ? 'awaiting_login' :
        duplicate || identity !== row.identity ? 'identity_changed' : 'ready';
      // Persist the first observed binding before allowing any tasks.
      if (state !== row.state || row.identity !== this.row(row.id).identity) this.save(row, state);
      await worker?.gate(state === 'ready' ? identity : null);
    } catch {
      if (worker && !worker.dead) await worker.gate(null).catch(() => {});
      if (row.state !== 'unavailable') this.save(row, 'unavailable');
    }
  }
  async recover() {
    for (const { id } of this.rows()) await this.enqueue(() => this.reconcile(this.row(id)));
  }
  async close() {
    await this.serial;
    await Promise.all([...this.workers.values()].map(worker => worker.close()));
    this.db.close();
  }
}
