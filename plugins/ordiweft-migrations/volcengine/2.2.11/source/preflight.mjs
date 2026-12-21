export const seedAudio15 = 'doubao-seed-audio-1-5-261128';
function validateSeedAudio15(prompt, p, inputs, facts) {
    const mode = p.input_mode ?? 'text';
    const separation = mode === 'separate', dubbing = mode === 'dubbing', cli = p.channel === 'cli';
    if ([...prompt].length > 10000 || (dubbing ? !!prompt && !cli : !prompt))
        throw Error(dubbing ? 'Seed Audio 1.5 视频翻配请清空提示词' : 'Seed Audio 1.5 需要 1–10000 字的提示词');
    const raw = p.speaker_references ?? '';
    if (typeof raw !== 'string' || raw.length > 1024)
        throw Error('Seed Audio 1.5 参考音色 ID 无效');
    const speakers = raw.trim() ? raw.trim().split(/\s+/u) : [];
    if (speakers.some(id => !/^(?:speaker:\/\/[A-Za-z0-9_-]{1,128}|file:\/\/file-[A-Za-z0-9_-]{1,125})$/.test(id)))
        throw Error('Seed Audio 1.5 参考音色需要 speaker:// 或 file://file- ID');
    if (cli && (speakers.length > 1 || speakers.some(id => id.startsWith('file://'))))
        throw Error('即梦 Seed Audio 1.5 只支持一个官方 speaker:// 音色 ID');
    if (cli && (p.watermark === true || ['speech_rate', 'loudness_rate', 'pitch_rate'].some(key => (p[key] ?? 0) !== 0)))
        throw Error('即梦 Seed Audio 1.5 暂不支持水印、语速、音量和音调参数');
    const images = inputs.filter(x => x.kind === 'image').length;
    const audios = inputs.filter(x => x.kind === 'audio').length;
    const videos = inputs.filter(x => x.kind === 'video').length;
    const audioReferences = audios + speakers.length;
    const referenceMode = images ? 'image_reference' : videos ? (audioReferences ? 'audiovisual_reference' : 'video_reference') : audioReferences ? 'audio_reference' : 'text';
    if (images + audios + videos !== inputs.length || images > 1 || videos > 1 || audioReferences > 6 || images > 0 && (audioReferences > 0 || videos > 0) ||
        (separation ? audios !== 1 || inputs.length !== 1 || speakers.length > 0 : dubbing ? videos !== 1 || inputs.length !== 1 || speakers.length > 0 : mode !== referenceMode))
        throw Error('Seed Audio 1.5 素材数量或组合与所选输入模式不符');
    let audioDuration = 0;
    for (const [i, input] of inputs.entries()) {
        const { mime, bytes, durationMs = 0, width = 0, height = 0 } = facts[i];
        if (input.kind === 'audio') {
            if (!['audio/wav', 'audio/mpeg'].includes(mime) || bytes > (separation ? 90_000_000 : 15_000_000) ||
                durationMs < 2000 || durationMs > (separation ? 360000 : 30000))
                throw Error('Seed Audio 1.5 音频格式、容量或时长无效');
            audioDuration += durationMs;
            continue;
        }
        const validSize = width >= 300 && width <= 6000 && height >= 300 && height <= 6000 && width / height >= 0.4 && width / height <= 2.5;
        if (input.kind === 'image') {
            if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/tiff', 'image/heic', 'image/heif'].includes(mime) ||
                bytes > 10_000_000 || !validSize)
                throw Error('Seed Audio 1.5 参考图格式、容量或尺寸无效');
        }
        else if (!['video/mp4', 'video/quicktime'].includes(mime) || bytes > 200_000_000 || !validSize ||
            width * height < (cli ? 407696 : 172800) || width * height > 2086876 || durationMs < 4000 || durationMs > 360000)
            throw Error('Seed Audio 1.5 视频格式、容量、尺寸或时长无效');
    }
    if (!separation && audioDuration > 180000)
        throw Error('Seed Audio 1.5 参考音频总时长超过 180 秒');
}
export function validateInputs(g, inputs, facts) {
    const p = (g.parameters ?? {}), model = String(g.model), prompt = String(g.prompt ?? '').trim();
    if (facts.length !== inputs.length)
        throw Error('Original input inspection missing');
    for (const [i, input] of inputs.entries())
        if (facts[i].sha256 !== input.asset.sha256 || facts[i].bytes !== input.asset.bytes)
            throw Error('Original input bytes changed');
    if (model === 'seed-audio-1.0') {
        if (g.capability !== 'music.generate' || !prompt || [...prompt].length > 3000)
            throw Error('Seed Audio 1.0 需要 1–3000 字的提示词');
        const images = inputs.filter(input => input.kind === 'image').length, audios = inputs.filter(input => input.kind === 'audio').length;
        if (images + audios !== inputs.length || images > 1 || audios > 3 || images && audios)
            throw Error('Seed Audio 1.0 可使用一张参考图或最多三条参考音频');
        for (const [i, input] of inputs.entries()) {
            const f = facts[i];
            const duration = f.durationMs ?? 0;
            const valid = input.kind === 'image' ? ['image/png', 'image/jpeg', 'image/webp'].includes(f.mime) :
                ['audio/wav', 'audio/mpeg'].includes(f.mime) && duration > 0 && duration <= 30000;
            if (!valid || f.bytes > 10000000)
                throw Error('Seed Audio 1.0 参考格式、容量或时长无效');
        }
        return;
    }
    if (model === seedAudio15 && g.capability === 'music.generate') {
        validateSeedAudio15(prompt, p, inputs, facts);
        return;
    }
    if (g.capability === 'music.generate')
        throw Error('Unsupported audio model');
    if (g.capability === 'image.generate') {
        if (!p.layer_decomposition && !prompt)
            throw Error('请填写图片描述');
        for (const [i, input] of inputs.entries()) {
            const f = facts[i], w = f.width ?? 0, h = f.height ?? 0;
            if (input.kind !== 'image' || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.mime) || f.bytes >= 30 * 2 ** 20 || w <= 14 || h <= 14 || w * h > 36000000 || w / h < 1 / 16 || w / h > 16)
                throw Error('Seedream 参考图尺寸或格式无效');
        }
        if (p.layer_decomposition === true && (inputs.length !== 1 || !['image/png', 'image/jpeg'].includes(facts[0]?.mime ?? '') || (facts[0]?.width ?? 0) * (facts[0]?.height ?? 0) < 262144))
            throw Error('拆层须连接至少 512×512 总像素的 PNG/JPEG 图片');
        if (p.background === 'transparent') {
            if (p.output_format !== 'png')
                throw Error('透明背景须选择 PNG');
            if (model !== 'doubao-seedream-5-5-261028' && (inputs.length !== 1 || facts[0]?.transparent !== true))
                throw Error('透明输出须使用已确认带透明像素的参考图');
        }
        const options = p.sequential_image_generation_options;
        if (options && Number(options.max_images) + inputs.length > 15)
            throw Error('参考图与最多生成图片总数不能超过 15');
        return;
    }
    if (model === 'kling-4.5-preview') {
        if (g.capability !== 'video.generate' || p.channel !== 'cli' || inputs.length || !prompt || p.sourceJob || (p.draft !== undefined && typeof p.draft !== 'boolean') ||
            !['480p', '1080p'].includes(String(p.resolution)))
            throw Error('Kling 4.5 Preview 仅支持即梦 CLI 文生样片或正片');
        return;
    }
    if (p.sourceJob) {
        if (inputs.length || prompt || typeof p.sourceJob !== 'string' || !p.sourceJob.trim() || Object.keys(p).some(k => k !== 'sourceJob'))
            throw Error('正式视频沿用原样片内容');
        return;
    }
    if (!inputs.length && !prompt)
        throw Error('文生视频须填写描述');
    const mode = p.input_mode;
    if (model === 'happywan') {
        if (p.channel !== 'cli' || !prompt || [...prompt].length > 20000)
            throw Error('HappyWan 需要即梦 CLI 和视频描述');
        if (!['text', 'reference', 'edit', 'extend'].includes(String(mode)) ||
            mode === 'text' && inputs.length || mode === 'reference' && !inputs.length ||
            (mode === 'edit' || mode === 'extend') && !inputs.some(x => x.kind === 'video'))
            throw Error('HappyWan 素材与输入模式不符');
        const allowed = { image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], video: ['video/mp4', 'video/quicktime'], audio: ['audio/wav', 'audio/mpeg'] };
        if (inputs.some((input, i) => !Object.entries(allowed).some(([kind, mimes]) => kind === input.kind && mimes.includes(facts[i].mime))))
            throw Error('HappyWan 参考素材格式不支持');
        return;
    }
    const is26 = model.startsWith('doubao-seedance-2-6-');
    if (is26 && (p.channel !== 'cli' || [...prompt].length > 15000 || p.draft || !['text', 'reference', 'reference_image', 'edit', 'extend'].includes(String(mode)) ||
        (mode === 'edit' ? (p.duration !== -1 || p.ratio !== 'adaptive') : p.duration === -1)))
        throw Error('Seedance 2.6 使用即梦 CLI，编辑模式请选择自动时长和自适应比例，其他模式请选择 4–30 秒');
    const max = is26 || model.includes('2-5-') || model === 'seedance-2.5-auto' ? 30 : 15;
    if (mode === 'reference' && !inputs.length)
        throw Error('全模态参考须连接素材');
    if (max === 15 && inputs.length && inputs.every(x => x.kind === 'audio'))
        throw Error('Seedance 2.0 不支持纯音频参考');
    let videoMS = 0, audioMS = 0, encodedBytes = 0;
    for (const [i, input] of inputs.entries()) {
        const f = facts[i], w = f.width ?? 0, h = f.height ?? 0, ms = f.durationMs ?? 0;
        if (input.kind !== 'video')
            encodedBytes += 4 * Math.ceil(f.bytes / 3) + 128;
        if (encodedBytes > 63 * 2 ** 20)
            throw Error('图片与音频编码后超过请求容量');
        if (input.kind === 'image') {
            if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.mime) || f.bytes >= 30 * 2 ** 20 || w < 300 || h < 300 || w > 6000 || h > 6000 || w / h < 0.4 || w / h > 2.5)
                throw Error('Seedance 参考图尺寸或格式无效');
        }
        else if (input.kind === 'audio') {
            if (!['audio/wav', 'audio/mpeg'].includes(f.mime) || f.bytes > 15000000 || ms < 2000 || ms > max * 1000)
                throw Error('Seedance 音频格式、容量或时长无效');
            audioMS += ms;
        }
        else if (input.kind === 'video') {
            if (!['video/mp4', 'video/quicktime'].includes(f.mime) || f.bytes > 200000000 || ms < (max === 30 && mode === 'edit' ? 4000 : 2000) || ms > max * 1000 || w < 300 || h < 300 || w > 6000 || h > 6000 || w * h < 407696 || w * h > (max === 30 ? 8847360 : 8295044) || w / h < 0.4 || w / h > 2.5)
                throw Error('Seedance 视频尺寸、容量或时长无效');
            videoMS += ms;
        }
        else
            throw Error('不支持的参考素材');
    }
    if (videoMS > max * 1000 + 1 || audioMS > max * 1000 + 1)
        throw Error('参考素材总时长超过模型上限');
}
