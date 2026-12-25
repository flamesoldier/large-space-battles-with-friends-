// Game statistics for the end-of-game screens (owner, 16 Nov 2026: "a full-screen victory card
// with final standings").
//
// world.stats = {
//   since,        clock when tracking started (games from before this have their history rebuilt
//                 from the log by backfillStats; `backfilled` says so)
//   p: { [playerId]: { built, defences, lost, lostValue, killedValue, earned, bounty, battles,
//                      wins, taken, peak, biggest: { ships, planet } | null } },
//   battles, destroyed,   galaxy totals: battles fought, ships destroyed (militia included)
//   horrors,              horrors that fought in battles (15 Dec 2026)
//   feats: 1              the 15 Dec 2026 counts are being kept (older saves: noteFeats over the battles still in the log)
//   biggest, longest:     { id, planet, t, ships, value, lost, seconds, players } | null
// }
// world.final = the standings frozen when the galaxy was won (finalize), so the victory card shows
// the moment of victory even though play carries on afterwards.
//
// `killedValue`: what the player destroyed (battles keep count of who destroyed what since 29 Nov 2026,
// for the bounty); for older battles, everything lost in the player's battles by the sides at war with them.
//
// Version 3 counts (15 Dec 2026, for the new honours in galaxy/awards.js), absent until they first happen: best { value, planet }
// most destroyed in one battle, upset { odds, planet } most outvalued win, held attacks beaten off, pirates cr of pirate
// ships destroyed, summons / pods / rifts Dimension horrors, horror pods and rift engines taken into battle, armed own
// citizens who took up arms, purged citizens driven off. Hiring pirates is never in live standings: who hired them is secret until finalize().
//
// No imports from world.js (it imports this file): the few helpers needed are copied.

import { yardN } from './yards.js';
import { HOUR_MS } from './rules.js';
import { citizenRates, popOf, speciesOwner } from './citizens.js';
import { BOT_INCOME_MULT } from '../shared/economy.js';

const ally = (world, a, b) => a !== null && b !== null && a !== undefined && b !== undefined
  && (a === b || world.relations?.[a < b ? `${a}|${b}` : `${b}|${a}`] === 'ally');
const blank = () => ({ built: 0, defences: 0, lost: 0, lostValue: 0, killedValue: 0, kills: 0, earned: 0, bounty: 0, battles: 0, wins: 0, taken: 0, peak: 0, biggest: null });

export function playerStats(world, pid) {
  const S = world.stats;
  if (!S || pid === null || pid === undefined || !world.players[pid]) return null;
  return (S.p[pid] ??= blank());
}

export const worldsOf = (world, pid) => world.planets.reduce((n, p) => n + (p.owner === pid ? 1 : 0), 0);

/** Shipyards a player has right now: how many, and what they cost (list price). */
export function yardsOf(world, pid) {
  let n = 0, value = 0;
  for (const P of world.planets) if (P.owner === pid) for (const y of P.yards) { n += yardN(y); value += (y.list ?? y.paid ?? 0) * yardN(y); }
  return { n, value };
}

/** Ships a player has right now (garrisons and fleets), split into ships and defences. */
export function shipsOf(world, pid, admirals = false) {
  let ships = 0, defences = 0, value = 0;
  const add = (design, n) => {
    const d = world.designs[design];
    if (d?.fixed) defences += n; else ships += n;
    value += n * (d?.worth ?? d?.cost ?? 0);
  };
  for (const P of world.planets) for (const s of P.garrison) if (s.owner === pid && s.n > 0) add(s.design, s.n);
  for (const f of world.fleets) if (f.owner === pid) for (const [d, n] of Object.entries(f.ships)) add(d, n);
  if (admirals) for (const A of Object.values(world.admirals || {})) if (A.active && A.owner === pid) add(A.ship, 1); // their own ships (16 Dec 2026)
  return { ships, defences, value };
}

// ---------------------------------------------------------------- live updates (called from world.js)

export function noteIncome(world, pid, credits) { const s = playerStats(world, pid); if (s) s.earned += credits; }
export function noteBuilt(world, pid, n, fixed = false) { const s = playerStats(world, pid); if (s) { if (fixed) s.defences += n; else s.built += n; } }
export function noteCapture(world, pid, owner = pid) { // owner: who holds it now (a vassal's lord: 25 Dec 2026)
  const L = owner !== pid ? playerStats(world, owner) : null;
  if (L) L.peak = Math.max(L.peak, worldsOf(world, owner));
  const s = playerStats(world, pid);
  if (!s) return;
  s.taken++;
  s.peak = Math.max(s.peak, worldsOf(world, pid));
}

/** A fought battle (the `battle` object siegeEnds puts on its log entry), at world P. */
export function noteBattle(world, B, planetName, t) {
  const S = world.stats;
  if (!S || !B?.players) return;
  const per = B.players;
  const ships = per.reduce((s, q) => s + q.ships, 0), value = per.reduce((s, q) => s + q.value, 0);
  const lost = per.reduce((s, q) => s + q.lost, 0), dead = per.reduce((s, q) => s + (q.ships - q.survived), 0);
  S.battles++; S.destroyed += dead;
  const rec = { id: B.id, planet: planetName, t, ships, value, lost, seconds: B.seconds || 0, players: [...new Set(per.map((q) => q.id).filter((x) => x !== null && x !== undefined))] };
  if (!S.biggest || ships > S.biggest.ships || (ships === S.biggest.ships && value > S.biggest.value)) S.biggest = rec;
  if (!S.longest || rec.seconds > S.longest.seconds) S.longest = rec;
  for (const q of per) {
    const s = playerStats(world, q.id);
    if (!s) continue;
    s.battles++;
    s.lost += q.ships - q.survived; s.lostValue += q.lost;
    // What this player destroyed (battles since 29 Nov 2026 keep count), else everything its enemies lost.
    if (q.destroyed !== undefined) s.killedValue += q.destroyed;
    // Ships destroyed (counted since 29 Nov 2026; older games' battles have no count).
    if (q.kills !== undefined) s.kills = (s.kills || 0) + q.kills;
    else for (const o of per) if (o.id !== q.id && !ally(world, o.id, q.id)) s.killedValue += o.lost;
    const won = wonIt(world, B, q.id);
    if (won) s.wins++;
    s.bounty += B.bounty?.[q.id] || 0;
    if (!s.biggest || ships > s.biggest.ships) s.biggest = { ships, planet: planetName };
  }
  S.horrors = (S.horrors || 0) + (B.horrors?.spawned || 0);
  noteFeats(world, B, planetName);
}

/** Was `pid` on the winning side of battle B? Nobody is when horrors overran the world. */
const wonIt = (world, B, pid) => !B.horrors?.won && (B.won ? ally(world, pid, B.winner) : (B.defenders || []).includes(pid) || (B.defender !== null && ally(world, pid, B.defender)));

/** The version 3 counts a battle gives (15 Dec 2026): hardest blow, most outvalued win, attacks beaten off. */
function noteFeats(world, B, planet) {
  for (const q of B.players) {
    const s = playerStats(world, q.id);
    if (!s) continue;
    if (q.destroyed > (s.best?.value || 0)) s.best = { value: Math.round(q.destroyed), planet };
    if (!wonIt(world, B, q.id)) continue;
    if (!B.won && (B.defenders || []).includes(q.id)) s.held = (s.held || 0) + 1;
    // Two sides only: with more, who faced whom isn't known.
    const own = B.value?.[q.side], foe = B.value?.[1 - q.side], odds = own > 0 && (B.camps || 2) === 2 ? foe / own : 0;
    if (odds > Math.max(1, s.upset?.odds || 0)) s.upset = { odds: Math.round(odds * 100) / 100, planet };
  }
}

/** A save from before 15 Dec 2026: the new battle counts start with the battles still in its log. */
export function backfillFeats(world) {
  const S = world.stats;
  if (!S || S.feats) return;
  S.feats = 1; S.horrors = 0;
  const seen = new Set();
  for (const e of world.log || []) {
    const B = e.battle;
    if (!B?.players || B.pirates || seen.has(B.id)) continue; // B.pirates: merchants ambushed, never in the battle stats
    seen.add(B.id);
    S.horrors += B.horrors?.spawned || 0;
    noteFeats(world, B, world.planets[e.planet]?.name ?? '?');
  }
}

/** Add n to one of a player's version 3 counts (pirates, summons, pods, rifts, armed, purged). */
export function noteCount(world, pid, key, n) { const s = playerStats(world, pid); if (s && n > 0) s[key] = Math.round(((s[key] || 0) + n) * 10) / 10; }
/** Bounty paid outside noteBattle (pirates beaten off a merchant fleet). */
export function noteBounty(world, pid, cr) { const s = playerStats(world, pid); if (s && cr > 0) s.bounty += cr; }

// ---------------------------------------------------------------- money in and out (the Economy screen)
// Owner, 12 Dec 2026: "an economy button… how much a player has made from every form of income and how much they have
// spent of different types of things". world.money = { since, p: { [playerId]: { start, in: { kind: cr }, out: { kind: cr } } } }:
// `since` = game time counting started (0 for games made since; older saves count from their first load with it),
// `start` = the player's credits then (starting credits, or a late player's), so start + Σ in − Σ out = credits now.
// Kinds in MONEY_IN / MONEY_OUT; trade is what came home (tolls are paid on top and counted as the other worlds' income).

export const MONEY_IN = ['tax', 'royalty', 'trade', 'tolls', 'bounty', 'loot', 'giftsIn', 'sales'];
export const MONEY_OUT = ['yards', 'yardEdits', 'merchant', 'defences', 'domes', 'vats', 'pirates', 'giftsOut'];

export function setupMoney(world) {
  world.money = { since: world.clock, p: {} };
  for (const pl of world.players) moneyOf(world, pl.id);
  return world.money;
}

/** A player's money record (made, with today's credits as the start, the first time it's asked for). */
export function moneyOf(world, pid) {
  const M = world.money, pl = world.players[pid];
  if (!M || !pl) return null;
  return (M.p[pid] ??= { start: Math.round(pl.credits), in: {}, out: {} });
}

export function noteEarn(world, pid, kind, cr) {
  if (!(cr > 0)) return;
  const m = moneyOf(world, pid);
  if (m) m.in[kind] = (m.in[kind] || 0) + cr;
}

export function noteSpend(world, pid, kind, cr) {
  if (!(cr > 0)) return;
  const m = moneyOf(world, pid);
  if (m) m.out[kind] = (m.out[kind] || 0) + cr;
}

/** Totals for the Economy screen: { since, start, in: [[kind, cr]], out: [[kind, cr]], earned, spent, credits }. */
export function moneyReport(world, pid) {
  const m = moneyOf(world, pid), pl = world.players[pid];
  if (!m) return null;
  const list = (o, kinds) => kinds.map((k) => [k, o[k] || 0]);
  const inn = list(m.in, MONEY_IN), out = list(m.out, MONEY_OUT);
  const earned = inn.reduce((a, [, v]) => a + v, 0), spent = out.reduce((a, [, v]) => a + v, 0);
  return { since: world.money.since, start: m.start, in: inn, out, earned, spent, credits: pl.credits };
}

// ---------------------------------------------------------------- history (games from before stats)

/**
 * Rebuild what can be rebuilt from the log for a game that started before stats were kept:
 * every battle and capture still in the log, income from who held each world when (captures
 * walked back from today's owners), and ships built from today's ships plus the ones lost.
 */
export function backfillStats(world) {
  world.stats = { since: world.clock, backfilled: true, feats: 1, p: {}, battles: 0, destroyed: 0, horrors: 0, biggest: null, longest: null };
  for (const pl of world.players) world.stats.p[pl.id] = blank();
  const log = world.log || [];
  const seen = new Set();
  for (const e of log) {
    if (e.battle && !seen.has(e.battle.id)) { seen.add(e.battle.id); noteBattle(world, e.battle, world.planets[e.planet]?.name ?? '?', e.t); }
    if (e.capture) { const s = playerStats(world, e.capture.via ?? e.capture.by); if (s) s.taken++; }
  }
  // Income: walk captures back from today's owners to find who held each world when.
  const start = log.find((e) => e.kind === 'start')?.t ?? 0;
  const owner = world.planets.map((p) => p.owner), until = world.planets.map(() => world.clock);
  const changes = log.filter((e) => e.capture && world.planets[e.planet]).sort((a, b) => a.t - b.t || a.id - b.id);
  for (let k = changes.length - 1; k >= 0; k--) {
    const e = changes[k], P = world.planets[e.planet];
    noteIncome(world, owner[P.id], (P.income * Math.max(0, until[P.id] - e.t)) / HOUR_MS);
    owner[P.id] = e.capture.from ?? null; until[P.id] = e.t;
  }
  for (const P of world.planets) noteIncome(world, owner[P.id], (P.income * Math.max(0, until[P.id] - start)) / HOUR_MS);
  // Most worlds ever held: replay the captures forward from the owners at the start.
  const count = new Map();
  for (const o of owner) if (o !== null) count.set(o, (count.get(o) || 0) + 1);
  const peak = (o) => { const s = playerStats(world, o); if (s) s.peak = Math.max(s.peak, count.get(o) || 0); };
  for (const o of count.keys()) peak(o);
  for (const e of changes) {
    const from = e.capture.from ?? null, by = e.capture.by;
    if (from !== null) count.set(from, (count.get(from) || 1) - 1);
    if (by !== null && by !== undefined) { count.set(by, (count.get(by) || 0) + 1); peak(by); }
  }
  for (const pl of world.players) {
    const s = world.stats.p[pl.id], now = shipsOf(world, pl.id);
    s.peak = Math.max(s.peak, worldsOf(world, pl.id));
    const yards = world.planets.reduce((n, P) => n + (P.owner === pl.id ? P.yards.reduce((m, y) => m + (y.built || 0), 0) : 0), 0);
    s.built = Math.max(yards, now.ships + s.lost);
    s.defences = now.defences;
  }
  return world.stats;
}

// ---------------------------------------------------------------- standings

/** Every player's line for the end screen, best first (winners, then most worlds, then richest). */
export function standings(world) {
  const winners = world.winner || [];
  // Citizens of each player's species anywhere, the species living on their worlds, and their most famous admiral.
  const own = new Map(), kinds = new Map(), star = new Map();
  for (const P of world.planets) for (const [k, n] of Object.entries(world.citizens?.[P.id]?.p || {})) {
    const o = speciesOwner(world, k);
    if (o !== null) own.set(o, (own.get(o) || 0) + n);
    if (P.owner !== null && n >= 1) { if (!kinds.has(P.owner)) kinds.set(P.owner, new Set()); kinds.get(P.owner).add(k); }
  }
  for (const A of Object.values(world.admirals || {})) if (A.total > (star.get(A.owner)?.total || 0)) star.set(A.owner, A);
  const rows = world.players.filter((pl) => pl.claimed !== false || worldsOf(world, pl.id) > 0).map((pl) => {
    const s = playerStats(world, pl.id) || blank(), now = shipsOf(world, pl.id, true);
    const worlds = worldsOf(world, pl.id);
    return {
      id: pl.id, name: pl.name, color: pl.color, winner: winners.includes(pl.id), eliminated: !!pl.eliminated,
      worlds, peak: Math.max(s.peak, worlds), income: world.citizens ? Math.round(citizenRates(world, (o) => (world.players[o]?.bot ? BOT_INCOME_MULT : 1)).get(pl.id) || 0) : world.planets.reduce((n, p) => n + (p.owner === pl.id ? p.income : 0), 0),
      ships: now.ships, defences: now.defences, fleetValue: Math.round(now.value),
      built: s.built, builtDefences: s.defences, lost: s.lost, lostValue: Math.round(s.lostValue), killedValue: Math.round(s.killedValue),
      earned: Math.round(s.earned + s.bounty), income_earned: Math.round(s.earned), bounty: Math.round(s.bounty),
      battles: s.battles, wins: s.wins, taken: s.taken, biggest: s.biggest, credits: Math.floor(pl.credits),
      kills: Math.round(s.kills || 0), yards: yardsOf(world, pl.id).n, yardValue: Math.round(yardsOf(world, pl.id).value),
      bot: !!pl.bot,
      // version 3 (15 Dec 2026)
      citizens: Math.round(own.get(pl.id) || 0), species: kinds.get(pl.id)?.size || 0,
      trade: Math.round(pl.trade?.earned || 0), tolls: Math.round(pl.trade?.tolls || 0),
      admiral: star.has(pl.id) ? { name: star.get(pl.id).name, level: star.get(pl.id).level, total: Math.round(star.get(pl.id).total) } : null,
      best: s.best || null, upset: s.upset || null, held: s.held || 0, pirates: Math.round(s.pirates || 0),
      summons: Math.round(s.summons || 0), pods: Math.round(s.pods || 0), rifts: Math.round(s.rifts || 0), armed: Math.round(s.armed || 0), purged: Math.round(s.purged || 0),
    };
  });
  rows.sort((a, b) => b.winner - a.winner || b.worlds - a.worlds || b.earned - a.earned || b.killedValue - a.killedValue);
  rows.forEach((r, k) => { r.rank = k + 1; });
  return rows;
}

/** The player on the throne: the winner holding the most worlds (ties: income, then credits earned). */
export function throneOf(rows) {
  const w = rows.filter((r) => r.winner);
  const pool = w.length ? w : rows;
  return [...pool].sort((a, b) => b.worlds - a.worlds || b.income - a.income || b.earned - a.earned)[0]?.id ?? null;
}

/** The galaxy's own totals, beside the standings. */
const totals = (world, S) => ({
  battles: S.battles || 0, destroyed: S.destroyed || 0, biggest: S.biggest || null, longest: S.longest || null,
  horrors: S.horrors || 0, citizens: Math.round(world.planets.reduce((t, P) => t + popOf(world.citizens?.[P.id]), 0)),
  backfilled: !!S.backfilled, since: S.since ?? 0,
});

/** Freeze the standings at the moment of victory (world.final). */
export function finalize(world) {
  if (!world.winner) return null;
  const rows = standings(world);
  // The galaxy is won: who hired pirates comes out, on the end card only (owner, 15 Dec 2026). Never in live standings().
  for (const r of rows) r.hired = Math.round(world.money?.p?.[r.id]?.out?.pirates || 0);
  const S = world.stats || {};
  const start = (world.log || []).find((e) => e.kind === 'start')?.t ?? 0;
  world.final = {
    t: world.clock, start, winners: [...world.winner], throne: throneOf(rows), standings: rows, ...totals(world, S),
  };
  return world.final;
}

/** What the end screen shows: the frozen standings if the galaxy has been won, else live ones. */
export function endReport(world) {
  if (world.winner && world.final) return world.final;
  const rows = standings(world), S = world.stats || {};
  return {
    t: world.clock, start: (world.log || []).find((e) => e.kind === 'start')?.t ?? 0, winners: [...(world.winner || [])], throne: throneOf(rows), standings: rows, ...totals(world, S), live: true,
  };
}
