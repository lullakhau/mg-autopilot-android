// Sends the planner's first workable command, waits for the game to answer, and repeats.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { plan } from './planner.js';

const REPEAT_MS = 8000;
const BLOCK_MS = 10 * 60_000;
const MAX_TRIES = 3;

export class Runner {
  constructor({ client, config, catalog, dir, log }) {
    Object.assign(this, { client, config, catalog, log });
    this.foodFile = path.join(dir, 'pet-food.json');
    // Crops we locked ourselves as pet food; locks you made are never touched.
    try { this.food = new Set(JSON.parse(fs.readFileSync(this.foodFile, 'utf8'))); } catch { this.food = new Set(); }
    // Crops locked because they lack a required mutation.
    this.heldFile = path.join(dir, 'held.json');
    try { this.held = new Set(JSON.parse(fs.readFileSync(this.heldFile, 'utf8'))); } catch { this.held = new Set(); }
    this.memory = new Map();
    this.busy = false;
    this.queue = [];
    this.done = 0;
    this.pausedUntil = 0;
    this.lastWishAt = 0;
    this.lastTeamId = '';
    this.stats = {
      startedAt: Date.now(),
      harvests: 0,
      sells: 0,
      plants: 0,
      feeds: 0,
      purchases: 0,
      hatches: 0,
      errors: 0,
      lastSellAt: null,
    };
  }

  resetStats() {
    this.stats = {
      startedAt: Date.now(),
      harvests: 0,
      sells: 0,
      plants: 0,
      feeds: 0,
      purchases: 0,
      hatches: 0,
      errors: 0,
      lastSellAt: null,
    };
  }

  start() {
    const loop = async () => {
      let nextDelay = this.config.value.actionDelayMs * (0.8 + Math.random() * 0.4);
      try {
        const sentType = await this.step();
        // Fast-burst when sniping in-stock shop items so multiple restocked seeds/eggs buy quickly!
        if (sentType === 'PurchaseShopItem') nextDelay = 180;
      } catch (e) {
        this.log('error', `Autopilot: ${e.message}`);
      }
      this.timer = setTimeout(loop, nextDelay);
    };
    loop();
  }

  stop() { clearTimeout(this.timer); }

  preview(now = Date.now()) {
    const snap = this.client.state.snapshot();
    if (!snap) return [];
    return plan(snap, this.config.value.rules, this.catalog.data, {
      now,
      food: this.food,
      held: this.held,
      newId: () => crypto.randomUUID(),
      lastWishAt: this.lastWishAt,
      lastTeamId: this.lastTeamId,
    });
  }

  async step(now = Date.now()) {
    if (this.busy) return;
    this.queue = this.preview(now);
    // A command that is no longer proposed has worked, so its retry count starts over.
    const proposed = new Set(this.queue.map((a) => a.key));
    for (const [key, m] of this.memory) if (!proposed.has(key) && m.tries > 0) this.memory.delete(key);
    if (!this.config.value.autopilot) return;
    if (this.pausedUntil && now < this.pausedUntil) return;
    this.pausedUntil = 0;
    const action = this.queue.find((a) => {
      const m = this.memory.get(a.key);
      return !m || now >= m.until;
    });
    if (!action) return;

    const memory = this.memory.get(action.key);
    const tries = memory && now - memory.at < BLOCK_MS ? memory.tries + 1 : 1;
    if (tries > MAX_TRIES) {
      this.memory.set(action.key, { at: now, tries: 0, until: now + BLOCK_MS });
      this.log('warn', `The game is not accepting "${action.label}". Skipping it for 10 minutes.`);
      return;
    }
    this.memory.set(action.key, { at: now, tries, until: now + REPEAT_MS });

    this.busy = true;
    try {
      if (action.food && action.key.startsWith('lock:')) this.remember(action.food);
      if (action.held) this.hold(action.held, true);
      const isBuy = action.type === 'PurchaseShopItem';
      const changed = this.nextState(isBuy ? 700 : 2500);
      const result = await this.client.command(action.type, action.params);
      if (result.ok) {
        this.done++;
        if (action.type === 'HarvestCrop') this.stats.harvests++;
        else if (action.type === 'SellAllCrops') { this.stats.sells++; this.stats.lastSellAt = Date.now(); }
        else if (action.type === 'PlantSeed') this.stats.plants++;
        else if (action.type === 'FeedPet') this.stats.feeds++;
        else if (action.type === 'PurchaseShopItem') this.stats.purchases++;
        else if (action.type === 'HatchEgg') this.stats.hatches++;
        else if (action.type === 'Wish') this.lastWishAt = Date.now();
        else if (action.type === 'ApplyPetTeam') this.lastTeamId = action.params?.teamId ?? '';
        if (action.release) this.forget(action.release);
        this.log('info', action.label);
        await changed;
        return action.type;
      } else {
        this.stats.errors++;
        this.log('warn', `${action.label} failed (${result.code || 'rejected'})`);
        this.memory.set(action.key, { at: now, tries, until: now + (isBuy ? 10_000 : 60_000) });
      }
    } finally {
      this.busy = false;
    }
    return null;
  }

  /** Clears backoff for pet food actions and immediately triggers a planning step. */
  kickFood() {
    for (const key of [...this.memory.keys()]) {
      if (key.startsWith('foodbuy:') || key.startsWith('foodplant:') || key.startsWith('harvest:')) {
        this.memory.delete(key);
      }
    }
    this.step().catch((e) => this.log('error', `Autopilot: ${e.message}`));
  }

  /** Resolves on the next state update, so the next plan sees what this command did. */
  nextState(timeoutMs = 2500) {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.client.off('state', done); resolve(); };
      const timer = setTimeout(done, timeoutMs);
      this.client.on('state', done);
    });
  }

  hold(id, on) {
    if (on) this.held.add(id); else this.held.delete(id);
    while (this.held.size > 500) this.held.delete(this.held.values().next().value);
    fs.writeFileSync(this.heldFile, JSON.stringify([...this.held]));
  }

  /** The lock on this item is no longer ours to undo. */
  forget(id) {
    this.food.delete(id);
    this.hold(id, false);
  }

  remember(id) {
    this.food.add(id);
    while (this.food.size > 500) this.food.delete(this.food.values().next().value);
    fs.writeFileSync(this.foodFile, JSON.stringify([...this.food]));
  }
}
