// Usage: node tools/admiral-trips.mjs <balance download> [--hours 48] [--seeds 1-3] [--player 11] [--show 0] [--opt nearFirst=0]
//
// How far admirals fly to a fight (28 Dec 2026, Flamesolider: "his admiral is going half way across the galaxy instead of fighting
// closer to home"). Plays the saved game in a balance download on from where it stood, with quick stand-in battles (true
// strength by the game's own ratings × luck, square law), everyone's orders as they were. Prints, for all players or one: trip
// lengths, trips over 8 / 12 hours, player battles, how even they were, and how much of the fleet's value is parked. Run it with
// and without a rule (--opt) to compare; the same seeds give the same luck.

import { readFileSync } from 'node:fs';
import * as W from '../src/world/world.js';
import { mulberry32, hash32 } from '../src/shared/rng.js';
import { HOUR_MS } from '../src/world/rules.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const HOURS = +arg('hours', 48), PL = arg('player', null), SHOW = +arg('show', 0), [s0, s1] = String(arg('seeds', '1')).split('-').map(Number);
for (const kv of String(arg('opt', '')).split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (k in W.PLAN_OPTIONS) W.PLAN_OPTIONS[k] = v !== '0' && v !== 'false'; else console.error(`unknown option ${k}`); }
const text = readFileSync(process.argv[2], 'utf8');
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

function resolve(w, B, seed) {
  const val = (g) => g.n * W.worthOf(w, g.design), S = [0, 0], r0 = mulberry32(hash32(B.seed ^ (seed * 7919)));
  for (const g of B.groups) S[g.side] += val(g) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * (g.flag !== undefined || g.owner == null ? 1 : W.designRate(w, g.design, g.owner));
  const L = S.map((s) => s * Math.exp(gauss(r0) * 0.12)), top = L[0] > L[1] ? 0 : 1, r = L[top] > 0 ? Math.min(1, L[1 - top] / L[top]) : 0;
  const keep = [0, 1].map((sd) => (sd === top ? Math.sqrt(1 - r * r) : 0.1 * r)), sideOf = {}, by = {};
  for (const g of B.groups) { sideOf[g.team] = g.side; by[g.team] = (by[g.team] || 0) + val(g); }
  const teams = Object.keys(sideOf).map(Number), routed = [];
  for (const t of teams) routed[t] = sideOf[t] !== top;
  return { S, result: { attackerWon: top === 0, routed, seconds: 120 + 300 * r, groups: B.groups.map((g) => {
    const x = g.n * keep[g.side], survived = g.flag !== undefined ? (g.side === top ? 1 : 0) : Math.min(g.n, Math.floor(x) + (r0() < x % 1 ? 1 : 0));
    const foes = teams.filter((t) => sideOf[t] !== g.side), sum = foes.reduce((a, t) => a + by[t], 0) || 1, killedBy = [];
    for (const t of foes) killedBy[t] = ((g.n - survived) * by[t]) / sum;
    return { ...g, survived, killedBy, dealt: 0 };
  }) } };
}

const trips = [], battles = []; let parked = 0, total = 0, worldsLost = 0;
for (let seed = s0; seed <= (s1 || s0); seed++) {
  const w = JSON.parse(text).world;
  W.upgradeWorld?.(w);
  const adj = new Map();
  for (const [a, b] of w.lanes) for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, []); adj.get(x).push(y); }
  const memo = new Map(), dist = (from) => { // shortest way by lane, map units
    if (memo.has(from)) return memo.get(from);
    const D = new Array(w.planets.length).fill(Infinity), left = new Set(D.keys()); D[from] = 0;
    while (left.size) { let u = -1; for (const i of left) if (u < 0 || D[i] < D[u]) u = i; left.delete(u); for (const v of adj.get(u) || []) D[v] = Math.min(D[v], D[u] + Math.hypot(w.planets[u].x - w.planets[v].x, w.planets[u].y - w.planets[v].y)); }
    memo.set(from, D); return D;
  };
  W.traceAdmirals(w, (x) => {
    if (x.what !== 'go' || (PL !== null && x.o !== +PL)) return;
    const leg = w.fleets.at(-1)?.legs[0] // (noted just after he set off)
     , per = leg ? leg.hours / dist(leg.from)[leg.to] : 0;
    const T = w.planets[x.target];
    trips.push({ h: dist(x.from)[x.target] * per, why: x.why ?? 'order', order: x.order ?? 'none', own: T.owner === x.o });
    if (SHOW && trips.at(-1).h > SHOW) console.log(`  +${((x.t - t0) / HOUR_MS).toFixed(1)} h ${w.players[x.o].name}'s ${w.admirals[x.a].name}: ${w.planets[x.from].name} -> ${T.name} (${w.players[T.owner]?.name ?? 'militia'}) ${trips.at(-1).h.toFixed(1)} h, ${x.why}, ${x.n} ships, order ${x.order ?? 'none'}`);
  });
  const t0 = w.clock, end = t0 + HOURS * HOUR_MS; let next = t0;
  while (w.clock < end && w.winner === null) {
    const stop = Math.min(end, next), ev = W.dueEvent(w, stop);
    if (!ev) {
      W.advanceTo(w, stop); next += HOUR_MS;
      if (w.auto) W.dispatchAll(w);
      for (const A of Object.values(w.admirals)) if (A.active && (PL === null || A.owner === +PL)) { const v = W.fleetValue(w, W.admiralShips(w, A)); total += v; if (A.at !== null) parked += v; }
      continue;
    }
    W.advanceTo(w, ev.at);
    const plan = W.planEvent(w, ev, { lite: true }), P = ev.kind === 'siege' ? w.planets[ev.siege.planet] : null, was = P?.owner;
    let res = null;
    if (plan.kind === 'battle') {
      const x = resolve(w, plan.battle, seed); res = x.result;
      const on = (sd) => plan.battle.groups.some((g) => g.side === sd && g.owner != null);
      if (on(0) && on(1) && (PL === null || plan.battle.groups.some((g) => g.owner === +PL))) battles.push(Math.max(...x.S) / Math.max(1, Math.min(...x.S)));
    }
    W.applyEvent(w, ev, plan, res);
    for (const A of Object.values(w.admirals)) A.custom = true;
    if (P && P.owner !== was && was != null && (PL === null || was === +PL)) worldsLost++;
  }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1) : '-'; };
const away = trips.filter((t) => !t.own && t.order !== 'player' && t.why !== 'order' && t.why !== 'gather' && t.why !== 'cover'), h = away.map((t) => t.h);
console.log(`trips of their own choosing to a fight elsewhere: ${h.length}, typical ${q(h, 0.5)} h, 9 in 10 under ${q(h, 0.9)} h, longest ${q(h, 1)} h; over 8 h ${h.filter((x) => x > 8).length}, over 12 h ${h.filter((x) => x > 12).length}`);
console.log(`all moves ${trips.length}; player battles ${battles.length}, within 1.5:1 ${battles.filter((x) => x <= 1.5).length}, typical ${q(battles, 0.5)}:1; fleet value parked ${total ? Math.round((100 * parked) / total) : 0}%; worlds lost to others ${worldsLost}`);
