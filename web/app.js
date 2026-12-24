// Magic Garden Autopilot — Liquid Glass UI
// Everything from the game is written with textContent, never as HTML.
let view = null;
let catalog = {};
let tab = 'Home';
let rulesTab = 'Summary';
let moreView = 'Hub'; // 'Hub' | 'Calculator' | 'Weather' | 'Room' | 'History' | 'Account'
let drawn = '';
let lastRoute = '';
let picked = null;
let announced = null;
let captureMode = 'dawn';

// Calculator state
const calcState = { species: '', size: 100, colorMut: 'Rainbow', extras: ['Frozen', 'Amberbound'], players: 1, query: '', rarity: null };
// Local YYYY-MM-DD (matches wxState.tzOffsetMin instead of UTC)
const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Weather prediction state
const wxState = {
  dateStr: localDateStr(),
  tzOffsetMin: -new Date().getTimezoneOffset(),
  mode: 'forecast',
  hidden: new Set(),
  live: null,
  probeMin: null, // 0..1440 when user drags/clicks the scrubber line
};
let wxDragging = false;
// Room / public rooms cache
let publicRooms = [];
let publicRoomsLoaded = false;
// Storage crops filter/sort state
const storageState = { query: '', sort: 'value' };
// Pets filter state (MG-AriesMod)
const petFilter = { query: '', ability: '' };
let logFilter = 'all';
// Accent theme customizer (matches web.rar ACCENT_SWATCHES — default Emerald)
const ACCENTS = {
  emerald: ['#22c55e', '#3fd48a', 'rgba(34, 197, 94, 0.30)'],
  iris: ['#8b6cff', '#a78bfa', 'rgba(139, 108, 255, 0.30)'],
  mint: ['#3fd48a', '#2dd4bf', 'rgba(63, 212, 138, 0.30)'],
  rose: ['#ff5f87', '#fb7185', 'rgba(255, 95, 135, 0.30)'],
  amber: ['#f4b942', '#fbbf24', 'rgba(244, 185, 66, 0.30)'],
  sky: ['#4cb8ff', '#38bdf8', 'rgba(76, 184, 255, 0.30)'],
  coral: ['#ff7a59', '#fb923c', 'rgba(255, 122, 89, 0.30)'],
  teal: ['#32c5c5', '#2dd4bf', 'rgba(50, 197, 197, 0.30)'],
};
function applyAccent(key) {
  const chosen = ACCENTS[key] ?? ACCENTS.emerald;
  const root = document.documentElement.style;
  root.setProperty('--accent', chosen[0]);
  root.setProperty('--accent-2', chosen[1]);
  root.setProperty('--accent-glow', chosen[2]);
  try { localStorage.setItem('mg-accent', ACCENTS[key] ? key : 'emerald'); } catch { /* ignore */ }
}
try { applyAccent(localStorage.getItem('mg-accent') || 'emerald'); } catch { applyAccent('emerald'); }

const $ = (s) => document.querySelector(s);
const TABS = ['Home', 'Garden', 'Pets', 'Shops', 'Storage', 'Rules', 'More'];
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(shapes, size = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.85');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (!Array.isArray(shapes)) return svg;
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

const ICONS = {
  Home: [['path', { d: 'M3 10.5 12 3l9 7.5' }], ['path', { d: 'M5.5 9.8V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.8' }], ['path', { d: 'M9.5 21v-5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21' }]],
  Garden: [['path', { d: 'M12 22v-9' }], ['path', { d: 'M12 13C12 8.2 15.6 4.5 20 4.5c0 4.5-3.5 8.5-8 8.5Z' }], ['path', { d: 'M12 16c0-3.8-3-6.8-7-6.8 0 3.8 3 6.8 7 6.8Z' }]],
  Pets: [['circle', { cx: '7.5', cy: '9.5', r: '1.8' }], ['circle', { cx: '12', cy: '6.8', r: '1.8' }], ['circle', { cx: '16.5', cy: '9.5', r: '1.8' }], ['path', { d: 'M8 16.8c0-2.5 1.8-4.3 4-4.3s4 1.8 4 4.3c0 1.9-1.4 2.7-2.6 2.3-.9-.3-1.9-.3-2.8 0-1.2.4-2.6-.4-2.6-2.3Z' }]],
  Shops: [['path', { d: 'M4 9.5h16l-1.2 9.5a2 2 0 0 1-2 1.8H7.2a2 2 0 0 1-2-1.8L4 9.5Z' }], ['path', { d: 'M8.5 9.5V7a3.5 3.5 0 0 1 7 0v2.5' }]],
  Storage: [['path', { d: 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z' }], ['path', { d: 'M4 7.5 12 12l8-4.5' }], ['path', { d: 'M12 12v9' }]],
  Rules: [['path', { d: 'M4 7h10' }], ['circle', { cx: '17', cy: '7', r: '2.5' }], ['path', { d: 'M10 17h10' }], ['circle', { cx: '7', cy: '17', r: '2.5' }]],
  More: [['rect', { x: '4', y: '4', width: '6.5', height: '6.5', rx: '2' }], ['rect', { x: '13.5', y: '4', width: '6.5', height: '6.5', rx: '2' }], ['rect', { x: '4', y: '13.5', width: '6.5', height: '6.5', rx: '2' }], ['rect', { x: '13.5', y: '13.5', width: '6.5', height: '6.5', rx: '2' }]],
  Calc: [['rect', { x: '5', y: '3', width: '14', height: '18', rx: '2.5' }], ['path', { d: 'M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01' }]],
  Weather: [['path', { d: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 9 3.5 3.5 0 0 0 7 18Z' }]],
  Room: [['path', { d: 'M16 18v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 16.5V18' }], ['circle', { cx: '10', cy: '7.5', r: '3' }], ['path', { d: 'M19 18v-1.5a3 3 0 0 0-2-2.8M16.5 5.2a3 3 0 0 1 0 5.6' }]],
  History: [['path', { d: 'M12 7v5l3 2' }], ['circle', { cx: '12', cy: '12', r: '8.5' }]],
  Log: [['path', { d: 'M8 6h12' }], ['path', { d: 'M8 12h12' }], ['path', { d: 'M8 18h12' }], ['circle', { cx: '4.5', cy: '6', r: '1', fill: 'currentColor', stroke: 'none' }], ['circle', { cx: '4.5', cy: '12', r: '1', fill: 'currentColor', stroke: 'none' }], ['circle', { cx: '4.5', cy: '18', r: '1', fill: 'currentColor', stroke: 'none' }]],
  Account: [['circle', { cx: '12', cy: '8', r: '3.6' }], ['path', { d: 'M5 19.5c.7-3.4 3.4-5.5 7-5.5s6.3 2.1 7 5.5' }]],
  Sun: [['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41' }]],
  Moon: [['path', { d: 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a7 7 0 1 0 11 11Z' }]],
};

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}
const card = (title, ...kids) => el('section', { className: 'card' }, el('h2', {}, title), ...kids);
const wide = (title, ...kids) => Object.assign(card(title, ...kids), { className: 'card wide' });
const info = (cat, id) => catalog[cat]?.[id] ?? {};
const label = (cat, id) => info(cat, id).name ?? id ?? '?';
const icon = (cat, id) => (info(cat, id).sprite ? el('img', { src: info(cat, id).sprite, alt: '' }) : null);
const num = (n) => Intl.NumberFormat('en', { notation: Math.abs(n) >= 1e6 ? 'compact' : 'standard' }).format(n ?? 0);
const numFull = (n) => Math.round(n ?? 0).toLocaleString('en-US');
const until = (ms) => {
  const s = Math.round((ms - Date.now()) / 1000);
  if (s <= 0) return 'ready';
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};
const formatSecs = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  if (s <= 0) return 'Expired';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
};
const rarityBadge = (r) => (r ? el('span', { className: `rarity-badge r-${r}` }, r) : null);
const row = (cat, id, main, sub, action) =>
  el('li', {}, icon(cat, id), el('div', { className: 'grow' }, el('div', {}, main), sub && el('small', { className: 'dim' }, sub)), action);
const rows = (list, empty) => (list.length ? el('ul', {}, list) : el('p', { className: 'dim' }, empty));
const progressBar = (pct, tone = '') => {
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  return el('div', { className: `bar ${tone}` }, fill);
};

/* ---------- Pricing / Strength / Dust Engine (ported from web.rar) ---------- */
const FALLBACK_MUT_VAL = {
  Gold: 25, Rainbow: 50, Wet: 2, Chilled: 2, Frozen: 6, Thunderstruck: 5,
  Dawnlit: 4, Dawnbound: 7, Dawncharged: 7, Ambershine: 6, Amberlit: 6, Amberbound: 10, Ambercharged: 10,
};
const GROWTH_MUTS = new Set(['Gold', 'Rainbow']);
const RARITY_DUST = { Common: 1, Uncommon: 2, Rare: 5, Legendary: 10, Mythic: 50, Mythical: 50, Divine: 50, Celestial: 50 };

const mutVal = (m) => catalog.mutations?.[m]?.coinMultiplier ?? FALLBACK_MUT_VAL[m] ?? 1;
const sizeMult = (size, maxMult) => 1 + ((maxMult || 1) - 1) * ((Math.max(50, Math.min(100, size ?? 60)) - 50) / 50);
const friendsMult = (players) => 1 + (Math.max(1, Math.min(6, players || 1)) - 1) * 0.1;
function mutMult(muts) {
  let growth = 1;
  let sum = 0;
  let cnt = 0;
  for (const m of muts ?? []) {
    const v = mutVal(m);
    if (GROWTH_MUTS.has(m)) {
      if (m === 'Rainbow' || growth === 1) growth = v;
    } else if (v > 1) { sum += v; cnt++; }
  }
  return growth * (1 + sum - cnt);
}
function cropSellPrice(species, size, muts, players = 1) {
  const p = info('plants', species);
  if (!p.sell || p.sell <= 0) return null;
  return Math.round(p.sell * sizeMult(size, p.maxSizeMultiplier ?? 1) * mutMult(muts) * friendsMult(players));
}
function petMaxStr(targetScale, maxScale) {
  if (maxScale > 1 && targetScale > 1) return Math.max(80, Math.min(100, Math.trunc(80 + (20 * (targetScale - 1)) / (maxScale - 1))));
  return 80;
}
function petStr(xp, targetScale, maxScale, hours) {
  const max = petMaxStr(targetScale ?? 1, maxScale ?? 1);
  if (!hours || hours <= 0) return max;
  const comp = Math.min(Math.trunc(((xp ?? 0) / (hours * 3600)) * 30), 30);
  return Math.max(0, Math.min(max, Math.max(0, max - 30) + comp));
}
function petSellPrice(pet) {
  const e = info('pets', pet.petSpecies);
  if (!e.maturitySellPrice) return null;
  const max = petMaxStr(pet.targetScale ?? 1, e.maxScale ?? 1);
  const str = petStr(pet.xp ?? 0, pet.targetScale ?? 1, e.maxScale ?? 1, e.hoursToMature ?? 1);
  let mult = 1;
  for (const m of pet.mutations ?? []) mult *= mutVal(m);
  return Math.round(e.maturitySellPrice * (str / max) * (pet.targetScale ?? 1) * mult);
}
function petDustValue(pet) {
  const e = info('pets', pet.petSpecies);
  if (!e.name && !e.rarity) return null;
  const rMult = RARITY_DUST[e.rarity] ?? 1;
  const mMult = pet.mutations?.includes('Rainbow') ? 50 : pet.mutations?.includes('Gold') ? 25 : 1;
  const max = petMaxStr(pet.targetScale ?? 1, e.maxScale ?? 1);
  const str = petStr(pet.xp ?? 0, pet.targetScale ?? 1, e.maxScale ?? 1, e.hoursToMature ?? 1);
  return Math.floor(100 * rMult * mMult * ((str * (pet.targetScale ?? 1)) / max));
}
function activeStrengthBonus(g) {
  if (!g?.crystals?.length) return 0;
  const elapsed = g.crystalsReadAtMs ? Math.max(0, Math.floor((Date.now() - g.crystalsReadAtMs) / 1000)) : 0;
  return g.crystals.filter((c) => c.type === 'Strength' && (c.remainingSeconds - elapsed) > 0).length * 20;
}

/* ---------- Mutation UI helpers ---------- */
const MUTATIONS = {
  Colour: ['Gold', 'Rainbow'],
  Weather: ['Wet', 'Chilled', 'Frozen', 'Thunderstruck', 'Thundercharged'],
  Moon: ['Dawnlit', 'Ambershine', 'Dawncharged', 'Ambercharged'],
};
const NAMES = { Ambershine: 'Amberlit', Dawncharged: 'Dawnbound', Ambercharged: 'Amberbound' };
const SHORT = { Gold: 'G', Rainbow: 'R', Wet: 'W', Chilled: 'C', Frozen: 'F', Thunderstruck: 'T', Thundercharged: 'Tc', Dawnlit: 'Dl', Ambershine: 'Al', Dawncharged: 'Db', Ambercharged: 'Ab' };
const chip = (m) => el('span', { className: `chip m-${m}` }, NAMES[m] ?? m);
const badge = (m) => el('b', { className: `badge m-${m}` }, SHORT[m] ?? '?');
const chips = (list) => (list?.length ? el('span', { className: 'chips' }, list.map(chip)) : null);

/* ---------- Pet Ability Chips (ported from web.rar abilityColors/Formatter) ---------- */
const ABILITY_FALLBACK_COLORS = {
  goldgranter: '#FFD54F',
  rainbowgranter: '#CE93D8',
  coinfinder: '#FFD54F',
  seedfinder: '#81C784',
  xphunger: '#64B5F6',
  egghatcher: '#FFB74D',
  produceeater: '#F06292',
};
function abilityLabel(id) {
  return catalog.abilities?.[id]?.name || String(id).replace(/([a-z])([A-Z])/g, '$1 $2');
}
function abilityChip(id) {
  const entry = catalog.abilities?.[id];
  const node = el('span', { className: 'ability-chip' }, abilityLabel(id));
  const stops = entry?.gradient?.colorStops;
  if (Array.isArray(stops) && stops.length >= 2) {
    const sorted = [...stops].sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
    const grad = sorted.map((s) => `${s.color} ${Math.round((s.offset ?? 0) * 100)}%`).join(', ');
    node.style.background = `linear-gradient(${entry.gradient.angleDegrees ?? 90}deg, ${grad})`;
    node.style.color = '#121016';
    node.style.borderColor = 'rgba(255,255,255,0.45)';
  } else {
    const color = entry?.color || ABILITY_FALLBACK_COLORS[String(id).toLowerCase()] || 'var(--accent)';
    node.style.color = color;
    node.style.backgroundColor = `color-mix(in srgb, ${color} 18%, transparent)`;
    node.style.borderColor = `color-mix(in srgb, ${color} 45%, transparent)`;
  }
  return node;
}
const abilityChips = (list) => (Array.isArray(list) && list.length
  ? el('div', { className: 'ability-chips' }, list.filter((x) => typeof x === 'string' && x.trim()).map(abilityChip))
  : null);
function formatAbilityParams(params = {}) {
  const parts = [];
  if (params.coins) parts.push(`+${numFull(Number(params.coins) || 0)} coins`);
  if (params.xp) parts.push(`+${numFull(Number(params.xp) || 0)} XP`);
  if (params.mutation) parts.push(`applied ${params.mutation}`);
  if (params.harvestedCropSpecies) parts.push(`harvested ${params.harvestedCropSpecies}`);
  if (params.growSlotSpecies) parts.push(`on ${params.growSlotSpecies}`);
  if (params.targetPetName || params.targetPetSpecies) parts.push(`boosted ${params.targetPetName || params.targetPetSpecies}`);
  if (params.extraPetSpecies) parts.push(`spawned ${params.extraPetSpecies}`);
  if (params.seedSpecies) parts.push(`found ${params.seedSpecies} seed`);
  if (params.petsAffectedCount > 0) parts.push(`${params.petsAffectedCount} pet(s)`);
  if (params.eggsAffectedCount > 0) parts.push(`${params.eggsAffectedCount} egg(s)`);
  if (params.growSlotsAffectedCount > 0) parts.push(`${params.growSlotsAffectedCount} crop(s)`);
  if (params.cropsRefundedCount > 0) parts.push(`${params.cropsRefundedCount} crop(s) refunded`);
  return parts.join(' • ');
}

/* ---------- Web Audio Alarm Chime (from web.rar AlarmOverlay) ---------- */
function playAlarmChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.14 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.4);
    });
  } catch { /* audio blocked */ }
}

/* ---------- Dark Obsidian Theme (locked) ---------- */
document.documentElement.dataset.theme = 'dark';
try { localStorage.removeItem('mg-theme'); } catch { /* ignore */ }
const effectiveTheme = () => 'dark';

/* ---------- Morphe Spotify Liquid Glass Nav Bar (exact Spring + SDF optics) ---------- */
class Spring {
  constructor(stiffness, dampingRatio, initial = 0) {
    this.k = stiffness;
    this.z = dampingRatio;
    this.x = initial;
    this.v = 0;
    this.target = initial;
  }
  snap(val) { this.x = val; this.target = val; this.v = 0; }
  step(dt) {
    const c = 2 * this.z * Math.sqrt(this.k);
    const a = -this.k * (this.x - this.target) - c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
  settled(eps = 0.025) {
    return Math.abs(this.x - this.target) < eps && Math.abs(this.v) < eps * 8;
  }
}

// Exact rubberBand curve from LiquidGlassLens (max = 28px, factor = 0.55)
function rubberBand(offset, limit = 28, factor = 0.55) {
  if (offset === 0) return 0;
  const a = Math.abs(offset);
  return Math.sign(offset) * (1 - 1 / ((a * factor) / limit + 1)) * limit;
}

// Exact SDF rounded-rect optical rim renderer ported from Morphe LENS_SHADER
let lensCanvas = null;
let lastLensDrawKey = '';
function renderLensOptics(width, height, isDark) {
  if (!lensCanvas) return;
  const pad = 4;
  const qW = Math.round(width / 4) * 4;
  const qH = Math.round(height / 4) * 4;
  const cw = Math.max(40, qW + pad * 2);
  const ch = Math.max(30, qH + pad * 2);
  const key = `${cw}x${ch}:${isDark ? 'd' : 'l'}`;
  if (key === lastLensDrawKey) return;
  lastLensDrawKey = key;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  lensCanvas.width = Math.max(1, Math.round(cw * dpr));
  lensCanvas.height = Math.max(1, Math.round(ch * dpr));
  const ctx = lensCanvas.getContext('2d');
  if (!ctx) return;

  const W = lensCanvas.width;
  const H = lensCanvas.height;
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const hx = (qW * 0.5) * dpr;
  const hy = (qH * 0.5) * dpr;
  const radius = Math.min(hx, hy);
  const cx = W * 0.5;
  const cy = H * 0.5;
  const bezel = Math.max(8 * dpr, Math.min(hx, hy) * 0.62);
  const innerRadius = Math.max(4 * dpr, bezel * 0.42);
  // Directional light from Morphe shader: normalize(-0.45, -0.9)
  const lLen = Math.hypot(-0.45, -0.9);
  const lx = -0.45 / lLen;
  const ly = -0.9 / lLen;
  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-4)));
    return t * t * (3 - 2 * t);
  };
  const sdRR = (px, py) => {
    const qx = Math.abs(px) - hx + radius;
    const qy = Math.abs(py) - hy + radius;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  };
  const e = 0.75 * dpr;
  const specGain = isDark ? 0.85 : 0.98;
  const rimWidth = Math.max(1.2 * dpr, 2.2 * dpr);

  for (let y = 0; y < H; y++) {
    const py = y + 0.5 - cy;
    for (let x = 0; x < W; x++) {
      const px = x + 0.5 - cx;
      const d = sdRR(px, py);
      if (d > 1.2 * dpr) continue;
      // Outer alpha coverage anti-aliasing
      const cov = Math.max(0, Math.min(1, 0.5 - d / dpr));
      if (cov <= 0.002) continue;

      // Central-difference SDF surface normal
      let nx = sdRR(px + e, py) - sdRR(px - e, py);
      let ny = sdRR(px, py + e) - sdRR(px, py - e);
      const nLen = Math.hypot(nx, ny) || 1e-4;
      nx /= nLen; ny /= nLen;

      // Spherical bezel curve: 1 - sqrt(1 - t^2)
      const t = Math.max(0, Math.min(1, 1 + d / bezel));
      const bend = 1 - Math.sqrt(Math.max(0, 1 - t * t));
      const rim = smoothstep(0.48, 1.0, t);
      const dotL = nx * lx + ny * ly;
      const spec = Math.pow(Math.max(dotL, 0), 2.2) + 0.52 * Math.pow(Math.max(-dotL, 0), 2.2);
      const sideGlare = rim * Math.pow(Math.abs(nx), 3.0) * (isDark ? 0.42 : 0.55);
      const outerHairline = 1 - smoothstep(0, rimWidth, Math.abs(d));

      // Subtle chromatic dispersion fringe driven by c.x * c.y quadrant
      const disp = bend * ((px * py) / Math.max(1, hx * hy)) * (isDark ? 0.36 : 0.24);
      let r = 255 * (rim * spec * specGain + sideGlare + outerHairline * (isDark ? 0.52 : 0.72));
      let g = 255 * (rim * spec * specGain + sideGlare + outerHairline * (isDark ? 0.50 : 0.72));
      let b = 255 * (rim * spec * specGain + sideGlare + outerHairline * (isDark ? 0.56 : 0.76));

      if (Math.abs(disp) > 0.01) {
        r += Math.max(0, disp) * 190;
        b += Math.max(0, -disp) * 210;
        g += Math.abs(disp) * 40;
      }

      // Inner dark meniscus depth ring (gives authentic thick curved glass edge)
      const inner = (1 - smoothstep(0, innerRadius, -d)) * (isDark ? 0.42 : 0.14);
      const lower = smoothstep(0, hy, py) * rim * (isDark ? 0.26 : 0.12);
      let alpha = Math.max(
        (rim * spec * 0.62 + sideGlare * 0.55 + outerHairline * (isDark ? 0.72 : 0.85) + Math.abs(disp) * 0.32),
        inner + lower,
      ) * cov;

      // Darken lower inner rim softly when not strongly lit
      const shadeMix = Math.max(0, (inner + lower) - (rim * spec * 0.45 + outerHairline * 0.5));
      if (shadeMix > 0) {
        const keep = Math.max(0, 1 - shadeMix * 1.45);
        r *= keep; g *= keep; b *= keep;
      }

      const idx = (y * W + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      data[idx + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
    }
  }
  ctx.putImageData(img, 0, 0);
}

let navLens = null;
const navButtons = new Map();
let scrubbing = false;
let suppressClick = false;
let navAnimRaf = 0;
let navLastTs = 0;
let navEl = null;

// Exact Morphe LiquidGlassLens.<init> spring constants
const xSpring = new Spring(420, 0.68, 0);
const wSpring = new Spring(420, 0.68, 72);
const liftSpring = new Spring(380, 0.55, 1);
const squashSpring = new Spring(560, 0.62, 0);
const barSpring = new Spring(260, 0.86, 1);

function applyNavFrame() {
  if (!navLens || !navEl) return;
  const lift = Math.max(0.95, liftSpring.x);
  const sq = Math.max(-0.22, Math.min(0.28, squashSpring.x));
  // Swell up to ~1.3x height when pressed/dragging; horizontal squash from velocity
  const sx = 1 + (lift - 1) * 0.34 + sq;
  const sy = lift - sq * 0.38;
  const w = Math.max(40, wSpring.x);
  navLens.style.width = `${w.toFixed(2)}px`;
  navLens.style.transform = `translate3d(${xSpring.x.toFixed(2)}px, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  navEl.style.transform = `translate3d(0, 0, 0) scale(${(1 + (1 - barSpring.x) * 0.55).toFixed(4)}, ${barSpring.x.toFixed(4)})`;
  if (lift > 1.035) {
    navEl.classList.add('lens-lifted');
    renderLensOptics(w, navLens.offsetHeight || 50, effectiveTheme() === 'dark');
  } else if (!scrubbing) {
    navEl.classList.remove('lens-lifted');
  }
}

function tickNav(ts) {
  const rawDt = navLastTs ? (ts - navLastTs) / 1000 : 1 / 60;
  navLastTs = ts;
  // Exact sub-stepping from LiquidGlassLens.step (max 0.0333s, step 0.0083s)
  let rem = Math.min(0.0333, Math.max(0.001, rawDt));
  while (rem > 0) {
    const dt = Math.min(0.0083, rem);
    xSpring.step(dt);
    wSpring.step(dt);
    liftSpring.step(dt);
    squashSpring.step(dt);
    barSpring.step(dt);
    rem -= dt;
  }
  applyNavFrame();
  const done = !scrubbing &&
    xSpring.settled(0.04) &&
    wSpring.settled(0.04) &&
    liftSpring.settled(0.004) &&
    squashSpring.settled(0.004) &&
    barSpring.settled(0.003);
  if (done) {
    xSpring.snap(xSpring.target);
    wSpring.snap(wSpring.target);
    liftSpring.snap(1);
    squashSpring.snap(0);
    barSpring.snap(1);
    applyNavFrame();
    navAnimRaf = 0;
    navLastTs = 0;
  } else {
    navAnimRaf = requestAnimationFrame(tickNav);
  }
}

function wakeNav() {
  if (!navAnimRaf) {
    navLastTs = 0;
    navAnimRaf = requestAnimationFrame(tickNav);
  }
}

function positionNavLens(btn, immediate = false) {
  if (!navLens || !btn) return;
  const x = btn.offsetLeft;
  const w = btn.offsetWidth;
  if (immediate) {
    xSpring.snap(x);
    wSpring.snap(w);
    liftSpring.snap(1);
    squashSpring.snap(0);
    barSpring.snap(1);
    applyNavFrame();
  } else {
    xSpring.target = x;
    wSpring.target = w;
    wakeNav();
  }
}
function syncNavActive(immediate = false) {
  for (const [name, btn] of navButtons) {
    const active = name === tab;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  }
  const activeBtn = navButtons.get(tab);
  if (activeBtn) positionNavLens(activeBtn, immediate);
}
function navigate(nextTab, nextMore = null, nextRules = null) {
  tab = nextTab;
  if (nextMore !== null) moreView = nextMore;
  if (nextRules !== null) rulesTab = nextRules;
  if (tab === 'More' && moreView === 'Weather' && !wxState.live) loadWeatherLive();
  if (tab === 'More' && moreView === 'Room' && !publicRoomsLoaded) loadPublicRooms();
  syncNavActive();
  draw(true);
}

function buildNav() {
  const nav = $('#tabs');
  if (!nav) return;
  navEl = nav;
  const surface = el('span', { className: 'nav-surface' });
  surface.setAttribute('aria-hidden', 'true');
  lensCanvas = el('canvas', { className: 'nav-lens-canvas' });
  lensCanvas.setAttribute('aria-hidden', 'true');
  navLens = el('span', { className: 'nav-lens' }, lensCanvas);
  navLens.setAttribute('aria-hidden', 'true');
  const items = TABS.map((name) => {
    const btn = el(
      'button',
      {
        type: 'button',
        className: `nav-item${name === tab ? ' on' : ''}`,
        onclick: () => {
          if (suppressClick) { suppressClick = false; return; }
          // Brief jelly bounce impulse on click (Morphe tap swell)
          liftSpring.v = Math.max(liftSpring.v, 2.2);
          squashSpring.v = 1.6;
          if (name === 'More' && tab === 'More') navigate('More', 'Hub');
          else navigate(name, name === 'More' ? 'Hub' : null);
        },
      },
      svgIcon(ICONS[name], 20),
      el('span', {}, name),
    );
    btn.setAttribute('aria-label', name);
    navButtons.set(name, btn);
    return btn;
  });
  nav.replaceChildren(surface, navLens, ...items);

  let startX = 0;
  let moved = false;
  let hovered = tab;
  let lastX = 0;
  let lastTime = 0;

  const hitAt = (cx) => {
    const r = nav.getBoundingClientRect();
    const x = cx - r.left;
    let best = null;
    let dist = Infinity;
    for (const [name, btn] of navButtons) {
      const d = Math.abs(x - (btn.offsetLeft + btn.offsetWidth / 2));
      if (d < dist) { dist = d; best = { name, btn }; }
    }
    return best;
  };

  nav.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    scrubbing = true;
    moved = false;
    startX = e.clientX;
    lastX = e.clientX;
    lastTime = performance.now();
    hovered = tab;
    // Slight anticipation press on pointer down
    barSpring.target = 0.97;
    wakeNav();
  });

  window.addEventListener('pointermove', (e) => {
    if (!scrubbing) return;
    if (!moved && Math.abs(e.clientX - startX) > 4) {
      moved = true;
      nav.classList.add('scrubbing');
      nav.setPointerCapture?.(e.pointerId);
      // Swell into the exact Morphe 1.3x magnifying jelly droplet!
      liftSpring.target = 1.30;
      barSpring.target = 0.965;
      wakeNav();
    }
    if (!moved) return;

    const now = performance.now();
    const dt = Math.max(8, now - lastTime);
    const vx = (e.clientX - lastX) / dt; // px/ms
    lastX = e.clientX;
    lastTime = now;

    const hit = hitAt(e.clientX);
    if (hit) {
      const r = nav.getBoundingClientRect();
      const targetW = hit.btn.offsetWidth + 8;
      const rawX = e.clientX - r.left - targetW / 2;
      const minX = 2;
      const maxX = Math.max(minX, nav.clientWidth - targetW - 2);
      if (rawX < minX) xSpring.target = minX + rubberBand(rawX - minX, 28, 0.55);
      else if (rawX > maxX) xSpring.target = maxX + rubberBand(rawX - maxX, 28, 0.55);
      else xSpring.target = rawX;

      wSpring.target = targetW;
      // Velocity-driven squash/stretch impulse (springs back automatically)
      squashSpring.target = Math.max(-0.1, Math.min(0.22, Math.abs(vx) * 0.16));
      hovered = hit.name;
      for (const [name, btn] of navButtons) btn.classList.toggle('on', name === hovered);
      wakeNav();
    }
  });

  const endDrag = () => {
    if (!scrubbing) return;
    scrubbing = false;
    nav.classList.remove('scrubbing');
    liftSpring.target = 1.0;
    squashSpring.target = 0.0;
    barSpring.target = 1.0;
    if (moved) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      navigate(hovered, hovered === 'More' ? 'Hub' : null);
    } else {
      wakeNav();
    }
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', () => { lastLensDrawKey = ''; syncNavActive(true); });
  requestAnimationFrame(() => syncNavActive(true));
}

/* ---------- Toast, API & Config Helpers ---------- */
function say(content, kind = '') {
  const box = $('#toasts');
  const note = el('div', { className: `toast ${kind}`, role: 'status' }, content);
  box.append(note);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => note.remove(), kind ? 8000 : 5000);
}
async function post(url, body = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (data.error) say(data.error);
  else if (data.ok === false) say(`Action declined: ${data.code}`);
  drawn = '';
  await refresh();
  return data;
}
const act = (type, params = {}) => post('/api/command', { type, params });
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const save = (patch) => post('/api/settings', patch);
const nest = (path, value) => path.split('.').reduceRight((v, k) => ({ [k]: v }), value);
const read = (path) => path.split('.').reduce((o, k) => o?.[k], view.config);

const check = (path, text) => {
  const box = el('input', { type: 'checkbox', checked: Boolean(read(path)) });
  box.onchange = () => save(nest(path, box.checked));
  return el('label', { className: 'check' }, box, el('span', {}, text));
};
const field = (path, text, type = 'number') => {
  const value = read(path);
  const input = el('input', {
    type: type === 'number' ? 'number' : type === 'time' ? 'time' : 'text',
    min: type === 'number' ? 0 : undefined,
    value: Array.isArray(value) ? value.join(', ') : (value ?? ''),
  });
  input.onchange = () => save(nest(path, Array.isArray(value)
    ? input.value.split(',').map((s) => s.trim()).filter(Boolean)
    : type === 'number' ? Number(input.value) : input.value.trim()));
  return el('label', { className: 'field' }, el('span', {}, text), input);
};

async function loadWeatherLive() {
  try {
    const r = await (await fetch('/api/weather')).json();
    wxState.live = r.forecast;
    draw(true);
  } catch { /* ignore */ }
}
async function loadPublicRooms() {
  publicRoomsLoaded = true;
  try {
    const r = await (await fetch('/api/rooms?limit=30')).json();
    publicRooms = r.rooms ?? [];
    draw(true);
  } catch { /* ignore */ }
}

/* ---------- Ctrl+K Command Palette ---------- */
function closeModal() { $('#modal-root').replaceChildren(); }
function openCommandPalette() {
  const input = el('input', { type: 'text', placeholder: 'Jump to screen or toggle automation…', autocomplete: 'off' });
  const list = el('div', { className: 'cmd-list' });
  const commands = [
    ['Home — Overview & dashboard', () => navigate('Home')],
    ['Garden — 2D/3D map & crystals', () => navigate('Garden')],
    ['Pets — Active pets, teams & hutch', () => navigate('Pets')],
    ['Shops — Restock & buy', () => navigate('Shops')],
    ['Storage — Bag & 4 storage buildings', () => navigate('Storage')],
    ['Rules — Summary & Presets', () => navigate('Rules', null, 'Summary')],
    ['Rules — Mutation & sell rules', () => navigate('Rules', null, 'Mutations')],
    ['Rules — Harvest & planting', () => navigate('Rules', null, 'Farming')],
    ['Rules — Pets & eggs', () => navigate('Rules', null, 'Pets & Eggs')],
    ['Rules — Shopping & storage', () => navigate('Rules', null, 'Shopping')],
    ['Rules — Dawn & Amber Capture zones', () => navigate('Rules', null, 'Capture')],
    ['Rules — Alerts & test alarm', () => navigate('Rules', null, 'Alerts')],
    ['Value Calculator — Crop sell math', () => navigate('More', 'Calculator')],
    ['Weather Prediction — 24h timeline', () => navigate('More', 'Weather')],
    ['Room & Chat — Players & emotes', () => navigate('More', 'Room')],
    ['History & Log — Hatches & activity', () => navigate('More', 'History')],
    ['Guide — Help & quick reference', () => navigate('More', 'Guide')],
    ['Account — Login, Demo Mode & room', () => navigate('More', 'Account')],
    ['Load Offline Demo Garden', () => post('/api/demo/load').then(() => navigate('Home'))],
  ];
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const hits = commands.filter(([labelText]) => labelText.toLowerCase().includes(q));
    list.replaceChildren(...hits.map(([text, fn]) => {
      const [main, sub] = text.split(' — ');
      return el('button', { type: 'button', className: 'cmd-item', onclick: () => { closeModal(); fn(); } },
        el('strong', {}, main), el('small', {}, sub ?? ''));
    }));
  };
  input.oninput = render;
  input.onkeydown = (e) => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Enter') list.firstChild?.click();
  };
  const backdrop = el('div', { className: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) closeModal(); } },
    el('div', { className: 'modal-card' }, input, list));
  $('#modal-root').replaceChildren(backdrop);
  render();
  input.focus();
}
$('#cmd-open')?.addEventListener('click', openCommandPalette);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette(); }
  if (e.key === 'Escape' && $('#modal-root')?.children.length) closeModal();
});

/* ---------- Shared Components ---------- */
const AUTOS = [
  ['Harvest', 'rules.harvest.on'], ['Sell', 'rules.sell.on'], ['Plant', 'rules.plant.on'],
  ['Grow eggs', 'rules.eggs.grow'], ['Hatch', 'rules.eggs.hatch'], ['Buy', 'rules.buy.on'],
  ['Event shop', 'rules.buy.shops.event.on'], ['Pet feeding', 'rules.feed.on'], ['Watering', 'rules.water.on'],
  ['Expansion', 'rules.expand.on'], ['Crystals', 'rules.crystals.on'], ['Potions', 'rules.potions.on'],
  ['Wishing Well', 'rules.well.on'], ['Pet teams', 'rules.petTeams.on'],
];

function quickAutosCard() {
  const liveCount = AUTOS.filter(([, p]) => read(p)).length;
  return el('section', { className: 'card wide' },
    el('div', { className: 'autos-head' }, el('h2', {}, 'Quick automations'), el('span', { className: 'autos-count' }, `${liveCount}/${AUTOS.length} active`)),
    el('div', { className: 'autos-grid' }, AUTOS.map(([name, path]) => {
      const on = Boolean(read(path));
      return button(name, () => save(nest(path, !on)), on ? 'auto-pill live' : 'auto-pill');
    })));
}

function zoneTilesFor(centerId) {
  const out = [];
  const bed = Math.floor(centerId / 100) * 100;
  const local = centerId % 100;
  const r = Math.floor(local / 10);
  const c = local % 10;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < 10 && cc >= 0 && cc < 10) out.push(bed + rr * 10 + cc);
    }
  }
  return out;
}

function gardenMap(g, { zonePicker = null } = {}) {
  const dawnZones = new Set((read('rules.capture.dawn.zones') ?? []).flatMap(zoneTilesFor));
  const amberZones = new Set((read('rules.capture.amber.zones') ?? []).flatMap(zoneTilesFor));
  const tile = (t) => {
    const egg = g?.eggs?.find((e) => e.tile === t);
    if (egg) return ['egg', `${label('eggs', egg.eggId)}: ${until(egg.maturedAt)}`];
    const plant = g?.plants?.find((p) => p.tile === t);
    if (!plant) return g?.occupied?.includes(t) ? ['other', 'Decoration'] : ['empty', 'Empty'];
    const muts = [...new Set(plant.slots.flatMap((s) => s.mutations))];
    const ripe = plant.slots.filter((s) => s.endTime <= Date.now());
    const state = !ripe.length ? 'growing' : ripe.some((s) => !s.stays) ? 'ripe' : 'staying';
    return [state, `${label('plants', plant.species)}: ${state}. ${muts.length ? muts.map((m) => NAMES[m] ?? m).join(', ') : 'No mutations'}`, muts];
  };
  const bed = (from) => el('div', { className: 'bed' }, [...Array(100).keys()].map((i) => {
    const tid = from + i;
    const [state, title, muts = []] = tile(tid);
    const plant = g?.plants?.find((p) => p.tile === tid);
    const egg = g?.eggs?.find((e) => e.tile === tid);
    const zoneCls = zonePicker === 'dawn' && dawnZones.has(tid) ? ' zone' : zonePicker === 'amber' && amberZones.has(tid) ? ' zone-amber' : (!zonePicker && dawnZones.has(tid) ? ' zone' : '');
    return el('button', {
      type: 'button',
      className: `tile ${state}${zoneCls}${picked === tid ? ' picked' : ''}`,
      title: `Tile ${tid}. ${title}`,
      onclick: () => {
        if (zonePicker) {
          const path = `rules.capture.${zonePicker}.zones`;
          const cur = read(path) ?? [];
          const next = cur.includes(tid) ? cur.filter((x) => x !== tid) : [...cur, tid];
          save(nest(path, next));
        } else {
          picked = tid;
          draw(true);
        }
      },
    },
    plant && icon('plants', plant.species), egg && icon('eggs', egg.eggId), muts.slice(0, muts.length > 3 ? 2 : 3).map(badge), muts.length > 3 && el('b', { className: 'badge' }, `+${muts.length - 2}`));
  }));
  const present = new Map();
  let mapTotalValue = 0;
  let mapRipeValue = 0;
  let mapCropCount = 0;
  const now = Date.now();
  for (const p of g?.plants ?? []) {
    for (const s of p.slots) {
      mapCropCount++;
      const v = cropSellPrice(s.species, s.size ?? 60, s.mutations, g.players) ?? 0;
      mapTotalValue += v;
      if (s.endTime && s.endTime <= now) mapRipeValue += v;
    }
    for (const m of new Set(p.slots.flatMap((s) => s.mutations))) present.set(m, (present.get(m) ?? 0) + 1);
  }
  const valuePills = !zonePicker && g && el('span', { className: 'map-value-pills' },
    el('span', { className: 'map-val-pill gold tabular', title: `${numFull(mapTotalValue)} coins across ${mapCropCount} crop(s)` }, `Map value: ${num(mapTotalValue)}c`),
    mapRipeValue > 0 && el('span', { className: 'map-val-pill good tabular', title: `${numFull(mapRipeValue)} coins ready to harvest now` }, `Ripe: ${num(mapRipeValue)}c`));
  return el('section', { className: 'card wide' },
    el('h2', {}, zonePicker ? `Click a tile to toggle a 3×3 ${zonePicker} capture zone` : 'Your garden at a glance', valuePills),
    el('div', { className: 'beds' }, bed(0), bed(100)),
    el('p', { className: 'legend' }, ['ripe', 'growing', 'staying', 'egg', 'empty'].map((s) => el('span', {}, el('i', { className: `tile ${s}` }), s))),
    !zonePicker && el('p', { className: 'legend' }, present.size
      ? [...present].map(([m, n]) => el('span', {}, badge(m), `${NAMES[m] ?? m} (${n})`))
      : 'No mutations in the garden yet.'),
    !zonePicker && g && inspector(g));
}

function inspector(g) {
  let inner;
  if (picked === null) inner = el('p', { className: 'dim' }, 'Tap a tile to inspect it.');
  else {
    const egg = g.eggs.find((e) => e.tile === picked);
    const plant = g.plants.find((p) => p.tile === picked);
    if (egg) {
      inner = rows([row('eggs', egg.eggId, `${label('eggs', egg.eggId)}, tile ${picked}`, until(egg.maturedAt),
        el('span', { className: 'row-actions' },
          egg.maturedAt <= Date.now() && button('Hatch', () => act('HatchEgg', { slot: picked }), 'sm primary'),
          button('Remove', () => confirm('Remove this egg?') && act('RemoveGardenObject', { slot: picked, slotType: 'egg' }), 'sm danger')))]);
    } else if (!plant) {
      inner = el('p', { className: 'dim' }, g.occupied.includes(picked) ? `Tile ${picked}: decoration.` : `Tile ${picked}: empty.`);
    } else {
      inner = el('div', {},
        el('h2', {}, `${label('plants', plant.species)}, tile ${picked}`,
          el('span', { className: 'row-actions' },
            button('Pot plant', () => act('PotPlant', { slot: picked }), 'sm'),
            button('Dig up (Shovel)', () => confirm('Dig up this plant with your Garden Shovel? This cannot be undone.') && act('RemoveGardenObject', { slot: picked, slotType: 'plant' }), 'sm danger'))),
        rows(plant.slots.map((s) => {
          const val = cropSellPrice(s.species, s.size ?? 60, s.mutations, g.players);
          return row('plants', s.species, `${label('plants', s.species)}${val ? ` · ${num(val)}c` : ''}`,
            el('span', {}, `${until(s.endTime)}${s.size ? ` · size ${s.size}` : ''} `, chips(s.mutations)),
            s.endTime <= Date.now()
              ? button('Harvest', () => act('HarvestCrop', { slot: picked, slotsIndex: s.slotId }), 'sm primary')
              : button('Water', () => act('WaterPlant', { slot: picked }), 'sm'));
        }), 'No crops.'));
    }
  }
  return el('div', { className: 'inspector-box' }, inner);
}

/* ---------- Screens ---------- */
/* ---------- Advanced Rule Builders (pickers, presets, summary) ---------- */
const ruleTag = (on, onText = 'ON', offText = 'OFF', tone = '') =>
  el('span', { className: `rule-tag${on ? ` on${tone ? ` ${tone}` : ''}` : ''}` }, on ? onText : offText);

const helpText = (text) => el('small', { className: 'rule-help' }, text);

const fieldWithHelp = (path, text, help, type = 'number') => {
  const f = field(path, text, type);
  if (help) f.append(helpText(help));
  return f;
};

const checkWithHelp = (path, text, help) => {
  const wrap = el('div', {}, check(path, text));
  if (help) wrap.append(helpText(help));
  return wrap;
};

function sliderField(path, text, { min = 0, max = 100, step = 1, unit = '', help = '' } = {}) {
  const cur = Number(read(path) ?? min);
  const badgeEl = el('span', { className: 'range-badge' }, `${cur}${unit}`);
  const range = el('input', {
    type: 'range', min, max, step, value: cur,
    oninput: (e) => { badgeEl.textContent = `${e.target.value}${unit}`; },
    onchange: (e) => save(nest(path, Number(e.target.value))),
  });
  return el('label', { className: 'field' }, el('span', {}, text), el('div', { className: 'range-row' }, range, badgeEl), help && helpText(help));
}

function itemPicker(path, title, cat, { help = '', ordered = false, emptyText = 'None selected.' } = {}) {
  const cur = Array.isArray(read(path)) ? [...read(path)] : [];
  const entries = Object.entries(catalog[cat] ?? {})
    .sort((a, b) => String(a[1]?.name ?? a[0]).localeCompare(String(b[1]?.name ?? b[0])));
  const available = entries.filter(([id]) => !cur.includes(id));

  const move = (idx, delta) => {
    const next = [...cur];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    save(nest(path, next));
  };

  const select = el('select', {},
    el('option', { value: '' }, available.length ? `Add ${cat.slice(0, -1)}…` : 'All added'),
    available.map(([id, e]) => el('option', { value: id }, `${e.name ?? id} (${id})`)));

  return el('div', { className: 'picker-box' },
    el('div', { className: 'picker-head' },
      el('span', {}, title),
      cur.length > 0 && button('Clear', () => save(nest(path, [])), 'sm')),
    cur.length
      ? el('div', { className: 'picker-chips' }, cur.map((id, i) =>
        el('span', { className: 'picker-chip' },
          icon(cat, id),
          el('span', {}, ordered ? `${i + 1}. ${label(cat, id)}` : label(cat, id)),
          ordered && i > 0 && button('↑', () => move(i, -1), ''),
          ordered && i < cur.length - 1 && button('↓', () => move(i, 1), ''),
          button('×', () => save(nest(path, cur.filter((x) => x !== id))), ''))))
      : el('small', { className: 'dim' }, emptyText),
    el('div', { className: 'picker-add' }, select,
      button('+ Add', () => {
        if (!select.value) return;
        save(nest(path, [...cur, select.value]));
      }, 'sm primary')),
    help && helpText(help));
}

const ALL_RARITIES = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Mythical', 'Divine', 'Celestial'];
function rarityPicker(path, title, help = '') {
  const cur = Array.isArray(read(path)) ? read(path) : [];
  const toggle = (r) => {
    const aliases = r === 'Mythical' ? ['Mythical', 'Mythic'] : [r];
    const has = aliases.some((x) => cur.includes(x));
    const next = has ? cur.filter((x) => !aliases.includes(x)) : [...cur, r];
    save(nest(path, next));
  };
  return el('div', { className: 'picker-box' },
    el('div', { className: 'picker-head' }, el('span', {}, title)),
    el('div', { className: 'chips' }, ALL_RARITIES.map((r) => {
      const on = r === 'Mythical' ? (cur.includes('Mythical') || cur.includes('Mythic')) : cur.includes(r);
      return button(r, () => toggle(r), `chip${on ? ' active' : ''}`);
    })),
    help && helpText(help));
}

const ALERT_WEATHERS = ['Rain', 'Snow', 'Thunderstorm', 'Dawn', 'Amber Moon'];
function weatherAlertPicker(path, title) {
  const cur = Array.isArray(read(path)) ? read(path) : [];
  return el('div', { className: 'picker-box' },
    el('div', { className: 'picker-head' }, el('span', {}, title)),
    el('div', { className: 'chips' }, ALERT_WEATHERS.map((w) => {
      const on = cur.includes(w);
      return button(w, () => save(nest(path, on ? cur.filter((x) => x !== w) : [...cur, w])), `chip${on ? ' active' : ''}`);
    })));
}

const RULE_PRESETS = [
  ['Balanced (Default)', 'Keep Gold & Rainbow, sell everything else, buy seeds/eggs down to 10K coins.', {
    rules: {
      harvest: { on: true, holdInWeather: false },
      sell: { on: true, keepMutations: ['Gold', 'Rainbow'], requireMutations: [], waitForRequired: true, minMutations: 0, minBatch: 0 },
      plant: { on: true, maxPlants: 200 },
      feed: { on: true, belowPercent: 40, foodReserve: 5, fillTrough: true },
      eggs: { hatch: true, grow: true, slots: 10 },
      buy: { on: true, coinReserve: 10000 },
      pets: { sell: false },
      water: { on: false },
    },
  }],
  ['Mutation Hunter', 'Wait out weather, hold crops until mutated, keep Gold & Rainbow, reserve 25K.', {
    rules: {
      harvest: { on: true, holdInWeather: true },
      sell: { on: true, keepMutations: ['Gold', 'Rainbow'], requireMutations: [], waitForRequired: true, minMutations: 1, minBatch: 0 },
      buy: { on: true, coinReserve: 25000 },
      feed: { on: true, belowPercent: 45, foodReserve: 8, fillTrough: true },
      pets: { sell: false },
    },
  }],
  ['Profit Rush', 'Fast harvest, sell non-Gold/Rainbow crops right away, buy down to 5K, use watering cans.', {
    rules: {
      harvest: { on: true, holdInWeather: false },
      sell: { on: true, keepMutations: ['Gold', 'Rainbow'], requireMutations: [], waitForRequired: false, minMutations: 0, minBatch: 0 },
      buy: { on: true, coinReserve: 5000 },
      water: { on: true },
      pets: { sell: false },
    },
  }],
  ['Safe Overnight AFK', 'Protect Gold/Rainbow, hold in weather, 10 pet food reserve, keep 20K coins, no pet selling.', {
    rules: {
      harvest: { on: true, holdInWeather: true },
      sell: { on: true, keepMutations: ['Gold', 'Rainbow'], requireMutations: [], waitForRequired: true, minMutations: 0, minBatch: 5 },
      feed: { on: true, belowPercent: 50, foodReserve: 10, fillTrough: true },
      buy: { on: true, coinReserve: 20000 },
      pets: { sell: false },
    },
  }],
];

function bagSellImpact() {
  const g = view.game;
  if (!g?.inventory?.produce?.length) return null;
  const sell = view.config.rules.sell;
  const kept = (p) => sell.keepSpecies.includes(p.species) || (p.mutations ?? []).some((m) => sell.keepMutations.includes(m));
  const req = sell.on ? sell.requireMutations : [];
  const min = sell.on ? sell.minMutations : 0;
  const ready = (p) => (sell.onlySpecies.length > 0 && !sell.onlySpecies.includes(p.species)) ||
    ((p.mutations ?? []).length >= min && req.every((m) => (p.mutations ?? []).includes(m)));
  let willSell = 0; let willHold = 0; let willProtect = 0;
  for (const p of g.inventory.produce) {
    if (kept(p) || g.locked.includes(p.id) || g.locked.includes(p.species)) willProtect++;
    else if (!ready(p)) willHold++;
    else willSell++;
  }
  return { willSell, willHold, willProtect };
}

function rulesSummaryView() {
  const r = view.config.rules;
  const names = (arr) => arr.map((m) => NAMES[m] ?? m);
  const steps = [
    ['Feed hungry pets', r.feed.on, r.feed.on ? `${r.feed.feedToMax ? 'Tops up to 100% max' : `Below ${r.feed.belowPercent}%`} · keeps ${r.feed.foodReserve} food${r.feed.autoGrowFood ? ' · auto-grows best food' : ''}` : 'Disabled', 'Pets & Eggs'],
    ['Hatch ready eggs', r.eggs.hatch, r.eggs.hatch ? 'Auto-pauses at 90/100 bag slots' : 'Disabled', 'Pets & Eggs'],
    ['Buy from shops (high priority)', r.buy.on, r.buy.on ? `Snipes rarest first · keeps ${numFull(r.buy.coinReserve)}c · ${['seed', 'egg', 'tool', 'decor', 'event'].filter((k) => r.buy.shops[k]?.on).join(', ') || 'none'}` : 'Disabled', 'Shopping'],
    ['Sort & sell hatched pets', r.pets.sell, r.pets.sell ? `Keeps ${r.pets.keepPerSpecies}/species + ${r.pets.keepRarities.length} rarities` : 'Off (safe — keeps all pets)', 'Pets & Eggs'],
    ['Fill feeding trough', r.feed.on && r.feed.fillTrough, r.feed.on && r.feed.fillTrough ? 'Moves cheapest safe diet crops' : 'Disabled', 'Pets & Eggs'],
    ['Lock & sell crops', r.sell.on, r.sell.on
      ? `Keeps ${names(r.sell.keepMutations).join(', ') || 'none'}${r.sell.requireMutations.length ? ` · requires ${names(r.sell.requireMutations).join(' + ')}` : ''}${r.sell.minMutations ? ` · min ${r.sell.minMutations} muts` : ''}`
      : 'Disabled', 'Mutations'],
    ['Harvest ripe crops', r.harvest.on, r.harvest.on ? `${r.harvest.holdInWeather ? 'Waits out weather · ' : ''}${r.harvest.skipSpecies.length} species skipped` : 'Disabled', 'Farming'],
    ['Grow eggs from bag', r.eggs.grow, r.eggs.grow ? `Up to ${r.eggs.slots} eggs growing at once` : 'Disabled', 'Pets & Eggs'],
    ['Plant seeds on empty tiles', r.plant.on, r.plant.on ? `Max ${r.plant.maxPlants} plants · ${r.plant.priority.length} prioritized · ${r.plant.never.length} blocked` : 'Disabled', 'Farming'],
    ['Housekeeping & watering', r.upgrades.on || r.expand?.on || r.water.on || r.stock.silo || r.stock.shed || r.stock.shack,
      `Expansion: ${(r.expand?.on || r.upgrades.on) ? 'ON' : 'OFF'} · Water: ${r.water.on ? 'ON' : 'OFF'} · Delay: ${view.config.actionDelayMs}ms`, 'Shopping'],
    ['Crystals & mutation potions', Boolean(r.crystals?.on || r.potions?.on),
      `Crystals: ${r.crystals?.on ? `${(r.crystals.types ?? []).length} types` : 'OFF'} · Potions: ${r.potions?.on ? 'ON' : 'OFF'}`, 'Extras'],
    ['Wishing Well & pet teams', Boolean(r.well?.on || r.petTeams?.on),
      `Well: ${r.well?.on ? `every ${r.well.intervalMin}m` : 'OFF'} · Teams: ${r.petTeams?.on ? 'ON' : 'OFF'}`, 'Extras'],
  ];

  return [
    wide('One-click rule presets',
      el('p', { className: 'dim' }, 'Apply a tested starting setup in one click — you can fine-tune every setting afterwards.'),
      el('div', { className: 'preset-grid' }, RULE_PRESETS.map(([title, desc, patch]) =>
        el('button', {
          type: 'button', className: 'preset-card',
          onclick: () => confirm(`Apply the "${title}" preset? This will update your matching rules.`) && save(patch).then(() => say(`Applied "${title}" preset`, 'hatch')),
        }, el('strong', {}, title), el('small', {}, desc))))),
    wide('Live execution order',
      el('p', { className: 'dim' }, 'The autopilot runs one action at a time following this exact priority order. Click Edit to jump straight to that rule.'),
      el('div', { className: 'pipeline-list' }, steps.map(([title, on, desc, target], i) =>
        el('div', { className: `pipeline-step${on ? '' : ' off'}` },
          el('span', { className: 'pipeline-num' }, String(i + 1)),
          el('div', { className: 'grow' }, el('strong', {}, title), el('small', {}, desc)),
          ruleTag(on),
          button('Edit', () => { rulesTab = target; draw(true); }, 'sm'))))),
  ];
}

function mutationCard() {
  const { keepMutations: keep, requireMutations: need } = view.config.rules.sell;
  const set = (m, mode) => {
    const without = (list) => list.filter((x) => x !== m);
    save(nest('rules.sell', {
      keepMutations: mode === 'keep' ? [...without(keep), m] : without(keep),
      requireMutations: mode === 'need' ? [...without(need), m] : without(need),
    }));
  };
  const line = (m) => {
    const now = keep.includes(m) ? 'keep' : need.includes(m) ? 'need' : 'none';
    return el('div', { className: 'mutation' }, chip(m), el('div', { className: 'seg' },
      [['none', 'Ignore'], ['need', 'Must have'], ['keep', 'Never pick']].map(([mode, text]) =>
        button(text, () => set(m, mode), mode === now ? `on ${mode}` : ''))));
  };
  const clash = Object.values(MUTATIONS).some((group) => group.filter((m) => need.includes(m)).length > 1);
  const names = (list) => list.map((m) => NAMES[m] ?? m);
  const impact = bagSellImpact();
  return wide('Mutation rules for selling',
    el('div', { className: 'rule-banner' },
      el('div', {},
        el('strong', {}, need.length ? `Sell filter: Requires ${names(need).join(' + ')}` : 'Sell filter: Any unlocked crop'),
        el('p', { className: 'dim' }, keep.length ? `Protected (never picked or sold): ${names(keep).join(', ')}.` : 'No mutation is marked "Never pick".')),
      button('Clear mutation rules', () => save(nest('rules.sell', { keepMutations: [], requireMutations: [], minMutations: 0 })), 'sm')),
    clash && el('p', { className: 'error' }, 'Clash detected: a crop cannot have two mutations from the same group (Colour / Weather / Moon), so nothing will sell. Pick at most one "Must have" per group.'),
    impact && el('div', { className: 'impact-grid' },
      el('div', { className: 'impact-tile sell' }, el('b', {}, String(impact.willSell)), el('small', {}, 'Bag crops: Sell now')),
      el('div', { className: 'impact-tile hold' }, el('b', {}, String(impact.willHold)), el('small', {}, 'Bag crops: Held back')),
      el('div', { className: 'impact-tile protect' }, el('b', {}, String(impact.willProtect)), el('small', {}, 'Bag crops: Protected / locked'))),
    el('div', { className: 'groups' }, Object.entries(MUTATIONS).map(([group, list]) => el('div', {}, el('h3', {}, group), list.map(line)))),
    el('div', { className: 'field-row' },
      sliderField('rules.sell.minMutations', 'Minimum total mutations to sell', { min: 0, max: 3, step: 1, help: '0 = no minimum, 3 = max possible (Colour + Weather + Moon).' }),
      fieldWithHelp('rules.sell.minBatch', 'Minimum sell batch size', 'Wait until this many crops are ready before selling (0 = sell anytime).')),
    checkWithHelp('rules.sell.waitForRequired', 'Wait on the plant for "Must have" mutations', 'Leaves ripe crops growing so weather/moon can mutate them. Pet food can still be picked if hungry.'),
    itemPicker('rules.sell.onlySpecies', 'Apply "Must have" & minimum only to these crops', 'plants', {
      help: 'Leave empty to apply mutation rules to every crop species.',
      emptyText: 'Empty = applies to all crops.',
    }));
}

function calculatorScreen() {
  const plants = Object.entries(catalog.plants ?? {})
    .filter(([, p]) => (p.sell ?? 0) > 0)
    .sort((a, b) => (b[1].sell ?? 0) - (a[1].sell ?? 0));
  if (!calcState.species && plants.length) {
    calcState.species = (plants.find(([id]) => id === 'Starweaver') ?? plants[0])[0];
  }
  const entry = catalog.plants?.[calcState.species];
  const activeMuts = [...(calcState.colorMut ? [calcState.colorMut] : []), ...calcState.extras];
  const base = entry?.sell ?? 0;
  const maxSM = entry?.maxSizeMultiplier ?? 1;
  const sM = sizeMult(calcState.size, maxSM);
  const mM = mutMult(activeMuts);
  const fM = friendsMult(calcState.players);
  const total = Math.round(base * sM * mM * fM);
  const ratio = base > 0 ? total / base : 0;

  const COLOR_MUTS = ['Gold', 'Rainbow'];
  const HYDRO_MUTS = ['Wet', 'Chilled', 'Frozen', 'Thunderstruck'];
  const LUNAR_MUTS = ['Dawnlit', 'Amberlit', 'Dawnbound', 'Amberbound'];
  const knownMuts = new Set([...COLOR_MUTS, ...HYDRO_MUTS, ...LUNAR_MUTS, 'Ambershine', 'Dawncharged', 'Ambercharged']);
  const otherMuts = Object.keys(catalog.mutations ?? {}).filter((m) => !knownMuts.has(m));
  if (!otherMuts.includes('Thundercharged')) otherMuts.push('Thundercharged');

  const totalCompactEl = el('div', { className: 'calc-total' }, num(total));
  const fullSubEl = el('small', { className: 'dim tabular' }, `${numFull(total)} coins`);
  const ratioEl = el('span', { className: 'calc-ratio tabular' }, `${num(ratio)}× base`);
  const breakEl = el('small', { className: 'dim' },
    `Base Price: ${numFull(base)} coins · Size ${calcState.size}% (×${sM.toFixed(2)}) · Mutations ×${mM % 1 ? mM.toFixed(1) : mM} · Friends ×${fM.toFixed(1)}`);
  const sizeLbl = el('strong', {}, `Crop Size ${calcState.size}%`);
  const sizeSubLbl = el('small', { className: 'dim tabular' }, `(×${sM.toFixed(2)}, max ×${maxSM})`);
  const playersHead = el('strong', {}, `Room Players (${calcState.players})`);
  const playersSub = el('small', { className: 'dim' }, `Sale bonus +${(calcState.players - 1) * 10}% (×${fM.toFixed(1)})`);

  const updateCalcReadout = () => {
    const s = sizeMult(calcState.size, maxSM);
    const m = mutMult(activeMuts);
    const f = friendsMult(calcState.players);
    const t = Math.round(base * s * m * f);
    const r = base > 0 ? t / base : 0;
    totalCompactEl.textContent = num(t);
    fullSubEl.textContent = `${numFull(t)} coins`;
    ratioEl.textContent = `${num(r)}× base`;
    breakEl.textContent = `Base Price: ${numFull(base)} coins · Size ${calcState.size}% (×${s.toFixed(2)}) · Mutations ×${m % 1 ? m.toFixed(1) : m} · Friends ×${f.toFixed(1)}`;
    sizeLbl.textContent = `Crop Size ${calcState.size}%`;
    sizeSubLbl.textContent = `(×${s.toFixed(2)}, max ×${maxSM})`;
    playersHead.textContent = `Room Players (${calcState.players})`;
    playersSub.textContent = `Sale bonus +${(calcState.players - 1) * 10}% (×${f.toFixed(1)})`;
  };

  const sizeRange = el('input', {
    type: 'range', min: 50, max: 100, value: calcState.size,
    oninput: (e) => { calcState.size = Number(e.target.value); updateCalcReadout(); },
  });

  const toggleExtra = (m) => {
    calcState.extras = calcState.extras.includes(m) ? calcState.extras.filter((x) => x !== m) : [...calcState.extras, m];
    draw(true);
  };
  const mutChipBtn = (m, isColor = false) => {
    const active = isColor ? calcState.colorMut === m : calcState.extras.includes(m);
    return button(`${NAMES[m] ?? m} ×${mutVal(m)}`, () => {
      if (isColor) calcState.colorMut = active ? null : m;
      else calcState.extras = active ? calcState.extras.filter((x) => x !== m) : [...calcState.extras, m];
      draw(true);
    }, `chip m-${m}${active ? ' active' : ''}`);
  };
  const clearGroup = (list) => { calcState.extras = calcState.extras.filter((m) => !list.includes(m)); draw(true); };

  // Left column: searchable, rarity-filtered sprite crop grid
  const cropGrid = el('div', { className: 'crop-grid' });
  const countHeading = el('h2', {}, `1. Select Crop (${plants.length})`);
  const renderGrid = () => {
    const q = calcState.query.trim().toLowerCase();
    const filtered = plants.filter(([id, p]) => {
      if (q && !String(p.name ?? id).toLowerCase().includes(q) && !id.toLowerCase().includes(q)) return false;
      if (calcState.rarity) {
        const r = p.rarity === 'Mythic' ? 'Mythical' : (p.rarity || 'Common');
        if (r !== calcState.rarity) return false;
      }
      return true;
    });
    countHeading.textContent = `1. Select Crop (${filtered.length})`;
    cropGrid.replaceChildren(...(filtered.length
      ? filtered.map(([id, p]) => {
        const r = p.rarity === 'Mythic' ? 'Mythical' : (p.rarity || 'Common');
        return el('button', {
          type: 'button',
          className: `crop-tile${id === calcState.species ? ' on' : ''}`,
          onclick: () => { calcState.species = id; draw(true); },
        },
        el('span', { className: `r-dot ${r}`, title: r }),
        icon('plants', id),
        el('span', { className: 'crop-name' }, p.name ?? id),
        el('span', { className: 'crop-price' }, num(p.sell)));
      })
      : [el('p', { className: 'dim' }, 'No matching crops.')]));
  };

  const searchInput = el('input', {
    type: 'text',
    placeholder: 'Search crops…',
    value: calcState.query,
    oninput: (e) => { calcState.query = e.target.value; renderGrid(); },
  });
  const raritiesInCatalog = ['All', 'Celestial', 'Divine', 'Mythical', 'Legendary', 'Rare', 'Uncommon', 'Common'];
  const SHORT_RARITY = { All: 'All', Celestial: 'Celestial', Divine: 'Divine', Mythical: 'Mythic', Legendary: 'Legend', Rare: 'Rare', Uncommon: 'Uncom', Common: 'Common' };
  const rarityRow = el('div', { className: 'rarity-gem-row' }, raritiesInCatalog.map((r) => {
    const val = r === 'All' ? null : r;
    const on = calcState.rarity === val;
    return el('button', {
      type: 'button',
      className: `rarity-dot-btn${on ? ' on' : ''}`,
      title: r,
      onclick: () => { calcState.rarity = val; draw(true); },
    }, val && el('span', { className: `r-dot ${r}` }), SHORT_RARITY[r] ?? r);
  }));
  renderGrid();

  const scenarios = [
    ['Base ripe (50%, none)', 50, []],
    ['Max size only (100%)', 100, []],
    ['Max + Gold', 100, ['Gold']],
    ['Max + Rainbow', 100, ['Rainbow']],
    ['Max + Rainbow + Frozen + Dawnbound', 100, ['Rainbow', 'Frozen', 'Dawnbound']],
    ['Max + Rainbow + Frozen + Amberbound', 100, ['Rainbow', 'Frozen', 'Amberbound']],
  ];

  return [
    wide(el('span', {}, 'Crop Value Calculator'),
      el('div', { className: 'calc-hero' },
        el('div', { className: 'calc-hero-left' },
          el('div', { className: 'calc-hero-sprite' }, icon('plants', calcState.species)),
          el('div', {},
            el('div', { className: 'calc-hero-title' }, entry?.name ?? 'Select a crop', rarityBadge(entry?.rarity)),
            breakEl)),
        el('div', { className: 'calc-hero-right' },
          el('div', { className: 'calc-hero-label' }, 'Estimated sell value'),
          totalCompactEl,
          el('div', {}, fullSubEl, ratioEl))),
      el('p', { className: 'row-actions' },
        button('Reset Boosts', () => { calcState.size = 100; calcState.colorMut = null; calcState.extras = []; calcState.players = 1; draw(true); }, 'sm'))),
    el('div', { className: 'calc-layout' },
      el('section', { className: 'card' },
        countHeading,
        el('p', { className: 'dim' }, 'Pick any seed / crop from the catalog'),
        searchInput,
        rarityRow,
        cropGrid),
      el('section', { className: 'card' },
        el('h2', {}, '2. Crop Size & Boosts'),
        el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' },
            el('div', {}, sizeLbl, ' ', sizeSubLbl),
            el('div', { className: 'size-presets' }, [50, 75, 90, 100].map((v) =>
              button(`${v}%`, () => { calcState.size = v; draw(true); }, calcState.size === v ? 'primary' : '')))),
          sizeRange),
        el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' }, el('strong', {}, 'Color Mutation Boost')),
          el('div', { className: 'chips' },
            button('None (×1)', () => { calcState.colorMut = null; draw(true); }, `chip${!calcState.colorMut ? ' active' : ''}`),
            COLOR_MUTS.map((m) => mutChipBtn(m, true)))),
        el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' }, el('strong', {}, 'Hydro Mutations'),
            calcState.extras.some((m) => HYDRO_MUTS.includes(m)) && button('Clear Hydro', () => clearGroup(HYDRO_MUTS), '')),
          el('div', { className: 'chips' }, HYDRO_MUTS.map((m) => mutChipBtn(m)))),
        el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' }, el('strong', {}, 'Lunar Mutations'),
            calcState.extras.some((m) => LUNAR_MUTS.includes(m)) && button('Clear Lunar', () => clearGroup(LUNAR_MUTS), '')),
          el('div', { className: 'chips' }, LUNAR_MUTS.map((m) => mutChipBtn(m)))),
        otherMuts.length > 0 && el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' }, el('strong', {}, 'Other Mutations')),
          el('div', { className: 'chips' }, otherMuts.map((m) => mutChipBtn(m)))),
        el('div', { className: 'boost-section' },
          el('div', { className: 'boost-head' }, playersHead, playersSub),
          el('div', { className: 'player-pills' }, [1, 2, 3, 4, 5, 6].map((n) =>
            button(String(n), () => { calcState.players = n; draw(true); }, `player-pill${calcState.players === n ? ' on' : ''}`)))))),
    wide('Preset comparison',
      el('table', { className: 'data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Scenario'), el('th', {}, 'Coins'))),
        el('tbody', {}, scenarios.map(([name, sz, muts]) =>
          el('tr', {}, el('td', {}, name), el('td', { className: 'tabular' }, `${numFull(cropSellPrice(calcState.species, sz, muts, calcState.players) ?? 0)}c`)))))),
  ];
}

// Deterministic 24h weather schedule generator (ported from web.rar WeatherPredictionScreen)
const WX_ROWS = [
  ['Rain', '#3b82f6'], ['Snow', '#818cf8'], ['Thunderstorm', '#06b6d4'], ['Dawn', '#d946ef'], ['Amber Moon', '#f97316'],
];
function wxHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function wxClassify(s) {
  const x = String(s ?? '').toLowerCase();
  if (x.includes('amber')) return 'Amber Moon';
  if (x.includes('dawn')) return 'Dawn';
  if (x.includes('thunder')) return 'Thunderstorm';
  if (x.includes('snow') || x.includes('frost')) return 'Snow';
  if (x.includes('rain')) return 'Rain';
  return 'Clear Skies';
}
function wxSchedule(dateStr, tzMin) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = Date.UTC(y || 2026, (m || 1) - 1, d || 1) - tzMin * 60_000;
  const end = start + 86_400_000;
  const seed = wxHash(dateStr);
  const slots = [];
  let cur = start + ((seed % 22) + 8) * 60_000;
  for (let i = 0; cur < end - 300_000; i++) {
    const h = wxHash(`${dateStr}:${i}`);
    const r = h % 10;
    const kind = r < 5 ? 'Rain' : r < 8 ? 'Snow' : 'Thunderstorm';
    const dur = (6 + (h % 4)) * 60_000;
    slots.push({ kind, startsAtMs: cur, endsAtMs: Math.min(end, cur + dur), source: 'schedule' });
    cur += dur + (28 + ((h >>> 4) % 18)) * 60_000;
  }
  let lc = start + (90 + (seed % 75)) * 60_000;
  for (let i = 0; lc < end - 300_000; i++) {
    const h = wxHash(`${dateStr}:l:${i}`);
    slots.push({ kind: i % 3 === 2 ? 'Amber Moon' : 'Dawn', startsAtMs: lc, endsAtMs: Math.min(end, lc + 480_000), source: 'schedule' });
    lc += (185 + (h % 55)) * 60_000;
  }
  const live = [];
  if (wxState.live?.now?.startsAtMs > 0) live.push({ kind: wxClassify(wxState.live.now.id || wxState.live.now.label), startsAtMs: wxState.live.now.startsAtMs, endsAtMs: wxState.live.now.endsAtMs, source: 'live' });
  for (const e of wxState.live?.upcoming ?? []) live.push({ kind: wxClassify(e.id || e.label), startsAtMs: e.startsAtMs, endsAtMs: e.endsAtMs, source: 'live' });
  const hit = live.filter((e) => e.endsAtMs > start && e.startsAtMs < end && e.kind !== 'Clear Skies');
  if (!hit.length) return { start, end, slots };
  const minL = Math.min(...hit.map((e) => e.startsAtMs));
  const maxL = Math.max(...hit.map((e) => e.endsAtMs));
  return { start, end, slots: [...slots.filter((s) => s.endsAtMs < minL - 120_000 || s.startsAtMs > maxL + 120_000), ...hit].sort((a, b) => a.startsAtMs - b.startsAtMs) };
}
function weatherScreen() {
  const { start, end, slots } = wxSchedule(wxState.dateStr, wxState.tzOffsetMin);
  const fmtHM = (ms) => {
    const sh = new Date(ms + wxState.tzOffsetMin * 60_000);
    return `${String(sh.getUTCHours()).padStart(2, '0')}:${String(sh.getUTCMinutes()).padStart(2, '0')}`;
  };
  const shift = (days) => {
    const [y, m, d] = wxState.dateStr.split('-').map(Number);
    wxState.dateStr = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    draw(true);
  };
  const nowMs = Date.now();
  const nowPct = nowMs >= start && nowMs <= end ? ((nowMs - start) / 86_400_000) * 100 : null;
  const visible = slots.filter((s) => !wxState.hidden.has(s.kind));
  const colorByKind = Object.fromEntries(WX_ROWS);

  const fmtMin = (min) => {
    const clamped = Math.max(0, Math.min(1440, Math.round(min)));
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
  };
  const fmtRel = (diffMs) => {
    const absMin = Math.round(Math.abs(diffMs) / 60_000);
    if (absMin < 1) return 'now';
    const h = Math.floor(absMin / 60);
    const m = absMin % 60;
    const span = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
    return diffMs >= 0 ? `in ${span}` : `${span} ago`;
  };
  const clampTag = (tag, pct) => {
    if (pct < 8) { tag.style.left = '0%'; tag.style.transform = 'translateX(0)'; }
    else if (pct > 92) { tag.style.left = '100%'; tag.style.transform = 'translateX(-100%)'; }
    else { tag.style.left = `${pct}%`; tag.style.transform = 'translateX(-50%)'; }
  };

  // Fixed live "Now" marker (shown whenever viewing today)
  const nowOverlay = nowPct !== null ? (() => {
    const ln = el('span', { className: `wx-now-line${wxState.probeMin !== null ? ' is-muted' : ''}` });
    ln.style.left = `${nowPct}%`;
    const tag = el('span', { className: `wx-now-tag${wxState.probeMin !== null ? ' is-muted' : ''}` }, `Now ${fmtHM(nowMs)}`);
    clampTag(tag, nowPct);
    return el('div', { className: 'wx-now-overlay' },
      el('span', {}, ''),
      el('div', { className: 'wx-now-track' }, tag, ln));
  })() : null;

  const blockEntries = [];
  const laneRows = WX_ROWS.filter(([k]) => !wxState.hidden.has(k)).map(([kind, color]) => {
    const track = el('div', { className: 'wx-track' });
    for (const s of visible.filter((x) => x.kind === kind)) {
      const l = Math.max(0, ((s.startsAtMs - start) / 86_400_000) * 100);
      const w = Math.max(0.7, ((Math.min(end, s.endsAtMs) - Math.max(start, s.startsAtMs)) / 86_400_000) * 100);
      const blk = el('span', { className: 'wx-block', title: `${kind}: ${fmtHM(s.startsAtMs)}–${fmtHM(s.endsAtMs)} (${s.source}) — click to inspect` });
      blk.style.left = `${l}%`;
      blk.style.width = `${w}%`;
      blk.style.background = color;
      track.append(blk);
      blockEntries.push({ el: blk, slot: s });
    }
    return el('div', { className: 'wx-lane' }, el('span', { className: 'wx-lane-label' }, (() => { const d = el('i', { className: 'wx-dot' }); d.style.background = color; return d; })(), kind), track);
  });

  // Movable scrubber elements (updated directly in-place at 60fps while dragging)
  const scrubLine = el('span', { className: 'wx-scrub-line' });
  const scrubHandle = el('span', {
    className: 'wx-scrub-handle',
    tabIndex: 0,
    title: 'Drag to inspect exact time (Arrow keys: ±1m, Shift+Arrow: ±15m)',
  });
  scrubHandle.setAttribute('role', 'slider');
  scrubHandle.setAttribute('aria-label', 'Inspect weather time');
  scrubHandle.setAttribute('aria-valuemin', '0');
  scrubHandle.setAttribute('aria-valuemax', '1440');
  const scrubTag = el('span', { className: 'wx-scrub-tag' });
  const scrubTrack = el('div', { className: 'wx-scrub-track' }, scrubTag, scrubHandle, scrubLine);
  const scrubOverlay = el('div', { className: 'wx-scrub-overlay' }, el('span', {}, ''), scrubTrack);

  // Live probe readout bar beneath the timeline
  const probeTimeEl = el('strong', { className: 'wx-probe-time tabular' });
  const probeRelEl = el('small', { className: 'dim' });
  const probeActiveEl = el('div', { className: 'wx-probe-events' });
  const probeNextEl = el('div', { className: 'wx-probe-next' });
  const resetBtn = button(nowPct !== null ? 'Reset to Now' : 'Clear', () => {
    wxState.probeMin = null;
    updateProbe(null);
  }, 'sm');

  const getActiveMin = () => {
    if (wxState.probeMin !== null) return wxState.probeMin;
    if (nowPct !== null) return Math.round((nowMs - start) / 60_000);
    return 720;
  };

  const updateProbe = (overrideMin = wxState.probeMin) => {
    const isCustom = overrideMin !== null;
    const min = isCustom ? Math.max(0, Math.min(1440, Math.round(overrideMin))) : (nowPct !== null ? Math.round((nowMs - start) / 60_000) : 720);
    const pct = (min / 1440) * 100;
    const probeMs = start + min * 60_000;

    scrubLine.style.left = `${pct}%`;
    scrubHandle.style.left = `${pct}%`;
    scrubHandle.setAttribute('aria-valuenow', String(min));
    scrubHandle.setAttribute('aria-valuetext', fmtMin(min));
    scrubTag.textContent = fmtMin(min);
    clampTag(scrubTag, pct);
    scrubOverlay.classList.toggle('is-custom', isCustom);
    resetBtn.hidden = !isCustom;
    nowOverlay?.querySelectorAll('.wx-now-line, .wx-now-tag').forEach((n) => n.classList.toggle('is-muted', isCustom));

    probeTimeEl.textContent = fmtMin(min);
    probeRelEl.textContent = isCustom ? `(${fmtRel(probeMs - Date.now())})` : (nowPct !== null ? '(live now)' : '(selected day)');

    const active = [];
    for (const entry of blockEntries) {
      const hit = probeMs >= entry.slot.startsAtMs && probeMs <= entry.slot.endsAtMs;
      entry.el.classList.toggle('is-hit', hit);
      if (hit) active.push(entry.slot);
    }

    probeActiveEl.replaceChildren();
    if (active.length) {
      for (const s of active) {
        const dot = el('i', { className: 'wx-dot' });
        dot.style.background = colorByKind[s.kind] || 'var(--accent)';
        const leftMs = Math.max(0, s.endsAtMs - probeMs);
        probeActiveEl.append(el('span', { className: 'wx-probe-pill' },
          dot,
          el('b', {}, s.kind),
          ` ${fmtHM(s.startsAtMs)}–${fmtHM(s.endsAtMs)} · ${Math.ceil(leftMs / 60_000)}m left`,
          s.source === 'live' ? el('span', { className: 'wx-live-badge' }, 'LIVE') : null));
      }
    } else {
      probeActiveEl.append(el('span', { className: 'dim' }, 'Clear Skies'));
    }

    probeNextEl.replaceChildren();
    const upcoming = visible.filter((s) => s.startsAtMs > probeMs).sort((a, b) => a.startsAtMs - b.startsAtMs);
    if (upcoming.length) {
      const nx = upcoming[0];
      const dot = el('i', { className: 'wx-dot' });
      dot.style.background = colorByKind[nx.kind] || 'var(--accent)';
      const jump = el('button', {
        type: 'button',
        className: 'wx-next-btn',
        onclick: () => {
          const targetMin = Math.round((nx.startsAtMs - start) / 60_000);
          wxState.probeMin = targetMin;
          updateProbe(targetMin);
        },
      },
        dot,
        `Next: ${nx.kind} at ${fmtHM(nx.startsAtMs)}–${fmtHM(nx.endsAtMs)} (${fmtRel(nx.startsAtMs - probeMs)})`);
      probeNextEl.append(jump);
    } else {
      probeNextEl.append(el('small', { className: 'dim' }, 'No more events left on this day.'));
    }
  };

  const stepProbe = (delta) => {
    const next = Math.max(0, Math.min(1440, getActiveMin() + delta));
    wxState.probeMin = next;
    updateProbe(next);
  };

  const minFromPointer = (clientX) => {
    const rect = scrubTrack.getBoundingClientRect();
    if (!rect.width) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * 1440);
  };

  scrubTrack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    wxDragging = true;
    scrubOverlay.classList.add('is-dragging');
    scrubTrack.setPointerCapture?.(e.pointerId);
    const min = minFromPointer(e.clientX);
    wxState.probeMin = min;
    updateProbe(min);
  });
  scrubTrack.addEventListener('pointermove', (e) => {
    if (!wxDragging) return;
    const min = minFromPointer(e.clientX);
    wxState.probeMin = min;
    updateProbe(min);
  });
  const endDrag = () => {
    if (!wxDragging) return;
    wxDragging = false;
    scrubOverlay.classList.remove('is-dragging');
  };
  scrubTrack.addEventListener('pointerup', endDrag);
  scrubTrack.addEventListener('pointercancel', endDrag);
  scrubHandle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 15 : 1;
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepProbe(-step); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepProbe(step); }
    else if (e.key === 'Home') { e.preventDefault(); wxState.probeMin = 0; updateProbe(0); }
    else if (e.key === 'End') { e.preventDefault(); wxState.probeMin = 1440; updateProbe(1440); }
    else if (e.key === 'Escape') { e.preventDefault(); wxState.probeMin = null; updateProbe(null); }
  });

  // Also allow hovering/clicking the actual blocks directly? Keep blocks clickable above drag?
  // Because scrubTrack overlays the lanes, clicking/dragging anywhere seamlessly snaps or scrubs
  // right to the block's exact minute with zero dead zones!
  updateProbe(wxState.probeMin);

  const probeBar = el('div', { className: 'wx-probe-bar' },
    el('div', { className: 'wx-probe-head' },
      el('div', { className: 'wx-probe-title' }, el('span', { className: 'dim' }, 'Time:'), probeTimeEl, probeRelEl),
      el('div', { className: 'wx-probe-controls' },
        button('−15m', () => stepProbe(-15), 'sm'),
        button('−1m', () => stepProbe(-1), 'sm'),
        button('+1m', () => stepProbe(1), 'sm'),
        button('+15m', () => stepProbe(15), 'sm'),
        resetBtn)),
    probeActiveEl,
    probeNextEl);

  const timeline = el('div', { className: 'wx-timeline' },
    nowOverlay,
    scrubOverlay,
    el('div', { className: 'wx-axis' }, el('span', {}, ''), el('div', { className: 'wx-ticks' }, ['00:00', '06:00', '12:00', '18:00', '24:00'].map((t) => el('span', {}, t)))),
    laneRows);

  const table = el('table', { className: 'data-table' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Time'), el('th', {}, 'Event'), el('th', {}, 'Source'))),
    el('tbody', {}, visible.slice(0, 60).map((s) => el('tr', {},
      el('td', { className: 'tabular' }, `${fmtHM(s.startsAtMs)} – ${fmtHM(s.endsAtMs)}`),
      el('td', {}, s.kind),
      el('td', { className: 'dim' }, s.source)))));

  const dateInput = el('input', { type: 'date', value: wxState.dateStr, onchange: (e) => { if (!e.target.value) return; wxState.dateStr = e.target.value; draw(true); } });
  dateInput.style.width = 'auto';

  return [
    wide('Weather prediction (24h)',
      el('div', { className: 'row-actions' },
        button('‹ Prev', () => shift(-1), 'sm'),
        dateInput,
        button('Next ›', () => shift(1), 'sm'),
        button('Today', () => { wxState.dateStr = localDateStr(); wxState.probeMin = null; draw(true); }, 'sm'),
        button('Sync Live', () => { loadWeatherLive(); say('Syncing live game weather…', 'hatch'); }, 'sm primary'),
        el('div', { className: 'view-toggle' }, ['forecast', 'table'].map((m) => button(m, () => { wxState.mode = m; draw(true); }, wxState.mode === m ? 'primary' : '')))),
      el('p', { className: 'dim' }, wxState.live?.now ? `Current live weather: ${wxState.live.now.label || wxState.live.now.id}` : 'Showing deterministic schedule (click Sync Live to overlay live events).', ' Drag the timeline line to check exact times.'),
      el('div', { className: 'chips' }, WX_ROWS.map(([kind]) => button(kind, () => {
        if (wxState.hidden.has(kind)) wxState.hidden.delete(kind); else wxState.hidden.add(kind);
        draw(true);
      }, `chip${!wxState.hidden.has(kind) ? ' active' : ''}`))),
      wxState.mode === 'forecast' ? el('div', {}, timeline, probeBar) : table),
  ];
}

function roomScreen() {
  const g = view.game;
  const chatInput = el('input', { type: 'text', placeholder: g && !g.isDemo ? 'Type a chat message…' : 'Connect to send chat', autocomplete: 'off' });
  const sendChat = (e) => {
    e.preventDefault();
    const msg = chatInput.value.trim();
    if (!msg) return;
    chatInput.value = '';
    act('Chat', { message: msg });
  };
  return [
    card(`Room ${g?.roomId || view.config.room || '—'}`,
      el('p', { className: 'dim' }, g?.hostPlayerId === g?.playerId && g?.playerId ? 'You are the host.' : `Players online: ${g?.players ?? 0}`),
      el('div', { className: 'row-actions' },
        button('Claim Host', () => act('UsurpHost'), 'sm'),
        button('Throw Snowball', () => act('ThrowSnowball'), 'sm'),
        button('Friend Bonus', () => act('CheckFriendBonus'), 'sm'),
        button('Make a Wish', () => act('Wish'), 'sm primary'))),
    card(`Players (${g?.playersList?.length ?? 0})`,
      rows((g?.playersList ?? []).map((p) => el('li', {},
        el('span', { className: 'player-avatar' }, (p.name || '?').slice(0, 2).toUpperCase()),
        el('div', { className: 'grow' }, el('div', {}, p.name || p.id, p.id === g.hostPlayerId ? ' 👑' : ''), el('small', { className: 'dim' }, `${num(p.coins)} coins`)),
        p.id !== g.playerId && g.hostPlayerId === g.playerId && button('Kick', () => act('KickPlayer', { targetPlayerId: p.id }), 'sm danger'))),
      'Connect to see room players.')),
    wide('Room Chat & Emotes',
      el('div', { className: 'row-actions' }, ['wave', 'heart', 'happy', 'laugh', 'sad', 'surprised'].map((em) => button(em, () => act('Emote', { emoteType: em }), 'sm'))),
      el('div', { className: 'chat-log' }, (g?.chatMessages ?? []).length
        ? g.chatMessages.map((m) => el('div', { className: `chat-msg${m.playerId === g.playerId ? ' me' : ''}` },
          el('strong', {}, m.playerName || 'Player'), ' ', el('small', { className: 'dim' }, new Date(m.timestamp).toLocaleTimeString()), el('div', {}, m.message)))
        : el('p', { className: 'dim' }, 'No chat messages yet.')),
      el('form', { className: 'chat-form', onsubmit: sendChat }, chatInput, button('Send', sendChat, 'primary'))),
    wide('Public Rooms',
      el('p', {}, button('Refresh rooms', () => { publicRoomsLoaded = false; loadPublicRooms(); }, 'sm')),
      rows(publicRooms.slice(0, 20).map((r) => el('li', {},
        el('div', { className: 'grow' }, el('strong', {}, r.id), el('br'), el('small', { className: 'dim' }, `${r.playersCount} players`)),
        button('Join room', () => save({ room: r.id }), 'sm'))), 'No public rooms loaded.')),
  ];
}

const pages = {
  Home() {
    const g = view.game;
    const stat = (name, value, cls = '') => el('div', { className: cls }, el('b', {}, value), el('small', {}, name));
    const nextHarv = (() => {
      const times = (g?.plants ?? []).flatMap((p) => p.slots.map((s) => s.endTime)).filter((t) => t > Date.now());
      return times.length ? until(Math.min(...times)) : 'none';
    })();
    const uptime = view.onlineSince ? formatSecs((Date.now() - view.onlineSince) / 1000) : null;
    const RARE_TIERS = new Set(['Rare', 'Legendary', 'Mythic', 'Mythical', 'Divine', 'Celestial']);
    const idField = { Seed: 'species', Egg: 'eggId', Tool: 'toolId', Decor: 'decorId' };
    const catFor = { Seed: 'plants', Egg: 'eggs', Tool: 'items', Decor: 'decors' };
    const quickStock = (g?.shops ?? []).flatMap((shop) => {
      const wl = read(`rules.buy.shops.${shop.key}.items`) ?? [];
      return shop.items
        .filter((i) => i.remaining > 0 && (RARE_TIERS.has(info(catFor[i.itemType], i.id).rarity) || wl.includes(i.id)))
        .map((i) => ({ shop: shop.key, ...i, cat: catFor[i.itemType] }));
    }).slice(0, 8);
    const roomUrl = (g?.roomId || view.config.room) ? `https://magicgarden.gg/r/${encodeURIComponent(g?.roomId || view.config.room)}` : 'https://magicgarden.gg';
    return [
      !g && Object.assign(wide('Welcome to Magic Garden Autopilot',
        el('p', { className: 'dim' }, 'Connect your account to automate harvesting, pet feeding, buying, and eggs — or explore every screen right now with sample data.'),
        el('div', { className: 'row-actions' },
          button('Connect Account', () => navigate('More', 'Account'), 'primary'),
          button('Load Demo', () => post('/api/demo/load')))), { className: 'card wide hero-card' }),
      view.demoMode && wide('Offline Demo Mode',
        el('p', { className: 'dim' }, 'You are exploring sample garden data. Connect your account or exit demo mode anytime.'),
        button('Exit Demo', () => post('/api/demo/unload'), 'sm')),
      view.waiting > 0 && wide('Staying on the plant', el('p', {}, `Ripe crops left on plants: ${view.waiting}. Their tiles stay taken until your mutation rules allow picking.`)),
      g && wide(el('span', {}, g.playerName || 'Your garden', uptime && ' ', uptime && el('span', { className: 'online-pill tabular' }, `● Online ${uptime}`), ' ',
        el('a', { className: 'play-link', href: roomUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Play in Game ↗')), el('div', { className: 'stats' },
        stat('coins', num(g.coins), 'stat-gold'),
        stat('magic dust', num(g.dust), 'stat-accent'),
        stat('coins since start', `${view.earned > 0 ? '+' : ''}${num(view.earned)}`, view.earned > 0 ? 'stat-good' : ''),
        stat('bag', el('span', {}, `${g.inventory.count}/100`, el('progress', { max: 100, value: g.inventory.count }))),
        stat('next harvest', nextHarv), stat('plants', g.plants.length), stat('eggs growing', g.eggs.length),
        stat('weather', g.weather ?? 'Clear'), stat('players', g.players ?? 1), stat('actions sent', view.done))),
      quickStock.length > 0 && wide('Rare & Tracked Items In Stock',
        el('div', { className: 'quick-shop-grid' }, quickStock.map((i) => {
          const e = info(i.cat, i.id);
          return el('div', { className: 'quick-shop-item' },
            icon(i.cat, i.id),
            el('strong', {}, label(i.cat, i.id)),
            rarityBadge(e.rarity),
            el('small', { className: 'dim tabular' }, `×${i.remaining}${e.price ? ` · ${num(e.price)}c` : ''}`),
            button('Buy 1', () => act('PurchaseShopItem', { shop: i.shop, viewMode: 'list', item: { itemType: i.itemType, [idField[i.itemType]]: i.id } }), 'sm primary'));
        }))),
      quickAutosCard(),
      view.stats && wide(el('span', {}, 'Session statistics',
        view.pausedUntil ? el('span', { className: 'rule-tag warn' }, `Paused · resumes in ${until(view.pausedUntil)}`) : null),
      (() => {
        const s = view.stats;
        const hrs = Math.max(1 / 60, (Date.now() - (s.startedAt ?? Date.now())) / 3_600_000);
        const rate = Math.round((view.earned ?? 0) / hrs);
        const lastSell = s.lastSellAt ? `${formatSecs((Date.now() - s.lastSellAt) / 1000)} ago` : 'none';
        return el('div', {},
          el('div', { className: 'stats' },
            stat('coins / hour', `${rate > 0 ? '+' : ''}${num(rate)}`, rate > 0 ? 'stat-good' : ''),
            stat('harvests', num(s.harvests ?? 0)),
            stat('sells', num(s.sells ?? 0)),
            stat('plants', num(s.plants ?? 0)),
            stat('pets fed', num(s.feeds ?? 0)),
            stat('purchases', num(s.purchases ?? 0)),
            stat('hatches', num(s.hatches ?? 0)),
            stat('errors', num(s.errors ?? 0)),
            stat('last sell', lastSell)),
          el('div', { className: 'stats-footer' },
            view.pausedUntil
              ? button('Resume Autopilot', () => post('/api/pause', { minutes: 0 }), 'sm primary')
              : button('Pause 5m', () => post('/api/pause', { minutes: 5 }), 'sm'),
            button('Reset Stats', () => post('/api/stats/reset').then(() => say('Session stats reset.', 'hatch')), 'sm')));
      })()),
      g && gardenMap(g),
      card('Recent hatches', rows(view.hatches.map((h) => {
        const li = el('li', {}, icon('pets', h.species),
          el('div', { className: 'grow' }, el('div', {}, label('pets', h.species)), chips(h.mutations) ?? el('small', { className: 'dim' }, 'no mutations')),
          el('small', { className: 'dim' }, new Date(h.at).toLocaleTimeString()));
        const abil = abilityChips(h.abilities);
        if (abil) li.querySelector('.grow').append(abil);
        return li;
      }), 'Nothing hatched since the app started.')),
      card(view.config.autopilot ? `Doing next (${view.queued} waiting)` : `Autopilot is off. It would do (${view.queued}):`,
        rows(view.next.map((t) => el('li', {}, t)), g ? 'Nothing to do right now.' : 'Not connected yet.')),
      card('Recent activity', rows(view.logs.slice(0, 20).map((l) => el('li', { className: l.level }, el('small', { className: 'dim' }, new Date(l.at).toLocaleTimeString()), l.text)), 'Nothing yet.')),
    ];
  },

  Garden() {
    const g = view.game;
    const crops = g.plants.flatMap((p) => p.slots.map((s) => ({ tile: p.tile, ...s }))).sort((a, b) => a.endTime - b.endTime);
    return [
      gardenMap(g),
      (g.crystals?.length ?? 0) > 0 && wide('Active crystals',
        rows(g.crystals.map((c) => {
          const elapsed = g.crystalsReadAtMs ? Math.max(0, Math.floor((Date.now() - g.crystalsReadAtMs) / 1000)) : 0;
          const rem = Math.max(0, c.remainingSeconds - elapsed);
          return el('li', {},
            el('div', { className: 'grow' }, el('strong', {}, `${c.type} Crystal`), el('br'), el('small', { className: 'dim' }, `${c.tileType} tile ${c.localTileIndex} · ${formatSecs(rem)} left`), progressBar((rem / (12 * 3600)) * 100)),
            button('Pick up', () => act('PickupCrystal', { crystalType: c.type, tileType: c.tileType, localTileIndex: c.localTileIndex }), 'sm'));
        }), 'No active crystals.')),
      card('Eggs in your bag', rows(g.inventory.eggs.map((e) => row('eggs', e.eggId, label('eggs', e.eggId), `×${e.quantity ?? 1}`,
        button('Plant', () => {
          const slot = [...Array(200).keys()].find((t) => !g.occupied.includes(t));
          if (slot === undefined) say('No empty tile.'); else act('GrowEgg', { slot, eggId: e.eggId });
        }, 'sm primary'))), 'None.')),
      card(`Crops (${crops.length})`, rows(crops.slice(0, 150).map((c) => {
        const val = cropSellPrice(c.species, c.size ?? 60, c.mutations, g.players);
        return row('plants', c.species, `${label('plants', c.species)}${val ? ` · ${num(val)}c` : ''}`,
          el('span', {}, `tile ${c.tile} · ${until(c.endTime)} `, chips(c.mutations)),
          c.endTime <= Date.now() && button('Harvest', () => act('HarvestCrop', { slot: c.tile, slotsIndex: c.slotId }), 'sm primary'));
      }), 'Nothing planted.')),
      card('Eggs growing', rows(g.eggs.map((e) => row('eggs', e.eggId, label('eggs', e.eggId), until(e.maturedAt),
        e.maturedAt <= Date.now() && button('Hatch', () => act('HatchEgg', { slot: e.tile }), 'sm primary'))), 'No eggs growing.')),
      card('Seeds', rows(g.inventory.seeds.map((s) => {
        const free = [...Array(200).keys()].find((t) => !g.occupied.includes(t));
        return row('plants', s.species, el('span', {}, label('plants', s.species), ' ', rarityBadge(info('plants', s.species).rarity)), `×${s.quantity} · id: ${s.species}`,
          free !== undefined && button('Plant 1', () => act('PlantSeed', { slot: free, species: s.species }), 'sm'));
      }), 'No seeds in your bag.')),
    ];
  },

  Pets() {
    const g = view.game;
    const bonus = activeStrengthBonus(g);
    const focusPets = Array.isArray(read('rules.feed.focusPets')) ? read('rules.feed.focusPets') : [];
    const sellCfg = view.config.rules.sell;
    const foodIds = new Set(view.foodIds ?? []);
    const heldIds = new Set(view.heldIds ?? []);
    const unmutatedSafe = (c) => {
      if (sellCfg.keepSpecies.includes(c.species)) return false;
      if ((c.mutations ?? []).some((m) => sellCfg.keepMutations.includes(m))) return false;
      return true;
    };
    const safeBagCrop = (c) => {
      if (!unmutatedSafe(c)) return false;
      if (g.locked.includes(c.species)) return false;
      if (g.locked.includes(c.id)) return foodIds.has(c.id) || heldIds.has(c.id);
      return true;
    };
    const dietStatus = (species) => {
      const unlockedCount = g.inventory.produce.filter((c) => c.species === species && unmutatedSafe(c) && !g.locked.includes(c.id) && !g.locked.includes(c.species)).length;
      if (unlockedCount > 0) return ['have', `In bag ×${unlockedCount}`];
      const reservedCount = g.inventory.produce.filter((c) => c.species === species && unmutatedSafe(c) && g.locked.includes(c.id) && (foodIds.has(c.id) || heldIds.has(c.id))).length;
      if (reservedCount > 0) return ['have', `Reserved ×${reservedCount}`];
      const lockedCount = g.inventory.produce.filter((c) => c.species === species && g.locked.includes(c.id)).length;
      if (lockedCount > 0) return ['ripe', `Locked ×${lockedCount}`];
      const hasRipe = g.plants.some((pl) => pl.slots.some((s) => s.species === species && s.endTime && s.endTime <= Date.now() && !s.preserved));
      if (hasRipe) return ['ripe', 'Ripe'];
      const hasGrowing = g.plants.some((pl) => pl.slots.some((s) => s.species === species && s.endTime > Date.now()));
      if (hasGrowing) return ['growing', 'Growing'];
      const seedCount = g.inventory.seeds.filter((s) => s.species === species).reduce((n, s) => n + (s.quantity ?? 1), 0);
      if (seedCount > 0) return ['seed', `Seed ×${seedCount}`];
      return ['miss', 'Missing'];
    };
    const toggleFocusPet = (pet) => {
      const who = pet.name || label('pets', pet.petSpecies);
      const isOn = focusPets.includes(pet.id);
      const next = isOn ? focusPets.filter((id) => id !== pet.id) : [...focusPets, pet.id];
      save(nest('rules.feed.focusPets', next)).then(() => {
        const persisted = Array.isArray(read('rules.feed.focusPets')) && read('rules.feed.focusPets').includes(pet.id);
        if (!isOn && !persisted) {
          say('Server needs a restart! Close and reopen start.bat so it loads the new Food Auto feature.');
          return;
        }
        if (!isOn) {
          say(view.config.autopilot
            ? `Food automation started for ${who}.`
            : `Food automation armed for ${who} — turn on Autopilot (top right) to run.`, 'hatch');
        } else {
          say(`Food automation stopped for ${who}.`);
        }
      });
    };

    const petRow = (p, active = false) => {
      const e = info('pets', p.petSpecies);
      const maxStr = petMaxStr(p.targetScale ?? 1, e.maxScale ?? 1);
      const str = petStr(p.xp ?? 0, p.targetScale ?? 1, e.maxScale ?? 1, e.hoursToMature ?? 1) + (active ? bonus : 0);
      const val = petSellPrice(p);
      const dust = petDustValue(p);
      const locked = g.locked.includes(p.id);
      const maxH = e.maxHunger;
      const pct = maxH ? Math.min(100, ((p.hunger ?? 0) / maxH) * 100) : null;
      const diet = [...new Set(e.diet ?? [])].sort(
        (a, b) => (info('plants', b).sell ?? info('plants', b).price ?? 0) - (info('plants', a).sell ?? info('plants', a).price ?? 0),
      );
      const food = active
        ? (g.inventory.produce.find((c) => diet.includes(c.species) && safeBagCrop(c))
          ?? g.inventory.produce.find((c) => diet.includes(c.species) && unmutatedSafe(c)))
        : null;
      const foodLocked = food && g.locked.includes(food.id);
      const abil = abilityChips(p.abilities);
      const sub = el('span', { className: 'pet-sub' },
        `STR ${str}/${maxStr}${bonus && active ? ` (+${bonus})` : ''}${val ? ` · ${num(val)}c` : ''}${dust ? ` · ${num(dust)} dust` : ''}`,
        chips(p.mutations));

      if (!active) {
        const li = row('pets', p.petSpecies,
          el('span', {}, p.name || label('pets', p.petSpecies), ' ', rarityBadge(e.rarity)),
          sub,
          el('span', { className: 'row-actions' },
            button(locked ? 'Unlock' : 'Lock', () => act('ToggleLockItem', { itemId: p.id }), 'sm'),
            !locked && button('Sell', () => confirm('Sell this pet? Cannot be undone.') && act('SellPet', { itemId: p.id }), 'sm danger')));
        if (abil) li.querySelector('.grow').append(abil);
        return li;
      }

      const isFocused = focusPets.includes(p.id);
      const dietEl = diet.length
        ? el('div', { className: 'diet-list' }, diet.map((sp) => {
          const [cls, statusText] = dietStatus(sp);
          return el('span', { className: `diet-pill ${cls}`, title: `Required food: ${label('plants', sp)} (${statusText})` },
            icon('plants', sp),
            el('span', {}, `${label('plants', sp)}: ${statusText}`));
        }))
        : el('small', { className: 'dim' }, 'Diet unknown');

      return el('li', { className: 'pet-active-row' },
        el('div', { className: 'pet-top' },
          icon('pets', p.petSpecies),
          el('div', { className: 'grow' },
            el('div', {}, p.name || label('pets', p.petSpecies), ' ', rarityBadge(e.rarity)),
            el('small', { className: 'dim' }, sub),
            abil,
            pct !== null && el('div', { className: 'pet-hunger-row' },
              progressBar(pct, pct < 30 ? 'warn' : 'good'),
              el('span', { className: 'pet-hunger-pct' }, `${pct.toFixed(0)}%`)),
            dietEl)),
        el('div', { className: 'pet-footer' },
          food && button(foodLocked ? `Feed ${label('plants', food.species)} (unlock)` : `Feed ${label('plants', food.species)}`,
            () => act('FeedPet', { petItemId: p.id, cropItemId: food.id }), 'sm primary'),
          (!food || isFocused) && button(
            isFocused ? '● Food Auto ON' : 'Start Food Auto',
            () => toggleFocusPet(p),
            `sm food-auto-btn${isFocused ? ' on' : ' primary'}`,
          ),
          button('Rename', () => { const n = prompt('Pet name:', p.name || ''); if (n !== null) act('NamePet', { petItemId: p.id, name: n.trim() }); }, 'sm'),
          button(locked ? 'Unlock' : 'Lock', () => act('ToggleLockItem', { itemId: p.id }), 'sm')));
    };
    const actLogs = g.activityLogs ?? [];
    const allBagAndHutch = [...g.inventory.pets, ...(g.storages.PetHutch?.items ?? [])];
    const uniqueAbilities = [...new Set(allBagAndHutch.flatMap((p) => p.abilities ?? []))].sort((a, b) => abilityLabel(a).localeCompare(abilityLabel(b)));
    const filterPetList = (list) => {
      const q = petFilter.query.trim().toLowerCase();
      return list.filter((p) => {
        if (petFilter.ability && !(p.abilities ?? []).includes(petFilter.ability)) return false;
        if (!q) return true;
        const name = (p.name || label('pets', p.petSpecies)).toLowerCase();
        const muts = (p.mutations ?? []).join(' ').toLowerCase();
        const abils = (p.abilities ?? []).map(abilityLabel).join(' ').toLowerCase();
        return name.includes(q) || String(p.petSpecies).toLowerCase().includes(q) || muts.includes(q) || abils.includes(q);
      });
    };
    const bagListEl = el('ul', {});
    const hutchListEl = el('ul', {});
    const renderFilteredPets = () => {
      const bagHits = filterPetList(g.inventory.pets);
      const hutchHits = filterPetList(g.storages.PetHutch?.items ?? []);
      bagListEl.replaceChildren(...(bagHits.length ? bagHits.map((p) => petRow(p, false)) : [el('li', { className: 'dim' }, 'No matching pets.')]));
      hutchListEl.replaceChildren(...(hutchHits.length ? hutchHits.map((p) => petRow(p, false)) : [el('li', { className: 'dim' }, 'No matching pets.')]));
    };
    const petSearchInput = el('input', {
      type: 'text', placeholder: 'Filter pets by name, species, mutation or ability…', value: petFilter.query,
      oninput: (e) => { petFilter.query = e.target.value; renderFilteredPets(); },
    });
    const abilitySelect = el('select', {
      onchange: (e) => { petFilter.ability = e.target.value; draw(true); },
    }, el('option', { value: '' }, 'All abilities'), uniqueAbilities.map((ab) =>
      el('option', { value: ab, selected: petFilter.ability === ab }, abilityLabel(ab))));
    abilitySelect.style.width = 'auto';
    renderFilteredPets();

    const saveActiveTeam = () => {
      if (!g.pets.length) return say('No active pets to save.');
      const name = prompt('Team name:', `Team ${(g.petTeams?.length ?? 0) + 1}`);
      if (!name?.trim()) return;
      act('SavePetTeam', { teamId: crypto.randomUUID(), name: name.trim(), petIds: g.pets.map((p) => p.id), isCreate: true });
    };
    const lockMutatedPets = async () => {
      const targets = g.inventory.pets.filter((p) => (p.mutations?.length ?? 0) > 0 && !g.locked.includes(p.id));
      if (!targets.length) return say('All mutated bag pets are already locked.', 'hatch');
      say(`Locking ${targets.length} mutated pet(s)…`, 'hatch');
      await Promise.all(targets.map((p) => act('ToggleLockItem', { itemId: p.id })));
    };

    return [
      card(`Active pets (${g.pets.length})`, rows(g.pets.map((p) => petRow(p, true)), 'No active pets.')),
      card(`Pet teams (${g.petTeams?.length ?? 0})`,
        el('p', {}, button('+ Save active as team', saveActiveTeam, 'sm primary')),
        rows((g.petTeams ?? []).map((t) => el('li', {},
          el('div', { className: 'grow' }, el('strong', {}, t.name || t.id), el('br'), el('small', { className: 'dim' }, `${(t.members ?? []).length} pets`)),
          el('span', { className: 'row-actions' },
            button('Apply', () => act('ApplyPetTeam', { teamId: t.id }), 'sm primary'),
            button('Delete', () => confirm('Delete this team?') && act('DeletePetTeam', { teamId: t.id }), 'sm danger')))), 'No saved pet teams.')),
      wide('Filter bag & hutch pets',
        el('div', { className: 'storage-toolbar' }, petSearchInput, abilitySelect,
          button('Lock mutated pets', lockMutatedPets, 'sm'))),
      card(`Pets in bag (${g.inventory.pets.length})`, g.inventory.pets.length ? bagListEl : el('p', { className: 'dim' }, 'None.')),
      card(`Pet hutch (${g.storages.PetHutch?.items.length ?? 0})`, (g.storages.PetHutch?.items.length ?? 0) ? hutchListEl : el('p', { className: 'dim' }, 'Empty.')),
      actLogs.length > 0 && wide(`Ability activity log (${actLogs.length})`,
        rows(actLogs.slice().reverse().map((a) => el('li', {},
          el('small', { className: 'dim tabular' }, new Date(a.timestamp).toLocaleTimeString()),
          el('div', { className: 'grow' },
            el('strong', {}, a.petName || label('pets', a.petSpecies) || 'Pet'), ' ',
            abilityChip(a.action),
            formatAbilityParams(a.params) && el('div', { className: 'dim' }, formatAbilityParams(a.params))))), 'No ability events yet.')),
    ];
  },

  Shops() {
    const idField = { Seed: 'species', Egg: 'eggId', Tool: 'toolId', Decor: 'decorId' };
    const cat = { Seed: 'plants', Egg: 'eggs', Tool: 'items', Decor: 'decors' };
    return view.game.shops.map((shop) => card(`${shop.key} shop${shop.deadlineMs ? ` · restock in ${until(shop.deadlineMs)}` : ''}`,
      rows(shop.items.filter((i) => i.remaining > 0).map((i) => {
        const c = cat[i.itemType];
        const e = info(c, i.id);
        const buyPayload = { shop: shop.key, viewMode: 'list', item: { itemType: i.itemType, [idField[i.itemType]]: i.id } };
        const li = row(c, i.id, el('span', {}, label(c, i.id), ' ', rarityBadge(e.rarity)),
          `${i.remaining}${i.initialStock ? `/${i.initialStock}` : ''} left · ${e.price ? `${num(e.price)}c` : 'price unknown'} · id: ${i.id}`,
          el('span', { className: 'row-actions' },
            button('Buy 1', () => act('PurchaseShopItem', buyPayload), 'sm primary'),
            i.remaining > 1 && button(`All (${i.remaining})`, async () => {
              const count = Math.min(i.remaining, e.price > 0 ? Math.floor(view.game.coins / e.price) : i.remaining);
              if (count <= 0) return say('Not enough coins.');
              say(`Buying ${count}× ${label(c, i.id)}…`, 'hatch');
              for (let n = 0; n < count; n++) {
                const res = await act('PurchaseShopItem', buyPayload);
                if (res && res.ok === false) break;
              }
            }, 'sm')));
        if (i.initialStock > 0) {
          const fill = el('i');
          fill.style.width = `${Math.max(4, Math.min(100, (i.remaining / i.initialStock) * 100))}%`;
          li.querySelector('.grow').append(el('div', { className: 'shop-stock-bar' }, fill));
        }
        return li;
      }), 'Sold out.')));
  },

  Storage() {
    const g = view.game;
    const lock = (id) => button(g.locked.includes(id) ? 'Unlock' : 'Lock', () => act('ToggleLockItem', { itemId: id }), 'sm');
    const storageCard = (id, title, upgradeCmd, cat, key) => {
      const s = g.storages[id];
      const count = s?.items?.length ?? 0;
      const cap = s?.capacity ?? 10;
      const upg = (info('decors', id).upgrades ?? []).find((u) => u.to > cap);
      return card(`${title} (${count}/${cap})`,
        progressBar((count / Math.max(1, cap)) * 100, count >= cap ? 'warn' : ''),
        upg && el('p', {}, button(`Upgrade to ${upg.to} (${num(upg.dust)} dust)`, () => act(upgradeCmd), 'sm primary')),
        rows((s?.items ?? []).map((i) => {
          const li = row(cat, i[key], label(cat, i[key]), i.quantity ? `×${i.quantity}` : chips(i.mutations),
            button('Retrieve', () => act('MoveItem', { from: id, to: 'inventory', itemId: i.id ?? i[key] }), 'sm'));
          const abil = cat === 'pets' ? abilityChips(i.abilities) : null;
          if (abil) li.querySelector('.grow').append(abil);
          return li;
        }), 'Empty.'));
    };
    const bagValue = g.inventory.produce.reduce((sum, p) => sum + (cropSellPrice(p.species, p.size ?? 60, p.mutations, g.players) ?? 0), 0);
    const cropListEl = el('ul', {});
    const renderCropsList = () => {
      const q = storageState.query.trim().toLowerCase();
      let list = g.inventory.produce.filter((p) => {
        if (!q) return true;
        const name = label('plants', p.species).toLowerCase();
        const muts = (p.mutations ?? []).join(' ').toLowerCase();
        return name.includes(q) || p.species.toLowerCase().includes(q) || muts.includes(q);
      });
      if (storageState.sort === 'value') {
        list = [...list].sort((a, b) => (cropSellPrice(b.species, b.size ?? 60, b.mutations, g.players) ?? 0) - (cropSellPrice(a.species, a.size ?? 60, a.mutations, g.players) ?? 0));
      } else if (storageState.sort === 'name') {
        list = [...list].sort((a, b) => label('plants', a.species).localeCompare(label('plants', b.species)));
      }
      cropListEl.replaceChildren(...(list.length
        ? list.map((p) => {
          const val = cropSellPrice(p.species, p.size ?? 60, p.mutations, g.players);
          const name = label('plants', p.species);
          const li = row('plants', p.species, `${name}${val ? ` · ${num(val)}c` : ''}`, chips(p.mutations),
            el('span', { className: 'row-actions' },
              button('Sell', () => {
                li.remove();
                g.inventory.produce = g.inventory.produce.filter((x) => x.id !== p.id);
                act('SellOneCrop', { itemId: p.id });
              }, 'sm primary'),
              lock(p.id)));
          return li;
        })
        : [el('li', { className: 'dim' }, 'No matching crops.')]));
    };
    const cropSearch = el('input', {
      type: 'text', placeholder: 'Search crop or mutation…', value: storageState.query,
      oninput: (e) => { storageState.query = e.target.value; renderCropsList(); },
    });
    renderCropsList();

    const lockAllMutated = async () => {
      const targets = g.inventory.produce.filter((p) => (p.mutations?.length ?? 0) > 0 && !g.locked.includes(p.id) && !g.locked.includes(p.species));
      if (!targets.length) return say('All mutated crops are already locked.', 'hatch');
      say(`Locking ${targets.length} mutated crop(s)…`, 'hatch');
      await Promise.all(targets.map((p) => act('ToggleLockItem', { itemId: p.id })));
    };
    return [
      wide(`Inventory Bag (${g.inventory.count}/100)`,
        progressBar(g.inventory.count, g.inventory.count >= 90 ? 'warn' : 'good'),
        el('div', { className: 'row-actions' },
          g.inventory.produce.length > 0 && button('Sell crops by my rules', () => confirm('Sell every unlocked crop allowed by your rules?') && act('SellAllCrops'), 'primary'),
          g.inventory.produce.length > 0 && button('Lock all mutated', lockAllMutated, 'sm'),
          bagValue > 0 && el('span', { className: 'rule-tag on tabular' }, `Est. crops value: ${num(bagValue)}c`))),
      card(`Crops (${g.inventory.produce.length})`,
        el('div', { className: 'storage-toolbar' },
          cropSearch,
          el('div', { className: 'view-toggle' }, [['value', 'Value ↓'], ['name', 'Name'], ['default', 'Order']].map(([k, lbl]) =>
            button(lbl, () => { storageState.sort = k; draw(true); }, storageState.sort === k ? 'primary' : '')))),
        g.inventory.produce.length ? cropListEl : el('p', { className: 'dim' }, 'None.')),
      card('Seeds', rows(g.inventory.seeds.map((i) => row('plants', i.species, label('plants', i.species), `×${i.quantity ?? 1}`)), 'None.')),
      card('Eggs', rows(g.inventory.eggs.map((e) => row('eggs', e.eggId, label('eggs', e.eggId), `×${e.quantity ?? 1}`,
        button('Plant 1', () => {
          const free = [...Array(200).keys()].find((t) => !g.occupied.includes(t));
          if (free === undefined) say('No empty tile.'); else act('GrowEgg', { slot: free, eggId: e.eggId });
        }, 'sm'))), 'None.')),
      card('Tools & Crystals', rows(g.inventory.tools.map((i) => row('items', i.toolId, label('items', i.toolId), `×${i.quantity ?? 1}`)), 'None.')),
      card('Decor', rows(g.inventory.decors.map((i) => row('decors', i.decorId, label('decors', i.decorId), `×${i.quantity ?? 1}`)), 'None.')),
      g.storages.FeedingTrough && card(`Feeding Trough (${g.storages.FeedingTrough.items.length}/9)`,
        progressBar((g.storages.FeedingTrough.items.length / 9) * 100, 'good'),
        rows(g.storages.FeedingTrough.items.map((i) => row('plants', i.species, label('plants', i.species), chips(i.mutations),
          button('Retrieve', () => act('MoveItem', { from: 'FeedingTrough', to: 'inventory', itemId: i.id }), 'sm'))), 'Empty.')),
      storageCard('SeedSilo', 'Seed Silo', 'UpgradeSeedSilo', 'plants', 'species'),
      storageCard('PetHutch', 'Pet Hutch', 'UpgradePetHutch', 'pets', 'petSpecies'),
      storageCard('ToolShack', 'Tool Shack', 'UpgradeToolShack', 'items', 'toolId'),
      storageCard('DecorShed', 'Decor Shed', 'UpgradeDecorShed', 'decors', 'decorId'),
    ];
  },

  Rules() {
    const r = view.config.rules;
    const subnav = el('div', { className: 'subnav' }, ['Summary', 'Mutations', 'Farming', 'Pets & Eggs', 'Shopping', 'Extras', 'Capture', 'Alerts'].map((t) =>
      button(t, () => { rulesTab = t; draw(true); }, rulesTab === t ? 'on' : '')));

    if (rulesTab === 'Summary') return [subnav, ...rulesSummaryView()];
    if (rulesTab === 'Mutations') return [subnav, mutationCard()];

    if (rulesTab === 'Extras') {
      const CRYSTAL_LIST = [
        ['Strength', 'Strength (+20 STR)'], ['XP', 'XP Boost'], ['Hunger', 'Hunger Slow'],
        ['RainWard', 'Rain Ward'], ['SnowWard', 'Snow Ward'], ['ThunderWard', 'Thunder Ward'],
      ];
      const POTION_MUTS = ['Rainbow', 'Gold', 'Dawncharged', 'Dawnlit', 'Ambercharged', 'Ambershine', 'Thundercharged', 'Thunderstruck', 'Frozen', 'Chilled', 'Wet'];
      const WEATHER_KWS = ['Dawn', 'Amber Moon', 'Thunderstorm', 'Snow', 'Rain'];
      const cTypes = read('rules.crystals.types') ?? [];
      const pMuts = read('rules.potions.mutations') ?? [];
      const tWeathers = read('rules.petTeams.weathers') ?? [];
      const teams = view.game?.petTeams ?? [];
      const teamSelect = (path, title, help) => {
        const cur = read(path) ?? '';
        const sel = el('select', { onchange: (e) => save(nest(path, e.target.value)) },
          el('option', { value: '', selected: !cur }, 'None (keep current)'),
          teams.map((t) => el('option', { value: t.id, selected: cur === t.id }, t.name || t.id)));
        return el('label', { className: 'field' }, el('span', {}, title), sel, help && el('small', { className: 'dim' }, help));
      };
      const toggleInList = (path, list, val) => {
        const next = list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
        save(nest(path, next));
      };
      return [
        subnav,
        card('Garden Expansion',
          el('p', { className: 'dim' }, 'Automatically expands storage capacity with Magic Dust whenever affordable.'),
          checkWithHelp('rules.expand.on', 'Enable auto-expansion', 'Expands each selected building when you have enough Magic Dust.'),
          el('div', { className: 'field-row' },
            check('rules.expand.silo', 'Expand Seed Silo'),
            check('rules.expand.hutch', 'Expand Pet Hutch')),
          el('div', { className: 'field-row' },
            check('rules.expand.shack', 'Expand Tool Shack'),
            check('rules.expand.shed', 'Expand Decor Shed'))),
        card('The Wishing Well',
          el('p', { className: 'dim' }, 'Periodically visits the Wishing Well automatically.'),
          checkWithHelp('rules.well.on', 'Enable Wishing Well automation', 'Makes a wish on the interval below.'),
          sliderField('rules.well.intervalMin', 'Wish interval', { min: 5, max: 360, step: 5, unit: 'm', help: 'Time between automatic wishes.' }),
          checkWithHelp('rules.well.offerCrop', 'Offer cheapest unlocked crop', 'Off = sends a free wish with no crop sacrificed.'),
          el('p', {}, button('Make a Wish Now', () => act('Wish'), 'sm primary'))),
        wide('Crystals Automation',
          el('p', { className: 'dim' }, 'Automatically places up to 2 crystals per enabled type on Boardwalk tiles and fuses shards before crystals expire (12h cap).'),
          el('div', { className: 'field-row' },
            checkWithHelp('rules.crystals.on', 'Enable crystal automation', 'Master switch for placing and fusing crystals.'),
            checkWithHelp('rules.crystals.autoPlace', 'Auto-place missing crystals', 'Places shards onto open Boardwalk tiles.'),
            checkWithHelp('rules.crystals.autoFuse', 'Auto-fuse low crystals', 'Fuses a shard when remaining time falls below the threshold.')),
          sliderField('rules.crystals.fuseBelowMin', 'Fuse when remaining time drops under', { min: 10, max: 360, step: 10, unit: 'm' }),
          el('div', { className: 'field' }, el('span', {}, 'Enabled crystal types'),
            el('div', { className: 'chips' }, CRYSTAL_LIST.map(([id, name]) =>
              button(name, () => toggleInList('rules.crystals.types', cTypes, id), `chip${cTypes.includes(id) ? ' active' : ''}`))))),
        wide('Mutation Potions',
          el('p', { className: 'dim' }, 'Applies owned mutation potions from your bag onto the highest-value crops that do not yet have that mutation.'),
          el('div', { className: 'field-row' },
            checkWithHelp('rules.potions.on', 'Enable mutation potion automation', 'Automatically uses matching potions in your bag.'),
            checkWithHelp('rules.potions.preferRipe', 'Only apply to ripe crops', 'Waits until crops finish growing before applying potions.')),
          el('div', { className: 'field' }, el('span', {}, 'Allowed potion mutations'),
            el('div', { className: 'chips' }, POTION_MUTS.map((m) =>
              button(m, () => toggleInList('rules.potions.mutations', pMuts, m), `chip${pMuts.includes(m) ? ' active' : ''}`)))),
          itemPicker('rules.potions.species', 'Target species only (optional)', 'plants', {
            emptyText: 'Empty = applies to highest-value crops of any species.',
          })),
        wide('Pet Teams Auto-Switcher',
          el('p', { className: 'dim' }, teams.length ? 'Automatically switches between your saved pet teams based on weather and ready eggs.' : 'Save at least one pet team on the Pets tab to enable auto-switching.'),
          checkWithHelp('rules.petTeams.on', 'Enable automatic pet team switching', 'Prioritizes Weather Team → Hatch Team → Default Team.'),
          el('div', { className: 'field-row' },
            teamSelect('rules.petTeams.defaultTeamId', 'Default farming team', 'Used during normal weather with no ready eggs.'),
            teamSelect('rules.petTeams.weatherTeamId', 'Special weather team', 'Equipped during any matching weather below.'),
            teamSelect('rules.petTeams.hatchTeamId', 'Egg hatching team', 'Equipped when an egg is ready to hatch.')),
          el('div', { className: 'field' }, el('span', {}, 'Trigger weather team during'),
            el('div', { className: 'chips' }, WEATHER_KWS.map((kw) =>
              button(kw, () => toggleInList('rules.petTeams.weathers', tWeathers, kw), `chip${tWeathers.includes(kw) ? ' active' : ''}`))))),
      ];
    }

    if (rulesTab === 'Farming') return [
      subnav,
      card(el('span', {}, 'Harvesting'),
        el('p', { className: 'dim' }, 'Controls which ripe crops are picked from your garden.'),
        checkWithHelp('rules.harvest.on', 'Harvest ripe crops', 'Master switch for automatic harvesting.'),
        checkWithHelp('rules.harvest.holdInWeather', 'Wait out weather events', 'Pauses harvesting during Rain, Snow, Thunder, Dawn or Amber Moon so crops can mutate.'),
        itemPicker('rules.harvest.skipSpecies', 'Never harvest these crops', 'plants', {
          help: 'Ripe crops of these species stay on the plant forever.',
          emptyText: 'None skipped — all ripe crops can be harvested.',
        })),
      card(el('span', {}, 'Selling'),
        el('p', { className: 'dim' }, 'Locks protected crops first before calling Sell All.'),
        checkWithHelp('rules.sell.on', 'Auto-sell crops', 'Disable to keep every harvested crop in your bag.'),
        itemPicker('rules.sell.keepSpecies', 'Always keep these crops (never sell)', 'plants', {
          help: 'These species are locked automatically and never fed to pets.',
          emptyText: 'No species permanently kept.',
        }),
        el('p', {}, button('Configure mutation rules →', () => { rulesTab = 'Mutations'; draw(true); }, 'sm'))),
      wide('Planting & Speed',
        checkWithHelp('rules.plant.on', 'Plant seeds on empty dirt tiles', 'Plants missing pet-food crops first, then your Priority order, then priciest seeds.'),
        sliderField('rules.plant.maxPlants', 'Max plants in garden', { min: 0, max: 200, step: 5, help: 'Leaves remaining tiles free for eggs or decorations (200 = full garden).' }),
        el('div', { className: 'groups' },
          itemPicker('rules.plant.priority', 'Priority order (plant these first)', 'plants', {
            ordered: true,
            help: 'Use ↑/↓ to reorder. These are always planted before remaining seeds.',
            emptyText: 'No priority — plants priciest seeds first.',
          }),
          itemPicker('rules.plant.never', 'Never plant these seeds', 'plants', {
            help: 'Save rare seeds here so the autopilot never plants them automatically.',
            emptyText: 'All seeds may be planted.',
          })),
        el('div', { className: 'field-row' },
          checkWithHelp('rules.water.on', 'Use watering cans on slowest plant', 'Only waters plants with over 5 minutes left.'),
          sliderField('actionDelayMs', 'Pause between actions', { min: 400, max: 3000, step: 50, unit: 'ms', help: 'Higher values feel gentler on the game server (minimum 400ms).' }))),
    ];

    if (rulesTab === 'Pets & Eggs') return [
      subnav,
      card('Pet feeding',
        checkWithHelp('rules.feed.on', 'Feed hungry active pets', 'Uses the cheapest safe crop that matches each pet’s diet.'),
        checkWithHelp('rules.feed.feedToMax', 'Feed active pets to 100% max hunger', 'Keeps feeding whenever an active pet is below max hunger instead of stopping at the threshold below.'),
        checkWithHelp('rules.feed.autoGrowFood', 'Auto-buy, plant & harvest best food when missing', 'If a hungry equipped pet has no food in your bag, automatically buys the highest-value affordable seed for its diet, plants it, harvests it when ripe (never touching Never-pick mutations), and feeds it right away.'),
        sliderField('rules.feed.belowPercent', 'Feed when hunger drops under', { min: 5, max: 95, step: 5, unit: '%', help: 'Used when "Feed to 100% max hunger" is off.' }),
        fieldWithHelp('rules.feed.foodReserve', 'Food crops reserved in bag', 'Locks this many cheap diet crops so they aren’t accidentally sold.'),
        checkWithHelp('rules.feed.fillTrough', 'Keep feeding trough filled', 'Moves safe diet crops into the Feeding Trough (up to 9 slots).')),
      card('Egg growing & hatching',
        checkWithHelp('rules.eggs.hatch', 'Hatch ready eggs automatically', 'Automatically pauses when your bag hits 90/100 slots to leave room for crops.'),
        checkWithHelp('rules.eggs.grow', 'Plant eggs from your bag', 'Uses empty dirt tiles up to the slot limit below.'),
        sliderField('rules.eggs.slots', 'Max eggs growing at once', { min: 0, max: 30, step: 1, help: 'Also reserves empty tiles if egg auto-buying is enabled.' })),
      Object.assign(card('Hatched pet sorting (Caution)',
        el('p', { className: 'warn' }, 'Selling pets cannot be undone. Mutated, named, locked, and team pets are ALWAYS kept.'),
        checkWithHelp('rules.pets.sell', 'Auto-sell ordinary pets & store keepers in hutch', 'Starts OFF by default for safety.'),
        rarityPicker('rules.pets.keepRarities', 'Always keep these rarities', 'Any pet matching these rarities is never sold.'),
        sliderField('rules.pets.keepPerSpecies', 'Always keep the biggest N of each species', { min: 0, max: 10, step: 1, help: 'Ranks by target scale first, then XP across bag, hutch, and active slots.' })),
      { className: 'card wide caution-card' }),
    ];

    if (rulesTab === 'Shopping') {
      const shopDef = [
        ['seed', 'Seeds', 'plants'],
        ['egg', 'Eggs', 'eggs'],
        ['tool', 'Tools', 'items'],
        ['decor', 'Decor', 'decors'],
        ['event', 'Event Shop', 'items'],
      ];
      return [
        subnav,
        wide('Auto-buy & Coin Safety',
          checkWithHelp('rules.buy.on', 'Buy items from shops automatically', 'Only buys items whose coin price is known and keeps your reserve untouched.'),
          fieldWithHelp('rules.buy.coinReserve', 'Coin reserve (never spend below)', 'Autopilot stops buying if a purchase would push coins below this floor.'),
          el('div', { className: 'preset-row' }, [0, 5000, 10000, 25000, 50000, 100000].map((v) =>
            button(v === 0 ? '0' : num(v), () => save(nest('rules.buy.coinReserve', v)), `mini-pill${r.buy.coinReserve === v ? ' on' : ''}`))),
          el('div', { className: 'shop-rules-grid' }, shopDef.map(([key, title, cat]) =>
            el('div', { className: 'shop-rule-card' },
              el('h3', {}, title, ruleTag(r.buy.shops[key]?.on)),
              check(`rules.buy.shops.${key}.on`, `Auto-buy ${title.toLowerCase()}`),
              fieldWithHelp(`rules.buy.shops.${key}.maxOwned`, 'Stop at max owned', `Stops buying a single ${title.toLowerCase().replace(/s$/, '')} once you own this many.`),
              itemPicker(`rules.buy.shops.${key}.items`, 'Whitelist (optional)', cat, {
                emptyText: 'Empty = buy every item in this shop.',
              }))))),
        wide('Storage & Upgrades',
          el('div', { className: 'groups' },
            el('div', {},
              checkWithHelp('rules.upgrades.on', 'Upgrade storage with magic dust', 'Automatically upgrades Silo, Hutch, Shed, and Shack when affordable.')),
            el('div', {},
              checkWithHelp('rules.stock.silo', 'Auto-stock Seed Silo', 'Note: seeds stored in the silo are not planted by the autopilot.'),
              checkWithHelp('rules.stock.shack', 'Auto-stock Tool Shack', 'Only moves stacked tools already present in the shack.'),
              checkWithHelp('rules.stock.shed', 'Auto-stock Decor Shed', 'Only moves decors already present in the shed.')))),
      ];
    }

    if (rulesTab === 'Capture') {
      const m = captureMode;
      const zones = read(`rules.capture.${m}.zones`) ?? [];
      const targetMut = m === 'dawn' ? 'Dawnlit' : 'Amberlit';
      const zoneSet = new Set(zones.flatMap(zoneTilesFor));
      let totalInZones = 0; let readyInZones = 0;
      for (const p of view.game?.plants ?? []) {
        if (!zoneSet.has(p.tile)) continue;
        for (const s of p.slots) {
          totalInZones++;
          if ((s.mutations ?? []).includes(targetMut)) readyInZones++;
        }
      }
      return [
        subnav,
        wide(`${m === 'dawn' ? 'Dawn' : 'Amber'} Capture Zones`,
          el('div', { className: 'rule-banner' },
            el('div', {},
              el('strong', {}, `${m === 'dawn' ? 'Dawn' : 'Amber'} Capture (${zones.length} zone${zones.length === 1 ? '' : 's'} · ${zoneSet.size} tiles)`),
              el('p', { className: 'dim' }, totalInZones ? `${readyInZones}/${totalInZones} crops in your zones currently have ${targetMut}.` : 'Click any tile on the garden map below to toggle a 3×3 capture zone.')),
            el('div', { className: 'view-toggle' }, ['dawn', 'amber'].map((k) => button(k === 'dawn' ? 'Dawn' : 'Amber', () => { captureMode = k; draw(true); }, m === k ? 'primary' : '')))),
          el('div', { className: 'field-row' },
            checkWithHelp(`rules.capture.${m}.on`, `Enable ${m === 'dawn' ? 'Dawn' : 'Amber'} Capture`, 'Saves this profile to your config.'),
            sliderField(`rules.capture.${m}.thresholdPct`, 'Capture trigger threshold', { min: 10, max: 100, step: 5, unit: '%', help: `Trigger once this % of zone crops have ${targetMut}.` })),
          el('div', { className: 'field-row' },
            checkWithHelp(`rules.capture.${m}.useCleanser`, 'Use crop cleanser before opposite moon', `Avoids losing ${targetMut} crops during the opposite event.`),
            checkWithHelp(`rules.capture.${m}.disconnectOpposite`, `Disconnect during ${m === 'dawn' ? 'Amber Moon' : 'Dawn'}`, 'Steps away so opposite lunar weather doesn’t overwrite mutations.')),
          zones.length > 0 && el('p', {}, button('Clear all zones', () => save(nest(`rules.capture.${m}.zones`, [])), 'sm danger'))),
        gardenMap(view.game, { zonePicker: m }),
      ];
    }

    return [
      subnav,
      wide('Alerts & Quiet Hours',
        el('p', { className: 'dim' }, 'Configure when notifications or audio chimes should fire, and set quiet hours so you aren’t disturbed.'),
        el('div', { className: 'field-row' },
          checkWithHelp('alerts.enabled', 'Enable alerts', 'Master switch for all alerts.'),
          checkWithHelp('alerts.sound', 'Play audio chime', 'Uses a gentle synthesized chord (no external audio files).')),
        el('div', { className: 'field-row' },
          fieldWithHelp('alerts.quietStart', 'Quiet hours start', 'No sound after this time.', 'time'),
          fieldWithHelp('alerts.quietEnd', 'Quiet hours end', 'Sound resumes after this time.', 'time')),
        el('div', { className: 'field-row' },
          sliderField('alerts.lowHungerPct', 'Low pet hunger warning', { min: 5, max: 80, step: 5, unit: '%' }),
          sliderField('alerts.bagFullAt', 'Bag nearly full warning', { min: 50, max: 99, step: 1, unit: '/100' })),
        weatherAlertPicker('alerts.weather', 'Alert on these weather events'),
        el('p', {}, button('Test Alarm Chime', () => { playAlarmChime(); say('Alarm chime tested!', 'hatch'); }, 'primary'))),
    ];
  },

  More() {
    if (moreView !== 'Hub') {
      const back = el('div', { className: 'subnav' },
        button('‹ All Tools', () => navigate('More', 'Hub')),
        ['Calculator', 'Weather', 'Room', 'History', 'Guide', 'Account'].map((k) => button(k, () => navigate('More', k), moreView === k ? 'on' : '')));
      if (moreView === 'Calculator') return [back, ...calculatorScreen()];
      if (moreView === 'Weather') return [back, ...weatherScreen()];
      if (moreView === 'Room') return [back, ...roomScreen()];
      if (moreView === 'Guide') {
        return [
          back,
          wide('Quick Start & Guide',
            el('h3', {}, 'First-time setup'),
            el('ol', {},
              el('li', {}, 'Open More → Account and paste your mc_jwt cookie.'),
              el('li', {}, 'Check Rules → Summary and pick a preset (Balanced, Mutation Hunter, Profit Rush, or Safe Overnight AFK).'),
              el('li', {}, 'Review Home → Doing next to verify what will run, then switch Autopilot ON in the top right.')),
            el('h3', {}, 'Smart Pet Feeding'),
            el('p', { className: 'dim' }, 'Each active pet shows its diet status (In bag / Ripe / Growing / Seed / Missing). If food is missing, the autopilot automatically ranks its diet (1st → 2nd → 3rd best): harvests ripe crops (skipping Never-pick mutations), waits if growing, plants bag seeds, buys the best affordable seed, and feeds up to 100% max hunger.'),
            el('h3', {}, 'Per-pet Food Auto'),
            el('p', { className: 'dim' }, 'Click "Start Food Auto" on any active pet missing food to prioritize feeding that exact pet (even if global autoGrowFood is off).'),
            el('h3', {}, 'Single-Crop Sell & Garden Shovel'),
            el('p', { className: 'dim' }, 'Clicking Sell on a crop in Storage safely locks all other crops in parallel, sells just that one, and restores your locks. Clicking Dig up (Shovel) equips your Garden Shovel (retrieving it from Tool Shack if stored) before removing the plant.'),
            el('h3', {}, 'Shortcuts & Tips'),
            el('p', { className: 'dim' }, 'Press Ctrl+K anywhere to jump to any screen or tool. Drag across the bottom Liquid Glass navigation bar to scrub between tabs. When you open the game yourself, the autopilot waits yieldMinutes before reconnecting.')),
        ];
      }
      if (moreView === 'History') {
        const filteredLogs = view.logs.filter((l) => logFilter === 'all' || l.level === logFilter);
        return [
          back,
          wide(`History (${view.history?.length ?? 0})`,
            button('Clear history & logs', () => post('/api/history/clear'), 'sm danger'),
            rows((view.history ?? []).map((h) => el('li', {}, el('small', { className: 'dim' }, new Date(h.at).toLocaleTimeString()), el('div', { className: 'grow' }, h.text))), 'No history recorded yet.')),
          wide(`Automation Log (${filteredLogs.length}/${view.logs.length})`,
            el('div', { className: 'view-toggle' }, [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors']].map(([k, lbl]) =>
              button(lbl, () => { logFilter = k; draw(true); }, logFilter === k ? 'primary' : ''))),
            rows(filteredLogs.map((l) => el('li', { className: l.level }, el('small', { className: 'dim' }, new Date(l.at).toLocaleTimeString()), l.text)), 'No matching log entries.')),
        ];
      }
      const cookie = el('input', { type: 'password', placeholder: view.config.hasCookie ? 'Saved. Paste a new one to replace it.' : 'Paste mc_jwt here', autocomplete: 'off' });
      return [
        back,
        card('Log in',
          el('ol', {}, el('li', {}, 'Open magicgarden.gg and log in with Discord.'), el('li', {}, 'Press F12 → Application → Cookies.'), el('li', {}, 'Copy mc_jwt and paste below.')),
          el('p', { className: 'warn' }, 'This key grants full access to your account. Never share it.'),
          cookie,
          el('p', { className: 'row-actions' }, button('Save and connect', () => post('/api/login', { cookie: cookie.value }), 'primary'),
            view.config.hasCookie && button('Log out', () => post('/api/logout'), 'danger'))),
        card('Connection & Demo', field('room', 'Room code', 'text'), check('autoConnect', 'Connect when the app starts'),
          field('yieldMinutes', 'Minutes to wait after you open the game yourself'),
          el('div', { className: 'row-actions' },
            button('Connect now', () => post('/api/connect'), 'primary'),
            button('Disconnect', () => post('/api/disconnect')),
            button(view.demoMode ? 'Exit Demo' : 'Load Offline Demo', () => post(view.demoMode ? '/api/demo/unload' : '/api/demo/load')),
            button('Reload Catalog', () => post('/api/catalog/reload').then(() => say('Catalog refreshed!', 'hatch'))))),
        card('Backup & Accent Theme',
          el('p', { className: 'dim' }, 'Export or restore all automation rules, alerts, and capture zones (your login cookie is never included).'),
          el('div', { className: 'row-actions' },
            button('Export Config', () => {
              const { hasCookie, ...safe } = view.config;
              const blob = new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' });
              const a = el('a', { href: URL.createObjectURL(blob), download: 'mg-autopilot-config.json' });
              a.click();
              URL.revokeObjectURL(a.href);
              say('Config exported (cookie excluded).', 'hatch');
            }, 'sm primary'),
            button('Import Config', () => {
              const input = el('input', { type: 'file', accept: 'application/json,.json' });
              input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text());
                  delete parsed.cookie;
                  delete parsed.hasCookie;
                  await save(parsed);
                  say('Config imported!', 'hatch');
                } catch {
                  say('Could not read config JSON file.');
                }
              };
              input.click();
            }, 'sm')),
          el('h3', {}, 'Accent colour'),
          el('div', { className: 'accent-swatches' }, Object.entries(ACCENTS).map(([key, [c1]]) => {
            const cur = (() => { try { return localStorage.getItem('mg-accent') || 'emerald'; } catch { return 'emerald'; } })();
            const dot = el('button', { type: 'button', className: `accent-dot${cur === key ? ' on' : ''}`, title: key, ariaLabel: `${key} accent`, onclick: () => { applyAccent(key); draw(true); } });
            dot.style.background = c1;
            return dot;
          }))),
      ];
    }
    const launcher = (key, title, desc, ico) => el('button', { type: 'button', className: 'launch-card', onclick: () => navigate('More', key) },
      el('span', { className: 'launch-icon' }, svgIcon(ico, 20)), el('strong', {}, title), el('small', {}, desc));
    return [
      el('div', { className: 'launcher-grid' },
        launcher('Calculator', 'Value Calculator', 'Calculate crop sell prices with size, mutations & friend bonuses.', ICONS.Calc),
        launcher('Weather', 'Weather Prediction', '24-hour multi-lane forecast timeline & live game schedule sync.', ICONS.Weather),
        launcher('Room', 'Room & Chat', 'Room players, host actions, public rooms, emotes & live chat.', ICONS.Room),
        launcher('History', 'History & Log', 'Recent hatches, sent actions & filterable event log.', ICONS.History),
        launcher('Guide', 'Guide & Tips', 'Setup instructions, pet food rules, shovel removal & shortcuts.', ICONS.Log),
        launcher('Account', 'Account & Demo', 'mc_jwt login, room code, backup, accent theme & demo mode.', ICONS.Account)),
    ];
  },
};

function announce() {
  if (announced) {
    for (const h of view.hatches.filter((x) => !announced.has(x.id)).reverse()) {
      say([icon('pets', h.species), el('div', {}, el('b', {}, `${label('pets', h.species)} hatched`), el('br'), chips(h.mutations) ?? el('small', { className: 'dim' }, 'no mutations'))], 'hatch');
    }
  }
  announced = new Set(view.hatches.map((h) => h.id));
}

function draw(force = false) {
  const { status, config } = view;
  const pill = $('#status');
  pill.className = `pill ${status.phase}`;
  $('#status-text').textContent = status.phase + (status.retryAt ? ` · retry in ${until(status.retryAt)}` : '');
  const connBtn = $('#conn-btn');
  if (connBtn) {
    const showConn = config.hasCookie && !view.demoMode;
    connBtn.hidden = !showConn;
    if (showConn) {
      const online = status.phase === 'online' || status.phase === 'connecting' || status.phase === 'waiting';
      connBtn.textContent = online ? 'Disconnect' : 'Connect';
      connBtn.className = `conn-btn ${online ? 'disconnect' : 'connect'}`;
      connBtn.onclick = () => post(online ? '/api/disconnect' : '/api/connect');
    }
  }
  $('#autopilot').checked = config.autopilot;
  $('#banner').replaceChildren(...[status.message, view.catalogError, view.bagWarning].filter(Boolean).map((t) => el('div', {}, t)));
  syncNavActive();

  // Do not rebuild a form while the user is typing in it.
  if (!force && document.activeElement?.matches('main input:not([type=checkbox]):not([type=range])')) return;
  const form = tab === 'Rules' || (tab === 'More' && moreView === 'Account');
  const route = `${tab}/${rulesTab}/${moreView}`;
  const signature = form
    ? `${route}${captureMode}${JSON.stringify(config)}`
    : `${route}${JSON.stringify([view.game, view.next, view.logs, view.history, view.stats, view.pausedUntil, config.autopilot, logFilter, wxState.dateStr, wxState.mode, [...wxState.hidden], wxState.live, publicRooms.length, calcState])}${Math.floor(Date.now() / 5000)}`;
  if (!force && signature === drawn) return;
  drawn = signature;

  const pageEl = $('#page');
  const stage = pageEl.parentElement;
  const routeChanged = lastRoute !== '' && route !== lastRoute;
  const prevRoute = lastRoute;
  lastRoute = route;

  // Compute ColorOS directional slide (+1 right, -1 left) across tabs & sub-tabs
  const ROUTE_ORDER = {
    rules: ['Summary', 'Mutations', 'Farming', 'Pets & Eggs', 'Shopping', 'Extras', 'Capture', 'Alerts'],
    more: ['Hub', 'Calculator', 'Weather', 'Room', 'History', 'Guide', 'Account'],
  };
  let slideDir = 'dir-right';
  if (routeChanged) {
    const [pTab, pRule, pMore] = prevRoute.split('/');
    const ti = TABS.indexOf(tab) - TABS.indexOf(pTab);
    if (ti !== 0) slideDir = ti > 0 ? 'dir-right' : 'dir-left';
    else if (tab === 'Rules') {
      const ri = ROUTE_ORDER.rules.indexOf(rulesTab) - ROUTE_ORDER.rules.indexOf(pRule);
      slideDir = ri >= 0 ? 'dir-right' : 'dir-left';
    } else if (tab === 'More') {
      const mi = ROUTE_ORDER.more.indexOf(moreView) - ROUTE_ORDER.more.indexOf(pMore);
      slideDir = mi >= 0 ? 'dir-right' : 'dir-left';
    }

    // Clone outgoing screen onto a parallel GPU exit layer (interruptible!)
    const oldExit = $('#page-exit');
    if (oldExit) oldExit.remove();
    if (stage && pageEl.children.length > 0) {
      const exitLayer = pageEl.cloneNode(true);
      exitLayer.id = 'page-exit';
      exitLayer.className = `page-exit cos-exit ${slideDir}`;
      exitLayer.setAttribute('aria-hidden', 'true');
      // Copy inner scroll positions cleanly
      const oldLists = pageEl.querySelectorAll('ul');
      exitLayer.querySelectorAll('ul').forEach((u, i) => { u.scrollTop = oldLists[i]?.scrollTop ?? 0; });
      stage.append(exitLayer);
      clearTimeout(window.__cosExitTimer);
      window.__cosExitTimer = setTimeout(() => exitLayer.remove(), 310);
    }
  }

  const scrolls = [...pageEl.querySelectorAll('ul')].map((u) => u.scrollTop);
  const needsGame = ['Garden', 'Pets', 'Shops', 'Storage'].includes(tab);
  pageEl.replaceChildren(...(needsGame && !view.game
    ? [wide(tab, el('p', { className: 'dim' }, 'Connect first — or explore with offline demo mode.'),
      el('div', { className: 'row-actions' }, button('Go to Account', () => navigate('More', 'Account'), 'primary'), button('Load Demo', () => post('/api/demo/load'))))]
    : pages[tab]().filter(Boolean)));
  pageEl.querySelectorAll('ul').forEach((u, i) => { u.scrollTop = scrolls[i] ?? 0; });

  // Trigger ColorOS 17 parallel slide + micro-stagger ONLY on real route changes
  if (routeChanged) {
    pageEl.classList.remove('cos-enter', 'dir-right', 'dir-left');
    void pageEl.offsetWidth;
    pageEl.classList.add('cos-enter', slideDir);
    clearTimeout(window.__cosEnterTimer);
    window.__cosEnterTimer = setTimeout(() => pageEl.classList.remove('cos-enter', 'dir-right', 'dir-left'), 560);
  }
}

async function refresh() {
  try {
    const was = view?.catalogReady;
    view = await (await fetch('/api/view')).json();
    if (!Object.keys(catalog).length || was !== view.catalogReady) catalog = await (await fetch('/api/catalog')).json();
  } catch {
    $('#status-text').textContent = 'server stopped';
    $('#status').className = 'pill offline';
    return;
  }
  try {
    announce();
    if (!wxDragging) draw();
  } catch (e) {
    console.error('UI render error:', e);
    say(`UI error: ${e.message}`);
  }
}

$('#autopilot').onchange = (e) => {
  if (e.target.checked && !confirm('Turn the autopilot on? It will spend coins and sell crops by the rules on the Rules tab.')) {
    e.target.checked = false;
    return;
  }
  save({ autopilot: e.target.checked });
};

buildNav();
await refresh();
if (view && !view.config.hasCookie && !view.demoMode) { navigate('More', 'Account'); }
else syncNavActive(true);
setInterval(refresh, 1500);
