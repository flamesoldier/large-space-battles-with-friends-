// How long thrusters last in a real battle (owner, 21 Dec 2026: "its looks like thrusters died too quickly here i want to
// buff their health"). Fights a replay page again (same designs and starting places, as tools/refight.mjs) and prints, every
// 20 s, the share of each side's thruster blocks and other blocks still alive on ships, and how many ships are stranded
// (every thruster gone, still in the fight). --thr / --mega / --giga / --tera set a block's health before the ×3
// (BLOCK_HP_MULT) to try other numbers without editing blocks.js.
//
//   node tools/thruster-life.mjs <replay page .html | packed replay> [--thr 60] [--mega 120] [--giga 360] [--tera 1080]
//        [--seed 1] [--time 900] [--out out.bin]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS, BLOCK_HP_MULT, isThruster } from '../src/shared/blocks.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const src = args[0];
for (const [k, t] of [['--thr', BT.THRUSTER], ['--mega', BT.MEGA], ['--giga', BT.GIGA], ['--tera', BT.TERA]]) {
  const v = flag(k, null);
  if (v !== null) BLOCKS[t].hp = Number(v) * BLOCK_HP_MULT;
}
console.log(`thruster hp (before ×${BLOCK_HP_MULT}): ${[BT.THRUSTER, BT.MEGA, BT.GIGA, BT.TERA].map((t) => BLOCKS[t].hp / BLOCK_HP_MULT).join(' / ')}`);

let bytes = readFileSync(src);
if (src.endsWith('.html')) {
  const s = bytes.toString('latin1'), tag = '<script id="lsb-replay" type="text/plain">', a = s.indexOf(tag);
  if (a < 0) throw new Error('no replay in this page');
  bytes = gunzipSync(Buffer.from(s.slice(a + tag.length, s.indexOf('</script>', a)), 'base64'));
}
const { meta, cols } = unpackReplay(bytes);
const designs = meta.designs.map((d) => ({ ...d, cells: Uint8Array.from(d.cells) }));
const still = designs.map((d) => !d.cells.some((c) => c && isThruster(c)));
const ships = [];
for (let k = 0; k < meta.shipCount; k++) {
  const di = cols.shipDesign[k], sh = { design: di, team: cols.shipTeam[k], x: cols.shipX0[k] / meta.posQ, y: cols.shipY0[k] / meta.posQ, a: cols.shipA0[k] / meta.angQ };
  if (still[di]) sh.fixed = true;
  if (String(designs[di].name).startsWith("Admiral's flagship")) sh.flag = true;
  ships.push(sh);
}
const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: Number(flag('--time', 900)), teams: meta.teams || 2 });
const shipEnts = b.ents.filter((e) => e.kind === b.ents[0].kind && !e.fixed);
const T = meta.teams || 2, start = { thr: Array(T).fill(0), oth: Array(T).fill(0) };
for (const e of shipEnts) for (let i = 0; i < e.types.length; i++) if (e.types[i]) (isThruster(e.types[i]) ? start.thr : start.oth)[e.team]++;
const pct = (a, z) => (z ? (100 * a / z).toFixed(0) : '-').padStart(4) + '%';
const sample = () => {
  const thr = Array(T).fill(0), oth = Array(T).fill(0), stranded = Array(T).fill(0), alive = Array(T).fill(0);
  for (const e of shipEnts) {
    if (e.dead || e.retired || e.escaped) continue;
    alive[e.team]++;
    if (e.still) stranded[e.team]++;
    for (let i = 0; i < e.types.length; i++) if (e.types[i] && e.hp[i] > 0) (isThruster(e.types[i]) ? thr : oth)[e.team]++;
  }
  return { thr, oth, stranded, alive };
};
console.log('    t  ' + Array.from({ length: T }, (_, t) => `side ${t}: thrusters others  ships stranded`).join('   '));
const row = () => {
  const s = sample();
  console.log(String(b.tick / 10).padStart(5) + '  ' + Array.from({ length: T }, (_, t) =>
    `        ${pct(s.thr[t], start.thr[t])} ${pct(s.oth[t], start.oth[t])} ${String(s.alive[t]).padStart(6)} ${String(s.stranded[t]).padStart(8)}`).join('   '));
};
row();
while (b.step()) if (b.tick % 200 === 0) row();
row();
console.log(`${(b.tick / 10).toFixed(0)} s (${b.endReason}), survivors ${b.teamAlive.join(' : ')}`);
const out = flag('--out', null);
if (out) { const rep = b.toReplay(); if (meta.colors) rep.meta.colors = meta.colors; writeFileSync(out, packReplay(rep.meta, rep.cols)); console.log('replay →', out); }
