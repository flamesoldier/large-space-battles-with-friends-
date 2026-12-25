// Version 3.0: trade (owner, 7 Dec 2026: "my players wanted a deeper economy system so I want to add trade and piracy").
//
// Every world makes some resources and wants others (made once, with the map: `world.goods`). A world naturally wants a
// resource when the nearest world making it is far away, or when few worlds make it, so the rare resources are wanted
// almost everywhere. A player builds merchant shipyards (like shipyards, for merchant designs: ships with Cargo hold
// and/or Cloning vats units) and sets one trade route per world: a chain of worlds joined by hyperlanes, starting at
// that world, through their own worlds and those of players they're allied or trading with. Every
// MERCHANT_INTERVAL_MIN the world's merchant shipyards make MERCHANT_SHIPS ships each, which set off at once along the
// route and back. Nothing is tracked on the way: the trip is worked out when it starts (credits, tolls, citizens) and
// paid when the timer runs out (`world.trips`). More cargo holds earn more; a route where one world makes a resource
// another wants earns far more; every world on the route held by someone else is paid a toll on top (17 Dec 2026: extra
// money for its owner, nothing off the trip's pay); Cloning
// vats make citizens of the owner's species at every world on the route. Every number is a placeholder (economy.js).
//
// Data (only in galaxies made since this went in; older saves have no `world.goods` and no trade):
//   world.goods[planetId] = { m: [resource keys it makes], w: [resource keys it wants] }   (top level, never changes)
//   world.routes[planetId] = { owner, stops: [planetId, …] }   stops[0] is the world itself
//   world.trips = [{ id, owner, from, stops, ships, holds, vats, depart, back, profit, tolls: [[pid, cr]], net, clones, matches }]
//   planet.myards = [{ id, design, list, paid, since, built }], planet.mnext = next departure (game ms)
//   player.trade = { trips, earned, tolls, clones }

import { yardN, countYards, stackYards, splitYard } from './yards.js';
import { mulberry32 } from '../shared/rng.js';
import { analyzeDesign, merchantProblem } from '../shared/shipStats.js';
import {
  merchantYardPrice, MERCHANT_SHIPS, MERCHANT_INTERVAL_MIN, TRADE_BASE, RESOURCE_VALUE, TOLL_SHARE, CLONES_PER_VAT, MAX_SHIPYARD_ORDER,
} from '../shared/economy.js';
import { HOUR_MS } from './rules.js';
import { travelSpeed, laneSpeed } from './routes.js';
import { playerSpecies } from './citizens.js';
import { log, allied, relationOf, registerDesign, worldLanes, designOf } from './world.js';
import { noteIncome, noteEarn, noteSpend } from './stats.js';
import { needTech, researchProblem } from './research.js';
import { birthMult } from './government.js';

export const MERCHANT_MS = MERCHANT_INTERVAL_MIN * 60 * 1000;

/**
 * The resources. 11 Dec 2026 (owner: "each planet makes one resource and wants 3, 1 common, 1 uncommon, 1 rare… 2 rare, 4
 * uncommon and 8 common… for every 14 planets 2 make rare, 4 make uncommon and 8 make common"; he chose these names):
 * Exotic crystals went (kept in RESOURCE only so older galaxies that have it still read), Nitrogen, Salt and Aluminium came.
 */
export const RESOURCES = [
  { key: 'ice', name: 'Water ice', tier: 'common' },
  { key: 'ore', name: 'Iron ore', tier: 'common' },
  { key: 'sil', name: 'Silicates', tier: 'common' },
  { key: 'grain', name: 'Grain', tier: 'common' },
  { key: 'fuel', name: 'Hydrocarbons', tier: 'common' },
  { key: 'nitro', name: 'Nitrogen', tier: 'common' },
  { key: 'salt', name: 'Salt', tier: 'common' },
  { key: 'alu', name: 'Aluminium', tier: 'common' },
  { key: 'copper', name: 'Copper', tier: 'uncommon' },
  { key: 'rare', name: 'Rare earths', tier: 'uncommon' },
  { key: 'spice', name: 'Spices', tier: 'uncommon' },
  { key: 'gel', name: 'Medical gel', tier: 'uncommon' },
  { key: 'he3', name: 'Helium-3', tier: 'rare' },
  { key: 'anti', name: 'Antimatter', tier: 'rare' },
];
/** Resources only older galaxies have (made before 11 Dec 2026). */
const RETIRED = [{ key: 'crystal', name: 'Exotic crystals', tier: 'rare' }];
export const RESOURCE = Object.fromEntries([...RESOURCES, ...RETIRED].map((r) => [r.key, r]));
export const resourceValue = (key) => RESOURCE_VALUE[RESOURCE[key]?.tier] ?? 0;
export const TIERS = ['common', 'uncommon', 'rare'];
/** The resources a galaxy uses: today's list, plus any retired one its worlds still make or want. */
export function resourcesIn(world) {
  const used = new Set();
  for (const g of Object.values(world.goods || {})) for (const k of [...g.m, ...g.w]) used.add(k);
  return [...RESOURCES, ...RETIRED.filter((r) => used.has(r.key))];
}

/** Does this galaxy have trade? (Made since trade went in.) */
export const tradeOn = (world) => !!world.goods;

// ---------------------------------------------------------------- resources, made with the map

/**
 * Every world makes exactly one resource and wants three: one common, one uncommon and one rare, never its own (owner, 11 Dec
 * 2026). Makers: each of the 14 resources is made by about the same number of worlds (N ÷ 14, so 2 in 14 worlds make a rare
 * one, 4 in 14 an uncommon one, 8 in 14 a common one), spread out over the map; home worlds make a common one. Wants: a world
 * would rather want what isn't made near it, but every resource of a tier is wanted by about the same number of worlds (each
 * rare one by about half the galaxy). Before (9 Dec 2026), each world wanted the resource of each tier whose nearest maker was
 * furthest away, so a rare made in the middle of the map could end up wanted by a single world (owner's screenshot: Exotic
 * crystals, 3 make, 1 want), and some worlds made two resources.
 */
export function setupTrade(world) {
  const r = mulberry32(world.seed * 31 + 7), P = world.planets, N = P.length;
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // How many worlds make each resource: N ÷ 14 each, the leftover handed out round a shuffled list.
  const count = new Map(RESOURCES.map((x) => [x.key, Math.floor(N / RESOURCES.length)]));
  const extra = shuffle(RESOURCES.map((x) => x.key));
  for (let k = 0; k < N % RESOURCES.length; k++) count.set(extra[k], count.get(extra[k]) + 1);
  // Who makes what: rare first (never a home world), then uncommon, then common; each new maker as far as it can be from
  // the others making the same thing (a little noise), so makers are spread over the map.
  const made = new Map(), goods = {};
  const order = [...shuffle(RESOURCES.filter((x) => x.tier === 'rare')), ...shuffle(RESOURCES.filter((x) => x.tier === 'uncommon')), ...shuffle(RESOURCES.filter((x) => x.tier === 'common'))];
  for (const res of order) {
    const mk = [];
    for (let k = 0; k < count.get(res.key); k++) {
      let free = P.filter((p) => !made.has(p.id) && (res.tier === 'common' || !(p.home >= 0)));
      if (!free.length) free = P.filter((p) => !made.has(p.id));
      if (!free.length) break;
      // Home worlds must end up with a common resource: while commons are being handed out, homes go first.
      const homes = res.tier === 'common' ? free.filter((p) => p.home >= 0) : [];
      const pool = homes.length ? homes : free;
      let best = null, bs = -Infinity;
      for (const p of pool) {
        let near = Infinity;
        for (const q of mk) near = Math.min(near, dist(p, q));
        const sc = (near === Infinity ? 0 : near) + r() * 60;
        if (sc > bs) { bs = sc; best = p; }
      }
      made.set(best.id, res.key); mk.push(best);
    }
  }
  // Any world left over (only if the counts fell short) makes the least made common resource.
  for (const p of P) if (!made.has(p.id)) {
    const c = RESOURCES.filter((x) => x.tier === 'common').map((x) => [x.key, [...made.values()].filter((v) => v === x.key).length]).sort((a, b) => a[1] - b[1])[0][0];
    made.set(p.id, c);
  }
  for (const p of P) goods[p.id] = { m: [made.get(p.id)], w: [] };
  const makers = new Map(RESOURCES.map((x) => [x.key, P.filter((p) => goods[p.id].m[0] === x.key)]));
  const SPAN = 120; // galaxy units: "far away" (neighbouring worlds are ~70–100 apart)
  for (const tier of TIERS) {
    const list = RESOURCES.filter((x) => x.tier === tier), cap = Math.floor(N / list.length), wanted = new Map(list.map((x) => [x.key, 0]));
    const pairs = [];
    for (const p of P) for (const res of list) {
      if (goods[p.id].m[0] === res.key) continue;
      let near = Infinity;
      for (const q of makers.get(res.key)) near = Math.min(near, dist(p, q));
      pairs.push([p.id, res.key, (near === Infinity ? 0 : near) / SPAN + r() * 0.8]);
    }
    pairs.sort((a, b) => b[2] - a[2]);
    const has = new Set();
    for (const p of P) { // a world making one of only two rare resources can only want the other: settle those first
      const can = list.filter((x) => x.key !== goods[p.id].m[0]);
      if (can.length === 1) { goods[p.id].w.push(can[0].key); has.add(p.id); wanted.set(can[0].key, wanted.get(can[0].key) + 1); }
    }
    for (const [id, key] of pairs) {
      if (has.has(id) || wanted.get(key) >= cap) continue;
      goods[id].w.push(key); has.add(id); wanted.set(key, wanted.get(key) + 1);
    }
    for (const p of P) if (!has.has(p.id)) { // the caps filled up first: take the least wanted one it doesn't make
      const key = list.filter((x) => x.key !== goods[p.id].m[0]).sort((a, b) => wanted.get(a.key) - wanted.get(b.key))[0].key;
      goods[p.id].w.push(key); wanted.set(key, wanted.get(key) + 1);
    }
    // Even them out: while one is wanted by 2+ more worlds than another, move a world that may (doesn't make it) across.
    const idx = (p) => goods[p.id].w.length - 1; // this tier's want is the last one added
    for (let guard = 0; guard < N; guard++) {
      const byN = list.map((x) => x.key).sort((a, b) => wanted.get(a) - wanted.get(b)), lo = byN[0], hi = byN[byN.length - 1];
      if (wanted.get(hi) - wanted.get(lo) < 2) break;
      const p = P.find((q) => goods[q.id].w[idx(q)] === hi && goods[q.id].m[0] !== lo);
      if (!p) break;
      goods[p.id].w[idx(p)] = lo; wanted.set(hi, wanted.get(hi) - 1); wanted.set(lo, wanted.get(lo) + 1);
    }
  }
  world.goods = goods;
  world.routes = {};
  world.trips = [];
}

export const goodsAt = (world, planetId) => world.goods?.[planetId] ?? { m: [], w: [] };

// ---------------------------------------------------------------- merchant designs and shipyards

export { merchantProblem };

/** Is this world design a merchant ship? */
export const isMerchant = (world, id) => !!world.designs[id]?.merchant;

/** What a merchant shipyard for this design costs (MERCHANT_YARD_MULT ships' worth). */
export const quoteMerchantYard = (design) => ({ price: merchantYardPrice(design) });

/** Buy `count` merchant shipyards (1 to MAX_SHIPYARD_ORDER, owner 10 Dec 2026) for `design` (decoded) on one of your worlds. Returns { ok, error?, yard (the first), yards, count, price }. */
export function buildMerchantYard(world, pid, planetId, design, count = 1) {
  if (!tradeOn(world)) return { ok: false, error: 'This galaxy has no trade (it was started before trade went in).' };
  const P = world.planets[planetId], pl = world.players[pid];
  if (!P || !pl) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (P.owner !== pid) return { ok: false, error: `You don't hold ${P.name}.` };
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_SHIPYARD_ORDER) return { ok: false, error: `Build 1 to ${MAX_SHIPYARD_ORDER.toLocaleString()} merchant shipyards at a time.` };
  const why = needTech(world, pid, 'merchant') || merchantProblem(design) || researchProblem(world, pid, design); // 3.0 research
  if (why) return { ok: false, error: why };
  let id;
  try { id = registerDesign(world, pid, design, false, true); } catch (e) { return { ok: false, error: e.message }; }
  const a = analyzeDesign(design), D = world.designs[id];
  D.merchant = true; D.cargo = a.cargo; D.clones = a.clones;
  const each = merchantYardPrice(design), price = each * n;
  if (pl.credits + 1e-6 < price) return { ok: false, error: `${n > 1 ? `${n} merchant shipyards need` : 'Needs'} ${Math.round(price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= price;
  noteSpend(world, pid, 'merchant', price);
  P.myards ||= [];
  P.myards.push({ id: `m${world.nextId++}`, design: id, list: each, paid: price, since: world.clock, built: 0, ...(n > 1 ? { n } : {}) });
  stackYards(P.myards); // joins the ones of this design already here (yards.js)
  if (!(P.mnext > world.clock)) P.mnext = world.clock + MERCHANT_MS;
  if (pl.homeSet === false) pl.homeSet = true; // building anything settles a player on their starting world
  log(world, 'yard', `${pl.name} built ${n > 1 ? `${n} merchant shipyards` : 'a merchant shipyard'} for ${D.name} at ${P.name} (${price.toLocaleString()} cr).`, { planet: P.id, players: [pid] });
  return { ok: true, yard: P.myards.find((y) => y.design === id && y.list === each), count: n, price };
}

/**
 * Change a merchant shipyard to another merchant design (owner, 10 Dec 2026: "merchant shipyards should be editable as well"),
 * like a warship shipyard's Edit: the difference in merchant shipyard price at today's prices is paid if the new one is dearer,
 * nothing comes back if it's cheaper. It takes effect at once: the next departure sails the new ship (merchants don't build
 * between departures, so there is nothing to pause). Returns { ok, error?, price }.
 */
export function quoteMerchantEdit(world, yard, design) {
  let from = yard.list;
  const D = world.designs[yard.design];
  try { if (D) from = merchantYardPrice(designOf(world, yard.design)); } catch { /* keep the stored list price */ }
  const to = merchantYardPrice(design);
  return { price: Math.max(0, to - from), from, to };
}
export function editMerchantYard(world, pid, planetId, yardId, design) {
  if (!tradeOn(world)) return { ok: false, error: 'This galaxy has no trade.' };
  const P = world.planets[planetId], pl = world.players[pid];
  if (!P || !pl || P.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  let y = (P.myards || []).find((x) => x.id === yardId);
  if (!y) return { ok: false, error: 'No such merchant shipyard.' };
  const why = merchantProblem(design) || researchProblem(world, pid, design);
  if (why) return { ok: false, error: why };
  let id;
  try { id = registerDesign(world, pid, design, false, true); } catch (e) { return { ok: false, error: e.message }; }
  if (id === y.design) return { ok: false, error: 'That merchant shipyard already makes this ship.' };
  const q = quoteMerchantEdit(world, y, design);
  if (pl.credits + 1e-6 < q.price) return { ok: false, error: `Needs ${Math.round(q.price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  const a = analyzeDesign(design), D = world.designs[id];
  D.merchant = true; D.cargo = a.cargo; D.clones = a.clones;
  pl.credits -= q.price;
  noteSpend(world, pid, 'merchant', q.price);
  const old = world.designs[y.design]?.name ?? '?';
  y = splitYard(P.myards, y, `m${world.nextId++}`); // one of a stack: only that one changes
  y.design = id; y.list = q.to; y.paid += q.price;
  stackYards(P.myards);
  log(world, 'yard', `${pl.name}'s merchant shipyard at ${P.name} now makes ${D.name} (was ${old})${q.price ? ` (${q.price.toLocaleString()} cr)` : ''}.`, { planet: P.id, players: [pid] });
  return { ok: true, price: q.price };
}

/** A world's merchant shipyards that make design `designId` (Edit all, 20 Dec 2026). */
export const merchantYardsOf = (P, designId) => (P.myards || []).filter((y) => y.design === designId);

/** What changing every `fromId` merchant shipyard on P to `design` costs: { price, from, to, n } (from/to each). */
export function quoteMerchantEditAll(world, P, fromId, design) {
  const Y = merchantYardsOf(P, fromId);
  if (!Y.length) return { price: 0, from: 0, to: merchantYardPrice(design), n: 0 };
  const q = quoteMerchantEdit(world, Y[0], design); // every merchant shipyard of one design quotes the same
  const n = countYards(Y);
  return { ...q, price: q.price * n, n };
}

/**
 * Change every merchant shipyard on one of your worlds that makes `fromId` to `design` at once (owner, 20 Dec 2026: "make
 * merchant shipyards be grouped together and edited together the same as shipyards can"). Like editMerchantYard: at once,
 * the difference paid for each if dearer. All or nothing: one payment, one log line. Returns { ok, error?, price, n }.
 */
export function editMerchantYards(world, pid, planetId, fromId, design) {
  if (!tradeOn(world)) return { ok: false, error: 'This galaxy has no trade.' };
  const P = world.planets[planetId], pl = world.players[pid];
  if (!P || !pl || P.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  const Y = merchantYardsOf(P, fromId);
  if (!Y.length) return { ok: false, error: 'No merchant shipyards of that design to change here.' };
  const why = merchantProblem(design) || researchProblem(world, pid, design);
  if (why) return { ok: false, error: why };
  let id;
  try { id = registerDesign(world, pid, design, false, true); } catch (e) { return { ok: false, error: e.message }; }
  if (id === fromId) return { ok: false, error: 'Those merchant shipyards already make this ship.' };
  const n = countYards(Y), q = quoteMerchantEdit(world, Y[0], design), price = q.price * n;
  if (pl.credits + 1e-6 < price) return { ok: false, error: `Needs ${Math.round(price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  const a = analyzeDesign(design), D = world.designs[id];
  D.merchant = true; D.cargo = a.cargo; D.clones = a.clones;
  pl.credits -= price;
  noteSpend(world, pid, 'merchant', price);
  const old = world.designs[fromId]?.name ?? '?';
  for (const y of Y) { y.design = id; y.list = q.to; y.paid += q.price * yardN(y); }
  stackYards(P.myards);
  log(world, 'yard', `${pl.name}'s ${n.toLocaleString()} ${old} merchant shipyards at ${P.name} now make ${D.name}${price ? ` (${price.toLocaleString()} cr)` : ''}.`, { planet: P.id, players: [pid] });
  return { ok: true, price, n };
}

// ---------------------------------------------------------------- routes

/** May `pid`'s merchants call at this world? Their own, an ally's or a trading partner's. */
export function mayTradeAt(world, pid, planetId) {
  const o = world.planets[planetId]?.owner;
  if (o === null || o === undefined) return false;
  if (allied(world, o, pid)) return true;
  return relationOf(world, o, pid) === 'trade';
}

/** Why a list of stops can't be a route for `pid` from stops[0], or null. */
export function routeProblem(world, pid, stops) {
  if (!Array.isArray(stops) || stops.length < 2) return 'A route needs your world and at least one more.';
  const adj = worldLanes(world), seen = new Set();
  for (let k = 0; k < stops.length; k++) {
    const id = stops[k], Q = world.planets[id];
    if (!Number.isInteger(id) || !Q) return 'No such world.';
    if (seen.has(id)) return `${Q.name} is on the route twice.`;
    seen.add(id);
    if (k === 0 ? Q.owner !== pid : !mayTradeAt(world, pid, id)) return k === 0 ? `You don't hold ${Q.name}.` : `${Q.name} isn't yours, an ally's or a trading partner's.`;
    if (k > 0 && !adj.get(stops[k - 1])?.has(id)) return `${world.planets[stops[k - 1]].name} and ${Q.name} aren't joined by a hyperlane.`;
  }
  return null;
}

/** Set (or with stops = null, clear) the trade route of one of your worlds. Returns { ok, error? }. */
export function setRoute(world, pid, planetId, stops) {
  if (!tradeOn(world)) return { ok: false, error: 'This galaxy has no trade.' };
  const P = world.planets[planetId];
  if (!P || P.owner !== pid) return { ok: false, error: 'You can only set trade routes from your own worlds.' };
  if (stops === null) { delete world.routes[planetId]; return { ok: true }; }
  stops = stops.map(Number);
  if (stops[0] !== planetId) stops = [planetId, ...stops];
  const why = routeProblem(world, pid, stops);
  if (why) return { ok: false, error: why };
  world.routes[planetId] = { owner: pid, stops };
  return { ok: true };
}

/** The part of a route its merchants can still sail today: it stops at the first world they may not call at any more. */
export function liveStops(world, pid, stops) {
  const adj = worldLanes(world), out = [];
  for (let k = 0; k < stops.length; k++) {
    const id = stops[k];
    if (k === 0 ? world.planets[id]?.owner !== pid : !mayTradeAt(world, pid, id) || !adj.get(stops[k - 1])?.has(id)) break;
    out.push(id);
  }
  return out;
}

/** Ships, speed, cargo holds and vats a world's merchant shipyards send each time. */
export function fleetOf(world, P) {
  let ships = 0, holds = 0, vats = 0, speed = Infinity;
  for (const y of P.myards || []) {
    const D = world.designs[y.design];
    if (!D) continue;
    const k = MERCHANT_SHIPS * yardN(y);
    ships += k; holds += k * (D.cargo || 0); vats += k * (D.clones || 0);
    speed = Math.min(speed, D.speed || 0);
  }
  return { ships, holds, vats, speed: speed === Infinity ? 0 : speed };
}

/**
 * What a trip from `planetId` along `stops` (default: its route, as far as it can sail today) would bring, with the
 * world's merchant shipyards as they are (or `extra` = { holds, vats, ships, speed } to quote a route before building).
 * Returns { ok, error?, stops, hours, ships, holds, vats, perHold, profit, tolls: [[pid, cr]], net, clones, matches: [{ res, from, to }] }.
 */
export function quoteTrip(world, pid, planetId, stops = null, extra = null) {
  const P = world.planets[planetId];
  if (!P) return { ok: false, error: 'No such world.' };
  const route = stops ?? world.routes?.[planetId]?.stops ?? null;
  if (!route) return { ok: false, error: 'No trade route set.' };
  const live = liveStops(world, pid, route);
  if (live.length < 2) return { ok: false, error: live.length ? `The route is blocked at ${world.planets[route[1]]?.name ?? '?'}.` : 'You don\'t hold this world.', stops: live };
  const F = extra ?? fleetOf(world, P);
  // Matches: each world on the route that wants a resource another world on it makes.
  const matches = [];
  for (const j of live) for (const res of goodsAt(world, j).w) {
    const from = live.find((i) => i !== j && goodsAt(world, i).m.includes(res));
    if (from !== undefined) matches.push({ res, from, to: j });
  }
  const perHold = TRADE_BASE + matches.reduce((s, x) => s + resourceValue(x.res), 0);
  const profit = Math.round(F.holds * perHold);
  const owed = new Map();
  for (const id of live) {
    const o = world.planets[id].owner;
    if (o !== pid && o !== null) owed.set(o, (owed.get(o) || 0) + Math.round(profit * TOLL_SHARE));
  }
  const tolls = [...owed];
  // 17 Dec 2026 (owner: "tolls should not reduce the trade income its just extra money for other players"): the trip's
  // owner gets the whole profit; each toll is paid to the other world's owner on top. `net` stays = what the owner gets.
  const net = profit;
  let dist = 0;
  for (let k = 1; k < live.length; k++) { const a = world.planets[live[k - 1]], b = world.planets[live[k]]; dist += Math.hypot(a.x - b.x, a.y - b.y); }
  const ls = F.speed > 0 ? laneSpeed(travelSpeed(F.speed)) : 0;
  const hours = ls ? (2 * dist) / ls : Infinity;
  return { ok: true, stops: live, hours, ships: F.ships, holds: F.holds, vats: F.vats, perHold, profit, tolls, net, clones: Math.round(F.vats * CLONES_PER_VAT * birthMult(world, pid) * 1000) / 1000, matches, blocked: live.length < route.length };
}

// ---------------------------------------------------------------- trips (events)

/** The next trade event due at or before t: a world's merchants setting off, or a trip coming home. */
export function tradeDue(world, t) {
  if (!tradeOn(world)) return null;
  let ev = null;
  for (const P of world.planets) {
    if (!P.myards?.length || !(P.mnext <= t)) continue;
    if (!ev || P.mnext < ev.at) ev = { kind: 'merchant', planet: P.id, at: P.mnext };
  }
  for (const T of world.trips) {
    if (T.back > t) continue;
    if (!ev || T.back < ev.at) ev = { kind: 'trip', trip: T.id, at: T.back };
  }
  return ev;
}

/**
 * A world's merchants set off on its route (if it has one it can sail), and the next ones are due an interval later.
 * 3.0 piracy (pirates.js `ambushEnds`): `cut` = { taken: true } (pirates got them: nothing sails) or { left: { ships,
 * holds, vats } } (they fought pirates off: the trip is worked out with what's left of their cargo holds and vats).
 */
export function merchantsLeave(world, planetId, cut = null) {
  const P = world.planets[planetId];
  P.mnext = (P.mnext ?? world.clock) + MERCHANT_MS;
  if (P.owner === null || !P.myards?.length) return null;
  let q = quoteTrip(world, P.owner, P.id);
  if (!q.ok || !Number.isFinite(q.hours) || q.ships <= 0) return null;
  for (const y of P.myards) y.built += MERCHANT_SHIPS * yardN(y);
  if (cut?.taken) return null;
  if (cut?.left) {
    const L = cut.left;
    if (!(L.ships > 0) || !(L.holds + L.vats > 0)) return null;
    q = quoteTrip(world, P.owner, P.id, null, { ...fleetOf(world, P), ships: L.ships, holds: L.holds, vats: L.vats });
    if (!q.ok) return null;
  }
  const T = {
    id: world.nextId++, owner: P.owner, from: P.id, stops: q.stops, ships: q.ships, holds: q.holds, vats: q.vats,
    depart: world.clock, back: world.clock + Math.max(60000, Math.round(q.hours * HOUR_MS)),
    profit: q.profit, tolls: q.tolls, net: q.net, clones: q.clones, matches: q.matches.map((x) => x.res),
  };
  world.trips.push(T);
  return T;
}

/** A trip comes home: its owner gets the whole profit, the tolls go to the worlds' owners on top, the vats' citizens appear. */
export function tripReturns(world, tripId) {
  const k = world.trips.findIndex((x) => x.id === tripId);
  if (k < 0) return null;
  const T = world.trips[k];
  world.trips.splice(k, 1);
  const pay = (pid, cr, field) => {
    const pl = world.players[pid];
    if (!pl || !(cr > 0)) return;
    pl.credits += cr;
    noteIncome(world, pid, cr);
    pl.trade ||= { trips: 0, earned: 0, tolls: 0, clones: 0 };
    pl.trade[field] += cr;
    noteEarn(world, pid, field === 'earned' ? 'trade' : 'tolls', cr);
  };
  pay(T.owner, T.net, 'earned');
  for (const [o, cr] of T.tolls) pay(o, cr, 'tolls');
  const own = world.players[T.owner];
  if (own) { own.trade ||= { trips: 0, earned: 0, tolls: 0, clones: 0 }; own.trade.trips++; }
  if (T.clones > 0 && world.citizens) {
    const key = playerSpecies(T.owner);
    for (const id of T.stops) {
      const C = world.citizens[id];
      if (!C) continue;
      C.p[key] = Math.round(((C.p[key] || 0) + T.clones) * 1000) / 1000; // owner's choice: no housing limit
    }
    if (own) own.trade.clones += T.clones * T.stops.length;
  }
  return T;
}

/** A world changes hands: its merchant shipyards are destroyed and its route is gone (trips already out still come home and are paid). */
export function tradeCapture(world, P) {
  if (!tradeOn(world)) return 0;
  const n = countYards(P.myards);
  delete P.myards; delete P.mnext;
  delete world.routes[P.id];
  return n;
}

/** Trips of a player still out. */
export const tripsOf = (world, pid) => (world.trips || []).filter((T) => T.owner === pid);
/** Merchant shipyards on a world. */
export const merchantYardsAt = (P) => P.myards || [];

