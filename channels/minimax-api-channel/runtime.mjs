import { Channel } from '../minimax-channel/channel.mjs';
import { officialDriver } from '../minimax-channel/drivers.mjs';
import { startServer } from '../minimax-channel/server.mjs';

import { installCredentials } from '../api-credentials.mjs';

export async function openAPI({ root, options, env }) {
  const keys = {
    'minimax-image-audio': env.MINIMAX_IMAGE_AUDIO_API_KEY?.trim(),
    'minimax-video': env.MINIMAX_VIDEO_API_KEY?.trim()
  };
  const build = values => officialDriver({
    retryRateLimit: false,
    imageAudioKey: values['minimax-image-audio'],
    videoKey: values['minimax-video'],
    regenerationSource: options.regenerationSource
  });
  const channel = await Channel.open({ root, drivers: { api: build(keys) }, provider: 'minimax-api' });
  try {
    await installCredentials(channel, root, keys, build);
    return { channel, startServer };
  } catch (error) { await channel.close(); throw error; }
}
