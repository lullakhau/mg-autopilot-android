import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 7777;
const { server, config, client, runner, catalog } = createApp({ dataDir: path.join(root, 'data') });

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Is it already running?` : e.message);
  process.exit(1);
});
// 127.0.0.1 only: nothing else on the network can reach it.
server.listen(port, '127.0.0.1', async () => {
  console.log(`Magic Garden autopilot is running: open http://localhost:${port}`);
  await catalog.load();
  setInterval(() => catalog.refresh(), 6 * 3600_000).unref();
  runner.start();
  if (config.value.autoConnect && config.value.cookie) client.connect();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { runner.stop(); client.disconnect(); process.exit(0); });
}
