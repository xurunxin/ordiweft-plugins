import { lstat, readFile } from 'node:fs/promises';

export async function openSubscription({ root, options, concurrency, provider }) {
  const { Channel } = await import('../minimax-channel/channel.mjs');
  const { subscriptionDriver } = await import('../minimax-channel/drivers.mjs');
  const { resolveSubscriptionIdentity } = await import('../minimax-channel/subscription-identity.mjs');
  const { SubscriptionTokenKeeper } = await import('../minimax-channel/subscription-token.mjs');
  const { subscriptionAccountID } = await import('../minimax-channel/token.mjs');
  const { ChannelError } = await import('../minimax-channel/contract.mjs');
  const { startServer } = await import('../minimax-channel/server.mjs');
  const { tokenFile, userID, groupID, clientVersion, ratePlan } = options;
  let token = '';
  const drivers = { subscription: { setSubscriptionCredential() {} } };
  const connect = async credential => {
    if (subscriptionAccountID(credential) !== userID) throw new ChannelError('subscription_account_changed');
    const identity = await resolveSubscriptionIdentity({ root, token: credential, userID, groupID });
    drivers.subscription = subscriptionDriver({ token: credential, userID, groupID, clientVersion, ratePlan, identity });
    return identity;
  };
  const channel = await Channel.open({ root, drivers, subscriptionConcurrency: concurrency, provider });
  try {
    await channel.lockCredential(tokenFile);
    try {
      const metadata = await lstat(tokenFile);
      if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > 8192) throw Error('unsafe_credential');
      token = (await readFile(tokenFile, 'utf8')).trim();
      if (!token) throw Error('empty_credential');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (token) await connect(token);
  } catch (error) { await channel.close(); throw error; }
  // Check the same account on first enrollment, renewal, online update and
  // manual file replacement. No bearer gets authority from a claimed ID alone.
  const credentialTarget = {
    get balanceConnection() { return drivers.subscription.balanceConnection; },
    setSubscriptionCredential(next) {
      if (subscriptionAccountID(next) !== userID) throw new ChannelError('subscription_account_changed');
      drivers.subscription.setSubscriptionCredential(next);
    }
  };
  const keeper = new SubscriptionTokenKeeper({ driver: credentialTarget, tokenFile, token, appVersion: clientVersion });
  channel.credentialKeeper = keeper;
  let updating = false;
  channel.subscriptionCredentialUpdater = async next => {
    if (updating) throw new ChannelError('subscription_credential_unverified');
    updating = true;
    try {
      // The channel's credential updater verifies expiry and the provider's
      // read-only balance response before writing the first credential.
      if (typeof next !== 'string' || subscriptionAccountID(next.trim()) !== userID) {
        throw new ChannelError('subscription_account_changed');
      }
      const result = await keeper.update(next);
      if (!token) {
        result.connectionId = await connect(keeper.token);
        token = keeper.token;
      }
      return result;
    } finally { updating = false; }
  };
  if (token) keeper.start();
  return { channel, startServer, dispose: () => keeper.dispose() };
}
