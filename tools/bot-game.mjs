// Usage: node tools/bot-game.mjs [--bots 8] [--worlds 15] [--seed 1] [--days 20] [--workers N] [--budget-min 10]
//                                [--load dir] [--keep dir] [--step-hours 24]
//
// A whole game of bots on the REAL server code (server/game.mjs: clock, lock, battle workers, battles fought ahead,
// saves, replays), run as fast as it will go (owner, 14 Dec 2026: "if I play a bot game on 3600 speed usually it gets
// to a point where there is too many battles and it looks permanently frozen and can't keep up"). Prints a line per
// game day: how long the day took, its battles, what the battle workers spent, and how busy the server's own thread
// was (that thread answers the players, so its longest stall is the freeze they feel).
//   --workers N   spare battle workers (default: what the server would pick here)
//   --budget-min  stop after this many real minutes
//   --step-hours  print a line per this many game hours instead of per day
//   --keep dir    keep the game folder (game.json, replays) there; --load dir carries on from one
import { mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { Game } from '../server/game.mjs';
import { createWorld } from '../src/world/world.js';
import { HOUR_MS } from '../src/world/rules.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BOTS = +arg('bots', 8), WORLDS = +arg('worlds', 15), SEED = +arg('seed', 1), DAYS = +arg('days', 20), BUDGET = +arg('budget-min', 10) * 60e3;
const STEP = +arg('step-hours', 24) * HOUR_MS;
const keep = arg('keep', null), load = arg('load', null), workers = arg('workers', null);

const dir = load || keep || mkdtempSync(join(tmpdir(), 'lsb-botgame-'));
if (!load) {
  mkdirSync(dir, { recursive: true });
  if (existsSync(join(dir, 'game.json'))) throw new Error(`${dir} already holds a game (use --load to carry on)`);
  Game.create(dir, createWorld({ players: Array.from({ length: BOTS }, (_, k) => ({ name: `Bot ${k + 1}`, bot: true })), seed: SEED, planetsPerPlayer: WORLDS }));
}
const g = new Game({ dir, speed: 0, log: () => {}, ...(workers !== null ? { aheadWorkers: +workers } : {}) });
const fights = [];
const fight = g.fight.bind(g);
g.fight = async (B, ev, plan) => { const t = performance.now(); const r = await fight(B, ev, plan); fights.push({ ships: B.ships.length, wall: performance.now() - t, compute: r?.computeMs ?? 0 }); return r; };
// What the server's own thread spends outside battles (they run in workers): saving and telling the players.
const spent = { save: 0, saves: 0, look: 0, looks: 0, lookMax: 0 };
const look = g.lookAhead.bind(g);
g.lookAhead = (...a) => { const t = performance.now(); look(...a); const ms = performance.now() - t; spent.look += ms; spent.looks++; spent.lookMax = Math.max(spent.lookMax, ms); };
const save = g.save.bind(g);
g.save = () => { const t = performance.now(); save(); spent.save += performance.now() - t; spent.saves++; };

const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
const t0 = performance.now();
const day0 = g.world.clock / (24 * HOUR_MS);
console.log(`${g.world.players.length} players, ${g.world.planets.length} worlds, ${g.ahead.workers} spare battle workers; from day ${(day0 + 1).toFixed(1)}`);
console.log('  day   real s  battles   ships  biggest  worker s  waited s  rules s   ahead used/started   look-aheads (s, longest)  longest stall   saves (s)   rss MB');
for (let d = day0; d < DAYS; d += STEP / (24 * HOUR_MS)) {
  const a = performance.now(), n0 = fights.length, ah = { ...g.ahead };
  lag.reset(); Object.assign(spent, { save: 0, saves: 0, look: 0, looks: 0, lookMax: 0 });
  await g.jump(STEP);
  const f = fights.slice(n0);
  const sum = (k) => f.reduce((x, y) => x + y[k], 0);
  console.log([
    (g.world.clock / (24 * HOUR_MS) + 1).toFixed(1).padStart(5), ((performance.now() - a) / 1000).toFixed(1).padStart(8), String(f.length).padStart(8),
    String(sum('ships')).padStart(7), String(f.reduce((x, y) => Math.max(x, y.ships), 0)).padStart(8),
    (sum('compute') / 1000).toFixed(1).padStart(9), (sum('wall') / 1000).toFixed(1).padStart(9),
    // the world's own rules (events, admirals, saving) run on the server's thread between battles
    ((performance.now() - a - sum('wall')) / 1000).toFixed(1).padStart(8),
    `${g.ahead.used - ah.used}/${g.ahead.started - ah.started}`.padStart(20), `${spent.looks} (${(spent.look / 1000).toFixed(1)}, ${Math.round(spent.lookMax)} ms)`.padStart(26),
    `${(lag.max / 1e6).toFixed(0)} ms`.padStart(14), `${spent.saves} (${(spent.save / 1000).toFixed(1)})`.padStart(11),
    String(Math.round(process.memoryUsage().rss / 1e6)).padStart(8),
  ].join(' '));
  if (performance.now() - t0 > BUDGET) { console.log(`stopped after ${arg('budget-min', 10)} real minutes`); break; }
}
lag.disable();
g.dropAhead();
g.stopped = true;
await g.replaysWritten();
console.log(`game day ${Math.floor(g.world.clock / (24 * HOUR_MS)) + 1}, ${fights.length} battles, ${((performance.now() - t0) / 1000).toFixed(0)} s; ships in play ${g.world.fleets.reduce((n, f) => n + Object.values(f.ships || {}).reduce((x, y) => x + y, 0), 0)} in fleets`);
if (!keep && !load) rmSync(dir, { recursive: true, force: true });
process.exit(0);
