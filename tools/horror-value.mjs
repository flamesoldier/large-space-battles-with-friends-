// What a horror's summoning unit is really worth in credits (owner, 14 Dec 2026: "we need 2 identical fleets add 10 of 1 type of horror
// weapon to 1 side, use extra ships on the other side to compensate for the credit value. the baseline test will be extra ships on the
// horror side and no horrors vs extra ships on the other side").
//
// Both sides get the same fleet: 10 titans (each with a 20×20 patch of armour ringed by heavy armour, as tools/horror-battle.mjs does)
// plus generated battleships, cruisers and destroyers. On the horror side the 10 patches are the summoning unit; on the other side they
// stay armour and it gets `extra` cruisers (the same generated cruiser as the fleet's). Baseline: no units on either side, the horror side
// gets the cruisers instead (should come out even: it measures how far from even the setup itself is). Every battle is fought twice,
// once with the horror side on the left and once on the right, over several seeds. Score = share of the enemy's credits destroyed minus
// share of your own lost, for the horror side (+: horrors ahead). The extra cruisers' credits at which the score crosses 0 is what the
// 10 units are worth over the 10 armour patches they replace.
//
//   node tools/horror-value.mjs dragon 0,10,20,30 [seeds=4] [seconds=900]   one line per number of extra cruisers
//   node tools/horror-value.mjs baseline 10 [seeds=4]                        horror side: 10 cruisers and no units; other side: 10 cruisers
// unit: angel | dragon | witch | baseline. Battles run on every core (worker threads).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { Battle } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario, summarise } from '../src/designer/testBattle.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
import { BT, BLOCKS } from '../src/shared/blocks.js';

const UNITS = { angel: BT.ANGEL, dragon: BT.DRAGON, witch: BT.WITCH, baseline: 0 };
const TITANS = 10;

/** A generated titan with a 20×20 patch at a spot in its armour, two blocks of heavy armour round it: [with the unit, with armour]. */
function titans(seed0, unit) {
  for (let sd = seed0; sd < seed0 + 60; sd++) {
    const d = makeDesign('titan', sd), hx = d.hub % d.w, hy = (d.hub / d.w) | 0;
    for (let y0 = 3; y0 + 23 <= d.h; y0++) for (let x0 = 3; x0 + 23 <= d.w; x0++) {
      if (hx >= x0 - 3 && hx <= x0 + 22 && hy >= y0 - 3 && hy <= y0 + 22) continue;
      const cu = d.cells.slice(), ca = d.cells.slice();
      let fine = true;
      for (let j = -2; j < 22 && fine; j++) for (let i = -2; i < 22; i++) {
        const c = (y0 + j) * d.w + x0 + i, t = cu[c];
        if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; }
        const inner = i >= 0 && i < 20 && j >= 0 && j < 20;
        cu[c] = inner ? unit || BT.ARMOR : BT.HEAVY; ca[c] = inner ? BT.ARMOR : BT.HEAVY;
      }
      if (fine && analyzeDesign({ ...d, cells: cu }).ok) return [{ ...d, name: 'unit titan', cells: cu }, { ...d, name: 'titan', cells: ca }];
    }
  }
  throw new Error('no titan takes the unit');
}

/** One battle: the horror side's score (see the top). */
function fight({ unit, extra, seed, flip, seconds }) {
  const U = UNITS[unit];
  const [ut, at] = titans(1 + seed * 7, U);
  const fleet = [['battleship', 6], ['cruiser', 10], ['destroyer', 14]].map(([cls, count], k) => ({ design: makeDesign(cls, 100 + seed * 13 + k), count }));
  const filler = fleet[1].design;
  const horror = U ? [{ design: ut, count: TITANS }, ...fleet] : [{ design: at, count: TITANS }, ...fleet, { design: filler, count: extra }];
  const other = [{ design: at, count: TITANS }, ...fleet, { design: filler, count: extra }];
  const scen = makeVersusScenario(flip ? [other, horror] : [horror, other], seed);
  const b = new Battle({ ...scen, seed, maxTime: seconds });
  b.run();
  const s = summarise(b, scen), h = flip ? 1 : 0, o = 1 - h;
  return { score: s.lost[o] / s.start[o] - s.lost[h] / s.start[h], win: s.winner === h ? 1 : s.winner === o ? 0 : 0.5, secs: s.seconds,
    hCost: s.start[h], oCost: s.start[o], unitArmour: (designCost(ut) - designCost(at)) * TITANS, filler: designCost(filler) };
}

if (!isMainThread) {
  parentPort.on('message', (job) => parentPort.postMessage({ job, r: fight(job) }));
} else {
  const [unit = 'dragon', extras = '0,10,20', a3, a4] = process.argv.slice(2);
  if (!(unit in UNITS)) throw new Error('unit: angel | dragon | witch | baseline');
  const seeds = Number(a3 || 4), seconds = Number(a4 || 900);
  const jobs = [];
  for (const extra of extras.split(',').map(Number)) for (let seed = 1; seed <= seeds; seed++) for (const flip of [0, 1]) jobs.push({ unit, extra, seed, flip, seconds });
  const res = new Map();
  const n = Math.min(availableParallelism(), jobs.length);
  let next = 0;
  await new Promise((done) => {
    let open = n;
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL(import.meta.url));
      const give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else { w.terminate(); if (!--open) done(); } };
      w.on('message', ({ job, r }) => { (res.get(job.extra) || res.set(job.extra, []).get(job.extra)).push(r); give(); });
      w.on('error', (e) => { console.error(e); process.exit(1); });
      give();
    }
  });
  const unitCr = (BLOCKS[UNITS[unit]]?.cost || 0) * 400;
  for (const [extra, rs] of [...res].sort((a, b) => a[0] - b[0])) {
    const m = (f) => rs.reduce((a, r) => a + f(r), 0) / rs.length, r0 = rs[0];
    console.log(`${unit} +${extra} cruisers (${Math.round(extra * r0.filler / 1000)}k cr): horror side score ${m((r) => r.score).toFixed(3)}, wins ${m((r) => r.win).toFixed(2)}, ` +
      `${Math.round(m((r) => r.secs))} s a battle; sides ${Math.round(m((r) => r.hCost) / 1000)}k vs ${Math.round(m((r) => r.oCost) / 1000)}k` +
      (unitCr ? ` (10 units cost ${Math.round(r0.unitArmour / 1000)}k more than the armour they replace; listed ${unitCr} cr each)` : ''));
  }
}
