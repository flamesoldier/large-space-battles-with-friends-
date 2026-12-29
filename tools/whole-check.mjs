// Battles fought whole (src/sim/fleet.js), out of the owner's own balance download: real fleets on real worlds, from the battle log.
//   node tools/whole-check.mjs <download> --compare n     n past battles that fit battle.js, fought by both: who wins, what each side keeps, how long
//   node tools/whole-check.mjs <download> --id b49266 [--out x.bin]     one past battle, whole: time, memory, result
//   node tools/whole-check.mjs <download> --wings n [--per 20] [--lo 20 --hi 80]   n past battles fought ship by ship and in wings (wings.js) of about
//                                                         `per` ships: who wins, what each side keeps (lo, hi: million load)
//   node tools/whole-check.mjs <download> --all [--max seconds]     every past battle that was fought smaller
import { readFileSync, writeFileSync } from 'node:fs';
import { upgradeWorld } from '../src/world/world.js';
import { decodeDesign } from '../src/shared/shipStats.js';
import { Battle } from '../src/sim/battle.js';
import { battleFor } from '../src/sim/fight.js';
import { TUNE } from '../src/sim/fleet.js';
import { makeBattleScenario, readBattle, stampReplay, battleOptions, battleLoad } from '../src/world/battleSetup.js';
import { battleBalance } from '../src/world/balance.js';
import { packReplay } from '../src/shared/replayFormat.js';
const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
for (const kv of (flag('--tune', '') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); TUNE[k] = Number(v); }
const raw = JSON.parse(readFileSync(args[0], 'utf8'));
const made = new Map(), designOf = (id) => { let d = made.get(id); if (!d) made.set(id, (d = decodeDesign((raw.world.designs[id] || raw.designs[id]).data))); return d; };
const recs = raw.records.filter((r) => r.kind === 'battle' && r.groups.every((g) => raw.world.designs[g.design] || raw.designs[g.design]));
const COL = ['#4aa3ff', '#ff6b4a', '#7ddc6a', '#e0c04a', '#c07aff', '#4ad8c8'];
function scenario(r, maxLoad) {
  const groups = r.groups.map((g) => ({ team: g.team, side: g.side, owner: g.owner, design: g.design, n: g.n, color: COL[g.team % 6], ...(g.fixed ? { fixed: true } : {}) }));
  const teams = Math.max(...groups.map((g) => g.team)) + 1, camp = [], guest = []; let home = r.groups.find((g) => g.side === 1)?.team ?? 0, c = 1;
  for (let t = 0; t < teams; t++) { const side = r.groups.find((g) => g.team === t)?.side; if (t === home) camp[t] = 0; else { camp[t] = c; if (side === 1) guest.push(c); c++; } }
  const hostile = []; for (let a = 0; a < teams; a++) for (let b = a + 1; b < teams; b++) { const s = (t) => r.groups.find((g) => g.team === t)?.side; if (s(a) !== s(b)) hostile.push([a, b]); }
  const B = makeBattleScenario(groups, designOf, Number(r.id.slice(1)), { teams, campOf: camp, camps: c, guestCamps: guest, layout: null, maxLoad, campHostile: hostile.map(([a, b]) => [camp[a], camp[b]]) });
  return Object.assign(B, { maxTime: 900, hostile });
}
const worth = (id) => (raw.world.designs[id] || raw.designs[id]).worth;
function fight(B, wings = undefined) {
  const t0 = performance.now(), b = battleFor(B, { wings }); const t1 = performance.now(); b.run((x) => { if (args.includes('-v')) console.log(`   ${(x.tick / 10).toFixed(0)} s alive ${x.teamAlive.join(':')} horrors ${x.hN} squads ${x.Sq?.n} ${((performance.now() - t1) / 1000).toFixed(0)} s`); });
  const res = readBattle(b, B), side = [[0, 0], [0, 0]]; for (const g of res.groups) { side[g.side][0] += g.n * worth(g.design); side[g.side][1] += g.survived * worth(g.design); }
  return { b, res, keep: side.map(([a, k]) => (a ? k / a : 0)), setup: t1 - t0, ms: performance.now() - t0 };
}
const pc = (v) => `${Math.round(v * 100)}%`.padStart(4), line = (f) => `keeps ${f.keep.map(pc).join(' : ')} ${String(f.res.seconds).padStart(3)} s ${f.b.endReason.padEnd(9)} ${(f.ms / 1000).toFixed(1).padStart(6)} s of work`;
if (args.includes('--compare')) {
  const N = Number(flag('--compare', 10)), lo = Number(flag('--lo', 0.3)) * 1e6, hi = Number(flag('--hi', 3)) * 1e6;
  const L = recs.filter((r) => { const q = battleLoad(r.groups, designOf); const v = [0, 0]; for (const g of r.groups) v[g.side] += g.n * worth(g.design); return q > lo && q < hi && Math.min(...v) * 4 > Math.max(...v) && !r.groups.some((g) => g.owner === -1); });
  let same = 0, n = 0, err = 0; const pick = L.filter((_, i) => i % Math.max(1, Math.floor(L.length / N)) === 0).slice(0, N);
  for (const r of pick) {
    const v = [0, 0]; for (const g of r.groups) v[g.side] += g.n * worth(g.design);
    const real = [0, 0]; for (const g of r.groups) real[g.side] += g.survived * worth(g.design); real[0] /= v[0]; real[1] /= v[1];
    const w = fight(scenario(r, 1)), a = real[0] - real[1], b = w.keep[0] - w.keep[1]; n++; if (Math.sign(a) === Math.sign(b)) same++; err += Math.abs(a - b);
    console.log(`${r.id} ${String(r.groups.reduce((x, g) => x + g.n, 0)).padStart(5)} ships, value ${(v[0] / 1e6).toFixed(1)}M v ${(v[1] / 1e6).toFixed(1)}M | real keeps ${real.map(pc).join(' : ')} ${String(r.seconds).padStart(3)} s | whole ${line(w)}`);
  }
  console.log(`same winner ${same} of ${n}, average gap ${(100 * err / n).toFixed(0)} points (of 200)`);
} else if (args.includes('--wings')) {
  const N = Number(flag('--wings', 10)), per = Number(flag('--per', 20)), lo = Number(flag('--lo', 20)) * 1e6, hi = Number(flag('--hi', 80)) * 1e6, half = Number(flag('--half', -1));
  const L = recs.filter((r) => { const q = battleLoad(r.groups, designOf), v = [0, 0]; for (const g of r.groups) v[g.side] += g.n * worth(g.design); return q > lo && q < hi && Math.min(...v) * 4 > Math.max(...v) && r.groups.reduce((x, g) => x + g.n, 0) > 3000 && !r.groups.some((g) => g.owner === -1); });
  let same = 0, n = 0, err = 0, tilt = 0;
  for (const r of L.filter((_, i) => i % Math.max(1, Math.floor(L.length / N)) === 0).slice(0, N).filter((_, i) => half < 0 || i % 2 === half)) {
    if (flag("--id", "") && r.id !== flag("--id", "")) continue; const B = scenario(r, 1); B.seed += Number(flag("--seed", 0)); const ships = r.groups.reduce((x, g) => x + g.n, 0), a = fight(B, false), w = fight(B, { from: 0, units: ships / per }), da = a.keep[0] - a.keep[1], db = w.keep[0] - w.keep[1], small = (k) => { const q = r.groups.filter((g) => g.side === k); return q.reduce((x, g) => x + g.n * worth(g.design), 0) / q.reduce((x, g) => x + g.n, 0); };
    n++; if (Math.sign(da) === Math.sign(db)) same++; err += Math.abs(da - db); tilt += (db - da) * (small(0) < small(1) ? 1 : -1);
    console.log(`${r.id} ${String(ships).padStart(6)} ships | one by one ${line(a)} | ${w.b.n} units ${line(w)}`);
  }
  console.log(`same winner ${same} of ${n}, average gap ${(100 * err / n).toFixed(0)} points (of 200), leaning to the side of smaller ships by ${(100 * tilt / n).toFixed(0)}`);
} else {
  const want = args.includes('--all') ? recs.filter((r) => battleLoad(r.groups, designOf) > 20e6) : recs.filter((r) => r.id === flag('--id', ''));
  for (const r of want) {
    const B = scenario(r, args.includes('--force') ? 1 : 20e6), w = fight(B);
    const bal = battleBalance(w.b, B); const rep = w.b.toReplay(); stampReplay(rep, B); const bytes = packReplay(rep.meta, rep.cols);
    console.log(`${r.id} ${r.groups.reduce((x, g) => x + g.n, 0)} ships ${(battleLoad(r.groups, designOf) / 1e6).toFixed(0)}M load | was ${r.seconds} s | ${line(w)} | set up ${(w.setup / 1000).toFixed(1)} s, replay ${(bytes.length / 1e6).toFixed(0)} MB (TE ${rep.meta.trackEvery}, worn ${rep.cols.sdT.length}, shots ${rep.cols.shotT0.length}, beams ${rep.cols.lasT.length}), ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB, horrors ${w.b.hSpawned}/${w.b.hN}`);
    if (args.includes('--prof')) console.log(JSON.stringify(bal.weapons));
    if (flag('--out', null)) writeFileSync(flag('--out'), bytes);
  }
}
