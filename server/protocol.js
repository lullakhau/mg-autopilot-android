// Wire format of the Magic Garden room socket, ported from MG AFK Android
// (data/websocket/*.kt by Ariedam64).
import crypto from 'node:crypto';

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
export const SUPERSEDED_CODES = [4250, 4300];
export const AUTH_CODE = 4800;

/** Game messages the client still sends flat; everything else goes in a QuinoaCommand. */
export const RAW_TYPES = new Set([
  'PlayerPosition', 'Teleport', 'SetSelectedItem', 'CheckWeatherStatus', 'CheckFriendBonus',
  'ThrowSnowball', 'QuinoaTutorialSkipped', 'RequestPetGreet', 'DropObject', 'PickupObject',
  'UpgradePetHutch', 'UpgradeSeedSilo', 'UpgradeDecorShed', 'UpgradeToolShack',
]);

export function normalizeCookie(raw) {
  const value = String(raw ?? '').trim().replace(/^["']|["']$/g, '');
  if (!value) return '';
  const found = value.match(/mc_jwt=([^;\s]+)/);
  const token = found ? found[1] : value;
  // A token is one run of header-safe characters; anything else is a paste mistake.
  return /^[A-Za-z0-9._~+/=%-]+$/.test(token) ? `mc_jwt=${token}` : '';
}

export function randomRoom() {
  return Array.from(crypto.randomBytes(10), (b) => 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('');
}

export function buildUrl({ base, version, room, documentId, attempt, reclaim }) {
  const url = new URL(`${base}/version/${encodeURIComponent(version)}/api/rooms/${encodeURIComponent(room)}/connect`);
  const q = url.searchParams;
  q.set('surface', '"web"');
  q.set('platform', '"desktop"');
  q.set('version', `"${version}"`);
  q.set('capabilities', '"fbo_mipmap_unsupported"');
  q.set('locale', '"en"');
  if (reclaim) q.set('reclaimSupersededSession', 'true');
  q.set('clientDocumentId', `"${documentId}"`);
  q.set('clientConnectionAttempt', String(attempt));
  q.set('clientNavigationType', attempt > 1 ? '"reload"' : '"navigate"');
  q.set('clientVisibilityState', '"visible"');
  return url.toString();
}

/** The reply a heartbeat frame asks for, or null if the frame is not a heartbeat. */
export function heartbeatReply(frame) {
  if (frame === 'ping' || frame === '"ping"') return 'pong';
  const m = /^ping:(\d{1,9})(?::(\d{1,9}))?$/.exec(frame);
  return m ? `pong:${m[1]}` : null;
}
