// 3.0: citizens and species (owner, 7 Dec 2026). Pure functions on the world object, no world.js import.
//
// Income comes from citizens instead of a fixed number per world (economy.js has the owner's words and every number):
//  - world.citizens[planetId] = { d: housing domes, v: cloning vats, p: { speciesKey: citizens } }, kept at the top
//    level (not on the planet) because it changes every count and worldSync re-sends a planet whenever it changes.
//  - world.species[key] = { name, owner (player id | null), img? }: 'p<id>' is a player's own species, 'n<planetId>'
//    the natives a militia world starts with (they pay no royalties). img: the portrait's version (server file) or, in
//    the hot-seat page, a data: URL.
//  - world.popTick: the last population count done (index on a fixed POP_STEP grid of game time).
// Every citizen pays the world's holder CITIZEN_TAX, and its species' player CITIZEN_ROYALTY, per hour.

import {
  CITIZEN_TAX, CITIZEN_ROYALTY, HOME_CITIZENS, DOME_CAPACITY, AUTO_DOME_HOURS, POP_GROWTH, VAT_RATE, POP_STEP_HOURS, COMMONWEALTH_REFUGEES,
} from '../shared/economy.js';
import { mulberry32 } from '../shared/rng.js';
import { HOUR_MS } from './rules.js';
import { govOf, growthOf, birthMult, royaltyMult } from './government.js';
import { taxMults, taxMultAt } from './admiralBonus.js';
import { traitIncomeMult } from './traits.js';

export const POP_STEP_MS = Math.round(POP_STEP_HOURS * HOUR_MS);
const AUTO_DOME_STEPS = Math.round(AUTO_DOME_HOURS / POP_STEP_HOURS);
const stepGrowth = (g) => 1 - Math.pow(1 - g, POP_STEP_HOURS);
const STEP_GROWTH = stepGrowth(POP_GROWTH);
const STEPS = new Map([[POP_GROWTH, STEP_GROWTH]]);
/** Share of the empty housing filled in one count at world P (3.0 governments: the Commonwealth grows faster). */
function stepFor(world, P, t) {
  if (!world.gov || P.owner === null) return STEP_GROWTH;
  const g = growthOf(world, P.owner, t);
  let v = STEPS.get(g);
  if (v === undefined) STEPS.set(g, (v = stepGrowth(g)));
  return v;
}

export const hasCitizens = (world) => !!world.citizens;
export const playerSpecies = (pid) => `p${pid}`;
export const nativeSpecies = (planetId) => `n${planetId}`;
/** The player a species pays royalties to, or null (natives). */
export const speciesOwner = (world, key) => world.species?.[key]?.owner ?? null;

export const popOf = (C) => (C ? Object.values(C.p).reduce((s, n) => s + n, 0) : 0);
export const housingOf = (C) => (C ? C.d * DOME_CAPACITY : 0);

// ---------------------------------------------------------------- names

const SYL_A = ['ka', 'vo', 'zer', 'thu', 'mi', 'quo', 'sha', 'ix', 'dra', 'lu', 'gor', 'ne', 'xa', 'ru', 'vel', 'om', 'tri', 'yss', 'ba', 'kel', 'fen', 'zu', 'ar', 'cho'];
const SYL_B = ['rath', 'lith', 'mox', 'dar', 'nix', 'vash', 'tor', 'zel', 'quin', 'mar', 'oth', 'rix', 'lun', 'gal', 'sev', 'phor', 'drel', 'kai', 'zan', 'thel'];
const ENDS = ['i', 'ani', 'ites', 'oids', 'ari', 'en', 'ax', 'ul', 'eth', 'ons', 'ae', 'ish'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** A random species name ("Vorathi", "Zelmoxites"), different from every name in `taken` (lower case). */
export function speciesName(rng, taken = new Set()) {
  for (let k = 0; k < 200; k++) {
    const pick = (a) => a[(rng() * a.length) | 0];
    let s = pick(SYL_A) + pick(SYL_B);
    if (rng() < 0.35) s = pick(SYL_A) + s;
    s = cap(s + pick(ENDS));
    if (rng() < 0.12) { const i = 2 + ((rng() * (s.length - 4)) | 0); s = s.slice(0, i) + "'" + s.slice(i); }
    if (!taken.has(s.toLowerCase())) { taken.add(s.toLowerCase()); return s; }
  }
  const s = `Species ${taken.size + 1}`; taken.add(s.toLowerCase()); return s;
}

// ---------------------------------------------------------------- setting up a galaxy

/**
 * Give every world its housing and first citizens (createWorld, after the galaxy exists). Home worlds: HOME_CITIZENS
 * of their player's own species. Every other world: its old fixed income (planetIncome by lanes, P.income) as
 * citizens of a species of its own, with just enough domes to house them.
 */
export function setupCitizens(world) {
  const rng = mulberry32((world.seed * 7717 + 31) >>> 0);
  const taken = new Set();
  world.species = {};
  world.citizens = {};
  for (const pl of world.players) world.species[playerSpecies(pl.id)] = { name: speciesName(rng, taken), owner: pl.id };
  for (const P of world.planets) {
    if (P.home >= 0) {
      world.citizens[P.id] = { d: Math.ceil(HOME_CITIZENS / DOME_CAPACITY), v: 0, p: { [playerSpecies(P.home)]: HOME_CITIZENS } };
    } else {
      const n = Math.max(1, Math.round(P.income / CITIZEN_TAX));
      world.species[nativeSpecies(P.id)] = { name: speciesName(rng, taken), owner: null };
      world.citizens[P.id] = { d: Math.ceil(n / DOME_CAPACITY), v: 0, p: { [nativeSpecies(P.id)]: n } };
    }
  }
  world.popTick = Math.floor(world.clock / POP_STEP_MS);
}

/** A late player's species and home world citizens (addLatePlayer). */
export function addLateCitizens(world, pid, planetId) {
  if (!world.citizens) return;
  const taken = new Set(Object.values(world.species).map((s) => s.name.toLowerCase()));
  world.species[playerSpecies(pid)] = { name: speciesName(mulberry32((world.seed * 7717 + pid * 131 + 7) >>> 0), taken), owner: pid };
  world.citizens[planetId] = { d: Math.ceil(HOME_CITIZENS / DOME_CAPACITY), v: 0, p: { [playerSpecies(pid)]: HOME_CITIZENS } };
}

// ---------------------------------------------------------------- income

/**
 * Credits per hour each player gets from citizens right now: tax from the worlds they hold plus royalties from their
 * own species wherever it lives. mult(pid) = the player's income multiplier (bots). Knocked-out players get nothing.
 * Returns a Map(pid → cr/h).
 */
export function citizenRates(world, mult = () => 1) {
  const out = new Map();
  for (const [pid, r] of citizenRateParts(world, mult)) out.set(pid, r.tax + r.royalty);
  return out;
}

/** citizenRates split into what each player gets as tax and as royalties: Map(player → { tax, royalty }) (the Economy screen). */
export function citizenRateParts(world, mult = () => 1) {
  const out = new Map();
  const add = (pid, v, kind) => {
    if (pid === null || pid === undefined || !(v > 0)) return;
    const pl = world.players[pid]; if (!pl || pl.eliminated) return;
    let r = out.get(pid); if (!r) out.set(pid, (r = { tax: 0, royalty: 0 }));
    r[kind] += v;
  };
  // Governments are read at the last count's time, so income stays constant between counts (a switch counts from the next one).
  const t = countTime(world);
  const tm = taxMults(world, t); // 3.0 admiral bonuses: a levelled admiral's home world pays its holder more tax
  const rm = new Map(); // 3.0 Purist Regime: double royalties
  const rmOf = (o) => { let v = rm.get(o); if (v === undefined) rm.set(o, (v = royaltyMult(world, o, t))); return v; };
  for (const P of world.planets) {
    const C = world.citizens[P.id];
    if (!C) continue;
    let tot = 0;
    for (const [k, n] of Object.entries(C.p)) { tot += n; const o = speciesOwner(world, k); add(o, n * CITIZEN_ROYALTY * rmOf(o), 'royalty'); }
    add(P.owner, tot * CITIZEN_TAX * (tm.get(P.id) ?? 1), 'tax');
  }
  // mult: bots' multiplier; traitIncomeMult: a Peaceful species' +10% (12 Dec 2026), on top of everything else.
  for (const [pid, r] of out) { const k = mult(pid) * traitIncomeMult(world, pid); r.tax *= k; r.royalty *= k; }
  return out;
}

/** Game time of the last population count (governments and admiral income are read then), or the clock in older saves. */
export const countTime = (world) => (world.popTick !== undefined ? world.popTick * POP_STEP_MS : world.clock);

/** What one world pays its holder an hour (tax only, with its admiral's income bonus; no royalties, no bot multiplier). */
export const worldTax = (world, P) => popOf(world.citizens?.[P.id]) * CITIZEN_TAX * taxMultAt(world, P, countTime(world));

/** One world's citizens as [{ key, name, owner, n, royalty }] biggest first. */
export function speciesAt(world, planetId) {
  const C = world.citizens?.[planetId];
  if (!C) return [];
  return Object.entries(C.p).filter(([, n]) => n >= 0.5).map(([key, n]) => ({ key, n, name: world.species[key]?.name ?? '?', owner: speciesOwner(world, key) }))
    .sort((a, b) => b.n - a.n);
}

// ---------------------------------------------------------------- Commonwealth safe haven

/** Who would flee if `pid` lost world P: { to: their nearest other world (straight line), p: { species: citizens }, n, species }, or null. */
export function refugeesFrom(world, P, pid) {
  const C = world.citizens?.[P.id];
  if (!C || pid === null || pid === undefined || govOf(world, pid) !== 'commonwealth') return null;
  let to = null, bd = Infinity;
  for (const q of world.planets) {
    if (q.id === P.id || q.owner !== pid || !world.citizens[q.id]) continue;
    const d = Math.hypot(q.x - P.x, q.y - P.y);
    if (d < bd) { bd = d; to = q; }
  }
  if (!to) return null;
  const p = {};
  let n = 0, species = 0;
  for (const [k, v] of Object.entries(C.p)) if (v >= 1) { const m = Math.max(1, Math.round(v * COMMONWEALTH_REFUGEES)); p[k] = m; n += m; species++; }
  return n ? { to, p, n, species } : null;
}

/** `pid` is losing world P: move its refugees (they may overfill the housing there). Returns what refugeesFrom found, or null. */
export function refugeesFlee(world, P, pid) {
  const R = refugeesFrom(world, P, pid);
  if (!R) return null;
  const A = world.citizens[P.id].p, B = world.citizens[R.to.id].p;
  for (const [k, m] of Object.entries(R.p)) {
    A[k] = r3(A[k] - m);
    if (!(A[k] > 0)) delete A[k];
    B[k] = r3((B[k] || 0) + m);
  }
  return R;
}

// ---------------------------------------------------------------- the count

const r3 = (x) => Math.round(x * 1000) / 1000;

/**
 * One population count at grid index `tick` (game time tick × POP_STEP_MS). For every world: cloning vats make their
 * holder's species (while there is room), then POP_GROWTH of the empty housing fills at the species ratio already
 * there; every AUTO_DOME_HOURS each world gets a new dome (after the count).
 */
export function census(world, tick) {
  const dome = tick % AUTO_DOME_STEPS === 0, t = tick * POP_STEP_MS;
  // 3.0 Liberation Front (11 Dec 2026): its species' births count double, never past the housing.
  const bm = new Map(), bmOf = (o) => { let v = bm.get(o); if (v === undefined) bm.set(o, (v = birthMult(world, o, t))); return v; };
  const libs = !!world.gov && Object.values(world.gov).some((g) => g.cur === 'liberation' || g.next === 'liberation');
  for (const P of world.planets) {
    const C = world.citizens[P.id];
    if (!C) continue;
    let tot = popOf(C), room = housingOf(C) - tot;
    if (room > 0 && C.v > 0 && P.owner !== null) {
      const k = playerSpecies(P.owner), add = Math.min(room, C.v * VAT_RATE * POP_STEP_HOURS * bmOf(P.owner));
      C.p[k] = r3((C.p[k] || 0) + add); tot += add; room -= add;
    }
    if (room > 0) {
      const g = room * stepFor(world, P, t);
      if (tot > 0 && !libs) for (const k of Object.keys(C.p)) C.p[k] = r3(C.p[k] + (g * C.p[k]) / tot);
      else if (tot > 0) {
        // Each species' share of the births, doubled for the Liberation Front's, all scaled down if that would overfill.
        const ks = Object.keys(C.p), adds = ks.map((k) => (g * C.p[k] * bmOf(speciesOwner(world, k))) / tot);
        const sum = adds.reduce((a, b) => a + b, 0), f = sum > room ? room / sum : 1;
        ks.forEach((k, i) => { C.p[k] = r3(C.p[k] + adds[i] * f); });
      }
      // A world with nobody on it (e.g. purged) grows nobody: only cloning vats or merchants bring a species back
      // (owner, 11 Dec 2026: "if there is no species on a planet citizens shouldn't spawn").
    }
    if (dome) C.d++;
  }
}

/** Game time of the next count after world.popTick. */
export const nextCensusAt = (world) => (world.popTick + 1) * POP_STEP_MS;
