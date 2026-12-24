// Keeps the raw room/game trees up to date and turns them into one flat snapshot.
import { applyPatch } from './patch.js';

export const INVENTORY_LIMIT = 100;
export const TROUGH_LIMIT = 9;
export const DIRT_TILES = 200;
const BASE_CAPACITY = 10;
const ROOM_PATH = /^\/data\/(players\/\d+|roomId|roomSessionId|hostPlayerId|gameVotes|chat|selectedGame)(\/.*)?$/;

const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);

export class GameState {
  constructor() { this.reset(); }

  reset() {
    this.room = null;
    this.game = null;
    this.selfId = '';
    this.crystalsReadAtMs = 0;
  }

  welcome(msg, selfId) {
    this.selfId = selfId;
    this.room = msg.fullState?.data ?? null;
    this.game = msg.fullState?.child?.data ?? null;
    this.crystalsReadAtMs = Date.now();
  }

  patch(patches) {
    let crystalChanged = false;
    for (const p of list(patches)) {
      if (typeof p.path !== 'string') continue;
      if (p.path.toLowerCase().includes('crystal')) crystalChanged = true;
      if (this.room && ROOM_PATH.test(p.path)) this.room = applyPatch(this.room, p.path, p.value, p.op);
      else if (this.game && p.path.startsWith('/child/')) {
        this.game = applyPatch(this.game, p.path.slice('/child'.length), p.value, p.op);
      }
    }
    if (crystalChanged) this.crystalsReadAtMs = Date.now();
  }

  me() { return list(this.room?.players).find((p) => p.id === this.selfId) ?? null; }

  mySlot() {
    const me = this.me();
    const dbId = me?.discordUserId ?? me?.databaseUserId;
    const slots = Array.isArray(this.game?.userSlots) ? this.game.userSlots : [];
    const owns = (s) => s && [s.userId, s.playerId, s.data?.playerId].includes(this.selfId);
    const sameAccount = (s) => s && dbId && [s.discordUserId, s.databaseUserId, s.data?.userId].includes(dbId);
    let index = slots.findIndex(owns);
    if (index < 0) index = slots.findIndex(sameAccount);
    return index < 0 ? null : { index, slot: slots[index] };
  }

  snapshot() {
    const mine = this.mySlot();
    if (!mine?.slot?.data) return null;
    const data = mine.slot.data;
    const inv = data.inventory ?? {};
    const items = list(inv.items);
    const of = (type) => items.filter((i) => i.itemType === type);
    const tiles = data.garden?.tileObjects ?? {};
    const boardwalk = data.garden?.boardwalkTileObjects ?? {};

    const plants = [];
    const eggs = [];
    const decors = [];
    const crystals = [];
    const occupied = new Set();
    for (const [key, obj] of Object.entries(tiles)) {
      if (!obj) continue;
      const tile = Number(key);
      occupied.add(tile);
      if (obj.objectType === 'plant') {
        plants.push({
          tile,
          species: obj.species,
          slots: list(obj.slots).map((s, i) => ({
            slotId: s.slotId ?? i,
            species: s.species ?? obj.species,
            startTime: s.startTime ?? 0,
            endTime: s.endTime ?? 0,
            size: s.size ?? null,
            mutations: strings(s.mutations),
            preserved: s.preserved === true,
          })),
        });
      } else if (obj.objectType === 'egg') {
        eggs.push({ tile, eggId: obj.eggId, plantedAt: obj.plantedAt ?? 0, maturedAt: obj.maturedAt ?? 0 });
      } else if (obj.objectType === 'decor' && obj.decorId) {
        decors.push({ tileType: 'Dirt', tile, decorId: obj.decorId, rotation: obj.rotation ?? 0 });
      } else if (obj.objectType === 'crystal' && obj.crystalType) {
        crystals.push({
          type: obj.crystalType,
          tileType: 'Dirt',
          localTileIndex: tile,
          remainingSeconds: Number(obj.remainingActiveSeconds ?? obj.remainingSeconds ?? 0),
        });
      }
    }
    for (const [key, obj] of Object.entries(boardwalk)) {
      if (!obj) continue;
      const tile = Number(key);
      if (obj.objectType === 'decor' && obj.decorId) {
        decors.push({ tileType: 'Boardwalk', tile, decorId: obj.decorId, rotation: obj.rotation ?? 0 });
      } else if (obj.objectType === 'crystal' && obj.crystalType) {
        crystals.push({
          type: obj.crystalType,
          tileType: 'Boardwalk',
          localTileIndex: tile,
          remainingSeconds: Number(obj.remainingActiveSeconds ?? obj.remainingSeconds ?? 0),
        });
      }
    }

    const storages = {};
    for (const s of list(inv.storages)) {
      storages[s.decorId] = { items: list(s.items), capacity: s.capacitySlots ?? null, level: s.capacityLevel ?? 0 };
    }

    // Tools pinned to the tool ring stay in the inventory but take no bag slot.
    const toolRingIds = list(inv.toolRing).map((r) => r.id ?? r.toolId).filter(Boolean);
    const ring = new Set(toolRingIds);
    const pinned = Math.min(5, of('Tool').filter((t) => ring.has(t.id ?? t.toolId)).length);

    const shops = Object.entries(this.game.shops ?? {}).map(([key, shop]) => {
      const entry = data.shopPurchases?.[key];
      const current = shop.restockId == null || entry?.restockId === shop.restockId;
      const bought = current ? entry?.purchases ?? {} : {};
      return {
        key,
        restockId: shop.restockId ?? null,
        deadlineMs: shop.deadlineMs ?? null,
        items: list(shop.inventory).map((i) => {
          const id = i.species ?? i.toolId ?? i.eggId ?? i.decorId;
          const initialStock = i.initialStock ?? 0;
          const purchased = bought[id] ?? 0;
          return {
            itemType: i.itemType,
            id,
            initialStock,
            purchased,
            remaining: Math.max(0, initialStock - purchased),
          };
        }).filter((i) => i.id),
      };
    });

    const playersList = list(this.room?.players).map((p) => ({
      id: p.id,
      name: p.name ?? '',
      isConnected: p.isConnected !== false,
      coins: p.coinsCount ?? 0,
      color: p.cosmetic?.color ?? p.color ?? 'Purple',
    }));

    const chatMessages = list(this.room?.chat?.messages ?? this.room?.chat)
      .slice(-80)
      .map((m) => ({
        timestamp: m.timestamp ?? m.createdAt ?? Date.now(),
        playerId: m.playerId ?? m.senderId ?? '',
        playerName: m.playerName ?? m.senderName ?? '',
        message: String(m.message ?? m.text ?? ''),
      }))
      .filter((m) => m.message);

    const activityLogs = list(data.activityLogs)
      .slice(-60)
      .map((l, idx) => ({
        id: l.id ?? `act-${idx}-${l.timestamp ?? 0}`,
        timestamp: l.timestamp ?? Date.now(),
        action: l.action ?? l.type ?? '',
        petName: l.petName ?? '',
        petSpecies: l.petSpecies ?? '',
        params: l.params && typeof l.params === 'object' ? l.params : {},
      }));

    return {
      playerId: this.selfId,
      playerName: this.me()?.name ?? '',
      roomId: this.room?.roomId ?? '',
      hostPlayerId: this.room?.hostPlayerId ?? '',
      players: playersList.filter((p) => p.isConnected).length,
      playersList,
      chatMessages,
      activityLogs,
      slotIndex: mine.index,
      coins: data.coinsCount ?? 0,
      dust: data.magicDustCount ?? 0,
      weather: this.game.weather ?? null,
      pets: list(data.petSlots),
      plants,
      eggs,
      decors,
      crystals,
      crystalsReadAtMs: this.crystalsReadAtMs,
      occupied,
      inventory: {
        seeds: of('Seed'), eggs: of('Egg'), produce: of('Produce'), pets: of('Pet'),
        tools: of('Tool'), decors: of('Decor'), plants: of('Plant'),
        toolRingIds,
        count: items.length - pinned,
      },
      storages,
      capacity: (id) => storages[id]?.capacity ?? BASE_CAPACITY,
      locked: new Set(strings(inv.favoritedItemIds)),
      petTeams: list(data.petTeams),
      shops,
    };
  }
}
