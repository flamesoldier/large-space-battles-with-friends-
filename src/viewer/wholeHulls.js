// Replays of battles fought whole (src/sim/fleet.js, 28 Dec 2026): hundreds of thousands of ships whose damage was recorded by sections
// of the hull, not block by block. This works out, for the ships on screen only, which blocks are gone and how wrecks break up, and
// forgets it again when there is too much of it. Like the rest of the viewer: everything is a pure function of replay time.
import { sectionGrid } from '../sim/fleet.js';
import { hash01 } from '../shared/rng.js';
import { wingShape } from '../shared/wings.js';

const STAGES = 6, KEEP = 40e6; // blocks' worth of worn hulls and wrecks kept at once
const rnd = (a, b) => hash01(a * 7919 + 13, b);

export class WholeHulls {
  constructor(model, c) {
    this.m = model; this.c = c; const n = (this.n = model.meta.shipCount);
    const by = (E) => { const st = new Uint32Array(n + 1); for (let i = 0; i < E.length; i++) st[E[i] + 1]++; for (let i = 0; i < n; i++) st[i + 1] += st[i]; const at = new Uint32Array(E.length), f = st.slice(0, n); for (let i = 0; i < E.length; i++) at[f[E[i]]++] = i; return { st, at }; };
    this.sd = by(c.sdEnt); this.bk = by(c.bkEnt);
    this.cache = new Map(); this.kept = 0; this.frame = 0; this.out = []; this.far = new Map(); this.pos = new Float64Array(n * 3).fill(NaN);
    for (let i = 0; i < n; i++) model.ents[i].id = i;
    // Fought in wings (src/sim/wings.js, 30 Dec 2026): ent i is then a whole wing where wgNum[i] > 1. Its ships get an ent of their own (member)
    // only when they are drawn: 3.4 million of them would be more than a tab holds.
    this.total = n; this.members = 0;
    if (c.wgNum) { const shapes = new Map(); let at = 0; for (let i = 0; i < n; i++) { const m = c.wgNum[i], e = model.ents[i]; if (m > 1) { const k = `${e.design}|${m}`; let S = shapes.get(k); if (!S) shapes.set(k, (S = wingShape(e.w, e.h, m))); e.wing = { n: m, first: at, S, mem: null }; } at += m; } this.total = at; }
  }
  /** The tick ship j of a wing dies (its ships die in order), or Infinity. */
  diesAt(e, j) { const t = this.c.wgT1[e.wing.first + j]; return t === 65535 ? Infinity : t; }
  /** Every ship a wing loses: tr = where, f(when, its radius). */
  eachDeath(e, tr, f) { const o = { wingOf: e, j: 0, lag: 0 }; for (let j = 0; j < e.wing.n; j++) { const t = this.diesAt(e, j); if (t === Infinity) break; o.j = j; this.m.transform(o, t, tr); f(t, e.radius); } }
  member(e, j) {
    const W = e.wing; W.mem ||= []; let s = W.mem[j]; if (s) return s;
    if (++this.members > 300000) { for (const o of this.m.ents) if (o.wing) o.wing.mem = null; this.members = 1; this.cache.clear(); this.made?.clear(); this.kept = 0; W.mem = []; }
    const T = e.tpl; s = { ...e, wing: null, wingOf: e, j, lag: rnd(j, 21) * 9, id: this.n + W.first + j, t1: this.diesAt(e, j), death: T.death, secT: undefined, secDir: null, secOff: null, brk: null, offT: null, gone: false, _aimA: null, _aimS: null };
    return (W.mem[j] = s);
  }
  /** What a ship of a wing loses in its last seconds: not recorded, so made up from its number (hit from one side, a few sections going one after another). */
  lastSeconds(e) {
    if (e.t1 === Infinity || e.w * e.h < 30) return null;
    const { sw, sh } = this.secs(e), n = sw * sh, t = new Float32Array(n * STAGES).fill(Infinity), dir = new Uint8Array(n), d = Math.floor(rnd(e.id, 31) * 8), a = (d / 8) * Math.PI * 2, cx = 0.5 + 0.5 * Math.cos(a), cy = 0.5 + 0.5 * Math.sin(a);
    for (let s = 0; s < n; s++) { dir[s] = d; const far = Math.hypot(((s % sw) + 0.5) / sw - cx, (((s / sw) | 0) + 0.5) / sh - cy), f = 1 - far * 1.3 - 0.25 * rnd(e.id + s, 32); for (let g = 0; g < Math.min(STAGES, f * 8); g++) t[s * STAGES + g] = e.t1 - (30 + 25 * rnd(e.id, 33)) * Math.max(0, f - g * 0.12) * (0.6 + 0.4 * rnd(s, 34)); }
    e.secDir = dir; e.secOff = null; return t;
  }
  /** A design's blocks by section: { S, sw, sh, start, blk }. */
  secs(e) {
    const T = e.tpl; if (T.secs) return T.secs;
    const { S, sw, sh } = sectionGrid(e.w, e.h), n = T.lx.length, of = new Uint16Array(n), start = new Uint32Array(sw * sh + 1);
    for (let i = 0; i < n; i++) { of[i] = Math.floor((T.ly[i] + e.h / 2) / S) * sw + Math.floor((T.lx[i] + e.w / 2) / S); start[of[i] + 1]++; }
    for (let s = 0; s < sw * sh; s++) start[s + 1] += start[s];
    const blk = new Uint32Array(n), f = start.slice(); for (let i = 0; i < n; i++) blk[f[of[i]]++] = i;
    return (T.secs = { S, sw, sh, start, blk, of });
  }
  /** When each sixth of each of ship i's sections went: secT[section × 6 + sixth], and the side it was hit from. */
  sections(e) {
    if (e.secT !== undefined) return e.secT;
    if (e.wingOf) return (e.secT = this.lastSeconds(e));
    const i = e.id, a = this.sd.st[i], b = this.sd.st[i + 1], a2 = this.bk.st[i], b2 = this.bk.st[i + 1];
    if (a === b && a2 === b2) return (e.secT = null);
    const { sw, sh } = this.secs(e), t = new Float32Array(sw * sh * STAGES).fill(Infinity), dir = new Uint8Array(sw * sh).fill(255), c = this.c;
    for (let k = a; k < b; k++) { const q = this.sd.at[k], v = c.sdSec[q], s = v >> 6, stage = (v >> 3) & 7; if (dir[s] === 255) dir[s] = v & 7; for (let g = stage - 1; g >= 0 && t[s * STAGES + g] === Infinity; g--) t[s * STAGES + g] = c.sdT[q]; }
    const off = new Float32Array(sw * sh).fill(Infinity); let any = false;
    for (let k = a2; k < b2; k++) { const q = this.bk.at[k]; off[c.bkSec[q]] = c.bkT[q]; any = true; }
    e.secDir = dir; e.secOff = any ? off : null;
    return (e.secT = t);
  }
  keep(key, blocks, drop) { this.cache.delete(key); this.cache.set(key, { f: this.frame, blocks, drop }); this.kept += blocks; }
  used(key) { const v = this.cache.get(key); if (v && v.f !== this.frame) { v.f = this.frame; this.cache.delete(key); this.cache.set(key, v); } }
  tidy() { for (const [k, v] of this.cache) { if (this.kept < KEEP || v.f === this.frame) break; v.drop(); this.kept -= v.blocks; this.cache.delete(k); } }

  /** Ship e's own `death` (when each of its blocks goes), made when it is first looked at close up. */
  wear(e) {
    if (e.death !== e.tpl.death) { this.used(e); return; }
    const t = this.sections(e); if (!t) return;
    const { S, start, blk } = this.secs(e), n = e.lx.length, d = new Float32Array(n).fill(Infinity), dir = e.secDir, off = e.secOff, key = (this._key ||= new Float32Array(4096)), T = e.tpl;
    for (let s = 0; s < dir.length; s++) {
      const worn = t[s * STAGES] !== Infinity, o = off ? off[s] : Infinity;
      if (!worn && o === Infinity) continue;
      const L = Array.from(blk.subarray(start[s], start[s + 1])), m = L.length;
      if (worn) { // from the side it was hit, raggedly
        const a = (dir[s] / 8) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        const K = new Map(); for (const i of L) K.set(i, -(T.lx[i] * c + T.ly[i] * sn) + rnd(i, e.id & 1023) * S * 0.7);
        L.sort((x, y) => K.get(x) - K.get(y));
      }
      for (let q = 0; q < m; q++) { const i = L[q], g = Math.min(STAGES - 1, Math.floor((q * STAGES) / m)), at = t[s * STAGES + g]; d[i] = Math.min(at === Infinity ? Infinity : at + rnd(i, 3) * 4, o); }
    }
    e.death = d; this.keep(e, n, () => { e.death = e.tpl.death; e.lodC = null; e.shMap = null; });
  }

  /** The pieces a ship breaks into: seeds in its own frame and how each drifts. k = 0: the ship's end; else its k-th breaking-off. */
  breaks(e, T0) {
    const key = T0; const B = (e.brk ||= new Map()); let P = B.get(key); if (P) return P;
    const m = this.m, tr = { x: 0, y: 0, a: 0 }, tp = { x: 0, y: 0, a: 0 }; m.transform(e, T0, tr); m.transform(e, T0 - 3, tp);
    const vx = (tr.x - tp.x) / 3, vy = (tr.y - tp.y) / 3, c = Math.cos(tr.a), s = Math.sin(tr.a), n = e.radius < 6 ? 2 : e.radius < 25 ? 3 : e.radius < 90 ? 5 : 7, sx = [], sy = [], q = [];
    for (let k = 0; k < n; k++) {
      const r = e.id + k * 131 + T0; const x = (rnd(r, 1) - 0.5) * e.w * 0.8, y = (rnd(r, 2) - 0.5) * e.h * 0.8, l = Math.hypot(x, y) || 1, out = (1.5 + 5 * rnd(r, 3)) / 10 * Math.min(1.4, 0.6 + 8 / e.radius);
      sx.push(x); sy.push(y); q.push({ vx: vx * 0.7 + ((x * c - y * s) / l) * out, vy: vy * 0.7 + ((x * s + y * c) / l) * out, va: ((rnd(r, 4) - 0.5) * 0.9 * Math.min(1, 14 / e.radius)) / 10 });
    }
    P = { n, sx, sy, q, x: tr.x, y: tr.y, a: tr.a, T0 }; B.set(key, P); return P;
  }
  /** Where a piece is at t: its seed carried along, slowing to a drift. */
  pieceAt(P, k, t, out) {
    const g = t - P.T0, D = P.q[k], f = 90 * (1 - Math.exp(-g / 90)) * 0.8 + g * 0.2, c = Math.cos(P.a), s = Math.sin(P.a);
    out.a = P.a + D.va * f; out.x = P.x + P.sx[k] * c - P.sy[k] * s + D.vx * f; out.y = P.y + P.sx[k] * s + P.sy[k] * c + D.vy * f; return out;
  }
  nearest(P, x, y) { let b = 0, bd = Infinity, b2 = Infinity; for (let k = 0; k < P.n; k++) { const d = Math.hypot(P.sx[k] - x, P.sy[k] - y); if (d < bd) { b2 = bd; bd = d; b = k; } else if (d < b2) b2 = d; } this.edge = b2 - bd; return b; }

  /** Close up: the pieces as wrecks of their own (block by block), like a normal replay's. which: null = the whole hull at its end, else sections off at T0. */
  wrecks(e, T0, sections) {
    const key = `${e.id}|${T0}|${sections ? 1 : 0}`; const W = (this.made ||= new Map()); let L = W.get(key); if (L) { this.used(key); return L; }
    this.sections(e); this.wear(e);
    const P = sections ? null : this.breaks(e, T0), T = e.tpl, of = this.secs(e).of, n = T.lx.length, part = new Int8Array(n).fill(-1), S = this.secs(e).S;
    let groups;
    if (sections) { groups = 1; for (let i = 0; i < n; i++) if (e.secOff[of[i]] === T0 && !(this.wornBefore(e, of[i], i, T0))) part[i] = 0; }
    else { groups = P.n; for (let i = 0; i < n; i++) if (e.death[i] > T0) { const k = this.nearest(P, T.lx[i], T.ly[i]); if (this.edge > S * 0.25 * rnd(i, 9) + 0.6 * rnd(i, 5)) part[i] = k; } }
    L = []; let blocks = 0; const map = (this._map = this._map && this._map.length >= n ? this._map : new Int32Array(n));
    for (let k = 0; k < groups; k++) {
      let m = 0, cx = 0, cy = 0; for (let i = 0; i < n; i++) if (part[i] === k) { map[i] = m++; cx += T.lx[i]; cy += T.ly[i]; }
      if (!m) continue; cx /= m; cy /= m; blocks += m;
      const w = { kind: 1, whole: true, team: e.team, w: e.w * 2, h: e.h * 2, parent: e, look: e.look, radius: 0, tpl: null, lx: new Float32Array(m), ly: new Float32Array(m), type: new Uint8Array(m), unit: new Uint16Array(m), gun: T.gun ? new Int16Array(m) : null, nb: new Int32Array(m * 4), death: new Float32Array(m).fill(Infinity), t0: T0, t1: Infinity, svN: 0, shN: 0, wsN: 0, fxK: 0, thr: null, rfEng: null };
      let r = 0;
      for (let i = 0; i < n; i++) if (part[i] === k) { const j = map[i], x = T.lx[i] - cx, y = T.ly[i] - cy; w.lx[j] = x; w.ly[j] = y; w.type[j] = T.type[i]; w.unit[j] = T.unit[i]; if (w.gun) w.gun[j] = T.gun[i]; for (let q = 0; q < 4; q++) { const o = T.nb[i * 4 + q]; w.nb[j * 4 + q] = o >= 0 && part[o] === k ? map[o] : -1; } r = Math.max(r, x * x + y * y); }
      w.radius = Math.sqrt(r) + 1;
      if (P) { w.P = P; w.k = k; w.ox = cx - P.sx[k]; w.oy = cy - P.sy[k]; }
      else { const B = this.breaks(e, T0); w.P = { n: 1, sx: [cx], sy: [cy], x: B.x, y: B.y, a: B.a, T0, q: [{ ...B.q[0], vx: B.q[0].vx, vy: B.q[0].vy }] }; w.k = 0; w.ox = 0; w.oy = 0; }
      L.push(w);
    }
    W.set(key, L); this.keep(key, blocks * 2, () => W.delete(key)); return L;
  }
  wornBefore(e, s, i, T0) { const t = e.secT; let g = 0; while (g < STAGES && t[s * STAGES + g] < T0) g++; return g > 0 && rnd(i, 7) < g / STAGES; }
  at(w, t, out) { this.pieceAt(w.P, w.k, t, out); const c = Math.cos(out.a), s = Math.sin(out.a); out.x += w.ox * c - w.oy * s; out.y += w.ox * s + w.oy * c; return out; }

  /**
   * Everything of this replay that may be on screen at t: living ships, and wrecks. Far out (lod) wrecks stay their ships, marked
   * by drawFar; close up they are pieces. thin: with a great many specks in view, only every thin-th of the smallest is drawn.
   */
  visible(t, vis, z, lod) {
    this.frame++; this.tidy(); const out = this.out, E = this.m.ents, LP = this.pos, sp = this.m.speeds(), tr = (this._tr ||= { x: 0, y: 0, a: 0 }), n = this.n; out.length = 0;
    const thin = lod ? Math.max(1, Math.ceil(this.total / 120000)) : 1;
    for (let i = 0; i < n; i++) {
      const e = E[i], o = i * 3, dead = t >= e.t1;
      if (e.wing) { // the ships of a wing, if any of it can be on screen
        const W = e.wing, R = W.S.R + e.radius + 8; if (LP[o + 2] === LP[o + 2] && !vis(LP[o], LP[o + 1], R + 90 + sp[i] * Math.abs(t - LP[o + 2]))) continue;
        const at = Math.min(t, e.t1); if (LP[o + 2] !== at) { this.m.transform(e, at, tr); LP[o] = tr.x; LP[o + 1] = tr.y; LP[o + 2] = at; }
        if (!vis(LP[o], LP[o + 1], R + (dead ? 200 : 90))) continue;
        const few = thin > 1 && e.radius * z < 1.2 ? thin : 1;
        for (let j = few > 1 ? (few - ((W.first) % few)) % few : 0; j < W.n; j += few) {
          const s = this.member(e, j), gone = t >= s.t1; this.m.transform(s, gone ? s.t1 : t, tr); if (!vis(tr.x, tr.y, e.radius * (gone ? 2 : 1) + (gone ? 90 : 0))) continue;
          if (lod) out.push(s); else if (!gone) { this.wear(s); out.push(s); } else for (const w of this.wrecks(s, s.t1, false)) out.push(w);
        }
        continue;
      }
      if (thin > 1 && i % thin && e.radius * z < 1.2) continue;
      if (LP[o + 2] === LP[o + 2] && !vis(LP[o], LP[o + 1], e.radius * (dead ? 2 : 1) + 60 * +dead + sp[i] * Math.abs(t - LP[o + 2]))) continue;
      const at = dead ? e.t1 : t; if (LP[o + 2] !== at || !(LP[o + 2] === LP[o + 2])) { this.m.transform(e, at, tr); LP[o] = tr.x; LP[o + 1] = tr.y; LP[o + 2] = at; }
      if (!vis(LP[o], LP[o + 1], e.radius * (dead ? 2 : 1) + (dead ? 90 : 0))) continue;
      if (lod) { if (!dead || !e.gone) out.push(e); continue; }
      if (!dead) { this.wear(e); out.push(e); } else if (!e.gone) for (const w of this.wrecks(e, e.t1, false)) out.push(w);
      if (this.sections(e) && e.secOff) { const S = (e.offT ||= [...new Set(e.secOff)].filter((v) => v !== Infinity)); for (const T0 of S) if (t >= T0) for (const w of this.wrecks(e, T0, true)) out.push(w); }
    }
    return out;
  }
  /** A design as lodCells wants it (its shared shape), for ships drawn from far off. */
  farOf(e) { const T = e.tpl; return (T.farE ||= { tpl: T, death: T.death, lx: T.lx, ly: T.ly, type: T.type, w: e.w, h: e.h }); }
  /** Which section and sixth each far-off cell stands for. */
  cellsOf(e, L, k) {
    const M = (e.tpl.farS ||= new Map()); let C = M.get(k); if (C) return C;
    const { S, sw, sh } = this.secs(e), sec = new Uint16Array(L.n), g = new Uint8Array(L.n);
    for (let i = 0; i < L.n; i++) { sec[i] = Math.min(sh - 1, Math.floor((L.y[i] + e.h / 2) / S)) * sw + Math.min(sw - 1, Math.floor((L.x[i] + e.w / 2) / S)); g[i] = k * 1.5 > S ? STAGES - 1 : Math.floor(rnd(i, 11) * STAGES); }
    M.set(k, (C = { sec, g })); return C;
  }
}
