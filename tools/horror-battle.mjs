// A battle for looking at (or measuring) a government horror: titans with its summoning unit in their armour, heavy armour round the
// unit, against equal credits of generated destroyers, cruisers and battleships (kept in the repo since 13 Dec 2026: earlier
// sessions rebuilt this in /tmp every time and lost it).
//
//   node tools/horror-battle.mjs witch out.bin [seed=2] [titans=2] [seconds=240]   one battle as a packed replay; then
//   node tools/replay-page.mjs --file out.bin dist/witch.html "Witch"              a page the owner can open (npm run build:viewer first)
//   node tools/horror-battle.mjs witch --measure [seeds=8] [titans=4]               value kept by each side, strikes, wins, the unit's damage into
//                                                                                    enemy ships and how long its creatures live (14 Dec 2026)
// unit: angel | dragon | witch.
import { writeFileSync } from 'node:fs';
import { Battle } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario, summarise } from '../src/designer/testBattle.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
import { BT } from '../src/shared/blocks.js';

const [unit = 'witch', out = 'horror.bin', a3, a4, a5] = process.argv.slice(2);
const UNIT = { angel: BT.ANGEL, dragon: BT.DRAGON, witch: BT.WITCH }[unit];
if (!UNIT) throw new Error('unit: angel | dragon | witch');
const BEAM = { angel: 6, witch: 8 }[unit], DEATH = { angel: 18, dragon: 20, witch: 23 }[unit], KIND = { angel: 10, dragon: 11, witch: 13 }[unit];

/** A generated titan with a 20×20 unit in its armour, two blocks of heavy armour all round it. */
function unitTitan(seed0) {
  for (let sd = seed0; sd < seed0 + 60; sd++) {
    const d = makeDesign('titan', sd), hx = d.hub % d.w, hy = (d.hub / d.w) | 0;
    for (let y0 = 3; y0 + 23 <= d.h; y0++) for (let x0 = 3; x0 + 23 <= d.w; x0++) {
      if (hx >= x0 - 3 && hx <= x0 + 22 && hy >= y0 - 3 && hy <= y0 + 22) continue;
      const cells = d.cells.slice();
      let fine = true;
      for (let j = -2; j < 22 && fine; j++) for (let i = -2; i < 22; i++) {
        const c = (y0 + j) * d.w + x0 + i, t = cells[c];
        if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; }
        cells[c] = i >= 0 && i < 20 && j >= 0 && j < 20 ? UNIT : BT.HEAVY;
      }
      if (fine && analyzeDesign({ ...d, cells }).ok) return { ...d, name: `${unit} titan`, cells };
    }
  }
  throw new Error('no titan takes the unit');
}

function fight(seed, titans, seconds) {
  const wt = unitTitan(1 + seed * 7), budget = designCost(wt) * titans;
  const foes = [['destroyer', 0.4], ['cruiser', 0.35], ['battleship', 0.25]].map(([cls, share], k) => {
    const d = makeDesign(cls, 100 + seed * 13 + k);
    return { design: d, count: Math.max(1, Math.round(budget * share / designCost(d))) };
  });
  const scen = makeVersusScenario([[{ design: wt, count: titans }], foes], seed);
  const b = new Battle({ ...scen, seed, maxTime: seconds });
  const t0 = performance.now();
  b.run();
  const rep = b.toReplay(), s = summarise(b, scen);
  let life = 0, born = 0;
  for (let i = 0; i < rep.cols.shotKind.length; i++) if (rep.cols.shotKind[i] === KIND) { born++; life += rep.cols.shotFlight[i] / 100; } // seconds each creature lived
  return { b, rep, s, ms: performance.now() - t0, dmg: b.wStat[UNIT * 3] /* side 0's damage to enemy ships with this unit */, life, born, strikes: BEAM ? rep.cols.lasKind.filter((k) => k === BEAM).length : 0,
    deaths: [...rep.cols.expS].filter((x) => x === DEATH).length, torn: [...rep.cols.expS].filter((x) => x === 25).length };
}

if (out === '--measure') {
  const seeds = Number(a3 || 8), titans = Number(a4 || 4);
  let wins = 0, strikes = 0, kept = 0, dmg = 0, life = 0, born = 0, killed = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = fight(seed, titans, 900), own = 1 - r.s.lost[0] / r.s.start[0], foe = 1 - r.s.lost[1] / r.s.start[1];
    if (r.s.winner === 0) wins++;
    strikes += r.strikes; kept += foe; dmg += r.dmg; life += r.life; born += r.born; killed += r.deaths - r.torn;
    console.log(`seed ${seed}: own kept ${own.toFixed(2)}, enemy kept ${foe.toFixed(2)}, ${r.strikes} strikes, ${Math.round(r.s.seconds)} s`);
  }
  console.log(`${unit}: won ${wins} of ${seeds}; enemy kept ${(kept / seeds).toFixed(2)} on average; ${strikes} strikes; ${Math.round(dmg / seeds / 1000)}k damage a battle; creatures live ${(life / Math.max(1, born)).toFixed(0)} s (${killed} of ${born} killed outright)`);
} else {
  const r = fight(Number(a3 || 2), Number(a4 || 2), Number(a5 || 240));
  writeFileSync(out, packReplay(r.rep.meta, r.rep.cols));
  console.log(`${out}: ${(r.b.tick / 10).toFixed(0)} s (${r.b.endReason}), ${r.strikes} strikes, ${r.deaths} died (${r.torn} torn back), ${Math.round(r.ms)} ms compute`);
}
