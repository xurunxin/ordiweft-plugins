import { openTask, readAsset } from './host.mjs';
import { channelResult } from './response.mjs';
import { seedAudio15, validateInputs } from './preflight.mjs';
const task = await openTask(process.stdin, process.stdout, { requires: [{ id: 'runtime.negotiation', version: 1 }, { id: 'channel.negotiation', version: 1 }] });
const models = {
    "doubao-seedream-5-5-261028": "image.generate",
    "doubao-seedream-5-0-pro-260628": "image.generate",
    "doubao-seedream-5-0-flash-260915": "image.generate",
    "doubao-seedream-5-0-260128": "image.generate",
    "doubao-seedream-4-5-251128": "image.generate",
    "doubao-seedream-4-0-250828": "image.generate",
    "doubao-seedance-2-5-260628": "video.generate",
    "doubao-seedance-2-5-flash-261115": "video.generate",
    "doubao-seedance-2-0-260128": "video.generate",
    "doubao-seedance-2-0-fast-260128": "video.generate",
    "doubao-seedance-2-0-mini-260615": "video.generate",
    "seedance-2.5-final": "video.generate",
    "seed-audio-1.0": "music.generate",
    "doubao-seed-audio-1-5-261128": "music.generate"
};
if (task.generation.provider !== 'volcengine-ark' || task.generation.parameters?.channel !== 'api' ||
    !Object.hasOwn(models, task.generation.model) || models[task.generation.model] !== task.generation.capability)
    throw Error('Channel binding required');
const facts = [];
for (const [i, input] of task.inputs.entries())
    facts.push(await task.host.call('original-inspect-' + i, 'media', 'inspect', { id: input.asset.id }));
validateInputs(task.generation, task.inputs, facts);
const isAudio15 = task.generation.model === seedAudio15;
const parameters = task.generation.parameters;
const stems = isAudio15 && parameters?.input_mode === 'separate';
const submitted = await task.host.call('original-submit', 'connections', 'request', { operation: isAudio15 ? 'generate-audio15' : 'generate' });
if (submitted.status !== 202)
    throw Error('Original channel acceptance unconfirmed');
const original = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readAsset(task.host, 'original-submit-body', submitted.body, 65536)));
if (original.route != null && original.route !== 'api')
    throw Error('Original channel route changed');
if (typeof original.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(original.id))
    throw Error('Original channel identity missing');
await task.host.call('original-checkpoint', 'jobs', 'checkpoint', { metadata: { originalCall: 'original-submit' } });
const waited = await task.host.call('original-observation', 'jobs', 'wait', { name: 'result' });
if (waited.response.status !== 200)
    throw Error('Original channel observation unconfirmed');
const body = await readAsset(task.host, 'original-observation-body', waited.response.body, 1048576);
const expected = task.generation.capability === 'music.generate' ? 'audio' : task.generation.capability === 'video.generate' ? 'video' : 'image';
const result = channelResult(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)), original.id, expected, { stems, allowStored: !isAudio15, allowCLI: isAudio15 && parameters?.channel === 'cli' });
if (isAudio15 && parameters?.channel === 'cli' && result.route !== 'cli')
    throw Error('Original channel route changed');
const outputs = [];
for (let i = 0; i < result.media.length; i++) {
    if (result.media[i].kind !== expected)
        throw Error('Original media kind mismatch');
    let asset;
    if (result.media[i].stored === true) {
        const downloaded = await task.host.call('original-audio-download', 'connections', 'request', { operation: 'audio-result' });
        if (downloaded.status !== 200)
            throw Error('Original audio bytes unavailable');
        asset = downloaded.body;
    }
    else {
        const downloaded = await task.host.call('original-download-' + i, 'transfers', 'download', { name: 'media-' + i, callId: waited.receipt.callId });
        asset = downloaded.asset;
    }
    if (expected === 'audio' && !isAudio15 && asset.bytes >= 12) {
        const slice = await task.host.call('original-audio-prefix', 'assets', 'read', { id: asset.id, offset: 0, limit: 12 });
        const prefix = atob(slice.data);
        if (prefix.startsWith('RIFF') && prefix.slice(8) === 'WAVE') {
            const normalized = await task.host.call('original-wav-normalize', 'media', 'derive', { id: asset.id, operation: 'audio.normalize-wav', version: 1 });
            await task.host.call('original-release-wav', 'assets', 'release', { id: asset.id });
            asset = normalized.asset;
        }
    }
    const trackName = result.media[i].trackName;
    const staged = await task.host.call('original-stage-' + i, 'outputs', 'stage', { id: asset.id, ...(stems ? { trackName } : {}) });
    outputs.push(staged.output.id);
    await task.host.call('original-release-' + i, 'assets', 'release', { id: asset.id });
}
await task.host.call('original-release-response', 'assets', 'release', { id: waited.response.body.id });
await task.host.call('original-release-submit', 'assets', 'release', { id: submitted.body.id });
await task.complete(outputs, { ...result.metadata, channel: result.route, channelJob: result.id, draft: result.draft, transport: 'host-services' });
