// Ships pushed through a big hull's walls, and fighters circling at the corners of their own side's big hull (owner, 22 Dec 2026,
// replay Battle of Xanisra Major b15464: "a ship moved through walls to get inside the aegis just after 2 minutes. fighters seemed to
// swarm in circles at the corners of the aegis's instead of attacking"). Re-fights a replay page (as tools/refight.mjs) for --time s
// and reports:
//   ships:    ship-seconds with the middle of the ship's box of live blocks on a square of another big hull that holds blocks (in a
//             wall); ships shut in for 2 s or more (open squares inside a big hull with no way out of its grid), and when the first
//             got there. Fortresses (defences) and giant ships apart: a giant can sail onto a small ship.
//   fighters: per side, the share of fighter time spent within CORNER blocks of a corner of the grid of one of their own side's big
//             hulls, and the share within gun range of the hull they're after.
//   node tools/wall-audit.mjs <replay page .html> [--time 300] [--seed 1] [--old] [--save out.bin (the re-fought replay, for replay-page.mjs --file)]
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle, MELEE, HULLS } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS, WEAPON } from '../src/shared/blocks.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
MELEE.on = true; MELEE.line = true; MELEE.team = -1; MELEE.lineTeam = -1;
if (args.includes('--old')) { HULLS.wall = false; HULLS.round = false; }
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
const T = Number(flag('--time', 300)), TILE = 4, CORNER = 45, EVERY = 2, F = WEAPON[BT.BAY].fighter;
const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: Math.max(900, T), teams: meta.teams || 2 });
const bigs = b.byId.filter((e) => e.tiles);
const inWall = [0, 0], shut = [new Set(), new Set()], wallShips = [new Set(), new Set()], run = new Map(), seen = new Set();
let firstShut = -1;
const fs = Array.from({ length: b.nT }, () => ({ n: 0, corner: 0, range: 0 }));
const t0 = performance.now();
while (b.step() && b.tick < T * 10) {
  if (b.tick % EVERY) continue;
  for (const id of run.keys()) if (!seen.has(id)) run.delete(id);
  seen.clear();
  for (const o of bigs) {
    if (o.dead) continue;
    if (!o.xdist || (o.tdirty && b.now - o.tdistT >= 10)) b.buildTileDist(o);
    const hw = o.w / 2, hh = o.h / 2;
    b.grid.queryBox(o.x - o.radius, o.y - o.radius, o.x + o.radius, o.y + o.radius, (e) => {
      if (e === o || e.kind !== 0 || e.dead || e.tiles) return;
      const dx = e.x + e.bcx * e.c - e.bcy * e.s - o.x, dy = e.y + e.bcx * e.s + e.bcy * e.c - o.y, gx = dx * o.c + dy * o.s + hw, gy = -dx * o.s + dy * o.c + hh; // the middle of its box of live blocks
      const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
      if (tx < 0 || ty < 0 || tx >= o.tw || ty >= o.th) return;
      const i = ty * o.tw + tx;
      const k = o.fixed ? 0 : 1; // a fortress, or a giant ship (which can sail onto a small one)
      if (o.tiles[i]) { inWall[k] += EVERY / 10; wallShips[k].add(e.id); }
      else if (o.xdist[i] >= 1e9) { // closed in; for 2 s on end (a square whose blocks were just shot away reads closed in until the map is redone)
        const n = (run.get(e.id) || 0) + 1; run.set(e.id, n); seen.add(e.id);
        if (n === 20 / EVERY && !shut[k].has(e.id)) { if (!shut[0].size && !shut[1].size) firstShut = b.tick / 10 - 2; shut[k].add(e.id); }
      }
    });
  }
  const Fi = b.Fi;
  for (let i = 0; i < Fi.n; i++) {
    if (Fi.hor[i] || Fi.rt[i] >= 0 || Fi.hp[i] <= 0) continue;
    const st = fs[Fi.team[i]], x = Fi.x[i], y = Fi.y[i];
    st.n++;
    for (const o of bigs) {
      if (o.dead || o.team !== Fi.team[i] || Math.min(o.w, o.h) < 6 * CORNER) continue; // (a corner of a small hull is most of the hull)
      const dx = x - o.x, dy = y - o.y, lx = Math.abs(dx * o.c + dy * o.s), ly = Math.abs(-dx * o.s + dy * o.c);
      if (Math.hypot(lx - o.w / 2 - 15, ly - o.h / 2 - 15) < CORNER) { st.corner++; break; }
    }
    const tg = b.byId[Fi.target[i]];
    if (tg && !tg.dead && b.hullGap(tg, x, y) <= F.range) st.range++;
  }
}
console.log(`${meta.shipCount} ships re-fought for ${(b.tick / 10).toFixed(0)} s in ${((performance.now() - t0) / 1000).toFixed(0)} s (${args.includes('--old') ? 'old' : 'new'}); survivors ${b.teamAlive.join(' : ')}`);
for (const k of [0, 1]) console.log(`ships at ${k ? 'giant ships' : 'fortresses'}: ${inWall[k].toFixed(0)} ship-seconds with the middle in a wall (${wallShips[k].size} ships); ${shut[k].size} ships shut inside`);
if (firstShut >= 0) console.log(`the first ship shut inside at ${firstShut.toFixed(0)} s`);
fs.forEach((st, t) => { if (st.n) console.log(`fighters side ${t}: ${(st.n * EVERY / 10).toFixed(0)} fighter-seconds, ${(100 * st.corner / st.n).toFixed(1)}% at a corner of their own big hull, ${(100 * st.range / st.n).toFixed(1)}% in gun range of what they're after`); });
const out = flag('--save', null);
if (out) { const r = b.toReplay(); if (meta.colors) r.meta.colors = meta.colors; writeFileSync(out, packReplay(r.meta, r.cols)); console.log('saved', out); }
