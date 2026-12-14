// Fight a saved battle again from its replay: the same designs and the same ships in the same starting places, with
// another movement or other stances (owner, 14 Dec 2026: "this is a real battle from one of my games that had very low
// levels of mixing. you can change the stances of the ships around. try it with your new movement changes B switched on").
// A replay keeps every design and where every ship started, but not which ships were defences (taken here as: no
// thrusters), admirals' bonuses (left out) or the battle's seed, so the old movement is fought again too as the baseline.
//
//   node tools/refight.mjs <replay page .html | packed replay> out.bin [--old] [--hold] [--stance "paladin=line,machine gun=flank"]
//        [--seed 1] [--time 900] [--list]
//   --stance: design name (any part of it, any case) = charge | flank | raid | line | standoff | skirmish
//   then: node tools/replay-page.mjs --file out.bin page.html "Title"
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle, MELEE, STANCES } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS } from '../src/shared/blocks.js';
import { measure } from './melee.mjs';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [src, out] = args;
MELEE.on = !args.includes('--old'); MELEE.line = !args.includes('--hold'); MELEE.team = -1; MELEE.lineTeam = -1;

let bytes = readFileSync(src);
if (src.endsWith('.html')) { // the game's replay page: the gzipped replay sits in <script id="lsb-replay">
  const s = bytes.toString('latin1'), tag = '<script id="lsb-replay" type="text/plain">', a = s.indexOf(tag);
  if (a < 0) throw new Error('no replay in this page');
  bytes = gunzipSync(Buffer.from(s.slice(a + tag.length, s.indexOf('</script>', a)), 'base64'));
}
const { meta, cols } = unpackReplay(bytes);
const swaps = (flag('--stance', '') || '').split(',').filter(Boolean).map((kv) => kv.split('=').map((x) => x.trim()));
for (const [, st] of swaps) if (!STANCES[st]) throw new Error(`no stance ${st}`);
const designs = meta.designs.map((d) => {
  const sw = swaps.find(([name]) => String(d.name).toLowerCase().includes(name.toLowerCase()));
  return { ...d, cells: Uint8Array.from(d.cells), stance: sw ? sw[1] : d.stance };
});
const still = designs.map((d) => !d.cells.some((c) => c && (c === BT.THRUSTER || BLOCKS[c]?.thrust > 0)));
const ships = [], count = new Map();
for (let k = 0; k < meta.shipCount; k++) {
  const di = cols.shipDesign[k], sh = { design: di, team: cols.shipTeam[k], x: cols.shipX0[k] / meta.posQ, y: cols.shipY0[k] / meta.posQ, a: cols.shipA0[k] / meta.angQ };
  if (still[di]) sh.fixed = true;
  if (String(designs[di].name).startsWith("Admiral's flagship")) sh.flag = true;
  ships.push(sh);
  const key = `${sh.team}|${di}`; count.set(key, (count.get(key) || 0) + 1);
}
console.log(`${meta.shipCount} ships, fought ${(meta.ticks / 10).toFixed(0)} s, survivors ${meta.survivors.join(' : ')}`);
for (const [key, n] of [...count].sort((p, q) => p[0].split('|')[0] - q[0].split('|')[0] || q[1] - p[1])) {
  const [t, di] = key.split('|'), d = designs[di];
  console.log(`  side ${t} ×${String(n).padStart(5)}  ${String(d.name).padEnd(30)} ${STANCES[d.stance]?.label || d.stance}${d.stance !== meta.designs[di].stance ? ` (was ${STANCES[meta.designs[di].stance]?.label})` : ''}${still[di] ? ' (defence)' : ''}`);
}
if (args.includes('--list')) process.exit(0);

const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: Number(flag('--time', 900)), teams: meta.teams || 2 });
const t0 = performance.now();
let sm = 0, si = 0, sp = 0, n = 0;
console.log('    t   mix    in  past   gap speed  armed');
while (b.step()) {
  if (b.tick % 200) continue;
  const m = measure(b, null, 500);
  if (!m) continue;
  console.log(`${String(b.tick / 10).padStart(5)} ${m.mix.toFixed(2).padStart(5)} ${m.in.toFixed(2).padStart(5)} ${m.past.toFixed(2).padStart(5)} ${m.gap.toFixed(0).padStart(5)} ${m.speed.toFixed(2).padStart(5)}  ${m.alive.join(':')}   (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  if (b.tick >= 600) { sm += m.mix; si += m.in; sp += m.past; n++; }
}
console.log(`mean from 60 s: mix ${(sm / (n || 1)).toFixed(2)}  in ${(si / (n || 1)).toFixed(2)}  past ${(sp / (n || 1)).toFixed(2)};  ${(b.tick / 10).toFixed(0)} s battle (${b.endReason}), survivors ${b.teamAlive.join(' : ')}, value still armed ${[0, 1].map((t) => (100 * b.armedWorth[t] / b.teamStartWorth[t]).toFixed(0) + '%').join(' : ')}, ${((performance.now() - t0) / 1000).toFixed(0)} s compute`);
if (out) { const rep = b.toReplay(); if (meta.colors) rep.meta.colors = meta.colors; writeFileSync(out, packReplay(rep.meta, rep.cols)); console.log('replay →', out); }
