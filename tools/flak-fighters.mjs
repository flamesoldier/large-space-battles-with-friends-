// Flak and fighters round big hulls (28 Dec 2026, Alex's ideas: area effects, a frontier of outer blocks, flow fields).
// Fights three set pieces, times them, prints a mark of the end state (a speed-only change must print the same) and how fighters flew:
//   overlap: share of fighters within 2 blocks of a friend; in hull: share whose middle is on a live block of any ship or wreck.
//   node tools/flak-fighters.mjs [flak|carriers|both] [--time 60] [--seed 1] [--save out.bin] [--size 3 (times as many ships)] [--no-spread] [--parts] [--fly]
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as SIM from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario } from '../src/designer/testBattle.js';
import { BT } from '../src/shared/blocks.js';
import { packReplay } from '../src/shared/replayFormat.js';
const { Battle } = SIM;
const argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const mode = argv[0] || 'both', T = Number(flag('--time', 60)), seed = Number(flag('--seed', 1));
process.argv = process.argv.slice(0, 2);
const { gunship } = await import('./weapon-roles.mjs');
if (argv.includes('--no-spread') && SIM.FIGHTER_SPREAD) SIM.FIGHTER_SPREAD.on = false;
const flak = gunship([[BT.FLAK, 18000]], { W: 170, H: 80, stance: 'standoff', name: 'Flak ship' });
const carrier = gunship([[BT.BAY, 4500], [BT.CANNON, 1200]], { W: 120, H: 60, stance: 'standoff', name: 'Carrier' });
const big = makeDesign('leviathan', 5), titan = makeDesign('titan', 6), small = makeDesign('frigate', 7);
const L = { flak: [[[flak, 30]], [[big, 6], [titan, 20], [small, 60]]], carriers: [[[carrier, 60], [titan, 6]], [[carrier, 60], [titan, 6]]], both: [[[flak, 15], [carrier, 50], [big, 2]], [[flak, 15], [carrier, 50], [big, 2]]] }[mode];
const scen = makeVersusScenario(L.map((s) => s.map(([design, count]) => ({ design, count: Math.round(count * Number(flag('--size', 1))) }))), seed);
const b = new Battle({ ...scen, seed, maxTime: 900 });
let near = 0, inn = 0, own = 0, seen = 0, bursts = 0, bMs = 0;
if (argv.includes('--parts')) { const f = b.flakBurst; b.flakBurst = function (...a) { const t = performance.now(); f.apply(this, a); bMs += performance.now() - t; bursts++; }; }
let ms = 0;
while (b.tick < T * 10) {
  const t = performance.now(), go = b.step(); ms += performance.now() - t;
  if (!go) break;
  if (b.tick % 10 || !argv.includes('--fly')) continue;
  const F = b.Fi, at = new Map();
  for (let i = 0; i < F.n; i++) { const k = `${F.team[i]},${Math.floor(F.x[i] / 2)},${Math.floor(F.y[i] / 2)}`; if (F.rt[i] < 0) (at.get(k) || at.set(k, []).get(k)).push(i); }
  for (let i = 0; i < F.n; i++) {
    if (F.rt[i] >= 0 || F.hp[i] <= 0) continue;
    seen++;
    if (b.blockAt(F.x[i], F.y[i])) inn++;
    const cx = Math.floor(F.x[i] / 2), cy = Math.floor(F.y[i] / 2);
    let hit = false;
    for (let y = -1; y <= 1 && !hit; y++) for (let x = -1; x <= 1 && !hit; x++) for (const j of at.get(`${F.team[i]},${cx + x},${cy + y}`) || []) if (j !== i && Math.hypot(F.x[j] - F.x[i], F.y[j] - F.y[i]) < 2) { hit = true; break; }
    if (hit) near++;
  }
}
const H = createHash('sha1');
for (const e of b.byId) if (e && !e.dead) { H.update(new Float64Array([e.x, e.y, e.a ?? 0])); H.update(new Uint8Array(e.hp.buffer, e.hp.byteOffset, e.hp.byteLength)); }
H.update(new Float64Array(b.Fi.x.subarray(0, b.Fi.n)));
console.log(`${mode}: ${(b.tick / 10).toFixed(0)} s in ${(ms / 1000).toFixed(2)} s (${(ms / b.tick).toFixed(1)} ms a tick), alive ${b.teamAlive.join(' v ')}, fighters ${b.Fi.n}, mark ${H.digest('hex').slice(0, 16)}`);
if (bursts) console.log(`  flak: ${bursts} bursts, ${(bMs / 1000).toFixed(2)} s = ${(100 * bMs / ms).toFixed(0)}% of the time, ${(1000 * bMs / bursts).toFixed(0)} us each`);
if (seen) console.log(`  fighters: overlap ${(100 * near / seen).toFixed(1)}%, in hull ${(100 * inn / seen).toFixed(2)}% (${seen} looks)`);
if (flag('--save')) { const r = b.toReplay(); writeFileSync(flag('--save'), Buffer.from(packReplay(r.meta, r.cols))); }
