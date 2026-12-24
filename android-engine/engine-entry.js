import { createApp } from '../server/app.js';

// Minimal Buffer polyfill for server/app.js
if (!globalThis.Buffer) {
  globalThis.Buffer = { isBuffer: () => false };
}

// Route engine fetch() calls through Kotlin OkHttp so external APIs bypass WebView CORS cleanly.
const httpPending = new Map();
let nextHttpId = 1;

globalThis.__mgHttpReply = (id, ok, status, body, errMsg) => {
  const entry = httpPending.get(id);
  if (!entry) return;
  httpPending.delete(id);
  if (!ok) return entry.reject(new Error(errMsg || 'Network error'));
  const textBody = String(body ?? '');
  entry.resolve({
    ok: status >= 200 && status < 300,
    status: Number(status),
    text: async () => textBody,
    json: async () => JSON.parse(textBody),
  });
};

globalThis.fetch = (url) => new Promise((resolve, reject) => {
  const id = nextHttpId++;
  httpPending.set(id, { resolve, reject });
  try {
    globalThis.AndroidEngine.httpGet(id, String(url), 25000);
  } catch (e) {
    httpPending.delete(id);
    reject(e);
  }
});

// Boot the exact existing Magic Garden autopilot server in headless mode.
const app = createApp({ dataDir: 'data' });
const { config, client, runner, catalog } = app;

let lastStepAt = 0;
let lastNotifyAt = 0;

function pushNotification(force = false) {
  const now = Date.now();
  if (!force && now - lastNotifyAt < 1200) return;
  lastNotifyAt = now;
  const snap = client.state.snapshot();
  const status = {
    phase: client.status.phase,
    message: client.status.message || '',
    autopilot: Boolean(config.value.autopilot),
    paused: runner.pausedUntil > now,
    coins: snap ? Math.round(snap.coins) : null,
    done: runner.done,
    queued: runner.queue.length,
    room: config.value.room || '',
    hasCookie: Boolean(config.value.cookie),
  };
  try {
    globalThis.AndroidEngine?.updateNotification(JSON.stringify(status));
  } catch { /* ignore */ }
}

client.on('status', () => pushNotification(true));
client.on('state', () => pushNotification(false));

const origStep = runner.step.bind(runner);
runner.step = async (now = Date.now()) => {
  lastStepAt = now;
  const res = await origStep(now);
  pushNotification(false);
  return res;
};

globalThis.__mgApi = async (reqId, method, pathAndQuery, bodyStr) => {
  const req = {
    method: String(method || 'GET'),
    url: String(pathAndQuery || '/api/view'),
    headers: {
      host: 'localhost:7777',
      origin: 'http://localhost:7777',
      'content-type': 'application/json',
    },
    async *[Symbol.asyncIterator]() {
      if (bodyStr) yield String(bodyStr);
    },
  };
  let status = 200;
  let replied = false;
  const res = {
    writeHead(code) { status = Number(code) || 200; },
    end(payload) {
      if (replied) return;
      replied = true;
      const out = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
      globalThis.AndroidEngine?.apiReply(Number(reqId), status, out);
      if (String(method).toUpperCase() === 'POST') pushNotification(true);
    },
  };
  try {
    await globalThis.__mgHttpHandler(req, res);
    if (!replied) res.end('{}');
  } catch (e) {
    if (!replied) {
      status = 500;
      res.end(JSON.stringify({ error: e?.message || 'Internal engine error' }));
    }
  }
};

// Called every ~1s by Kotlin ScheduledExecutorService so Doze/background throttling cannot stall the loop.
globalThis.__mgTick = () => {
  const now = Date.now();
  const minGap = Math.max(400, Number(config.value.actionDelayMs) || 700);
  if (!runner.busy && now - lastStepAt >= minGap) {
    runner.step(now).catch((e) => app.log('error', `Autopilot: ${e.message}`));
  }
  pushNotification(false);
};

globalThis.__mgToggleAutopilot = () => {
  config.update({ autopilot: !config.value.autopilot });
  app.log('info', config.value.autopilot ? 'Autopilot resumed from notification.' : 'Autopilot paused from notification.');
  pushNotification(true);
};

globalThis.__mgConnect = () => {
  if (config.value.cookie) client.connect();
  pushNotification(true);
};

globalThis.__mgDisconnect = () => {
  client.disconnect('Stopped from notification.');
  pushNotification(true);
};

globalThis.__mgCatalogRefresh = async () => {
  try { await catalog.refresh(); } catch { /* ignore */ }
};

globalThis.__mgShutdown = () => {
  try { runner.stop(); } catch { /* ignore */ }
  try { client.disconnect(); } catch { /* ignore */ }
};

// Boot sequence
(async () => {
  pushNotification(true);
  await catalog.load();
  runner.start();
  if (config.value.autoConnect && config.value.cookie) client.connect();
  pushNotification(true);
})();
