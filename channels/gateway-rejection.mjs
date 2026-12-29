// Gateway reselection is a narrower contract than ordinary diagnostics.
// No caller-supplied code, exception string or reconstructed old receipt
// may become an authorization to send a second, potentially paid request.
import { createHash } from 'node:crypto';
import { ambiguousRefusal } from './dedicated.mjs';

const decisions = new WeakMap();
const rules = new Map([
  ['jimeng', { cli_capacity: 'capacity', cli_credits: 'balance' }],
  ['volcengine-ark', { api_capacity: 'capacity', ark_payment_required: 'balance' }],
  ['minimax-design', { subscription_capacity: 'capacity', subscription_credits: 'balance',
    insufficient_balance: 'balance', concurrency_limit: 'capacity' }],
  ['minimax-api', { api_capacity: 'capacity', api_rate_capacity: 'capacity',
    official_insufficient_balance: 'balance', official_concurrency_limited: 'capacity', official_rate_limited: 'capacity' }]
]);
const local = new Set(['cli_capacity', 'cli_credits', 'api_capacity', 'api_rate_capacity',
  'subscription_capacity', 'subscription_credits']);
const digest = value => createHash('sha256').update(value).digest('hex');

// Only called where the channel itself makes a pre-dispatch decision.
export function localQuota(error) {
  decisions.set(error, { stage: 'preflight', code: error.code });
  return error;
}

// Drivers call this only after validating an explicit refusal, before any
// other effect or retry. Do not serialize this marker into a supplier reply.
export function checkedRefusal(provider, result) {
  decisions.set(result, { provider, stage: result.errorCode === 'api_rate_capacity' ? 'preflight' : 'provider',
    code: result.errorCode });
  return result;
}

// Parsing alone silently drops duplicate keys (including escaped aliases).
// For small, flat refusal envelopes compare the original member count with
// the decoded object. Large documents and deeper shapes cannot establish a refusal.
export function unambiguousDocument(text, data, headers) {
  if (text.length > 16384 || !data || typeof data !== 'object' || Array.isArray(data)) return false;
  // A proxy may return a quota error alongside an accepted operation or
  // billing receipt. Fetch joins duplicate request IDs with a comma.
  for (const name of headers?.keys() ?? []) {
    // Proxies add prefixes and translate separators. Only the canonical
    // request ID is compared with the IDs in the provider document.
    const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (compact.endsWith('requestid') && (name !== 'x-request-id' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(headers.get(name)))) return false;
    if (/(?:location|operation|generation|submission|transaction|receipt|usage|charge|cost|credit|billing|billed|billable|payment|debit)/.test(compact) ||
        /(?:task|job|run|thread)(?:id|status|token|url|uuid|key|state|number)$/.test(compact)) return false;
  }
  return uniqueMembers(text, data, 1);
}

// Quota snapshots can also contain arrays of per-model rows. An overwritten
// balance, usage or limit is no safer than a duplicate on the POST itself.
export function uniqueMembers(text, data, depth) {
  let fields = 0;
  function visit(value, remaining) {
    if (!value || typeof value !== 'object') return true;
    if (remaining < 0) return false;
    if (!Array.isArray(value)) fields += Object.keys(value).length;
    return Object.values(value).every(item => visit(item, remaining - 1));
  }
  if (!visit(data, depth)) return false;
  let count = 0;
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|:/g)) if (token[0] === ':') count++;
  return fields === count;
}

function proof(channel, record, stage, code) {
  const provider = channel.provider;
  if (!provider || provider.id !== record.provider || provider.route !== record.route ||
      !record.grant || !record.reselectionEligible || record.autoApiFallback || record.finalNode ||
      record.metadata || record.media || record.draft || record.originalObservation ||
      !Object.hasOwn(rules.get(provider.id), code) || stage !== (local.has(code) ? 'preflight' : 'provider')) return;
  return { version: 1, provider: provider.id, stage, reason: rules.get(provider.id)[code],
    grantDigest: digest(record.grant) };
}

// Called only when a terminal rejection is about to be durably appended.
// Keep the proof in that same write. Never synthesize it during recovery.
export function rejectionEvidence(channel, record, decision) {
  if (!channel.provider) return {};
  const checked = decisions.get(decision);
  if (!checked || checked.provider && checked.provider !== channel.provider.id) return {};
  if (checked.provider) {
    if (record.state !== 'dispatching' || record.submission !== 'unknown' || !record.account ||
        decision.submission !== 'not_submitted' || decision.errorCode !== checked.code ||
        !decision.receipt || decision.priorEffect || decision.observation || decision.audio) return {};
  } else if (record.state !== 'prepared' || record.submission !== 'not_submitted' ||
      decision.code !== checked.code || record.receipt) return {};
  const gatewayRejection = proof(channel, record, checked.stage, checked.code);
  return gatewayRejection ? { gatewayRejection } : {};
}

export function rejectionView(channel, record) {
  const saved = record.gatewayRejection;
  if (!saved || record.state !== 'rejected' || record.submission !== 'not_submitted') return;
  if (saved.stage === 'provider' || record.errorCode === 'api_rate_capacity') {
    if (!record.account || ambiguousRefusal(record.receipt) || record.receipt.preparedLyrics ||
        record.receipt.initialRateLimit) return;
  } else if (record.receipt) return;
  const expected = proof(channel, record, saved.stage, record.errorCode);
  if (!expected || Object.keys(saved).length !== Object.keys(expected).length ||
      !Object.entries(expected).every(([k, v]) => saved[k] === v)) return;
  const { id, state, route, submission, errorCode } = record;
  return { id, state, route, submission, errorCode, media: [], gatewayRejection: expected };
}

export function eligibleIntent(request) {
  return !request.sourceJob && !request.regeneration && !request.originalDraft && !request.finalNode &&
    !request.voices?.length && !request.parameters?.regeneration_draft && !request.parameters?.draft;
}
