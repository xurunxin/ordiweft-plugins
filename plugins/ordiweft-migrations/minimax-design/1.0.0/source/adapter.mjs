import { openTask, readAsset } from './host.mjs';
import { channelResult } from './response.mjs';
import { validateInputs } from './preflight.mjs';
const task = await openTask(process.stdin, process.stdout);
const models = {
    "speech-2.8-hd": "speech.generate",
    "speech-2.8-turbo": "speech.generate",
    "speech-2.6-hd": "speech.generate",
    "speech-2.6-turbo": "speech.generate",
    "music-3.0": "music.generate",
    "voice-design": "voice.design",
    "MiniMax-H3-Image": "image.generate",
    "MiniMax-H3-Image-Highspeed": "image.generate",
    "MiniMax-H3": "video.generate",
    "MiniMax-H3-Highspeed": "video.generate",
    "MiniMax-H3-Lite": "video.generate",
    "MiniMax-H3-Max": "video.generate",
    "nano_banana_2_flash": "image.generate",
    "nano_banana_2": "image.generate",
    "midjourney-8.2": "image.generate",
    "elevenlabs-music-v2": "music.generate",
    "happywan": "video.generate",
    "happywan-prime": "video.generate",
    "wan3.0-video": "video.generate",
    "wan3.0-video-prime": "video.generate",
    "kling-v3-omni-video": "video.generate",
    "kling-avatar": "video.generate",
    "seed-audio-1.0": "speech.generate",
    "music-cover": "music.generate"
};
if (task.generation.provider !== 'minimax-design' || task.generation.parameters?.access !== 'subscription' ||
    !Object.hasOwn(models, task.generation.model) || models[task.generation.model] !== task.generation.capability)
    throw Error('Channel binding required');
const facts = [];
for (const [i, input] of task.inputs.entries())
    facts.push(await task.host.call('original-inspect-' + i, 'media', 'inspect', { id: input.asset.id }));
validateInputs(task.generation, task.inputs, facts);
const submitted = await task.host.call('original-submit', 'connections', 'request', { operation: 'generate' });
if (submitted.status !== 202)
    throw Error('Original acceptance unconfirmed');
const original = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readAsset(task.host, 'submit-body', submitted.body, 65536)));
if (original.route != null && original.route !== 'subscription')
    throw Error('Original channel route changed');
if (typeof original.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(original.id))
    throw Error('Original identity missing');
await task.host.call('original-checkpoint', 'jobs', 'checkpoint', { metadata: { originalCall: 'original-submit' } });
const waited = await task.host.call('original-observation', 'jobs', 'wait', { name: 'result' });
if (waited.response.status !== 200)
    throw Error('Original observation unconfirmed');
const observed = await task.host.call('original-result', 'connections', 'request', { operation: 'result' });
if (observed.status !== 200)
    throw Error('Original result unconfirmed');
const body = await readAsset(task.host, 'result-body', observed.body, 67108864);
const expected = task.generation.capability === 'speech.transcribe' ? 'transcript' : task.generation.capability === 'video.generate' ? 'video' : task.generation.capability === 'image.generate' ? 'image' : 'audio';
const result = channelResult(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)), original.id, expected);
const outputs = [];
for (const [i, media] of result.media.entries()) {
    const decoded = media.data !== undefined
        ? await task.host.call('original-decode-' + i, 'assets', 'decode', { id: observed.body.id, encoding: 'json-base64', pointer: '/media/' + i + '/data', maxBytes: 41943040, maxSourceBytes: 67108864 })
        : await task.host.call('original-download-' + i, 'transfers', 'download', { name: 'media-' + i, callId: 'original-result' });
    const asset = decoded.asset;
    const staged = await task.host.call('original-stage-' + i, 'outputs', 'stage', { id: asset.id, ...media.voice ? { voice: media.voice } : {} });
    outputs.push(staged.output.id);
    await task.host.call('original-release-' + i, 'assets', 'release', { id: asset.id });
}
await task.host.call('release-observation', 'assets', 'release', { id: waited.response.body.id });
await task.host.call('release-result', 'assets', 'release', { id: observed.body.id });
await task.host.call('release-submit', 'assets', 'release', { id: submitted.body.id });
await task.complete(outputs, { ...result.metadata, channel: result.route, channelJob: result.id, transport: 'host-services' });
