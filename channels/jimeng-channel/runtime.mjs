import fs from 'node:fs/promises';
import path from 'node:path';

export async function openSubscription({ root, options, concurrency, provider }) {
  const { Channel, ChannelError } = await import('../ark-jimeng-channel/channel.mjs');
  const { cliDriver, openCLI } = await import('../ark-jimeng-channel/drivers.mjs');
  const { JimengLogin } = await import('../ark-jimeng-channel/cli-login.mjs');
  const { CLIResources } = await import('../ark-jimeng-channel/cli-resources.mjs');
  const { startServer } = await import('../ark-jimeng-channel/server.mjs');
  const cli = { ...options, stateRoot: root };
  const drivers = { cli: { supports() { throw new ChannelError('cli_account_unavailable'); } } };
  const channel = await Channel.open({ root, drivers, cliConcurrency: concurrency, provider });
  try {
    if (provider) {
      cli.isolatedProfile = {};
      for (const name of ['home', 'roaming', 'local', 'tmp']) {
        const directory = path.join(root, 'cli-' + name);
        await fs.mkdir(directory, { recursive: true, mode: 0o700 });
        const stat = await fs.lstat(directory);
        if (!stat.isDirectory() || stat.isSymbolicLink() || process.platform !== 'win32' && (stat.mode & 0o077)) {
          throw Error('unsafe_cli_profile');
        }
        cli.isolatedProfile[name] = directory;
      }
    }
    openCLI(cli);
  } catch (error) { await channel.close(); throw error; }
  let attempt, closed = false;
  async function connect() {
    if (closed) return false;
    if (!attempt) attempt = cliDriver(cli).then(driver => {
      if (closed) return false;
      drivers.cli = driver;
      channel.cliResources = new CLIResources(root, driver);
      clearInterval(timer);
      return true;
    }).finally(() => { attempt = undefined; });
    return attempt;
  }
  const login = new JimengLogin({ command: openCLI(cli).command, reconnect: connect });
  channel.subscriptionLogin = login;
  const retry = () => { void connect().catch(() => {}); };
  const timer = setInterval(retry, 60_000).unref();
  retry();
  return { channel, startServer, dispose() { closed = true; clearInterval(timer); login.close(); } };
}
