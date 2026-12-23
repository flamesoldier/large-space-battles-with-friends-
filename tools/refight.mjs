// Fight a saved battle again from its replay: the same designs and the same ships in the same starting places, with
// another movement or other stances (owner, 14 Dec 2026: "this is a real battle from one of my games that had very low
// levels of mixing. you can change the stances of the ships around. try it with your new movement changes B switched on").
// A replay keeps every design and where every ship started, but not which ships were defences (taken here as: no
// thrusters), admirals' bonuses (left out) or the battle's seed, so the old movement is fought again too as the baseline.
//
//   node tools/refight.mjs <replay page .html | packed replay> out.bin [--old] [--hold] [--stance "paladin=line,machine gun=flank"]
//        [--seed 1] [--time 900] [--list] [--horrors angel|dragon|witch --hside 0 --hcount 20]
//   --horrors (owner, 14 Dec 2026: "make 20 ships that sit at the back with a horror block covered in 2 layers of armour and see how much
//   they change the battle result"): adds hcount still ships (a hub and a 20×20 summoning unit inside two layers of armour, no thrusters,
//   no guns) in a row behind side hside's rearmost ships. Nothing else changes.
//   --merchants 0 (23 Dec 2026, Hesisvex IV): that side's ships are merchant ships under attack by pirates (the unarmed ones run and
//   jump away, the side never routs); a replay doesn't keep this. Prints how the merchants ended.
//   --stance: design name (any part of it, any case) = charge | flank | raid | line | standoff | skirmish
//   then: node tools/replay-page.mjs --file out.bin page.html "Title"
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle, MELEE, STANCES, armedShip } from '../src/sim/battle.js';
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
const merch = Number(flag('--merchants', -1));
const ships = [], count = new Map();
for (let k = 0; k < meta.shipCount; k++) {
  const di = cols.shipDesign[k], sh = { design: di, team: cols.shipTeam[k], x: cols.shipX0[k] / meta.posQ, y: cols.shipY0[k] / meta.posQ, a: cols.shipA0[k] / meta.angQ };
  if (still[di]) sh.fixed = true;
  if (String(designs[di].name).startsWith("Admiral's flagship")) sh.flag = true;
  if (merch === sh.team) sh.cargo = true;
  ships.push(sh);
  const key = `${sh.team}|${di}`; count.set(key, (count.get(key) || 0) + 1);
}
console.log(`${meta.shipCount} ships, fought ${(meta.ticks / 10).toFixed(0)} s, survivors ${meta.survivors.join(' : ')}`);
for (const [key, n] of [...count].sort((p, q) => p[0].split('|')[0] - q[0].split('|')[0] || q[1] - p[1])) {
  const [t, di] = key.split('|'), d = designs[di];
  console.log(`  side ${t} ×${String(n).padStart(5)}  ${String(d.name).padEnd(30)} ${STANCES[d.stance]?.label || d.stance}${d.stance !== meta.designs[di].stance ? ` (was ${STANCES[meta.designs[di].stance]?.label})` : ''}${still[di] ? ' (defence)' : ''}`);
}
const hz = flag('--horrors', null);
if (hz) {
  const U = { angel: BT.ANGEL, dragon: BT.DRAGON, witch: BT.WITCH }[hz];
  if (!U) throw new Error('--horrors angel | dragon | witch');
  const side = Number(flag('--hside', 0)), n = Number(flag('--hcount', 20)), W = 24, H = 24, cells = new Uint8Array(W * H).fill(BT.ARMOR);
  for (let y = 2; y < 22; y++) for (let x = 2; x < 22; x++) cells[y * W + x] = U;
  const hub = 0; cells[hub] = BT.HUB; // a corner of the outer layer
  designs.push({ name: `${hz} carrier`, cls: 'cruiser', stance: 'standoff', w: W, h: H, hub, cells });
  const di = designs.length - 1, mine = ships.filter((s) => s.team === side), foe = ships.filter((s) => s.team !== side);
  const c = (l) => l.reduce((a, s) => [a[0] + s.x / l.length, a[1] + s.y / l.length], [0, 0]), [mx, my] = c(mine), [fx, fy] = c(foe);
  const L = Math.hypot(fx - mx, fy - my), ux = (fx - mx) / L, uy = (fy - my) / L; // towards the enemy
  let back = Infinity, lo = Infinity, hi = -Infinity;
  for (const s of mine) { const f = (s.x - mx) * ux + (s.y - my) * uy, a = -(s.x - mx) * uy + (s.y - my) * ux; back = Math.min(back, f); lo = Math.min(lo, a); hi = Math.max(hi, a); }
  const gap = Math.max(40, (hi - lo) / n);
  for (let k = 0; k < n; k++) {
    const a = (k - (n - 1) / 2) * gap, f = back - 60;
    ships.push({ design: di, team: side, x: mx + ux * f - uy * a, y: my + uy * f + ux * a, a: Math.atan2(uy, ux), fixed: true });
  }
  console.log(`+${n} ${hz} carriers on side ${side}, ${-back + 60 | 0} blocks behind its middle, ${gap | 0} apart`);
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
console.log(`mean from 60 s: mix ${(sm / (n || 1)).toFixed(2)}  in ${(si / (n || 1)).toFixed(2)}  past ${(sp / (n || 1)).toFixed(2)};  ${(b.tick / 10).toFixed(0)} s battle (${b.endReason}), survivors ${b.teamAlive.join(' : ')}, value still armed ${[0, 1].map((t) => (100 * b.armedWorth[t] / b.teamStartWorth[t]).toFixed(0) + '%').join(' : ')} (${[0, 1].map((t) => Math.round(b.armedWorth[t] / 1000) + 'k of ' + Math.round(b.teamStartWorth[t] / 1000) + 'k').join(' : ')}), ${((performance.now() - t0) / 1000).toFixed(0)} s compute`);
if (merch >= 0) { let dead = 0, esc = 0, run = 0, arm = 0;
  for (let k = 0; k < ships.length; k++) if (ships[k].team === merch) { const e = b.byId[k]; if (e.escaped) esc++; else if (e.dead) dead++; else if (armedShip(e)) arm++; else run++; }
  console.log(`merchants (side ${merch}): ${dead} destroyed, ${esc} jumped away, ${run} unarmed still running, ${arm} armed still there (any armed left = the merchants keep the cargo)`); }
if (hz) { const U = { angel: BT.ANGEL, dragon: BT.DRAGON, witch: BT.WITCH }[hz], side = Number(flag('--hside', 0)), N = 24; // W_TYPES
  const sp = { angel: b.aSpawned, dragon: b.dSpawned, witch: b.wSpawned }[hz], left = { angel: b.aN, dragon: b.dN, witch: b.wN }[hz];
  console.log(`${hz}: ${Math.round(b.wStat[(side * N + U) * 3] / 1000)}k damage to enemy ships, ${Math.round(b.wStat[(side * N + U) * 3 + 1] / 1000)}k to fighters/horrors; ${sp} summoned, ${left} still there at the end`); }
if (out) { const rep = b.toReplay(); if (meta.colors) rep.meta.colors = meta.colors; writeFileSync(out, packReplay(rep.meta, rep.cols)); console.log('replay →', out); }
