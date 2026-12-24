export function createServer(handler) {
  globalThis.__mgHttpHandler = handler;
  return {
    address() { return { port: 7777 }; },
    on() { return this; },
    listen(_port, _host, cb) { if (cb) cb(); },
  };
}

export default { createServer };
