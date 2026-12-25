// Fight a saved battle on from a moment part way through its replay (25 Dec 2026, World Forge b28884: the first 270 s took the server an
// hour and a half and only the end was wrong). Every ship still alive then with the blocks it had left, where it was and how it was
// moving, every horror, and the big wrecks (--wreck N blocks or more, default 40; the small chips are left out). Not in a replay, so
// started fresh: health of damaged blocks, shields, gun timers, shots in the air, admirals' bonuses, the seed.
//
//   node --max-old-space-size=6000 tools/refight-from.mjs <replay page .html | packed replay> <seconds> [out.bin] [--routed 0,2] [--old] [--wreck 40] [--seed 1] [--end 900]
//        [--thin 12]
//   --thin N: one ship in N and one horror in N (all the horrors a wreck is carrying off stay): a small page to send.
//   --routed: sides that had already broken and run by then. --old: without creatureDrop (CREATURE_CARRY), for comparing.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Battle, CREATURE_CARRY } from '../src/sim/battle.js';
import { unpackReplay, packReplay } from '../src/shared/replayFormat.js';
import { BT, BLOCKS } from '../src/shared/blocks.js';

const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const [src, from] = args, out = args[2] && !args[2].startsWith('--') ? args[2] : '';
const T = Math.round(Number(from) * 10), MIN = Number(flag('--wreck', 40)), THIN = Number(flag('--thin', 1)), CHUNK = 1;
if (args.includes('--old')) CREATURE_CARRY.on = false;
let bytes = readFileSync(src);
if (src.endsWith('.html')) { // cut out as bytes: these pages can be bigger than the longest string
  const tag = Buffer.from('<script id="lsb-replay" type="text/plain">'), a = bytes.indexOf(tag) + tag.length;
  bytes = gunzipSync(Buffer.from(bytes.subarray(a, bytes.indexOf('</script>', a)).toString('latin1'), 'base64'));
}
const { meta, cols: c } = unpackReplay(bytes), S = meta.shipCount, C = meta.chunkCount, D = meta.designs;

const gone = new Map(); // entity -> its cells destroyed or broken off by T
for (let k = 0; k < c.bdT.length; k++) if (c.bdT[k] <= T) { const e = c.bdEnt[k]; let g = gone.get(e); if (!g) gone.set(e, (g = new Set())); g.add(c.bdCell[k]); }
/** Live cells cropped to their box: { w, h, cells, i0, j0 }, or null. */
function crop(w, h, cells) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < cells.length; i++) if (cells[i]) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const W = x1 - x0 + 1, H = y1 - y0 + 1, o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = cells[(y + y0) * w + x + x0];
  return { w: W, h: H, cells: o, i0: x0, j0: y0 };
}
const designs = [], ships = [], vel = [], colors = [], L = meta.trackTotal, dd = c.trackDelta;
const colorOf = (k) => { for (const [a, n, col] of meta.colors || []) if (k >= a && k < a + n) return col; return '#ffffff'; };
for (let k = 0; k < S; k++) {
  if (c.shipT1[k] <= T || k % THIN) continue;
  const d = D[c.shipDesign[k]], cells = Uint8Array.from(d.cells), g = gone.get(k);
  if (g) for (const i of g) cells[i] = 0;
  const r = crop(d.w, d.h, cells); if (!r || !cells[d.hub]) continue;
  let o = c.shipTrackStart[k], x = c.shipX0[k], y = c.shipY0[k], a = c.shipA0[k], vx = 0, vy = 0, va = 0;
  for (let s = 1; s < c.shipTrackCount[k] && s * meta.trackEvery <= T; s++, o++) { vx += dd[o]; vy += dd[L + o]; va += dd[2 * L + o]; x += vx; y += vy; a += va; }
  a /= meta.angQ; const ca = Math.cos(a), sa = Math.sin(a), lx = r.i0 + r.w / 2 - d.w / 2, ly = r.j0 + r.h / 2 - d.h / 2, dt = meta.trackEvery * meta.dt * meta.posQ;
  const hub = (((d.hub / d.w) | 0) - r.j0) * r.w + (d.hub % d.w) - r.i0;
  designs.push({ ...d, w: r.w, h: r.h, cells: r.cells, hub });
  const sp = { design: designs.length - 1, team: c.shipTeam[k], x: x / meta.posQ + lx * ca - ly * sa, y: y / meta.posQ + lx * sa + ly * ca, a };
  if (!d.cells.some((t) => t && (t === BT.THRUSTER || BLOCKS[t]?.thrust > 0))) sp.fixed = true;
  ships.push(sp); vel.push([vx / dt, vy / dt]); colors.push(colorOf(k));
}
const real = ships.length;
// Wrecks: drawn from the design they broke off, so each such design gets one ship that is already gone when the battle starts.
const lastSv = new Int32Array(C).fill(-1);
for (let i = 0; i < c.svT.length; i++) if (c.svT[i] <= T) lastSv[c.svEnt[i] - S] = i;
const host = new Map(), wrecks = [];
for (let k = 0; k < C; k++) {
  if (c.chT0[k] > T || c.chN[k] < MIN) continue;
  const di = c.shipDesign[c.chParent[k]], d = D[di], w = c.chW[k], h = c.chH[k], cells = new Uint8Array(w * h), g = gone.get(S + k);
  for (let m = 0; m < c.chN[k]; m++) { const pi = c.chCells[c.chC0[k] + m]; cells[(((pi / d.w) | 0) - c.chMinJ[k]) * w + (pi % d.w) - c.chMinI[k]] = d.cells[pi]; }
  if (g) for (const i of g) cells[i] = 0;
  let n = 0; for (const t of cells) if (t) n++;
  if (n < MIN) continue;
  const i = lastSv[k], t = (T - (i < 0 ? c.chT0[k] : c.svT[i])) / 10;
  const vx = i < 0 ? c.chVx[k] : c.svVx[i] / meta.velQ, vy = i < 0 ? c.chVy[k] : c.svVy[i] / meta.velQ;
  const x = (i < 0 ? c.chX[k] : c.svX[i] / meta.evQ) + vx * t, y = (i < 0 ? c.chY[k] : c.svY[i] / meta.evQ) + vy * t;
  const team = c.shipTeam[c.chParent[k]], key = `${team}|${di}`;
  if (!host.has(key)) { host.set(key, ships.length); designs.push({ ...d, cells: Uint8Array.from(d.cells) }); ships.push({ design: designs.length - 1, team, x: 0, y: 0, a: 0 }); colors.push(colorOf(c.chParent[k])); }
  wrecks.push({ host: host.get(key), ow: d.w, i0: c.chMinI[k], j0: c.chMinJ[k], w, h, cells, n, x, y, vx, vy, a: c.chA[k] + c.chVa[k] * (T - c.chT0[k]) / 10, va: c.chVa[k], team });
}
const horrors = new Map();
for (let i = 0; i < c.shotT0.length; i++) if (c.shotKind[i] === 9 && c.shotT0[i] <= T) horrors.set(i, null);
for (let k = 0; k < c.gmRec.length; k++) if (horrors.has(c.gmRec[k])) {
  const r = c.gmRec[k], p = horrors.get(r), t = c.gmT[k] / 10, x = c.gmX[k] / meta.evQ, y = c.gmY[k] / meta.evQ;
  if (t <= T) horrors.set(r, { x, y, a: p ? Math.atan2(y - p.y, x - p.x) : 0, last: t, v: p ? Math.hypot(x - p.x, y - p.y) / Math.max(0.1, (t - p.last) / 10) : 0 }); else if (p) p.after = true;
}
const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: Number(flag('--end', 900)) - T / 10, teams: meta.horror ? meta.teams - 1 : meta.teams });
for (let k = 0; k < real; k++) { const e = b.byId[k]; if (!e.fixed) { e.vx = vel[k][0]; e.vy = vel[k][1]; } }
for (let k = real; k < ships.length; k++) { // the ships already gone: only there for their wrecks to be drawn from
  const e = b.byId[k];
  for (let i = b.Fi.n - 1; i >= 0; i--) if (b.Fi.own[i] === k) { const h = b.Fi.hor[i]; if (h === 2) b.aN--; else if (h === 3) b.dN--; else if (h === 4) b.wN--; b.removeFighter(i); }
  b.summons = b.summons.filter((s) => s.e !== e);
  e.dead = true; e.t1 = 0; e.alive = 0; e.types.fill(0); e.hp.fill(0); e.weapons = []; e.pods = null; e.gens = null; b.teamAlive[e.team]--;
}
b.ents = b.ents.filter((e) => !e.dead);
// Each side's value at the start of the real battle, for the rout rule.
b.teamStartWorth.fill(0);
for (let k = 0; k < S; k++) { const d = D[c.shipDesign[k]]; d.val ??= d.cells.reduce((s, t) => s + (t ? BLOCKS[t].cost || 0 : 0), 0); b.teamStartWorth[c.shipTeam[k]] += d.val / THIN; }
for (const t of String(flag('--routed', '')).split(',').filter(Boolean)) { b.routedTeams[+t] = 1; b.routed = +t; }
for (const q of wrecks) {
  const e = b.makeEntity(CHUNK, q.team, q.w, q.h, q.cells), R = b.R;
  let mass = 0; for (let i = 0; i < q.cells.length; i++) if (q.cells[i]) { e.hp[i] = BLOCKS[q.cells[i]].hp; mass += BLOCKS[q.cells[i]].mass; }
  Object.assign(e, { alive: q.n, mass: Math.max(1, mass), x: q.x, y: q.y, a: q.a, c: Math.cos(q.a), s: Math.sin(q.a), vx: q.vx, vy: q.vy, va: q.va, parent: q.host, org: q.host, oi: q.i0, oj: q.j0, ow: q.ow });
  b.buildTiles(e);
  R.chParent.push(q.host); R.chT0.push(0); R.chX.push(q.x); R.chY.push(q.y); R.chA.push(q.a); R.chVx.push(q.vx); R.chVy.push(q.vy); R.chVa.push(q.va);
  R.chMinI.push(q.i0); R.chMinJ.push(q.j0); R.chW.push(q.w); R.chH.push(q.h); R.chC0.push(R.chCells.n); R.chN.push(q.n);
  for (let i = 0; i < q.cells.length; i++) if (q.cells[i]) R.chCells.push((q.j0 + ((i / q.w) | 0)) * q.ow + q.i0 + (i % q.w));
}
b.grid.build(b.ents);
let nh = 0, hk = 0; for (const p of horrors.values()) if (p && (p.after || p.last >= T - 4) && (hk++ % THIN === 0 || p.v > 36)) { b.addHorror(p.x, p.y, p.a, false); nh++; }
console.log(`from ${T / 10} s: ships ${[...Array(b.nT).keys()].map((t) => b.teamAlive[t]).join(' : ')}, ${wrecks.length} wrecks of ${MIN}+ blocks, ${nh} horrors`);
let drops = 0; const drop0 = b.creatureDrop.bind(b);
b.creatureDrop = (i) => { const r = drop0(i); if (r) drops++; return r; };
const t0 = performance.now();
while (b.step()) if (b.tick % 200 === 0) {
  let far = 0, fast = 0; const F = b.Fi;
  for (let i = 0; i < F.n; i++) if (F.hor[i] === 1) { far = Math.max(far, Math.hypot(F.x[i], F.y[i])); if (Math.hypot(F.vx[i], F.vy[i]) > 24) fast++; }
  console.log(`${String((T + b.tick) / 10).padStart(5)} s  ships ${b.teamAlive.slice(0, 2).join(' : ')}  horrors ${b.hN} (${fast} carried, farthest ${far | 0})  drops ${drops}  (${((performance.now() - t0) / 1000) | 0} s)`);
}
console.log(`ended at ${(T + b.tick) / 10} s: ${b.endReason}; ships ${b.teamAlive.join(' : ')}, horrors left ${b.hN}, drops ${drops}`);
if (out) { const rep = b.toReplay(); const runs = []; colors.forEach((col, k) => { const l = runs[runs.length - 1]; if (l && l[2] === col) l[1]++; else runs.push([k, 1, col]); }); rep.meta.colors = runs; writeFileSync(out, packReplay(rep.meta, rep.cols)); }
