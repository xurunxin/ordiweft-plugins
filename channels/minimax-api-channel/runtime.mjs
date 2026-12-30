import { Channel } from '../minimax-channel/channel.mjs';
import { officialDriver } from '../minimax-channel/drivers.mjs';
import { startServer } from '../minimax-channel/server.mjs';

export async function openAPI({ root, options, env }) {
  const api = officialDriver({
    retryRateLimit: false,
    imageAudioKey: env.MINIMAX_IMAGE_AUDIO_API_KEY?.trim(),
    videoKey: env.MINIMAX_VIDEO_API_KEY?.trim(),
    regenerationSource: options.regenerationSource
  });
  if (!api.accountConnections.length) throw Error('api_credentials_unconfigured');
  const channel = await Channel.open({ root, drivers: { api }, provider: 'minimax-api' });
  return { channel, startServer };
}
