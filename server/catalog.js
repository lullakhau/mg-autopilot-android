// Item names, prices, mutations, abilities, weathers and pet diets from the community Magic Garden API, cached on disk.
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://mg-api.ariedam.fr';
const CATEGORIES = ['plants', 'pets', 'items', 'eggs', 'decors', 'weathers', 'abilities'];

export const emptyCatalog = () => ({
  plants: {}, pets: {}, items: {}, eggs: {}, decors: {}, weathers: {}, abilities: {}, mutations: {},
});

export function parseCategory(category, root) {
  const out = {};
  for (const [id, o] of Object.entries(root ?? {})) {
    if (!o || typeof o !== 'object') continue;
    if (category === 'plants') {
      out[id] = {
        name: o.crop?.name ?? o.seed?.name ?? id,
        price: o.seed?.coinPrice ?? o.seed?.price ?? o.coinPrice ?? null,
        rarity: o.seed?.rarity ?? null,
        sell: o.crop?.baseSellPrice ?? null,
        maxSizeMultiplier: o.crop?.maxSizeMultiplier ?? 1,
        sprite: o.crop?.sprite ?? o.seed?.sprite ?? null,
        seedSprite: o.seed?.sprite ?? null,
        plantSprite: o.plant?.sprite ?? null,
        eligibleShops: Array.isArray(o.seed?.eligibleShops) ? o.seed.eligibleShops : [],
      };
    } else if (category === 'mutations') {
      out[id] = {
        name: o.name ?? id,
        coinMultiplier: typeof o.coinMultiplier === 'number' ? o.coinMultiplier : 1,
        sprite: o.sprite ?? null,
        group: o.group ?? null,
      };
    } else if (category === 'abilities') {
      out[id] = {
        name: o.name ?? id,
        color: o.color ?? null,
        gradient: o.gradient ?? null,
      };
    } else {
      out[id] = {
        name: o.name ?? id,
        price: o.coinPrice ?? o.price ?? null,
        rarity: o.rarity ?? null,
        sprite: o.sprite ?? null,
        color: o.color ?? null,
        diet: Array.isArray(o.diet) ? o.diet : [],
        maxHunger: o.coinsToFullyReplenishHunger ?? null,
        maxScale: typeof o.maxScale === 'number' ? o.maxScale : null,
        hoursToMature: typeof o.hoursToMature === 'number' ? o.hoursToMature : null,
        maturitySellPrice: typeof o.maturitySellPrice === 'number' ? o.maturitySellPrice : null,
        hatchSeconds: o.secondsToHatch ?? o.hatchDurationSeconds ?? o.hatchTimeSeconds ?? null,
        faunaSpawnWeights: category === 'eggs' && o.faunaSpawnWeights && typeof o.faunaSpawnWeights === 'object' ? o.faunaSpawnWeights : {},
        grantedMutation: o.grantedMutation ?? null,
        clearsMutationGroups: Array.isArray(o.clearsMutationGroups) ? o.clearsMutationGroups : [],
        eligibleShops: Array.isArray(o.eligibleShops) ? o.eligibleShops : [],
        oneTime: o.isOneTimePurchase === true,
        maxOwned: o.maxInventoryQuantity ?? null,
        upgrades: (o.upgrades ?? []).map((u) => ({ from: u.fromCapacitySlots ?? 0, to: u.toCapacitySlots, dust: u.cost?.dustQuantity ?? 0 }))
          .sort((a, b) => a.to - b.to),
      };
    }
  }
  return out;
}

export class Catalog {
  constructor(dir) {
    this.file = path.join(dir, 'catalog.json');
    this.data = emptyCatalog();
    this.error = null;
  }

  get ready() { return ['plants', 'pets', 'items', 'eggs', 'decors'].every((c) => Object.keys(this.data[c]).length > 0); }

  async load() {
    try { this.data = { ...emptyCatalog(), ...JSON.parse(await fs.readFile(this.file, 'utf8')) }; } catch { /* first run */ }
    await this.refresh();
  }

  async refresh() {
    this.error = null;
    await Promise.all([
      ...CATEGORIES.map(async (c) => {
        try {
          const res = await fetch(`${BASE}/data/${c}`, { signal: AbortSignal.timeout(30_000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const parsed = parseCategory(c, await res.json());
          if (Object.keys(parsed).length) this.data[c] = parsed;
        } catch (e) {
          if (['plants', 'pets', 'items', 'eggs', 'decors'].includes(c)) {
            this.error = `Game catalogue (${c}) unavailable: ${e.message}`;
          }
        }
      }),
      (async () => {
        try {
          const res = await fetch(`${BASE}/DATA/mutations`, { signal: AbortSignal.timeout(30_000) });
          if (!res.ok) return;
          const parsed = parseCategory('mutations', await res.json());
          if (Object.keys(parsed).length) this.data.mutations = parsed;
        } catch { /* fallback multipliers remain active */ }
      })(),
    ]);
    await fs.writeFile(this.file, JSON.stringify(this.data)).catch(() => {});
  }
}
