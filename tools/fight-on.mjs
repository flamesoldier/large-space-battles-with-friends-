// Ships that fight until they're destroyed, against the old disarm rule (owner, 26 Dec 2026): how long battles last, who wins, what survives.
//   node tools/fight-on.mjs [perSide=200] [seeds=3] [side 1's share of the ships=1,0.7] [--out prefix (seed 1, first share: one .bin a rule)]
import { writeFileSync } from 'node:fs';
import { Battle, FIGHT_ON, canShoot, armedShip } from '../src/sim/battle.js';
import { makeScenario } from '../src/shared/designs.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { BATTLE_MAX_TIME } from '../src/world/rules.js';
const A = process.argv.slice(2), oi = A.indexOf('--out'), out = oi < 0 ? null : A.splice(oi, 2)[1];
const per = +(A[0] || 200), seeds = +(A[1] || 3), shares = (A[2] || '1,0.7').split(',').map(Number);
const RULES = { old: false, new: true };
for (const share of shares) for (let seed = 1; seed <= seeds; seed++) {
  const s0 = makeScenario({ perSide: per, seed }); let k = 0;
  const ships = s0.ships.filter((s) => s.team === 0 || (k++ * share) % 1 < share);
  for (const [name, on] of Object.entries(RULES)) {
    FIGHT_ON.on = on;
    const b = new Battle({ designs: s0.designs, ships: ships.map((s) => ({ ...s })), seed, maxTime: BATTLE_MAX_TIME }), t0 = performance.now();
    b.run(); const ms = performance.now() - t0, kept = [0, 0], guns = [0, 0], n = [0, 0], nk = [0, 0];
    for (let i = 0; i < ships.length; i++) { const e = b.byId[i]; n[e.team]++; if (!e.dead && !e.hubDead && armedShip(e)) { kept[e.team] += e.worth; nk[e.team]++; if (canShoot(e)) guns[e.team] += e.worth; } }
    const pc = (x, t) => `${Math.round((100 * x[t]) / b.teamStartWorth[t])}%`, r = b.toReplay(), bin = packReplay(r.meta, r.cols);
    console.log(`${n.join(' v ')} seed ${seed} ${name.padEnd(8)} ${String(Math.round(b.tick / 10)).padStart(3)} s ${b.endReason.padEnd(9)} ran ${Array.from(b.routedTeams).slice(0, 2)}  kept ${pc(kept, 0)} / ${pc(kept, 1)} of value (${nk.join(' / ')} ships), with guns ${pc(guns, 0)} / ${pc(guns, 1)}, compute ${(ms / 1000).toFixed(1)} s, replay ${(bin.length / 1e6).toFixed(1)} MB`);
    if (out && seed === 1 && share === shares[0]) writeFileSync(`${out}-${name}.bin`, bin);
  }
}
