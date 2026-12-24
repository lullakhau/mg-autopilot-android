import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { plan } from '../server/planner.js';
import { GameState } from '../server/state.js';
import { applyPatch } from '../server/patch.js';
import { DEFAULTS, merge } from '../server/config.js';
import { heartbeatReply, normalizeCookie } from '../server/protocol.js';
import { catalog, fakeGame } from './fake-game.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
const wait = async (check, ms = 30000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

function snapshot(data, shops = {}) {
  const state = new GameState();
  state.welcome({ fullState: { data: { players: [{ id: 'u1' }] }, child: { data: { shops, userSlots: [{ userId: 'u1', data }] } } } }, 'u1');
  return state.snapshot();
}
const run = (snap, rules = {}, food = new Set()) =>
  plan(snap, merge(DEFAULTS.rules, rules), catalog.data, { now: 1000, food, newId: () => 'new' });
const produce = (id, extra = {}) => ({ itemType: 'Produce', id, species: 'Carrot', size: 60, mutations: [], ...extra });

test('stops hatching before the bag is full', () => {
  const garden = { tileObjects: { 0: { objectType: 'egg', eggId: 'CommonEgg', maturedAt: 2 } } };
  const items = (n) => Array.from({ length: n }, (_, i) => ({ itemType: 'Decor', decorId: `d${i}`, quantity: 1 }));
  const hatches = (n) => run(snapshot({ garden, inventory: { items: items(n) } })).some((a) => a.type === 'HatchEgg');
  assert.equal(hatches(89), true);
  assert.equal(hatches(90), false);
});

test('protocol helpers', () => {
  assert.equal(heartbeatReply('ping:7:120'), 'pong:7');
  assert.equal(heartbeatReply('{"type":"x"}'), null);
  assert.equal(normalizeCookie(' abc.def '), 'mc_jwt=abc.def');
  assert.equal(normalizeCookie('a=1; mc_jwt=tok; b=2'), 'mc_jwt=tok');
  assert.equal(normalizeCookie('two words'), '');
  assert.equal(normalizeCookie('x\r\nHost: evil'), '');
});

test('patches add, replace, remove and refuse prototype keys', () => {
  const tree = { a: [1, 3], b: {} };
  applyPatch(tree, '/a/1', 2, 'add');
  applyPatch(tree, '/b/c/d', 4, 'add');
  applyPatch(tree, '/a/0', undefined, 'remove');
  applyPatch(tree, '/__proto__/x', 1, 'add');
  assert.deepEqual(tree, { a: [2, 3], b: { c: { d: 4 } } });
  assert.equal({}.x, undefined);
});

test('never sells before kept crops show as locked', () => {
  const data = { inventory: { items: [produce('gold', { mutations: ['Gold'] }), produce('plain')], favoritedItemIds: [] } };
  const first = run(snapshot(data));
  assert.ok(first.some((a) => a.key === 'lock:gold'));
  assert.ok(!first.some((a) => a.type === 'SellAllCrops'));
  data.inventory.favoritedItemIds = ['gold'];
  assert.ok(run(snapshot(data)).some((a) => a.type === 'SellAllCrops'));
});

test('feeds only crops that are safe, and unlocks only its own food', () => {
  const data = {
    inventory: { items: [produce('mine')], favoritedItemIds: ['mine'] },
    petSlots: [{ id: 'p', petSpecies: 'Worm', hunger: 10 }],
  };
  assert.ok(!run(snapshot(data)).some((a) => a.type === 'FeedPet' || a.type === 'ToggleLockItem'), 'a lock you made stays');
  assert.equal(run(snapshot(data), {}, new Set(['mine']))[0].key, 'unlock:mine');
});

test('buying honours the coin reserve, stock and this restock only', () => {
  const shops = { seed: { restockId: 'r2', inventory: [{ itemType: 'Seed', species: 'Strawberry', initialStock: 1 }] } };
  const buys = (coinsCount, shopPurchases) =>
    run(snapshot({ coinsCount, shopPurchases }, shops)).filter((a) => a.type === 'PurchaseShopItem').length;
  assert.equal(buys(10049), 0);
  assert.equal(buys(10050), 1);
  assert.equal(buys(10050, { seed: { restockId: 'r2', purchases: { Strawberry: 1 } } }), 0);
  assert.equal(buys(10050, { seed: { restockId: 'r1', purchases: { Strawberry: 1 } } }), 1);
});

test('pet selling is off by default and spares special pets', () => {
  const pet = (id, extra = {}) => ({ itemType: 'Pet', id, petSpecies: 'Worm', targetScale: 1, mutations: [], ...extra });
  const data = { inventory: { items: [pet('big', { targetScale: 2 }), pet('plain'), pet('rainbow', { mutations: ['Rainbow'] }), pet('named', { name: 'Bo' })] } };
  assert.ok(!run(snapshot(data)).some((a) => a.type === 'SellPet'));
  assert.deepEqual(run(snapshot(data), { pets: { sell: true } }).filter((a) => a.type === 'SellPet').map((a) => a.params.itemId), ['plain']);
});

test('plays a whole cycle against a game server, then recovers from a drop', { timeout: 90000 }, async (t) => {
  const game = await fakeGame();
  const app = createApp({ dataDir: tmp(), gameHost: game.host, secure: false, catalog });
  t.after(() => { app.runner.stop(); app.client.disconnect(); app.server.close(); game.close(); });
  app.config.update({ cookie: 'mc_jwt=good', autopilot: true, actionDelayMs: 400, rules: { feed: { foodReserve: 0 } } });
  app.client.connect();
  app.runner.start();

  const planted = () => Object.values(game.data.garden.tileObjects).filter((o) => o.objectType === 'plant').length;
  await wait(() => app.runner.queue.length === 0 && planted() >= 5);
  const types = new Set(game.seen.commands.map((c) => c.type));
  for (const type of ['FeedPet', 'HatchEgg', 'HarvestCrop', 'SellAllCrops', 'PlantSeed', 'PurchaseShopItem']) {
    assert.ok(types.has(type), `sent ${type}`);
  }
  assert.deepEqual(game.seen.rejected, []);
  assert.deepEqual(game.seen.pongs, ['pong:1']);
  const gold = game.data.inventory.items.filter((i) => i.mutations?.includes('Gold') && i.itemType === 'Produce');
  assert.equal(gold.length, 0, 'the Gold crop was not picked');
  assert.ok(game.data.garden.tileObjects[1], 'the Gold crop is still planted');
  assert.ok(game.data.coinsCount >= 10000);

  game.seen.ws.close(4700, 'restart');
  await wait(() => game.seen.sockets === 2 && app.client.status.phase === 'online');
});

test('steps back when the game is opened elsewhere', async (t) => {
  const game = await fakeGame();
  const app = createApp({ dataDir: tmp(), gameHost: game.host, secure: false, catalog });
  t.after(() => { app.client.disconnect(); game.close(); });
  app.config.update({ cookie: 'mc_jwt=good' });
  app.client.connect();
  await wait(() => app.client.status.phase === 'online');
  game.seen.ws.close(4300, 'superseded');
  await wait(() => app.client.status.phase === 'waiting');
  assert.ok(app.client.status.retryAt - Date.now() > 9 * 60_000);
});

test('the web API keeps the cookie private and refuses other sites', async (t) => {
  const app = createApp({ dataDir: tmp(), catalog });
  t.after(() => app.server.close());
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const { port } = app.server.address();
  const call = (pathname, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve) => {
    const req = http.request({ port, host: '127.0.0.1', path: pathname, method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.end(body);
  });
  app.config.value.cookie = 'mc_jwt=secret';
  const view = await call('/api/view');
  assert.equal(view.status, 200);
  assert.ok(!view.text.includes('secret'));
  assert.equal((await call('/api/view', { headers: { host: 'evil.example' } })).status, 403);
  const json = { 'content-type': 'application/json' };
  assert.equal((await call('/api/logout', { method: 'POST', headers: { ...json, origin: 'https://evil.example' }, body: '{}' })).status, 403);
  assert.equal((await call('/api/logout', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 403);
  assert.equal(app.config.value.cookie, 'mc_jwt=secret');
  assert.equal((await call('/../data/config.json')).status, 404);
});

test('sells only crops with every required mutation, and releases its own locks', () => {
  const sell = { requireMutations: ['Wet', 'Dawnlit'] };
  const data = { inventory: { items: [produce('one', { mutations: ['Wet'] }), produce('both', { mutations: ['Wet', 'Dawnlit'] })], favoritedItemIds: [] } };
  assert.deepEqual(run(snapshot(data), { sell }).filter((a) => a.type !== 'PlantSeed').map((a) => a.key), ['hold:one']);
  data.inventory.favoritedItemIds = ['one'];
  assert.ok(run(snapshot(data), { sell }).some((a) => a.type === 'SellAllCrops'));
  const after = plan(snapshot(data), merge(DEFAULTS.rules, {}), catalog.data, { held: new Set(['one']), newId: () => 'n' });
  assert.ok(after.some((a) => a.key === 'release:one'));
  const garden = { tileObjects: { 0: { objectType: 'plant', species: 'Carrot', slots: [{ endTime: 1, mutations: ['Wet'] }] } } };
  assert.ok(!run(snapshot({ garden }), { sell }).some((a) => a.type === 'HarvestCrop'));
});

test('never picks a crop with a kept mutation, even to feed a hungry pet', () => {
  const garden = { tileObjects: { 0: { objectType: 'plant', species: 'Carrot', slots: [{ endTime: 1, mutations: ['Gold', 'Frozen'] }] } } };
  const petSlots = [{ id: 'p', petSpecies: 'Worm', hunger: 1 }];
  assert.ok(!run(snapshot({ garden, petSlots })).some((a) => a.type === 'HarvestCrop'));
});

test('the manual sell button obeys the mutation rules', async (t) => {
  const game = await fakeGame();
  const app = createApp({ dataDir: tmp(), gameHost: game.host, secure: false, catalog });
  t.after(() => { app.client.disconnect(); app.server.close(); game.close(); });
  const crop = (id, mutations) => produce(id, { mutations });
  game.data.inventory.items.push(crop('gold', ['Gold']), crop('plain', []));
  app.config.update({ cookie: 'mc_jwt=good' });
  app.client.connect();
  await wait(() => app.client.status.phase === 'online');
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  await fetch(`http://127.0.0.1:${app.server.address().port}/api/command`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'SellAllCrops' }) });
  assert.deepEqual(game.data.inventory.items.filter((i) => i.itemType === 'Produce').map((i) => i.id), ['gold']);
});

test('mutation minimum, crop scope, sale batch and weather hold', () => {
  const data = { inventory: { items: [produce('a')], favoritedItemIds: [] } };
  const keys = (sell) => run(snapshot(data), { sell }).map((a) => a.type);
  assert.ok(keys({ minMutations: 1 }).includes('ToggleLockItem'));
  assert.ok(keys({ minMutations: 1, onlySpecies: ['Pepper'] }).includes('SellAllCrops'));
  assert.ok(!keys({ minBatch: 2 }).includes('SellAllCrops'));
  const state = new GameState();
  const garden = { tileObjects: { 0: { objectType: 'plant', species: 'Carrot', slots: [{ endTime: 1, mutations: [] }] } } };
  state.welcome({ fullState: { data: { players: [{ id: 'u1' }] }, child: { data: { weather: 'Rain', userSlots: [{ userId: 'u1', data: { garden } }] } } } }, 'u1');
  const picks = (holdInWeather) => run(state.snapshot(), { harvest: { holdInWeather } }).some((a) => a.type === 'HarvestCrop');
  assert.equal(picks(true), false);
  assert.equal(picks(false), true);
});

test('plants a bag egg by hand and reports what hatches', async (t) => {
  const game = await fakeGame();
  const app = createApp({ dataDir: tmp(), gameHost: game.host, secure: false, catalog });
  t.after(() => { app.client.disconnect(); game.close(); });
  game.data.inventory.items.push({ itemType: 'Egg', eggId: 'CommonEgg', quantity: 1 });
  app.config.update({ cookie: 'mc_jwt=good' });
  app.client.connect();
  await wait(() => app.client.status.phase === 'online');
  assert.equal((await app.client.command('GrowEgg', { slot: 20, eggId: 'CommonEgg' })).ok, true);
  await wait(() => app.client.state.snapshot().eggs.some((e) => e.tile === 20));
  await app.client.command('HatchEgg', { slot: 20 });
  await wait(() => app.view().hatches.length === 1);
});

test('auto-grows best diet food (buy -> plant -> wait -> harvest -> feed) for hungry equipped pet', () => {
  const customCatalog = {
    plants: {
      Carrot: { name: 'Carrot', price: 10, sell: 20 },
      Strawberry: { name: 'Strawberry', price: 50, sell: 120 },
      Pepper: { name: 'Pepper', price: 200, sell: 500 },
    },
    pets: { Worm: { name: 'Worm', rarity: 'Common', maxHunger: 500, diet: ['Carrot', 'Strawberry'] } },
    items: {}, decors: {}, eggs: {},
  };
  const shops = {
    seed: {
      restockId: 'r1',
      inventory: [
        { itemType: 'Seed', species: 'Carrot', initialStock: 2 },
        { itemType: 'Seed', species: 'Strawberry', initialStock: 2 },
        { itemType: 'Seed', species: 'Pepper', initialStock: 2 },
      ],
    },
  };
  const rules = merge(DEFAULTS.rules, { buy: { on: false }, harvest: { on: false }, plant: { on: false }, feed: { on: true, belowPercent: 40, autoGrowFood: true } });
  const planWith = (data) => plan(snapshot(data, shops), rules, customCatalog, { now: 1000, newId: () => 'c1' });
  const petSlots = [{ id: 'p1', petSpecies: 'Worm', name: 'Wiggly', hunger: 20 }];

  // 1) No food, no seeds, no plants -> buys BEST diet seed (Strawberry, ignores non-diet Pepper)
  const step1 = planWith({ coinsCount: 20000, petSlots, inventory: { items: [] } });
  assert.equal(step1[0].type, 'PurchaseShopItem');
  assert.equal(step1[0].params.item.species, 'Strawberry');
  assert.match(step1[0].label, /Wiggly/);

  // 2) Respects coinReserve
  const tooPoor = planWith({ coinsCount: 10010, petSlots, inventory: { items: [] } });
  assert.ok(!tooPoor.some((a) => a.params?.item?.species === 'Strawberry'));

  // 3) Seed in bag -> plants it immediately (does NOT buy another)
  const step3 = planWith({ coinsCount: 20000, petSlots, inventory: { items: [{ itemType: 'Seed', species: 'Strawberry', quantity: 1 }] } });
  assert.equal(step3[0].type, 'PlantSeed');
  assert.equal(step3[0].params.species, 'Strawberry');

  // 4) Growing (not ripe yet) -> waits cleanly without spam-buying
  const step4 = planWith({
    coinsCount: 20000, petSlots, inventory: { items: [] },
    garden: { tileObjects: { 0: { objectType: 'plant', species: 'Strawberry', slots: [{ slotId: 0, species: 'Strawberry', endTime: 5000, mutations: [] }] } } },
  });
  assert.ok(!step4.some((a) => a.type === 'PurchaseShopItem' || a.type === 'HarvestCrop'));

  // 5) Ripe (even with harvest.on=false) -> harvests it, while NEVER picking Gold (keepMutations)
  const step5 = planWith({
    coinsCount: 20000, petSlots, inventory: { items: [] },
    garden: {
      tileObjects: {
        0: { objectType: 'plant', species: 'Strawberry', slots: [{ slotId: 0, species: 'Strawberry', endTime: 500, mutations: ['Gold'] }] },
        1: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 500, mutations: [] }] },
      },
    },
  });
  assert.equal(step5[0].type, 'HarvestCrop');
  assert.equal(step5[0].params.slot, 1);

  // 6) Harvested into bag -> immediately feeds hungry pet
  const step6 = planWith({ coinsCount: 20000, petSlots, inventory: { items: [produce('c1', { species: 'Carrot' })] } });
  assert.equal(step6[0].type, 'FeedPet');
  assert.equal(step6[0].params.petItemId, 'p1');
  assert.equal(step6[0].params.cropItemId, 'c1');
});

test('pet food automation falls back from 1st best -> 2nd best -> 3rd best', () => {
  const customCatalog = {
    plants: {
      Watermelon: { name: 'Watermelon', price: 500, sell: 1200 },
      Strawberry: { name: 'Strawberry', price: 100, sell: 250 },
      Carrot: { name: 'Carrot', price: 10, sell: 25 },
    },
    pets: { Horse: { name: 'Horse', rarity: 'Legendary', maxHunger: 25000, diet: ['Carrot', 'Strawberry', 'Watermelon'] } },
    items: {}, decors: {}, eggs: {},
  };
  const petSlots = [{ id: 'h1', petSpecies: 'Horse', name: 'Bolt', hunger: 100 }];
  const rules = (extra = {}) => merge(DEFAULTS.rules, { buy: { on: false, coinReserve: 10000 }, harvest: { on: false }, plant: { on: false }, feed: { on: true, belowPercent: 40, autoGrowFood: true }, ...extra });

  // 1st best (Watermelon) out of stock -> picks 2nd best (Strawberry)
  const shop2 = { seed: { restockId: 'r1', inventory: [
    { itemType: 'Seed', species: 'Watermelon', initialStock: 0 },
    { itemType: 'Seed', species: 'Strawberry', initialStock: 1 },
    { itemType: 'Seed', species: 'Carrot', initialStock: 5 },
  ] } };
  const pick2 = plan(snapshot({ coinsCount: 20000, petSlots, inventory: { items: [] } }, shop2), rules(), customCatalog, { now: 1000, newId: () => 'x' });
  assert.equal(pick2[0].params.item.species, 'Strawberry');
  assert.match(pick2[0].label, /2nd best/);

  // 1st best blocked by plant.never, 2nd best over coinReserve -> picks 3rd best (Carrot)
  const shop3 = { seed: { restockId: 'r1', inventory: [
    { itemType: 'Seed', species: 'Watermelon', initialStock: 2 },
    { itemType: 'Seed', species: 'Strawberry', initialStock: 2 },
    { itemType: 'Seed', species: 'Carrot', initialStock: 2 },
  ] } };
  const pick3 = plan(snapshot({ coinsCount: 10050, petSlots, inventory: { items: [] } }, shop3), rules({ plant: { never: ['Watermelon'] } }), customCatalog, { now: 1000, newId: () => 'x' });
  assert.equal(pick3[0].params.item.species, 'Carrot');
  assert.match(pick3[0].label, /3rd best/);

  // 1st best blocked by keepSpecies -> falls back to 2nd best ripe crop
  const pickRipe = plan(snapshot({
    coinsCount: 20000, petSlots, inventory: { items: [] },
    garden: { tileObjects: {
      0: { objectType: 'plant', species: 'Watermelon', slots: [{ slotId: 0, species: 'Watermelon', endTime: 100, mutations: [] }] },
      1: { objectType: 'plant', species: 'Strawberry', slots: [{ slotId: 0, species: 'Strawberry', endTime: 100, mutations: [] }] },
    } },
  }, shop3), rules({ sell: { keepSpecies: ['Watermelon'] } }), customCatalog, { now: 1000, newId: () => 'x' });
  assert.equal(pickRipe[0].type, 'HarvestCrop');
  assert.equal(pickRipe[0].params.slot, 1);
  assert.match(pickRipe[0].label, /2nd best/);
});

test('feedToMax feeds active pets until 100% max hunger', () => {
  const customCatalog = {
    plants: { Carrot: { name: 'Carrot', price: 10, sell: 20 } },
    pets: { Worm: { name: 'Worm', rarity: 'Common', maxHunger: 500, diet: ['Carrot'] } },
    items: {}, decors: {}, eggs: {},
  };
  const make = (hunger, feedToMax) => plan(
    snapshot({ petSlots: [{ id: 'p1', petSpecies: 'Worm', hunger }], inventory: { items: [produce('c1', { species: 'Carrot' })] } }),
    merge(DEFAULTS.rules, { feed: { on: true, belowPercent: 40, feedToMax } }),
    customCatalog,
    { now: 1000, newId: () => 'x' },
  ).some((a) => a.type === 'FeedPet');

  // At 80% hunger (400/500): feeds when feedToMax=true, skips when feedToMax=false
  assert.equal(make(400, true), true);
  assert.equal(make(400, false), false);
  // At max hunger (500/500): stops even when feedToMax=true
  assert.equal(make(500, true), false);
  assert.equal(make(499.8, true), false);
});

test('focusPets runs food automation specifically for the selected pet even if autoGrowFood is off', () => {
  const customCatalog = {
    plants: {
      Carrot: { name: 'Carrot', price: 10, sell: 20 },
      Watermelon: { name: 'Watermelon', price: 200, sell: 600 },
    },
    pets: {
      Worm: { name: 'Worm', rarity: 'Common', maxHunger: 500, diet: ['Carrot'] },
      Horse: { name: 'Horse', rarity: 'Legendary', maxHunger: 25000, diet: ['Watermelon'] },
    },
    items: {}, decors: {}, eggs: {},
  };
  const shops = { seed: { restockId: 'r1', inventory: [
    { itemType: 'Seed', species: 'Carrot', initialStock: 2 },
    { itemType: 'Seed', species: 'Watermelon', initialStock: 2 },
  ] } };
  const actions = plan(
    snapshot({
      coinsCount: 20000,
      petSlots: [
        { id: 'w1', petSpecies: 'Worm', name: 'Wiggly', hunger: 10 },
        { id: 'h1', petSpecies: 'Horse', name: 'Bolt', hunger: 100 },
      ],
      inventory: { items: [] },
    }, shops),
    merge(DEFAULTS.rules, { buy: { on: false }, harvest: { on: false }, plant: { on: false }, feed: { on: false, autoGrowFood: false, focusPets: ['h1'] } }),
    customCatalog,
    { now: 1000, newId: () => 'x' },
  );
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'PurchaseShopItem');
  assert.equal(actions[0].params.item.species, 'Watermelon');
  assert.match(actions[0].label, /Bolt/);
});

test('SellOneCrop sells only the chosen crop and restores previous locks', async (t) => {
  const game = await fakeGame();
  const app = createApp({ dataDir: tmp(), gameHost: game.host, secure: false, catalog });
  t.after(() => { app.client.disconnect(); app.server.close(); game.close(); });
  game.data.inventory.items.push(produce('keepLocked', { mutations: ['Gold'] }), produce('sellMe', []), produce('stayUnlocked', []));
  game.data.inventory.favoritedItemIds.push('keepLocked');
  app.config.update({ cookie: 'mc_jwt=good' });
  app.client.connect();
  await wait(() => app.client.status.phase === 'online');
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const res = await fetch(`http://127.0.0.1:${app.server.address().port}/api/command`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'SellOneCrop', params: { itemId: 'sellMe' } }) });
  assert.equal((await res.json()).ok, true);
  assert.deepEqual(game.data.inventory.items.filter((i) => i.itemType === 'Produce').map((i) => i.id), ['keepLocked', 'stayUnlocked']);
  assert.deepEqual(game.data.inventory.favoritedItemIds, ['keepLocked']);
});

test('shop auto-buy prioritizes rarest affordable items BEFORE harvesting/planting and matches case-insensitively', () => {
  const customCatalog = {
    plants: {
      Carrot: { name: 'Carrot', price: 10, sell: 20 },
      Starweaver: { name: 'Starweaver', price: 500, sell: 2000 },
    },
    pets: {}, items: {}, decors: {}, eggs: {},
  };
  const shops = { Seed: { restockId: 'r9', inventory: [
    { itemType: 'Seed', species: 'Carrot', initialStock: 2 },
    { itemType: 'Seed', species: 'Starweaver', initialStock: 1 },
  ] } };
  const actions = plan(
    snapshot({
      coinsCount: 20000,
      inventory: { items: [{ itemType: 'Seed', species: 'Carrot', quantity: 5 }] },
      garden: { tileObjects: { 0: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 1, mutations: [] }] } } },
    }, shops),
    merge(DEFAULTS.rules, { buy: { on: true, coinReserve: 10000, shops: { seed: { on: true, items: ['starweaver', 'carrot'], maxOwned: 50 } } } }),
    customCatalog,
    { now: 1000, newId: () => 'h1' },
  );
  // Buys Starweaver FIRST (before HarvestCrop & PlantSeed & cheaper Carrot!)
  assert.equal(actions[0].type, 'PurchaseShopItem');
  assert.equal(actions[0].params.item.species, 'Starweaver');
  assert.equal(actions[1].type, 'PurchaseShopItem');
  assert.equal(actions[1].params.item.species, 'Carrot');
});

test('plans event shop, expansion, crystals, mutation potions, wishing well, and pet teams', () => {
  const customCatalog = {
    plants: { Carrot: { name: 'Carrot', price: 10, sell: 100 } },
    items: {
      EventWand: { name: 'Event Wand', price: 250, maxOwned: 5 },
      RainbowPotion: { name: 'Rainbow Potion', grantedMutation: 'Rainbow' },
      StrengthCrystalShard: { name: 'Strength Shard' },
    },
    decors: {
      SeedSilo: { name: 'Seed Silo', upgrades: [{ from: 10, to: 20, dust: 50 }] },
    },
    pets: {}, eggs: {},
  };
  const shops = {
    seasonalEvent: { restockId: 'ev1', inventory: [{ itemType: 'Tool', toolId: 'EventWand', initialStock: 1 }] },
  };
  const snap = snapshot({
    coinsCount: 50000,
    magicDustCount: 100,
    petSlots: [{ id: 'p1', petSpecies: 'Worm', hunger: 500 }],
    petTeams: [{ id: 't-dawn', name: 'Dawn Team', petIds: ['p9'] }],
    inventory: {
      storages: [{ decorId: 'SeedSilo', capacitySlots: 10, items: [] }],
      items: [
        { itemType: 'Tool', toolId: 'StrengthCrystalShard', quantity: 1 },
        { itemType: 'Tool', toolId: 'RainbowPotion', quantity: 1 },
      ],
    },
    garden: {
      tileObjects: { 0: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 999999, mutations: [] }] } },
      boardwalkTileObjects: {},
    },
  }, shops);
  snap.weather = 'Dawn';
  const actions = plan(
    snap,
    merge(DEFAULTS.rules, {
      harvest: { on: false }, sell: { on: false }, plant: { on: false }, feed: { on: false },
      eggs: { hatch: false, grow: false },
      buy: { on: true, coinReserve: 0, shops: { event: { on: true, items: [], maxOwned: 5 } } },
      expand: { on: true, silo: true },
      crystals: { on: true, autoPlace: true, autoFuse: true, fuseBelowMin: 60, types: ['Strength'] },
      potions: { on: true, species: [], mutations: ['Rainbow'], preferRipe: false },
      well: { on: true, intervalMin: 30, offerCrop: false },
      petTeams: { on: true, weatherTeamId: 't-dawn', weathers: ['Dawn'] },
    }),
    customCatalog,
    { now: 60 * 60_000, lastWishAt: 0, newId: () => 'id' },
  );
  const types = actions.map((a) => a.type);
  assert.ok(types.includes('PurchaseShopItem'), 'should buy from event shop');
  assert.ok(types.includes('UpgradeSeedSilo'), 'should expand SeedSilo');
  assert.ok(types.includes('PlaceCrystal'), 'should place Strength crystal');
  assert.ok(types.includes('MutationPotion'), 'should apply Rainbow potion');
  assert.ok(types.includes('Wish'), 'should make a wish at the Wishing Well');
  assert.ok(types.includes('ApplyPetTeam'), 'should switch to Dawn pet team');
});
