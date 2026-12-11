// Admirals' flagships (owner, 7 Dec 2026, version 3.0): every admiral commands one special ship. It
// starts as a ready-made design worth ADMIRAL_SHIP_VALUE (10,000 cr) and doubles with every level
// (20,000, 40,000, …); players can redesign it at any time up to that value. makeFlagship builds the
// ready-made one for a level: a symmetric armoured hull with guns round its edge and enough thrusters
// to keep up with an ordinary fleet (top speed ~FLAGSHIP_SPEED on the map), as close under the
// budget as the parts allow.

import { BT, BLOCKS } from './blocks.js';
import { analyzeDesign, designCost } from './shipStats.js';

export const ADMIRAL_SHIP_VALUE = 10000; // level 1; × 2 every level
export const ADMIRAL_FIRST_LEVEL = 200000; // destroyed to reach level 2; then twice as much more each level
export const FLAGSHIP_SPEED = 14; // thrust ÷ mass the ready-made flagships aim for (×30, as in version 2; 21 on the map and in battle since 11 Dec 2026)

// Admiral bonuses (owner, 9 Dec 2026: "when admirals are created they should have 0% buffs to their fleet and planet but after that
// each level should give 5% ship damage 5 % health and 5% planet income"): level 1 gives nothing, each level after it
// ADMIRAL_LEVEL_BONUS more of all three. Damage and health go only to the ships of his own fleet in a battle he is in; income is
// his home world's tax. Strategic worlds (BOONS, same day: "some planets to give admirals created there buffs") add one more.
export const ADMIRAL_LEVEL_BONUS = 0.05;
/** Extra damage, health and income (as fractions: 0.15 = +15%) a level gives, before any strategic world's. */
export const levelBonus = (level) => ADMIRAL_LEVEL_BONUS * Math.max(0, (level | 0) - 1);
/**
 * Strategic worlds: an admiral raised there (his home world) gets one extra bonus for good. `stat` is which: dmg (his fleet's ship
 * damage), hp (his fleet's ship health) or income (his home world's tax).
 */
export const BOONS = {
  forge: { name: 'Precursor forge', stat: 'dmg', add: 0.10, color: '#ff7a59', what: 'ship damage', blurb: 'ruins of an ancient weapons forge' },
  drydock: { name: 'Ancient drydock', stat: 'hp', add: 0.10, color: '#5cc8ff', what: 'ship health', blurb: 'a vast derelict drydock of living metal' },
  mint: { name: 'Imperial mint', stat: 'income', add: 0.20, color: '#ffd24a', what: 'income', blurb: 'the vaults of a fallen empire\'s mint' },
};
export const BOON_KEYS = Object.keys(BOONS);
/** An admiral's bonuses { dmg, hp, income } at `level`, raised at a world with boon key `boon` (or none). */
export function admiralBonusFor(level, boon = null, extra = 0) {
  const b = Math.round((levelBonus(level) + extra) * 1000) / 1000, out = { dmg: b, hp: b, income: b }, B = BOONS[boon];
  if (B) out[B.stat] = Math.round((out[B.stat] + B.add) * 1000) / 1000;
  return out;
}

/** The most a level-L admiral's ship may be worth (10,000 × 2^(L−1)). */
export const flagshipBudget = (level) => ADMIRAL_SHIP_VALUE * 2 ** Math.max(0, level - 1);

/**
 * Credits his fleet must destroy, on top of what it already has, to go from level L to L+1
 * (owner: "200,000 … then 400,000 … and so on", each on top of the last: 200k, 400k, 800k…).
 */
export const levelStep = (level) => ADMIRAL_FIRST_LEVEL * 2 ** Math.max(0, level - 1);

/** Level reached after destroying `total` credits in all (level 1 at 0; 200k → 2; 600k → 3; 1.4M → 4 …). */
export function levelFor(total) {
  let L = 1, need = levelStep(1), sum = 0;
  while (total >= sum + need && L < 60) { sum += need; L++; need = levelStep(L); }
  return { level: L, into: total - sum, need };
}

const cache = new Map();

/** The ready-made flagship for a level (a fresh copy each call). */
export function makeFlagship(level = 1) {
  const L = Math.max(1, Math.min(30, level | 0));
  if (!cache.has(L)) cache.set(L, build(flagshipBudget(L), L));
  const d = cache.get(L);
  return { ...d, cells: d.cells.slice() };
}

function build(budget, level) {
  // Hull size grows with the budget (area ∝ budget); try a few lengths and keep the dearest that fits.
  let best = null;
  const k = Math.sqrt(budget / ADMIRAL_SHIP_VALUE);
  for (const s of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) {
    const w = Math.max(14, Math.round(30 * k * s)), h = Math.max(7, Math.round(13 * k * s) | 1);
    const d = shape(w, h, budget, level);
    if (d && designCost(d) <= budget && (!best || designCost(d) > designCost(best))) best = d;
    if (best && designCost(best) > budget * 0.93) break;
  }
  return best;
}

/** Lay out one hull w × h and fill it with guns until the budget is spent. */
function shape(w, h, budget, level) {
  const cy = (h - 1) / 2, cells = new Uint8Array(w * h);
  const half = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const v = t < 0.12 ? 0.7 + (0.3 * t) / 0.12 : t < 0.7 ? 1 : 1 - (0.75 * (t - 0.7)) / 0.3;
    half[x] = Math.max(1, Math.round(v * cy));
  }
  const at = (x, y) => y * w + x;
  const inside = (x, y) => x >= 0 && x < w && y >= 0 && y < h && Math.abs(y - cy) <= half[x];
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (inside(x, y)) cells[at(x, y)] = BT.FRAME;
  const edge = (x, y) => inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1));
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (edge(x, y)) cells[at(x, y)] = x > w * 0.6 ? BT.HEAVY : BT.ARMOR;
  // A second armour layer behind the edge on bigger hulls.
  if (h >= 11) for (let x = 1; x < w - 1; x++) for (let y = 1; y < h - 1; y++)
    if (inside(x, y) && !edge(x, y) && (edge(x - 1, y) || edge(x + 1, y) || edge(x, y - 1) || edge(x, y + 1))) cells[at(x, y)] = BT.ARMOR;
  const hubX = Math.round(w * 0.45), hub = at(hubX, cy);
  cells[hub] = BT.HUB;
  // Thrusters: the back column, then the next ones in.
  const thrustSlots = [];
  for (let x = 0; x < 4; x++) for (let y = 0; y < h; y++) if (inside(x, y)) thrustSlots.push(at(x, y));
  // Gun slots: the top and bottom edges (mirrored pairs), front to back, then the nose.
  const pairs = [];
  for (let x = w - 2; x >= 4; x--) {
    let yt = -1;
    for (let y = 0; y < cy; y++) if (edge(x, y)) { yt = y; break; }
    if (yt >= 0 && yt < cy) pairs.push([at(x, yt), at(x, h - 1 - yt)]);
  }
  for (let y = 0; y < h; y++) if (inside(w - 1, y)) pairs.unshift([at(w - 1, y)]);
  const d = { name: `Admiral's flagship${level > 1 ? ` (level ${level})` : ''}`, cls: 'battleship', w, h, cells, hub, stance: 'line' };
  // Put guns in turn (cannon, laser, PD, cannon, laser…), every other slot so guns don't crowd, with
  // just enough thrusters for the speed, until the next gun doesn't fit.
  const kinds = [BT.CANNON, BT.LASER, BT.CANNON, BT.PD, BT.LASER, BT.CANNON, BT.PD];
  const order = [...pairs.filter((_, k) => k % 2 === 0), ...pairs.filter((_, k) => k % 2 === 1)];
  // Running cost and mass, kept up to date by put() (whole-hull sums each step were slow for big hulls).
  let cost = 0, mass = 0, thrust = 0;
  for (const t of cells) if (t) { cost += BLOCKS[t].cost; mass += BLOCKS[t].mass; thrust += BLOCKS[t].thrust || 0; }
  const put = (i, t) => {
    const o = cells[i];
    if (o === t) return;
    if (o) { cost -= BLOCKS[o].cost; mass -= BLOCKS[o].mass; thrust -= BLOCKS[o].thrust || 0; }
    cells[i] = t;
    if (t) { cost += BLOCKS[t].cost; mass += BLOCKS[t].mass; thrust += BLOCKS[t].thrust || 0; }
  };
  const fitThrust = () => {
    for (const i of thrustSlots) if (cells[i] === BT.THRUSTER || cells[i] === BT.MEGA) put(i, BT.FRAME);
    // Ordinary thrusters first; mega thrusters (10× the push) once the back columns are full.
    for (const kind of [BT.THRUSTER, BT.MEGA])
      for (const i of thrustSlots) {
        if ((30 * thrust) / mass >= FLAGSHIP_SPEED) return;
        if (i !== hub && cells[i] !== kind) put(i, kind);
      }
  };
  const isThr = new Uint8Array(cells.length);
  for (const i of thrustSlots) isThr[i] = 1;
  const tryPut = (slot, kind) => {
    const keep = slot.map((i) => cells[i]);
    for (const i of slot) put(i, kind);
    fitThrust();
    if (cost <= budget) return true;
    slot.forEach((i, j) => put(i, keep[j]));
    fitThrust();
    return false;
  };
  let placed = 0;
  for (const slot of order) {
    if (!tryPut(slot, kinds[placed % kinds.length])) break;
    placed++;
  }
  if (!placed) return null;
  // Money left once the edge is full of guns (big budgets): tougher plating, armour first then heavy.
  for (const [from, to] of [[BT.ARMOR, BT.HEAVY], [BT.FRAME, BT.ARMOR], [BT.ARMOR, BT.HEAVY]]) {
    let stop = false;
    for (let i = 0; i < cells.length && !stop; i++) if (cells[i] === from && !isThr[i]) stop = !tryPut([i], to);
  }
  const good = cells.slice();
  d.cells = good;
  return analyzeDesign(d).ok ? d : null;
}
