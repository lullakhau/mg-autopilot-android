// The autopilot's brain. Pure: given a snapshot and the rules, list the commands that would
// move the garden forward, most urgent first. The runner sends only one at a time and replans.
import { DIRT_TILES, INVENTORY_LIMIT, TROUGH_LIMIT } from './state.js';

const PET_HUNGER = {
  worm: 500, snail: 1000, bee: 1500, chicken: 3000, bunny: 750, dragonfly: 250, pig: 50000, cow: 25000,
  turkey: 500, squirrel: 15000, turtle: 100000, goat: 20000, snowfox: 14000, stoat: 10000,
  whitecaribou: 30000, caribou: 30000, pony: 4000, horse: 25000, firehorse: 200000, butterfly: 25000,
  capybara: 150000, peacock: 100000, sheep: 250,
};
export const HATCH_BELOW = 90;
const STORAGE_UPGRADES = {
  PetHutch: 'UpgradePetHutch', SeedSilo: 'UpgradeSeedSilo', DecorShed: 'UpgradeDecorShed', ToolShack: 'UpgradeToolShack',
};

export function sellRules(sell) {
  const kept = (p) => sell.keepSpecies.includes(p.species) || (p.mutations ?? []).some((m) => sell.keepMutations.includes(m));
  const required = sell.on ? sell.requireMutations : [];
  const min = sell.on ? sell.minMutations : 0;
  const ready = (p) => (sell.onlySpecies.length > 0 && !sell.onlySpecies.includes(p.species)) ||
    ((p.mutations ?? []).length >= min && required.every((m) => (p.mutations ?? []).includes(m)));
  const waits = (p) => sell.waitForRequired && !kept(p) && !ready(p);
  // A "never pick or sell" mutation leaves the crop on its plant, even when pets are hungry.
  const stays = (p) => (p.mutations ?? []).some((m) => sell.keepMutations.includes(m));
  return { kept, ready, waits, stays };
}

export function plan(snap, rules, catalog, { now = Date.now(), food = new Set(), held = new Set(), newId }) {
  const out = [];
  const add = (key, label, type, params = {}, extra = {}) => out.push({ key, label, type, params, ...extra });
  const inv = snap.inventory;
  const name = (cat, id) => catalog[cat]?.[id]?.name ?? id;
  const isLocked = (item) => snap.locked.has(item.id) || snap.locked.has(item.species ?? item.petSpecies);
  const { kept: protectedCrop, ready, waits, stays } = sellRules(rules.sell);
  const ours = (id) => food.has(id) || held.has(id);
  const value = (p) => (catalog.plants[p.species]?.sell ?? 0) * (1 + (p.mutations?.length ?? 0) * 10) * ((p.size ?? p.scale ?? 1));
  const cheapestFirst = [...inv.produce].sort((a, b) => value(a) - value(b));
  const space = () => inv.count < INVENTORY_LIMIT;
  const hasStack = (list, field, id) => list.some((i) => i[field] === id);
  const move = (from, to, itemId) => ({ from, to, itemId });

  const dietOf = (pet) => catalog.pets[pet.petSpecies]?.diet ?? [];
  const activeDiet = new Set(snap.pets.flatMap(dietOf));

  // 1. Feed hungry pets with the cheapest crop that is safe to give away.
  const focusIds = new Set(Array.isArray(rules.feed.focusPets) ? rules.feed.focusPets : []);
  const hungryNoFood = [];
  if (rules.feed.on || focusIds.size > 0) {
    const used = new Set();
    // Focused pets (explicitly enabled by the user) are always served first.
    const petOrder = [...snap.pets].sort((a, b) => Number(focusIds.has(b.id)) - Number(focusIds.has(a.id)));
    for (const pet of petOrder) {
      const isFocused = focusIds.has(pet.id);
      if (!isFocused && !rules.feed.on) continue;
      const max = catalog.pets[pet.petSpecies]?.maxHunger ?? PET_HUNGER[String(pet.petSpecies).toLowerCase()];
      const hunger = pet.hunger ?? 0;
      const needsFood = max && (isFocused || rules.feed.feedToMax ? hunger < max - 0.5 : (hunger / max) * 100 < rules.feed.belowPercent);
      if (!needsFood) continue;
      const crop = cheapestFirst.find((p) =>
        !used.has(p.id) && dietOf(pet).includes(p.species) && !protectedCrop(p) && (!isLocked(p) || ours(p.id)));
      if (!crop) {
        if (dietOf(pet).length > 0 && (isFocused || rules.feed.autoGrowFood)) hungryNoFood.push(pet);
        continue;
      }
      used.add(crop.id);
      const who = pet.name || name('pets', pet.petSpecies);
      if (snap.locked.has(crop.id)) {
        add(`unlock:${crop.id}`, `Unlock ${name('plants', crop.species)} to feed ${who}`, 'ToggleLockItem', { itemId: crop.id }, { food: crop.id });
      } else if (!isLocked(crop)) {
        add(`feed:${pet.id}:${crop.id}`, `Feed ${who} a ${name('plants', crop.species)}`, 'FeedPet', { petItemId: pet.id, cropItemId: crop.id });
      }
    }
  }

  // 1b. If a hungry equipped pet has no food in the bag, automatically source the best diet food:
  //     harvest ripe crop -> plant bag seed -> buy best affordable seed from shop.
  const foodHarvestKeys = new Set();
  const reservedFoodTiles = new Set();
  const bestFoodRank = (sp) => catalog.plants[sp]?.sell ?? catalog.plants[sp]?.price ?? 0;
  if (hungryNoFood.length > 0) {
    const freeTiles = [];
    for (let t = 0; t < DIRT_TILES; t++) if (!snap.occupied.has(t)) freeTiles.push(t);
    let usedFree = 0;
    const queuedBuySpecies = new Set();
    const handledDiets = new Set();
    const seedShop = snap.shops.find((s) => String(s.key).toLowerCase() === 'seed');

    for (const pet of hungryNoFood) {
      const isFocused = focusIds.has(pet.id);
      const diet = dietOf(pet);
      const who = pet.name || name('pets', pet.petSpecies);
      // Skip if an earlier hungry pet with an overlapping diet already triggered sourcing.
      if (diet.some((sp) => handledDiets.has(sp))) continue;

      // Rank the pet's full diet: 1st best -> 2nd best -> 3rd best -> ...
      const rankedDiet = [...new Set(diet)].sort(
        (a, b) => bestFoodRank(b) - bestFoodRank(a) || (catalog.plants[a]?.price ?? 0) - (catalog.plants[b]?.price ?? 0),
      );
      const usableDiet = rankedDiet.filter((sp) => !rules.sell.keepSpecies.includes(sp));
      const choiceLabel = (sp) => {
        const idx = rankedDiet.indexOf(sp);
        if (idx === 1) return ' (2nd best)';
        if (idx === 2) return ' (3rd best)';
        return idx > 2 ? ` (#${idx + 1} best)` : '';
      };

      // 1) Look for an already-ripe, non-protected crop in order: 1st best -> 2nd best -> 3rd best.
      const ripeMatches = [];
      let hasGrowing = false;
      for (const plant of snap.plants) {
        for (const slot of plant.slots) {
          if (!usableDiet.includes(slot.species) || slot.preserved || stays(slot) || rules.harvest.skipSpecies.includes(slot.species)) continue;
          if (slot.endTime && slot.endTime <= now) ripeMatches.push({ tile: plant.tile, ...slot });
          else hasGrowing = true;
        }
      }
      if (ripeMatches.length > 0 && space()) {
        ripeMatches.sort((a, b) => rankedDiet.indexOf(a.species) - rankedDiet.indexOf(b.species));
        const pick = ripeMatches[0];
        const key = `harvest:${pick.tile}:${pick.slotId}:${pick.endTime}`;
        foodHarvestKeys.add(key);
        add(key, `Harvest ${name('plants', pick.species)}${choiceLabel(pick.species)} for hungry ${who}`, 'HarvestCrop',
          { slot: pick.tile, slotsIndex: pick.slotId, cropItemId: newId() });
        handledDiets.add(pick.species);
        continue;
      }

      // 2) Already growing in the garden: wait for it rather than buying/planting duplicates.
      if (hasGrowing) {
        usableDiet.forEach((sp) => handledDiets.add(sp));
        continue;
      }

      // 3) Plant the highest-ranked available seed in the bag (1st -> 2nd -> 3rd best).
      const bagSeed = usableDiet
        .filter((sp) => !rules.plant.never.includes(sp))
        .find((sp) => inv.seeds.some((s) => s.species === sp && (s.quantity ?? 1) > 0));
      if (bagSeed) {
        if (usedFree < freeTiles.length) {
          const tile = freeTiles[usedFree++];
          reservedFoodTiles.add(tile);
          add(`foodplant:${tile}:${bagSeed}`, `Plant ${name('plants', bagSeed)}${choiceLabel(bagSeed)} for hungry ${who}`, 'PlantSeed', { slot: tile, species: bagSeed });
          handledDiets.add(bagSeed);
        }
        continue;
      }

      // 4) Buy the highest-ranked available, affordable seed in stock (1st -> 2nd -> 3rd best).
      if (seedShop) {
        const bestId = usableDiet.find((sp) => {
          if (rules.plant.never.includes(sp) || queuedBuySpecies.has(sp)) return false;
          const shopItem = seedShop.items.find((i) => (!i.itemType || i.itemType === 'Seed') && i.id === sp && i.remaining > 0);
          if (!shopItem) return false;
          const info = catalog.plants[sp];
          if (!(info?.price > 0)) return false;
          // Explicitly focused pets can spend down to the seed price; automatic feeding honors coinReserve.
          const minCoins = isFocused ? info.price : info.price + rules.buy.coinReserve;
          if (snap.coins < minCoins) return false;
          if (!space() && !hasStack(inv.seeds, 'species', sp)) return false;
          return true;
        });
        if (bestId) {
          const shopItem = seedShop.items.find((i) => (!i.itemType || i.itemType === 'Seed') && i.id === bestId && i.remaining > 0);
          const info = catalog.plants[bestId];
          queuedBuySpecies.add(bestId);
          handledDiets.add(bestId);
          add(`foodbuy:${seedShop.key}:${bestId}:${seedShop.restockId}:${shopItem.remaining}`,
            `Buy ${info.name} (${info.price} coins)${choiceLabel(bestId)} for hungry ${who}`,
            'PurchaseShopItem', { shop: seedShop.key, viewMode: 'list', item: { itemType: 'Seed', species: bestId } });
        }
      }
    }
  }

  // 2. Hatch ready eggs.
  // Pets stay in the bag, so hatching leaves room for crops or everything would stall.
  if (rules.eggs.hatch && inv.count < HATCH_BELOW) {
    for (const egg of snap.eggs.filter((e) => e.maturedAt && e.maturedAt <= now)) {
      add(`hatch:${egg.tile}:${egg.maturedAt}`, `Hatch ${name('eggs', egg.eggId)}`, 'HatchEgg', { slot: egg.tile });
    }
  }

  // 2b. Buy from shops IMMEDIATELY (high priority, before slow harvesting/planting)
  //     so rare restocked seeds & eggs are sniped before shops restock or sell out.
  if (rules.buy.on) {
    const catFor = { Seed: 'plants', Egg: 'eggs', Tool: 'items', Decor: 'decors' };
    const idField = { Seed: 'species', Egg: 'eggId', Tool: 'toolId', Decor: 'decorId' };
    const invFor = { Seed: inv.seeds, Egg: inv.eggs, Tool: inv.tools, Decor: inv.decors };
    const storeFor = { Seed: 'SeedSilo', Tool: 'ToolShack', Decor: 'DecorShed' };
    const buyCandidates = [];
    for (const shop of snap.shops) {
      const shopKey = String(shop.key).toLowerCase();
      const rule = rules.buy.shops[shop.key] ?? rules.buy.shops[shopKey];
      if (!rule?.on) continue;
      const allowLower = new Set((rule.items ?? []).map((x) => String(x).toLowerCase()));
      for (const item of shop.items) {
        const info = catalog[catFor[item.itemType]]?.[item.id];
        const field = idField[item.itemType];
        // No known coin price means the reserve cannot be honoured, so it is left alone.
        if (!field || item.remaining <= 0 || !(info?.price > 0)) continue;
        if (allowLower.size && !allowLower.has(String(item.id).toLowerCase())) continue;
        if (snap.coins - info.price < rules.buy.coinReserve) continue;
        const stacked = [...invFor[item.itemType], ...(snap.storages[storeFor[item.itemType]]?.items ?? [])];
        const owned = stacked.filter((s) => s[field] === item.id).reduce((n, s) => n + (s.quantity ?? 1), 0) +
          (item.itemType === 'Decor' && snap.storages[item.id] ? 1 : 0);
        const cap = rule.maxOwned > 0 ? Math.min(rule.maxOwned, info.maxOwned ?? Infinity) : (info.maxOwned ?? Infinity);
        if (owned >= cap || (info.oneTime && owned >= 1)) continue;
        if (!space() && !hasStack(invFor[item.itemType], field, item.id)) continue;
        buyCandidates.push({ shop, item, info, field });
      }
    }
    // Snipe rarest / highest-value items first!
    buyCandidates.sort((a, b) => (b.info.price ?? 0) - (a.info.price ?? 0));
    for (const { shop, item, info, field } of buyCandidates) {
      add(`buy:${shop.key}:${item.id}:${shop.restockId}:${item.remaining}`, `Buy ${info.name} (${info.price} coins)`,
        'PurchaseShopItem', { shop: shop.key, viewMode: 'list', item: { itemType: item.itemType, [field]: item.id } });
    }
  }

  // 3. Sort hatched pets: keepers go to the hutch, the rest are sold.
  if (rules.pets.sell && catalog.pets && Object.keys(catalog.pets).length) {
    const hutch = snap.storages.PetHutch;
    const inTeams = new Set(snap.petTeams.flatMap((t) => t.petIds ?? []));
    const owned = [...inv.pets, ...(hutch?.items ?? []), ...snap.pets];
    const best = new Set();
    for (const species of new Set(owned.map((p) => p.petSpecies))) {
      owned.filter((p) => p.petSpecies === species)
        .sort((a, b) => (b.targetScale ?? 0) - (a.targetScale ?? 0) || (b.xp ?? 0) - (a.xp ?? 0))
        .slice(0, rules.pets.keepPerSpecies).forEach((p) => best.add(p.id));
    }
    let hutchRoom = hutch ? snap.capacity('PetHutch') - hutch.items.length : 0;
    for (const pet of inv.pets) {
      const info = catalog.pets[pet.petSpecies];
      const keep = !info?.rarity || isLocked(pet) || pet.name || inTeams.has(pet.id) || best.has(pet.id) ||
        (pet.mutations ?? []).length > 0 || rules.pets.keepRarities.includes(info.rarity);
      if (!keep) {
        add(`sellpet:${pet.id}`, `Sell ${name('pets', pet.petSpecies)}`, 'SellPet', { itemId: pet.id });
      } else if (hutchRoom > 0) {
        hutchRoom--;
        add(`hutch:${pet.id}`, `Move ${name('pets', pet.petSpecies)} to the hutch`, 'MoveItem', move('inventory', 'PetHutch', pet.id));
      }
    }
  }

  // Pets may still need a crop that is waiting for mutations, when the bag has no spare food.
  let hungry = rules.feed.on ? Math.max(1, rules.feed.foodReserve) -
    inv.produce.filter((p) => activeDiet.has(p.species) && !protectedCrop(p) && (!isLocked(p) || ours(p.id))).length : 0;

  const ripe = [];
  for (const plant of snap.plants) {
    for (const slot of plant.slots) {
      if (slot.endTime && slot.endTime <= now && !slot.preserved && !rules.harvest.skipSpecies.includes(slot.species)) {
        if (stays(slot)) continue;
        const storm = rules.harvest.holdInWeather && snap.weather && !['Sunny', 'Clear'].includes(snap.weather);
        if ((storm || waits(slot)) && !(activeDiet.has(slot.species) && hungry-- > 0)) continue;
        ripe.push({ tile: plant.tile, ...slot });
      }
    }
  }

  // 4. Keep the feeding trough stocked.
  const trough = snap.storages.FeedingTrough;
  if (rules.feed.on && rules.feed.fillTrough && trough && trough.items.length < TROUGH_LIMIT) {
    const crop = cheapestFirst.find((p) => activeDiet.has(p.species) && !isLocked(p) && !protectedCrop(p));
    if (crop) add(`trough:${crop.id}`, `Put a ${name('plants', crop.species)} in the trough`, 'MoveItem', move('inventory', 'FeedingTrough', crop.id));
  }

  // 5. Sell crops once the harvest is in (or the bag is full), after locking what must be kept.
  if (rules.sell.on && inv.produce.length && (!space() || !rules.harvest.on || !ripe.length)) {
    const unprotected = inv.produce.filter((p) => protectedCrop(p) && !isLocked(p));
    for (const p of unprotected) {
      add(`lock:${p.id}`, `Lock ${name('plants', p.species)} so it is not sold`, 'ToggleLockItem', { itemId: p.id });
    }
    // Lock crops that lack a required mutation, and release our lock once the rules allow a sale.
    const hold = inv.produce.filter((p) => !protectedCrop(p) && !ready(p) && !isLocked(p));
    for (const p of hold) {
      add(`hold:${p.id}`, `Hold back a ${name('plants', p.species)} (missing a required mutation)`, 'ToggleLockItem', { itemId: p.id }, { held: p.id });
    }
    for (const p of inv.produce) {
      if (held.has(p.id) && snap.locked.has(p.id) && !protectedCrop(p) && ready(p)) {
        add(`release:${p.id}`, `Unlock a ${name('plants', p.species)} that may now be sold`, 'ToggleLockItem', { itemId: p.id }, { release: p.id });
      }
    }
    const reserve = [];
    if (rules.feed.on && rules.feed.foodReserve > 0) {
      let have = inv.produce.filter((p) => activeDiet.has(p.species) && !protectedCrop(p) && ((ours(p.id) && snap.locked.has(p.id)) || hold.includes(p))).length;
      for (const p of cheapestFirst) {
        if (have >= rules.feed.foodReserve) break;
        if (!activeDiet.has(p.species) || isLocked(p) || protectedCrop(p) || !ready(p)) continue;
        have++;
        reserve.push(p);
        add(`lock:${p.id}`, `Set aside a ${name('plants', p.species)} as pet food`, 'ToggleLockItem', { itemId: p.id }, { food: p.id });
      }
    }
    // Sell-all takes every unlocked crop, so it waits until every lock above shows in the game.
    const sellable = inv.produce.filter((p) => !isLocked(p));
    if (!unprotected.length && !hold.length && !reserve.length && sellable.length && (!space() || sellable.length >= rules.sell.minBatch)) {
      add(`sell:${sellable[0].id}:${sellable.length}`, `Sell ${sellable.length} crops`, 'SellAllCrops');
    }
  }

  // 6. Harvest.
  if (rules.harvest.on && space()) {
    for (const c of ripe) {
      const key = `harvest:${c.tile}:${c.slotId}:${c.endTime}`;
      if (foodHarvestKeys.has(key)) continue;
      add(key, `Harvest ${name('plants', c.species)}`, 'HarvestCrop',
        { slot: c.tile, slotsIndex: c.slotId, cropItemId: newId() });
    }
  }

  const free = [];
  for (let t = 0; t < DIRT_TILES && free.length < DIRT_TILES; t++) {
    if (!snap.occupied.has(t) && !reservedFoodTiles.has(t)) free.push(t);
  }

  // 7. Grow eggs.
  let eggTiles = 0;
  if (rules.eggs.grow) {
    const want = Math.max(0, rules.eggs.slots - snap.eggs.length);
    let left = want;
    for (const egg of inv.eggs) {
      for (let n = 0; n < (egg.quantity ?? 1) && left > 0 && eggTiles < free.length; n++, left--) {
        const tile = free[eggTiles++];
        add(`grow:${tile}`, `Grow ${name('eggs', egg.eggId)}`, 'GrowEgg', { slot: tile, eggId: egg.eggId });
      }
    }
    // Hold room for eggs that have not been bought yet.
    if (rules.buy.on && rules.buy.shops.egg?.on) eggTiles = Math.max(eggTiles, want);
  }

  // 8. Plant: pet food that is missing, then your priority list, then the priciest seed.
  if (rules.plant.on) {
    const growing = new Set(snap.plants.map((p) => p.species));
    const rank = (s) => {
      if (activeDiet.has(s.species) && !growing.has(s.species)) return -1;
      const i = rules.plant.priority.indexOf(s.species);
      return i < 0 ? rules.plant.priority.length : i;
    };
    const seeds = inv.seeds.filter((s) => !rules.plant.never.includes(s.species))
      .sort((a, b) => rank(a) - rank(b) || (catalog.plants[b.species]?.price ?? 0) - (catalog.plants[a.species]?.price ?? 0));
    let room = Math.max(0, rules.plant.maxPlants - snap.plants.length);
    let i = eggTiles;
    for (const seed of seeds) {
      for (let n = 0; n < (seed.quantity ?? 1) && room > 0 && i < free.length; n++, room--) {
        const tile = free[i++];
        add(`plant:${tile}`, `Plant ${name('plants', seed.species)}`, 'PlantSeed', { slot: tile, species: seed.species });
      }
    }
  }

  // 9. Housekeeping.
  const stock = [
    ['silo', 'SeedSilo', inv.seeds, 'species'],
    ['shed', 'DecorShed', inv.decors, 'decorId'],
    ['shack', 'ToolShack', inv.tools.filter((t) => !t.id), 'toolId'],
  ];
  for (const [flag, storage, items, field] of stock) {
    if (!rules.stock[flag] || !snap.storages[storage]) continue;
    for (const item of items) {
      if (hasStack(snap.storages[storage].items, field, item[field])) {
        add(`stock:${storage}:${item[field]}`, `Store ${item[field]}`, 'MoveItem', move('inventory', storage, item[field]));
      }
    }
  }
  if (rules.upgrades.on) {
    for (const [id, type] of Object.entries(STORAGE_UPGRADES)) {
      if (!snap.storages[id]) continue;
      const next = catalog.decors[id]?.upgrades?.find((u) => u.to > snap.capacity(id));
      if (next && next.dust > 0 && snap.dust >= next.dust) add(`upgrade:${id}:${next.to}`, `Upgrade ${name('decors', id)}`, type);
    }
  }
  if (rules.water.on && inv.tools.some((t) => t.toolId === 'WateringCan' && t.quantity > 0)) {
    const slowest = snap.plants.flatMap((p) => p.slots.map((s) => ({ tile: p.tile, ...s })))
      .filter((s) => s.endTime - now > 5 * 60_000).sort((a, b) => b.endTime - a.endTime)[0];
    if (slowest) add(`water:${slowest.tile}:${slowest.endTime}`, `Water ${name('plants', slowest.species)}`, 'WaterPlant', { slot: slowest.tile });
  }
  return out;
}
