// Admirals' flagships (owner, 7 Dec 2026, version 3.0): every admiral commands one special ship. It
// starts as a ready-made design worth ADMIRAL_SHIP_VALUE (10,000 cr) and doubles with every level
// (20,000, 40,000, …); players can redesign it at any time up to that value. makeFlagship builds the
// ready-made one for a level: a symmetric armoured hull with guns round its edge and enough thrusters
// to keep up with an ordinary fleet (top speed ~FLAGSHIP_SPEED on the map), as close under the
// budget as the parts allow.

import { backUnits } from './designs.js';
import { BT, BLOCKS, MAX_W, MAX_H, MAX_BLOCKS } from './blocks.js';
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
  const r = (x) => Math.round(x * 1000) / 1000, b = r(levelBonus(level)), out = { dmg: b, hp: b, income: r(b + extra) }, B = BOONS[boon]; // extra: income only (the Commonwealth's, 28 Dec 2026)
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
// 15 Dec 2026: thrusters only push from the back face now; plating stops once it would slow the ship under this share of
// FLAGSHIP_SPEED (a fleet goes at its slowest ship).
const PLATE_SPEED = 1;

/** The ready-made flagship for a level (a fresh copy each call). */
export function makeFlagship(level = 1) {
  const L = Math.max(1, Math.min(30, level | 0));
  if (!cache.has(L)) cache.set(L, build(flagshipBudget(L), L));
  const d = cache.get(L);
  return { ...d, cells: d.cells.slice() };
}

// The lozenge fills about 87% of its 30k × 13k grid, so this keeps it under MAX_BLOCKS and inside the grid.
const HULL_MAX = Math.min(MAX_W / 30, (MAX_H - 1) / 13, Math.sqrt((MAX_BLOCKS * 0.94) / (30 * 13 * 0.87)));

function build(budget, level) {
  // Hull size grows with the budget (area ∝ budget); try a few lengths and keep the dearest that fits.
  let best = null;
  // The hull stops growing at the biggest ship the game allows (grid MAX_W × MAX_H, MAX_BLOCKS blocks: about level 11).
  const k = Math.min(Math.sqrt(budget / ADMIRAL_SHIP_VALUE), HULL_MAX);
  for (const s of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) {
    const w = Math.min(MAX_W, Math.max(14, Math.round(30 * k * s))), h = Math.min(MAX_H - 1, Math.max(7, Math.round(13 * k * s) | 1));
    const d = shape(w, h, budget, level);
    if (d && designCost(d) <= budget && (!best || designCost(d) > designCost(best))) best = d;
    if (best && designCost(best) > budget * 0.93) break;
  }
  return best;
}

// The weights the builder lays ships out with: frame and armour as they were before 17 Dec 2026 (owner: "i don't want to make any
// design changes to admiral ships or any ships just a simple weight change"), so the ready-made ships stay block for block the same.
const layMass = (t) => (t === BT.FRAME ? 1 : t === BT.ARMOR ? 2 : BLOCKS[t].mass);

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
  for (const t of cells) if (t) { cost += BLOCKS[t].cost; mass += layMass(t); thrust += BLOCKS[t].thrust || 0; }
  const put = (i, t) => {
    const o = cells[i];
    if (o === t) return;
    if (o) { cost -= BLOCKS[o].cost; mass -= layMass(o); thrust -= BLOCKS[o].thrust || 0; }
    cells[i] = t;
    if (t) { cost += BLOCKS[t].cost; mass += layMass(t); thrust += BLOCKS[t].thrust || 0; }
  };
  // Thrust, one step at a time as the ship gets heavier (15 Dec 2026: thrusters no longer push through each other, so no more
  // stacked back columns): first a thruster on the rearmost block of each row (middle rows first), then gigathrusters and mega
  // thrusters across the back (backUnits). Mass only ever grows while building, so steps are only undone when a part that didn't
  // fit is taken off again. A hull too big for even all of them flies slower than FLAGSHIP_SPEED.
  const isGun = new Uint8Array(cells.length);
  for (const p of pairs) for (const i of p) isGun[i] = 1;
  const rows = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) { if (at(x, y) !== hub && !isGun[at(x, y)]) rows.push(at(x, y)); break; }
  rows.sort((a, b) => Math.abs(((a / w) | 0) - cy) - Math.abs(((b / w) | 0) - cy));
  const units = backUnits(cells, w, h, (c) => isGun[c] === 1).sort((a, b) => BLOCKS[a.type].thrust - BLOCKS[b.type].thrust); // cheapest first
  const steps = [...rows.map((i) => ({ type: BT.THRUSTER, cells: [i] })), ...units];
  const isThr = new Uint8Array(cells.length);
  for (const st of steps) for (const i of st.cells) isThr[i] = 1;
  const was = steps.map(() => null), dT = new Float64Array(steps.length), dM = new Float64Array(steps.length); // what each applied step added
  let step = 0;
  const fast = () => (30 * thrust) / mass >= FLAGSHIP_SPEED;
  const unfit = (to) => {
    while (step > to) { step--; const st = steps[step], w0 = was[step]; for (let j = 0; j < st.cells.length; j++) put(st.cells[j], w0[j]); }
  };
  const fitThrust = () => {
    // A lighter part (a gun in place of armour) can leave more thrust than needed: take the last steps back while it would still
    // be fast without them (worked out first, so a step isn't taken off and put straight back on: big hulls made that slow).
    while (step > 0 && (30 * (thrust - dT[step - 1])) / (mass - dM[step - 1]) >= FLAGSHIP_SPEED) unfit(step - 1);
    while (!fast() && step < steps.length) {
      const st = steps[step], t0 = thrust, m0 = mass;
      was[step] = st.cells.map((i) => cells[i]);
      for (const i of st.cells) put(i, st.type);
      dT[step] = thrust - t0; dM[step] = mass - m0;
      step++;
    }
    return fast() || step === steps.length;
  };
  const tryPut = (slot, kind) => {
    const keep = slot.map((i) => cells[i]);
    for (const i of slot) put(i, kind);
    if (fitThrust() && cost <= budget) return true;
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
    for (let i = 0; i < cells.length && !stop; i++) if (cells[i] === from && !isThr[i]) stop = !tryPut([i], to) || (30 * thrust) / mass < FLAGSHIP_SPEED * PLATE_SPEED; // never plate a ship much below its speed (15 Dec 2026)
  }
  const good = cells.slice();
  d.cells = good;
  return analyzeDesign(d).ok ? d : null;
}
