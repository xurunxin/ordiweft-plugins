// The host/runtime supplies exchange. This module grants no network or task
// authority and never invents a replacement ID after an uncertain response.
export const version = 1;
export const sdkVersion = '0.1.15';
export const sdkCapabilities = Object.freeze([Object.freeze({id:'invocation.negotiate',version:1})]);
export const maxControlBytes = 128 * 1024;
const services = { runtime:['negotiate'], streams: ['open', 'next', 'close'], connections: ['request'], assets: ['describe', 'read', 'decode', 'release'], transfers: ['upload', 'download'], jobs: ['context', 'checkpoint', 'query', 'progress', 'wait'], outputs: ['begin', 'write', 'stage', 'stage-buffer'], diagnostics: ['report'], usage: ['report'], media: ['inspect', 'derive'], state: ['get', 'compareAndSet'], catalog: ['list', 'search'] };
const opaque = /^[A-Za-z0-9_-]{1,128}$/;
const code = /^[a-z][a-z0-9_]{0,63}$/;
const validCode = v => typeof v === 'string' && code.test(v);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const json = value => {
    const text = JSON.stringify(value);
    if (typeof text !== 'string' || Buffer.byteLength(text) > maxControlBytes)
        throw new TypeError('plugin_contract_invalid');
    return JSON.parse(text);
};
const fail = () => { throw new TypeError('plugin_contract_invalid'); };
const failure = v => object(v) && validCode(v.code) && ['prepare', 'submit', 'observe', 'output', 'adopt'].includes(v.stage) && ['not_sent', 'sent', 'unknown'].includes(v.submission) && (v.requestId === undefined || typeof v.requestId === 'string' && Buffer.byteLength(v.requestId) <= 256 && !/[\0\r\n]/.test(v.requestId)) && Object.keys(v).every(k => ['code', 'stage', 'submission', 'requestId'].includes(k));
export class HostError extends Error {
    constructor(value) {
        if (!failure(value))
            fail();
        super('plugin_host_' + value.code);
        this.name = 'HostError';
        this.failure = Object.freeze({ ...value });
    }
}
export function createClient(exchange) {
    if (typeof exchange !== 'function')
        fail();
    async function call(id, service, operation, input, { signal } = {}) {
        if (typeof id !== 'string' || !opaque.test(id) || typeof service !== 'string' || !Object.hasOwn(services, service) || !services[service].includes(operation) || !object(input))
            fail();
        signal?.throwIfAborted();
        const request = json({ version, id, service, operation, input });
        const raw = await exchange(request, { signal });
        const reply = json(raw);
        if (!object(reply) || reply.version !== version || reply.id !== id || Object.keys(reply).some(k => !['version', 'id', 'result', 'error'].includes(k)))
            fail();
        if ('error' in reply) {
            if ('result' in reply || !failure(reply.error))
                fail();
            throw new HostError(reply.error);
        }
        if (!object(reply.result))
            fail();
        return reply.result;
    }
    return Object.freeze({ call,
        async reportUsage(id, meters, options) {
            if (!Array.isArray(meters) || meters.length === 0 || meters.length > 64)
                fail();
            for (const m of meters)
                if (!object(m) || !validCode(m.name) || !validCode(m.unit) || typeof m.quantity !== 'string' || Buffer.byteLength(m.quantity) > 80 || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(m.quantity) || !['provider_reported', 'estimated'].includes(m.source) || Object.keys(m).some(k => !['name', 'unit', 'quantity', 'source'].includes(k)))
                    fail();
            return call(id, 'usage', 'report', { meters }, options);
        },
        async reportDiagnostic(id, report, options) {
            if (!failure(report)) {
                fail();
            }
            return call(id, 'diagnostics', 'report', { failure: report }, options);
        },
    });
}
export async function readJobContext(host,id,options) {
    const value=await host.call(id,'jobs','context',{},options);
    if(!object(value)||typeof value.jobReference!=='string'||!opaque.test(value.jobReference)||Object.keys(value).length!==1) fail();
    return Object.freeze({jobReference:value.jobReference});
}

const filePrefix = value => typeof value === 'string' && value.length <= 90 && opaque.test(value);

// Each pull acknowledges the preceding original chunk. Yielding pauses the
// host reader; a lost frame is terminal and never opens a replacement stream.
export async function* readConnectionStream(host, id, operation, options = {}) {
    const opened = await host.call(id, 'streams', 'open', { operation }, options);
    if (opened.streamId !== id) fail();
    const { createHash } = await import('node:crypto');
    const callId = suffix => 'stream_' + createHash('sha256').update(id + ':' + suffix).digest('hex');
    let status;
    let ended = false;
    let uncertain = false;
    try {
        for (let sequence = 0; !ended; sequence++) {
            const reply = await host.call(callId('next:' + sequence), 'streams', 'next', { streamId: id, sequence }, options);
            const frame = reply.frame;
            if (!Number.isInteger(reply.status) || reply.status < 100 || reply.status > 599 || status !== undefined && reply.status !== status || !object(frame) || frame.version !== version || frame.streamId !== id || frame.sequence !== sequence || !['chunk', 'end'].includes(frame.kind) || Object.keys(frame).some(k => !['version', 'streamId', 'sequence', 'kind', 'data'].includes(k))) fail();
            status = reply.status;
            if (frame.kind === 'end') {
                if (frame.data !== undefined) fail();
                ended = true;
            } else {
                if (typeof frame.data !== 'string' || frame.data.length > 87384) fail();
                const data = Buffer.from(frame.data, 'base64');
                if (!data.length || data.length > 65536 || data.toString('base64') !== frame.data) fail();
                yield Object.freeze({ status, data: Uint8Array.from(data) });
            }
        }
    } catch (error) {
        uncertain = true;
        throw error;
    } finally {
        // An uncertain pipe is already terminal. Runtime cleanup owns it;
        // another RPC would obscure the original lost observation.
        if (!uncertain) await host.call(callId('close'), 'streams', 'close', { streamId: id }, options);
    }
}
const fileLimit = value => Number.isSafeInteger(value) && value > 0 && value <= 64 * 1024 * 1024;
const sourceLimit = value => Number.isSafeInteger(value) && value > 0 && value <= 96 * 1024 * 1024;

// These helpers use stable local block IDs derived from the caller's original
// prefix. Errors propagate immediately; no retry, reconnect or network is added.
export async function readAsset(host, prefix, asset, maxBytes, options = {}) {
    if (!host || typeof host.call !== 'function' || !filePrefix(prefix) || !validHandle(asset) || !sourceLimit(maxBytes) || asset.bytes > maxBytes)
        fail();
    const original = Object.freeze({ ...asset });
    options.signal?.throwIfAborted();
    const chunks = [];
    let offset = 0;
    while (offset < original.bytes) {
        const result = await host.call(prefix + '_read_' + offset, 'assets', 'read', { id: original.id, offset, limit: Math.min(65536, original.bytes - offset) }, options);
        if (!object(result) || typeof result.data !== 'string' || result.data.length > 87384)
            fail();
        const chunk = Buffer.from(result.data, 'base64');
        if (chunk.length < 1 || chunk.length > 65536 || chunk.toString('base64') !== result.data || result.nextOffset !== offset + chunk.length || result.nextOffset > original.bytes || result.eof !== (result.nextOffset === original.bytes))
            fail();
        chunks.push(chunk);
        offset = result.nextOffset;
    }
    const data = Buffer.concat(chunks, original.bytes);
    const { createHash } = await import('node:crypto');
    options.signal?.throwIfAborted();
    if (createHash('sha256').update(data).digest('hex') !== original.sha256)
        fail();
    return data;
}

export async function stageOutput(host, prefix, data, maxBytes, options = {}) {
    return stageOutputUsing(host, prefix, data, maxBytes, options, 'stage');
}
export async function stageOutputAndReleaseBuffer(host, prefix, data, maxBytes, options = {}) {
    return stageOutputUsing(host, prefix, data, maxBytes, options, 'stage-buffer');
}
async function stageOutputUsing(host, prefix, data, maxBytes, options, operation) {
    if (!host || typeof host.call !== 'function' || !filePrefix(prefix) || !(data instanceof Uint8Array) || !fileLimit(maxBytes) || data.byteLength < 1 || data.byteLength > maxBytes)
        fail();
    const frozen = Buffer.from(data);
    const { createHash } = await import('node:crypto');
    options.signal?.throwIfAborted();
    const sha256 = createHash('sha256').update(frozen).digest('hex');
    const buffer = await host.call(prefix + '_begin', 'outputs', 'begin', { bytes: frozen.length, sha256 }, options);
    if (!object(buffer) || typeof buffer.id !== 'string' || !opaque.test(buffer.id) || buffer.bytes !== frozen.length || buffer.sha256 !== sha256 || !Number.isSafeInteger(buffer.nextOffset) || buffer.nextOffset < 0 || buffer.nextOffset > frozen.length)
        fail();
    for (let offset = buffer.nextOffset; offset < frozen.length;) {
        const chunk = frozen.subarray(offset, offset + 65536);
        const result = await host.call(prefix + '_write_' + offset, 'outputs', 'write', { id: buffer.id, offset, data: chunk.toString('base64') }, options);
        const end = offset + chunk.length;
        if (!object(result) || result.nextOffset !== end || result.eof !== (end === frozen.length))
            fail();
        offset = end;
    }
    const result = await host.call(prefix + '_stage', 'outputs', operation, { id: buffer.id }, options);
    if (!object(result) || !validHandle(result.output) || result.output.bytes !== frozen.length || result.output.sha256 !== sha256)
        fail();
    return Object.freeze({ ...result.output });
}
// The runtime supplies these private streams. No socket, URL, key or reconnect
// policy is created here. A caller must serialize operations on this channel.
export function createStreamClient(readable, writable) {
    if (typeof readable?.[Symbol.asyncIterator] !== 'function')
        fail();
    return streamClient(readable, writable, readable[Symbol.asyncIterator]());
}
async function readFrame(iterator) {
    let bytes = Buffer.alloc(0);
    for (;;) {
        const { value, done } = await iterator.next();
        if (done) {
            throw new Error('plugin_channel_response_lost');
        }
        const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
        if (bytes.length + chunk.length > maxControlBytes + 1) {
            fail();
        }
        bytes = Buffer.concat([bytes, chunk]);
        const newline = bytes.indexOf(10);
        if (newline < 0) {
            continue;
        }
        if (newline !== bytes.length - 1 || newline > maxControlBytes) {
            fail();
        }
        return JSON.parse(bytes.subarray(0, newline).toString('utf8'));
    }
}
function streamClient(readable, writable, iterator) {
    if (typeof readable?.[Symbol.asyncIterator] !== 'function' || typeof readable.destroy !== 'function' || typeof writable?.write !== 'function' || typeof writable.destroy !== 'function')
        fail();
    let busy = false, terminal;
    const close = (reason = new Error('plugin_channel_closed')) => {
        terminal ??= reason;
        readable.destroy();
        writable.destroy();
    };
    readable.on('error', close);
    writable.on('error', close);
    const client = createClient(async (request, { signal }) => {
        if (terminal)
            throw terminal;
        if (busy)
            throw new Error('plugin_channel_busy');
        busy = true;
        const abort = () => close(signal.reason ?? new Error('plugin_channel_aborted'));
        signal?.addEventListener('abort', abort, { once: true });
        try {
            signal?.throwIfAborted();
            const body = Buffer.from(JSON.stringify(request) + '\n');
            await new Promise((resolve, reject) => writable.write(body, error => error ? reject(error) : resolve()));
            return await readFrame(iterator);
        }
        catch (error) {
            close(error);
            throw terminal;
        }
        finally {
            busy = false;
            signal?.removeEventListener('abort', abort);
        }
    });
    const protect = fn => async (...args) => {
        try {
            return await fn(...args);
        }
        catch (error) {
            if (error instanceof HostError) {
                throw error;
            }
            close(error);
            throw terminal;
        }
    };
    return Object.freeze({ call: protect(client.call), reportUsage: protect(client.reportUsage), reportDiagnostic: protect(client.reportDiagnostic), close });
}
const validHandle = value => object(value) && typeof value.id === 'string' && opaque.test(value.id) && typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256) && Number.isSafeInteger(value.bytes) && value.bytes >= 0 && value.bytes <= 512 * 1024 * 1024 && typeof value.mime === 'string' && value.mime.length <= 128 && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(value.mime) && Object.keys(value).every(key => ['id', 'sha256', 'bytes', 'mime'].includes(key));
// Reads the runtime's fixed start frame. Credentials and raw input bytes never
// appear in this mode; input handles are consumed through the original host.
export function openTask(readable, writable, options = {}) {
    return openInvocation(readable, writable, options, start => {
        if (!object(start) || start.hostProtocol !== 1 || ![1, 2].includes(start.apiVersion) || !object(start.generation) || Object.keys(start).some(key => !['hostProtocol', 'apiVersion', 'generation', 'inputs','compatibility'].includes(key)) || !Array.isArray(start.inputs) || start.inputs.length > 80)
            fail();
        for (const input of start.inputs) {
            if (!object(input) || !['image', 'video', 'audio', 'voice'].includes(input.kind) || typeof input.role !== 'string' || Buffer.byteLength(input.role) > 128 || /[\0\r\n]/.test(input.role) || !validHandle(input.asset) || Object.keys(input).some(key => !['kind', 'role', 'asset'].includes(key)))
                fail();
        }
        return {generation:start.generation,inputs:start.inputs};
    }, (outputs,metadata) => {
        if (!validOutputs(outputs) || metadata !== undefined && (!object(metadata) || Buffer.byteLength(JSON.stringify(metadata)) > 65536))
            fail();
        return {hostProtocol:1,kind:'complete',outputs,...(metadata===undefined?{}:{metadata})};
    });
}

const validOutputs = outputs => Array.isArray(outputs) && outputs.length <= 100 && new Set(outputs).size === outputs.length && outputs.every(id => typeof id === 'string' && opaque.test(id));

export function openAction(readable,writable,options={}) {
    return openInvocation(readable,writable,options,start => {
        if (!object(start) || start.hostProtocol !== 1 || start.kind !== 'invoke' || typeof start.portId !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(start.portId) || !['processor','worker'].includes(start.portKind) || !object(start.arguments) || Buffer.byteLength(JSON.stringify(start.arguments)) > 65536 || !Array.isArray(start.inputs) || start.inputs.length > 80 || Object.keys(start).some(key=>!['hostProtocol','kind','portId','portKind','arguments','inputs','compatibility'].includes(key)))
            fail();
        let bytes=0;
        for(const input of start.inputs) {
            if(!object(input)||!['image','video','audio','voice','script','document','file','text','json'].includes(input.kind)||typeof input.role!=='string'||Buffer.byteLength(input.role)>128||/[\0\r\n]/.test(input.role)||!validHandle(input.asset)||Object.keys(input).some(key=>!['kind','role','asset'].includes(key)))
                fail();
            bytes+=input.asset.bytes;
            if(bytes>256*1024*1024)fail();
        }
        return {portId:start.portId,portKind:start.portKind,arguments:start.arguments,inputs:start.inputs};
    },(outputs,value)=>{
        if(!validOutputs(outputs)||!object(value)||Buffer.byteLength(JSON.stringify(value))>65536)fail();
        return {hostProtocol:1,kind:'action-complete',outputs,value};
    });
}

const capabilitiesValid=items=>Array.isArray(items)&&items.length>0&&items.length<=32&&items.every(c=>object(c)&&typeof c.id==='string'&&/^[a-z][a-z0-9.-]{0,95}$/.test(c.id)&&Number.isSafeInteger(c.version)&&c.version>0&&c.version<=65535&&Object.keys(c).length===2)&&new Set(items.map(c=>c.id+':'+c.version)).size===items.length;
const containsCapabilities=(available,required)=>required.every(r=>available.some(c=>c.id===r.id&&c.version===r.version));
function versionAtLeast(value,minimum){
    const parse=v=>typeof v==='string'&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(v)?v.split('.').map(Number):null;
    const a=parse(value),b=parse(minimum);if(!a||!b||[...a,...b].some(n=>n>1000000))return false;
    for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];return true;
}
async function negotiateHost(host,offer){
    const r=offer?.required;
    const keys=(v,allowed)=>object(v)&&Object.keys(v).every(k=>allowed.includes(k));
    const channel=r?.channel;
    if(!keys(offer,['version','profile','host','required'])||offer.version!==1||typeof offer.profile!=='string'||!/^[a-f0-9]{64}$/.test(offer.profile)||!capabilitiesValid(offer.host)||!keys(r,['version','host','sdk','channel'])||r.version!==1||!capabilitiesValid(r.host)||!containsCapabilities(offer.host,r.host)||!keys(r.sdk,['minimumVersion','capabilities'])||!versionAtLeast(r.sdk.minimumVersion,'0.1.15')||!versionAtLeast(sdkVersion,r.sdk.minimumVersion)||!capabilitiesValid(r.sdk.capabilities)||!containsCapabilities(sdkCapabilities,r.sdk.capabilities)||!containsCapabilities(r.host,[{id:'runtime.negotiation',version:1}])||!containsCapabilities(r.sdk.capabilities,sdkCapabilities)||(channel!==undefined&&(!keys(channel,['version','minimumVersion','capabilities'])||channel.version!==1||!versionAtLeast(channel.minimumVersion,'0.0.0')||!capabilitiesValid(channel.capabilities)||!containsCapabilities(r.host,[{id:'channel.negotiation',version:1}]))))throw Error('plugin_capability_incompatible');
    const reply=await host.call('sdk-negotiation','runtime','negotiate',{profile:offer.profile,sdkVersion,capabilities:sdkCapabilities});
    if(reply.version!==1||reply.profile!==offer.profile||Object.keys(reply).length!==2)throw Error('plugin_capability_incompatible');
    return Object.freeze({profile:offer.profile,sdkVersion});
}
async function openInvocation(readable,writable,{signal,requires},project,completion) {
    if (typeof readable?.[Symbol.asyncIterator] !== 'function')
        fail();
    const iterator = readable[Symbol.asyncIterator]();
    const host = streamClient(readable, writable, iterator);
    const abort = () => host.close(signal.reason ?? new Error('plugin_channel_aborted'));
    signal?.addEventListener('abort', abort, { once: true });
    try {
        signal?.throwIfAborted();
        const start = await readFrame(iterator);
        const fields=project(start);
        if(requires!==undefined&&(!capabilitiesValid(requires)||!start.compatibility||!containsCapabilities(start.compatibility.host??[],requires)))throw Error('plugin_capability_incompatible');
        const compatibility=start.compatibility===undefined?undefined:await negotiateHost(host,start.compatibility);
        return Object.freeze({host,...fields,...(compatibility?{compatibility}:{}),
            async complete(...args) {
                try {
                    const frame = json(completion(...args));
                    await new Promise((resolve, reject) => writable.write(JSON.stringify(frame) + '\n', error => error ? reject(error) : resolve()));
                }
                finally {
                    signal?.removeEventListener('abort', abort);
                    host.close();
                }
            },
        });
    }
    catch (error) {
        signal?.removeEventListener('abort', abort);
        host.close();
        throw error;
    }
}
