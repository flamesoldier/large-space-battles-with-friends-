// Usage: node tools/admiral-audit.mjs [--players 8] [--worlds 15] [--days 8] [--seeds 1-8] [--yards 3] [--login 24] [--orders all] [--show 6] [--opt noTurn=0]
//
// Looks for admirals misbehaving (owner, 18 Dec 2026: "admirals not going the way they should… going back and forth doing
// nothing or waiting for no reason"). Plays whole galaxies with tools/sim-war.mjs's stand-in players and battles and follows
// every admiral, hop by hop:
//   passed      a fleet flew on through a world of its own side while an enemy was besieging it (or on the last lane to it)
//   back&forth  X → Y → X with no battle fought and no ships collected at Y (and how many went X → Y → X → Y)
//   stuck       parked with ships, says it would leave (no reason to wait), and is still there two hours later
//   idle        the longest spells parked with ships, by the reason given
//   thrown away attacks its own council rated hopeless when the battle started (under 1 : 1.5 by rated strength)
// --orders all gives every admiral a random order at each login (none / attack / defend / fight a player / come home).

import * as W from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';
import { playGame } from './sim-war.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const seedArg = String(arg('seeds', '1-8')), SEEDS = seedArg.includes('-') ? (() => { const [a, b] = seedArg.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); })() : seedArg.split(',').map(Number);
const SHOW = +arg('show', 6);
for (const kv of String(arg('opt', '')).split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (k in W.PLAN_OPTIONS) W.PLAN_OPTIONS[k] = v !== '0' && v !== 'false'; else console.error(`unknown option ${k}`); } // --opt noTurn=0,homeSeen=0: switch a rule off to measure it
const opt = { players: +arg('players', 8), worlds: +arg('worlds', 15), days: +arg('days', 8), yards: +arg('yards', 3), login: +arg('login', 24), orders: arg('orders', 'all') };

export function audit(seed, o = opt) {
  const T = new Map(); // admiral id → { moves, key, battleAt, spell }
  const out = { passed: [], backForth: [], triple: 0, stuck: [], idle: {}, spells: [], thrown: [], moves: 0, admiralDays: 0, pvp: 0 };
  const of = (A) => { let x = T.get(A.id); if (!x) T.set(A.id, (x = { moves: [], key: null, battleAt: -1, stuckAt: null, spell: null })); return x; };
  const name = (w, id) => w.planets[id]?.name ?? id;
  const day = (t) => `day ${Math.floor(t / HOUR_MS / 24) + 1} ${String(Math.floor((t / HOUR_MS) % 24)).padStart(2, '0')}:${String(Math.floor((t / 60000) % 60)).padStart(2, '0')}`;
  let lastHour = -1;
  const scan = (w) => {
    for (const A of Object.values(w.admirals)) {
      if (!A.active) continue;
      const x = of(A), f = A.fleet !== null ? w.fleets.find((g) => g.id === A.fleet) : null;
      if (f) {
        const key = `${f.id}|${f.depart}|${f.from}`;
        if (key !== x.key) {
          x.key = key;
          x.moves.push({ t: f.depart, from: f.from, to: f.legs[0].to, dest: f.to, retreat: !!f.retreat, turned: f.turned != null, why: f.retreat ? (A.recall ? 'recalled' : 'beaten/home') : A.why, n: W.countShips(f.ships), order: A.order?.kind, enemyTo: !W.allied(w, w.planets[f.legs[0].to].owner, A.owner) });
          out.moves++;
        }
        if (f.wait != null) x.battleAt = w.clock;
      }
    }
    const h = Math.floor(w.clock / HOUR_MS);
    if (h === lastHour) return;
    lastHour = h;
    for (const A of Object.values(w.admirals)) {
      if (!A.active || w.players[A.owner].eliminated) { const x = T.get(A.id); if (x) { x.spell = null; x.stuckAt = null; } continue; }
      out.admiralDays += 1 / 24;
      const x = of(A), n = A.at !== null ? W.countShips(W.admiralShips(w, A)) : 0;
      const st = A.at === null || !n ? null : (W.admiralWaits(w, A) ?? 'leaving');
      // stuck: would leave, but hasn't for two hours running
      if (st === 'leaving') { if (x.stuckAt === null) x.stuckAt = w.clock; else if (w.clock - x.stuckAt >= 2 * HOUR_MS && !x.stuckSaid) { x.stuckSaid = true; out.stuck.push({ seed, t: day(w.clock), admiral: A.name, at: name(w, A.at), order: A.order?.kind, recall: !!A.recall, next: W.admiralNextMove(w, A) }); } } else { x.stuckAt = null; x.stuckSaid = false; }
      // idle spells
      const k = st === null || st === 'leaving' ? null : `${A.at}|${st}`;
      if (x.spell && x.spell.k !== k) { out.spells.push({ seed, hours: (w.clock - x.spell.t0) / HOUR_MS, why: x.spell.st, at: name(w, x.spell.at), from: day(x.spell.t0), admiral: A.name, order: x.spell.order, home: x.spell.at === A.planet, waiting: x.spell.waiting }); x.spell = null; }
      if (k && !x.spell) x.spell = { k, st, at: A.at, t0: w.clock, order: A.order?.kind };
      // (the ships built at his home while he waits elsewhere, as a share of the fleet with him: the smallest it was during the spell)
      if (x.spell) { const mine = W.fleetValue(w, W.admiralShips(w, A)), home = w.planets[A.planet].garrison.reduce((a, g) => a + (g.adm === A.id && A.at !== A.planet ? g.n * W.worthOf(w, g.design) : 0), 0); x.spell.waiting = Math.min(x.spell.waiting ?? Infinity, mine > 0 ? home / mine : 0); }
      if (st) out.idle[st] = (out.idle[st] || 0) + 1;
    }
  };
  const pre = (w, ev, plan) => {
    scan(w);
    if (ev.kind === 'fleet' && plan.kind === 'pass') {
      const f = ev.fleet, P = w.planets[f.legs[f.leg].to];
      const foes = W.siegeAt(w, P.id).length && W.siegeHeld(w, P, f.owner), near = !foes && W.pinned(w, P, f.owner);
      if (foes || near) out.passed.push({ seed, t: day(w.clock), world: P.name, fleet: Math.round(W.fleetValue(w, f.ships)), retreat: !!f.retreat, how: foes ? 'besieged' : 'enemy on the last lane' });
    }
    if (ev.kind === 'siege') {
      const P = w.planets[ev.siege.planet];
      for (const A of Object.values(w.admirals)) if (A.active && A.at === P.id) of(A).battleAt = w.clock;
      if (plan.kind === 'battle') {
        const B = plan.battle, R = [0, 0], own = [new Set(), new Set()];
        for (const g of B.groups) { R[g.side] += g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * (g.flag !== undefined ? 1 : W.designRate(w, g.design, g.owner)); own[g.side].add(g.owner); }
        if (![...own[0]].includes(null) && ![...own[1]].includes(null)) {
          out.pvp++;
          if (R[0] < R[1] / 1.5) out.thrown.push({ seed, t: day(w.clock), world: P.name, attack: Math.round(R[0]), defence: Math.round(R[1]), ratio: +(R[0] / R[1]).toFixed(2), orders: Object.values(w.admirals).filter((A) => A.active && own[0].has(A.owner) && w.fleets.some((f) => f.id === A.fleet && f.wait === ev.siege.id)).map((A) => A.order?.kind + (A.recall ? '+recall' : '')) });
        }
      }
    }
  };
  const M = playGame(seed, { ...o, pre, hook: scan });
  for (const [id, x] of T) {
    const m = x.moves.filter((y) => !y.retreat);
    for (let i = 0; i + 1 < m.length; i++) {
      const a = m[i], b = m[i + 1];
      if (a.enemyTo || a.to !== b.from || b.to !== a.from || b.n !== a.n) continue; // attacked something, or collected ships
      const c = m[i + 2], again = !!c && !b.enemyTo && c.from === a.from && c.to === a.to && c.n === b.n;
      if (again) out.triple++;
      out.backForth.push({ seed, t: day(a.t), admiral: id, hours: +((b.t - a.t) / HOUR_MS).toFixed(1), why: `${a.why} → ${b.why}`, order: a.order, again });
    }
  }
  out.M = M;
  return out;
}

if (process.argv[1]?.endsWith('admiral-audit.mjs')) {
  const t0 = Date.now(), runs = SEEDS.map((s) => audit(s));
  const all = (k) => runs.flatMap((r) => r[k]), sum = (k) => runs.reduce((a, r) => a + r[k], 0);
  const tally = (list, f) => { const m = {}; for (const x of list) m[f(x)] = (m[f(x)] || 0) + 1; return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); };
  const spells = all('spells').sort((a, b) => b.hours - a.hours), days = sum('admiralDays');
  const idle = {}; for (const r of runs) for (const k in r.idle) idle[k] = (idle[k] || 0) + r.idle[k];
  console.log(JSON.stringify({
    games: SEEDS.length, ...opt, admiralDays: Math.round(days), moves: sum('moves'), pvpBattles: sum('pvp'),
    passedBesiegedOwnWorld: all('passed').length, passedHow: tally(all('passed'), (x) => `${x.how}${x.retreat ? ' (going home)' : ''}`),
    backAndForth: all('backForth').length, per100AdmiralDays: +(100 * all('backForth').length / Math.max(1, days)).toFixed(1), threeInARow: sum('triple'), backAndForthWhy: tally(all('backForth'), (x) => x.why),
    stuck: all('stuck').length, thrownAway: all('thrown').length, thrownOrders: tally(all('thrown'), (x) => x.orders.join(',') || '?'),
    parkedHoursByReason: idle, spellsOver12h: tally(spells.filter((x) => x.hours >= 12), (x) => x.why), longestSpells: spells.slice(0, SHOW).map((x) => `${Math.round(x.hours)} h ${x.why} at ${x.at} (seed ${x.seed}, ${x.from}, order ${x.order})`),
  }, null, 1));
  for (const k of ['passed', 'stuck', 'thrown']) if (all(k).length) console.log(k, JSON.stringify(all(k).slice(0, SHOW)));
  console.log('back&forth', JSON.stringify(all('backForth').filter((x) => x.again).slice(0, SHOW)));
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
