// How much do the two sides get in among each other? (owner, 14 Dec 2026: "big battles tend to be just 2 sides mashing
// into one another… if ships really penetrated into each others formation that would be really cool or even better start
// dog fighting".) Fights a real-layout battle (makeBattleScenario, as the game sets fleets up) of generated designs with
// chosen stances, and prints every `--every` seconds:
//   mix    share of enemies among each armed ship's 6 nearest armed ships (0 = two separate blobs, 0.5 = fully mixed)
//   in     share of armed ships that are past the enemy's front (deeper than the enemy's 25% line along the battle axis)
//   past   share of armed ships past the enemy's middle
//   gap    median hull-to-hull distance to the nearest armed ship (room to see the fight)
//   speed  mean speed as a share of top speed;  turn: mean heading change, degrees a second (how much they wheel about)
//   alive  armed ships left per side, and close-in (Charge/Flanker/Raider) ships left
//
//   node tools/melee.mjs [scenario=mixed] [seed=1] [--every 10] [--until 240] [--scale 1] [--replay out.bin]
//   scenarios: mixed (all six stances, small close-in ships), heavy (close-in stances on big ships too), closein (only Charge/Flanker/Raider), line (Front line + Artillery only)
import { writeFileSync } from 'node:fs';
import { Battle, MELEE } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeBattleScenario, battleOptions } from '../src/world/battleSetup.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { BATTLE_MAX_TIME } from '../src/world/rules.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (flag('--old')) { MELEE.on = false; MELEE.line = false; MELEE.open = false; } // the movement before 14 Dec 2026
if (args.includes('--hold')) { MELEE.line = false; MELEE.open = false; } // Front line holds its distance, nobody parts (before 14 Dec 2026)
if (args.includes('--moving')) { MELEE.line = true; MELEE.open = false; } // Front line and short-ranged Artillery fight on the move (14-17 Dec 2026)
if (flag('--open-team')) MELEE.openTeam = Number(flag('--open-team')); // only this side parts for close-in ships and defends its line (17 Dec 2026)
if (flag('--team')) MELEE.team = Number(flag('--team')); // only this side uses the new movement
if (flag('--line-team')) { MELEE.line = true; MELEE.lineTeam = Number(flag('--line-team')); } // only this side's Front line fights on the move
const NAME = pos[0] || 'mixed', SEED = Number(pos[1] || 1), EVERY = Number(flag('--every', 10)), UNTIL = Number(flag('--until', 240)), SCALE = Number(flag('--scale', 1));

// [class, stance, ships per side]
export const SCENARIOS = {
  mixed: [['frigate', 'charge', 28], ['destroyer', 'charge', 14], ['corvette', 'raid', 16], ['frigate', 'raid', 20], ['destroyer', 'raid', 10], ['destroyer', 'flank', 16], ['cruiser', 'flank', 6],
    ['frigate', 'line', 24], ['destroyer', 'line', 16], ['cruiser', 'line', 14], ['cruiser', 'skirmish', 6], ['cruiser', 'standoff', 8], ['battleship', 'standoff', 4], ['battleship', 'line', 2]],
  // close-in stances on big ships too, with a line and artillery behind them
  heavy: [['frigate', 'charge', 20], ['cruiser', 'charge', 12], ['battleship', 'charge', 3], ['destroyer', 'raid', 14], ['cruiser', 'raid', 10], ['destroyer', 'flank', 12], ['cruiser', 'flank', 10],
    ['destroyer', 'line', 16], ['cruiser', 'line', 12], ['cruiser', 'standoff', 8], ['battleship', 'standoff', 4], ['battleship', 'line', 2]],
  closein: [['corvette', 'charge', 60], ['frigate', 'raid', 50], ['destroyer', 'flank', 40], ['cruiser', 'charge', 24], ['cruiser', 'flank', 12], ['battleship', 'raid', 6]],
  line: [['frigate', 'line', 60], ['destroyer', 'line', 40], ['cruiser', 'line', 24], ['cruiser', 'standoff', 16], ['battleship', 'standoff', 8]],
};

export function meleeScenario(name = 'mixed', seed = 1, scale = 1) {
  const rows = SCENARIOS[name];
  if (!rows) throw new Error(`no scenario ${name}`);
  const designs = {}, groups = [];
  for (let side = 0; side < 2; side++)
    rows.forEach(([cls, stance, n], k) => {
      const id = `${side}-${k}`;
      designs[id] = { ...makeDesign(cls, seed * 1000 + side * 100 + k), stance };
      groups.push({ side, owner: side, design: id, n: Math.max(1, Math.round(n * scale)) });
    });
  const scen = makeBattleScenario(groups, (id) => designs[id], seed);
  return scen;
}

const CLOSE = new Set(['charge', 'flank', 'raid']);
const median = (a) => { if (!a.length) return 0; a.sort((x, y) => x - y); return a[a.length >> 1]; };

/** One sample of the measures above from a running Battle. */
export function measure(b, prev, cap = Infinity) {
  const A = b.armed.map((l) => l.filter((e) => !e.fixed));
  const all = A[0].concat(A[1]);
  if (!A[0].length || !A[1].length) return null;
  const every = Math.max(1, Math.ceil(all.length / cap)); // huge battles: mix / gap / speed from every n-th ship
  const cx = [0, 1].map((t) => A[t].reduce((s, e) => s + e.x, 0) / A[t].length), cy = [0, 1].map((t) => A[t].reduce((s, e) => s + e.y, 0) / A[t].length);
  let mixS = 0, mixN = 0, mixC = 0, mixCN = 0, sp = 0, spN = 0, turn = 0, turnN = 0;
  const gaps = [];
  for (let q = 0; q < all.length; q += every) {
    const e = all[q], d = [];
    for (const o of all) if (o !== e) d.push([(o.x - e.x) ** 2 + (o.y - e.y) ** 2, o]);
    d.sort((p, q) => p[0] - q[0]);
    const k = Math.min(6, d.length);
    let foes = 0;
    for (let i = 0; i < k; i++) if (d[i][1].team !== e.team) foes++;
    if (k) { mixS += foes / k; mixN++; if (CLOSE.has(e.stance)) { mixC += foes / k; mixCN++; } }
    if (d.length) gaps.push(Math.max(0, Math.sqrt(d[0][0]) - e.radius * 0.7 - d[0][1].radius * 0.7));
    if (e.maxSpeed > 0) { sp += Math.hypot(e.vx, e.vy) / e.maxSpeed; spN++; }
    if (prev && prev.has(e.id)) { let da = e.a - prev.get(e.id); da = Math.atan2(Math.sin(da), Math.cos(da)); turn += Math.abs(da); turnN++; }
  }
  // Along the battle axis (team 0's middle → team 1's): how deep each ship is into the enemy's spread.
  let inN = 0, pastN = 0;
  for (let t = 0; t < 2; t++) {
    const o = 1 - t;
    let ux = cx[o] - cx[t], uy = cy[o] - cy[t]; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const foe = A[o].map((e) => e.x * ux + e.y * uy).sort((p, q) => p - q);
    const front = foe[Math.floor(foe.length * 0.25)], mid = foe[foe.length >> 1];
    for (const e of A[t]) { const p = e.x * ux + e.y * uy; if (p > front) inN++; if (p > mid) pastN++; }
  }
  const close = all.filter((e) => CLOSE.has(e.stance)).length;
  return { mix: mixS / mixN, mixClose: mixCN ? mixC / mixCN : 0, in: inN / all.length, past: pastN / all.length, gap: median(gaps), speed: spN ? sp / spN : 0,
    turn: turnN ? (turn / turnN) * 180 / Math.PI : 0, alive: [A[0].length, A[1].length], close };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const scen = meleeScenario(NAME, SEED, SCALE);
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed, maxTime: BATTLE_MAX_TIME, ...battleOptions(scen) });
  const t0 = performance.now();
  console.log(`${NAME} seed ${SEED}: ${scen.ships.length} ships`);
  console.log('    t   mix  mixCl    in  past   gap speed  turn  alive      close-in');
  let prev = null, sums = { mix: 0, in: 0, past: 0, turn: 0, n: 0 };
  // Close-in ships: when each first came within 360 of an enemy, when it stopped fighting, and its seconds inside the enemy's spread.
  const life = new Map();
  const track = () => {
    const A = b.armed.map((l) => l.filter((e) => !e.fixed));
    if (!A[0].length || !A[1].length) return;
    const c = [0, 1].map((t) => [A[t].reduce((s, e) => s + e.x, 0) / A[t].length, A[t].reduce((s, e) => s + e.y, 0) / A[t].length]);
    const seen = new Set();
    for (let t = 0; t < 2; t++) {
      const o = 1 - t; let ux = c[o][0] - c[t][0], uy = c[o][1] - c[t][1]; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const foe = A[o].map((e) => e.x * ux + e.y * uy).sort((p, q) => p - q), front = foe[Math.floor(foe.length * 0.25)];
      for (const e of A[t]) {
        if (!CLOSE.has(e.stance)) continue;
        seen.add(e.id);
        let L = life.get(e.id); if (!L) life.set(e.id, L = { t0: -1, t1: -1, inside: 0, got: false });
        if (L.t0 < 0) { for (const f of A[o]) if ((f.x - e.x) ** 2 + (f.y - e.y) ** 2 < 360 * 360) { L.t0 = b.tick / 10; break; } }
        if (e.x * ux + e.y * uy > front) { L.inside++; L.got = true; }
      }
    }
    for (const [id, L] of life) if (L.t1 < 0 && !seen.has(id)) L.t1 = b.tick / 10;
  };
  while (b.step()) {
    if (b.tick % 10 === 0) track();
    if (b.tick % 10 === 0 && b.tick % (EVERY * 10) !== 0) { prev = new Map(); for (const l of b.armed) for (const e of l) prev.set(e.id, e.a); continue; }
    if (b.tick % (EVERY * 10) !== 0) continue;
    const m = measure(b, null);
    if (!m) break;
    // turning: against the heading a second ago (prev is taken at every whole second but the sampled ones, so use the last)
    const tm = prev ? measure(b, prev) : m;
    const t = b.tick / 10;
    console.log(`${String(t).padStart(5)} ${m.mix.toFixed(2).padStart(5)} ${m.mixClose.toFixed(2).padStart(6)} ${m.in.toFixed(2).padStart(5)} ${m.past.toFixed(2).padStart(5)} ${m.gap.toFixed(0).padStart(5)} ${m.speed.toFixed(2).padStart(5)} ${(tm.turn / (EVERY > 1 ? 1 : 1)).toFixed(1).padStart(5)}  ${m.alive.join(':').padEnd(9)}  ${m.close}`);
    if (t >= 40 && t <= UNTIL) { sums.mix += m.mix; sums.in += m.in; sums.past += m.past; sums.turn += tm.turn; sums.n++; }
    if (t >= UNTIL && !flag('--replay')) break;
  }
  if (flag('--replay')) while (b.step());
  const n = sums.n || 1;
  console.log(`mean 40-${UNTIL} s: mix ${(sums.mix / n).toFixed(2)}  in ${(sums.in / n).toFixed(2)}  past ${(sums.past / n).toFixed(2)}  turn ${(sums.turn / n).toFixed(1)}°/s   (${b.tick / 10} s battle${b.endReason ? ', ' + b.endReason : ''}, ${((performance.now() - t0) / 1000).toFixed(1)} s compute)`);
  { const Ls = [...life.values()].filter((L) => L.t0 >= 0), ended = Ls.filter((L) => L.t1 >= 0);
    const lives = ended.map((L) => L.t1 - L.t0), tot = Ls.reduce((s, L) => s + ((L.t1 >= 0 ? L.t1 : b.tick / 10) - L.t0), 0);
    console.log(`close-in ships: ${Ls.length} met the enemy, ${ended.length} lost; median life after contact ${median(lives).toFixed(0)} s; got inside ${(100 * Ls.filter((L) => L.got).length / (Ls.length || 1)).toFixed(0)}%; time spent inside ${(100 * Ls.reduce((s, L) => s + L.inside, 0) / (tot || 1)).toFixed(0)}%`); }
  { // who came out ahead: armed value left per side as a share of what it started with
    const w0 = b.teamStartWorth, w = b.armedWorth; console.log(`value still armed: side 0 ${(100 * w[0] / w0[0]).toFixed(0)}%  side 1 ${(100 * w[1] / w0[1]).toFixed(0)}%`); }
  if (flag('--replay')) { const rep = b.toReplay(); writeFileSync(flag('--replay'), packReplay(rep.meta, rep.cols)); console.log('replay →', flag('--replay')); }
}
