import { Channel } from '../ark-jimeng-channel/channel.mjs';
import { arkDriver } from '../ark-jimeng-channel/drivers.mjs';
import { arkAPIKey } from '../ark-jimeng-channel/credentials.mjs';
import { seedAudioDriver } from '../ark-jimeng-channel/seed-audio.mjs';
import { ImageReviews } from '../ark-jimeng-channel/image-reviews.mjs';
import { arkAssets } from '../ark-jimeng-channel/ark-assets.mjs';
import { startServer } from '../ark-jimeng-channel/server.mjs';

import { installCredentials } from '../api-credentials.mjs';

export async function openAPI({ root, options, env }) {
  const key = arkAPIKey(env).trim();
  const api = arkDriver(key, options.models);
  const drivers = { api };
  if (options.seedAudio) {
    const speech = env.VOLCENGINE_SPEECH_API_KEY?.trim();
    if (!speech) throw Error('speech_credentials_unconfigured');
    drivers.audio = seedAudioDriver(speech, true);
  }
  const channel = await Channel.open({ root, drivers, provider: 'volcengine-ark' });
  try {
    await installCredentials(channel, root, { 'ark-api': key }, keys => arkDriver(keys['ark-api'], options.models));
    if (options.assets) {
      if (!channel.drivers.api.accountConnections.length) throw Error('review_requires_generation_key');
      const { project, realGroupId, validDays = 7, capacity = 50 } = options.assets;
      const assets = arkAssets({ accessKey: env.VOLCENGINE_ACCESS_KEY_ID, secretKey: env.VOLCENGINE_SECRET_ACCESS_KEY,
        project, realGroupId, generationIdentity: channel.drivers.api.identity });
      if (!assets) throw Error('review_credentials_unconfigured');
      channel.reviews = await ImageReviews.open(root, assets, { ttlMS: validDays * 86400000, capacity });
    }
    return { channel, startServer };
  } catch (error) { await channel.close(); throw error; }
}
