// Ships whose only weapons are Aurora / Inferno / Umbra summoning units (owner, 26 Dec 2026: "his ships running away… a ship with only horror
// weapons… should still hang back as if it has a huge range"): how far they stay from the enemy, how many live, who wins.
//   node tools/horror-only.mjs <stance> [seeds=3] [--with N warships beside them] [--out file.bin (seed 1, dragon)] [--sim path/to/battle.js to compare]
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario } from '../src/designer/testBattle.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { BT, isWeapon } from '../src/shared/blocks.js';
const A = process.argv.slice(2), opt = (n, d) => (A.includes(n) ? A[A.indexOf(n) + 1] : d);
const stance = A[0] || 'line', seeds = Number(/^\d+$/.test(A[1] || '') ? A[1] : 3), withN = Number(opt('--with', 0));
const { Battle, armedShip } = await import(opt('--sim') ? pathToFileURL(opt('--sim')).href : '../src/sim/battle.js');

/** A generated battleship / titan with its guns made armour and one summoning unit in its armour. */
export function horrorShip(unit, stance) {
  for (const cls of ['battleship', 'titan']) for (let sd = 1; sd < 80; sd++) {
    const d = makeDesign(cls, sd), hx = d.hub % d.w, hy = (d.hub / d.w) | 0, base = d.cells.map((t) => (isWeapon(t) || t === BT.SHIELD ? BT.ARMOR : t));
    for (let y = 1; y + 21 <= d.h; y++) for (let x = 1; x + 21 <= d.w; x++) {
      if (hx >= x - 1 && hx <= x + 20 && hy >= y - 1 && hy <= y + 20) continue;
      let fine = true; const c = base.slice();
      for (let j = 0; j < 20 && fine; j++) for (let i = 0; i < 20; i++) { const k = (y + j) * d.w + x + i; if (![BT.ARMOR, BT.HEAVY, BT.FRAME].includes(c[k])) { fine = false; break; } c[k] = unit; }
      if (!fine) continue;
      const out = { ...d, name: 'Horror carrier', stance, cells: c }, a = analyzeDesign(out);
      if (a.ok && !a.weapons.length && a.maxSpeed > 5) return out;
    }
  }
  throw new Error('no hull takes the unit');
}
for (const [name, unit] of [['Aurora', BT.ANGEL], ['Inferno', BT.DRAGON], ['Umbra', BT.WITCH]]) {
  const h = horrorShip(unit, stance), foe = makeDesign('cruiser', 5), pal = makeDesign('cruiser', 9), n = 8;
  const m = Math.max(1, Math.round((designCost(h) * n * 0.8) / designCost(foe)) + withN);
  for (let seed = 1; seed <= seeds; seed++) {
    const scen = makeVersusScenario([[{ design: h, count: n }, ...(withN ? [{ design: pal, count: withN }] : [])], [{ design: foe, count: m }]], seed);
    const b = new Battle({ ...scen, seed, maxTime: 900 }), di = scen.designs.findIndex((d) => d.name === 'Horror carrier');
    const mine = scen.ships.map((s, i) => [s, i]).filter(([s]) => s.design === di).map(([, i]) => i), gaps = [];
    while (!b.done) { b.step();
      if (b.tick % 50 === 0 && b.tick > 100) for (const i of mine) { const e = b.byId[i]; if (e.dead) continue; let q = Infinity; for (const o of b.ents) if (o.kind === 0 && o.team === 1 && !o.dead) q = Math.min(q, Math.hypot(o.x - e.x, o.y - e.y)); if (q < Infinity) gaps.push(q); } }
    gaps.sort((x, y) => x - y); const q = (f) => Math.round(gaps[(gaps.length * f) | 0] ?? 0);
    const whole = mine.filter((i) => !b.byId[i].dead).length, count = mine.filter((i) => !b.byId[i].dead && armedShip(b.byId[i])).length;
    console.log(`${name} ${stance} seed ${seed}: ${n}${withN ? `+${withN}` : ''} v ${m} cruisers, ${Math.round(b.tick / 10)} s, nearest enemy ${q(0.1)} / ${q(0.5)} / ${q(0.9)} (10/50/90%), carriers intact ${whole}, counted as survivors ${count}, alive ${b.teamAlive.slice(0, 2).join(' v ')}, routed ${Array.from(b.routedTeams).slice(0, 2)}`);
    if (seed === 1 && unit === BT.DRAGON && opt('--out')) { const r = b.toReplay(); writeFileSync(opt('--out'), packReplay(r.meta, r.cols)); }
  }
}
