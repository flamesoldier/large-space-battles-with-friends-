// Where cannon shells and flak bursts really go (owner, 22 Dec 2026: "cannons seem to be shooting way too far in front of a ship;
// flak cannons were targeting a spot in front of the aegis shooting at nothing"). Re-fights a replay page (as tools/refight.mjs)
// for --time s and reports:
//   cannons: for every shell, its closest pass to the ship it was aimed at (blocks off the hull, centre distance − radius) and
//     how far in front of (+) or behind (−) that ship it was then, along the ship's motion; hits on anything.
//   flak: bursts by target kind (fortress = a defence, ship), how many enemy blocks each damaged, how many hurt nothing.
//   node tools/aim-audit.mjs <replay page .html> [--time 120] [--seed 1] [--maxlead s (cannon lead cap to try)]
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle, MELEE } from '../src/sim/battle.js';
import { unpackReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS, WEAPON } from '../src/shared/blocks.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
MELEE.on = true; MELEE.line = true; MELEE.team = -1; MELEE.lineTeam = -1;
const s = readFileSync(args[0]).toString('latin1'), tag = '<script id="lsb-replay" type="text/plain">', a = s.indexOf(tag);
const { meta, cols } = unpackReplay(gunzipSync(Buffer.from(s.slice(a + tag.length, s.indexOf('</script>', a)), 'base64')));
const designs = meta.designs.map((d) => ({ ...d, cells: Uint8Array.from(d.cells) }));
const still = designs.map((d) => !d.cells.some((c) => c && (c === BT.THRUSTER || BLOCKS[c]?.thrust > 0)));
const ships = [];
for (let k = 0; k < meta.shipCount; k++) {
  const di = cols.shipDesign[k], sh = { design: di, team: cols.shipTeam[k], x: cols.shipX0[k] / meta.posQ, y: cols.shipY0[k] / meta.posQ, a: cols.shipA0[k] / meta.angQ };
  if (still[di]) sh.fixed = true;
  if (String(designs[di].name).startsWith("Admiral's flagship")) sh.flag = true;
  ships.push(sh);
}
const T = Number(flag('--time', 120));
if (flag('--maxlead', null) !== null) WEAPON[BT.CANNON].maxLead = Number(flag('--maxlead')); // try another lead cap
const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: 900, teams: meta.teams || 2 });

// Cannons: follow every shell (by its replay record) while it flies.
const shells = new Map(); // rec -> { tg, miss, ahead, fixed }
const addP = b.addProjectile.bind(b);
b.addProjectile = function (kind, wtype, x, y, vx, vy, life, owner, team, target, ...r) {
  addP(kind, wtype, x, y, vx, vy, life, owner, team, target, ...r);
  if (wtype === BT.CANNON && target >= 0) { const tg = this.byId[target]; shells.set(r[2], { tg, miss: Infinity, ahead: 0, fixed: !!tg.fixed, sp: Math.hypot(tg.vx, tg.vy), d0: Math.hypot(tg.x - x, tg.y - y) }); }
};
// Flak: blocks damaged by each burst.
let cells = 0;
const dc = b.damageCell.bind(b);
b.damageCell = function (...q) { cells++; return dc(...q); };
const hf = b.hurtFighter.bind(b);
b.hurtFighter = function (...q) { cells++; return hf(...q); };
const flak = {}, ff = b.fireFlak.bind(b);
let lastTg = null;
b.fireFlak = function (e, w, wx, wy, W) {
  const c0 = cells, n0 = this.Fi.n, r = ff(e, w, wx, wy, W);
  if (!r) return r;
  return r;
};
const fb = b.flakBurst.bind(b);
b.flakBurst = function (x, y, team, owner, W) {
  const c0 = cells; fb(x, y, team, owner, W);
  // which enemy hull is nearest the burst?
  let near = null, nd = Infinity;
  for (const o of this.foeArmed[team]) { const d = Math.hypot(o.x - x, o.y - y) - o.radius; if (d < nd) { nd = d; near = o; } }
  const k = near && nd < 60 ? (near.fixed ? 'fort' : 'ship') : 'fighters';
  const key = k + ' ' + String(Math.floor(this.now / 60) * 60).padStart(3) + 's+';
  const f = flak[key] || (flak[key] = [0, 0]); f[0]++; if (cells === c0) f[1]++;
};

const t0 = performance.now();
while (b.step() && b.tick < T * 10) {
  const P = b.P;
  for (let i = 0; i < P.n; i++) {
    if (P.wtype[i] !== BT.CANNON) continue;
    const S = shells.get(P.rec[i]);
    if (!S || S.tg.dead) continue;
    const tg = S.tg, d = Math.hypot(P.x[i] - tg.x, P.y[i] - tg.y) - tg.radius;
    if (d < S.miss) {
      S.miss = d;
      const v = Math.hypot(tg.vx, tg.vy);
      S.ahead = v > 1 ? ((P.x[i] - tg.x) * tg.vx + (P.y[i] - tg.y) * tg.vy) / v - 0 : 0;
    }
  }
}
const R = b.R;
const groups = { moving: [], fixed: [] };
for (const [rec, S] of shells) if (S.miss < Infinity) groups[S.fixed ? 'fixed' : 'moving'].push({ ...S, hit: R.shotHit.a[rec] === 1 });
const pct = (l, f) => l.length ? (100 * l.filter(f).length / l.length).toFixed(0) + '%' : '-';
const med = (l) => { const q = [...l].sort((x, y) => x - y); return q.length ? q[q.length >> 1].toFixed(0) : '-'; };
console.log(`${(b.tick / 10).toFixed(0)} s fought, ${((performance.now() - t0) / 1000).toFixed(0)} s compute`);
for (const [k, l] of Object.entries(groups)) {
  console.log(`cannon shells at ${k} ships: ${l.length}; passed within 2 blocks of the target's hull circle ${pct(l, (S) => S.miss < 2)}; hit something ${pct(l, (S) => S.hit)};`
    + ` median closest pass ${med(l.map((S) => S.miss))} blocks off, median in front ${med(l.map((S) => S.ahead))}; in front by 30+ ${pct(l, (S) => S.miss > 2 && S.ahead > 30)}; behind by 30+ ${pct(l, (S) => S.miss > 2 && S.ahead < -30)}; target speed median ${med(l.map((S) => S.sp))}, range median ${med(l.map((S) => S.d0))}`);
}
for (const [k, [n, z]] of Object.entries(flak).sort()) console.log(`flak bursts near ${k}: ${n}, hurt nothing ${n ? (100 * z / n).toFixed(0) : 0}%`);
