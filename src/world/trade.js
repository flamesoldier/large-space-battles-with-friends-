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
// another wants earns far more; every world on the route held by someone else takes a toll out of the profit; Cloning
// vats make citizens of the owner's species at every world on the route. Every number is a placeholder (economy.js).
//
// Data (only in galaxies made since this went in; older saves have no `world.goods` and no trade):
//   world.goods[planetId] = { m: [resource keys it makes], w: [resource keys it wants] }   (top level, never changes)
//   world.routes[planetId] = { owner, stops: [planetId, …] }   stops[0] is the world itself
//   world.trips = [{ id, owner, from, stops, ships, holds, vats, depart, back, profit, tolls: [[pid, cr]], net, clones, matches }]
//   planet.myards = [{ id, design, list, paid, since, built }], planet.mnext = next departure (game ms)
//   player.trade = { trips, earned, tolls, clones }

import { mulberry32 } from '../shared/rng.js';
import { analyzeDesign, merchantProblem } from '../shared/shipStats.js';
import {
  shipyardPrice, MERCHANT_SHIPS, MERCHANT_INTERVAL_MIN, TRADE_BASE, RESOURCE_VALUE, TOLL_SHARE, CLONES_PER_VAT, MAX_ROUTE_STOPS,
} from '../shared/economy.js';
import { HOUR_MS } from './rules.js';
import { travelSpeed, laneSpeed } from './routes.js';
import { playerSpecies } from './citizens.js';
import { log, allied, relationOf, registerDesign, worldLanes } from './world.js';
import { noteIncome } from './stats.js';
import { needTech, researchProblem } from './research.js';

export const MERCHANT_MS = MERCHANT_INTERVAL_MIN * 60 * 1000;

/** The resources (placeholders: names, tiers and values are the owner's to change). */
export const RESOURCES = [
  { key: 'ice', name: 'Water ice', tier: 'common' },
  { key: 'ore', name: 'Iron ore', tier: 'common' },
  { key: 'sil', name: 'Silicates', tier: 'common' },
  { key: 'grain', name: 'Grain', tier: 'common' },
  { key: 'fuel', name: 'Hydrocarbons', tier: 'common' },
  { key: 'copper', name: 'Copper', tier: 'uncommon' },
  { key: 'rare', name: 'Rare earths', tier: 'uncommon' },
  { key: 'spice', name: 'Spices', tier: 'uncommon' },
  { key: 'gel', name: 'Medical gel', tier: 'uncommon' },
  { key: 'he3', name: 'Helium-3', tier: 'rare' },
  { key: 'crystal', name: 'Exotic crystals', tier: 'rare' },
  { key: 'anti', name: 'Antimatter', tier: 'rare' },
];
export const RESOURCE = Object.fromEntries(RESOURCES.map((r) => [r.key, r]));
export const resourceValue = (key) => RESOURCE_VALUE[RESOURCE[key]?.tier] ?? 0;
const TIER_WANT = { common: 0, uncommon: 0.4, rare: 1.2 }; // the rarer the tier, the more worlds want it
const TIER_WEIGHT = { common: 10, uncommon: 4, rare: 0 }; // rare ones are handed out separately, to 1 or 2 worlds each

/** Does this galaxy have trade? (Made since trade went in.) */
export const tradeOn = (world) => !!world.goods;

// ---------------------------------------------------------------- resources, made with the map

/**
 * Give every world 1–2 resources it makes (common ones likely, uncommon less so; each rare one goes to just 1–2
 * worlds that aren't anyone's home) and the resources it wants: a score for each resource it doesn't make, from how
 * far away the nearest world making it is and how few worlds make it; the top few above a threshold.
 */
export function setupTrade(world) {
  const r = mulberry32(world.seed * 31 + 7), P = world.planets, N = P.length;
  const pick = (list) => {
    let tot = 0; for (const x of list) tot += TIER_WEIGHT[x.tier];
    let v = r() * tot;
    for (const x of list) { v -= TIER_WEIGHT[x.tier]; if (v <= 0) return x; }
    return list[list.length - 1];
  };
  const goods = {};
  for (const p of P) {
    const m = [pick(RESOURCES).key];
    if (r() < 0.45) { const k = pick(RESOURCES.filter((x) => x.key !== m[0])).key; m.push(k); }
    goods[p.id] = { m, w: [] };
  }
  const notHome = P.filter((p) => !(p.home >= 0));
  for (const res of RESOURCES.filter((x) => x.tier === 'rare')) {
    const n = r() < 0.5 ? 1 : 2;
    for (let k = 0; k < n && notHome.length; k++) {
      const p = notHome[(r() * notHome.length) | 0];
      if (!goods[p.id].m.includes(res.key)) goods[p.id].m.push(res.key);
    }
  }
  // Floors so the tiers really are common / uncommon / rare: commons on at least 4 worlds, uncommons on at least 3.
  for (const [tier, least] of [['common', 4], ['uncommon', 3]]) for (const res of RESOURCES.filter((x) => x.tier === tier)) {
    for (let guard = 0; guard < 50 && P.filter((p) => goods[p.id].m.includes(res.key)).length < least; guard++) {
      const p = P[(r() * N) | 0];
      if (goods[p.id].m.length < 3 && !goods[p.id].m.includes(res.key)) goods[p.id].m.push(res.key);
    }
  }
  const makers = new Map(RESOURCES.map((x) => [x.key, P.filter((p) => goods[p.id].m.includes(x.key))]));
  const SPAN = 120; // galaxy units: "far away" (neighbouring worlds are ~70–100 apart)
  for (const p of P) {
    const scored = [];
    for (const res of RESOURCES) {
      if (goods[p.id].m.includes(res.key)) continue;
      const mk = makers.get(res.key);
      if (!mk.length) continue;
      let near = Infinity;
      for (const q of mk) near = Math.min(near, Math.hypot(p.x - q.x, p.y - q.y));
      const score = N / (mk.length * 8) + near / SPAN + TIER_WANT[res.tier] + r() * 0.8;
      scored.push([res.key, score]);
    }
    scored.sort((a, b) => b[1] - a[1]);
    // Up to 2 rare resources and up to 2 others, each only if wanted enough.
    const isRare = ([k]) => RESOURCE[k].tier === 'rare';
    const want = [...scored.filter((x) => isRare(x) && x[1] >= 2).slice(0, 2), ...scored.filter((x) => !isRare(x) && x[1] >= 1.3).slice(0, 2)].map(([k]) => k);
    goods[p.id].w = want.length ? want : scored.slice(0, 1).map(([k]) => k);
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

/** What a merchant shipyard for this design costs (what a shipyard for it would). */
export const quoteMerchantYard = (design) => ({ price: shipyardPrice(design) });

/** Buy a merchant shipyard for `design` (decoded) on one of your worlds. Returns { ok, error?, yard?, price? }. */
export function buildMerchantYard(world, pid, planetId, design) {
  if (!tradeOn(world)) return { ok: false, error: 'This galaxy has no trade (it was started before trade went in).' };
  const P = world.planets[planetId], pl = world.players[pid];
  if (!P || !pl) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (P.owner !== pid) return { ok: false, error: `You don't hold ${P.name}.` };
  const why = needTech(world, pid, 'merchant') || merchantProblem(design) || researchProblem(world, pid, design); // 3.0 research
  if (why) return { ok: false, error: why };
  let id;
  try { id = registerDesign(world, pid, design); } catch (e) { return { ok: false, error: e.message }; }
  const a = analyzeDesign(design), D = world.designs[id];
  D.merchant = true; D.cargo = a.cargo; D.clones = a.clones;
  const price = shipyardPrice(design);
  if (pl.credits + 1e-6 < price) return { ok: false, error: `Needs ${Math.round(price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= price;
  P.myards ||= [];
  const yard = { id: `m${world.nextId++}`, design: id, list: price, paid: price, since: world.clock, built: 0 };
  P.myards.push(yard);
  if (!(P.mnext > world.clock)) P.mnext = world.clock + MERCHANT_MS;
  if (pl.homeSet === false) pl.homeSet = true; // building anything settles a player on their starting world
  log(world, 'yard', `${pl.name} built a merchant shipyard for ${D.name} at ${P.name} (${price.toLocaleString()} cr).`, { planet: P.id, players: [pid] });
  return { ok: true, yard, price };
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
  if (stops.length > MAX_ROUTE_STOPS) return `A route can have at most ${MAX_ROUTE_STOPS} worlds.`;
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
    ships += MERCHANT_SHIPS; holds += MERCHANT_SHIPS * (D.cargo || 0); vats += MERCHANT_SHIPS * (D.clones || 0);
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
  const net = profit - tolls.reduce((s, [, c]) => s + c, 0);
  let dist = 0;
  for (let k = 1; k < live.length; k++) { const a = world.planets[live[k - 1]], b = world.planets[live[k]]; dist += Math.hypot(a.x - b.x, a.y - b.y); }
  const ls = F.speed > 0 ? laneSpeed(travelSpeed(F.speed)) : 0;
  const hours = ls ? (2 * dist) / ls : Infinity;
  return { ok: true, stops: live, hours, ships: F.ships, holds: F.holds, vats: F.vats, perHold, profit, tolls, net, clones: Math.round(F.vats * CLONES_PER_VAT * 1000) / 1000, matches, blocked: live.length < route.length };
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
  for (const y of P.myards) y.built += MERCHANT_SHIPS;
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

/** A trip comes home: its owner gets the profit less tolls, the tolls go to the worlds' owners, the vats' citizens appear. */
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
  const n = P.myards?.length || 0;
  delete P.myards; delete P.mnext;
  delete world.routes[P.id];
  return n;
}

/** Trips of a player still out. */
export const tripsOf = (world, pid) => (world.trips || []).filter((T) => T.owner === pid);
/** Merchant shipyards on a world. */
export const merchantYardsAt = (P) => P.myards || [];

