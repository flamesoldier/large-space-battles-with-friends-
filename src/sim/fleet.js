// Whole battles, however big (owner, 28 Dec 2026: "players are complaining about not seeing the full battles is there anyway at all to
// see the full battles? i don't care about the sacrifices by any means necessary"). battle.js tracks every block and every shot, so a
// battle past BATTLE_LOAD_MAX (20M blocks) used to be fought by a 1/N copy of its fleets, down to 1/494. This second resolver fights
// those with EVERY ship there. What it gives up for that:
//   - damage goes to SECTIONS of a hull (at most 24 along its longest side), not single blocks; the viewer wears a section's blocks
//     away from the side it was hit (src/viewer/wholeHulls.js), and guns, engines and shields go with their section;
//   - a ship's guns of one type fire as a few volleys (as many shots' damage, fewer drawn); fighters fly as squadrons, creatures in packs;
//   - it steps every half second (STEP_TICKS), wrecks are only looked at, never hit, and ships don't shape their way round hulls.
// Battles that fit are still battle.js's, block by block. Same scenario in, same questions answered afterwards (readBattle, battleBalance)
// and a replay in the same container with a few columns more (sd*: sections worn away; bk*: sections broken off), meta.whole = 1.
// The very biggest battles (wings.js, 30 Dec 2026) give it wings instead of ships: a unit i is then num[i] living ships of num0[i], fr[i] its
// formation's radius; hits on it go through hitWing. Without wings every unit is one ship (num 1, fr 0) and nothing differs.
// Everything is typed arrays by ship number: 700,000 ships are ordinary here. Never one object a ship before the end.

import { BT, BLOCKS, MULTIBLOCK, WEAPON, HORROR, ANGEL, DRAGON, WITCH, SUPPORT, RIFT_POP, thrustInfo, moveStats, shieldCap, shieldRegen, SHIELD, isThruster } from '../shared/blocks.js';
import { lineOfFire, binAngle } from '../shared/arcs.js';
import { mulberry32 } from '../shared/rng.js';
import { RIFT_W } from '../shared/rift.js';
import { wingShape, wingPlace } from '../shared/wings.js';
import { toughness, TOUGH_LOW, TOUGH_N } from './wings.js';

export const STEP_TICKS = 5, TICK = 0.1, DT = STEP_TICKS * TICK;
const W_TYPES = 24, MAX_TEAMS = 16, SECS = 24, STAGES = 6, TWO_PI = Math.PI * 2, NONE = 0xffffffff;
const POS_Q = 4, ANG_Q = 4096 / TWO_PI, EV_Q = 4;
const GUNS = [BT.LASER, BT.CANNON, BT.MISSILE, BT.PD, BT.LANCE, BT.GUIDED, BT.FLAK, BT.AUTO, BT.BAY, BT.RIFT, BT.HORROR, BT.ANGEL, BT.DRAGON, BT.WITCH];
const K = GUNS.length, G_BAY = 8, G_RIFT = 9, G_POD = 10, G_ANGEL = 11, X_THR = K, X_SHIELD = K + 1, X_CARGO = K + 2, X_VAT = K + 3, KX = K + 4;
const G_PD = 3;
// How much of a weapon's paper damage lands as health taken off a hull: measured against battle.js on battles both can fight (tools/whole-check.mjs).
export const TUNE = { laser: 0.85, cannon: 0.8, missile: 2600, pd: 0.55, plasma: 0.8, flak: 22, auto: 0.7, fighter: 0.8, creature: 1, hull: 0.65, rift: 0.05 };
const FIGHTER = WEAPON[BT.BAY].fighter;
const CREATURE = [null, // squadron kinds: 0 fighters, 1 horrors, 2 Aurora, 3 Inferno, 4 Umbra
  { hp: HORROR.hp, speed: HORROR.speed, r: HORROR.r, range: HORROR.range, dps: 5400, shot: 9, born: 15, dies: 14, w: BT.HORROR },
  { hp: ANGEL.hp, speed: ANGEL.speed, r: ANGEL.r, range: ANGEL.range, dps: 9000, shot: 10, born: 17, dies: 18, w: BT.ANGEL },
  { hp: DRAGON.hp, speed: DRAGON.speed, r: DRAGON.r, range: DRAGON.range, dps: 11000, shot: 11, born: 21, dies: 20, w: BT.DRAGON },
  { hp: WITCH.hp, speed: WITCH.speed, r: WITCH.r, range: WITCH.range, dps: 8000, shot: 13, born: 22, dies: 23, w: BT.WITCH }];

class Col {
  constructor(T) { this.T = T; this.a = new T(1024); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.T(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n] = v; return this.n++; }
  done() { return this.a.slice(0, this.n); }
}

/** What every ship of a design shares: its sections and what stands in each, its guns' arcs, how it moves. */
export function sectionGrid(w, h) { const S = Math.max(3, Math.ceil(Math.max(w, h) / SECS)); return { S, sw: Math.ceil(w / S), sh: Math.ceil(h / S) }; }
function profile(d) {
  const { w, h, cells } = d, { S, sw, sh } = sectionGrid(w, h), m = sw * sh;
  const hp = new Float32Array(m), nb = new Int32Array(m), part = new Float32Array(m * KX), tot = new Float32Array(KX), first = GUNS.map(() => []);
  let blocks = 0, worth = 0, hubSec = -1;
  const slot = new Int8Array(64).fill(-1);
  GUNS.forEach((t, k) => { slot[t] = k; });
  slot[BT.SHIELD] = X_SHIELD; slot[BT.CARGO] = X_CARGO; slot[BT.CLONE] = X_VAT;
  const seenUnit = new Uint8Array(w * h);
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    if (!t) continue;
    const x = i % w, y = (i / w) | 0, s = ((y / S) | 0) * sw + ((x / S) | 0), B = BLOCKS[t];
    blocks++; worth += B.cost; hp[s] += B.hp; nb[s]++;
    if (t === BT.HUB) hubSec = s;
    if (isThruster(t)) { part[s * KX + X_THR] += B.thrust; tot[X_THR] += B.thrust; continue; }
    const k = slot[t];
    if (k < 0) continue;
    const M = MULTIBLOCK[t], u = k === X_CARGO || k === X_VAT ? 1 : M ? 1 / (M.size * M.size) : 1;
    part[s * KX + k] += u; tot[k] += u;
    if (k < 8) { // where each gun stands, for its line of fire
      if (!M) first[k].push(i);
      else if (!seenUnit[i]) { first[k].push(i); for (let b = 0; b < M.size && y + b < h; b++) for (let a = 0; a < M.size && x + a < w; a++) seenUnit[i + b * w + a] = 1; }
    }
  }
  if (hubSec < 0) hubSec = 0;
  // The share of each type's guns that can fire each way (16 ways, ship's frame), from up to 60 of them.
  const arc = new Float32Array(K * 16).fill(1), out = {};
  for (let k = 0; k < 8; k++) {
    const L = first[k];
    if (!L.length) continue;
    const n = Math.min(60, L.length), sum = new Float32Array(16), M = MULTIBLOCK[GUNS[k]];
    for (let q = 0; q < n; q++) {
      const c = L[Math.floor(((q + 0.5) * L.length) / n)];
      let group = null;
      if (M) { group = []; for (let b = 0; b < M.size; b++) for (let a = 0; a < M.size; a++) if (c + b * w + a < cells.length) group.push(c + b * w + a); }
      lineOfFire(cells, null, w, h, c, out, group);
      for (let b = 0; b < 64; b++) if (out.blk[b] < 0) sum[(((binAngle(b) + TWO_PI) / TWO_PI * 16) | 0) & 15] += 0.25;
    }
    for (let b = 0; b < 16; b++) arc[k * 16 + b] = sum[b] / n;
  }
  const mv = moveStats(thrustInfo(cells, w, h), w);
  let rMax = 0, rMin = Infinity, cost = 0;
  for (let k = 0; k < 8; k++) if (tot[k] > 0 && k !== G_PD) {
    const W = WEAPON[GUNS[k]]; rMax = Math.max(rMax, W.range); cost += tot[k];
    if (tot[k] > 0) rMin = Math.min(rMin, W.range);
  }
  if (tot[G_BAY] > 0) rMax = Math.max(rMax, 500);
  if (tot[G_RIFT] > 0) rMax = Math.max(rMax, 700);
  if (tot[G_ANGEL] + tot[G_ANGEL + 1] + tot[G_ANGEL + 2] > 0 && !cost) rMax = Math.max(rMax, 540);
  if (!rMax) rMax = 80;
  if (rMin === Infinity) rMin = Math.min(rMax, 300);
  let hpAll = 0; for (const v of hp) hpAll += v;
  const cd = new Float32Array(K);
  const armed = GUNS.some((_, k) => tot[k] > 0.4);
  const cap = shieldCap(tot[X_SHIELD]), reg = shieldRegen(tot[X_SHIELD]);
  return { d, w, h, S, sw, sh, m, hp, nb, part, tot, arc, blocks, worth, hubSec, hpAll, r: (w + h) / 4 + 0.5, R: Math.hypot(w, h) / 2, mv, rMax, rMin, armed, cap, reg, cd,
    close: d.stance === 'charge' || d.stance === 'flank' || d.stance === 'raid', off: d.stance === 'artillery' || d.stance === 'standoff' || d.stance === 'skirmish', flank: d.stance === 'flank', raid: d.stance === 'raid', skirmish: d.stance === 'skirmish' };
}

export class FleetBattle {
  /** spots: { n, x, y, a, design, team, fixed, flag, cargo, dmgK, hpK } typed arrays (battleSetup.js placeWhole). */
  constructor({ designs, spots, seed = 1, maxTime = 900, teams = 2, hostile = null, horrors = 0, wings = null }) {
    const n = (this.n = this.shipCount = spots.n);
    this.designs = designs; this.rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    this.tick = 0; this.maxTicks = Math.round(maxTime / TICK); this.endTick = -1; this.done = false; this.endReason = null; this.routed = -1;
    this.P = designs.map((d) => profile(d));
    this.whole = true;
    Object.assign(this, { x: Float32Array.from(spots.x), y: Float32Array.from(spots.y), a: Float32Array.from(spots.a), design: spots.design, team: spots.team, fixed: spots.fixed, flag: spots.flag, cargo: spots.cargo, dmgK: spots.dmgK, hpK: spots.hpK });
    this.wings = wings; this.num0 = wings ? wings.num : new Int32Array(n).fill(1); this.num = Int32Array.from(this.num0); this.fr = new Float32Array(n); this.ships = wings ? wings.ships : n; this.bursts = [];
    this.prog = wings ? new Float32Array(n) : null; this.memT1 = wings ? new Uint16Array(wings.ships).fill(65535) : null; this.shape = []; this.tough = []; this._o = { x: 0, y: 0 };
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.dead = new Uint8Array(n); this.t1 = new Uint16Array(n).fill(65535); this.escaped = new Uint8Array(n);
    this.tgt = new Int32Array(n).fill(-1); this.near = new Int32Array(n * 6).fill(-1); this.nearN = new Uint8Array(n);
    this.pass = new Float32Array(n); this.jam = new Float32Array(n); this.rad = Float32Array.from(this.design, (d) => this.P[d].r); this.away = new Uint8Array(n);
    if (wings) for (let i = 0; i < n; i++) if (this.num0[i] > 1) { const d = this.design[i]; this.fr[i] = this.shapeOf(i).r; this.rad[i] = this.P[d].r + 0.6 * this.fr[i]; if (!this.tough[d]) this.tough[d] = this.toughOf(d); }
    /* how hard its neighbours pressed on it last step (0..1) */ this.lost = new Float32Array(n); // health lost so far
    this.shield = new Float32Array(n); this.shDown = new Uint8Array(n); this.shQ = new Uint8Array(n); this.white = new Float32Array(n); this.fx = new Uint8Array(n);
    this.off = new Int32Array(n).fill(-1); this.goff = new Int32Array(n).fill(-1); // its own sections' health / guns left, once damaged
    this.pool = new Float32Array(1 << 16); this.poolN = 0; this.gpool = new Float32Array(1 << 14); this.gpoolN = 0; this.free = designs.map(() => []);
    this.cool = new Float32Array(n * 8); this.bay = new Float32Array(n);
    let T = Math.max(2, teams | 0);
    for (let i = 0; i < n; i++) if (spots.team[i] >= T) T = spots.team[i] + 1;
    this.hT = -1; this.hN = 0; this.hSpawned = 0; this.hCount = []; /* horrors alive at each second (for the numbers at the top of the replay: only some are drawn) */ this.aSpawned = this.dSpawned = this.wSpawned = 0;
    if (horrors > 0 || this.P.some((p) => p.tot[G_POD] > 0 || p.tot[G_RIFT] > 0)) this.hT = T++;
    this.nT = Math.min(MAX_TEAMS, T);
    const nT = this.nT;
    this.foe = new Uint8Array(nT * nT); this.foes = [];
    for (let a = 0; a < nT; a++) { this.foes.push([]); for (let b = 0; b < nT; b++) if (a !== b && (a === this.hT || b === this.hT || !hostile || hostile(a, b))) { this.foe[a * nT + b] = 1; this.foes[a].push(b); } }
    this.routedTeams = new Uint8Array(nT); this.teamAlive = new Array(nT).fill(0); this.worthNow = new Float64Array(nT); this.worth0 = new Float64Array(nT);
    this.cx = new Float64Array(nT); this.cy = new Float64Array(nT); this.cargoTeam = new Uint8Array(nT); this.hasCargo = false; this.guns = new Int32Array(nT);
    this.hitBy = new Float32Array(n * nT); this.hitW = new Float32Array(n * W_TYPES); this.dealt = new Float32Array(n); this.wStat = new Float64Array(MAX_TEAMS * W_TYPES * 3);
    this.live = new Int32Array(n); this.liveN = n;
    this.lists = Array.from({ length: nT }, () => new Int32Array(0)); this.listN = new Int32Array(nT);
    this.escFrom = new Float32Array(this.cargo.some((v) => v) ? n : 0).fill(-1); this.escT = new Float32Array(this.escFrom.length); this.left = null;
    const cnt = new Int32Array(nT);
    for (let i = 0; i < n; i++) {
      const p = this.P[this.design[i]], t = this.team[i];
      this.live[i] = i; cnt[t]++; this.teamAlive[t] += this.num[i]; this.worth0[t] += p.worth * this.num[i]; this.worthNow[t] += p.worth * this.num[i];
      this.shield[i] = p.cap * this.num[i]; this.shQ[i] = p.cap > 0 ? 255 : 0;
      if (this.cargo[i]) { this.cargoTeam[t] = 1; this.hasCargo = true; }
      if (p.armed) this.guns[t]++;
      for (let k = 0; k < 8; k++) this.cool[i * 8 + k] = this.rng() * (k === 0 ? 3 : Math.min(4, WEAPON[GUNS[k]].cooldown));
      this.bay[i] = 1 + this.rng() * 6;
    }
    for (let t = 0; t < nT; t++) this.lists[t] = new Int32Array(cnt[t]);
    this.teamStart = [...this.teamAlive];
    this.lastDamage = 0; this.lastClosing = 0; this.teleports = [];
    // Damage on its way: one ring of lists, by the step it lands in.
    this.fly = Array.from({ length: 128 }, () => []);
    this.initSquads(); this.rifts = [];
    this.initRecorder();
    this.pushBig();
    this.planShown();
    for (let i = 0; i < n; i++) { // creatures summoned at the start, horrors holding the world
      const p = this.P[this.design[i]];
      for (let k = 0; k < 3; k++) { const u = Math.round(p.tot[G_ANGEL + k]) * this.num[i]; if (u > 0) this.addSquad(2 + k, this.team[i], this.x[i], this.y[i], u, i, true); }
    }
    for (let left = horrors | 0, q = 0; left > 0; q++) { const u = Math.min(left, Math.max(1, Math.ceil(horrors / 400))); const ang = q * 2.4, r = 25 + 40 * Math.sqrt(q); this.addSquad(1, this.hT, Math.cos(ang) * r, Math.sin(ang) * r, u, -1); left -= u; }
    if (this.places) this.showMore(this.room, this.Sq.n * 3, true);
    this.recTracks();
    if (this.hT >= 0) this.hCount.push(this.hN);
    this.perf = { ticks: 0, ms: 0 };
  }

  // ---------------------------------------------------------------- wings
  shapeOf(i) { const L = (this.shape[this.design[i]] ||= new Map()), n = this.num0[i]; let S = L.get(n); if (!S) L.set(n, (S = wingShape(this.P[this.design[i]].w, this.P[this.design[i]].h, n))); return S; }
  toughOf(d) {
    const one = (T, v) => new T([v]), spots = { n: 1, x: one(Float32Array, 0), y: one(Float32Array, 0), a: one(Float32Array, 0), design: one(Uint16Array, 0), team: one(Uint8Array, 0), fixed: one(Uint8Array, 0), flag: one(Uint8Array, 0), cargo: one(Uint8Array, 0), dmgK: one(Float32Array, 1), hpK: one(Float32Array, 1) };
    const b = new FleetBattle({ designs: [this.designs[d]], spots, seed: 77 + d }); b.hT = -1; return toughness(b, b.P[0].hpAll, TUNE.hull);
  }
  /** Where one of wing i's living ships is from its middle (next: the one that dies next, or one close behind it): into _o. */
  someone(i, next = false) { const n = this.num[i], j = this.num0[i] - n + ((this.rng() * (next ? Math.min(n, 4) : n)) | 0); return wingPlace(this.shapeOf(i), i, j, this.tick, this._o); }
  /** Damage into a wing, as `hits` separate hits on ships of it: each takes as many of that size as its design does (toughness). */
  hitWing(e, dmg, ty, src, team, hits) {
    const p = this.P[this.design[e]], t = this.team[e], enemy = team >= 0 && this.foe[team * this.nT + t];
    const tally = (v) => { if (!enemy || !(v > 0)) return; this.lastDamage = this.tick; this.hitBy[e * this.nT + team] += v; this.hitW[e * W_TYPES + ty] += v; this.wStat[(team * W_TYPES + ty) * 3] += v; if (src >= 0) this.dealt[src] += v; };
    if (this.white[e] > 0) { const v = Math.min(this.white[e], dmg); this.white[e] -= v; dmg -= v; tally(v); this.recWhite(e); if (dmg <= 0) return; }
    if (p.cap > 0 && !this.shDown[e] && this.shield[e] > 0) { // each ship has its own shield: the emptier they are together, the more hits find one that is down
      const all = p.cap * this.num[e], v = Math.min(this.shield[e], dmg * Math.min(1, 1.15 * this.shield[e] / all)); this.shield[e] -= v; dmg -= v; tally(v); if (this.shield[e] <= 0.02 * all) { this.shield[e] = 0; this.shDown[e] = 1; } if (dmg <= 0) return; }
    const T = this.tough[this.design[e]], K = this.hpK[e] || 1, c = Math.max(1, hits), f = Math.log2(dmg / (K * TUNE.hull * c * T.hp)) - TOUGH_LOW;
    let need; if (f <= 0) need = T.need[0] * 2 ** -f; else if (f >= TOUGH_N - 1) need = T.need[TOUGH_N - 1]; else { const q = Math.floor(f), u = f - q; need = T.need[q] * (1 - u) + T.need[q + 1] * u; }
    const k = Math.min(this.num[e] - this.prog[e], c / need); if (!(k > 0)) return;
    tally(k * T.lost * K); this.prog[e] += k + 1e-6;
    while (this.prog[e] >= 1 && this.num[e] > 0) { this.prog[e] -= 1; this.killOne(e, p); }
  }
  killOne(e, p) {
    const t = this.team[e], j = this.num0[e] - this.num[e], at = this.tick + 1 + ((this.rng() * STEP_TICKS) | 0), pods = Math.round(p.tot[G_POD]);
    if (pods > 0) { const o = wingPlace(this.shapeOf(e), e, j, this.tick, this._o); this.bursts.push(this.x[e] + o.x, this.y[e] + o.y, pods, t, e); }
    this.memT1[this.wings.first[e] + j] = at; this.num[e]--; this.teamAlive[t]--;
    for (let k = 0; k < 3; k++) { const u = Math.round(p.tot[G_ANGEL + k]); if (u > 0) this.tearBack(e, 2 + k, u); }
    if (p.cap > 0) this.shield[e] = Math.min(this.shield[e], p.cap * this.num[e]);
    if (!this.num[e]) { this.dead[e] = 1; this.t1[e] = this.tick + STEP_TICKS; this.prog[e] = 0; }
  }

  // ---------------------------------------------------------------- grids
  /** Ships whose hulls reach past a grid square, in a coarse grid of their own (everyone keeps off them). */
  pushBig() { this.big = []; for (let q = 0; q < this.liveN; q++) { const i = this.live[q]; if ((this.fr[i] ? this.rad[i] : this.P[this.design[i]].r) > 24) this.big.push(i); } }
  buildGrids() {
    const { x, y, live, team, nT } = this;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    this.listN.fill(0);
    for (let q = 0; q < this.liveN; q++) {
      const i = live[q], a = x[i], b = y[i], t = team[i];
      if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b;
      this.lists[t][this.listN[t]++] = i;
    }
    if (!this.liveN) { x0 = y0 = 0; x1 = y1 = 1; }
    const cell = (this.cell = Math.max(160, Math.max(x1 - x0, y1 - y0) / 1200));
    this.gx0 = x0; this.gy0 = y0; const gw = (this.gw = Math.floor((x1 - x0) / cell) + 1), gh = (this.gh = Math.floor((y1 - y0) / cell) + 1);
    this.g ||= Array.from({ length: nT }, () => ({ start: new Int32Array(0), item: new Int32Array(0) }));
    for (let t = 0; t < nT; t++) {
      const G = this.g[t], L = this.lists[t], m = this.listN[t];
      if (G.start.length < gw * gh + 1) G.start = new Int32Array(gw * gh + 1 + 4096); else G.start.fill(0);
      if (G.item.length < m) G.item = new Int32Array(m);
      if (!m) continue;
      const st = G.start;
      for (let q = 0; q < m; q++) { const i = L[q]; st[Math.floor((y[i] - y0) / cell) * gw + Math.floor((x[i] - x0) / cell)]++; }
      let sum = 0;
      for (let c = 0; c <= gw * gh; c++) { sum += st[c]; st[c] = sum; }
      for (let q = m - 1; q >= 0; q--) { const i = L[q], c = Math.floor((y[i] - y0) / cell) * gw + Math.floor((x[i] - x0) / cell); G.item[--st[c]] = i; }
    }
    // Everyone in 48-block squares (a hashed table: the field can be 100,000 blocks wide), to keep them off each other.
    let bits = 10; while (1 << bits < this.liveN * 1.5) bits++;
    const H = (this.hMask = (1 << bits) - 1), hs = (this.hs = this.hs && this.hs.length === H + 2 ? this.hs.fill(0) : new Int32Array(H + 2)), hi = (this.hi ||= new Int32Array(this.n)), hk = (this.hk ||= new Int32Array(this.n));
    for (let q = 0; q < this.liveN; q++) { const i = live[q], c = (hk[i] = this.key(Math.floor(x[i] / 48), Math.floor(y[i] / 48))); hs[c]++; }
    { let sum = 0; for (let c = 0; c <= H + 1; c++) { sum += hs[c]; hs[c] = sum; } for (let q = this.liveN - 1; q >= 0; q--) { const i = live[q]; hi[--hs[hk[i]]] = i; } }
    if (this.big.length) {
      this.bigMap = new Map(); this.midMap = new Map(); let m = 0;
      for (const i of this.big) { if (this.dead[i]) continue; this.big[m++] = i; const giant = (this.fr[i] ? this.rad[i] : this.P[this.design[i]].r) > 90, c = giant ? 800 : 200, B = giant ? this.bigMap : this.midMap, k = Math.floor(x[i] / c) * 65536 + Math.floor(y[i] / c); const L = B.get(k); if (L) L.push(i); else B.set(k, [i]); }
      this.big.length = m;
    } else this.bigMap = null;
  }

  key(a, b) { return (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & this.hMask; }
  /** A ship's near enemies (up to 6, roughly nearest first), out to `reach`; and who it goes for. */
  look(i, reach) {
    const { x, y, cell, gw, gh, near } = this, t = this.team[i], o = i * 6, X = x[i], Y = y[i];
    const cx = Math.floor((X - this.gx0) / cell), cy = Math.floor((Y - this.gy0) / cell), rings = Math.min(9, Math.ceil(reach / cell));
    let m = 0;
    const F = this.foes[t], unarmedToo = !this.hasCargo;
    for (let r = 0; r <= rings && m < 6; r++) {
      for (let j = -r; j <= r && m < 6; j++) {
        const gy = cy + j; if (gy < 0 || gy >= gh) continue;
        const edge = j === -r || j === r;
        for (let k = -r; k <= r && m < 6; k += edge ? 1 : 2 * r || 1) {
          const gx = cx + k; if (gx < 0 || gx >= gw) continue;
          const c = gy * gw + gx;
          for (let f = 0; f < F.length && m < 6; f++) {
            const u = F[f]; if (!this.listN[u]) continue;
            const G = this.g[u], a = G.start[c], b = G.start[c + 1];
            if (a >= b) continue;
            if (this.routedTeams[u] && r > 1) continue;
            // a few from each square, starting anywhere in it, so a fleet doesn't all pick the same ship
            const s = (this.rng() * (b - a)) | 0;
            for (let q = 0; q < b - a && q < 3 && m < 6; q++) {
              const e = G.item[a + ((s + q) % (b - a))];
              if (this.dead[e]) continue;
              if (!unarmedToo && this.cargo[e] && !this.P[this.design[e]].armed && this.guns[u] > 0 && r > 1) continue; // the escorts first
              near[o + m++] = e;
            }
          }
        }
      }
    }
    this.nearN[i] = m;
    if (m) { if (this.tgt[i] < 0 || this.dead[this.tgt[i]] || this.rng() < 0.3) this.tgt[i] = near[o + ((this.rng() * Math.min(m, 3)) | 0)]; return; }
    // Nobody near: the nearest of a few enemies picked anywhere, so fleets close up on each other along the whole line.
    let best = -1, bd = Infinity;
    for (let pass = 0; pass < 2 && best < 0; pass++) for (const u of F) {
      const L = this.lists[u], ln = this.listN[u]; if (!ln || (!pass && this.routedTeams[u])) continue;
      for (let q = 0; q < 10; q++) { const e = L[(this.rng() * ln) | 0]; if (this.dead[e]) continue; const d = (x[e] - X) ** 2 + (y[e] - Y) ** 2; if (d < bd) { bd = d; best = e; } }
    }
    this.tgt[i] = best;
  }

  // ---------------------------------------------------------------- moving
  move(i, p) {
    const { x, y, a, vx, vy } = this, mv = p.mv, t = this.team[i], lost = this.goff[i];
    const eng = lost < 0 || !(p.tot[X_THR] > 0) ? 1 : Math.max(0.12, this.gpool[lost + X_THR] / p.tot[X_THR]);
    let sp = Math.max(3.75, mv.maxSpeed * eng), tn = Math.min(4, mv.turn * (0.4 + 0.6 * eng)), dx = 0, dy = 0, face = NaN;
    const e = this.tgt[i], X = x[i], Y = y[i], odd = i & 1 ? 1 : -1;
    if (this.routedTeams[t] || (this.cargo[i] && !this.canFire(i, p))) { // running
      let ex = 0, ey = 0, m = 0;
      for (const u of this.foes[t]) if (this.listN[u]) { ex += this.cx[u]; ey += this.cy[u]; m++; }
      if (m) { dx = X - ex / m; dy = Y - ey / m; const near = this.nearN[i] ? this.near[i * 6] : -1; if (near >= 0) { dx += 2 * (X - x[near]); dy += 2 * (Y - y[near]); } }
    } else if (e >= 0 && !this.dead[e]) {
      const q = this.P[this.design[e]], ex = x[e] - X, ey = y[e] - Y, d = Math.hypot(ex, ey) || 1, gap = d - p.r - q.r - 0.5 * (this.fr[i] + this.fr[e]), ux = ex / d, uy = ey / d;
      if (gap > 1100) sp *= 1 + Math.min(5, (gap - 1100) / 700); // far from anyone: it burns hard to get there (a fleet 80,000 blocks deep would never arrive)
      if (gap > p.rMax) this.lastClosing = this.tick;
      this.away[i] = gap > 1500 ? 1 : 0;
      const hold = this.fixed[e] || q.r > 2.5 * p.r + 20;
      if (p.off || (hold && !p.close) || (!p.close && p.r > 60)) { // keeps its distance, sliding along the line, nose on its mark
        const want = Math.max(15, (p.off ? 0.6 * p.rMax : 0.5 * p.rMin)), k = Math.max(-1, Math.min(1, (gap - want) / 60));
        dx = ux * k - uy * odd * 0.45; dy = uy * k + ux * odd * 0.45;
        if (gap < 1100) sp *= Math.min(1, Math.abs(k) + 0.4);
        face = Math.atan2(uy, ux);
      } else if (this.pass[i] > 0) { this.pass[i] -= DT; dx = Math.cos(a[i]); dy = Math.sin(a[i]); } // right through and out the other side
      else {
        const side = (q.r + p.r + (hold ? 45 : 14) + 0.3 * (this.fr[i] + this.fr[e])) * odd; // aims past its shoulder, not at its middle
        dx = ex - uy * side; dy = ey + ux * side;
        if (p.flank && gap > 700) { dx += -uy * odd * gap * 0.8; dy += ux * odd * gap * 0.8; }
        if (gap < 20 + (hold ? 40 : 0)) { this.pass[i] = 2.5 + this.rng() * (p.raid ? 8 : 4); if (this.rng() < 0.6) this.tgt[i] = -1; }
      }
    } else if (this.hN > 0 && this.hSq >= 0) { // only horrors left
      const S = this.Sq, h = this.hSq, ex = S.x[h] - X, ey = S.y[h] - Y, d = Math.hypot(ex, ey) || 1, k = Math.max(-1, Math.min(1, (d - p.r - 0.7 * p.rMin) / 60));
      dx = (ex / d) * k - (ey / d) * odd * 0.4; dy = (ey / d) * k + (ex / d) * odd * 0.4; face = Math.atan2(ey, ex); if (d > 1100) sp *= 3;
    }
    const l = Math.hypot(dx, dy);
    const head = face === face ? face : l > 1e-3 ? Math.atan2(dy, dx) : a[i];
    let da = head - a[i]; da -= TWO_PI * Math.round(da / TWO_PI);
    const mt = tn * DT; a[i] += da > mt ? mt : da < -mt ? -mt : da;
    let tx = 0, ty = 0;
    if (l > 1e-3) {
      if (face === face) { tx = (dx / Math.max(1, l)) * sp; ty = (dy / Math.max(1, l)) * sp; }
      else { const c = Math.cos(a[i]), s = Math.sin(a[i]), on = Math.max(0.35, (c * dx + s * dy) / l); tx = c * sp * on; ty = s * sp * on; } // flies where its nose points
    }
    const open = 1 - 0.92 * this.jam[i]; tx *= open; ty *= open; // in a crush it stops pushing in and lets the others by
    const g = Math.min(1, (mv.agility || 0.5) * DT * 0.6);
    vx[i] += (tx - vx[i]) * g; vy[i] += (ty - vy[i]) * g;
    // Keeping apart: everyone in the squares round it, and every big hull about. Far behind the fight only every fourth step.
    const big = this.n > 60000 || !!this.wings;
    if (!this.wings && big && this.away[i] && ((i + this.stepN) & 3)) { x[i] += vx[i] * DT; y[i] += vy[i] * DT; return; }
    const rad = this.rad, r0 = this.fr[i] ? this.rad[i] : p.r, fixed = this.fixed;
    let px = 0, py = 0;
    if (r0 <= 24) {
      const hs = this.hs, hi = this.hi, fx = Math.floor(X / 48), fy = Math.floor(Y / 48);
      let left = big ? 20 : 40;
      for (let u = -1; u <= 1 && left > 0; u++) for (let v = -1; v <= 1 && left > 0; v++) {
        const c = this.key(fx + u, fy + v), e1 = hs[c + 1];
        for (let q = hs[c]; q < e1 && left > 0; q++) {
          const j = hi[q]; if (j === i) continue; left--;
          const ax = X - x[j], ay = Y - y[j], rj = rad[j], need = r0 + rj + 7, d2 = ax * ax + ay * ay;
          if (d2 >= need * need) continue;
          const d = Math.sqrt(d2) || 1, m = ((need - d) / d) * (fixed[j] ? 1 : (rj * rj) / (rj * rj + r0 * r0)) * 0.55;
          if (d < 1.01) { px += odd * m; py += m; } else { px += ax * m; py += ay * m; }
        }
      }
    }
    if (this.bigMap) {
      // (squares of 200 for ships up to 90 in radius, 800 for giants)
      for (let g = 0; g < 2; g++) {
        const M = g ? this.bigMap : this.midMap; if (!M.size) continue;
        const c = g ? 800 : 200, w = g ? 1 : Math.min(2, Math.ceil((r0 + 97) / 200)), bx = Math.floor(X / c), by = Math.floor(Y / c);
        for (let u = -w; u <= w; u++) for (let v = -w; v <= w; v++) {
          const L = M.get((bx + u) * 65536 + by + v); if (!L) continue;
          const s = L.length > 24 ? (this.rng() * L.length) | 0 : 0;
          for (let q = 0; q < L.length && q < 24; q++) {
            const j = L[(s + q) % L.length]; if (j === i) continue;
            const ax = X - x[j], ay = Y - y[j], rj = rad[j], need = r0 + rj + 7, d2 = ax * ax + ay * ay;
            if (d2 >= need * need) continue;
            const d = Math.sqrt(d2) || 1, m = ((need - d) / d) * (fixed[j] ? 1 : (rj * rj) / (rj * rj + r0 * r0)) * 0.8;
            if (d < 1.01) { px += odd * m; py += m; } else { px += ax * m; py += ay * m; }
          }
        }
      }
    }
    const jam = Math.min(1, Math.hypot(px, py) / (0.12 * r0 + 1.5)); this.jam[i] += (jam - this.jam[i]) * (jam > this.jam[i] ? 0.6 : 0.15);
    const pm = Math.hypot(px, py), lim = 25 * DT + r0 * 0.3; if (pm > lim) { px *= lim / pm; py *= lim / pm; }
    x[i] += vx[i] * DT + px; y[i] += vy[i] * DT + py;
  }

  canFire(i, p) { if (!p.armed) return false; const g = this.goff[i]; if (g < 0) return true; for (let k = 0; k < K; k++) if (this.gpool[g + k] > 0.4) return true; return false; }

  // ---------------------------------------------------------------- firing
  fire(i, p) {
    const t = this.team[i], g = this.goff[i], o = i * 6, m = this.nearN[i], X = this.x[i], Y = this.y[i], cool = this.cool, rng = this.rng;
    const mult = (this.dmgK[i] || 1) * (this.fx[i] === 1 ? SUPPORT.dragon.mult : this.fx[i] === 2 ? SUPPORT.witch.mult : 1);
    const S = this.Sq, F = this.fr[i], many = this.num0[i] > 1, up = many ? this.num[i] - 0.5 * this.prog[i] : 1, sq = this.sqAny[t] ? this.squadNear(X, Y, t, 340 + p.r + F) : -1;
    for (let k = 0; k < 8; k++) {
      const have = (g < 0 ? p.tot[k] : this.gpool[g + k]) * up;
      if (have < 0.3) continue;
      const ty = GUNS[k], W = WEAPON[ty], ci = i * 8 + k;
      cool[ci] -= DT;
      if (cool[ci] > 0) continue;
      if (!m && sq < 0) { cool[ci] = 0; continue; }
      const cd = Math.max(W.cooldown, DT), per = cd / W.cooldown; // shots a gun in this volley
      // A creature or squadron close by takes some of its fire: point defence first of all.
      if (sq >= 0) {
        const sd = Math.hypot(S.x[sq] - X, S.y[sq] - Y) - p.r - 0.5 * F;
        const share = k === G_PD ? 1 : S.kind[sq] ? (m ? 0.35 : 1) : k === 6 || k === 7 ? 0.5 : 0;
        if (share > 0 && sd < W.range && (share === 1 || rng() < share)) { this.fireAt(i, p, sq, k, W, have * per * (p.arc[k * 16 + (rng() * 16 | 0)] || 0.3) * mult, sd); cool[ci] = cd; continue; }
      }
      if (!m) { cool[ci] = 0; continue; }
      let shots = have * per, fired = false;
      const first = (rng() * m) | 0;
      let V = Math.min(m, 6, Math.max(1, Math.ceil(Math.sqrt(shots) * 0.7)));
      let hits = 1; if (many) { const n = this.num[i], v1 = Math.min(V, Math.max(1, Math.ceil(Math.sqrt(shots / n) * 0.7))); hits = (n * v1) / V; } // (each ship's volleys land on ships of their own)
      const each = shots / V;
      for (let v = 0, done = 0; v < m && done < V; v++) {
        const e = this.near[o + ((first + v) % m)];
        if (this.dead[e]) continue;
        const q = this.P[this.design[e]], dx = this.x[e] - X, dy = this.y[e] - Y, D = Math.hypot(dx, dy) || 1, dist = Math.max(0, D - p.r - q.r - 0.5 * (F + this.fr[e]));
        if (dist > W.range) continue;
        const la = Math.atan2(dy, dx) - this.a[i], bin = Math.floor((((la % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI * 16) & 15, open = p.arc[k * 16 + bin];
        done++; if (open <= 0) continue;
        fired = true;
        this.volley(i, t, e, q, k, ty, W, each * open, mult, dist, D, dx, dy, hits);
      }
      cool[ci] = fired ? cd * (0.95 + 0.1 * rng()) : 0.5;
    }
    // Fighter bays
    const bays = (g < 0 ? p.tot[G_BAY] : this.gpool[g + G_BAY]) * (many ? this.num[i] : 1);
    if (bays > 0.4 && (m || (this.tgt[i] >= 0 && this.gapTo(i, this.tgt[i]) < WEAPON[BT.BAY].range + 200))) {
      this.bay[i] -= DT;
      if (this.bay[i] <= 0) { this.bay[i] = WEAPON[BT.BAY].cooldown; for (let u = Math.max(1, Math.round(bays * 3)), q = many ? Math.min(6, this.num[i]) : 1; q > 0; q--) { const o = many ? this.someone(i) : null, m1 = Math.ceil(u / q); u -= m1; if (m1 > 0) this.addSquad(0, t, o ? X + o.x : X, o ? Y + o.y : Y, m1, i); } }
    }
    // Rift engines: all of a ship's open together, as one rift that counts for them all
    const eng = (g < 0 ? p.tot[G_RIFT] : this.gpool[g + G_RIFT]) * (many ? this.num[i] : 1);
    if (eng > 0.5 && this.tick > RIFT_W.charge * 10 && this.endTick < 0) {
      if (!this.riftAt) this.riftAt = new Map();
      const at = this.riftAt.get(i) || 0, e = this.tgt[i];
      if (this.tick >= at && e >= 0 && !this.dead[e] && !this.routedTeams[this.team[e]] && this.gapTo(i, e) < 1100) { this.riftAt.set(i, this.tick + (RIFT_W.charge + RIFT_W.swirl) * 10); this.openRift(i, t, e, Math.max(1, Math.round(eng))); }
    }
  }
  gapTo(i, e) { return Math.hypot(this.x[e] - this.x[i], this.y[e] - this.y[i]) - this.P[this.design[i]].r - this.P[this.design[e]].r - 0.5 * (this.fr[i] + this.fr[e]); }

  volley(i, t, e, q, k, ty, W, shots, mult, dist, D, dx, dy, hits = 1) {
    const rng = this.rng, r = q.r, ev = Math.hypot(this.vx[e], this.vy[e]);
    let n = shots; if (n < 1) { if (rng() > n) return; n = 1; } if (hits > n) hits = n;
    const draw = this.canDraw(k === G_PD ? 0.25 : 1) ? Math.min(k === G_PD || k === 7 ? 2 : 3, Math.max(1, Math.round(Math.sqrt(n) * 0.6))) : 0;
    let dmg = 0, fly = 0, acc = 1;
    switch (k) {
      case 0: dmg = n * W.damage * TUNE.laser; break;
      case 1: fly = dist / W.speed; acc = r / (0.5 * r + 0.05 * dist + 0.22 * ev * fly); dmg = n * W.damage * TUNE.cannon; break;
      case 2: case 5: fly = dist / W.speed; acc = k === 5 ? 0.92 : r / (0.5 * r + 0.25 * ev * Math.min(fly, 6) + 2); dmg = n * TUNE.missile * Math.min(1, r / 9); break;
      case 3: dmg = n * W.damage * TUNE.pd; break;
      case 4: fly = dist / W.speed; acc = r / (0.45 * r + 0.2 * ev * fly); dmg = n * W.damage * TUNE.plasma; break;
      case 6: fly = dist / W.speed; dmg = this.shield[e] > 0 && !this.shDown[e] ? 0 : n * W.damage * Math.min(TUNE.flak, q.nbEdge ||= 1.6 * Math.sqrt(q.blocks)); break;
      case 7: fly = dist / W.speed; acc = r / (0.5 * r + 0.07 * dist + 0.1 * ev * fly); dmg = n * W.damage * TUNE.auto; break;
    }
    dmg *= Math.min(1, acc) * mult;
    const c = Math.cos(this.a[i]), s = Math.sin(this.a[i]), p = this.P[this.design[i]];
    let hx = 0, hy = 0;
    for (let v = 0; v < draw; v++) {
      let lx = (rng() - 0.5) * p.w * 0.8, ly = (rng() - 0.5) * p.h * 0.8;
      if (this.num0[i] > 1) { const o = this.someone(i), ox = o.x, oy = o.y; lx += ox * c + oy * s; ly += oy * c - ox * s; } // (from one of the wing's ships)
      const sx = this.x[i] + lx * c - ly * s, sy = this.y[i] + lx * s + ly * c;
      let qx = (rng() - 0.5) * q.w * 0.7, qy = (rng() - 0.5) * q.h * 0.7;
      if (this.num0[e] > 1) { const o = this.someone(e, true); if (k === 0 || k === G_PD) { const c2 = Math.cos(this.a[e]), s2 = Math.sin(this.a[e]), ox = o.x, oy = o.y; qx += ox * c2 + oy * s2; qy += oy * c2 - ox * s2; } else { qx += o.x; qy += o.y; } }
      if (k === 0 || k === G_PD) this.recBeam(k === 0 ? 0 : 1, t, i, lx, ly, e, qx, qy);
      else {
        hx = this.x[e] + this.vx[e] * fly + qx; hy = this.y[e] + this.vy[e] * fly + qy;
        if (acc < 1 && rng() > acc) { hx += (rng() - 0.5) * r * 6; hy += (rng() - 0.5) * r * 6; }
        const L = Math.hypot(hx - sx, hy - sy), kind = k === 1 ? 0 : k === 2 || k === 5 ? 1 : k === 4 ? 2 : k === 6 ? 5 : 7;
        const ft = Math.max(1, L / W.speed * 10), at = (rng() * 5) | 0;
        this.recShot(kind, t, sx, sy, Math.atan2(hy - sy, hx - sx), ft, 1, at);
        const boom = k === 1 ? 8 : k === 4 ? 5 : k === 6 ? 6 : k === 7 ? -1 : 2;
        if (boom >= 0) this.boomLater(this.tick + at + ft, hx, hy, boom);
      }
    }
    if (dmg <= 0) return;
    if (fly < DT) this.hit(e, dmg, ty, i, t, dx / D, dy / D, k, hits);
    else this.fly[(this.stepN + Math.min(120, Math.round(fly / DT))) & 127].push(e, dmg, ty, i, t, dx / D, dy / D, k, n, hits);
  }

  /** Damage and explosions due this step. */
  land() {
    const L = this.fly[this.stepN & 127];
    for (let o = 0; o < L.length; o += 10) {
      const e = L[o]; if (this.dead[e]) continue;
      let dmg = L[o + 1];
      if (L[o + 7] === 2 || L[o + 7] === 5) { // missiles meet the ship's point defence: about 3 shot down a gun that bears, a volley
        const g = this.goff[e], pd = (g < 0 ? this.P[this.design[e]].tot[G_PD] : this.gpool[g + G_PD]) * 0.5 * this.num[e], n = L[o + 8];
        if (pd > 0.3) { const kill = Math.min(n, pd * 3 * (0.5 + this.rng() * 0.5)); this.wStat[(this.team[e] * W_TYPES + BT.PD) * 3 + 2] += kill; dmg *= 1 - kill / n; if (dmg <= 0) continue; }
      }
      this.hit(e, dmg, L[o + 2], L[o + 3], L[o + 4], L[o + 5], L[o + 6], L[o + 7], L[o + 9]);
    }
    L.length = 0;
  }

  /** One volley's damage into ship e, coming along (ux, uy): shield, then the first live sections on its line. */
  hit(e, dmg, ty, src, team, ux, uy, k = 0, hits = 1) {
    if (this.num0[e] > 1) { this.hitWing(e, dmg, ty, src, team, hits); return; }
    const p = this.P[this.design[e]], t = this.team[e];
    const enemy = team >= 0 && this.foe[team * this.nT + t];
    const tally = (v) => { if (!enemy || !(v > 0)) return; this.lastDamage = this.tick; this.hitBy[e * this.nT + team] += v; this.hitW[e * W_TYPES + ty] += v; this.wStat[(team * W_TYPES + ty) * 3] += v; if (src >= 0) this.dealt[src] += v; };
    if (this.white[e] > 0) { const v = Math.min(this.white[e], dmg); this.white[e] -= v; dmg -= v; tally(v); this.recWhite(e); if (dmg <= 0) return; }
    if (p.cap > 0 && !this.shDown[e] && this.shield[e] > 0) {
      const v = Math.min(this.shield[e], dmg); this.shield[e] -= v; dmg -= v; tally(v);
      if (this.shield[e] <= 0) { this.shield[e] = 0; this.shDown[e] = 1; }
      if (dmg <= 0) return;
    }
    dmg /= (this.hpK[e] || 1) * TUNE.hull;
    const a = this.a[e], c = Math.cos(a), s = Math.sin(a), dx = ux * c + uy * s, dy = -ux * s + uy * c; // along the shot, ship's frame
    if (this.off[e] < 0) this.own(e, p);
    const O = this.off[e], pool = this.pool, { S, sw, sh } = p, rng = this.rng;
    let px = (0.12 + 0.76 * rng()) * p.w, py = (0.12 + 0.76 * rng()) * p.h;
    const back = Math.min(dx > 0 ? px / dx : dx < 0 ? (px - p.w) / dx : 1e9, dy > 0 ? py / dy : dy < 0 ? (py - p.h) / dy : 1e9);
    px -= dx * back; py -= dy * back;
    const st = S * 0.5; let last = -1, found = 0, took = 0;
    for (let q = 0; q < 4 * SECS && dmg > 0.5; q++, px += dx * st, py += dy * st) {
      const gx = Math.floor(px / S), gy = Math.floor(py / S);
      if (gx < 0 || gy < 0 || gx >= sw || gy >= sh) { if (q > 2) break; continue; }
      const sec = gy * sw + gx; if (sec === last) continue; last = sec;
      const h = pool[O + sec]; if (h <= 0) continue;
      const v = Math.min(h, dmg); pool[O + sec] = h - v; dmg -= v; took += v; found++;
      this.worn(e, p, sec, h, h - v, dx, dy);
      if (this.dead[e] || found > 7) break;
    }
    if (!found && !this.dead[e]) { // nothing left on that line: whatever is left nearest
      for (let q = 0; q < p.m; q++) { const sec = (q * 7 + (rng() * p.m | 0)) % p.m, h = pool[O + sec]; if (h > 0) { const v = Math.min(h, dmg); pool[O + sec] = h - v; took += v; this.worn(e, p, sec, h, h - v, dx, dy); break; } }
    }
    this.lost[e] += took; tally(took * (this.hpK[e] || 1));
    if (!this.dead[e] && this.lost[e] > 0.9 * p.hpAll) this.destroy(e);
  }

  /** A ship's own sections and guns, from its first damage on. */
  own(e, p) {
    const F = this.free[this.design[e]];
    let O, G;
    if (F.length) { G = F.pop(); O = F.pop(); }
    else {
      O = this.poolN; this.poolN += p.m; if (this.poolN > this.pool.length) { const b = new Float32Array(Math.max(this.poolN, this.pool.length * 2)); b.set(this.pool); this.pool = b; }
      G = this.gpoolN; this.gpoolN += KX; if (this.gpoolN > this.gpool.length) { const b = new Float32Array(Math.max(this.gpoolN, this.gpool.length * 2)); b.set(this.gpool); this.gpool = b; }
    }
    this.pool.set(p.hp, O); this.gpool.set(p.tot, G); this.off[e] = O; this.goff[e] = G;
  }

  /** Section sec of ship e went from health h0 to h1: what stood in it goes in sixths, and is told to the replay. */
  worn(e, p, sec, h0, h1, dx, dy) {
    const H = p.hp[sec], s0 = Math.floor(STAGES * (1 - h0 / H) + 1e-4), s1 = h1 <= 0 ? STAGES : Math.min(STAGES - 1, Math.floor(STAGES * (1 - h1 / H) + 1e-4));
    if (s1 <= s0) return;
    this.recWorn(e, sec, s1, dx, dy);
    this.lose(e, p, sec, (s1 - s0) / STAGES);
    if (sec === p.hubSec && s1 >= STAGES - 2) { this.destroy(e); return; }
    if (h1 <= 0) { this.recBoomAt(this.x[e], this.y[e], p, sec, this.a[e]); (this.cutUp ||= new Set()).add(e); }
  }
  lose(e, p, sec, f) {
    const G = this.goff[e], o = sec * KX;
    for (let k = 0; k < KX; k++) {
      const v = p.part[o + k]; if (!v) continue;
      const was = this.gpool[G + k], now = Math.max(0, was - v * f); this.gpool[G + k] = now;
      if (k === G_POD) { const b = Math.ceil(was - 1e-3) - Math.ceil(now - 1e-3); if (b > 0) this.podsBurst(e, b); }
      else if (k >= G_ANGEL && k < K) { const b = Math.round(was) - Math.round(now); if (b > 0) this.tearBack(e, 2 + k - G_ANGEL, b); }
    }
  }

  /** Sections no longer joined to the hub break off. */
  breakUp(e) {
    const p = this.P[this.design[e]], O = this.off[e], { sw, sh, m } = p, seen = (this.seen ||= new Uint8Array(SECS * SECS + 64)), q = (this.bq ||= new Int32Array(SECS * SECS + 64));
    if (O < 0 || this.dead[e]) return;
    seen.fill(0, 0, m); let a = 0, b = 0; q[b++] = p.hubSec; seen[p.hubSec] = 1;
    while (a < b) { const s = q[a++], X = s % sw, Y = (s / sw) | 0; for (let d = 0; d < 4; d++) { const nx = X + (d === 0) - (d === 1), ny = Y + (d === 2) - (d === 3); if (nx < 0 || ny < 0 || nx >= sw || ny >= sh) continue; const r = ny * sw + nx; if (!seen[r] && this.pool[O + r] > 0) { seen[r] = 1; q[b++] = r; } } }
    for (let s = 0; s < m; s++) if (!seen[s] && this.pool[O + s] > 0) {
      const h = this.pool[O + s], H = p.hp[s]; this.pool[O + s] = 0; this.lost[e] += h;
      this.R.bkT.push(this.tick + STEP_TICKS); this.R.bkEnt.push(e); this.R.bkSec.push(s);
      this.lose(e, p, s, 1 - Math.floor(STAGES * (1 - h / H) + 1e-4) / STAGES);
    }
  }

  destroy(e) {
    if (this.dead[e]) return;
    const p = this.P[this.design[e]], G = this.goff[e], t = this.team[e];
    this.dead[e] = 1; this.num[e] = 0; this.t1[e] = this.tick + 1 + ((this.rng() * STEP_TICKS) | 0); this.teamAlive[t]--;
    if (this.flag[e]) { this.teleports.push([e, this.t1[e]]); this.recBoom(this.x[e], this.y[e], 13, this.t1[e] - this.tick); }
    const pods = G < 0 ? p.tot[G_POD] : this.gpool[G + G_POD];
    if (pods > 0.2 && !this.flag[e]) this.podsBurst(e, Math.ceil(pods - 1e-3));
    for (let k = 0; k < 3; k++) if (p.tot[G_ANGEL + k] > 0) this.tearBack(e, 2 + k, 1e9);
    if (this.off[e] >= 0) { this.free[this.design[e]].push(this.off[e], G); this.off[e] = -1; this.goff[e] = -1; } // (its block goes to the next ship hit)
  }

  // ---------------------------------------------------------------- squadrons: fighters, horrors, the three creatures
  initSquads() {
    const m = 1024; this.Sq = { n: 0, cap: m };
    for (const [k, T] of [['x', Float32Array], ['y', Float32Array], ['vx', Float32Array], ['vy', Float32Array], ['hp', Float32Array], ['born', Float32Array], ['cool', Float32Array], ['n', Int32Array], ['team', Uint8Array], ['kind', Uint8Array], ['tgt', Int32Array], ['foe', Int32Array], ['src', Int32Array], ['vis', Int32Array]]) this.Sq[k === 'n' ? 'num' : k] = new T(m);
    this.sqAny = new Uint8Array(MAX_TEAMS); this.sqMap = new Map(); this.hSq = -1; this.drawn = []; this.drawnN = 0;
    this.room = this.wings ? 7000 : 9000; this.showN = new Int32Array(this.nT * 5); this.places = null; this.part = null; this.showRng = mulberry32((this.n * 7919 + 31) >>> 0);
  }
  addSquad(kind, team, x, y, num, src, born = false) {
    const S = this.Sq;
    if (S.n > 24000) { for (let q = 0; q < 40; q++) { const j = (this.rng() * S.n) | 0; if (S.kind[j] === kind && S.team[j] === team && S.num[j] > 0) { S.num[j] += num; this.counted(kind, num); return; } } }
    if (S.n === S.cap) { S.cap *= 2; for (const k in S) if (ArrayBuffer.isView(S[k])) { const b = new S[k].constructor(S.cap); b.set(S[k]); S[k] = b; } }
    const j = S.n++, C = CREATURE[kind], a = this.rng() * TWO_PI;
    S.x[j] = x; S.y[j] = y; S.vx[j] = Math.cos(a) * 10; S.vy[j] = Math.sin(a) * 10; S.hp[j] = C ? C.hp : FIGHTER.hp; S.num[j] = num; S.team[j] = team; S.kind[j] = kind; S.tgt[j] = -1; S.foe[j] = -1; S.src[j] = src; S.born[j] = this.tick; S.cool[j] = 0; S.vis[j] = -1;
    this.counted(kind, num);
    // How many of it are drawn: every one while there are few, a handful of a big squadron, a fair share when there are too many (planShown).
    const big = C ? 6 : 5, key = team * 5 + kind, v = !this.places ? Math.min(num, this.room <= this.drawnN ? 0 : big, Math.max(1, this.room - this.drawnN))
      : born ? Math.min(Math.floor(Math.min(num, big) * this.part[key] + this.showRng()), Math.max(0, this.placesFor(key))) : Math.min(num, big, Math.max(0, this.placesFor(key)));
    this.drawn[j] = null; if (v > 0) this.show(j, v, this.rng, born);
  }
  /** Draw v of pack j from now on. */
  show(j, v, rng, born) {
    const S = this.Sq, kind = S.kind[j], team = S.team[j], C = CREATURE[kind], x = S.x[j], y = S.y[j], L = [];
    for (let q = 0; q < v; q++) {
      const ox = (rng() - 0.5) * (C ? 14 + 10 * v : 16), oy = (rng() - 0.5) * (C ? 14 + 10 * v : 16);
      L.push(this.recShot(C ? C.shot : 4, team, x + ox, y + oy, 0, 0, 0, 0), ox, oy);
      if (C && C.born && (kind === 1 || born)) this.recBoom(x + ox, y + oy, C.born, 1);
    }
    this.drawn[j] = L; S.vis[j] = v; this.drawnN += v; this.showN[team * 5 + kind] += v;
  }
  /**
   * Who is drawn when there are more fighters and horrors than can be (owner, 31 Dec 2026: 1,292,348 Auroras in a battle and not one to be seen: the
   * places went to whoever came first). The places are shared evenly between the kinds of each side, what one doesn't need going to the
   * others, and a kind's places are spread over all its packs. Battles with room for all of them have no plan (places null) and are as before.
   */
  planShown() {
    const want = new Float64Array(this.nT * 5), cap = this.room;
    for (let i = 0; i < this.n; i++) { const p = this.P[this.design[i]], t = this.team[i] * 5; for (let k = 0; k < 3; k++) want[t + 2 + k] += Math.min(6, Math.round(p.tot[G_ANGEL + k]) * this.num[i]); if (p.tot[G_BAY] > 0) want[t] += Math.min(30, p.tot[G_BAY] * 3 * this.num[i]); }
    for (let t = 0; t < this.nT; t++) want[t * 5] = Math.min(want[t * 5], cap * 0.12); // (fighters and pod horrors come later: some places kept for them)
    if (this.hT >= 0) want[this.hT * 5 + 1] = cap * 0.15;
    if (want.reduce((a, b) => a + b, 0) <= cap) return;
    this.places = new Float64Array(want.length); let left = cap, L = [...want.keys()].filter((k) => want[k] > 0).sort((a, b) => want[a] - want[b]);
    L.forEach((k, q) => { const v = Math.min(want[k], left / (L.length - q)); this.places[k] = v; left -= v; });
    this.part = this.places.map((v, k) => (want[k] > 0 ? Math.min(1, v / want[k]) : 0));
  }
  /** Places left for a kind of a side: its own, or whatever nobody else has kept. */
  placesFor(key) { let kept = 0; const P = this.places, N = this.showN; for (let k = 0; k < P.length; k++) if (k !== key && P[k] > N[k]) kept += P[k] - N[k]; return Math.floor(Math.min(this.room - this.drawnN, Math.max(P[key] - N[key], this.room - this.drawnN - kept))); }
  /** At the start, then every 10 s: places not taken, or freed by the dead, go to packs not drawn yet. */
  showMore(most = Math.ceil(this.room * 0.03), tries = 1500, born = false) {
    const S = this.Sq, rng = this.showRng;
    for (let q = 0; q < tries && most > 0 && S.n; q++) { const j = (rng() * S.n) | 0; if (S.num[j] <= 0 || this.drawn[j]) continue; const v = Math.min(S.num[j], 2, most, this.placesFor(S.team[j] * 5 + S.kind[j])); if (v > 0) { this.show(j, v, rng, born); most -= v; } }
  }
  counted(kind, num) { if (kind === 1) { this.hSpawned += num; this.hN += num; } else if (kind === 2) this.aSpawned += num; else if (kind === 3) this.dSpawned += num; else if (kind === 4) this.wSpawned += num; }
  /** Num of squadron j gone (shot down, or torn back). */
  cull(j, k) {
    const S = this.Sq; k = Math.min(k, S.num[j]); if (k <= 0) return; S.num[j] -= k; if (S.kind[j] === 1) this.hN -= k;
    const L = this.drawn[j]; if (!L) return;
    const C = CREATURE[S.kind[j]], keep = S.num[j] <= 0 ? 0 : Math.min(L.length / 3, S.num[j]);
    while (L.length / 3 > keep) { const oy = L.pop(), ox = L.pop(), rec = L.pop(), at = (this.rng() * 5) | 0; this.recPoint(rec, S.x[j] + ox, S.y[j] + oy, this.tick + at); this.R.shotHit.a[rec] = 2; this.R.shotFlight.a[rec] = Math.min(65535, (this.tick - S.born[j]) * 10); this.drawnN--; this.showN[S.team[j] * 5 + S.kind[j]]--; if (C) this.recBoom(S.x[j] + ox, S.y[j] + oy, C.dies, at); }
  }
  tearBack(e, kind, num) { const S = this.Sq; for (let j = 0; j < S.n && num > 0; j++) if (S.kind[j] === kind && S.src[j] === e && S.num[j] > 0) { const k = Math.min(num, S.num[j]); this.cull(j, k); num -= k; } }
  podsBurst(e, num, x = this.x[e], y = this.y[e]) { // each lets out a horror and bursts over everyone near
    this.recBoom(x, y, 16, 1);
    if (this.endTick < 0 && this.hT >= 0) this.addSquad(1, this.hT, x, y, num, -1);
    this.splashAll(x, y, 180, num * 160 * 150 * 0.5, BT.HORROR, this.team[e], e);
  }
  /** `total` damage shared out over the ships within r of a place, anyone's. */
  splashAll(x, y, r, total, ty, team, src) {
    const c0 = Math.max(0, Math.floor((x - r - this.gx0) / this.cell)), c1 = Math.min(this.gw - 1, Math.floor((x + r - this.gx0) / this.cell)), d0 = Math.max(0, Math.floor((y - r - this.gy0) / this.cell)), d1 = Math.min(this.gh - 1, Math.floor((y + r - this.gy0) / this.cell));
    const L = [];
    for (let t = 0; t < this.nT; t++) if (this.listN[t]) for (let b = d0; b <= d1; b++) for (let a = c0; a <= c1; a++) { const G = this.g[t], c = b * this.gw + a; for (let q = G.start[c]; q < G.start[c + 1] && L.length < 400; q++) { const e = G.item[q]; if (!this.dead[e] && Math.hypot(this.x[e] - x, this.y[e] - y) < r + this.P[this.design[e]].r + this.fr[e]) L.push(e); } }
    if (!L.length) return;
    const inside = (e) => { const f = this.fr[e]; return f > 0 ? this.num[e] * Math.min(1, (r / f) ** 2) : 1; }; // (ships of it: a wing can be wider than the blast)
    let sum = 0; for (const e of L) sum += this.P[this.design[e]].r * inside(e);
    const area = Math.min(1, (2.2 * sum) / (TWO_PI * r)); // what flies off between the ships hits nobody
    for (const e of L) { const dx = this.x[e] - x, dy = this.y[e] - y, d = Math.hypot(dx, dy) || 1; const n = inside(e); this.hit(e, (total * area * this.P[this.design[e]].r * n) / sum, ty, src, team, dx / d, dy / d, 0, n); }
  }
  squadNear(x, y, t, r) {
    const S = this.Sq, cx = Math.floor(x / 300), cy = Math.floor(y / 300); let best = -1, bd = r * r;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = this.sqMap.get((cx + a) * 65536 + cy + b); if (!L) continue; const s = (this.rng() * L.length) | 0; for (let q = 0; q < L.length && q < 10; q++) { const j = L[(s + q) % L.length]; if (S.num[j] <= 0 || !this.foe[t * this.nT + S.team[j]]) continue; const d = (S.x[j] - x) ** 2 + (S.y[j] - y) ** 2; if (d < bd) { bd = d; best = j; } } }
    return best;
  }
  /** Ship i's guns of type k at a squadron or pack. */
  fireAt(i, p, j, k, W, shots, dist) {
    const S = this.Sq, C = CREATURE[S.kind[j]], rng = this.rng;
    let dmg = k === 0 ? (C ? W.damage : Math.min(shots, S.num[j]) && FIGHTER.hp * 0.9) : k === G_PD ? W.fighterDamage : k === 6 ? (C ? W.damage * 8 : W.fighterDamage * Math.min(4, S.num[j])) : k === 2 || k === 5 ? (C ? 600 : 100) : W.damage;
    const acc = k === 0 || k === G_PD || k === 6 ? 0.8 : C ? 0.5 : 0.12;
    dmg *= shots * acc;
    this.wStat[(this.team[i] * W_TYPES + GUNS[k]) * 3 + 1] += dmg; this.lastDamage = this.tick;
    this.hurtSquad(j, dmg);
    if (this.canDraw(k === G_PD ? 0.4 : 1)) {
      let lx = (rng() - 0.5) * p.w * 0.8, ly = (rng() - 0.5) * p.h * 0.8;
      if (this.num0[i] > 1) { const o = this.someone(i), ox = o.x, oy = o.y, c = Math.cos(this.a[i]), s = Math.sin(this.a[i]); lx += ox * c + oy * s; ly += oy * c - ox * s; }
      if (k === 0 || k === G_PD) this.recBeam(k === 0 ? 0 : 1, this.team[i], i, lx, ly, -1, S.x[j] + (rng() - 0.5) * 14, S.y[j] + (rng() - 0.5) * 14);
      else { const c = Math.cos(this.a[i]), s = Math.sin(this.a[i]), sx = this.x[i] + lx * c - ly * s, sy = this.y[i] + lx * s + ly * c, L = Math.hypot(S.x[j] - sx, S.y[j] - sy), ft = Math.max(1, (L / W.speed) * 10); this.recShot(k === 1 ? 0 : k === 4 ? 2 : k === 6 ? 5 : k === 7 ? 7 : 1, this.team[i], sx, sy, Math.atan2(S.y[j] - sy, S.x[j] - sx), ft, 1, 0); if (k !== 7) this.boomLater(this.tick + ft, S.x[j], S.y[j], k === 1 ? 8 : k === 4 ? 5 : k === 6 ? 6 : 2); }
    }
  }
  hurtSquad(j, dmg) {
    const S = this.Sq, full = CREATURE[S.kind[j]]?.hp || FIGHTER.hp; if (S.num[j] <= 0) return;
    if (dmg < S.hp[j]) { S.hp[j] -= dmg; return; }
    dmg -= S.hp[j]; const k = 1 + Math.floor(dmg / full); S.hp[j] = full - (dmg % full); this.cull(j, k);
  }
  stepSquads() {
    const S = this.Sq, rng = this.rng, rec = this.stepN % (this.wings ? 3 : 2) === 0;
    this.sqMap.clear(); this.sqAny.fill(0); let m = 0; const D = this.drawn;
    for (let j = 0; j < S.n; j++) { // (the dead ones out, the rest filed by place)
      if (S.num[j] <= 0) { D[j] = null; continue; }
      if (m !== j) { for (const k in S) if (ArrayBuffer.isView(S[k])) S[k][m] = S[k][j]; D[m] = D[j]; }
      const key = Math.floor(S.x[m] / 300) * 65536 + Math.floor(S.y[m] / 300), L = this.sqMap.get(key); if (L) L.push(m); else this.sqMap.set(key, [m]);
      for (const t of this.foes[S.team[m]]) this.sqAny[t] = 1;
      m++;
    }
    S.n = m; D.length = m; this.hSq = -1;
    for (let j = 0; j < m; j++) {
      if (S.num[j] <= 0) continue;
      const kind = S.kind[j], C = CREATURE[kind], t = S.team[j], sp = C ? C.speed : FIGHTER.speed, range = C ? C.range : FIGHTER.range, X = S.x[j], Y = S.y[j];
      if (kind === 1 && (this.hSq < 0 || rng() < 0.02)) this.hSq = j;
      let e = S.tgt[j];
      if (e < 0 || this.dead[e] || rng() < 0.04) { e = S.tgt[j] = this.shipNear(X, Y, t); }
      // Fighters take on fighters that come close; everything takes on enemy creatures.
      let f = this.sqAny[t] && (j + this.stepN) % 2 === 0 ? this.squadNear(X, Y, t, 110) : -1;
      if (f === j) f = -1;
      let gx = X + S.vx[j], gy = Y + S.vy[j], hold = 0;
      if (f >= 0) { gx = S.x[f]; gy = S.y[f]; hold = 15; } else if (e >= 0) { const r = this.P[this.design[e]].r; gx = this.x[e]; gy = this.y[e]; hold = r + (C ? (kind === 1 ? 45 : kind === 3 ? 35 : 8) : 18); }
      let dx = gx - X, dy = gy - Y; const d = Math.hypot(dx, dy) || 1, k = Math.max(-1, Math.min(1, (d - hold) / 25)), side = j & 1 ? 1 : -1;
      const wx = (dx / d) * k - (dy / d) * side * (1 - 0.6 * Math.abs(k)), wy = (dy / d) * k + (dx / d) * side * (1 - 0.6 * Math.abs(k)), far = d > 1200 ? 4 : 1;
      S.vx[j] += (wx * sp * far - S.vx[j]) * 0.45; S.vy[j] += (wy * sp * far - S.vy[j]) * 0.45; S.x[j] = X + S.vx[j] * DT; S.y[j] = Y + S.vy[j] * DT;
      if (f >= 0 && d < range + 25) { const dmg = S.num[j] * (C ? C.dps * 0.5 : FIGHTER.damage * 0.7) * DT; this.wStat[(t * W_TYPES + (C ? C.w : BT.BAY)) * 3 + 1] += dmg; this.hurtSquad(f, dmg); }
      else if (e >= 0 && d < hold + range * 0.6 + 12) {
        const dmg = S.num[j] * (C ? C.dps * TUNE.creature : FIGHTER.damage * TUNE.fighter) * DT; // (a pack spreads out over a few hulls when its mark is small)
        this.hit(e, dmg, C ? C.w : BT.BAY, S.src[j], t, dx / d, dy / d, 0, S.num[j]);
        if (D[j] && this.canDraw(C ? 1 : 0.4)) this.drawStrike(kind, t, D[j], S.x[j], S.y[j], e);
      }
      if (rec && D[j]) for (let q = 0; q < D[j].length; q += 3) { // where each one drawn is: loosely round the middle, changing places
        D[j][q + 1] += (rng() - 0.5) * 9; D[j][q + 2] += (rng() - 0.5) * 9; const lim = C ? 30 + 6 * D[j].length : 16; if (Math.abs(D[j][q + 1]) > lim) D[j][q + 1] *= 0.7; if (Math.abs(D[j][q + 2]) > lim) D[j][q + 2] *= 0.7;
        this.recPoint(D[j][q], S.x[j] + D[j][q + 1], S.y[j] + D[j][q + 2], this.tick + STEP_TICKS);
      }
    }
  }
  drawStrike(kind, t, L, x, y, e) {
    const q = ((this.rng() * (L.length / 3)) | 0) * 3, sx = x + L[q + 1], sy = y + L[q + 2], P = this.P[this.design[e]], c = Math.cos(this.a[e]), s = Math.sin(this.a[e]);
    const lx = (this.rng() - 0.5) * P.w * 0.7, ly = (this.rng() - 0.5) * P.h * 0.7, hx = this.x[e] + lx * c - ly * s, hy = this.y[e] + lx * s + ly * c, a = Math.atan2(hy - sy, hx - sx), D = Math.hypot(hx - sx, hy - sy);
    if (kind === 0) { this.recBeam(3, t, -1, sx, sy, -1, hx, hy); return; }
    if (kind === 2) { this.recBeam(6, t, -1, sx, sy, -1, sx + Math.cos(a) * Math.min(D, 22), sy + Math.sin(a) * Math.min(D, 22)); return; }
    const [sk, v, boom] = kind === 1 ? [8, RIFT_W.speed, 12] : kind === 3 ? [12, DRAGON.fire, 19] : [14, WITCH.hex, 24];
    for (let u = 0; u < (kind === 3 ? 4 : 2); u++) { const ft = Math.max(1, (D / v) * 10), b = a + (this.rng() - 0.5) * 0.2; this.recShot(sk, t, sx, sy, b, ft, 1, u); this.boomLater(this.tick + u + ft, sx + Math.cos(b) * D, sy + Math.sin(b) * D, boom); }
  }
  shipNear(X, Y, t) {
    const cx = Math.floor((X - this.gx0) / this.cell), cy = Math.floor((Y - this.gy0) / this.cell), rng = this.rng;
    for (let r = 0; r <= 4; r++) {
      const s = (rng() * 8 * r) | 0, m = r ? 8 * r : 1;
      for (let q = 0; q < m; q++) { const u = (q + s) % m, sd = r ? (u / (2 * r)) | 0 : 0, k = r ? u % (2 * r) : 0; const gx = cx + (r ? (sd === 0 ? -r + k : sd === 1 ? r : sd === 2 ? r - k : -r) : 0), gy = cy + (r ? (sd === 0 ? -r : sd === 1 ? -r + k : sd === 2 ? r : r - k) : 0); if (gx < 0 || gy < 0 || gx >= this.gw || gy >= this.gh) continue; const c = gy * this.gw + gx; for (const f of this.foes[t]) { if (!this.listN[f] || (r > 1 && this.routedTeams[f])) continue; const G = this.g[f], a = G.start[c], b = G.start[c + 1]; if (b > a) { const e = G.item[a + ((rng() * (b - a)) | 0)]; if (!this.dead[e]) return e; } } }
    }
    let best = -1, bd = Infinity;
    for (const f of this.foes[t]) { const L = this.lists[f], n = this.listN[f]; for (let q = 0; q < 8 && n; q++) { const e = L[(rng() * n) | 0]; if (this.dead[e]) continue; const d = (this.x[e] - X) ** 2 + (this.y[e] - Y) ** 2; if (d < bd) { bd = d; best = e; } } }
    return best;
  }

  // ---------------------------------------------------------------- rifts
  openRift(i, t, e, eng) {
    const x = this.x[e] + (this.rng() - 0.5) * 60, y = this.y[e] + (this.rng() - 0.5) * 60, R = this.R;
    let rec = -1;
    if ((this.riftsDrawn |= 0) < 1500) { this.riftsDrawn++; rec = R.rfT0.push(this.tick + 1); R.rfT1.push(65535); R.rfX.push(x * EV_Q); R.rfY.push(y * EV_Q); R.rfN.push(this.riftsDrawn < 200 ? 220 : 60); R.rfSeed.push((this.rng() * 65535) | 0); R.rfTeam.push(t); R.rfEnd.push(0); R.rfSrc.push(i); R.rfLX.push(0); R.rfLY.push(0); }
    this.rifts.push({ x, y, t, i, eng, rec, end: this.tick + RIFT_W.swirl * 10 });
  }
  stepRifts() {
    let m = 0;
    for (const r of this.rifts) {
      const W = RIFT_W, all = r.eng * W.count * W.damage * W.splash ** 2 * TUNE.rift;
      this.splashAll(r.x, r.y, W.radius, (all * 0.4 * DT) / W.swirl, BT.RIFT, r.t, r.i);
      if (this.tick < r.end && this.endTick < 0) { this.rifts[m++] = r; continue; }
      if (r.rec >= 0) { this.R.rfT1.a[r.rec] = this.tick; this.R.rfEnd.a[r.rec] = this.endTick < 0 ? 0 : 2; }
      if (this.endTick >= 0) continue;
      this.splashAll(r.x, r.y, W.radius + 260, all * 0.6, BT.RIFT, r.t, r.i); this.recBoom(r.x, r.y, 11, 1);
      if (r.rec >= 0) for (let q = 0; q < 50; q++) { const a = this.rng() * TWO_PI; this.recShot(8, r.t, r.x + Math.cos(a) * 40, r.y + Math.sin(a) * 40, a, 20 + this.rng() * 60, 0, (this.rng() * 5) | 0); }
      if (this.hT >= 0) for (let left = r.eng * HORROR.rift; left > 0; left -= 12) this.addSquad(1, this.hT, r.x + (this.rng() - 0.5) * 120, r.y + (this.rng() - 0.5) * 120, Math.min(12, left), -1);
    }
    this.rifts.length = m;
  }

  /** Every 30 s each creature lays its gift on a ship near it: Aurora a white shield, Inferno fury on a friend, Umbra a curse on an enemy. */
  boons() {
    const S = this.Sq;
    for (let j = 0; j < S.n; j++) {
      const k = S.kind[j]; if (k < 2 || S.num[j] <= 0) continue;
      if (this.tick - S.born[j] < 50 || ((this.tick - S.born[j] - 50) % 300) >= STEP_TICKS) continue;
      const t = S.team[j], T = k === 4 ? this.foes[t].filter((f) => f !== this.hT) : [t];
      for (let q = 0, given = 0; q < 40 * S.num[j] && q < 4000 && given < S.num[j]; q++) {
        const f = T[(this.rng() * T.length) | 0], n = f === undefined ? 0 : this.listN[f]; if (!n) continue;
        const e = this.lists[f][(this.rng() * n) | 0]; if (this.dead[e] || this.fx[e] || this.white[e] > 0 || Math.hypot(this.x[e] - S.x[j], this.y[e] - S.y[j]) > SUPPORT.dragon.aura * 2) continue;
        given++; if (this.num0[e] > 1 && this.rng() * this.num[e] > 1) continue; // (a gift is for one ship: a wing gets it as often as one of its ships would)
        if (k === 2) { this.white[e] = ANGEL.shield; this.recWhite(e); } else { this.fx[e] = k === 3 ? 1 : 2; this.R.fxT.push(this.tick + 1); this.R.fxEnt.push(e); this.R.fxK.push(this.fx[e]); }
      }
    }
  }

  // ---------------------------------------------------------------- one step
  step() {
    if (this.done) return false;
    const t0 = performance.now();
    this.stepN = this.tick / STEP_TICKS;
    this.budget();
    this.buildGrids();
    // each side: where it is, what it is worth
    this.worthNow.fill(0); this.cx.fill(0); this.cy.fill(0); if (this.hasCargo) this.guns.fill(0);
    for (let q = 0; q < this.liveN; q++) { const i = this.live[q], t = this.team[i], p = this.P[this.design[i]]; this.worthNow[t] += p.worth * this.num[i]; this.cx[t] += this.x[i]; this.cy[t] += this.y[i]; if (this.hasCargo && this.canFire(i, p)) this.guns[t]++; }
    for (let t = 0; t < this.nT; t++) if (this.listN[t]) { this.cx[t] /= this.listN[t]; this.cy[t] /= this.listN[t]; }
    if (this.hT >= 0) this.worthNow[this.hT] = this.hN * HORROR.worth;
    const every = this.liveN > 150000 || this.wings ? 10 : 5, W = !!this.wings;
    for (let q = 0; q < this.liveN; q++) {
      const i = this.live[q], p = this.P[this.design[i]], tg = this.tgt[i];
      if (W && this.away[i] && ((i + this.stepN) & 3) && !this.fixed[i]) { this.x[i] += this.vx[i] * DT; this.y[i] += this.vy[i] * DT; continue; } // (nobody within 1,500 blocks: it thinks every other second)
      if ((q + this.stepN) % every === 0 || tg < 0 || this.dead[tg]) this.look(i, Math.min(p.rMax, 900) + p.r + 60 + this.fr[i]);
      if (!this.fixed[i]) this.move(i, p);
      if (p.cap > 0) {
        const g = this.goff[i], u = g < 0 ? p.tot[X_SHIELD] : Math.floor(this.gpool[g + X_SHIELD] + 0.02);
        if (u < 1) { if (this.shield[i] > 0) this.shield[i] = 0; this.shDown[i] = 1; }
        else { const nn = this.num[i], cap = g < 0 ? p.cap * nn : shieldCap(u); if (this.shield[i] < cap || this.shDown[i]) { this.shield[i] = Math.min(cap, this.shield[i] + (g < 0 ? p.reg * nn : shieldRegen(u)) * DT); if (this.shDown[i] && this.shield[i] >= SHIELD.restart * cap) this.shDown[i] = 0; } }
        const v = this.shDown[i] ? 0 : Math.min(255, Math.ceil((255 * this.shield[i]) / (p.cap * this.num[i])));
        if (v !== this.shQ[i] && (Math.abs(v - this.shQ[i]) >= 24 || v === 0 || this.shQ[i] === 0)) { this.R.shT.push(this.tick + 1); this.R.shEnt.push(i); this.R.shV.push(v); this.shQ[i] = v; }
      }
    }
    for (let q = 0; q < this.liveN; q++) { const i = this.live[q]; if (!this.dead[i] && !(W && this.away[i] && ((i + this.stepN) & 3))) { const p = this.P[this.design[i]]; if (p.armed) this.fire(i, p); } }
    this.land();
    if (this.bursts.length) { const L = this.bursts; this.bursts = []; for (let o = 0; o < L.length; o += 5) this.podsBurst(L[o + 4], L[o + 2], L[o], L[o + 1]); }
    this.stepSquads(); if (this.places && this.stepN % 20 === 0) this.showMore();
    if (this.rifts.length) this.stepRifts();
    if (this.aSpawned + this.dSpawned + this.wSpawned) this.boons();
    if (this.cutUp) { for (const e of this.cutUp) this.breakUp(e); this.cutUp = null; }
    if (this.hasCargo && this.stepN % 2 === 0) this.escapes();
    let m = 0; for (let q = 0; q < this.liveN; q++) { const i = this.live[q]; if (!this.dead[i]) this.live[m++] = i; } this.liveN = m;
    this.flushDrawn();
    this.tick += STEP_TICKS;
    if (this.tick % this.TE === 0) this.recTracks();
    if (this.hT >= 0 && this.tick % 10 === 0) this.hCount.push(this.hN);
    this.over();
    this.perf.ticks += STEP_TICKS; this.perf.ms += performance.now() - t0;
    return !this.done;
  }

  /** The same endings as battle.js: nobody left to fight, a rout by value, a minute with no damage, the time limit. */
  over() {
    const nT = this.nT, W = new Float64Array(nT); let newRout = -1;
    for (let q = 0; q < this.liveN; q++) { const i = this.live[q]; if (!this.cargo[i] || this.canFire(i, this.P[this.design[i]])) W[this.team[i]] += this.P[this.design[i]].worth * this.num[i]; }
    if (this.hT >= 0) W[this.hT] = this.hN * HORROR.worth;
    if (this.endTick < 0) for (let t = 0; t < nT; t++) {
      if (!this.teamAlive[t] || this.routedTeams[t] || this.cargoTeam[t] || t === this.hT || W[t] >= 0.2 * this.worth0[t]) continue;
      let foes = 0, friends = 0; for (let o = 0; o < nT; o++) if (!this.routedTeams[o]) { if (this.foe[t * nT + o]) foes += W[o]; else friends += W[o]; }
      if (foes > 2 * friends) { this.routedTeams[t] = 1; if (newRout < 0) newRout = t; if (this.routed < 0) this.routed = t; }
    }
    const inF = (t) => (t === this.hT ? this.hN > 0 : this.teamAlive[t] > 0 && !this.routedTeams[t]);
    let fighting = false; for (let t = 0; t < nT && !fighting; t++) if (inF(t)) for (const o of this.foes[t]) if (inF(o)) { fighting = true; break; }
    const stalled = this.tick > 300 && this.tick - Math.max(this.lastDamage, this.lastClosing) > 600;
    if (this.endTick < 0 && (!fighting || stalled || this.tick >= this.maxTicks)) { this.endTick = this.tick + 40; this.endReason = !fighting ? (newRout >= 0 ? 'rout' : 'destroyed') : stalled ? 'stalled' : 'time'; }
    if (this.endTick >= 0 && this.tick >= this.endTick) { this.done = true; this.finish(); }
  }

  /** Merchant ships out of the pirates' reach get away (battle.js escapeMerchants). */
  escapes() {
    for (let q = 0; q < this.liveN; q++) {
      const i = this.live[q]; if (!this.cargo[i] || this.dead[i]) continue; const p = this.P[this.design[i]]; if (this.canFire(i, p)) continue;
      let near = Infinity, reach = false;
      for (let k = 0; k < this.nearN[i]; k++) { const e = this.near[i * 6 + k]; if (this.dead[e]) continue; const d = this.gapTo(i, e); near = Math.min(near, d); if (d < Math.max(this.P[this.design[e]].rMax, 300) + 50) reach = true; }
      if (near === Infinity) { const e = this.tgt[i]; if (e < 0 || this.dead[e]) continue; near = this.gapTo(i, e); }
      if (this.escFrom[i] < 0) { this.escFrom[i] = Math.max(150, Math.min(near, 2000)); this.escT[i] = -1; continue; }
      if (reach) this.escT[i] = 0; else if (this.escT[i] >= 0) this.escT[i] += 2 * DT;
      if (near - this.escFrom[i] < 400 && this.escT[i] < 20) continue;
      this.escaped[i] = 1; this.dead[i] = 1; this.t1[i] = this.tick + 1; this.teamAlive[this.team[i]]--; this.teleports.push([i, this.tick + 1]); this.recBoom(this.x[i], this.y[i], 13, 1);
    }
  }

  run(on) { while (this.step()) if (on && this.stepN % 10 === 0) on(this); return this; }

  /** Afterwards: each ship as readBattle and battleBalance ask for it. */
  finish() {
    const n = this.n, self = this, one = { dead: false, escaped: false, cargo: false, armed: true, cargoLeft: 0, vatsLeft: 0 };
    this.byId = new Proxy([], { get(_, k) { // one object lent out again and again: 700,000 of them would be 100 MB for nothing
      if (k === 'length') return n;
      const i = Number(k), p = self.P[self.design[i]], g = self.goff[i];
      one.dead = !!self.dead[i]; one.escaped = !!self.escaped[i]; one.cargo = !!self.cargo[i]; one.armed = !one.dead && (!one.cargo || self.canFire(i, p));
      one.cargoLeft = !one.dead || one.escaped ? (g < 0 ? p.tot[X_CARGO] : self.gpool[g + X_CARGO]) : 0; one.vatsLeft = !one.dead || one.escaped ? (g < 0 ? p.tot[X_VAT] : self.gpool[g + X_VAT]) : 0;
      return one;
    } });
  }

  // ---------------------------------------------------------------- the replay
  initRecorder() {
    const C = (T) => new Col(T), u8 = Uint8Array, u16 = Uint16Array, u32 = Uint32Array, i16 = Int16Array, i32 = Int32Array;
    this.R = { sdT: C(u16), sdEnt: C(u32), sdSec: C(u16), bkT: C(u16), bkEnt: C(u32), bkSec: C(u16),
      shotT0: C(u16), shotFlight: C(u16), shotX: C(i32), shotY: C(i32), shotAng: C(u16), shotHit: C(u8), shotTeam: C(u8), shotKind: C(u8),
      lasT: C(u16), lasX: C(i32), lasY: C(i32), lasAng: C(u16), lasLen: C(u16), lasKind: C(u8), lasTeam: C(u8), lasHit: C(u8), lasSrc: C(u32), lasDst: C(u32), lasSX: C(i16), lasSY: C(i16), lasDX: C(i16), lasDY: C(i16),
      expT: C(u16), expX: C(i32), expY: C(i32), expS: C(u8), gmRec: C(u32), gmT: C(u32), gmX: C(i32), gmY: C(i32), shT: C(u16), shEnt: C(u32), shV: C(u8), wsT: C(u16), wsEnt: C(u32), wsV: C(u8), fxT: C(u16), fxEnt: C(u32), fxK: C(u8),
      rfT0: C(u16), rfT1: C(u16), rfX: C(i32), rfY: C(i32), rfN: C(u16), rfSeed: C(u16), rfTeam: C(u8), rfEnd: C(u8), rfSrc: C(u32), rfLX: C(i16), rfLY: C(i16) };
    this.TE = 10; this.tracks = []; this.beams = [[], [], [], [], []]; this.booms = [[], [], [], [], []]; this.later = Array.from({ length: 256 }, () => []);
    this.want = 0; this.wantLast = 1; this.allow = 12000; this.p = 1;
    for (let i = 0; i < this.n; i++) if (this.shQ[i]) { this.R.shT.push(0); this.R.shEnt.push(i); this.R.shV.push(255); }
  }
  /** How much of the shooting is drawn: all of it in a skirmish, a share of it when thousands fire at once (never the damage, only the picture). */
  budget() { const drawn = this.R.shotT0.n + this.R.lasT.n; this.allow = this.wings ? Math.max(900, 12000 * Math.exp(-drawn / 1.5e6)) : Math.max(1500, 16000 * Math.exp(-drawn / 3e6)); this.p = Math.min(1, this.allow / Math.max(1, this.want)); this.want = 0; }
  canDraw(w) { this.want += w; return this.rng() < this.p * w; }
  recShot(kind, team, x, y, ang, ft, hit, at) {
    const R = this.R, i = R.shotT0.push(this.tick + at); R.shotFlight.push(Math.min(65535, Math.round(ft * (kind === 7 ? 100 : 10)))); R.shotX.push(Math.round(x * EV_Q)); R.shotY.push(Math.round(y * EV_Q));
    R.shotAng.push(Math.round((((ang % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI * 65536) & 65535); R.shotHit.push(hit); R.shotTeam.push(team); R.shotKind.push(kind); return i;
  }
  recPoint(rec, x, y, t) { const R = this.R; R.gmRec.push(rec); R.gmT.push(t * 10); R.gmX.push(Math.round(x * EV_Q)); R.gmY.push(Math.round(y * EV_Q)); }
  recBeam(kind, team, src, sx, sy, dst, dx, dy) { this.beams[(this.rng() * 5) | 0].push(kind, team, src, sx, sy, dst, dx, dy); }
  recBoom(x, y, s, at) { this.booms[Math.min(4, Math.max(0, at | 0))].push(x, y, s); }
  recBoomAt(X, Y, p, sec, a) { if (!this.canDraw(1)) return; const lx = ((sec % p.sw) + 0.5) * p.S - p.w / 2, ly = (((sec / p.sw) | 0) + 0.5) * p.S - p.h / 2, c = Math.cos(a), s = Math.sin(a); this.recBoom(X + lx * c - ly * s, Y + lx * s + ly * c, p.S > 8 ? 2 : 1, this.rng() * 5); }
  boomLater(t, x, y, s) { const st = Math.floor(t / STEP_TICKS); if (st - this.stepN < 255) this.later[st & 255].push(x, y, s, Math.floor(t) % STEP_TICKS); }
  recWhite(e) { const R = this.R; R.wsT.push(this.tick + 1); R.wsEnt.push(e); R.wsV.push(Math.max(0, Math.min(255, Math.round((255 * this.white[e]) / ANGEL.shield)))); }
  /** sdSec: section × 64 + stage (1..6) × 8 + the side it was hit from (8 ways, ship's frame). */
  recWorn(e, sec, stage, dx, dy) { const R = this.R; if (this.wings) { const m = R.sdT.n; if ((m > 5e6 && stage !== 3 && stage < 6) || (m > 14e6 && stage < 6) || m > 26e6) return; } /* (tens of thousands of giants: fewer steps of the wear once there is plenty) */ R.sdT.push(this.tick + 1); R.sdEnt.push(e); R.sdSec.push(sec * 64 + stage * 8 + (Math.round(((Math.atan2(-dy, -dx) + TWO_PI) / TWO_PI) * 8) & 7)); }
  flushDrawn() {
    const R = this.R, L = this.later[this.stepN & 255];
    for (let o = 0; o < L.length; o += 4) this.booms[L[o + 3]].push(L[o], L[o + 1], L[o + 2]); L.length = 0;
    const q16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v * EV_Q)));
    for (let u = 0; u < 5; u++) {
      const B = this.beams[u], T = this.tick + u;
      for (let o = 0; o < B.length; o += 8) {
        const src = B[o + 2], dst = B[o + 5], sx = B[o + 3], sy = B[o + 4], dx = B[o + 6], dy = B[o + 7];
        let a = 0, len = 0;
        if (dst < 0) { let x = sx, y = sy; if (src >= 0) { const c = Math.cos(this.a[src]), s = Math.sin(this.a[src]); x = this.x[src] + sx * c - sy * s; y = this.y[src] + sx * s + sy * c; } a = Math.atan2(dy - y, dx - x); len = Math.hypot(dx - x, dy - y); }
        R.lasT.push(T); R.lasKind.push(B[o]); R.lasTeam.push(B[o + 1]); R.lasHit.push(1); R.lasX.push(src < 0 ? Math.round(sx * EV_Q) : 0); R.lasY.push(src < 0 ? Math.round(sy * EV_Q) : 0);
        R.lasAng.push(Math.round((((a % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI * 65536) & 65535); R.lasLen.push(Math.min(65535, Math.round(len)));
        R.lasSrc.push(src < 0 ? NONE : src); R.lasDst.push(dst < 0 ? NONE : dst); R.lasSX.push(src < 0 ? 0 : q16(sx)); R.lasSY.push(src < 0 ? 0 : q16(sy)); R.lasDX.push(dst < 0 ? 0 : q16(dx)); R.lasDY.push(dst < 0 ? 0 : q16(dy));
      }
      B.length = 0; const E = this.booms[u];
      for (let o = 0; o < E.length; o += 3) { R.expT.push(T); R.expX.push(Math.round(E[o] * EV_Q)); R.expY.push(Math.round(E[o + 1] * EV_Q)); R.expS.push(E[o + 2]); } E.length = 0;
    }
  }
  /** Where every ship is, every TE ticks. Past TRACK_ROOM places kept, every second one goes and TE doubles. */
  recTracks() {
    const n = this.n, f = new Float32Array(n * 3); f.set(this.x, 0); f.set(this.y, n); f.set(this.a, 2 * n); this.tracks.push(f);
    if (this.tracks.length > 6 && this.tracks.length * n > (this.wings && this.TE >= 40 ? 40e6 : 20e6) && this.TE < (this.wings ? 80 : 40)) { this.tracks = this.tracks.filter((_, k) => k % 2 === 0); this.TE *= 2; }
  }
  toReplay() {
    const n = this.n, TE = this.TE, F = this.tracks, cnt = new Uint32Array(n), st = new Uint32Array(n), x0 = new Int32Array(n), y0 = new Int32Array(n), a0 = new Int16Array(n);
    let total = 0; for (let i = 0; i < n; i++) { cnt[i] = Math.min(F.length, this.t1[i] === 65535 ? F.length : Math.floor(this.t1[i] / TE) + 2); total += cnt[i] - 1; }
    const D = new Int16Array(total * 3); let o = 0; const c16 = (v) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);
    for (let i = 0; i < n; i++) {
      st[i] = o; let x = (x0[i] = Math.round(F[0][i] * POS_Q)), y = (y0[i] = Math.round(F[0][n + i] * POS_Q)), a = Math.round(F[0][2 * n + i] * ANG_Q), pdx = 0, pdy = 0, pda = 0; a0[i] = a & 4095;
      for (let s = 1; s < cnt[i]; s++, o++) {
        const nx = Math.round(F[s][i] * POS_Q), ny = Math.round(F[s][n + i] * POS_Q), na = Math.round(F[s][2 * n + i] * ANG_Q);
        // (each kept step is what the viewer will add up, so rounding never drifts)
        const ddx = c16(nx - x - pdx), ddy = c16(ny - y - pdy); const da = na - a, dda = c16(da - pda); D[o] = ddx; D[total + o] = ddy; D[2 * total + o] = dda; pdx += ddx; pdy += ddy; pda += dda; x += pdx; y += pdy; a += pda;
      }
    }
    const S = this.Sq; for (let j = 0; j < S.n; j++) if (this.drawn[j]) for (let q = 0; q < this.drawn[j].length; q += 3) this.R.shotFlight.a[this.drawn[j][q]] = Math.min(65535, (this.tick - S.born[j]) * 10);
    for (const r of this.rifts) if (r.rec >= 0) { this.R.rfT1.a[r.rec] = this.tick; this.R.rfEnd.a[r.rec] = 2; }
    const cols = { ...(this.wings ? { wgNum: Uint16Array.from(this.num0), wgT1: this.memT1 } : {}), shipTeam: Uint8Array.from(this.team), shipDesign: Uint16Array.from(this.design), shipT1: this.t1, shipTrackStart: st, shipTrackCount: cnt, shipX0: x0, shipY0: y0, shipA0: a0, trackDelta: D };
    for (const k in this.R) cols[k] = this.R[k].done();
    for (const k of ['bdT', 'bdCause']) cols[k] = new Uint8Array(0);
    for (const k of ['bdEnt', 'bdCell']) cols[k] = new Uint32Array(0);
    const left = [0, 0, 0, 0, 0]; for (let j = 0; j < S.n; j++) left[S.kind[j]] += Math.max(0, S.num[j]);
    const meta = { version: 1, whole: 1, trackTotal: total, evQ: EV_Q, dt: TICK, trackEvery: TE, posQ: POS_Q, angQ: ANG_Q, ticks: this.tick, shipCount: n, ...(this.wings ? { ships: this.ships, wings: { at: this.wings.at, cnt: this.wings.cnt } } : {}), chunkCount: 0, autoFlightMs: 1, earlyShots: 1,
      shotSpeed: [WEAPON[BT.CANNON].speed, WEAPON[BT.MISSILE].speed, WEAPON[BT.LANCE].speed, WEAPON[BT.GUIDED].speed, FIGHTER.speed, WEAPON[BT.FLAK].speed, WEAPON[BT.FLAK].fragSpeed, WEAPON[BT.AUTO].speed, RIFT_W.speed, HORROR.speed, ANGEL.speed, DRAGON.speed, DRAGON.fire, WITCH.speed, WITCH.hex], fighterSpeed: FIGHTER.speed, rift: { radius: RIFT_W.radius, orbit: RIFT_W.orbit, swirl: RIFT_W.swirl },
      designs: this.designs.map((d) => ({ name: d.name, cls: d.cls, stance: d.stance, w: d.w, h: d.h, hub: d.hub, cells: Array.from(d.cells) })), survivors: [...this.teamAlive], teams: this.nT, ...(this.teleports.length ? { teleports: this.teleports } : {}),
      ...(this.wSpawned ? { witch: { spawned: this.wSpawned, left: left[4], r: WITCH.r } } : {}), ...(this.dSpawned ? { dragon: { spawned: this.dSpawned, left: left[3], r: DRAGON.r } } : {}), ...(this.aSpawned ? { angel: { spawned: this.aSpawned, left: left[2], r: ANGEL.r, shield: ANGEL.shield } } : {}),
      ...(this.hT >= 0 ? { horror: { team: this.hT, spawned: this.hSpawned, left: this.hN, r: HORROR.r, count: this.hCount } } : {}) };
    return { meta, cols };
  }
}
