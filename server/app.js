// Local web server: serves the page and a small JSON API. Only answers this computer.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config } from './config.js';
import { Catalog } from './catalog.js';
import { GameClient } from './client.js';
import { Runner } from './runner.js';
import { HATCH_BELOW, sellRules } from './planner.js';
import { normalizeCookie } from './protocol.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const MANUAL = new Set([
  'HarvestCrop', 'PlantSeed', 'HatchEgg', 'GrowEgg', 'FeedPet', 'SellAllCrops', 'SellOneCrop', 'SellPet', 'ToggleLockItem',
  'PurchaseShopItem', 'MoveItem', 'WaterPlant',
  // Extended actions ported from MG AFK Web Edition
  'RemoveGardenObject', 'PotPlant', 'PlantGardenPlant', 'MutationPotion', 'CropCleanser',
  'PlaceCrystal', 'PickupCrystal', 'Preserve', 'PlaceDecor', 'PickupDecor',
  'SwapPet', 'SwapPetFromStorage', 'MovePetSlot', 'NamePet', 'ReplenishPotion', 'XPPotion',
  'SavePetTeam', 'ApplyPetTeam', 'DeletePetTeam', 'MovePetTeam', 'DawnCapture', 'Thundercharge',
  'Wish', 'ThrowSnowball', 'CheckFriendBonus', 'UpgradePetHutch', 'UpgradeSeedSilo',
  'UpgradeDecorShed', 'UpgradeToolShack',
]);
const ROOM_COMMANDS = new Set(['Chat', 'Emote', 'UsurpHost', 'KickPlayer']);
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https://mg-api.ariedam.fr data:; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

function parseWeather(payload) {
  const w = payload?.weather;
  if (!w || typeof w !== 'object') return { now: null, upcoming: [] };
  const parseEv = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const startsAtMs = Date.parse(raw.startsAt ?? '');
    const endsAtMs = Date.parse(raw.endsAt ?? '');
    if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs)) return null;
    return {
      id: typeof raw.weatherId === 'string' ? raw.weatherId : '',
      label: typeof raw.name === 'string' && raw.name ? raw.name : (raw.groupId ?? ''),
      group: typeof raw.groupId === 'string' ? raw.groupId : null,
      startsAtMs,
      endsAtMs,
    };
  };
  const upcoming = (Array.isArray(w.upcoming) ? w.upcoming : []).map(parseEv).filter(Boolean).sort((a, b) => a.startsAtMs - b.startsAtMs);
  const current = parseEv(w.current) ?? { id: 'Sunny', label: 'Clear Skies', group: null, startsAtMs: 0, endsAtMs: upcoming[0]?.startsAtMs ?? 0 };
  return { now: current, upcoming };
}

function makeDemoSnapshot() {
  const now = Date.now();
  return {
    playerId: 'demo-me',
    playerName: 'Demo Gardener',
    roomId: 'celestial-demo',
    hostPlayerId: 'demo-me',
    players: 4,
    playersList: [
      { id: 'demo-me', name: 'Demo Gardener', isConnected: true, coins: 248650, color: 'Purple' },
      { id: 'demo-2', name: 'LunaBloom', isConnected: true, coins: 91200, color: 'Blue' },
      { id: 'demo-3', name: 'SproutKing', isConnected: true, coins: 514300, color: 'Green' },
      { id: 'demo-4', name: 'AmberFox', isConnected: true, coins: 128400, color: 'Orange' },
    ],
    chatMessages: [
      { timestamp: now - 240000, playerId: 'demo-2', playerName: 'LunaBloom', message: 'Dawn weather is starting soon!' },
      { timestamp: now - 120000, playerId: 'demo-3', playerName: 'SproutKing', message: 'Nice Rainbow Starweaver!' },
      { timestamp: now - 35000, playerId: 'demo-me', playerName: 'Demo Gardener', message: 'Running autopilot smoothly.' },
    ],
    activityLogs: [],
    slotIndex: 0,
    coins: 248650,
    dust: 1420,
    weather: 'Dawn',
    pets: [
      { id: 'dp1', petSpecies: 'Worm', name: 'Mochi', hunger: 320, xp: 4500, targetScale: 1.35, mutations: ['Gold'], abilities: ['CoinFinder'] },
      { id: 'dp2', petSpecies: 'Bunny', name: 'Pip', hunger: 260, xp: 6200, targetScale: 1.15, mutations: ['Rainbow'], abilities: ['HarvestBoost'] },
    ],
    plants: [
      { tile: 0, species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', startTime: now - 600000, endTime: now - 1000, size: 84, mutations: ['Gold'], preserved: false }] },
      { tile: 1, species: 'Strawberry', slots: [{ slotId: 0, species: 'Strawberry', startTime: now - 300000, endTime: now - 1000, size: 96, mutations: ['Rainbow', 'Frozen'], preserved: false }] },
      { tile: 12, species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', startTime: now - 100000, endTime: now + 720000, size: 70, mutations: ['Dawnlit', 'Wet'], preserved: false }] },
      { tile: 14, species: 'Strawberry', slots: [{ slotId: 0, species: 'Strawberry', startTime: now - 200000, endTime: now - 1000, size: 90, mutations: ['Thunderstruck', 'Ambershine'], preserved: false }] },
      { tile: 116, species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', startTime: now - 100000, endTime: now + 1500000, size: 78, mutations: ['Chilled'], preserved: false }] },
    ],
    eggs: [
      { tile: 2, eggId: 'CommonEgg', plantedAt: now - 900000, maturedAt: now - 1000 },
      { tile: 105, eggId: 'CommonEgg', plantedAt: now - 300000, maturedAt: now + 540000 },
    ],
    decors: [{ tileType: 'Boardwalk', tile: 3, decorId: 'SeedSilo', rotation: 0 }],
    crystals: [
      { type: 'Strength', tileType: 'Boardwalk', localTileIndex: 1, remainingSeconds: 9420 },
      { type: 'RainWard', tileType: 'Boardwalk', localTileIndex: 2, remainingSeconds: 5110 },
    ],
    crystalsReadAtMs: now,
    occupied: [0, 1, 2, 12, 14, 105, 116],
    inventory: {
      seeds: [{ itemType: 'Seed', species: 'Carrot', quantity: 14 }, { itemType: 'Seed', species: 'Strawberry', quantity: 8 }],
      eggs: [{ itemType: 'Egg', eggId: 'CommonEgg', quantity: 3 }],
      produce: [
        { itemType: 'Produce', id: 'dp-c1', species: 'Strawberry', size: 98, mutations: ['Rainbow', 'Frozen'] },
        { itemType: 'Produce', id: 'dp-c2', species: 'Carrot', size: 82, mutations: ['Gold', 'Wet'] },
        { itemType: 'Produce', id: 'dp-c3', species: 'Carrot', size: 65, mutations: ['Dawnlit'] },
      ],
      pets: [{ itemType: 'Pet', id: 'dp-b1', petSpecies: 'Worm', name: null, xp: 1200, targetScale: 1.05, mutations: [], abilities: [], sourceEggId: 'CommonEgg' }],
      tools: [
        { itemType: 'Tool', toolId: 'WateringCan', quantity: 4 },
        { itemType: 'Tool', toolId: 'StrengthCrystalShard', quantity: 2, id: null, remainingActiveSeconds: null },
        { itemType: 'Tool', toolId: 'RainCrystalShard', quantity: 1, id: null, remainingActiveSeconds: null },
      ],
      decors: [{ itemType: 'Decor', decorId: 'SeedSilo', quantity: 1 }],
      plants: [],
      toolRingIds: ['WateringCan'],
      count: 10,
    },
    storages: {
      PetHutch: { items: [{ id: 'h1', petSpecies: 'Worm', name: 'Boba', xp: 4000, targetScale: 1.25, mutations: ['Gold'], abilities: [] }], capacity: 15, level: 1 },
      SeedSilo: { items: [{ itemType: 'Seed', species: 'Carrot', quantity: 24 }], capacity: 20, level: 1 },
      ToolShack: { items: [{ itemType: 'Tool', toolId: 'WateringCan', quantity: 10 }], capacity: 10, level: 0 },
      DecorShed: { items: [], capacity: 10, level: 0 },
    },
    locked: ['dp-c1', 'dp1'],
    petTeams: [
      { id: 't1', name: 'Grow Team', members: [{ petId: 'dp1', petSpecies: 'Worm', name: 'Mochi' }] },
      { id: 't2', name: 'Sell Team', members: [{ petId: 'dp2', petSpecies: 'Bunny', name: 'Pip' }] },
    ],
    shops: [
      {
        key: 'seed',
        restockId: 'demo-r1',
        deadlineMs: now + 240000,
        items: [
          { itemType: 'Seed', id: 'Carrot', initialStock: 10, purchased: 2, remaining: 8 },
          { itemType: 'Seed', id: 'Strawberry', initialStock: 5, purchased: 1, remaining: 4 },
        ],
      },
      {
        key: 'egg',
        restockId: 'demo-r1',
        deadlineMs: now + 600000,
        items: [{ itemType: 'Egg', id: 'CommonEgg', initialStock: 3, purchased: 0, remaining: 3 }],
      },
    ],
    isDemo: true,
  };
}

export function createApp({ dataDir, gameHost, secure = true, catalog } = {}) {
  const config = new Config(dataDir);
  const cat = catalog ?? new Catalog(dataDir);
  const client = new GameClient(config, gameHost ? { host: gameHost, secure } : {});
  const logs = [];
  const log = (level, text) => {
    logs.unshift({ at: Date.now(), level, text });
    logs.length = Math.min(logs.length, 250);
  };
  client.on('log', log);
  let onlineSince = null;
  let demoMode = false;
  let weatherCache = { at: 0, data: null };

  client.on('status', () => {
    if (client.status.phase === 'online') {
      onlineSince ??= Date.now();
      log('info', 'Connected to the game.');
    } else {
      onlineSince = null;
      if (client.status.phase === 'offline' && client.status.message) log('warn', client.status.message);
    }
  });
  const runner = new Runner({ client, config, catalog: cat, dir: dataDir, log });
  let startCoins = null;
  // A hatch is a pet we have not seen before, arriving just as an egg leaves the garden.
  const hatches = [];
  const history = [];
  const addHistory = (kind, text, extra = {}) => {
    history.unshift({ id: crypto.randomUUID(), at: Date.now(), kind, text, ...extra });
    history.length = Math.min(history.length, 150);
  };
  let known = null;
  let eggTiles = new Set();
  let eggGoneAt = 0;
  client.on('status', () => { if (client.status.phase !== 'online') known = null; });
  client.on('state', () => {
    const snap = client.state.snapshot();
    if (!snap) return;
    startCoins ??= snap.coins;
    const tilesNow = new Set(snap.eggs.map((e) => e.tile));
    if (known && [...eggTiles].some((t) => !tilesNow.has(t))) eggGoneAt = Date.now();
    eggTiles = tilesNow;
    const pets = [...snap.inventory.pets, ...(snap.storages.PetHutch?.items ?? []), ...snap.pets];
    for (const p of pets) {
      if (known && !known.has(p.id) && Date.now() - eggGoneAt < 10_000) {
        const name = cat.data.pets[p.petSpecies]?.name ?? p.petSpecies;
        const muts = (p.mutations ?? []).join(', ') || 'no mutations';
        hatches.unshift({ id: p.id, at: Date.now(), species: p.petSpecies, mutations: p.mutations ?? [], abilities: p.abilities ?? [] });
        hatches.length = Math.min(hatches.length, 30);
        addHistory('hatch', `Hatched ${name} (${muts})`, { species: p.petSpecies, mutations: p.mutations ?? [] });
        log('info', `Hatched: ${name} (${muts})`);
      }
    }
    known = new Set([...(known ?? []), ...pets.map((p) => p.id)]);
  });

  // The game's sell-all takes every unlocked crop, so protected ones are locked first.
  async function sellByRules() {
    const snap = client.state.snapshot();
    if (!snap) return { ok: false, code: 'not connected' };
    const { kept, ready } = sellRules({ ...config.value.rules.sell, on: true });
    for (const p of snap.inventory.produce) {
      if (snap.locked.has(p.id) || snap.locked.has(p.species) || (!kept(p) && ready(p))) continue;
      const locked = await client.command('ToggleLockItem', { itemId: p.id });
      if (!locked.ok) return locked;
      if (!kept(p)) runner.hold(p.id, true);
    }
    return client.command('SellAllCrops', {});
  }

  // Magic Garden only has SellAllCrops, so safely isolate one crop by locking all others first.
  async function sellOneCrop(targetId) {
    const snap = client.state.snapshot();
    if (!snap) return { ok: false, code: 'not connected' };
    const target = snap.inventory.produce.find((p) => p.id === targetId);
    if (!target) return { ok: false, code: 'crop not found in bag' };
    if (snap.locked.has(target.species)) {
      return { ok: false, code: `Unlock the ${target.species} species lock first to sell a single crop.` };
    }
    const toLock = snap.inventory.produce.filter(
      (p) => p.id !== targetId && !snap.locked.has(p.id) && !snap.locked.has(p.species),
    );
    const tempLocked = [];
    let targetUnlocked = false;
    let sold = false;
    try {
      // Send locks in sequence order in parallel (1 round-trip instead of N serial waits).
      if (toLock.length > 0) {
        const lockResults = await Promise.all(
          toLock.map((p) => client.command('ToggleLockItem', { itemId: p.id }).then((r) => ({ id: p.id, r }))),
        );
        for (const { id, r } of lockResults) {
          if (r.ok) tempLocked.push(id);
        }
        const failed = lockResults.find((x) => !x.r.ok);
        if (failed) return failed.r;
      }
      if (snap.locked.has(targetId)) {
        const u = await client.command('ToggleLockItem', { itemId: targetId });
        if (!u.ok) return u;
        targetUnlocked = true;
        runner.forget(targetId);
      }
      const res = await client.command('SellAllCrops', {});
      sold = res.ok;
      return res;
    } finally {
      const restores = tempLocked.map((id) => client.command('ToggleLockItem', { itemId: id }).catch(() => {}));
      if (targetUnlocked && !sold) restores.push(client.command('ToggleLockItem', { itemId: targetId }).catch(() => {}));
      if (restores.length > 0) await Promise.all(restores);
    }
  }

  // Dig up a plant using the Garden Shovel: retrieve from ToolShack if needed, equip it, then remove.
  async function removePlantWithShovel(slot, slotType = 'plant') {
    const snap = client.state.snapshot();
    if (!snap) return { ok: false, code: 'not connected' };
    const slotNum = Number(slot);
    if (!Number.isInteger(slotNum) || slotNum < 0) return { ok: false, code: 'invalid slot' };

    const findShovelIdx = () => {
      const items = client.state.mySlot()?.slot?.data?.inventory?.items;
      if (!Array.isArray(items)) return -1;
      return items.findIndex((i) => i && i.itemType === 'Tool' && i.toolId === 'Shovel');
    };

    if (slotType === 'plant') {
      let shovelIdx = findShovelIdx();
      if (shovelIdx < 0) {
        const shackShovel = snap.storages.ToolShack?.items?.find((i) => i && i.toolId === 'Shovel');
        if (!shackShovel) {
          return { ok: false, code: 'You need a Garden Shovel in your bag (or Tool Shack) to remove a plant.' };
        }
        const moved = await client.command('MoveItem', { from: 'ToolShack', to: 'inventory', itemId: shackShovel.id ?? 'Shovel' });
        if (!moved.ok) return moved;
        await new Promise((r) => setTimeout(r, 250));
        shovelIdx = findShovelIdx();
      }
      if (shovelIdx >= 0) {
        await client.command('SetSelectedItem', { itemIndex: shovelIdx });
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    const attempts = slotType === 'plant'
      ? [{ slot: slotNum, slotType: 'plant' }, { slot: slotNum, slotType: 'Plant' }, { slot: slotNum, slotType: 'dirt' }, { slot: slotNum, slotType: 'Dirt' }]
      : [{ slot: slotNum, slotType }];
    let last = { ok: false, code: 'invalid_message' };
    for (const params of attempts) {
      last = await client.command('RemoveGardenObject', params);
      if (last.ok) return last;
      if (last.code !== 'invalid_message') return last;
    }
    return last;
  }

  const getGame = () => {
    const snap = client.state.snapshot();
    if (snap) {
      const r = sellRules(config.value.rules.sell);
      return {
        ...snap,
        plants: snap.plants.map((p) => ({ ...p, slots: p.slots.map((s) => ({ ...s, stays: r.stays(s) || r.waits(s) })) })),
        occupied: [...snap.occupied],
        capacity: undefined,
        locked: [...snap.locked],
      };
    }
    return demoMode ? makeDemoSnapshot() : null;
  };

  const view = () => {
    const snap = client.state.snapshot();
    const g = getGame();
    const r = sellRules(config.value.rules.sell);
    const waiting = snap
      ? snap.plants.flatMap((p) => p.slots).filter((s) => s.endTime <= Date.now() && (r.stays(s) || r.waits(s))).length
      : 0;
    const preview = snap ? runner.preview() : [];
    return {
      status: demoMode && !snap ? { phase: 'online', message: 'Offline demo mode active — exploring sample garden.', retryAt: null } : client.status,
      config: config.public(),
      catalogReady: cat.ready,
      catalogError: cat.error,
      demoMode: demoMode && !snap,
      onlineSince,
      bagWarning: g && g.inventory.count >= HATCH_BELOW
        ? `Your bag is nearly full (${g.inventory.count}/100), so hatching has paused. Sell or store pets, or relax your mutation rules if held crops are filling it.`
        : null,
      done: runner.done,
      stats: runner.stats,
      foodIds: [...runner.food],
      heldIds: [...runner.held],
      pausedUntil: runner.pausedUntil > Date.now() ? runner.pausedUntil : null,
      hatches,
      history: history.slice(0, 80),
      earned: snap && startCoins !== null ? snap.coins - startCoins : 0,
      waiting,
      next: preview.slice(0, 8).map((a) => a.label),
      queued: preview.length,
      logs: logs.slice(0, 80),
      game: g,
    };
  };

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };

  async function body(req) {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 100_000) throw new Error('Request too large');
    }
    return JSON.parse(text || '{}');
  }

  const server = http.createServer(async (req, res) => {
    try {
      // A web page on another site must not be able to drive the account: check who is asking.
      const port = server.address().port;
      const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
      if (!hosts.includes(req.headers.host)) return send(res, 403, { error: 'Open this through http://localhost' });
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET') {
        if (url.pathname === '/api/view') return send(res, 200, view());
        if (url.pathname === '/api/catalog') return send(res, 200, cat.data);
        if (url.pathname === '/api/weather') {
          if (Date.now() - weatherCache.at > 60_000 || !weatherCache.data) {
            try {
              const r = await fetch(`https://${gameHost ?? 'magicgarden.gg'}/platform/v1/shops`, { signal: AbortSignal.timeout(8_000) });
              if (r.ok) weatherCache = { at: Date.now(), data: parseWeather(await r.json()) };
            } catch { /* return cached or empty */ }
          }
          return send(res, 200, { forecast: weatherCache.data ?? { now: null, upcoming: [] } });
        }
        if (url.pathname === '/api/rooms') {
          try {
            const limit = Math.min(60, Math.max(5, Number(url.searchParams.get('limit') ?? 30) || 30));
            const r = await fetch(`https://ariesmod-api.ariedam.fr/rooms?limit=${limit}`, { signal: AbortSignal.timeout(8_000) });
            if (!r.ok) return send(res, 200, { rooms: [] });
            const arr = await r.json();
            const rooms = (Array.isArray(arr) ? arr : [])
              .filter((o) => o && typeof o.id === 'string' && !o.is_private && o.is_private !== 'true')
              .map((o) => ({
                id: o.id,
                playersCount: Number(o.players_count ?? 0),
                players: (Array.isArray(o.user_slots) ? o.user_slots : [])
                  .filter((s) => s && typeof s.name === 'string')
                  .map((s) => ({ name: s.name })),
              }));
            return send(res, 200, { rooms });
          } catch {
            return send(res, 200, { rooms: [] });
          }
        }
        const file = FILES[url.pathname];
        if (file) return send(res, 200, await fs.readFile(path.join(WEB, file[0])), file[1]);
        return send(res, 404, { error: 'Not found' });
      }

      if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed' });
      const origin = req.headers.origin;
      if ((origin && !hosts.includes(origin.replace(/^http:\/\//, ''))) || !req.headers['content-type']?.startsWith('application/json')) {
        return send(res, 403, { error: 'Request refused' });
      }
      const data = await body(req);

      if (url.pathname === '/api/login') {
        const cookie = normalizeCookie(data.cookie);
        if (!cookie) return send(res, 400, { error: 'That does not look like an mc_jwt cookie.' });
        demoMode = false;
        config.value.cookie = cookie;
        config.save();
        client.connect();
      } else if (url.pathname === '/api/logout') {
        client.disconnect();
        config.value.cookie = '';
        config.value.autopilot = false;
        config.save();
      } else if (url.pathname === '/api/connect') {
        demoMode = false;
        client.connect();
      } else if (url.pathname === '/api/disconnect') {
        client.disconnect();
      } else if (url.pathname === '/api/demo/load') {
        demoMode = true;
        log('info', 'Loaded offline demo garden.');
      } else if (url.pathname === '/api/demo/unload') {
        demoMode = false;
        log('info', 'Closed offline demo garden.');
      } else if (url.pathname === '/api/catalog/reload') {
        await cat.refresh();
        log('info', 'Reloaded item catalog.');
        return send(res, 200, { ok: true, ready: cat.ready, error: cat.error });
      } else if (url.pathname === '/api/history/clear') {
        history.length = 0;
        logs.length = 0;
        return send(res, 200, { ok: true });
      } else if (url.pathname === '/api/stats/reset') {
        runner.resetStats();
        startCoins = client.state.snapshot()?.coins ?? null;
        return send(res, 200, { ok: true });
      } else if (url.pathname === '/api/pause') {
        const mins = Math.max(0, Math.min(120, Number(data.minutes ?? 0) || 0));
        runner.pausedUntil = mins > 0 ? Date.now() + mins * 60_000 : 0;
        log('info', mins > 0 ? `Autopilot paused for ${mins} minute(s).` : 'Autopilot resumed.');
        return send(res, 200, { ok: true, pausedUntil: runner.pausedUntil || null });
      } else if (url.pathname === '/api/settings') {
        const room = config.value.room;
        const { cookie, ...patch } = data;
        config.update(patch);
        config.value.room = config.value.room.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || room;
        config.save();
        if (config.value.room !== room && client.wanted) client.connect();
        if (patch.rules?.feed?.focusPets !== undefined) runner.kickFood();
      } else if (url.pathname === '/api/command') {
        if (demoMode && !client.state.snapshot()) {
          return send(res, 200, { ok: false, code: 'demo mode (read-only)' });
        }
        if (ROOM_COMMANDS.has(data.type)) {
          if (!client.welcomed || !client.socket) return send(res, 200, { ok: false, code: 'offline' });
          const params = { ...data.params };
          delete params.type;
          client.sendRoom(data.type, params);
          log('info', `You: ${data.type}`);
          return send(res, 200, { ok: true });
        }
        if (!MANUAL.has(data.type)) return send(res, 400, { error: 'Unknown action' });
        const params = { ...data.params };
        delete params.type;
        if (data.type === 'HarvestCrop') params.cropItemId = crypto.randomUUID();
        if (data.type === 'PotPlant') params.plantItemId = crypto.randomUUID();
        if (data.type === 'PickupCrystal') params.itemId = crypto.randomUUID();
        if (data.type === 'ToggleLockItem') runner.forget(params.itemId);
        const result = data.type === 'SellAllCrops'
          ? await sellByRules()
          : data.type === 'SellOneCrop'
            ? await sellOneCrop(params.itemId)
            : data.type === 'RemoveGardenObject'
              ? await removePlantWithShovel(params.slot, params.slotType ?? 'plant')
              : data.type === 'FeedPet' && client.state.snapshot()?.locked.has(params.cropItemId)
                ? await (async () => {
                  const u = await client.command('ToggleLockItem', { itemId: params.cropItemId });
                  if (!u.ok) return u;
                  runner.forget(params.cropItemId);
                  return client.command('FeedPet', params);
                })()
                : await client.command(data.type, params);
        log(result.ok ? 'info' : 'warn', `You: ${data.type}${result.ok ? '' : ` failed (${result.code})`}`);
        if (result.ok) addHistory('action', `Sent ${data.type}`);
        return send(res, 200, result);
      } else return send(res, 404, { error: 'Not found' });
      return send(res, 200, { ok: true });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });

  return { server, config, client, runner, catalog: cat, log, view };
}
