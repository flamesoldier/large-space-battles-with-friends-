// Do ships keep their stance's distance when only horrors are left to fight? (owner, 22 Dec 2026: a player "noticed that long
// range ships fight normally but then when only horrors are left to fight they charge either at the horrors or maybe the center
// of the field".) A fleet of generated ships in one stance against horrors holding the world (no enemy ships: the "only horrors
// left" part of a battle from the first second), worth the same credits as the fleet unless told otherwise.
//
//   node tools/horror-range.mjs [stance=standoff] [seeds=4] [ships=24] [horrors=0 (0: equal credits)] [foes=0]   the old rule and the new one
//   node tools/horror-range.mjs standoff --replay old|new out.bin [seed=1] [ships=24] [horrors=0] [foes=0]   one battle as a packed replay; then
//   node tools/replay-page.mjs --file out.bin dist/page.html "Title"                                  (npm run build:viewer first)
// foes: enemy frigates on the far side first, so the fleet fights ships and is then left with the horrors.
// stance: standoff (Artillery) | skirmish | line (Front line) | charge | flank | raid (the last three keep the old rule).
// Prints for each rule: how the battle ended and when, ships and credits lost, horrors killed, the ships' usual distance to
// the nearest horror once they have arrived (median over ships and time, beside their stance distance), and how much of that
// time they spent inside the horrors' reach (HORROR.range).
import { writeFileSync } from 'node:fs';
import { Battle, HORROR_STAND } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { designCost } from '../src/shared/shipStats.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { HORROR } from '../src/shared/blocks.js';

const args = process.argv.slice(2), stance = args[0] || 'standoff', rep = args[1] === '--replay';
const [seeds, nShips, nHor, nFoe] = rep ? [1, +(args[5] || 24), +(args[6] || 0), +(args[7] || 0)] : [+(args[1] || 4), +(args[2] || 24), +(args[3] || 0), +(args[4] || 0)];
const MIX = ['cruiser', 'destroyer', 'cruiser', 'battleship'];

function scenario(seed) {
  const designs = MIX.map((c, k) => ({ ...makeDesign(c, seed * 13 + k * 5 + 1), stance }));
  const ships = [];
  let value = 0;
  for (let k = 0; k < nShips; k++) {
    const d = k % designs.length;
    value += designCost(designs[d]);
    ships.push({ design: d, team: 0, x: -900 - (k % 4) * 60, y: (((k / 4) | 0) - nShips / 8) * 70, a: 0 });
  }
  // foes: a small enemy fleet of frigates on the far side first, so the fleet "fights normally" and is then left with the horrors
  if (nFoe) { designs.push(makeDesign('frigate', seed * 7 + 3)); for (let k = 0; k < nFoe; k++) ships.push({ design: designs.length - 1, team: 1, x: 900 + (k % 4) * 50, y: (((k / 4) | 0) - nFoe / 8) * 60, a: Math.PI }); }
  return { designs, ships, value, horrors: nHor || Math.max(1, Math.round(value / HORROR.worth)) };
}
const median = (a) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };

function run(seed, rule, out = null) {
  HORROR_STAND.on = rule !== 'old';
  const S = scenario(seed), b = new Battle({ designs: S.designs, ships: S.ships, seed, maxTime: 900, teams: nFoe ? 2 : 1, horrors: S.horrors });
  const live = () => b.ents.filter((e) => e.kind === 0 && !e.dead && e.team === 0 && !e.chunk);
  const pref = median(live().map((e) => e.prefRange)), n0 = live().length;
  const dist = [];
  let inReach = 0, samples = 0, arrived = 0;
  while (b.step()) {
    if (b.tick % 10) continue;
    const Fi = b.Fi, hs = [];
    for (let i = 0; i < Fi.n; i++) if (Fi.hor[i] === 1 && Fi.hp[i] > 0) hs.push(i);
    if (!hs.length) continue;
    const ds = [];
    for (const e of live()) {
      let bd = Infinity;
      for (const i of hs) { const d = Math.hypot(Fi.x[i] - e.x, Fi.y[i] - e.y); if (d < bd) bd = d; }
      ds.push(bd - Math.max(0, e.radius - 12) * 0.8); // hull to horror, as the stance measures it
    }
    const m = median(ds.slice());
    if (!arrived && m < pref * 1.5) arrived = b.tick;
    if (arrived) { dist.push(m); for (const d of ds) { samples++; if (d < HORROR.range) inReach++; } }
  }
  const left = live(), lost = n0 - left.length;
  const lostCr = S.value - left.reduce((t, e) => t + e.worth, 0);
  if (out) { const r = b.toReplay(); writeFileSync(out, packReplay(r.meta, r.cols)); }
  return { end: b.endReason, t: (b.tick / 10) | 0, n0, lost, lostCr: Math.max(0, Math.round(lostCr)), value: S.value, horrors: S.horrors, killed: S.horrors - b.hN, pref: Math.round(pref), dist: Math.round(median(dist)), reach: samples ? inReach / samples : 0 };
}

if (rep) {
  const rule = args[2] || 'new', out = args[3] || 'horror-range.bin', seed = +(args[4] || 1), r = run(seed, rule, out);
  console.log(`${stance}, ${rule} rule, seed ${seed}: ${r.end} at ${r.t} s, ${r.lost} of ${r.n0} ships lost, ${r.killed} of ${r.horrors} horrors killed → ${out}`);
} else {
  console.log(`${stance}: ${nShips} ships against horrors holding the world (${nHor || 'equal credits'}), ${seeds} seeds. Horror reach ${HORROR.range}.`);
  for (const rule of ['old', 'new']) {
    const rs = [];
    for (let s = 1; s <= seeds; s++) rs.push(run(s, rule));
    const sum = (f) => rs.reduce((t, r) => t + f(r), 0), avg = (f) => sum(f) / rs.length;
    console.log(`${rule.padEnd(4)} ends ${rs.map((r) => `${r.end} ${r.t}s`).join(', ')} | ships lost ${sum((r) => r.lost)}/${sum((r) => r.n0)} (${Math.round(100 * sum((r) => r.lostCr) / sum((r) => r.value))}% of credits) | horrors killed ${sum((r) => r.killed)}/${sum((r) => r.horrors)} | distance to nearest horror ${Math.round(avg((r) => r.dist))} (stance ${Math.round(avg((r) => r.pref))}) | time inside horror reach ${Math.round(100 * avg((r) => r.reach))}%`);
  }
}
