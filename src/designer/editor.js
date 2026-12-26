// Ship editor state: the block grid, editing operations, mirror symmetry and undo.
// No DOM here, so it can be tested in Node. The grid is always MAX_W x MAX_H (big enough for
// absurd ships); saving crops it to the blocks actually used (cropDesign), which is the format
// the battle sim reads.
//
// Undo stores only the cells each action changed, not copies of the grid: at 1024 x 640 a
// copy is 650 KB, so 200 undo steps of full copies would eat 130 MB.

import { BT, MULTIBLOCK, MAX_W, MAX_H } from '../shared/blocks.js';
import { cropDesign, STANCE_INFO, placeOf } from '../shared/shipStats.js';

const unitSize = (type) => (MULTIBLOCK[type] ? MULTIBLOCK[type].size : 1); // plasma cannon 10, fighter bay 3
const UNDO_LIMIT = 300; // actions
const UNDO_CELLS = 8e6; // total changed cells kept across all undo steps

export class ShipEditor {
  constructor(w = MAX_W, h = MAX_H) {
    this.w = w; this.h = h;
    this.cells = new Uint8Array(w * h);
    this.hubIdx = -1;
    this.name = 'New design';
    this.stance = 'line';
    this.place = 'auto'; // start position in battle (PLACE_INFO)
    this.mirror = false; // owner, 11 Dec 2026: "mirror should be off by default in the ship planner"
    this.mirrorX = false; // the other axis: front to back, across the hub's column (26 Dec 2026)
    this.undoStack = []; this.redoStack = [];
    this.rec = null; // the action being recorded: { i: [], o: [], n: [] }
    this.quiet = false; // true while undoing/redoing or setting up (writes aren't recorded)
    this.version = 0; // bumps on every change, so the UI knows when to re-analyse
    this.clear(false);
  }

  // ------------------------------------------------------------ basics
  idx(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? y * this.w + x : -1; }
  get(x, y) { const i = this.idx(x, y); return i < 0 ? 0 : this.cells[i]; }
  hub() { return this.hubIdx; }
  /** Mirror axis: the hub's row (so the hub sits on the centreline), else the grid's middle. */
  axis() { return this.hubIdx >= 0 ? (this.hubIdx / this.w) | 0 : (this.h / 2) | 0; }
  /** The front-to-back mirror's axis: the hub's column, else the grid's middle. */
  axisX() { return this.hubIdx >= 0 ? this.hubIdx % this.w : (this.w / 2) | 0; }
  /**
   * Where a w x h box at (x, y) goes with the mirrors that are on: itself first, then its copies as { x, y, fx, fy }
   * (fx / fy: flipped left-right / top-bottom). `apart` leaves out a copy that would overlap one already listed.
   */
  images(x, y, w = 1, h = 1, apart = true) {
    const out = [{ x, y, fx: false, fy: false }], ax = 2 * this.axisX() - (x + w - 1), ay = 2 * this.axis() - (y + h - 1);
    const add = (nx, ny, fx, fy) => {
      if (apart && out.some((o) => nx < o.x + w && o.x < nx + w && ny < o.y + h && o.y < ny + h)) return;
      out.push({ x: nx, y: ny, fx, fy });
    };
    if (this.mirror) add(x, ay, false, true);
    if (this.mirrorX) add(ax, y, true, false);
    if (this.mirror && this.mirrorX) add(ax, ay, true, true);
    return out;
  }
  changed() { this.version++; }

  /** Every cell write goes through here: it keeps the hub index and the undo record. */
  write(i, t) {
    const old = this.cells[i];
    if (old === t) return;
    if (!this.quiet) {
      if (!this.rec) this.checkpoint(); // an edit outside any step starts one, so nothing is unrecorded
      this.rec.i.push(i); this.rec.o.push(old); this.rec.n.push(t);
    }
    if (old === BT.HUB && this.hubIdx === i) this.hubIdx = -1;
    if (t === BT.HUB) this.hubIdx = i;
    this.cells[i] = t;
    this.version++;
  }

  // ------------------------------------------------------------ undo
  /** Call before each user action (a stroke, a fill, a load) so it undoes as one step. */
  checkpoint() {
    const top = this.undoStack[this.undoStack.length - 1];
    if (top && top === this.rec && !top.i.length) return; // reuse an empty step
    this.rec = { i: [], o: [], n: [] };
    this.undoStack.push(this.rec);
    this.redoStack.length = 0;
    let total = 0;
    for (const r of this.undoStack) total += r.i.length;
    while (this.undoStack.length > 1 && (this.undoStack.length > UNDO_LIMIT || total > UNDO_CELLS)) total -= this.undoStack.shift().i.length;
  }

  /** Apply a recorded step backwards (undo) or forwards (redo), without recording. */
  replay(r, back) {
    this.quiet = true;
    if (back) for (let k = r.i.length - 1; k >= 0; k--) this.write(r.i[k], r.o[k]);
    else for (let k = 0; k < r.i.length; k++) this.write(r.i[k], r.n[k]);
    this.quiet = false;
    this.changed();
  }

  undo() {
    while (this.undoStack.length && !this.undoStack[this.undoStack.length - 1].i.length) this.undoStack.pop();
    const r = this.undoStack.pop();
    if (!r) return false;
    if (r === this.rec) this.rec = null;
    this.replay(r, true);
    this.redoStack.push(r);
    return true;
  }

  /** Throw away the step being recorded (a cancelled stroke, a fill that did nothing). */
  cancelStep() {
    const r = this.rec;
    if (!r || this.undoStack[this.undoStack.length - 1] !== r) return;
    this.undoStack.pop();
    this.rec = null;
    if (r.i.length) this.replay(r, true);
  }

  redo() {
    const r = this.redoStack.pop();
    if (!r) return false;
    this.replay(r, false);
    this.undoStack.push(r);
    this.rec = null; // the next edit starts a fresh step
    return true;
  }

  clear(undoable = true) {
    if (undoable) this.checkpoint(); else this.quiet = true;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i]) this.write(i, 0);
    this.write(this.idx((this.w / 2) | 0, (this.h / 2) | 0), BT.HUB);
    this.quiet = false;
    this.changed();
  }

  // ------------------------------------------------------------ editing
  /** The cells of the whole unit (or units, if they touch) that cell i belongs to: a local flood fill. */
  groupAt(i) {
    const t = this.cells[i], q = [i], seen = new Set(q);
    for (let k = 0; k < q.length; k++) {
      const c = q[k], x = c % this.w;
      for (const n of [x > 0 ? c - 1 : -1, x < this.w - 1 ? c + 1 : -1, c - this.w, c + this.w])
        if (n >= 0 && n < this.cells.length && !seen.has(n) && this.cells[n] === t) { seen.add(n); q.push(n); }
    }
    return q;
  }
  clearGroupAt(i) { for (const c of this.groupAt(i)) this.write(c, 0); }

  /** Set one cell (no mirroring). Keeps the one-hub rule and whole heavy-laser units. */
  setCell(x, y, type) {
    const i = this.idx(x, y);
    if (i < 0) return;
    const old = this.cells[i];
    if (old === type) return;
    if (old === BT.HUB && type !== BT.HUB) return; // the hub can be moved, never erased
    if (MULTIBLOCK[old]) this.clearGroupAt(i);
    if (type === BT.HUB && this.hubIdx >= 0) this.write(this.hubIdx, 0);
    this.write(i, type);
  }

  /** Paint with mirror symmetry (the hub is never mirrored: a ship has one). */
  paint(x, y, type) {
    if (MULTIBLOCK[type]) return this.stamp(x, y, type);
    if (type === BT.HUB || !(this.mirror || this.mirrorX)) return this.setCell(x, y, type);
    for (const m of this.images(x, y)) this.setCell(m.x, m.y, type);
  }

  erase(x, y) { this.paint(x, y, 0); }

  /** Top-left corner for a multi-block unit (plasma cannon, fighter bay) centred on (x, y). */
  static stampOrigin(x, y, type = BT.LANCE) { const n = unitSize(type); return [x - (n >> 1) + (n % 2 ? 0 : 1), y - (n >> 1) + (n % 2 ? 0 : 1)]; }

  /** Place a whole 10x10 heavy-laser unit centred on (x, y), mirrored if it doesn't overlap itself. */
  stamp(x, y, type = BT.LANCE) {
    const n = unitSize(type), [x0, y0] = ShipEditor.stampOrigin(x, y, type);
    if (!this.placeUnit(x0, y0, type)) return false;
    for (const m of this.images(x0, y0, n, n).slice(1)) this.placeUnit(m.x, m.y, type);
    return true;
  }

  placeUnit(x0, y0, type) {
    const n = unitSize(type);
    if (x0 < 0 || y0 < 0 || x0 + n > this.w || y0 + n > this.h) return false;
    for (let y = y0; y < y0 + n; y++)
      for (let x = x0; x < x0 + n; x++) if (this.cells[y * this.w + x] === BT.HUB) return false;
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) this.setCell(x, y, type);
    return true;
  }

  /** Fill a rectangle (mirrored). Heavy lasers can't be rectangle-filled. */
  rect(ax, ay, bx, by, type) {
    if (MULTIBLOCK[type] || type === BT.HUB) return;
    const x0 = Math.max(0, Math.min(ax, bx)), x1 = Math.min(this.w - 1, Math.max(ax, bx));
    const y0 = Math.max(0, Math.min(ay, by)), y1 = Math.min(this.h - 1, Math.max(ay, by));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.paint(x, y, type);
  }

  /**
   * The cells of a straight line from A to B, each one sharing an edge with the one before
   * (a diagonal is drawn as a staircase), because blocks only join edge to edge: a line of
   * corner-touching blocks would fall off the ship.
   */
  static linePoints(ax, ay, bx, by) {
    const dx = Math.abs(bx - ax), dy = Math.abs(by - ay), sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
    const out = [[ax, ay]];
    let x = ax, y = ay, ix = 0, iy = 0;
    while (ix < dx || iy < dy) {
      // Step along whichever axis keeps the cell closest to the true line.
      if ((0.5 + ix) / dx < (0.5 + iy) / dy || iy >= dy) { x += sx; ix++; } else { y += sy; iy++; }
      out.push([x, y]);
    }
    return out;
  }

  /** Snap B so A→B is horizontal, vertical or exactly 45° (whichever is nearest). */
  static snapLine(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, adx = Math.abs(dx), ady = Math.abs(dy);
    if (adx > 2 * ady) return [bx, ay];
    if (ady > 2 * adx) return [ax, by];
    const n = Math.max(adx, ady);
    return [ax + Math.sign(dx) * n, ay + Math.sign(dy) * n];
  }

  /** Draw a 1-block-wide line of `type` from A to B (mirrored). Units and the hub can't be drawn as lines. */
  line(ax, ay, bx, by, type) {
    if (MULTIBLOCK[type] || type === BT.HUB) return 0;
    let n = 0;
    for (const [x, y] of ShipEditor.linePoints(ax, ay, bx, by)) if (this.idx(x, y) >= 0) { this.paint(x, y, type); n++; }
    return n;
  }

  /**
   * Flood fill the region of same-type cells at (x, y) with `type` (mirrored).
   * Filling empty space only works inside a closed outline, so it can't flood the whole grid.
   * Returns false if nothing was filled.
   */
  fill(x, y, type) {
    if (MULTIBLOCK[type] || type === BT.HUB) return false;
    const start = this.idx(x, y);
    if (start < 0) return false;
    const from = this.cells[start];
    if (from === type || from === BT.HUB || MULTIBLOCK[from]) return false;
    const seen = new Uint8Array(this.cells.length), q = [start];
    seen[start] = 1;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], cx = c % this.w, cy = (c / this.w) | 0;
      if (from === 0 && (cx === 0 || cy === 0 || cx === this.w - 1 || cy === this.h - 1)) return false; // open to space
      for (const n of [cx > 0 ? c - 1 : -1, cx < this.w - 1 ? c + 1 : -1, c - this.w, c + this.w])
        if (n >= 0 && n < this.cells.length && !seen[n] && this.cells[n] === from) { seen[n] = 1; q.push(n); }
    }
    for (const c of q) this.paint(c % this.w, (c / this.w) | 0, type);
    return true;
  }

  // ------------------------------------------------------------ selected pieces (26 Dec 2026)
  // A piece is { x, y, w, h, data, src, home }: blocks lifted off the grid (0 = nothing there, so what's under it stays).
  // src: the cells it came from, taken off the ship when it is put down; empty for a copy. The grid itself only changes
  // in placePiece / deletePiece, each one undo step, so giving up half way through a move costs nothing.

  /** The blocks in a box as a piece, or null if there are none. A unit partly in the box comes whole. */
  selectBox(ax, ay, bx, by) {
    const x0 = Math.max(0, Math.min(ax, bx)), x1 = Math.min(this.w - 1, Math.max(ax, bx));
    const y0 = Math.max(0, Math.min(ay, by)), y1 = Math.min(this.h - 1, Math.max(ay, by));
    const seen = new Uint8Array(this.cells.length), list = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * this.w + x, t = this.cells[i];
      if (!t || seen[i]) continue;
      for (const c of MULTIBLOCK[t] ? this.groupAt(i) : [i]) { seen[c] = 1; list.push(c); }
    }
    return this.pieceOf(list);
  }

  pieceOf(list) {
    if (!list.length) return null;
    let x0 = this.w, y0 = this.h, x1 = 0, y1 = 0;
    for (const i of list) { const x = i % this.w, y = (i / this.w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8Array(w * h);
    for (const i of list) data[(((i / this.w) | 0) - y0) * w + (i % this.w) - x0] = this.cells[i];
    return { x: x0, y: y0, w, h, data, src: Int32Array.from(list), home: { x: x0, y: y0 } };
  }

  /** Is the piece anywhere but where it was picked up? */
  static floating(p) { return !p.home || p.x !== p.home.x || p.y !== p.home.y; }

  /** A loose copy of a piece (never the hub: a ship has one), or null if the hub was all there was. */
  static copyPiece(p) {
    const data = p.data.map((t) => (t === BT.HUB ? 0 : t));
    return data.some((t) => t) ? { x: p.x, y: p.y, w: p.w, h: p.h, data, src: new Int32Array(0), home: null } : null;
  }

  /** Keep a piece inside the grid. */
  movePiece(p, x, y) {
    p.x = Math.max(0, Math.min(this.w - p.w, Math.round(x))); p.y = Math.max(0, Math.min(this.h - p.h, Math.round(y)));
  }

  /** Turn a piece a quarter turn clockwise about its middle. False if it's too long to fit the grid that way. */
  rotatePiece(p) {
    const { w, h, data } = p;
    if (h > this.w || w > this.h) return false;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + h - 1 - y] = data[y * w + x];
    const x = p.x + Math.trunc((w - h) / 2), y = p.y + Math.trunc((h - w) / 2);
    p.w = h; p.h = w; p.data = out; p.home = null;
    this.movePiece(p, x, y);
    return true;
  }

  /** Flip a piece over: 'x' swaps front and back, 'y' top and bottom. */
  flipPiece(p, axis) {
    const { w, h, data } = p, out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[axis === 'x' ? y * w + w - 1 - x : (h - 1 - y) * w + x] = data[y * w + x];
    p.data = out; p.home = null;
  }

  /** Where a piece goes down: once, and once more per mirror that is on (not a piece with the hub, nor a copy that would overlap). */
  pieceImages(p) { return p.data.includes(BT.HUB) ? [{ x: p.x, y: p.y, fx: false, fy: false }] : this.images(p.x, p.y, p.w, p.h); }

  /** The cells a piece came from, with their mirror twins (only true twins: the same blocks in the mirrored place). */
  sourceCells(p) {
    const own = p.src, all = new Set(own);
    if (!own.length || !(this.mirror || this.mirrorX) || all.has(this.hubIdx)) return all;
    const ax = 2 * this.axisX(), ay = 2 * this.axis();
    for (const [fx, fy] of [[false, this.mirror], [this.mirrorX, false], [this.mirrorX, this.mirror]]) {
      if (!fx && !fy) continue;
      const twins = new Map();
      for (const i of own) {
        const x = i % this.w, y = (i / this.w) | 0, j = this.idx(fx ? ax - x : x, fy ? ay - y : y);
        if (j >= 0 && this.cells[j] === this.cells[i]) twins.set(j, true);
      }
      for (const j of twins.keys()) {
        if (all.has(j)) continue;
        if (!MULTIBLOCK[this.cells[j]]) { all.add(j); continue; }
        const g = this.groupAt(j);
        if (g.every((c) => twins.has(c))) for (const c of g) all.add(c);
      }
    }
    return all;
  }

  /**
   * Put a piece down, as one undo step: its old cells are emptied, then its blocks are written (and its mirror copies).
   * A block is left out where it would cover the hub or fall outside the grid; a unit is left out whole.
   * Returns { piece, skipped }: the piece where it now lies (null if nothing went down) and how many blocks were left out.
   */
  placePiece(p) {
    const { w, h, data } = p, from = this.sourceCells(p), at = [], type = [], mine = [];
    let skipped = 0;
    this.pieceImages(p).forEach((m, k) => {
      const seen = new Uint8Array(w * h);
      const cell = (c) => { const x = c % w, y = (c / w) | 0; return this.idx(m.x + (m.fx ? w - 1 - x : x), m.y + (m.fy ? h - 1 - y : y)); };
      for (let c = 0; c < data.length; c++) {
        const t = data[c];
        if (!t || seen[c]) continue;
        const q = [c]; seen[c] = 1;
        if (MULTIBLOCK[t]) for (let j = 0; j < q.length; j++) {
          const x = q[j] % w;
          for (const n of [x > 0 ? q[j] - 1 : -1, x < w - 1 ? q[j] + 1 : -1, q[j] - w, q[j] + w]) if (n >= 0 && n < data.length && !seen[n] && data[n] === t) { seen[n] = 1; q.push(n); }
        }
        const to = q.map(cell);
        if (to.some((i) => i < 0 || (this.cells[i] === BT.HUB && !from.has(i)))) { skipped += q.length; continue; }
        for (const i of to) { at.push(i); type.push(t); if (!k) mine.push(i); }
      }
    });
    this.checkpoint();
    for (const i of from) this.write(i, 0);
    for (const i of at) if (MULTIBLOCK[this.cells[i]]) this.clearGroupAt(i); // a unit it lands on goes whole
    for (let k = 0; k < at.length; k++) this.write(at[k], type[k]);
    this.changed();
    return { piece: this.pieceOf(mine), skipped };
  }

  /** Take a piece's blocks (and their mirror twins) off the ship, never the hub. One undo step; returns how many. */
  deletePiece(p) { return this.removeCells(this.sourceCells(p)); }

  // ------------------------------------------------------------ designs in and out
  /** The design as the battle sim and server will see it (cropped). */
  toDesign() { return cropDesign(this); }

  /** Load a saved-format design, centred in the grid with its hub on the middle row if it fits. */
  load(d) {
    this.checkpoint();
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i]) this.write(i, 0);
    const hy = (d.hub / d.w) | 0;
    let ox = ((this.w - d.w) / 2) | 0, oy = ((this.h / 2) | 0) - hy;
    oy = Math.max(0, Math.min(this.h - d.h, oy));
    ox = Math.max(0, Math.min(this.w - d.w, ox));
    for (let y = 0; y < d.h; y++)
      for (let x = 0; x < d.w; x++) {
        const t = d.cells[y * d.w + x];
        if (t) this.write((y + oy) * this.w + x + ox, t);
      }
    this.name = d.name || 'Unnamed';
    this.stance = STANCE_INFO[d.stance] ? d.stance : 'line';
    this.place = placeOf(d.place);
    this.changed();
  }

  /** Remove every block of one type, or of a list of types (thrusters from a defence, say), as one undo step. Returns how many. */
  removeType(t) {
    const ts = [].concat(t).filter((x) => x !== BT.HUB);
    this.checkpoint();
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (ts.includes(this.cells[i])) { this.write(i, 0); n++; }
    this.changed();
    return n;
  }

  /** Remove these cells (never the hub) as one undo step. Returns how many. */
  removeCells(list) {
    this.checkpoint();
    let n = 0;
    for (const i of list) if (this.cells[i] && this.cells[i] !== BT.HUB) { this.write(i, 0); n++; }
    this.changed();
    return n;
  }

  /** Forget all undo history (after restoring a saved session, say). */
  resetHistory() { this.undoStack.length = 0; this.redoStack.length = 0; this.rec = null; }
}
