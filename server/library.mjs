// Players' saved designs, kept on the server (owner, 26 Dec 2026: "Can't we just have all of a players designs saved on
// our server?"), so a player's Library is the same on every device they log in from and no browser limit applies.
//
// Like chat, never part of the world (every browser gets the whole world; a saved design is its owner's until built).
// data/designs/epoch            a random id: a browser only trusts "this one is already on the server" for this id
// data/designs/p<player>/index.json   { d: { <id>: { name, savedAt, bytes } }, gone: [{ name, t }] }
//   `gone`: designs the player deleted, and when. A browser only drops its own copy of a design when the server says it
//   was deleted: a design merely missing here (a lost or damaged index) is handed in again, never lost.
// data/designs/p<player>/<id>.json.gz the design as the page saved it (shipStats.encodeDesign + savedAt), gzipped
// <id> is the first 16 hex digits of sha256(name): a name is one design, saving it again replaces it.
//
// A new game clears it all (seats change hands) and makes a new epoch; each player's browser still has its own copy
// and hands it in again under their new seat.

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { writeJsonAtomic } from './accounts.mjs';
import { decodeDesign } from '../src/shared/shipStats.js';

const gz = promisify(gzip);
const DIR = 'designs';
// Safety caps, not game rules: far more than anyone saves by hand, small enough that one browser can't fill the disk.
export const LIB_MAX_DESIGNS = 2000, LIB_MAX_BYTES = 200e6; // per player; bytes as stored (gzipped)
const GONE_KEEP = 1000; // deletions remembered per player (the oldest forgotten first)

export const clearLibrary = (dir) => rmSync(join(dir, DIR), { recursive: true, force: true });
const idOf = (name) => createHash('sha256').update(name).digest('hex').slice(0, 16);

export class Library {
  constructor(dir, log = console.warn) {
    this.dir = join(dir, DIR); this.log = log;
    this.players = new Map(); // player id → { d: { <id>: { name, savedAt, bytes } }, gone: [{ name, t }] }
    mkdirSync(this.dir, { recursive: true });
    const f = join(this.dir, 'epoch');
    try { this.epoch = readFileSync(f, 'utf8').trim(); } catch { this.epoch = ''; }
    if (!/^[0-9a-f]{16}$/.test(this.epoch)) { this.epoch = randomBytes(8).toString('hex'); writeFileSync(f, this.epoch); }
  }

  pdir(pid) { return join(this.dir, `p${pid | 0}`); }
  index(pid) {
    let ix = this.players.get(pid);
    if (ix) return ix;
    ix = { d: {}, gone: [] };
    const f = join(this.pdir(pid), 'index.json');
    if (existsSync(f)) {
      try {
        const o = JSON.parse(readFileSync(f, 'utf8'));
        if (o && typeof o.d === 'object' && o.d) ix = { d: o.d, gone: Array.isArray(o.gone) ? o.gone : [] };
      } catch (e) { // never stops a player saving: put the bad file aside (their browsers hand the designs in again)
        this.log(`Designs: couldn't read player ${pid}'s index (${e.message}); starting it again.`);
        try { renameSync(f, `${f}.bad`); } catch { /* leave it */ }
      }
    }
    this.players.set(pid, ix);
    return ix;
  }

  /** What the page asks first: which designs the server holds for this player. */
  list(pid) {
    const ix = this.index(pid);
    return { ok: true, epoch: this.epoch, player: pid, designs: Object.entries(ix.d).map(([id, d]) => ({ id, name: d.name, savedAt: d.savedAt })), gone: ix.gone };
  }

  /** The stored design, gzipped JSON, or null. */
  get(pid, id) {
    if (!/^[0-9a-f]{16}$/.test(id) || !this.index(pid).d[id]) return null;
    try { return readFileSync(join(this.pdir(pid), `${id}.json.gz`)); } catch { return null; }
  }

  /** Save (or replace) one design. `o` is what the page keeps: encodeDesign() + savedAt. */
  async put(pid, o) {
    let d;
    try { d = decodeDesign(o); } catch (e) { return { ok: false, error: e.message }; }
    if (typeof o.cells !== 'string') return { ok: false, error: 'Not a saved design.' };
    const name = d.name, id = idOf(name), ix = this.index(pid);
    const savedAt = Math.min(Date.now(), Math.max(0, Number(o.savedAt) || 0)) || Date.now();
    const keep = { format: 'lsb-design', version: 1, name, cls: typeof o.cls === 'string' ? o.cls.slice(0, 40) : undefined, stance: d.stance, ...(d.place !== 'auto' ? { place: d.place } : {}), w: d.w, h: d.h, hub: d.hub, cells: o.cells, savedAt };
    const buf = await gz(Buffer.from(JSON.stringify(keep)), { level: 6 });
    let n = 0, bytes = 0;
    for (const [k, v] of Object.entries(ix.d)) if (k !== id) { n++; bytes += v.bytes; }
    if (n + 1 > LIB_MAX_DESIGNS) return { ok: false, error: `The server keeps up to ${LIB_MAX_DESIGNS} saved designs a player. Delete some first.` };
    if (bytes + buf.length > LIB_MAX_BYTES) return { ok: false, error: 'Your saved designs have filled the room the server gives each player. Delete some first.' };
    try {
      mkdirSync(this.pdir(pid), { recursive: true });
      const f = join(this.pdir(pid), `${id}.json.gz`);
      writeFileSync(`${f}.tmp`, buf, { mode: 0o600 }); renameSync(`${f}.tmp`, f);
      ix.d[id] = { name, savedAt, bytes: buf.length };
      ix.gone = ix.gone.filter((g) => g.name !== name);
      writeJsonAtomic(join(this.pdir(pid), 'index.json'), ix);
    } catch (e) { this.log(`Designs: couldn't save for player ${pid}: ${e.message}`); return { ok: false, error: 'The server couldn\'t store it (disk full?).' }; }
    return { ok: true, id, savedAt, mark: `${this.epoch}:${pid}` };
  }

  /** Delete by name. Fine if it isn't there. */
  remove(pid, name) {
    name = String(name ?? '').slice(0, 40);
    const id = idOf(name), ix = this.index(pid);
    if (!ix.d[id]) return { ok: true, mark: `${this.epoch}:${pid}` };
    delete ix.d[id];
    ix.gone = ix.gone.filter((g) => g.name !== name);
    ix.gone.push({ name, t: Date.now() });
    if (ix.gone.length > GONE_KEEP) ix.gone.splice(0, ix.gone.length - GONE_KEEP);
    try { writeJsonAtomic(join(this.pdir(pid), 'index.json'), ix); unlinkSync(join(this.pdir(pid), `${id}.json.gz`)); } catch { /* the index is what counts */ }
    return { ok: true, mark: `${this.epoch}:${pid}` };
  }
}
