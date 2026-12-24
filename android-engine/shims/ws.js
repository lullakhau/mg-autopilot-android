import { EventEmitter } from './events.js';

const sockets = new Map();
let nextSocketId = 1;

globalThis.__mgWsEvent = (id, event, a, b) => {
  const ws = sockets.get(id);
  if (!ws) return;
  if (event === 'open') {
    ws.readyState = NativeWebSocket.OPEN;
    ws.emit('open');
  } else if (event === 'message') {
    ws.emit('message', String(a ?? ''));
  } else if (event === 'error') {
    ws.emit('error', new Error(String(a ?? 'WebSocket error')));
  } else if (event === 'close') {
    ws.readyState = NativeWebSocket.CLOSED;
    sockets.delete(id);
    ws.emit('close', Number(a ?? 1000), String(b ?? ''));
  }
};

export default class NativeWebSocket extends EventEmitter {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url, opts = {}) {
    super();
    this.id = nextSocketId++;
    this.readyState = NativeWebSocket.CONNECTING;
    sockets.set(this.id, this);
    const headersJson = JSON.stringify(opts?.headers ?? {});
    try {
      globalThis.AndroidEngine?.wsOpen(this.id, String(url), headersJson);
    } catch (e) {
      queueMicrotask(() => {
        this.readyState = NativeWebSocket.CLOSED;
        sockets.delete(this.id);
        this.emit('error', e);
        this.emit('close', 1006, e?.message ?? 'open failed');
      });
    }
  }

  send(data) {
    if (this.readyState !== NativeWebSocket.OPEN) return;
    globalThis.AndroidEngine?.wsSend(this.id, String(data));
  }

  close(code = 1000, reason = '') {
    if (this.readyState === NativeWebSocket.CLOSED || this.readyState === NativeWebSocket.CLOSING) return;
    this.readyState = NativeWebSocket.CLOSING;
    globalThis.AndroidEngine?.wsClose(this.id, Number(code), String(reason));
  }

  terminate() {
    this.readyState = NativeWebSocket.CLOSED;
    sockets.delete(this.id);
    globalThis.AndroidEngine?.wsCancel(this.id);
  }
}
