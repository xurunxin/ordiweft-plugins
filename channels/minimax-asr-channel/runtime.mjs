import { Channel } from '../minimax-channel/channel.mjs';
import { startServer } from '../minimax-channel/server.mjs';
import { hash } from '../minimax-channel/contract.mjs';
import { transcriptionInput, transcriptionObservation, submitTranscription } from '../minimax-channel/transcription.mjs';
import { installCredentials } from '../api-credentials.mjs';

import { officialQuote } from '../minimax-channel/pricing.mjs';

function build(keys) {
  const purpose = 'minimax-asr';
  const key = keys[purpose];
  const identity = hash(purpose + ':' + (key || ''));
  return {
    identity, accountPurpose: () => purpose,
    accountConnections: key ? [{ purpose, id: identity }] : [],
    supports: request => !!key && request.model === 'asr-1.0',
    validate: transcriptionInput, quote: officialQuote,
    observe: (receipt, request) => transcriptionObservation(receipt, request.parameters?.source_duration_ms),
    submit: request => submitTranscription(request, key, fetch)
  };
}

export async function openASR({ root, env }) {
  const keys = { 'minimax-asr': env.MINIMAX_ASR_API_KEY?.trim() };
  const channel = await Channel.open({ root, drivers: { api: build(keys) }, provider: 'minimax-asr' });
  try {
    await installCredentials(channel, root, keys, build);
    return { channel, startServer };
  } catch (error) { await channel.close(); throw error; }
}
