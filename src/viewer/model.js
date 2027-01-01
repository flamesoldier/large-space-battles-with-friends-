// Turns a packed replay into something the renderer can query at ANY time t.
//
// Nothing here is incremental: every block, chunk, shot and spark is a pure function of t.
// That is what makes scrubbing backwards/forwards free and keeps the viewer simple.
// Time is measured in sim ticks (float).

import { unpackReplay } from '../shared/replayFormat.js';
import { MULTIBLOCK, BT, thrustInfo } from '../shared/blocks.js';
import { lineOfFire } from '../shared/arcs.js';
import { bayRoute } from '../shared/bayRoute.js';
import { openDir, unitDir, lookAngle } from '../shared/weaponLook.js';
import { RIFT_W } from '../shared/rift.js';
import { WholeHulls } from './wholeHulls.js';
import { wingPlace } from '../shared/wings.js';

export function lowerBound(arr, v, n = arr.length) {
  let lo = 0, hi = n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
  return lo;
}

const LATER = Symbol('later');

export class ReplayModel {
  constructor(input) {
    if (input === LATER) return; // ReplayModel.load builds it step by step
    for (const [, run] of ReplayModel.steps(this, input)) run();
  }

  /**
   * The work of opening a replay, in named steps (owner, 3 Dec 2026: big replays took long enough after
   * Watch that friends thought they wouldn't load, so the viewer shows a progress bar for each step).
   * Each step is [id, run]; the constructor runs them all at once, load() lets the page paint between.
   */
  static steps(m, input) {
    let meta, cols;
    return [
      ['unpack', () => {
        ({ meta, cols } = input instanceof Uint8Array || input instanceof ArrayBuffer ? unpackReplay(input) : input);
        m.meta = meta; m.dt = meta.dt; m.ticks = meta.ticks; m.designs = meta.designs;
      }],
      ['ships', () => m.decodeShips(meta, cols)],
      ['wrecks', () => { m.decodeChunks(meta, cols); m.applyBlockDeaths(cols); if (meta.whole) { m.whole = new WholeHulls(m, cols); for (const [k] of meta.teleports || []) m.ents[k].gone = true; } }], // (a battle fought whole: wholeHulls.js; ships that got away leave no wreck)
      ['shots', () => m.decodeEffects(meta, cols)],
      ['aims', () => { if (!meta.whole) m.matchAims(); m.matchStrikes(); m.matchBreaths(); m.matchDeaths(); }],
      ['overview', () => { m.computeBounds(); m.computeStrength(); }],
    ];
  }

  /** Build a model the same way as `new ReplayModel(input)`, awaiting before(id) ahead of each step and calling after(id, ms) when it's done. */
  static async load(input, before = async () => {}, after = () => {}) {
    const m = new ReplayModel(LATER);
    for (const [id, run] of ReplayModel.steps(m, input)) {
      await before(id);
      const t0 = performance.now();
      run();
      after(id, performance.now() - t0);
    }
    return m;
  }

  decodeShips(meta, c) {
    const S = meta.shipCount, TE = meta.trackEvery;
    this.TE = TE;
    const total = c.shipTrackCount.reduce((a, b) => a + b, 0);
    this.tx = new Float32Array(total); this.ty = new Float32Array(total); this.ta = new Float32Array(total);
    const T = meta.trackTotal, dX = c.trackDelta.subarray(0, T), dY = c.trackDelta.subarray(T, 2 * T), dA = c.trackDelta.subarray(2 * T);
    this.ents = [];
    const tpls = (this.tpls = new Map()); // design -> what its ships share (shipTemplate)
    let w = 0;
    for (let k = 0; k < S; k++) {
      const n = c.shipTrackCount[k];
      let o = c.shipTrackStart[k];
      let x = c.shipX0[k], y = c.shipY0[k], a = c.shipA0[k], vx = 0, vy = 0, va = 0;
      const s0 = w;
      for (let s = 0; s < n; s++) {
        if (s > 0) { vx += dX[o]; vy += dY[o]; va += dA[o]; o++; x += vx; y += vy; a += va; }
        this.tx[w] = x / meta.posQ; this.ty[w] = y / meta.posQ; this.ta[w] = a / meta.angQ; w++;
      }
      const d = this.designs[c.shipDesign[k]];
      // Every ship of a design shares its design's blocks (26 Dec 2026, owner: a player couldn't open the replay of 28,597
      // ships, 27,455 of them one 12,804-block merchant design: 360 million blocks at about 32 bytes each of their own
      // was over 11 GB, more than a browser tab gets). Only `death` becomes the ship's own, when it first loses a block.
      let T = tpls.get(d);
      if (!T) tpls.set(d, (T = this.shipTemplate(d)));
      const e = this.makeEnt(0, c.shipTeam[k], d.w, d.h, T.map);
      e.design = c.shipDesign[k];
      e.s0 = s0; e.n = n; e.t0 = 0;
      e.t1 = c.shipT1[k] === 65535 ? Infinity : c.shipT1[k];
      e.tpl = T;
      e.lx = T.lx; e.ly = T.ly; e.type = T.type; e.unit = T.unit; e.death = T.death;
      if (T.gun) e.gun = T.gun;
      e.tmp = null;
    }
  }

  /**
   * What every ship of design d shares: its blocks (where, what, which unit and gun), the grid map while loading, an
   * all-alive `death` (a ship keeps it until it loses a block: applyBlockDeaths), and, filled in as they are first
   * needed, its neighbours table, thrusters, rift engines and far-zoom cells. Nothing here is ever written to again.
   */
  /** The map shieldMap() last made for e (its own, or its design's while it has every block). */
  shieldMapOf(e) { return e.tpl && e.death === e.tpl.death ? e.tpl.shMap : e.shMap; }

  shipTemplate(d) {
    const s = { w: d.w, h: d.h, map: new Int32Array(d.w * d.h).fill(-1), tmp: [], gun: null };
    const up = unitPos(d), go = d._gunOf;
    for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) this.addCell(s, i, d.cells[i], up[i], go[i]);
    this.finishEnt(s);
    return { map: s.map, lx: s.lx, ly: s.ly, type: s.type, unit: s.unit, gun: s.gun, death: s.death, nb: null, thr: null, thrBehind: null, thrMega: null, thrBits: null, rf: undefined, lodC: null, shMap: null };
  }

  makeEnt(kind, team, w, h, map = null) {
    const e = { kind, team, w, h, parent: null, look: null, radius: Math.hypot(w, h) / 2, map: map || new Int32Array(w * h).fill(-1), tmp: [], tpl: null, sv0: 0, svN: 0, sh0: 0, shN: 0, ws0: 0, wsN: 0, fxT: -1, fxK: 0, thr: null, thrBehind: null, thrBits: null, nb: null, unit: null, gun: null, aims: null, rfEng: null };
    this.ents.push(e);
    return e;
  }

  /**
   * unit: see unitPos (place in a multi-block unit and the way it points); gun: which of the
   * design's turning turrets (flak, plasma) the block belongs to, or -1 (unitPos fills d._guns).
   */
  addCell(e, gridIndex, type, unit = 0, gun = -1) {
    e.map[gridIndex] = e.tmp.length / 5;
    e.tmp.push((gridIndex % e.w) + 0.5 - e.w / 2, ((gridIndex / e.w) | 0) + 0.5 - e.h / 2, type, unit, gun);
  }

  finishEnt(e) {
    const n = e.tmp.length / 5;
    e.lx = new Float32Array(n); e.ly = new Float32Array(n); e.type = new Uint8Array(n); e.unit = new Uint16Array(n);
    e.death = new Float32Array(n).fill(Infinity);
    let guns = false;
    for (let i = 0; i < n; i++) { const o = i * 5; e.lx[i] = e.tmp[o]; e.ly[i] = e.tmp[o + 1]; e.type[i] = e.tmp[o + 2]; e.unit[i] = e.tmp[o + 3]; if (e.tmp[o + 4] >= 0) guns = true; }
    if (guns) { e.gun = new Int16Array(n); for (let i = 0; i < n; i++) e.gun[i] = e.tmp[i * 5 + 4]; }
    e.tmp = null;
  }

  decodeChunks(meta, c) {
    const C = meta.chunkCount;
    for (let k = 0; k < C; k++) {
      const parent = this.ents[c.chParent[k]];
      const pd = this.designs[parent.design];
      const cw = c.chW[k], ch = c.chH[k], minI = c.chMinI[k], minJ = c.chMinJ[k];
      const e = this.makeEnt(1, parent.team, cw, ch);
      e.parent = parent;
      e.t0 = c.chT0[k];
      e.x0 = c.chX[k]; e.y0 = c.chY[k]; e.a0 = c.chA[k];
      e.vx = c.chVx[k]; e.vy = c.chVy[k]; e.va = c.chVa[k];
      e.size = c.chN[k];
      for (let m = 0; m < c.chN[k]; m++) {
        const pi = c.chCells[c.chC0[k] + m];
        const ci = (((pi / pd.w) | 0) - minJ) * cw + ((pi % pd.w) - minI);
        this.addCell(e, ci, pd.cells[pi], unitPos(pd)[pi], pd._gunOf[pi]);
      }
      this.finishEnt(e);
    }
    this.decodeShoves(meta, c);
    this.decodeShields(c);
    this.decodeWhite(c);
    this.decodeFx(c);
  }

  /**
   * Debris pushed by ships (replays from before debris collided have none). Each piece's records
   * are gathered in time order: from record k it drifts from svX/svY at svVx/svVy.
   */
  decodeShields(c) {
    const n = c.shT ? c.shT.length : 0;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => c.shEnt[a] - c.shEnt[b] || c.shT[a] - c.shT[b] || a - b);
    this.sh = { t: new Float32Array(n), v: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      const i = order[k], e = this.ents[c.shEnt[i]];
      this.sh.t[k] = c.shT[i]; this.sh.v[k] = c.shV[i] / 255;
      if (!e.shN) e.sh0 = k;
      e.shN++;
    }
  }

  /** Angels' white shields (11 Dec 2026): records wsT / wsEnt / wsV, gathered per ship like decodeShields. Older replays have none. */
  decodeWhite(c) {
    const n = c.wsT ? c.wsT.length : 0;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => c.wsEnt[a] - c.wsEnt[b] || c.wsT[a] - c.wsT[b] || a - b);
    this.ws = { t: new Float32Array(n), v: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      const i = order[k], e = this.ents[c.wsEnt[i]];
      this.ws.t[k] = c.wsT[i]; this.ws.v[k] = c.wsV[i] / 255;
      if (!e.wsN) e.ws0 = k;
      e.wsN++;
    }
  }

  /**
   * Dragons' fury and witches' curses (12 Dec 2026): records fxT / fxEnt / fxK. A ship gets at most one, for the rest of the battle,
   * so each ship just keeps the tick it came (e.fxT) and which (e.fxK 1 fury, 2 curse). Older replays have none.
   */
  decodeFx(c) {
    const n = c.fxT ? c.fxT.length : 0;
    for (let i = 0; i < n; i++) { const e = this.ents[c.fxEnt[i]]; if (e && e.fxK === 0) { e.fxT = c.fxT[i]; e.fxK = c.fxK[i]; } }
  }

  /**
   * A ship's white shield at time t (an angel gave it): out.v = how full (0..1), out.hit = how much it dropped over the last
   * half second, out.down = ticks since it ran out (or -1), out.given = ticks since an angel last filled it (or -1). It never
   * refills by itself, so the level only steps up when an angel gives a new one (no smoothing up).
   */
  whiteAt(e, t, out) {
    out.v = 0; out.hit = 0; out.down = -1; out.given = -1;
    if (!e.wsN) return out;
    const T = this.ws.t, V = this.ws.v, a = e.ws0, b = a + e.wsN;
    let lo = a, hi = b;
    while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m + 1; else hi = m; }
    const k = lo - 1;
    if (k < a) return out;
    out.v = V[k];
    for (let j = k; j > a && T[j] >= t - 5; j--) if (V[j - 1] > V[j]) out.hit += V[j - 1] - V[j];
    if (V[k] === 0 && k > a && V[k - 1] > 0) out.down = t - T[k];
    for (let j = k; j >= a && T[j] >= t - 30; j--) if (j === a ? V[j] > 0 : V[j] > V[j - 1]) { out.given = t - T[j]; break; }
    return out;
  }

  /**
   * A ship's shield at time t (shield generators): out.v = how full (0..1), out.hit = how much it
   * dropped over the last half second (for the flash when it's struck), out.down = ticks since it
   * collapsed to nothing (or -1).
   */
  shieldAt(e, t, out) {
    out.v = 0; out.hit = 0; out.down = -1;
    if (!e.shN) return out;
    const T = this.sh.t, V = this.sh.v, a = e.sh0, b = a + e.shN;
    let lo = a, hi = b; // first record after t
    while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m + 1; else hi = m; }
    const k = lo - 1;
    if (k < a) return out;
    let v = V[k];
    // Refilling: smooth. Not up from 0: a knocked-down shield is off until it comes back at 25% (owner, 22 Nov 2026).
    if (v > 0 && lo < b && V[lo] > v && T[lo] > T[k]) v += ((V[lo] - v) * (t - T[k])) / (T[lo] - T[k]);
    out.v = v;
    for (let j = k; j > a && T[j] >= t - 5; j--) if (V[j - 1] > V[j]) out.hit += V[j - 1] - V[j];
    if (V[k] === 0 && k > a && V[k - 1] > 0) out.down = t - T[k];
    return out;
  }

  /**
   * Distance map for a shielded ship's bubble at time t (owner, 15 Nov 2026: shields should hug the
   * outline of ships and defences; a box round an Aegis fortress was just a big box). A grid over the
   * live blocks plus a margin, each cell holding its distance (in blocks) to the nearest live block,
   * scaled to 0..255 over 0..maxD. Cells are `s` blocks wide so a giant stays under ~160
   * cells a side. Rebuilt only when the number of live blocks changes (checked at most every 0.3 s of
   * replay time). Returns { d: Uint8Array, gw, gh, s, ox, oy (local position of cell 0's corner), m
   * (bubble margin), maxD, ver (bumped on rebuild) } or null if no block is left.
   */
  shieldMap(e, t, px) {
    // A ship that never loses a block has its design's bubble, worked out once a design (26 Dec 2026: 27,455 shielded
    // merchant ships of one design each got their own map and texture, a minute's wait the first time they were all in
    // view, and each had every block counted again every 0.3 s). The renderer finds the map with shieldMapOf().
    const whole = !!e.tpl && e.death === e.tpl.death, host = whole ? e.tpl : e;
    const c = host.shMap || (host.shMap = { t: -1e9, n: -1, d: null, gw: 0, gh: 0, s: 1, ox: 0, oy: 0, m: 0, maxD: 1, ver: 0 });
    if (c.d && (whole || Math.abs(t - c.t) <= 3)) return c;
    c.t = t;
    const lx = e.lx, ly = e.ly, de = e.death;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, n = 0;
    for (let i = 0; i < lx.length; i++) {
      if (de[i] <= t) continue;
      n++;
      const x = lx[i], y = ly[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (!n) { c.n = 0; c.d = null; return null; }
    if (n === c.n && c.d) return c;
    c.n = n;
    const hw = (x1 - x0) / 2 + 0.5, hh = (y1 - y0) / 2 + 0.5;
    const m = Math.min(12, 3 + 0.05 * Math.min(hw, hh)); // gap between hull and bubble, in blocks
    const maxD = m * 1.6 + 2, pad = maxD;
    const W = x1 - x0 + 1 + 2 * pad, H = y1 - y0 + 1 + 2 * pad;
    const s = Math.max(1, Math.ceil(Math.max(W, H) / 160));
    const gw = Math.ceil(W / s) + 1, gh = Math.ceil(H / s) + 1;
    const ox = x0 - 0.5 - pad, oy = y0 - 0.5 - pad;
    // Nearest live cell for every cell by two sweeps passing nearest-source coordinates on (dead
    // reckoning), so distances are Euclidean and the bubble's corners come out round.
    const sx = new Int32Array(gw * gh).fill(-1), sy = new Int32Array(gw * gh), dist = new Float32Array(gw * gh).fill(1e9);
    for (let i = 0; i < lx.length; i++) {
      if (de[i] <= t) continue;
      const gx = Math.floor((lx[i] - ox) / s), gy = Math.floor((ly[i] - oy) / s), k = gy * gw + gx;
      sx[k] = gx; sy[k] = gy; dist[k] = 0;
    }
    const tryN = (k, x, y, j) => {
      if (sx[j] < 0) return;
      const dx = x - sx[j], dy = y - sy[j], d = Math.sqrt(dx * dx + dy * dy);
      if (d < dist[k]) { dist[k] = d; sx[k] = sx[j]; sy[k] = sy[j]; }
    };
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const k = y * gw + x;
        if (x > 0) tryN(k, x, y, k - 1);
        if (y > 0) { tryN(k, x, y, k - gw); if (x > 0) tryN(k, x, y, k - gw - 1); if (x < gw - 1) tryN(k, x, y, k - gw + 1); }
      }
      for (let x = gw - 2; x >= 0; x--) tryN(y * gw + x, x, y, y * gw + x + 1);
    }
    for (let y = gh - 1; y >= 0; y--) {
      for (let x = gw - 1; x >= 0; x--) {
        const k = y * gw + x;
        if (x < gw - 1) tryN(k, x, y, k + 1);
        if (y < gh - 1) { tryN(k, x, y, k + gw); if (x < gw - 1) tryN(k, x, y, k + gw + 1); if (x > 0) tryN(k, x, y, k + gw - 1); }
      }
      for (let x = 1; x < gw; x++) tryN(y * gw + x, x, y, y * gw + x - 1);
    }
    const out = new Uint8Array(gw * gh);
    for (let k = 0; k < out.length; k++) {
      // cell centre to the nearest block's cell centre, less half a cell so big cells don't shrink the bubble
      const b = Math.max(0, dist[k] * s - (s - 1) / 2);
      out[k] = Math.min(255, Math.round((b / maxD) * 255));
    }
    Object.assign(c, { d: out, gw, gh, s, ox, oy, m, maxD, ver: c.ver + 1 });
    return c;
  }

  decodeShoves(meta, c) {
    const n = c.svT ? c.svT.length : 0;
    this.shoveEvery = meta.shoveEvery || 3;
    const pq = meta.evQ, vq = meta.velQ || 64;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => c.svEnt[a] - c.svEnt[b] || c.svT[a] - c.svT[b]);
    this.sv = { t: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      const i = order[k], e = this.ents[c.svEnt[i]];
      this.sv.t[k] = c.svT[i]; this.sv.x[k] = c.svX[i] / pq; this.sv.y[k] = c.svY[i] / pq; this.sv.vx[k] = c.svVx[i] / vq; this.sv.vy[k] = c.svVy[i] / vq;
      if (!e.svN) e.sv0 = k;
      e.svN++;
    }
  }

  applyBlockDeaths(c) {
    const n = c.bdT.length;
    for (let k = 0; k < n; k++) {
      const e = this.ents[c.bdEnt[k]], li = e.map[c.bdCell[k]];
      if (li >= 0 && c.bdT[k] < e.death[li]) {
        if (e.tpl && e.death === e.tpl.death) e.death = new Float32Array(e.death.length).fill(Infinity); // its own from now on
        e.death[li] = c.bdT[k];
      }
    }
    for (const e of this.ents) {
      if (e.kind === 1) { let m = 0; for (const d of e.death) m = Math.max(m, d); e.t1 = m; }
    }
    // Sparks: where and how fast each destroyed (not merely detached) block was moving.
    // Filled straight into a typed array: a battle of thousands of giant ships destroys tens of
    // millions of blocks, more than a plain list can hold.
    let ns = 0;
    for (let k = 0; k < n; k++) if (c.bdCause[k] === 0) ns++;
    const sp = new Float32Array(ns * 7);
    let o = 0;
    const tr = { x: 0, y: 0, a: 0 }, tr2 = { x: 0, y: 0, a: 0 };
    for (let k = 0; k < n; k++) {
      if (c.bdCause[k] !== 0) continue;
      const ei = c.bdEnt[k], e = this.ents[ei], t = c.bdT[k];
      const li = e.map[c.bdCell[k]];
      this.transform(e, t, tr); this.transform(e, t - 1, tr2);
      const cs = Math.cos(tr.a), sn = Math.sin(tr.a);
      sp[o++] = t; sp[o++] = tr.x + e.lx[li] * cs - e.ly[li] * sn; sp[o++] = tr.y + e.lx[li] * sn + e.ly[li] * cs;
      sp[o++] = (tr.x - tr2.x) / this.dt; sp[o++] = (tr.y - tr2.y) / this.dt; sp[o++] = k; sp[o++] = e.type[li];
    }
    // Thrusters of each ship: which ways each one can push out of the hull (thrustInfo's EX_* bits: back, front, top, bottom)
    // and the block next to it on each of those sides (thrBehind: 4 per thruster, -x, +x, -y, +y), so the renderer can light
    // the ones pushing the way the ship is moving or turning (3.0 thruster placement) and a side opened by a lost block.
    for (const e of this.ents) {
      if (e.kind !== 0) continue;
      const T = e.tpl;
      if (T && T.thr) { e.thr = T.thr; e.thrBehind = T.thrBehind; e.thrMega = T.thrMega; e.thrBits = T.thrBits; continue; } // worked out once a design
      const thr = [], behind = [], mega = [], bits = [], cells = new Uint8Array(e.map.length), w = e.w;
      for (let g = 0; g < e.map.length; g++) if (e.map[g] >= 0) cells[g] = e.type[e.map[g]];
      const mark = new Uint8Array(e.map.length);
      thrustInfo(cells, w, e.h, null, mark);
      for (let g = 0; g < e.map.length; g++) {
        const li = e.map[g];
        if (li < 0 || (e.type[li] !== BT.THRUSTER && e.type[li] !== BT.MEGA && e.type[li] !== BT.GIGA && e.type[li] !== BT.TERA)) continue;
        const x = g % w;
        thr.push(li); mega.push(e.type[li] === BT.MEGA ? 1 : e.type[li] === BT.GIGA ? 2 : e.type[li] === BT.TERA ? 3 : 0); bits.push(mark[g]);
        behind.push(x > 0 ? e.map[g - 1] : -1, x < w - 1 ? e.map[g + 1] : -1, g >= w ? e.map[g - w] : -1, g + w < cells.length ? e.map[g + w] : -1);
      }
      e.thr = Int32Array.from(thr); e.thrBehind = Int32Array.from(behind); e.thrMega = Uint8Array.from(mega); e.thrBits = Uint8Array.from(bits);
      if (T) { T.thr = e.thr; T.thrBehind = e.thrBehind; T.thrMega = e.thrMega; T.thrBits = e.thrBits; }
    }
    for (const e of this.ents) { if (e.tpl) e.nb = e.tpl.nb || (e.tpl.nb = neighbours(e)); else neighbours(e); e.map = null; } // the grid map is only needed until here
    for (const T of this.tpls.values()) T.map = null;
    this.spark = sp;
    this.sparkT = new Float32Array(sp.length / 7);
    for (let i = 0; i < this.sparkT.length; i++) this.sparkT[i] = sp[i * 7];
  }

  decodeEffects(meta, c) {
    const q = meta.evQ, dt = meta.dt, sp = meta.kineticSpeed;
    // Shells (kind 0) and heavy missiles (kind 1) fly straight from launch: every position
    // is launch point + velocity * age. Split by kind so each has a tight time window.
    // Shots counted by kind first and listed in typed arrays (21 Nov 2026: a 20,000-ship battle with
    // flak and auto guns has ~15 million shots; plain lists of them spent most of the load in GC).
    const nShot = c.shotT0.length, perKind = new Int32Array(256);
    for (let i = 0; i < nShot; i++) perKind[c.shotKind[i]]++;
    const straight = (kind) => {
      const idx = new Int32Array(perKind[kind]);
      for (let i = 0, k = 0; i < nShot; i++) if (c.shotKind[i] === kind) idx[k++] = i;
      const n = idx.length, spd = meta.shotSpeed[kind] * dt;
      const S = { n, t0: new Float32Array(n), t1: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n),
        vx: new Float32Array(n), vy: new Float32Array(n), hit: new Uint8Array(n), team: new Uint8Array(n), a0: new Float32Array(n), maxFlight: 0 };
      for (let k = 0; k < n; k++) {
        const i = idx[k], a = (c.shotAng[i] / 65536) * Math.PI * 2;
        let f = c.shotFlight[i] / (kind === 7 && meta.autoFlightMs ? 100 : 10);
        // Replays from before meta.earlyShots (14 Dec 2026): a fireball (or horror bolt) that hit in the tick it was breathed had a flight below
        // 0 that wrapped round (drawn flying on through the hull), and fireballs were drawn a tick short of where they burst.
        if (!meta.earlyShots && kind !== 7) { if (c.shotFlight[i] >= 65500) f = Math.max(0, (c.shotFlight[i] - 65536) / 10 + 1); else if (kind === 12) f += 1; }
        S.t0[k] = c.shotT0[i]; S.t1[k] = c.shotT0[i] + f; S.x[k] = c.shotX[i] / q; S.y[k] = c.shotY[i] / q;
        const v = c.shotSpd && c.shotSpd[i] ? (spd * c.shotSpd[i]) / 200 : spd; // shrapnel speeds vary (shotSpd, 15 Nov 2026)
        S.vx[k] = Math.cos(a) * v; S.vy[k] = Math.sin(a) * v; // units per tick
        S.hit[k] = c.shotHit[i]; S.team[k] = c.shotTeam[i];
        if (f > S.maxFlight) S.maxFlight = f;
      }
      return S;
    };
    this.shell = liveIndex(straight(0));
    this.missile = liveIndex(withGuided(straight(1), c, q));
    this.plasma = liveIndex(straight(2)); // plasma cannon bolts (none in replays before Nov 2026)
    this.flak = meta.shotSpeed[5] ? liveIndex(straight(5)) : null; // flak shells (14 Nov 2026); older replays have none
    this.auto = meta.shotSpeed[7] ? liveIndex(straight(7)) : null; // auto gun bullets (20 Nov 2026)
    this.frag = meta.shotSpeed[6] ? liveIndex(straight(6)) : null; // flak shrapnel, each piece a projectile (14 Nov 2026)
    this.fighter = fighters(c, q); // fighters from fighter bays (shot kind 4, Nov 2026), or null
    this.riftShot = meta.shotSpeed[8] && perKind[8] ? liveIndex(straight(8)) : null; // rift engine projectiles once released (22 Nov 2026)
    this.fire = meta.shotSpeed[12] && perKind[12] ? liveIndex(straight(12)) : null;
    this.hex = meta.shotSpeed[14] && perKind[14] ? liveIndex(straight(14)) : null; // witches' hex missiles (11 Dec 2026) // dragons' fireballs (11 Dec 2026)
    this.decodeRifts(meta, c);
    const nl = c.lasT.length;
    this.laser = { n: nl, t: c.lasT, x0: new Float32Array(nl), y0: new Float32Array(nl), x1: new Float32Array(nl), y1: new Float32Array(nl), team: c.lasTeam, hit: c.lasHit, kind: c.lasKind,
      // Beam ends attached to entities (newer replays): ids (0xffffffff = none) and local offsets.
      src: c.lasSrc || null, dst: c.lasDst || null,
      sx: c.lasSX ? Float32Array.from(c.lasSX, (v) => v / q) : null, sy: c.lasSY ? Float32Array.from(c.lasSY, (v) => v / q) : null,
      dx: c.lasDX ? Float32Array.from(c.lasDX, (v) => v / q) : null, dy: c.lasDY ? Float32Array.from(c.lasDY, (v) => v / q) : null };
    // World positions at the moment of firing (used for culling, and for unattached ends).
    // Attached ends are stored only relative to their entity, so work them out here.
    const L = this.laser, none = L.src && L.src.BYTES_PER_ELEMENT === 2 ? 0xffff : 0xffffffff, bt = { x: 0, y: 0, a: 0 };
    const at = (id, t, lx, ly, out, k) => {
      this.transform(this.ents[id], t, bt);
      const cs = Math.cos(bt.a), sn = Math.sin(bt.a);
      out[k] = bt.x + lx * cs - ly * sn; out[k + 1] = bt.y + lx * sn + ly * cs;
    };
    const p = [0, 0];
    for (let i = 0; i < nl; i++) {
      const a = (c.lasAng[i] / 65536) * Math.PI * 2, len = c.lasLen[i];
      if (L.src && L.src[i] !== none) { at(L.src[i], L.t[i], L.sx[i], L.sy[i], p, 0); L.x0[i] = p[0]; L.y0[i] = p[1]; }
      else { L.x0[i] = c.lasX[i] / q; L.y0[i] = c.lasY[i] / q; }
      if (L.dst && L.dst[i] !== none) { at(L.dst[i], L.t[i], L.dx[i], L.dy[i], p, 0); L.x1[i] = p[0]; L.y1[i] = p[1]; }
      else { L.x1[i] = L.x0[i] + Math.cos(a) * len; L.y1[i] = L.y0[i] + Math.sin(a) * len; }
    }
    this.expl = { n: c.expT.length, t: c.expT, s: c.expS, x: Float32Array.from(c.expX, (v) => v / q), y: Float32Array.from(c.expY, (v) => v / q) };
    // Ship deaths, sorted by time.
    // (typed lists: a battle fought in wings has millions of deaths, 30 Dec 2026)
    const K = meta.wings ? c.wgT1.length : 0, cap = this.ents.length + K, dT = new Float32Array(cap), dX = new Float32Array(cap), dY = new Float32Array(cap), dR = new Float32Array(cap); let nd = 0;
    const died = (t, x, y, r) => { dT[nd] = t; dX[nd] = x; dY[nd] = y; dR[nd++] = r; };
    const tr = { x: 0, y: 0, a: 0 };
    // 3.0: admirals' ships that teleported out (meta.teleports [[ship, tick]]) get the teleport effect, no fireball.
    const tele = new Set((this.meta.teleports || []).map(([k]) => k));
    this.tele = [];
    for (let k = 0; k < this.ents.length; k++) {
      const e = this.ents[k];
      if (e.kind === 0 && e.wing) { this.whole.eachDeath(e, tr, (t, r) => died(t, tr.x, tr.y, r)); continue; }
      if (e.kind !== 0 || e.t1 === Infinity) continue;
      this.transform(e, e.t1, tr);
      if (tele.has(k)) this.tele.push({ t: e.t1, x: tr.x, y: tr.y, r: e.radius, team: e.team, k });
      else died(e.t1, tr.x, tr.y, e.radius);
    }
    // in order of time, by counting (ticks are whole numbers)
    const due = new Uint32Array(this.ticks + 1003), slot = (t) => Math.min(this.ticks + 1001, Math.max(0, Math.floor(t))); for (let i = 0; i < nd; i++) due[slot(dT[i]) + 1]++;
    for (let i = 1; i < due.length; i++) due[i] += due[i - 1];
    const D = (this.death = { n: nd, t: new Float32Array(nd), x: new Float32Array(nd), y: new Float32Array(nd), r: new Float32Array(nd) });
    for (let i = 0; i < nd; i++) { const o = due[slot(dT[i])]++; D.t[o] = dT[i]; D.x[o] = dX[i]; D.y[o] = dY[i]; D.r[o] = dR[i]; }
  }

  /**
   * Rifts (Doomsday Interdimensional Rift Engine, 22 Nov 2026): one record each (open/end tick, centre,
   * projectile count and seed; the swirl itself comes from src/shared/rift.js), and on every ship carrying
   * an engine `e.rfEng`: its engines' centres, which engine each block belongs to (`blk`) and the
   * [open, end] ticks of each engine's rifts, for its charge glow (riftEngines).
   */
  decodeRifts(meta, c) {
    const n = c.rfT0 ? c.rfT0.length : 0, q = meta.evQ;
    this.rift = n ? { n, t0: Float32Array.from(c.rfT0), t1: Float32Array.from(c.rfT1), x: Float32Array.from(c.rfX, (v) => v / q), y: Float32Array.from(c.rfY, (v) => v / q),
      cnt: c.rfN, seed: c.rfSeed, team: c.rfTeam, end: c.rfEnd, dieAt: [],
      W: { ...RIFT_W, radius: 60, orbit: 28, ...(meta.rift || {}) } } : null; // the swirl's shape as recorded (older replays: radius 60, orbit 28)
    // swirling projectiles that flew into an enemy ship (rkRift/rkK/rkT): drawn up to that tick
    if (n) for (let i = 0; i < n; i++) this.rift.dieAt.push(new Float32Array(c.rfN[i]).fill(Infinity));
    if (n && c.rkRift) for (let j = 0; j < c.rkRift.length; j++) { const D = this.rift.dieAt[c.rkRift[j]]; if (D && c.rkK[j] < D.length) D[c.rkK[j]] = c.rkT[j]; }
    // where each rift's centre is: [t, x, y] points (the opening point first), straight lines between (rp* columns)
    if (n) {
      const R = this.rift, pts = [];
      for (let i = 0; i < n; i++) pts.push([R.t0[i], R.x[i], R.y[i]]);
      if (c.rpRift) for (let j = 0; j < c.rpRift.length; j++) { const P = pts[c.rpRift[j]]; if (P) P.push(c.rpT[j], c.rpX[j] / q, c.rpY[j] / q); }
      R.path = pts.map((P) => Float32Array.from(P));
      /** Rift i's centre at tick t into out = [x, y] (before the first point: its opening spot; after the last: the last). */
      R.at = (i, t, out) => {
        const P = R.path[i], m = P.length / 3;
        let k = 0;
        while (k + 1 < m && P[(k + 1) * 3] <= t) k++;
        if (k + 1 >= m || t <= P[0]) { out[0] = P[k * 3 + 1]; out[1] = P[k * 3 + 2]; return out; }
        const f = (t - P[k * 3]) / (P[k * 3 + 3] - P[k * 3]);
        out[0] = P[k * 3 + 1] + (P[k * 3 + 4] - P[k * 3 + 1]) * f; out[1] = P[k * 3 + 2] + (P[k * 3 + 5] - P[k * 3 + 2]) * f;
        return out;
      };
    }
    for (const e of this.ents) {
      if (e.kind !== 0) continue;
      const T = e.tpl;
      if (T && T.rf !== undefined) { // found once a design; each ship has its own charge and events
        if (T.rf) e.rfEng = { lx: T.rf.lx, ly: T.rf.ly, blk: T.rf.blk, ev: T.rf.lx.map(() => []), chg: new Float32Array(T.rf.lx.length), st: new Float32Array(T.rf.lx.length), at: -1 };
        continue;
      }
      let blk = null;
      const cx = [], cy = [];
      for (let i = 0; i < e.type.length; i++) {
        if (e.type[i] !== BT.RIFT) continue;
        const v = e.unit[i] - 1, u = (v / 100) | 0, w = v - u * 100;
        const x = e.lx[i] - (u + 0.5) + 50, y = e.ly[i] - (w + 0.5) + 50; // the engine's centre
        let k = 0;
        while (k < cx.length && Math.abs(cx[k] - x) + Math.abs(cy[k] - y) > 1) k++;
        if (k === cx.length) { cx.push(x); cy.push(y); }
        (blk ||= new Int8Array(e.type.length).fill(-1))[i] = k;
      }
      if (blk) e.rfEng = { lx: cx, ly: cy, blk, ev: cx.map(() => []), chg: new Float32Array(cx.length), st: new Float32Array(cx.length), at: -1 };
      if (T) T.rf = blk ? { lx: cx, ly: cy, blk } : null;
    }
    for (let i = 0; i < n; i++) {
      const e = this.ents[c.rfSrc[i]], E = e && e.rfEng;
      if (!E) continue;
      const lx = c.rfLX[i] / q, ly = c.rfLY[i] / q;
      let k = 0, bd = Infinity;
      for (let j = 0; j < E.lx.length; j++) { const d = Math.abs(E.lx[j] - lx) + Math.abs(E.ly[j] - ly); if (d < bd) { bd = d; k = j; } }
      E.ev[k].push(this.rift.t0[i], this.rift.t1[i]);
    }
  }

  /**
   * Each rift engine on ship e at time t: chg = how far charged (0..1), st = 1 + how full its rift is
   * while one is open, else 0. Cached for the last t asked.
   */
  riftEngines(e, t) {
    const E = e.rfEng;
    if (E.at === t) return E;
    E.at = t;
    const charge = RIFT_W.charge / this.dt, swirl = RIFT_W.swirl / this.dt;
    for (let k = 0; k < E.lx.length; k++) {
      const ev = E.ev[k];
      let prev = 0, next = -1, st = 0;
      for (let j = 0; j < ev.length; j += 2) {
        if (ev[j] <= t && t <= ev[j + 1]) { st = 1 + Math.min(1, (t - ev[j]) / swirl); break; }
        if (ev[j + 1] < t) prev = ev[j + 1];
        else if (ev[j] > t) { next = ev[j]; break; }
      }
      E.st[k] = st;
      E.chg[k] = st ? 1 : next > prev ? Math.min(1, (t - prev) / (next - prev)) : Math.min(1, (t - prev) / charge);
    }
    return E;
  }

  /**
   * Which flak and plasma turret fired each shot (owner, 22 Nov 2026: big guns' barrels pointed one
   * way and their shots left another). Viewer only: a plasma bolt starts at its gun's centre, a flak
   * burst's muzzle record (explosion 10) is at its gun's centre with the burst (6) in the same tick,
   * so each is matched to the turret whose centre is there at that moment. Each ship with turrets
   * gets e.aims[g] = { t, a }: firing times and aims (ship-local radians) of its g-th turret, for
   * aimAt(). Ships are bucketed in a coarse grid per 2 s window so huge battles stay quick.
   */
  matchStrikes() {
    // Which creature made each strike (11 Dec 2026, horrors second round): an angel horror's sword beams (kind 6) and a witch horror's
    // claws (kind 8) start where she is at that tick, so each is put down to the angel / witch there. F.atkS[f]..F.atkS[f + 1] index
    // F.atkI, her strikes' beam indexes in time order, so her drawing can swing the sword or rake the claw as each one lands.
    const F = this.fighter, L = this.laser;
    if (!F) return;
    const who = [];
    for (let f = 0; f < F.n; f++) if (F.hor[f] === 2 || F.hor[f] === 4) who.push(f);
    F.atkS = new Uint32Array(F.n + 1); F.atkI = new Uint32Array(0);
    if (!who.length || !L.kind) return;
    const P = {}, owner = new Int32Array(L.n).fill(-1);
    // A witch's grips (beam kind 11, 13 Dec 2026: the blocks her two bony appendages hook into while she strikes) are put down to
    // her the same way, in their own list: F.grS[f]..F.grS[f + 1] index F.grI, in time order (gripAt).
    const grip = new Int32Array(L.n).fill(-1);
    F.grS = new Uint32Array(F.n + 1);
    // The light an angel horror shields a ship with (beam kind 7) is put down to her too (14 Dec 2026, her second round: she raises
    // her hand to give it): F.gfS[f]..F.gfS[f + 1] index F.gfI, in time order (graceAt).
    const gift = new Int32Array(L.n).fill(-1);
    F.gfS = new Uint32Array(F.n + 1);
    for (let i = 0; i < L.n; i++) {
      const k = L.kind[i];
      if (k !== 6 && k !== 7 && k !== 8 && k !== 11) continue;
      const hor = k === 6 || k === 7 ? 2 : 4, t = L.t[i];
      let best = 16, bf = -1;
      for (const f of who) {
        if (F.hor[f] !== hor || F.team[f] !== L.team[i] || t < F.tA[f] || t > F.tB[f]) continue;
        if (!fighterAt(F, f, t, 0, P)) continue;
        const age = t - P.t0, d2 = (P.x + P.vx * age - L.x0[i]) ** 2 + (P.y + P.vy * age - L.y0[i]) ** 2;
        if (d2 < best) { best = d2; bf = f; }
      }
      if (bf >= 0 && k === 11) { grip[i] = bf; F.grS[bf + 1]++; }
      else if (bf >= 0 && k === 7) { gift[i] = bf; F.gfS[bf + 1]++; }
      else if (bf >= 0) { owner[i] = bf; F.atkS[bf + 1]++; }
    }
    for (let f = 0; f < F.n; f++) F.gfS[f + 1] += F.gfS[f];
    F.gfI = new Uint32Array(F.gfS[F.n]);
    { const fill = F.gfS.slice(0, F.n); for (let i = 0; i < L.n; i++) if (gift[i] >= 0) F.gfI[fill[gift[i]]++] = i; }
    for (let f = 0; f < F.n; f++) F.grS[f + 1] += F.grS[f];
    F.grI = new Uint32Array(F.grS[F.n]);
    { const fill = F.grS.slice(0, F.n); for (let i = 0; i < L.n; i++) if (grip[i] >= 0) F.grI[fill[grip[i]]++] = i; }
    for (let f = 0; f < F.n; f++) F.atkS[f + 1] += F.atkS[f];
    F.atkI = new Uint32Array(F.atkS[F.n]);
    const fill = F.atkS.slice(0, F.n);
    for (let i = 0; i < L.n; i++) if (owner[i] >= 0) F.atkI[fill[owner[i]]++] = i;
    // Each strike's place in its burst (13 Dec 2026): L.wk[i] = 1 for the first strike of a burst, 2 for the next… (0: not a creature's
    // strike). Strikes of one creature less than BURST_GAP ticks apart are one burst, so her arms can strike in turn (odd: left, even:
    // right) and the claw marks on the hull know which hand made them.
    L.wk = new Uint8Array(L.n);
    for (let f = 0; f < F.n; f++) for (let k = F.atkS[f], n = 0; k < F.atkS[f + 1]; k++) {
      n = k > F.atkS[f] && L.t[F.atkI[k]] - L.t[F.atkI[k - 1]] <= (F.hor[f] === 2 ? COMBO_GAP : BURST_GAP) ? Math.min(250, n + 1) : 1;
      L.wk[F.atkI[k]] = n;
    }
  }

  /**
   * The blocks witch f's appendage on `side` (1 her left, 0 her right) has hooked into up to time t: the beam indexes of that
   * side's grips (their far ends ride the ship), latest first, into list (at most its length); returns how many.
   */
  gripsAt(f, t, side, list) {
    const F = this.fighter, L = this.laser;
    if (!F || !F.grS) return 0;
    const a = F.grS[f];
    let lo = a, hi = F.grS[f + 1], n = 0;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L.t[F.grI[mid]] <= t) lo = mid + 1; else hi = mid; }
    for (let k = lo - 1; k >= a && n < list.length; k--) if (L.hit[F.grI[k]] === side) list[n++] = F.grI[k];
    return n;
  }

  /**
   * Creature f's burst of strikes round time t (13 Dec 2026): the burst it's in, or within `before` ticks of starting, or that ended
   * within `after` ticks. out = { k0, k1 } (places in F.atkI, inclusive; the beams are F.atkI[k]), out.t0 / out.t1 = its first and last
   * strike's ticks. False if none.
   */
  burstAt(f, t, before, after, out) {
    const F = this.fighter, L = this.laser;
    if (!F || !F.atkS) return false;
    const a = F.atkS[f], b = F.atkS[f + 1];
    if (b <= a) return false;
    let lo = a, hi = b; // first strike after t
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L.t[F.atkI[mid]] <= t) lo = mid + 1; else hi = mid; }
    let k = -1;
    if (lo < b && L.t[F.atkI[lo]] - t <= before && (lo === a || L.t[F.atkI[lo]] - L.t[F.atkI[lo - 1]] > BURST_GAP || t >= L.t[F.atkI[lo - 1]])) k = lo; // in a burst (between strikes) or about to begin one
    if (k < 0 && lo > a) k = lo - 1;
    if (k < 0) return false;
    let k0 = k, k1 = k;
    while (k0 > a && L.t[F.atkI[k0]] - L.t[F.atkI[k0 - 1]] <= BURST_GAP) k0--;
    while (k1 < b - 1 && L.t[F.atkI[k1 + 1]] - L.t[F.atkI[k1]] <= BURST_GAP) k1++;
    const t0 = L.t[F.atkI[k0]], t1 = L.t[F.atkI[k1]];
    if (t < t0 - before || t > t1 + after) return false;
    out.k0 = k0; out.k1 = k1; out.t0 = t0; out.t1 = t1;
    return true;
  }

  /**
   * Which dragon breathed each fireball (14 Dec 2026, the Inferno horror's second round): a fireball (this.fire, shot kind 12) starts
   * at its jaws, DRAGON.mouth from its middle (at its middle in replays from before), so each is put down to the dragon of its side
   * nearest there at that tick. F.brS[f]..F.brS[f + 1] index F.brI, its fireballs (indexes into this.fire) in time order, so its
   * drawing can draw breath, swing its head along the stream and hold its jaws where the fire leaves them (breathAt).
   */
  matchBreaths() {
    const F = this.fighter, S = this.fire;
    if (!F) return;
    F.brS = new Uint32Array(F.n + 1); F.brI = new Uint32Array(0);
    if (!S || !S.n) return;
    const who = [];
    for (let f = 0; f < F.n; f++) if (F.hor[f] === 3) who.push(f);
    if (!who.length) return;
    const P = {}, owner = new Int32Array(S.n).fill(-1);
    for (let i = 0; i < S.n; i++) {
      const t = S.t0[i];
      let best = 400, bf = -1;
      for (const f of who) {
        if (F.team[f] !== S.team[i] || t < F.tA[f] || t > F.tB[f] + 0.11 || !fighterAt(F, f, Math.min(t, F.tB[f]), 0, P)) continue;
        const age = Math.min(t, F.tB[f]) - P.t0, d2 = (P.x + P.vx * age - S.x[i]) ** 2 + (P.y + P.vy * age - S.y[i]) ** 2;
        if (d2 < best) { best = d2; bf = f; }
      }
      if (bf >= 0) { owner[i] = bf; F.brS[bf + 1]++; }
    }
    for (let f = 0; f < F.n; f++) F.brS[f + 1] += F.brS[f];
    F.brI = new Uint32Array(F.brS[F.n]);
    const fill = F.brS.slice(0, F.n);
    for (let i = 0; i < S.n; i++) if (owner[i] >= 0) F.brI[fill[owner[i]]++] = i;
  }

  /**
   * Dragon f's breath round time t: the one it's in, or within `before` ticks of starting, or that ended within `after` ticks.
   * out = { k0, k1 } (places in F.brI, inclusive; the fireballs are this.fire's F.brI[k]), out.t0 / out.t1 = its first and last
   * fireball's ticks. Fireballs of one dragon less than BREATH_GAP ticks apart are one breath. False if none.
   */
  breathAt(f, t, before, after, out) {
    const F = this.fighter, S = this.fire;
    if (!F || !F.brS || !S) return false;
    const a = F.brS[f], b = F.brS[f + 1];
    if (b <= a) return false;
    let lo = a, hi = b; // first fireball after t
    while (lo < hi) { const mid = (lo + hi) >> 1; if (S.t0[F.brI[mid]] <= t) lo = mid + 1; else hi = mid; }
    let k = -1;
    if (lo < b && S.t0[F.brI[lo]] - t <= before && (lo === a || S.t0[F.brI[lo]] - S.t0[F.brI[lo - 1]] > BREATH_GAP || t >= S.t0[F.brI[lo - 1]])) k = lo;
    if (k < 0 && lo > a) k = lo - 1;
    if (k < 0) return false;
    let k0 = k, k1 = k;
    while (k0 > a && S.t0[F.brI[k0]] - S.t0[F.brI[k0 - 1]] <= BREATH_GAP) k0--;
    while (k1 < b - 1 && S.t0[F.brI[k1 + 1]] - S.t0[F.brI[k1]] <= BREATH_GAP) k1++;
    const t0 = S.t0[F.brI[k0]], t1 = S.t0[F.brI[k1]];
    if (t < t0 - before || t > t1 + after) return false;
    out.k0 = k0; out.k1 = k1; out.t0 = t0; out.t1 = t1;
    return true;
  }

  matchDeaths() {
    // Which creature each death explosion is (12 Dec 2026, owner: "better more detailed death animations for the 3 unique government
    // horror units"). An angel (explosion 18), dragon (20) or witch (23) dies where her last recorded point is, at its time, so each one
    // is put down to her: E.dF[i] = her fighter index (-1 none), E.dA = her heading then, E.dVx/dVy = her speed (blocks a tick), so the
    // drawing can tear her own wings off on the right sides and let the remains drift on. E.torn[i] = 1 when explosion 25 is there at
    // the same tick (her summoning unit broke and she's pulled back through the tear): F.torn[f] too, so her body is drawn sucked in.
    const E = this.expl, F = this.fighter;
    E.dF = new Int32Array(E.n).fill(-1); E.dA = new Float32Array(E.n); E.dVx = new Float32Array(E.n); E.dVy = new Float32Array(E.n); E.torn = new Uint8Array(E.n);
    if (!F) return;
    F.torn = new Uint8Array(F.n);
    const who = [];
    for (let f = 0; f < F.n; f++) if (F.dead[f] && F.hor[f] >= 2) who.push(f);
    if (!who.length) return;
    const P = {}, tears = [];
    for (let i = 0; i < E.n; i++) if (E.s[i] === 25) tears.push(i);
    for (let i = 0; i < E.n; i++) {
      const s = E.s[i];
      if (s !== 18 && s !== 20 && s !== 23) continue;
      const hor = s === 18 ? 2 : s === 20 ? 3 : 4, t = E.t[i];
      let best = 9, bf = -1, bx = 0, by = 0, bvx = 0, bvy = 0;
      for (const f of who) {
        if (F.hor[f] !== hor || Math.abs(F.tB[f] - t) > 0.11 || !fighterAt(F, f, F.tB[f], 0, P)) continue;
        const age = F.tB[f] - P.t0, px = P.x + P.vx * age, py = P.y + P.vy * age, d2 = (px - E.x[i]) ** 2 + (py - E.y[i]) ** 2;
        if (d2 < best) { best = d2; bf = f; bx = px; by = py; bvx = P.vx; bvy = P.vy; }
      }
      if (bf < 0) continue;
      E.dF[i] = bf; E.dA[i] = Math.atan2(bvy, bvx); E.dVx[i] = bvx; E.dVy[i] = bvy;
      for (const j of tears) if (Math.abs(E.t[j] - t) < 0.11 && (E.x[j] - bx) ** 2 + (E.y[j] - by) ** 2 < 9) { E.torn[i] = 1; F.torn[bf] = 1; break; }
    }
  }

  /** The last white shield angel horror f gave at or before t (its beam index, kind 7), or -1. */
  graceAt(f, t) {
    const F = this.fighter;
    if (!F || !F.gfS) return -1;
    let lo = F.gfS[f], hi = F.gfS[f + 1] - 1;
    if (hi < lo || this.laser.t[F.gfI[lo]] > t) return -1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.laser.t[F.gfI[mid]] <= t) lo = mid; else hi = mid - 1; }
    return F.gfI[lo];
  }

  /**
   * Angel horror f's combo around time t (14 Dec 2026, her second round): her strokes less than COMBO_GAP ticks apart are one combo.
   * out.k0, out.k1 = the first and last stroke (indexes into F.atkI), out.t0, out.t1 their times; the combo is the one whose strokes
   * are nearest t among those within `before` ticks ahead of t and `after` behind it. False if there is none.
   */
  comboAt(f, t, before, after, out) {
    const F = this.fighter, L = this.laser;
    if (!F || !F.atkS) return false;
    const a = F.atkS[f], b = F.atkS[f + 1];
    if (b <= a) return false;
    let lo = a, hi = b - 1; // the last stroke at or before t + before
    if (L.t[F.atkI[lo]] > t + before) return false;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (L.t[F.atkI[mid]] <= t + before) lo = mid; else hi = mid - 1; }
    let k1 = lo, k0 = lo;
    while (k0 > a && L.t[F.atkI[k0]] - L.t[F.atkI[k0 - 1]] <= COMBO_GAP) k0--;
    while (k1 < b - 1 && L.t[F.atkI[k1 + 1]] - L.t[F.atkI[k1]] <= COMBO_GAP) k1++;
    const t0 = L.t[F.atkI[k0]], t1 = L.t[F.atkI[k1]];
    if (t > t1 + after) return false;
    out.k0 = k0; out.k1 = k1; out.t0 = t0; out.t1 = t1;
    return true;
  }

  /** The last strike by creature f at or before t (its beam index), or -1. Beams are recorded in time order. */
  strikeAt(f, t, back = 0) {
    const F = this.fighter;
    if (!F || !F.atkS) return -1;
    let lo = F.atkS[f], hi = F.atkS[f + 1] - 1;
    if (hi < lo || this.laser.t[F.atkI[lo]] > t) return -1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.laser.t[F.atkI[mid]] <= t) lo = mid; else hi = mid - 1; }
    lo -= back;
    return lo >= F.atkS[f] ? F.atkI[lo] : -1;
  }

  matchAims() {
    const cand = [];
    for (const e of this.ents) if (e.kind === 0 && this.designs[e.design]._guns && this.designs[e.design]._guns.length) cand.push(e);
    this.aimStats = { shots: 0, matched: 0 };
    if (!cand.length) return;
    const ev = []; // [t, x, y, world angle]
    const P = this.plasma;
    for (let i = 0; i < P.n; i++) ev.push([P.t0[i], P.x[i], P.y[i], Math.atan2(P.vy[i], P.vx[i])]);
    const E = this.expl;
    for (let i = 0; i < E.n; i++) {
      if (E.s[i] !== 10) continue;
      for (let k = i + 1; k < E.n && k < i + 40 && E.t[k] === E.t[i]; k++)
        if (E.s[k] === 6) { ev.push([E.t[i], E.x[i], E.y[i], Math.atan2(E.y[k] - E.y[i], E.x[k] - E.x[i])]); break; }
    }
    ev.sort((a, b) => a[0] - b[0]);
    this.aimStats.shots = ev.length;
    // Per window of WIN ticks every turret goes into a fine grid as a circle covering where its centre
    // is during the window (ends and middle, plus the match tolerance), so a shot only checks the
    // one or two turrets near it.
    const WIN = 20, CELL = 24, A = { x: 0, y: 0, a: 0 }, B = { x: 0, y: 0, a: 0 }, M = { x: 0, y: 0, a: 0 }, tr = { x: 0, y: 0, a: 0 };
    const lists = cand.map(() => null), tolOf = (G) => 2.5 + 0.02 * Math.hypot(G.lx, G.ly);
    const gs = [], gg = [], gx0 = [], gy0 = [], gr = [];
    const place = (T, G, out) => { const c = Math.cos(T.a), s = Math.sin(T.a); out[0] = T.x + G.lx * c - G.ly * s; out[1] = T.y + G.lx * s + G.ly * c; };
    const pa = [0, 0], pb = [0, 0], pm = [0, 0];
    let k = 0;
    while (k < ev.length) {
      const w0 = ev[k][0];
      let k1 = k;
      while (k1 < ev.length && ev[k1][0] < w0 + WIN) k1++;
      const grid = new Map();
      gs.length = gg.length = gx0.length = gy0.length = gr.length = 0;
      cand.forEach((e, ci) => {
        if (e.t1 < w0) return;
        this.transform(e, w0, A); this.transform(e, w0 + WIN, B); this.transform(e, w0 + WIN / 2, M);
        const G = this.designs[e.design]._guns;
        for (let g = 0; g < G.length; g++) {
          place(A, G[g], pa); place(B, G[g], pb); place(M, G[g], pm);
          const r = Math.max(Math.hypot(pa[0] - pm[0], pa[1] - pm[1]), Math.hypot(pb[0] - pm[0], pb[1] - pm[1])) * 1.3 + tolOf(G[g]) + 0.5;
          const id = gs.length;
          gs.push(ci); gg.push(g); gx0.push(pm[0]); gy0.push(pm[1]); gr.push(r);
          for (let cy = Math.floor((pm[1] - r) / CELL); cy <= Math.floor((pm[1] + r) / CELL); cy++)
            for (let cx = Math.floor((pm[0] - r) / CELL); cx <= Math.floor((pm[0] + r) / CELL); cx++) {
              const key = cx * 100003 + cy, l = grid.get(key);
              if (l) l.push(id); else grid.set(key, [id]);
            }
        }
      });
      for (; k < k1; k++) {
        const [t, x, y, a] = ev[k];
        const l = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(y / CELL));
        if (!l) continue;
        let best = -1, bg = -1, bd = Infinity, ba = 0, last = -1;
        for (const id of l) {
          if ((gx0[id] - x) ** 2 + (gy0[id] - y) ** 2 > gr[id] * gr[id]) continue;
          const ci = gs[id], e = cand[ci], G = this.designs[e.design]._guns[gg[id]];
          if (e.t1 < t) continue;
          if (ci !== last) { this.transform(e, t, tr); last = ci; }
          place(tr, G, pm);
          const d = Math.hypot(pm[0] - x, pm[1] - y);
          if (d < tolOf(G) && d < bd) { bd = d; best = ci; bg = gg[id]; ba = a - tr.a; }
        }
        if (best < 0) continue;
        this.aimStats.matched++;
        const L = lists[best] || (lists[best] = this.designs[cand[best].design]._guns.map(() => []));
        L[bg].push(t, ba);
      }
    }
    cand.forEach((e, ci) => {
      if (!lists[ci]) return;
      e.aims = lists[ci].map((l) => {
        const n = l.length / 2, t = new Float32Array(n), a = new Float32Array(n);
        for (let j = 0; j < n; j++) { t[j] = l[j * 2]; a[j] = l[j * 2 + 1]; }
        return n ? { t, a } : null;
      });
    });
  }

  /**
   * Where turret g of ship e points at time t (ship-local radians), how many ticks since it last
   * fired and until it next fires (out.a, out.since, out.next). A pure function of t, like everything else here: the turret turns to
   * its next target in the moment before it fires (at most AIM_RATE, or faster if the shots come
   * quicker), holds there, and after AIM_IDLE ticks without firing swings back to rest (the way
   * the unit is drawn pointing in the designer: the middle of its open arc).
   */
  aimAt(e, g, t, out) {
    const G = this.designs[e.design]._guns[g], rest = G.rest;
    out.a = rest; out.since = 1e9; out.next = 1e9;
    const A = e.aims && e.aims[g];
    if (!A) return out;
    const T = A.t, n = T.length;
    const k = lowerBound(T, t + 1e-6) - 1; // last shot at or before t
    const hold = (tau) => {
      if (k < 0) return rest;
      const idle = tau - T[k];
      if (idle <= AIM_IDLE) return A.a[k];
      const u = Math.min(1, (idle - AIM_IDLE) / AIM_RETURN);
      return A.a[k] + angDiff(A.a[k], rest) * u * u * (3 - 2 * u);
    };
    if (k >= 0) out.since = t - T[k];
    if (k + 1 < n) out.next = T[k + 1] - t;
    if (k + 1 < n) {
      const tn = T[k + 1], an = A.a[k + 1];
      const from = k >= 0 ? A.a[k] : rest;
      const gap = k >= 0 ? tn - T[k] - 1 : Infinity;
      const S = Math.max(1, Math.min(gap, Math.max(3, Math.abs(angDiff(from, an)) / AIM_RATE)));
      if (tn - t < S) {
        const s0 = hold(tn - S), u = 1 - (tn - t) / S;
        out.a = s0 + angDiff(s0, an) * u * u * (3 - 2 * u);
        return out;
      }
    }
    out.a = hold(t);
    return out;
  }

  /** Interpolated transform. Ships: Catmull-Rom through 0.4 s samples. Chunks: analytic drift. */
  /**
   * Where beam i's ends are at time t: attached ends follow their ship or wreck, so a fading
   * beam stays on the block it hit. Writes out.x0, y0, x1, y1.
   */
  beamAt(i, t, out) {
    const L = this.laser, tr = this._tr || (this._tr = { x: 0, y: 0, a: 0 });
    out.x0 = L.x0[i]; out.y0 = L.y0[i]; out.x1 = L.x1[i]; out.y1 = L.y1[i];
    if (!L.src) return out;
    const s = L.src[i], d = L.dst[i], none = L.src.BYTES_PER_ELEMENT === 2 ? 0xffff : 0xffffffff;
    if (s !== none && this.ents[s]) {
      this.transform(this.ents[s], t, tr);
      const c = Math.cos(tr.a), n = Math.sin(tr.a);
      out.x0 = tr.x + L.sx[i] * c - L.sy[i] * n; out.y0 = tr.y + L.sx[i] * n + L.sy[i] * c;
    }
    if (d !== none && this.ents[d]) {
      this.transform(this.ents[d], t, tr);
      const c = Math.cos(tr.a), n = Math.sin(tr.a);
      out.x1 = tr.x + L.dx[i] * c - L.dy[i] * n; out.y1 = tr.y + L.dx[i] * n + L.dy[i] * c;
    }
    return out;
  }

  /**
   * How fast each ship or wreck (shoves included) can move, in blocks per tick, by index in
   * this.ents (Float32Array), with room for the curve between track samples to overshoot. The
   * renderer uses it to skip anything that can't have reached the screen since it last saw it,
   * without working out where it is. Per entity, so one wild shove doesn't slow everything down.
   */
  speeds() {
    if (this._speeds) return this._speeds;
    const out = new Float32Array(this.ents.length), S = this.sv, w = this.shoveEvery;
    this.ents.forEach((e, i) => {
      let v = 0;
      if (e.kind === 1) {
        // A wreck drifts at its speed; a shoved one also blends into each new record over w ticks
        // (smoothstep, so at most 1.5x the gap per w ticks) on top of its drift.
        let x = e.x0, y = e.y0, vx = e.vx, vy = e.vy, tk = e.t0;
        v = Math.hypot(vx, vy) * this.dt;
        for (let k = e.sv0; k < e.sv0 + e.svN; k++) {
          const d = (S.t[k] - tk) * this.dt, gap = Math.hypot(S.x[k] - (x + vx * d), S.y[k] - (y + vy * d));
          v = Math.max(v, Math.hypot(vx, vy) * this.dt + (gap * 1.5) / w, Math.hypot(S.vx[k], S.vy[k]) * this.dt);
          x = S.x[k]; y = S.y[k]; vx = S.vx[k]; vy = S.vy[k]; tk = S.t[k];
        }
      } else for (let k = e.s0 + 1; k < e.s0 + e.n; k++) v = Math.max(v, Math.hypot(this.tx[k] - this.tx[k - 1], this.ty[k] - this.ty[k - 1]) / this.TE);
      out[i] = v * 1.5 + 0.05;
    });
    return (this._speeds = out);
  }

  transform(e, t, out) {
    if (e.wingOf) { // one ship of a wing (wholeHulls.js): its place round the wing's middle; it turns a moment after the ones before it
      const w = e.wingOf; this.transform(w, Math.max(0, t - e.lag), out); const a = out.a; this.transform(w, t, out); wingPlace(w.wing.S, w.id, e.j, t, this._wp ||= { x: 0, y: 0 });
      out.x += this._wp.x; out.y += this._wp.y; out.a = a + 0.09 * Math.sin(t * 0.05 + e.j); return out;
    }
    if (e.kind === 1) {
      const s = (t - e.t0) * this.dt;
      out.a = e.a0 + e.va * s;
      if (!e.svN) { out.x = e.x0 + e.vx * s; out.y = e.y0 + e.vy * s; return out; }
      // Pushed debris: drift from the last record before t, and in the few ticks before the
      // next record blend into it (the push happened in that window), so motion stays smooth.
      const S = this.sv, b = e.sv0, n = e.svN;
      let lo = -1, hi = n - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.t[b + m] <= t) lo = m; else hi = m - 1; }
      let tk, x, y, vx, vy;
      if (lo < 0) { tk = e.t0; x = e.x0; y = e.y0; vx = e.vx; vy = e.vy; }
      else { const k = b + lo; tk = S.t[k]; x = S.x[k]; y = S.y[k]; vx = S.vx[k]; vy = S.vy[k]; }
      const d = (t - tk) * this.dt;
      out.x = x + vx * d; out.y = y + vy * d;
      if (lo + 1 < n) {
        const k = b + lo + 1, w = this.shoveEvery, u = 1 - (S.t[k] - t) / w;
        if (u > 0) {
          const f = u * u * (3 - 2 * u), dn = (S.t[k] - tk) * this.dt;
          out.x += (S.x[k] - (x + vx * dn)) * f; out.y += (S.y[k] - (y + vy * dn)) * f;
        }
      }
      return out;
    }
    const n = e.n, f = Math.max(0, t / this.TE);
    let i = Math.floor(f);
    if (i >= n - 1) {
      const b = e.s0 + n - 1, p = n > 1 ? b - 1 : b, u = f - (n - 1);
      out.x = this.tx[b] + (this.tx[b] - this.tx[p]) * u;
      out.y = this.ty[b] + (this.ty[b] - this.ty[p]) * u;
      out.a = this.ta[b] + (this.ta[b] - this.ta[p]) * u;
      return out;
    }
    const u = f - i, b = e.s0;
    const i0 = b + Math.max(0, i - 1), i1 = b + i, i2 = b + i + 1, i3 = b + Math.min(n - 1, i + 2);
    out.x = cr(this.tx[i0], this.tx[i1], this.tx[i2], this.tx[i3], u);
    out.y = cr(this.ty[i0], this.ty[i1], this.ty[i2], this.ty[i3], u);
    out.a = this.ta[i1] + (this.ta[i2] - this.ta[i1]) * u;
    return out;
  }

  computeBounds() {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const e of this.ents) {
      if (e.kind !== 0) continue;
      const x = this.tx[e.s0], y = this.ty[e.s0];
      const r = e.wing ? e.wing.S.r : e.radius;
      minX = Math.min(minX, x - r); maxX = Math.max(maxX, x + r);
      minY = Math.min(minY, y - r); maxY = Math.max(maxY, y + r);
    }
    const pad = 200;
    this.bounds = { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };
  }

  /** Ships remaining per team, once per simulated second, for the timeline graph. */
  computeStrength() {
    const secs = Math.ceil(this.ticks * this.dt) + 1, per = Math.round(1 / this.dt);
    this.teams = Math.max(2, this.meta.teams || 2); // sides (free-for-all battles have more than two)
    const s = [];
    for (let t = 0; t < this.teams; t++) s.push(new Float32Array(secs));
    if (this.whole) { // (counted by the second a ship goes in: far too many ships to walk through every second for each)
      const gone = s.map(() => new Float64Array(secs + 1)), all = new Float64Array(this.teams), lost = (team, t) => { if (t < Infinity) gone[team][Math.min(secs, Math.ceil(t / per))]++; };
      for (const e of this.ents) if (e.kind === 0) { all[e.team] += e.wing ? e.wing.n : 1; if (e.wing) for (let j = 0; j < e.wing.n; j++) lost(e.team, this.whole.diesAt(e, j)); else lost(e.team, e.t1); }
      s.forEach((L, t) => { let n = all[t]; for (let k = 0; k < secs; k++) L[k] = n -= gone[t][k]; });
    } else for (const e of this.ents) {
      if (e.kind !== 0) continue;
      const end = e.t1 === Infinity ? secs : Math.min(secs, Math.ceil(e.t1 / per));
      for (let k = 0; k < end; k++) s[e.team][k]++;
    }
    // Horrors (8 Dec 2026) aren't ships: count them from their paths, and their bar is full at their most at once.
    const H = this.meta.horror, F = this.fighter;
    this.horrorsDrawn = null;
    if (H && F && H.team < this.teams) {
      const L = s[H.team];
      for (let f = 0; f < F.n; f++) {
        if (F.hor[f] !== 1) continue; // horrors only (angels are 2)
        const a = Math.max(0, Math.ceil(F.tA[f] / per)), b = F.dead[f] ? Math.min(secs, Math.ceil(F.tB[f] / per)) : secs;
        for (let k = a; k < b; k++) L[k]++;
      }
      if (H.count) { // a battle that draws only some of them says how many there really were; both are shown (owner, 2 Jan 2027)
        const all = new Float32Array(secs); for (let k = 0; k < secs; k++) { all[k] = H.count[Math.min(k, H.count.length - 1)] || 0; L[k] = Math.min(L[k], all[k]); }
        this.horrorsDrawn = L; s[H.team] = all;
      }
    }
    this.strength = s;
    this.startCount = s.map((x) => x[0]);
    if (H && H.team < this.teams) this.startCount[H.team] = Math.max(1, s[H.team].reduce((a, v) => Math.max(a, v), 0));
  }
}

const AIM_RATE = 0.25, AIM_IDLE = 40, AIM_RETURN = 15; // turret turning: radians a tick; ticks before it turns back to rest, and how long that takes
const angDiff = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
/** For each block of an entity, the block index on each side (+x, -x, +y, -y), or -1. Built once. */
function neighbours(e) {
  const n = e.lx.length, nb = new Int32Array(n * 4), w = e.w, h = e.h, map = e.map;
  for (let i = 0; i < n; i++) {
    const x = Math.round(e.lx[i] + w / 2 - 0.5), y = Math.round(e.ly[i] + h / 2 - 0.5), o = i * 4;
    nb[o] = x + 1 < w ? map[y * w + x + 1] : -1;
    nb[o + 1] = x > 0 ? map[y * w + x - 1] : -1;
    nb[o + 2] = y + 1 < h ? map[(y + 1) * w + x] : -1;
    nb[o + 3] = y > 0 ? map[(y - 1) * w + x] : -1;
  }
  return (e.nb = nb);
}
/**
 * For each cell of a design: 1 + its position (u * n + v) inside its multi-block unit (plasma
 * cannon / flak / shield 10x10, fighter bay 6x6, auto gun 2x2), plus n² × the way the unit's guns
 * point (0..7, see weaponLook.js; shields always 0); for a single-block weapon 1 + the way it
 * points; else 0. Units never touch (the designer refuses that), so each connected group of one
 * type is one unit and its bounding box gives the position. Cached on the design.
 */
const SINGLE_GUN = new Set([BT.LASER, BT.CANNON, BT.MISSILE, BT.PD, BT.GUIDED]);
function unitPos(d) {
  if (d._unit) return d._unit;
  const { w, h, cells } = d, out = new Uint16Array(w * h), seen = new Uint8Array(w * h), stack = [];
  const guns = [], gunOf = new Int16Array(w * h).fill(-1);
  for (let s = 0; s < cells.length; s++) {
    const T = cells[s];
    if (SINGLE_GUN.has(T)) { out[s] = 1 + openDir(cells, w, h, s); continue; }
    if (!MULTIBLOCK[T] || seen[s]) continue;
    const N = MULTIBLOCK[T].size;
    const group = [];
    let x0 = Infinity, y0 = Infinity;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const c = stack.pop(), x = c % w, y = (c / w) | 0;
      group.push(c); x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1])
        if (n >= 0 && !seen[n] && cells[n] === T) { seen[n] = 1; stack.push(n); }
    }
    let dir = 0;
    if (T !== BT.SHIELD && T !== BT.RIFT && T !== BT.CARGO && T !== BT.CLONE && T !== BT.HORROR && T !== BT.ANGEL && T !== BT.DRAGON && T !== BT.WITCH && T !== BT.MEGA && T !== BT.GIGA && T !== BT.TERA) { // unit thrusters (15 Dec 2026), shields, rift engines, merchant holds, horror pods and angels' circles don't point
      const lf = lineOfFire(cells, null, w, h, group[0], {}, group);
      dir = unitDir({ m0: lf.m0, m1: lf.m1, route: lf.buried && T === BT.BAY ? bayRoute(cells, null, w, h, group) : null });
    }
    if ((T === BT.MEGA || T === BT.GIGA || T === BT.TERA) && group.length !== N * N) continue; // an old one-block mega thruster (before 15 Dec 2026): drawn whole
    for (const c of group) out[c] = 1 + Math.min(N - 1, (c % w) - x0) * N + Math.min(N - 1, ((c / w) | 0) - y0) + dir * N * N;
    if (T === BT.FLAK || T === BT.LANCE) { // big turrets that turn to aim (see ReplayModel.matchAims)
      let sx = 0, sy = 0;
      for (const c of group) { sx += (c % w) + 0.5 - w / 2; sy += ((c / w) | 0) + 0.5 - h / 2; gunOf[c] = guns.length; }
      guns.push({ type: T, lx: sx / group.length, ly: sy / group.length, rest: lookAngle(dir) });
    }
  }
  d._guns = guns; d._gunOf = gunOf;
  return (d._unit = out);
}

/**
 * Fighters (shot kind 4, Nov 2026) are recorded like guided missiles: launch point, then a point
 * on their path every few ticks (gmRec/gmT/gmX/gmY) up to where they were shot down. Null if the
 * replay has no fighters.
 *
 * Kept compact (30 Nov 2026: 4,000 four-bay carriers a side put ~96,000 fighters in the air and
 * ~29 million points in 3 minutes of battle; the old version made a little list per point and per
 * piece, several GB, and the browser tab ran out of memory). Now each fighter f has its points
 * listed in `pt` from `start[f]` to `start[f + 1]`: the first is its launch (the shot record), the
 * rest are indexes into the replay's own gm columns, so a point costs 4 bytes. `fighterAt()` finds
 * where a fighter is at a moment; `F.live(t)` lists the fighters around in each slice of
 * FIGHTER_SLICE ticks (from launch to its last point, plus FIGHTER_POST for one shot down).
 * Drawn exactly as before: straight pieces between points, a launch flash on the first piece, a
 * shot-down fighter tumbling on from its last piece.
 */
export const FIGHTER_SLICE = 16, FIGHTER_POST = 13; // the renderer's FIGHTER_DEATH (12) must stay under FIGHTER_POST
function fighters(c, q) {
  if (!c.gmRec || (!c.shotKind.includes(4) && !c.shotKind.includes(9) && !c.shotKind.includes(10) && !c.shotKind.includes(11) && !c.shotKind.includes(13))) return null;
  const nShot = c.shotT0.length, fOf = new Int32Array(nShot).fill(-1);
  let n = 0;
  for (let i = 0; i < nShot; i++) if (c.shotKind[i] === 4 || c.shotKind[i] === 9 || c.shotKind[i] === 10 || c.shotKind[i] === 11 || c.shotKind[i] === 13) fOf[i] = n++; // 13: witches (11 Dec 2026) // 9: interdimensional horrors (8 Dec 2026), 10: angels, 11: dragons (11 Dec 2026), recorded like fighters
  const fid = new Uint32Array(n), start = new Uint32Array(n + 1);
  for (let i = 0; i < nShot; i++) if (fOf[i] >= 0) { fid[fOf[i]] = i; start[fOf[i] + 1] = 1; } // the launch point
  const ng = c.gmRec.length;
  for (let k = 0; k < ng; k++) { const f = fOf[c.gmRec[k]]; if (f >= 0) start[f + 1]++; }
  for (let f = 0; f < n; f++) start[f + 1] += start[f];
  const pt = new Uint32Array(start[n]), fill = start.slice(0, n);
  for (let f = 0; f < n; f++) pt[fill[f]++] = 0xffffffff; // launch: read from the shot record
  for (let k = 0; k < ng; k++) { const f = fOf[c.gmRec[k]]; if (f >= 0) pt[fill[f]++] = k; } // in recorded (time) order
  const F = { n, fid, start, pt, gmT: c.gmT, gmX: c.gmX, gmY: c.gmY, shotT0: c.shotT0, shotX: c.shotX, shotY: c.shotY, q,
    team: new Uint8Array(n), dead: new Uint8Array(n), tA: new Float32Array(n), tB: new Float32Array(n), hor: new Uint8Array(n),
    // Shortcuts for fighterAt (playback moves on a little each frame; answers never depend on them): hint = the point
    // found last time; c* = the piece a flying fighter was on last time (c1 > t >= c0 means it still is).
    hint: new Uint32Array(n), c0: new Float32Array(n), c1: new Float32Array(n), cx: new Float32Array(n), cy: new Float32Array(n),
    cvx: new Float32Array(n), cvy: new Float32Array(n), cfirst: new Uint8Array(n) };
  let last = 0;
  for (let f = 0; f < n; f++) {
    const i = fid[f];
    F.team[f] = c.shotTeam[i]; F.dead[f] = c.shotHit[i] === 2 ? 1 : 0; F.hor[f] = c.shotKind[i] === 9 ? 1 : c.shotKind[i] === 10 ? 2 : c.shotKind[i] === 11 ? 3 : c.shotKind[i] === 13 ? 4 : 0;
    F.tA[f] = c.shotT0[i];
    F.tB[f] = start[f + 1] - start[f] > 1 ? Math.max(c.shotT0[i], c.gmT[pt[start[f + 1] - 1]] / 10) : c.shotT0[i];
    const b = Math.floor((F.tB[f] + (F.dead[f] ? FIGHTER_POST : 0)) / FIGHTER_SLICE);
    if (b > last) last = b;
  }
  // Which fighters are around in each slice (like liveIndex, over fighters instead of pieces).
  const ls = new Uint32Array(last + 2);
  const sliceOf = (f) => [Math.max(0, Math.floor(F.tA[f] / FIGHTER_SLICE)), Math.floor((F.tB[f] + (F.dead[f] ? FIGHTER_POST : 0)) / FIGHTER_SLICE)];
  for (let f = 0; f < n; f++) { const [a, b] = sliceOf(f); for (let s = a; s <= b; s++) ls[s + 1]++; }
  for (let s = 0; s <= last; s++) ls[s + 1] += ls[s];
  const li = new Uint32Array(ls[last + 1]), lf = ls.slice(0, last + 1);
  for (let f = 0; f < n; f++) { const [a, b] = sliceOf(f); for (let s = a; s <= b; s++) li[lf[s]++] = f; }
  F.liveIdx = li;
  F.live = (t) => { const s = Math.floor(t / FIGHTER_SLICE); return s < 0 || s > last ? [0, 0] : [ls[s], ls[s + 1]]; };
  return F;
}

/** Time of fighter f's point k (0 = launch). */
function fpT(F, f, k) { return k === 0 ? F.shotT0[F.fid[f]] : F.gmT[F.pt[F.start[f] + k]] / 10; }
function fpX(F, f, k) { return k === 0 ? F.shotX[F.fid[f]] / F.q : F.gmX[F.pt[F.start[f] + k]] / F.q; }
function fpY(F, f, k) { return k === 0 ? F.shotY[F.fid[f]] / F.q : F.gmY[F.pt[F.start[f] + k]] / F.q; }

/** A dragon's fireballs this close together (ticks) are one breath (they come 1 apart; its breaths 14 or more). */
export const BREATH_GAP = 2.5;

/** Strikes of one creature this close together (ticks) are one burst (a witch's come 3 apart; her bursts 15 or more). */
export const BURST_GAP = 4.5;
export const COMBO_GAP = 6; // ticks: an angel horror's strokes this close together are one combo (ANGEL.gap is 4; 14 Dec 2026)

/** The last point of fighter f's path at or before t (0 … points − 1). */
function fpFind(F, f, t) {
  let lo = 0, hi = F.start[f + 1] - F.start[f] - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fpT(F, f, mid) <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

/**
 * Where creature f is at time t, smoothly (13 Dec 2026, for the witch's animation): a curve through its recorded points (a Hermite
 * spline, each point's speed taken from its neighbours either side) instead of fighterAt's straight pieces, whose heading jumps at
 * every point. out = { x, y, vx, vy (blocks a tick) }. t is held within its life (so it can be asked about a little before it came
 * or after it died). False if it has no path.
 */
export function creatureAt(F, f, t, out) {
  const m = F.start[f + 1] - F.start[f];
  if (m < 2) return false;
  const tt = t < F.tA[f] ? F.tA[f] : t > F.tB[f] ? F.tB[f] : t;
  let a = fpFind(F, f, tt);
  while (a > 0 && fpT(F, f, a - 1) >= fpT(F, f, a)) a--; // points at the same tick: the first of them
  let b = a + 1;
  while (b < m - 1 && fpT(F, f, b) <= fpT(F, f, a)) b++;
  if (b > m - 1 || fpT(F, f, b) <= fpT(F, f, a)) { // at its very last point: the piece before it
    b = a; a--;
    while (a > 0 && fpT(F, f, a) >= fpT(F, f, b)) a--;
    if (a < 0 || fpT(F, f, a) >= fpT(F, f, b)) { out.x = fpX(F, f, b); out.y = fpY(F, f, b); out.vx = 0; out.vy = 0; return true; }
  }
  const ta = fpT(F, f, a), tb = fpT(F, f, b), h = tb - ta, xa = fpX(F, f, a), ya = fpY(F, f, a), xb = fpX(F, f, b), yb = fpY(F, f, b);
  let p = a - 1, n = b + 1;
  while (p > 0 && fpT(F, f, p) >= ta) p--;
  while (n < m - 1 && fpT(F, f, n) <= tb) n++;
  let max = (xb - xa) / h, may = (yb - ya) / h, mbx = max, mby = may; // speeds at a and b: this piece's own at the path's ends
  if (p >= 0 && fpT(F, f, p) < ta) { const d = tb - fpT(F, f, p); max = (xb - fpX(F, f, p)) / d; may = (yb - fpY(F, f, p)) / d; }
  if (n <= m - 1 && fpT(F, f, n) > tb) { const d = fpT(F, f, n) - ta; mbx = (fpX(F, f, n) - xa) / d; mby = (fpY(F, f, n) - ya) / d; }
  const u = (tt - ta) / h, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  out.x = h00 * xa + h10 * h * max + h01 * xb + h11 * h * mbx;
  out.y = h00 * ya + h10 * h * may + h01 * yb + h11 * h * mby;
  const d00 = (6 * u2 - 6 * u) / h, d10 = 3 * u2 - 4 * u + 1, d01 = -d00, d11 = 3 * u2 - 2 * u;
  out.vx = d00 * xa + d10 * max + d01 * xb + d11 * mbx;
  out.vy = d00 * ya + d10 * may + d01 * yb + d11 * mby;
  return true;
}

/** How far creature f has travelled along its path, point by point (worked out once, kept on F). */
function creatureCum(F, f) {
  const M = F._cum || (F._cum = new Map());
  let c = M.get(f);
  if (c) return c;
  const m = F.start[f + 1] - F.start[f];
  c = new Float32Array(Math.max(1, m));
  for (let k = 1; k < m; k++) c[k] = c[k - 1] + Math.hypot(fpX(F, f, k) - fpX(F, f, k - 1), fpY(F, f, k) - fpY(F, f, k - 1));
  M.set(f, c);
  return c;
}

/** Blocks creature f has travelled by time t (its strides are measured out along this, so its hands stay where they're planted). */
export function creatureDist(F, f, t) {
  const c = creatureCum(F, f), m = c.length;
  if (m < 2 || t <= F.tA[f]) return 0;
  if (t >= F.tB[f]) return c[m - 1];
  const a = Math.min(m - 2, fpFind(F, f, t)), ta = fpT(F, f, a), tb = fpT(F, f, a + 1);
  return tb > ta ? c[a] + (c[a + 1] - c[a]) * Math.min(1, (t - ta) / (tb - ta)) : c[a];
}

/** The time creature f first had travelled s blocks (its launch for s <= 0, its last point past its whole path). */
export function creatureTimeAt(F, f, s) {
  const c = creatureCum(F, f), m = c.length;
  if (m < 2 || s <= 0) return F.tA[f];
  if (s > c[m - 1]) return F.tB[f];
  let lo = 0, hi = m - 1; // the last point it had travelled less than s at
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (c[mid] < s) lo = mid; else hi = mid - 1; }
  const a = Math.min(m - 2, lo), ta = fpT(F, f, a), tb = fpT(F, f, a + 1);
  return c[a + 1] > c[a] ? ta + (tb - ta) * (s - c[a]) / (c[a + 1] - c[a]) : ta;
}

/**
 * Where fighter f is at time t, as the straight piece it's on: out = { x, y (piece start), vx, vy
 * (per tick), t0, t1, first (it's the launch piece) }. Returns 1 while it flies, 2 for a fighter
 * shot down within `death` ticks of its last point (out = its last piece), 0 otherwise.
 */
export function fighterAt(F, f, t, death, out) {
  if (t >= F.c0[f] && t < F.c1[f]) { // still on the piece found last time
    out.x = F.cx[f]; out.y = F.cy[f]; out.vx = F.cvx[f]; out.vy = F.cvy[f]; out.t0 = F.c0[f]; out.t1 = F.c1[f]; out.first = F.cfirst[f] === 1;
    return 1;
  }
  const s = F.start[f], m = F.start[f + 1] - s;
  if (m < 2 || t < F.tA[f]) return 0;
  // a = the last point whose time is <= t (times never go backwards along a fighter's path). Last frame's
  // answer or the next point usually is it; else search. The result never depends on the hint.
  let a = -1;
  const h = F.hint[f];
  for (let k = h; k <= h + 1 && k < m; k++) if (fpT(F, f, k) <= t && (k === m - 1 || fpT(F, f, k + 1) > t)) { a = k; break; }
  if (a < 0) {
    let lo = 0, hi = m - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fpT(F, f, mid) <= t) lo = mid; else hi = mid - 1; }
    a = lo;
  }
  F.hint[f] = a;
  let state = 1;
  if (a === m - 1) { // at or past its last point
    const tl = fpT(F, f, a);
    if (t > tl && !(F.dead[f] && t < tl + death)) return 0;
    state = t > tl ? 2 : 1;
    while (a > 0 && fpT(F, f, a - 1) >= tl) a--; // its last piece ends at the first point with that time
    if (a === 0) return 0;
    a--;
  }
  let b = a + 1;
  while (b < m - 1 && fpT(F, f, b) <= fpT(F, f, a)) b++;
  const ta = fpT(F, f, a), tb = fpT(F, f, b);
  if (tb <= ta) return 0;
  const i = F.fid[f], q = F.q;
  const xa = a === 0 ? F.shotX[i] / q : F.gmX[F.pt[s + a]] / q, ya = a === 0 ? F.shotY[i] / q : F.gmY[F.pt[s + a]] / q;
  const xb = F.gmX[F.pt[s + b]] / q, yb = F.gmY[F.pt[s + b]] / q;
  const fr = Math.fround; // single precision like the old piece lists, so both paths here give the same numbers
  out.x = fr(xa); out.y = fr(ya); out.vx = fr((xb - xa) / (tb - ta)); out.vy = fr((yb - ya) / (tb - ta)); out.t0 = fr(ta); out.t1 = fr(tb); out.first = a === 0;
  if (state === 1) { F.c0[f] = ta; F.c1[f] = tb; F.cx[f] = xa; F.cy[f] = ya; F.cvx[f] = out.vx; F.cvy[f] = out.vy; F.cfirst[f] = a === 0 ? 1 : 0; }
  return state;
}

/**
 * Guided missiles (shot kind 3, Nov 2026) are recorded as points on their path (gmRec/gmT/gmX/gmY).
 * Each stretch between two points becomes a straight piece drawn like any heavy missile, with
 * a0 = the missile's age at the start of the piece (so its smoke trail keeps growing). Merged into
 * the missile list and sorted by start time. Replays without guided missiles are returned as is.
 */
/**
 * Which shots are around in each slice of LIVE_SLICE ticks (21 Nov 2026). Drawing used to look at
 * every shot fired within the longest flight of its kind (30 s for shells, 90 s for missiles), and
 * nearly all of those had long since hit: in a 4,000-ship battle 20 shells were looked at for every
 * one still flying. Now a frame only looks at the shots listed for its slice: S.live(t) gives the
 * [from, to) range in S.liveIdx. Each shot is listed from LIVE_PRE ticks before it fires (plasma's
 * charge-up glow) to LIVE_POST after it ends (impact sparks), in firing order within a slice.
 */
export const LIVE_SLICE = 16, LIVE_PRE = 16, LIVE_POST = 6;
function liveIndex(S) {
  const n = S.n, a = new Int32Array(n), b = new Int32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    a[i] = Math.max(0, Math.floor((S.t0[i] - LIVE_PRE) / LIVE_SLICE));
    b[i] = Math.max(a[i], Math.floor((S.t1[i] + LIVE_POST) / LIVE_SLICE));
    if (b[i] > last) last = b[i];
  }
  const start = new Int32Array(last + 2);
  for (let i = 0; i < n; i++) for (let k = a[i]; k <= b[i]; k++) start[k + 1]++;
  for (let k = 0; k <= last; k++) start[k + 1] += start[k];
  const idx = new Int32Array(start[last + 1]), fill = start.slice(0, last + 1);
  for (let i = 0; i < n; i++) for (let k = a[i]; k <= b[i]; k++) idx[fill[k]++] = i;
  S.liveStart = start; S.liveIdx = idx;
  S.live = (t) => { const k = Math.floor(t / LIVE_SLICE); return k < 0 || k > last ? [0, 0] : [start[k], start[k + 1]]; };
  return S;
}

function withGuided(S, c, q) {
  if (!c.gmRec || !c.gmRec.length || !c.shotKind.includes(3)) return S;
  const pts = new Map();
  for (let k = 0; k < c.gmRec.length; k++) {
    const r = c.gmRec[k];
    if (c.shotKind[r] !== 3) continue; // fighters' points share these columns (30 Nov 2026: they were all collected here too)
    if (!pts.has(r)) pts.set(r, []);
    pts.get(r).push(c.gmT[k] / 10, c.gmX[k] / q, c.gmY[k] / q);
  }
  const seg = [];
  for (let i = 0; i < c.shotT0.length; i++) {
    if (c.shotKind[i] !== 3) continue;
    const t0 = c.shotT0[i], p = [t0, c.shotX[i] / q, c.shotY[i] / q, ...(pts.get(i) || [])];
    const last = p.length / 3 - 1;
    for (let k = 0; k < last; k++) {
      const ta = p[k * 3], tb = p[k * 3 + 3];
      if (tb <= ta) continue;
      const xa = p[k * 3 + 1], ya = p[k * 3 + 2];
      seg.push([ta, tb, xa, ya, (p[k * 3 + 4] - xa) / (tb - ta), (p[k * 3 + 5] - ya) / (tb - ta), k === last - 1 ? c.shotHit[i] : 1, c.shotTeam[i], ta - t0]);
    }
  }
  if (!seg.length) return S;
  const all = [];
  for (let k = 0; k < S.n; k++) all.push([S.t0[k], S.t1[k], S.x[k], S.y[k], S.vx[k], S.vy[k], S.hit[k], S.team[k], 0]);
  for (const x of seg) all.push(x); // not push(...seg): a big battle has far more pieces than a call can take arguments
  all.sort((a, b) => a[0] - b[0]);
  const n = all.length, out = { n, t0: new Float32Array(n), t1: new Float32Array(n), x: new Float32Array(n), y: new Float32Array(n),
    vx: new Float32Array(n), vy: new Float32Array(n), hit: new Uint8Array(n), team: new Uint8Array(n), a0: new Float32Array(n), maxFlight: S.maxFlight };
  all.forEach((r, k) => {
    out.t0[k] = r[0]; out.t1[k] = r[1]; out.x[k] = r[2]; out.y[k] = r[3]; out.vx[k] = r[4]; out.vy[k] = r[5]; out.hit[k] = r[6]; out.team[k] = r[7]; out.a0[k] = r[8];
    if (r[1] - r[0] > out.maxFlight) out.maxFlight = r[1] - r[0];
  });
  return out;
}
