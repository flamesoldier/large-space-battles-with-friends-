// Two fleets, each led by an admiral in the ready-made ship, fought twice from the same start: the first side's admiral on Front line
// and Auto, then on the stance and start position given (18 Dec 2026). Goes through makeBattleScenario like a real battle.
//   node tools/admiral-stance-demo.mjs outPrefix [stance=standoff] [place=back] [level=4] [ships=60] [seed=5]
//   then: node tools/replay-page.mjs --file <prefix>-after.bin page.html "Title"
import { writeFileSync } from 'node:fs';
import { Battle } from '../src/sim/battle.js';
import { makeBattleScenario } from '../src/world/battleSetup.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeFlagship } from '../src/shared/flagship.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { BATTLE_MAX_TIME } from '../src/world/rules.js';
const [prefix, stance = 'standoff', place = 'back', level = 4, ships = 60, seed = 5] = process.argv.slice(2);
const D = { flag: makeFlagship(Number(level)), fr: { ...makeDesign('frigate', 4), name: 'Frigate' }, de: { ...makeDesign('destroyer', 4), name: 'Destroyer' }, cr: { ...makeDesign('cruiser', 2), name: 'Cruiser' } };
for (const [name, own] of [['before', {}], ['after', { stance, place }]]) {
  const groups = [0, 1].flatMap((side) => [{ side, owner: side, design: 'fr', n: Math.round(ships * 0.5) }, { side, owner: side, design: 'de', n: Math.round(ships * 0.35) }, { side, owner: side, design: 'cr', n: Math.round(ships * 0.15) },
    { side, owner: side, design: 'flag', n: 1, flag: `a${side}`, ...(side === 0 ? own : {}) }]);
  const S = makeBattleScenario(groups, (id) => D[id], Number(seed));
  const b = new Battle({ designs: S.designs, ships: S.ships, seed: S.seed, maxTime: BATTLE_MAX_TIME });
  const k = S.groups.find((g) => g.flag === 'a0').start, e0 = b.ents[k], foes = S.ships.map((s, i) => (s.team === 1 ? i : -1)).filter((i) => i >= 0);
  const mid = [0, 1].map((t) => { const l = S.ships.filter((s) => s.team === t); return l.reduce((a, s) => a + s.x, 0) / l.length; });
  const all = b.ents.slice(), gap = []; let gone = null;
  const step = b.step.bind(b);
  b.step = (...a) => { const r = step(...a); if (b.tick % 10 === 0 && b.tick <= 900 && gone === null) { if (!b.ents.includes(e0) || e0.dead) gone = b.tick / 10; else { let m = 1e9; for (const i of foes) { const f = all[i]; if (!f.dead && f.alive > 0) m = Math.min(m, Math.hypot(f.x - e0.x, f.y - e0.y)); } if (m < 1e9) gap.push(m); } } return r; };
  const x0 = e0.x; b.run();
  const rep = b.toReplay(); writeFileSync(`${prefix}-${name}.bin`, packReplay(rep.meta, rep.cols));
  gap.sort((p, q) => p - q);
  console.log(`${name}: ${S.designs.map((d) => `${d.name}=${d.stance}/${d.place || 'auto'}`).join(', ')}; starts ${(Math.abs(x0 - mid[0])).toFixed(0)} from its fleet's middle; ${(b.tick / 10).toFixed(0)} s (${b.endReason}); nearest enemy in the first 90 s: median ${gap[gap.length >> 1]?.toFixed(0)}; gone by 90 s: ${gone ?? 'no'}; survivors ${rep.meta.survivors}`);
}
