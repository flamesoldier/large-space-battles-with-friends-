// What the horrors really did in a battle, and what fewer burst projectiles would change (owner, 23 Dec 2026, Pyrorvex III: "horrors
// overperformed a simple nerf to projectile count should work but how much?"). Fights a replay page again (same designs, ships and
// starting places as tools/refight.mjs; admirals' bonuses and the seed are not in a replay) with the pod and death burst counts given,
// and adds up, for each side's ships, the credits of blocks destroyed by: a pod's burst, a dead horror's burst, horrors' bolts, and
// every other weapon (whoever struck the last blow; a unit that
// goes up whole counts for whatever broke it). Defence blocks count at full price here: it is about what was shot off.
//
//   node tools/horror-share.mjs <replay page .html | packed replay> podCount deathCount [seed=1] [out.bin] [seconds=900]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS, HORROR_POD, HORROR_DEATH } from '../src/shared/blocks.js';

const [src, pod, death, seed = 1, out = '', secs = 900] = process.argv.slice(2);
HORROR_POD.count = Number(pod); HORROR_DEATH.count = Number(death);
HORROR_DEATH.damage = HORROR_POD.damage + 0.01; // only to tell the two bursts apart below
let bytes = readFileSync(src);
if (src.endsWith('.html')) {
  const s = bytes.toString('latin1'), tag = '<script id="lsb-replay" type="text/plain">', a = s.indexOf(tag);
  bytes = gunzipSync(Buffer.from(s.slice(a + tag.length, s.indexOf('</script>', a)), 'base64'));
}
const { meta, cols } = unpackReplay(bytes);
const designs = meta.designs.map((d) => ({ ...d, cells: Uint8Array.from(d.cells) }));
const still = designs.map((d) => !d.cells.some((c) => c && (c === BT.THRUSTER || BLOCKS[c]?.thrust > 0)));
const ships = [];
for (let k = 0; k < meta.shipCount; k++) {
  const di = cols.shipDesign[k], sh = { design: di, team: cols.shipTeam[k], x: cols.shipX0[k] / meta.posQ, y: cols.shipY0[k] / meta.posQ, a: cols.shipA0[k] / meta.angQ };
  if (still[di]) sh.fixed = true;
  ships.push(sh);
}
const sides = new Set(ships.map((s) => s.team)).size, colors = meta.colors;
const NAME = Object.fromEntries(Object.entries(BT).map(([k, v]) => [v, k]));
const lost = Array.from({ length: sides }, () => ({})), hurt = Array.from({ length: sides }, () => ({}));
let burst = '', unit = '';
const POPS = new Set([BT.FLAK, BT.SHIELD, BT.RIFT, BT.HORROR, BT.ANGEL, BT.DRAGON, BT.WITCH]), trigger = new Map(); // ship id: what last broke a block of one of its units that go up whole
class B extends Battle {
  killCells(e, cells) { // a unit goes up whole: counted for whatever broke it
    unit = trigger.get(e.id) || 'other'; super.killCells(e, cells); unit = '';
  }
  blast(x, y, r, peak, ...rest) {
    burst = this.voidDmg ? (peak === HORROR_POD.damage ? 'pod burst' : 'death burst') : '';
    super.blast(x, y, r, peak, ...rest);
    burst = '';
  }
  damageCell(e, i, dmg, m = 1) {
    const was = e.hp[i];
    super.damageCell(e, i, dmg, m);
    if (e.id >= this.shipCount || was <= 0 || e.hp[i] === was) return;
    const by = unit || burst || (this.dmgBy < 0 ? 'chain explosions' : this.dmgW === BT.HORROR ? 'horror bolts' : NAME[this.dmgW]);
    hurt[e.team][by] = (hurt[e.team][by] || 0) + was - Math.max(0, e.hp[i]);
    if (!unit && e.hp[i] <= 0 && POPS.has(e.types[i])) trigger.set(e.id, by);
    if (e.hp[i] <= 0) lost[e.team][by] = (lost[e.team][by] || 0) + BLOCKS[e.types[i]].cost;
  }
}
const b = new B({ designs, ships, seed: Number(seed), maxTime: Number(secs), teams: sides });
const t0 = performance.now(), tag = `pod ${pod} / death ${death} / seed ${seed}`;
while (b.step()) if (b.tick % 500 === 0) console.log(`${tag}: ${b.tick / 10} s, armed ${b.armed.map((l) => l.length).join(':')}, horrors ${b.hN} of ${b.hSpawned} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
console.log(`\n${tag}: ${b.tick / 10} s (${b.endReason}), survivors ${b.teamAlive.join(':')}, ${b.hSpawned} horrors, start worth ${b.teamStartWorth.map((v) => (v / 1e6).toFixed(2) + 'M').join(' : ')}, still armed ${b.armedWorth.map((v) => (v / 1e6).toFixed(2) + 'M').join(' : ')}`);
for (let t = 0; t < sides; t++) {
  const sum = Object.values(lost[t]).reduce((a, v) => a + v, 0);
  console.log(` side ${t} lost ${(sum / 1e6).toFixed(2)}M cr of blocks`);
  for (const [k, v] of Object.entries(lost[t]).sort((p, q) => q[1] - p[1])) console.log(`   ${k.padEnd(22)} ${(v / 1000).toFixed(0).padStart(7)}k  ${(100 * v / sum).toFixed(1).padStart(5)}%   ${(hurt[t][k] / 1e6).toFixed(1).padStart(6)}M hp`);
}
// What each side paid for each weapon (full block price) against what that weapon destroyed of the other side's ships.
const paid = Array.from({ length: sides }, () => ({}));
for (const s of ships) for (const t of designs[s.design].cells) if (t) paid[s.team][NAME[t]] = (paid[s.team][NAME[t]] || 0) + BLOCKS[t].cost;
for (let t = 0; t < sides; t++) console.log(` side ${t} paid (k cr): ${Object.entries(paid[t]).sort((p, q) => q[1] - p[1]).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(', ')}`);
if (out) { const rep = b.toReplay(); if (colors) rep.meta.colors = colors; writeFileSync(out, packReplay(rep.meta, rep.cols)); console.log('replay →', out); }
