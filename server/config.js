// Settings, saved to data/config.json (which also holds your login cookie).
import fs from 'node:fs';
import path from 'node:path';
import { randomRoom } from './protocol.js';

export const DEFAULTS = {
  cookie: '',
  room: '',
  autoConnect: true,
  yieldMinutes: 10,
  autopilot: false,
  actionDelayMs: 700,
  rules: {
    harvest: { on: true, skipSpecies: [], holdInWeather: false },
    sell: { on: true, keepMutations: ['Gold', 'Rainbow'], keepSpecies: [], requireMutations: [], waitForRequired: true, minMutations: 0, onlySpecies: [], minBatch: 0 },
    plant: { on: true, priority: [], never: [], maxPlants: 200 },
    feed: { on: true, belowPercent: 70, feedToMax: true, foodReserve: 5, fillTrough: true, autoGrowFood: true, focusPets: [] },
    eggs: { hatch: true, grow: true, slots: 10 },
    buy: {
      on: true,
      coinReserve: 10000,
      shops: {
        seed: { on: true, items: [], maxOwned: 50 },
        egg: { on: true, items: [], maxOwned: 20 },
        tool: { on: false, items: [], maxOwned: 10 },
        decor: { on: false, items: [], maxOwned: 1 },
        event: { on: false, items: [], maxOwned: 10 },
      },
    },
    // Selling pets cannot be undone, so it starts switched off.
    pets: { sell: false, keepRarities: ['Legendary', 'Mythic', 'Mythical', 'Divine', 'Celestial'], keepPerSpecies: 1 },
    stock: { silo: false, shed: false, shack: false },
    upgrades: { on: false },
    expand: { on: false, silo: true, hutch: true, shack: true, shed: true },
    crystals: {
      on: false,
      autoPlace: true,
      autoFuse: true,
      fuseBelowMin: 60,
      types: ['Strength', 'XP', 'Hunger', 'RainWard', 'SnowWard', 'ThunderWard'],
    },
    potions: {
      on: false,
      species: [],
      mutations: ['Rainbow', 'Gold', 'Dawncharged', 'Ambercharged', 'Thundercharged', 'Frozen'],
      preferRipe: false,
    },
    well: { on: false, intervalMin: 60, offerCrop: false },
    petTeams: {
      on: false,
      defaultTeamId: '',
      weatherTeamId: '',
      hatchTeamId: '',
      weathers: ['Dawn', 'Amber Moon', 'Thunderstorm'],
    },
    water: { on: false },
    capture: {
      dawn: { on: false, thresholdPct: 80, zones: [], useCleanser: false, disconnectOpposite: false },
      amber: { on: false, thresholdPct: 80, zones: [], useCleanser: false, disconnectOpposite: false },
    },
  },
  alerts: {
    enabled: false,
    sound: true,
    quietStart: '23:00',
    quietEnd: '07:00',
    weather: ['Dawn', 'Amber Moon'],
    lowHungerPct: 25,
    bagFullAt: 92,
  },
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Overlays [patch] on [base], keeping only known keys with the same kind of value. */
export function merge(base, patch) {
  const out = structuredClone(base);
  if (!isObject(patch)) return out;
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.hasOwn(base, k)) continue;
    const b = base[k];
    if (isObject(b)) out[k] = merge(b, v);
    else if (Array.isArray(b)) {
      if (Array.isArray(v)) {
        out[k] = k === 'zones' ? v.filter((x) => Number.isInteger(x) && x >= 0 && x < 200) : v.filter((x) => typeof x === 'string');
      }
    }
    else if (typeof b === 'number') { if (Number.isFinite(v) && v >= 0) out[k] = v; }
    else if (typeof v === typeof b) out[k] = v;
  }
  return out;
}

export class Config {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'config.json');
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {
      // A damaged file must not be silently replaced by defaults.
      if (e.code !== 'ENOENT') throw new Error(`Cannot read ${this.file}: ${e.message}`);
    }
    this.value = merge(DEFAULTS, saved);
    if (!this.value.room) this.value.room = randomRoom();
    this.save();
  }

  update(patch) {
    this.value = merge(this.value, patch);
    this.value.actionDelayMs = Math.max(400, this.value.actionDelayMs);
    this.save();
  }

  save() {
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.value, null, 2), { mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  /** What the web page is allowed to see: everything but the cookie itself. */
  public() {
    const { cookie, ...rest } = this.value;
    return { ...rest, hasCookie: Boolean(cookie) };
  }
}
