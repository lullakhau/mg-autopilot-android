// One connection to a game room: login, state, heartbeats, commands and reconnecting.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import WebSocket from 'ws';
import {
  AUTH_CODE, RAW_TYPES, SUPERSEDED_CODES, USER_AGENT, buildUrl, heartbeatReply, normalizeCookie,
} from './protocol.js';
import { GameState } from './state.js';

const SILENCE_MS = 30_000;

export class GameClient extends EventEmitter {
  constructor(config, { host = 'magicgarden.gg', secure = true } = {}) {
    super();
    this.config = config;
    this.host = host;
    this.http = `${secure ? 'https' : 'http'}://${host}`;
    this.ws = `${secure ? 'wss' : 'ws'}://${host}`;
    this.state = new GameState();
    this.status = { phase: 'offline', message: '', retryAt: null };
    this.pending = new Map();
    this.wanted = false;
    this.generation = 0;
  }

  setStatus(phase, message = '', retryAt = null) {
    this.status = { phase, message, retryAt };
    this.emit('status');
  }

  connect() {
    if (!normalizeCookie(this.config.value.cookie)) return this.setStatus('offline', 'Paste your login cookie first.');
    this.wanted = true;
    this.attempt = 0;
    this.authFailures = 0;
    this.documentId = crypto.randomUUID();
    this.reclaim = false;
    this.open();
  }

  disconnect(message = '') {
    this.wanted = false;
    this.drop();
    this.setStatus('offline', message);
  }

  drop() {
    this.generation++;
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    this.socket?.removeAllListeners();
    this.socket?.on('error', () => {});
    this.socket?.close();
    this.socket = null;
    this.welcomed = false;
    this.state.reset();
    for (const p of [...this.pending.values()]) p({ ok: false, code: 'disconnected' });
  }

  async version() {
    const get = async (url) => (await fetch(url, { signal: AbortSignal.timeout(15_000) })).text();
    try {
      // A room can still be on an older build than the platform, so ask the room first.
      const html = await get(`${this.http}/r/${encodeURIComponent(this.config.value.room)}`);
      const found = html.match(/\/version\/([^/"]+)\/assets\//);
      if (found) return found[1];
    } catch { /* fall through */ }
    return JSON.parse(await get(`${this.http}/platform/v1/version`)).version;
  }

  async open() {
    this.drop();
    const generation = this.generation;
    this.attempt++;
    this.setStatus('connecting');
    let version;
    try {
      version = await this.version();
      if (!version) throw new Error('no version in reply');
    } catch (e) {
      if (generation === this.generation) this.retry(`Cannot reach the game: ${e.message}`);
      return;
    }
    if (generation !== this.generation) return;

    const url = buildUrl({
      base: this.ws, version, room: this.config.value.room,
      documentId: this.documentId, attempt: this.attempt, reclaim: this.reclaim,
    });
    const socket = new WebSocket(url, {
      headers: { 'User-Agent': USER_AGENT, Cookie: normalizeCookie(this.config.value.cookie), Origin: this.http },
    });
    this.socket = socket;
    const alive = () => {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = setTimeout(() => socket.terminate(), SILENCE_MS);
    };
    alive();
    socket.on('open', () => socket.send('{"type":"SocketOpened"}'));
    socket.on('message', (data) => { alive(); this.receive(data.toString()); });
    socket.on('error', (e) => { this.lastError = e.message; });
    socket.on('close', (code, reason) => this.closed(code, reason.toString()));
  }

  receive(text) {
    const pong = heartbeatReply(text);
    if (pong) return this.socket.send(pong);
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    try {
      this.handle(msg);
    } catch (e) {
      this.emit('log', 'warn', `Could not read a ${msg?.type} message: ${e.message}`);
    }
  }

  handle(msg) {
    if (msg.type === 'RoomFrame' && msg.state?.patches) msg = { type: 'PartialState', patches: msg.state.patches };
    if (msg.type === 'Welcome') {
      if (msg.executedCommandSequence != null) this.sequence = msg.executedCommandSequence + 1;
      else this.sequence ??= 1;
      const selfId = msg.selfPlayerId ?? this.state.selfId;
      const me = msg.fullState?.data?.players?.find((p) => p.id === selfId);
      if (!me) return this.emit('log', 'warn', 'Welcome did not include our own player.');
      if (!(me.discordUserId ?? me.databaseUserId)) {
        return this.disconnect('The game treated this cookie as a guest. Log in again and paste a fresh one.');
      }
      this.state.welcome(msg, selfId);
      if (!this.welcomed) {
        this.welcomed = true;
        this.attempt = 1;
        this.authFailures = 0;
        this.reclaim = false;
        this.sendRoom('VoteForGame', { gameName: 'Quinoa' });
        this.sendRoom('SetSelectedGame', { gameName: 'Quinoa' });
        this.setStatus('online');
      }
      this.emit('state');
    } else if (msg.type === 'PartialState' && this.welcomed) {
      this.state.patch(msg.patches);
      this.emit('state');
    } else if (msg.type === 'QuinoaCommandResult') {
      this.pending.get(msg.requestId)?.({ ok: msg.ok === true, code: msg.code ?? '' });
      // A gap in the numbering rejects every later command; reconnecting renumbers.
      if (msg.ok !== true && msg.code === 'invalid_sequence') this.open();
    }
  }

  sendRoom(type, params) {
    this.socket.send(JSON.stringify({ scopePath: ['Room'], type, ...params }));
  }

  /** Sends one game command and resolves with the server's verdict. */
  command(type, params = {}) {
    if (!this.welcomed || this.socket?.readyState !== WebSocket.OPEN) return Promise.resolve({ ok: false, code: 'offline' });
    const scopePath = ['Room', 'Quinoa'];
    if (RAW_TYPES.has(type)) {
      this.socket.send(JSON.stringify({ scopePath, type, ...params }));
      return Promise.resolve({ ok: true, code: '' });
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      // Not every server build answers successful commands, so silence is not a failure.
      const timer = setTimeout(() => done({ ok: true, code: 'no-reply' }), 4000);
      const done = (result) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(result);
      };
      this.pending.set(requestId, done);
      this.socket.send(JSON.stringify({
        scopePath, type: 'QuinoaCommand', requestId, commandSequence: this.sequence++, command: { type, ...params },
      }));
    });
  }

  closed(code, reason) {
    clearTimeout(this.silenceTimer);
    this.welcomed = false;
    this.state.reset();
    for (const p of [...this.pending.values()]) p({ ok: false, code: 'disconnected' });
    if (!this.wanted) return;
    if (SUPERSEDED_CODES.includes(code)) {
      // The account is open somewhere else (you are probably playing): step back.
      this.reclaim = true;
      const ms = Math.max(1, this.config.value.yieldMinutes) * 60_000;
      return this.retry('The game is open somewhere else. Waiting so you can play.', ms);
    }
    if (code === AUTH_CODE && ++this.authFailures >= 5) {
      return this.disconnect('The game keeps rejecting the login. Paste a fresh cookie.');
    }
    this.retry(`Connection closed (${code}${reason ? `: ${reason}` : ''}${this.lastError ? `, ${this.lastError}` : ''})`);
    this.lastError = '';
  }

  retry(message, fixedMs) {
    const ms = fixedMs ?? Math.min(60_000, 1500 * 2 ** Math.min(this.attempt - 1, 6)) + Math.random() * 1000;
    this.setStatus('waiting', message, Date.now() + ms);
    this.emit('log', 'warn', message);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), ms);
  }
}
