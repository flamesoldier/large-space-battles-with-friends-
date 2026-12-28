// Auto build (owner, 22 Dec 2026: "my players have been asking for an auto build function for a while to auto build
// anything when the player has enough money merchant shipyard, shipyards, defences, vats and for domes it should have an
// option to build when a planet gets full or they could even set how much spare space they want each planet to have").
//
// world.autob[pid] = {
//   keep,                          credits auto build never touches
//   dome: { on, spare },           all the player's worlds: keep `spare` places of housing empty (0 = build when full)
//   vat:  { on, max },             all worlds: cloning vats up to `max` a world (null = no limit)
//   w: { [planetId]: { dome?, vat? } }   one world's own setting instead (same shapes; { on: false } = off there)
//   rules: [{ id, kind: 'yard' | 'myard' | 'def', planet, design, max }]   keep building this design at this world
//                                  until it has `max` of them (null = no limit; defences destroyed are built again)
//          planet: null (28 Dec 2026, owner: "autobuild shipyards for all planets so lets say they want 1 or more of a design on
//                                  all planets"): at every world the player holds, new ones too, `max` a world; each turn's goes to
//                                  the world with the fewest. A world with its own auto-build of the same design follows that one instead.
//          and { id, kind: 'pir', fleet, ships: { designId: n } }   keep a pirate fleet at this strength (owner, 22 Dec
//                                  2026: "add replenish pirate fleet to auto build"): the ships it loses are hired again;
//                                  again: true = beaten by merchants, it's sent after them again once at full strength (23 Dec)
//   turn,                          key of the auto-build that bought last (a rule's id, or 'vat')
//   last: { t, text, cr },         what the last check bought (for the player's own window)
// }
// Kept at the top level of the world (only what changed is sent to players), and rules name designs by id, never
// by their blocks (a giant design would be re-sent with every change).
//
// The rules he chose (22 Dec 2026): domes first; everything else TAKES TURNS, one each, and the credits are saved up
// for whoever's turn it is (so a dear shipyard still gets built); every auto-build can have a target. An auto-build
// that can't build for another reason than credits (not researched, world lost, target reached) is passed over.
// Checked every AUTO_EVERY_MIN of game time by an 'autob' event (world.autobNext), like the bots' turn, and at once
// when a setting changes. Nothing here is random: a check depends only on the world.

import { DOME_PRICE, VAT_PRICE, DOME_CAPACITY, shipyardPrice, crowdingSurcharge, defensePrice, merchantYardPrice, MAX_SHIPYARD_ORDER, MAX_DEFENSE_ORDER, MAX_BUILDING_ORDER } from '../shared/economy.js';
import { analyzeDesign, merchantProblem } from '../shared/shipStats.js';
import { isMerchantBlock } from '../shared/blocks.js';
import { popOf, housingOf } from './citizens.js';
import { yardN } from './yards.js';
import { needTech, researchProblem } from './research.js';
import { tradeOn, buildMerchantYard } from './trade.js';
import { piratesOn, pirateFleets, hirePirates, hireProblem, pirateCost, sendPiratesBack, MAX_PIRATE_HIRE } from './pirates.js';
import { log, registerDesign, designOf, buildShipyard, buildDefense, buyBuildings, defenseProblem, yardListValue, countShips } from './world.js';

export const AUTO_EVERY_MIN = 10;
const AUTO_EVERY_MS = AUTO_EVERY_MIN * 60000;
export const MAX_AUTO_RULES = 100; // a player's auto-builds of shipyards, merchant shipyards and defences
export const MAX_AUTO_NUMBER = 1000000; // the biggest target, or spare housing, that can be typed
// Most domes, and most turns of everything else, one check buys a player (25 Dec 2026, owner: 1,000,000; were 500 and 5,000, and 100 of any
// one thing): only a guard, the credits are the real limit, and the next check carries on.
const MAX_AUTO_DOMES = 1000000, MAX_AUTO_TURNS = 1000000;
const KIND_NAME = { yard: 'shipyard', myard: 'merchant shipyard', def: 'defence' };

const BLANK = Object.freeze({ keep: 0, dome: Object.freeze({ on: false, spare: 0 }), vat: Object.freeze({ on: false, max: null }), w: Object.freeze({}), rules: Object.freeze([]), turn: null });
/** A player's auto build settings (never null; don't change what it returns). */
export const autoOf = (world, pid) => world.autob?.[pid] ?? BLANK;
function mine(world, pid) {
  world.autob ||= {};
  return (world.autob[pid] ||= { keep: 0, dome: { on: false, spare: 0 }, vat: { on: false, max: null }, w: {}, rules: [], turn: null });
}
/** The dome / vat setting in force at one world: its own if it has one, else the all-worlds one. */
export const autoDomeAt = (A, planetId) => A.w[planetId]?.dome ?? A.dome;
export const autoVatAt = (A, planetId) => A.w[planetId]?.vat ?? A.vat;
const active = (A) => A.dome.on || A.vat.on || A.rules.length > 0 || Object.values(A.w).some((o) => o.dome?.on || o.vat?.on);

/** When auto build next checks (game time), or Infinity when nobody uses it. */
export const autoBuildDue = (world) => world.autobNext ?? Infinity;
/** A setting changed: check at once (the next tick), or stop checking when nobody uses it any more. */
function touch(world) {
  const any = Object.entries(world.autob || {}).some(([pid, A]) => active(A) && !world.players[pid]?.eliminated);
  if (any) world.autobNext = Math.min(world.autobNext ?? Infinity, world.clock);
  else delete world.autobNext;
}

const whole = (x, lo, hi) => { const n = Math.floor(Number(x)); return Number.isFinite(n) && n >= lo ? Math.min(hi, n) : null; };
/** A target as typed: blank / null = no limit, else 1 to MAX_AUTO_NUMBER. Returns undefined if it isn't a number. */
function cleanMax(x) {
  if (x === null || x === undefined || x === '') return null;
  const n = whole(x, 1, MAX_AUTO_NUMBER);
  return n === null ? undefined : n;
}
function cleanDome(d) {
  if (!d || typeof d !== 'object') return null;
  const spare = whole(d.spare ?? 0, 0, MAX_AUTO_NUMBER);
  return spare === null ? null : { on: !!d.on, spare };
}
function cleanVat(v) {
  if (!v || typeof v !== 'object') return null;
  const max = cleanMax(v.max);
  return max === undefined ? null : { on: !!v.on, max };
}
function player(world, pid) {
  const pl = world.players[pid];
  if (!pl) return { error: 'No such player.' };
  if (pl.eliminated) return { error: `${pl.name} is out of the game.` };
  return { pl };
}

/** The all-worlds settings: { keep?, dome?: { on, spare }, vat?: { on, max } } (what's left out stays). Returns { ok, error? }. */
export function setAutoBuild(world, pid, { keep, dome, vat } = {}) {
  const { error } = player(world, pid);
  if (error) return { ok: false, error };
  const k = keep === undefined ? undefined : whole(keep === '' || keep === null ? 0 : keep, 0, 1e12);
  if (k === null) return { ok: false, error: 'Credits to keep: type a number, 0 or more.' };
  const d = dome === undefined ? undefined : cleanDome(dome), v = vat === undefined ? undefined : cleanVat(vat);
  if (d === null) return { ok: false, error: `Empty places to keep: a number from 0 to ${MAX_AUTO_NUMBER.toLocaleString()}.` };
  if (v === null) return { ok: false, error: `Cloning vats a world: a number from 1 to ${MAX_AUTO_NUMBER.toLocaleString()}, or blank for no limit.` };
  const A = mine(world, pid);
  if (k !== undefined) A.keep = k;
  if (d) A.dome = d;
  if (v) A.vat = v;
  touch(world);
  return { ok: true };
}

/**
 * One world's own dome / vat setting: { dome?, vat? }, each { on, spare } / { on, max }, or null to follow the
 * all-worlds setting again (left out: unchanged). Only worlds you hold. Returns { ok, error? }.
 */
export function setAutoWorld(world, pid, planetId, { dome, vat } = {}) {
  const { error } = player(world, pid);
  if (error) return { ok: false, error };
  const P = world.planets[planetId];
  if (!P || P.owner !== pid) return { ok: false, error: 'You can only set auto build on your own worlds.' };
  const d = dome === undefined || dome === null ? dome : cleanDome(dome), v = vat === undefined || vat === null ? vat : cleanVat(vat);
  if (dome && !d) return { ok: false, error: `Empty places to keep: a number from 0 to ${MAX_AUTO_NUMBER.toLocaleString()}.` };
  if (vat && !v) return { ok: false, error: `Cloning vats: a number from 1 to ${MAX_AUTO_NUMBER.toLocaleString()}, or blank for no limit.` };
  const A = mine(world, pid), o = { ...(A.w[P.id] || {}) };
  if (d === null) delete o.dome; else if (d) o.dome = d;
  if (v === null) delete o.vat; else if (v) o.vat = v;
  if (o.dome || o.vat) A.w[P.id] = o; else delete A.w[P.id];
  touch(world);
  return { ok: true };
}

/**
 * Keep building `design` (decoded) at one of your worlds: kind 'yard' (shipyards), 'myard' (merchant shipyards) or
 * 'def' (defences), until the world has `max` of them (null / blank = no limit). The same design again at the same
 * world changes its target. planetId null: at every world you hold, now and later. Returns { ok, error?, rule, changed? }.
 */
export function addAutoRule(world, pid, planetId, kind, design, max) {
  const { error } = player(world, pid);
  if (error) return { ok: false, error };
  const all = planetId === null, P = all ? null : world.planets[planetId];
  if (!all && (!P || P.owner !== pid)) return { ok: false, error: 'You can only set auto build on your own worlds.' };
  if (!Object.hasOwn(KIND_NAME, kind)) return { ok: false, error: 'Unknown kind of auto build.' };
  const m = cleanMax(max);
  if (m === undefined) return { ok: false, error: `The target is a number from 1 to ${MAX_AUTO_NUMBER.toLocaleString()}, or blank for no limit.` };
  const why = kind === 'def' ? defenseProblem(design)
    : kind === 'myard' ? (!tradeOn(world) ? 'This galaxy has no trade.' : merchantProblem(design))
    : design.cells?.some(isMerchantBlock) ? 'Cargo holds and cloning vats are for merchant ships: auto build a merchant shipyard for this design.' : null;
  if (why) return { ok: false, error: why };
  let id;
  try { id = registerDesign(world, pid, design, kind === 'def', kind === 'myard'); } catch (e) { return { ok: false, error: e.message }; }
  if (kind === 'myard') { const a = analyzeDesign(design), D = world.designs[id]; D.merchant = true; D.cargo = a.cargo; D.clones = a.clones; } // as buildMerchantYard
  const A = mine(world, pid);
  const at = all ? null : P.id;
  let R = A.rules.find((r) => r.planet === at && r.kind === kind && r.design === id);
  const changed = !!R;
  if (R) R.max = m;
  else {
    if (A.rules.length >= MAX_AUTO_RULES) return { ok: false, error: `You can have ${MAX_AUTO_RULES} auto-builds of shipyards and defences: stop one first.` };
    R = { id: `a${world.nextId++}`, kind, planet: at, design: id, max: m };
    A.rules.push(R);
  }
  touch(world);
  return { ok: true, rule: R, changed };
}

/** Change an auto-build's target ({ max }: null / blank = no limit). Returns { ok, error? }. */
export function setAutoRule(world, pid, ruleId, { max } = {}) {
  const R = autoOf(world, pid).rules.find((r) => r.id === ruleId);
  if (!R) return { ok: false, error: 'No such auto-build.' };
  if (R.kind === 'pir') return { ok: false, error: 'A pirate fleet is kept at the ships it had: set that from the Pirates window.' };
  const m = cleanMax(max);
  if (m === undefined) return { ok: false, error: `The target is a number from 1 to ${MAX_AUTO_NUMBER.toLocaleString()}, or blank for no limit.` };
  R.max = m;
  touch(world);
  return { ok: true };
}

/** Stop an auto-build (what it built stays). Returns { ok, error? }. */
export function removeAutoRule(world, pid, ruleId) {
  const A = world.autob?.[pid], k = A ? A.rules.findIndex((r) => r.id === ruleId) : -1;
  if (k < 0) return { ok: false, error: 'No such auto-build.' };
  A.rules.splice(k, 1);
  touch(world);
  return { ok: true };
}

/**
 * Replenish a pirate fleet (owner, 22 Dec 2026: "add replenish pirate fleet to auto build"): keep one of your pirate
 * fleets at the ships it has right now; the ones it loses are hired again, one a turn like every other auto-build.
 * Called again for the same fleet it takes the fleet as it is now as the new full strength. Hiring more by hand (or
 * merging a fleet in) raises the full strength by itself (autoPirateGrew). Returns { ok, error?, rule, changed? }.
 */
export function setAutoPirate(world, pid, fleetId) {
  const { error } = player(world, pid);
  if (error) return { ok: false, error };
  if (!piratesOn(world)) return { ok: false, error: 'This galaxy has no piracy.' };
  const F = pirateFleets(world).find((x) => x.id === fleetId && x.owner === pid);
  if (!F) return { ok: false, error: 'That isn\'t one of your pirate fleets.' };
  const ships = {};
  for (const [d, n] of Object.entries(F.ships)) if (n > 0) ships[d] = n;
  if (!countShips(ships)) return { ok: false, error: `${F.name} has no ships: hire the ships it should have first, then auto build replaces the ones it loses.` };
  const A = mine(world, pid);
  let R = A.rules.find((r) => r.kind === 'pir' && r.fleet === F.id);
  const changed = !!R;
  if (R) R.ships = ships;
  else {
    if (A.rules.length >= MAX_AUTO_RULES) return { ok: false, error: `You can have ${MAX_AUTO_RULES} auto-builds: stop one first.` };
    R = { id: `a${world.nextId++}`, kind: 'pir', fleet: F.id, ships };
    A.rules.push(R);
  }
  touch(world);
  return { ok: true, rule: R, changed };
}
/** The auto-build that replenishes this pirate fleet, if any. */
export const autoPirateRule = (world, F) => world.autob?.[F.owner]?.rules.find((r) => r.kind === 'pir' && r.fleet === F.id);
/**
 * Tick or untick "go back" on a replenished fleet (owner, 23 Dec 2026: "a tickable option… once the fleet is rebuilt it will
 * attack the same target again"; off unless ticked). Returns { ok, error? }.
 */
export function setAutoPirateAgain(world, pid, fleetId, on) {
  const { error } = player(world, pid);
  if (error) return { ok: false, error };
  const F = pirateFleets(world).find((x) => x.id === fleetId && x.owner === pid), R = F && autoPirateRule(world, F);
  if (!R) return { ok: false, error: 'Switch on Auto replenish for that pirate fleet first.' };
  if (on) R.again = true; else delete R.again;
  touch(world);
  return { ok: true };
}
/** A pirate fleet got ships (hired by hand, or a fleet merged in): its full strength is at least what it has now. */
export function autoPirateGrew(world, F) {
  const R = autoPirateRule(world, F);
  if (!R) return;
  for (const [d, n] of Object.entries(F.ships)) if (n > (R.ships[d] || 0)) R.ships[d] = n;
}
/** A pirate fleet is gone (merged away, disbanded): so is its auto-build. */
export function autoPirateGone(world, pid, fleetId) {
  const A = world.autob?.[pid], k = A ? A.rules.findIndex((r) => r.kind === 'pir' && r.fleet === fleetId) : -1;
  if (k < 0) return;
  A.rules.splice(k, 1);
  touch(world);
}

/** How many of a rule's design world P has now (defences: standing there; shipyards: also ones being changed). */
function haveOf(world, pid, R, P) {
  if (R.kind === 'yard') return P.yards.reduce((s, y) => s + (y.design === R.design ? yardN(y) : 0), 0);
  if (R.kind === 'myard') return (P.myards || []).reduce((s, y) => s + (y.design === R.design ? yardN(y) : 0), 0);
  return P.garrison.reduce((s, g) => s + (g.owner === pid && g.design === R.design ? g.n : 0), 0);
}

/**
 * autoPlan's part for an auto-build at every world the player holds (rule.planet null): each turn's goes to the world with the
 * fewest that is under the target. Worlds with their own auto-build of the design keep to that one; merchant shipyards wait for a
 * world's trade route. Worlds are gone through in rounds, not searched every turn (a rich player's check can be very many turns).
 */
function everywhere(world, pid, A, R, held) {
  const st = { key: R.id, rule: R, n: 0, cost: 0, have: 0, full: 0, why: null, ws: [], wants: () => false };
  const D = Object.hasOwn(world.designs, R.design) ? world.designs[R.design] : null;
  if (!D) { st.why = 'That design is gone.'; return st; }
  const own = new Set(A.rules.filter((r) => r.planet !== null && r.kind === R.kind && r.design === R.design).map((r) => r.planet));
  const design = designOf(world, R.design), yard = R.kind === 'yard', most = R.kind === 'def' ? MAX_DEFENSE_ORDER : MAX_SHIPYARD_ORDER;
  st.why = R.kind === 'def' ? defenseProblem(design) || researchProblem(world, pid, design)
    : R.kind === 'myard' ? (!tradeOn(world) ? 'This galaxy has no trade.' : needTech(world, pid, 'merchant') || merchantProblem(design) || researchProblem(world, pid, design))
    : researchProblem(world, pid, design);
  const mine = held.filter((P) => !own.has(P.id));
  for (const P of mine) {
    if (R.kind === 'myard' && !world.routes?.[P.id]) continue;
    const have = haveOf(world, pid, R, P);
    st.have += have;
    if (R.max != null && have >= R.max) st.full++;
    st.ws.push({ P, have, n: 0, existing: yard ? yardListValue(P) : 0 });
  }
  if (!st.why && !st.ws.length) st.why = !held.length ? 'You hold no worlds.' : !mine.length ? 'Every world has its own auto-build of this design.' : 'None of your worlds has a trade route yet (Trade button).';
  if (st.why) return st;
  const each = R.kind === 'def' ? defensePrice(design) : R.kind === 'myard' ? merchantYardPrice(design) : shipyardPrice(design);
  const open = (x) => x.n < most && (R.max == null || x.have + x.n < R.max);
  let at = 0, level = -1, pick = null; // this round goes to the worlds with `level` or fewer, in order
  st.wants = () => {
    if (pick && open(pick) && pick.have + pick.n <= level) return true;
    pick = null;
    for (let round = 0; round < 2 && !pick; round++) {
      for (; at < st.ws.length && !pick; at++) if (open(st.ws[at]) && st.ws[at].have + st.ws[at].n <= level) pick = st.ws[at];
      if (pick || round) break;
      level = Infinity; at = 0;
      for (const x of st.ws) if (open(x)) level = Math.min(level, x.have + x.n);
      if (level === Infinity) { level = -1; return false; }
    }
    return !!pick;
  };
  st.price = () => (yard ? each + crowdingSurcharge(each, pick.existing + pick.n * each) : each);
  st.take = (price) => { pick.n++; st.n++; st.cost += price; };
  st.planet = () => pick.P.id;
  return st;
}

/**
 * What a check would do for this player right now, without doing it (the page shows it; runAutoBuild carries it out):
 * {
 *   domes: [{ planet, n }], vats: [{ planet, n, free }], rules: [{ rule, n, cost, at: [{ planet, n }] }],   what it buys
 *   turn,                              the key that buys last (to remember), or undefined
 *   next: { key, planet, price } | null   what it is saving for (key: 'dome', 'vat' or a rule's id)
 *   info: { [ruleId]: { have, why, worlds?, full? } }, vatWhy, domeWhy                why something isn't building (null: it is fine)
 *   spendable                          credits above the amount kept back
 * }
 */
export function autoPlan(world, pid) {
  const A = autoOf(world, pid), pl = world.players[pid];
  const out = { domes: [], vats: [], rules: [], turn: undefined, next: null, info: {}, vatWhy: null, domeWhy: null, spendable: 0 };
  if (!pl || pl.eliminated) return out;
  out.spendable = Math.max(0, pl.credits - A.keep);
  let money = pl.credits - A.keep + 1e-6;
  const held = world.planets.filter((P) => P.owner === pid);
  const extraRoom = new Map(); // planet → housing the domes bought in this check add

  // 1. Biosphere domes come first: one at a time to the world furthest under its spare places.
  if (world.citizens) {
    const need = [];
    for (const P of held) {
      const s = autoDomeAt(A, P.id), C = world.citizens[P.id];
      if (!s.on || !C) continue;
      const short = Math.max(s.spare || 0, 1) - (housingOf(C) - popOf(C));
      if (short > 0) need.push({ P, short, n: 0 });
    }
    if (need.length) out.domeWhy = needTech(world, pid, 'dome');
    if (need.length && !out.domeWhy) {
      for (let left = MAX_AUTO_DOMES; left > 0; left--) {
        let b = null;
        for (const x of need) if (x.short > 0 && x.n < MAX_BUILDING_ORDER && (!b || x.short > b.short)) b = x;
        if (!b) break;
        if (money < DOME_PRICE) { out.next = { key: 'dome', planet: b.P.id, price: DOME_PRICE }; break; }
        money -= DOME_PRICE; b.short -= DOME_CAPACITY; b.n++;
      }
      for (const x of need) if (x.n) { out.domes.push({ planet: x.P.id, n: x.n }); extraRoom.set(x.P.id, x.n * DOME_CAPACITY); }
    }
  }

  // 2. Everything else takes turns, in the order of the list (cloning vats last), starting after whoever bought last.
  const parts = [];
  for (const R of A.rules) {
    if (R.kind === 'pir') { // a pirate fleet kept at strength: each turn hires one ship, of the design furthest under its number
      const F = pirateFleets(world).find((x) => x.id === R.fleet && x.owner === pid);
      const st = { key: R.id, rule: R, n: 0, cost: 0, have: 0, full: countShips(R.ships), why: null, miss: [] };
      let pick = null;
      if (!F) st.why = 'That pirate fleet is gone.';
      else {
        st.why = piratesOn(world) ? needTech(world, pid, 'pirates') : 'This galaxy has no piracy.';
        for (const [d, full] of Object.entries(R.ships)) {
          const cur = F.ships[d] || 0;
          st.have += Math.min(cur, full);
          if (cur < full && !hireProblem(world, d)) st.miss.push({ d, cur, full, n: 0, each: pirateCost(world, d) });
        }
      }
      const gap = (m) => (m.full - m.cur - m.n) / m.full;
      st.wants = () => {
        pick = null;
        if (st.why || st.n >= MAX_PIRATE_HIRE) return false;
        for (const m of st.miss) if (gap(m) > 0 && (!pick || gap(m) > gap(pick))) pick = m;
        return !!pick;
      };
      st.price = () => pick.each;
      st.take = (price) => { pick.n++; st.n++; st.cost += price; };
      out.info[R.id] = st;
      parts.push(st);
      continue;
    }
    if (R.planet === null) { parts.push(out.info[R.id] = everywhere(world, pid, A, R, held)); continue; }
    const P = world.planets[R.planet], D = Object.hasOwn(world.designs, R.design) ? world.designs[R.design] : null;
    const st = { key: R.id, rule: R, n: 0, cost: 0, have: 0, why: null, cap: R.kind === 'def' ? MAX_DEFENSE_ORDER : MAX_SHIPYARD_ORDER };
    if (!P || P.owner !== pid) st.why = `You don't hold ${P ? P.name : 'that world'}.`;
    else if (!D) st.why = 'That design is gone.';
    else {
      const design = designOf(world, R.design);
      st.have = haveOf(world, pid, R, P);
      st.why = R.kind === 'def' ? defenseProblem(design) || researchProblem(world, pid, design)
        : R.kind === 'myard' ? (!tradeOn(world) ? 'This galaxy has no trade.' : needTech(world, pid, 'merchant') || merchantProblem(design) || researchProblem(world, pid, design) || (world.routes?.[P.id] ? null : `${P.name} has no trade route yet (Trade button).`))
        : researchProblem(world, pid, design);
      if (!st.why) {
        const each = R.kind === 'def' ? defensePrice(design) : R.kind === 'myard' ? merchantYardPrice(design) : shipyardPrice(design);
        const existing = R.kind === 'yard' ? yardListValue(P) : 0;
        st.price = () => (R.kind === 'yard' ? each + crowdingSurcharge(each, existing + st.n * each) : each);
      }
    }
    st.wants = () => !st.why && st.n < st.cap && (R.max == null || st.have + st.n < R.max);
    st.take = (price) => { st.n++; st.cost += price; };
    out.info[R.id] = st;
    parts.push(st);
  }
  if (world.citizens) {
    // Cloning vats: one auto-build for all the player's worlds; each turn's vat goes to the world with the fewest that
    // still has empty housing (a vat on a full world makes nobody) and is under its target.
    const ws = [];
    for (const P of held) {
      const s = autoVatAt(A, P.id), C = world.citizens[P.id];
      if (s.on && C) ws.push({ P, C, max: s.max, room: housingOf(C) - popOf(C) + (extraRoom.get(P.id) || 0), n: 0 });
    }
    if (ws.length) {
      const tech = needTech(world, pid, 'vats');
      let free = pl.freeVats || 0, pick = null;
      const open = (x) => x.n < MAX_BUILDING_ORDER && (x.max == null || x.C.v + x.n < x.max);
      const best = () => {
        let b = null;
        for (const x of ws) if (open(x) && x.room >= 1 && (!b || x.C.v + x.n < b.C.v + b.n || (x.C.v + x.n === b.C.v + b.n && x.room > b.room))) b = x;
        return b;
      };
      out.vatWhy = tech || (ws.some(open) ? (ws.some((x) => open(x) && x.room >= 1) ? null : 'No empty housing: vats wait for a dome.') : 'Every world has reached its target.');
      const st = {
        key: 'vat', n: 0, cost: 0, ws,
        wants: () => !tech && !!(pick = best()),
        price: () => (free > 0 ? 0 : VAT_PRICE),
        take: (price) => { pick.n++; st.n++; st.cost += price; if (free > 0) { free--; pick.free = (pick.free || 0) + 1; } },
        planet: () => pick?.P.id,
      };
      parts.push(st);
    }
  }
  if (parts.length && !out.next) { // still short of a dome: the credits are being saved for it, nothing else is bought
    let at = parts.findIndex((p) => p.key === A.turn) + 1; // nobody yet (or that auto-build is gone): from the top
    for (let guard = 0; guard < MAX_AUTO_TURNS; guard++) {
      let p = null;
      for (let k = 0; k < parts.length && !p; k++) { const q = parts[(at + k) % parts.length]; if (q.wants()) p = q; }
      if (!p) break;
      const price = p.price();
      if (money < price) { out.next = { key: p.key, planet: p.planet ? p.planet() : p.rule.planet, price }; break; }
      money -= price; p.take(price);
      out.turn = p.key;
      at = parts.indexOf(p) + 1;
    }
  }
  for (const p of parts) {
    if (p.key === 'vat') { for (const x of p.ws) if (x.n) out.vats.push({ planet: x.P.id, n: x.n, free: x.free || 0 }); }
    else if (p.n) out.rules.push({ rule: p.rule, n: p.n, cost: p.cost, at: p.ws ? p.ws.filter((x) => x.n).map((x) => ({ planet: x.P.id, n: x.n })) : [{ planet: p.rule.planet, n: p.n }], hire: p.miss ? p.miss.filter((m) => m.n).map((m) => ({ design: m.d, n: m.n })) : undefined });
  }
  for (const [id, st] of Object.entries(out.info)) {
    const max = st.rule.kind === 'pir' ? st.full : st.rule.max;
    out.info[id] = st.ws ? { have: st.have, why: st.why, max, worlds: st.ws.length, full: st.full, done: !st.why && max != null && st.full >= st.ws.length }
      : { have: st.have, why: st.why, max, done: !st.why && max != null && st.have >= max };
  }
  return out;
}

const several = (n, one, many = `${one}s`) => (n === 1 ? `a ${one}` : `${n.toLocaleString()} ${many}`);

/** Carry out one player's check. Returns how many things were bought. */
function autoTurn(world, pid) {
  const A = world.autob[pid], pl = world.players[pid], plan = autoPlan(world, pid);
  const mark = world.nextId, before = pl.credits;
  const shown = [], quiet = []; // shipyards and defences are news to everyone (as when built by hand); domes and vats are not
  let n = 0, where = null;
  for (const d of plan.domes) {
    if (!buyBuildings(world, pid, d.planet, 'dome', d.n).ok) continue;
    n += d.n; quiet.push(`${several(d.n, 'biosphere dome')} at ${world.planets[d.planet].name}`);
  }
  for (const b of plan.rules) {
    const R = b.rule;
    if (R.kind === 'pir') { // (never in the log: nobody is shown who hires pirates)
      let got = 0;
      for (const h of b.hire) if (hirePirates(world, pid, h.design, h.n, R.fleet).ok) got += h.n;
      if (got) { n += got; quiet.push(`${several(got, 'pirate ship')} for ${pirateFleets(world).find((x) => x.id === R.fleet)?.name ?? 'a pirate fleet'}`); }
      continue;
    }
    const design = designOf(world, R.design);
    let got = 0, built = null;
    const spots = [];
    for (const x of b.at) {
      const r = R.kind === 'def' ? buildDefense(world, pid, x.planet, design, x.n)
        : R.kind === 'myard' ? buildMerchantYard(world, pid, x.planet, design, x.n)
        : buildShipyard(world, pid, x.planet, design, x.n);
      if (!r.ok) continue;
      built = R.kind === 'def' ? r.design : r.yard.design;
      got += x.n; spots.push(x.planet);
    }
    if (!got) continue;
    // The design may have been stored again under another id (two of the player's designs renamed to the same
    // thing): follow it, so the target goes on counting what this auto-build builds.
    if (built !== R.design) R.design = built;
    n += got; where ??= spots[0];
    shown.push(`${several(got, `${world.designs[built].name} ${KIND_NAME[R.kind]}`)} ${spots.length > 1 ? `across ${spots.length} worlds` : `at ${world.planets[spots[0]].name}`}`);
  }
  for (const v of plan.vats) {
    if (!buyBuildings(world, pid, v.planet, 'vat', v.n).ok) continue;
    n += v.n; quiet.push(`${several(v.n, 'cloning vat')} at ${world.planets[v.planet].name}`);
  }
  if (plan.turn !== undefined) A.turn = plan.turn;
  if (!n) return 0;
  const spent = Math.round(before - pl.credits);
  // One line for the whole check instead of one for every order.
  world.log = world.log.filter((e) => !(e.id >= mark));
  if (shown.length) log(world, 'yard', `${pl.name}'s auto build: ${shown.join(', ')}.`, { planet: where, players: [pid] });
  A.last = { t: world.clock, text: [...shown, ...quiet].join(', '), cr: spent };
  return n;
}

/** Every player's auto build checks now, and the next check is set. Returns the number of things bought. */
export function runAutoBuild(world) {
  let n = 0, any = false;
  for (const [key, A] of Object.entries(world.autob || {})) {
    const pid = Number(key), pl = world.players[pid];
    if (!pl || pl.eliminated || !active(A)) continue;
    any = true;
    n += autoTurn(world, pid);
    sendPiratesBack(world, pid);
  }
  if (any) world.autobNext = world.clock + AUTO_EVERY_MS; else delete world.autobNext;
  return n;
}
