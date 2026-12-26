// Battles that crash the server (owner, 26 Dec 2026: "the server should pause before fighting the battle let all the
// players and me know with a message and I can work on [it] then update the game").
//
// What is being fought is written down (battle-guard.json, beside the save) before it starts and crossed out when it is
// over, so a server that dies in the middle of a battle finds out about it when it starts again. A battle gets TRIES
// goes: the second alone, with every battle fought ahead stopped and as much memory as the server has. After that the
// game is paused just before the battle (Game.holdBattle) until the game's code changes (an update) or the admin
// presses "Try the battle again"; both give it one more go, alone.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonAtomic } from './accounts.mjs';

export const TRIES = 2;
const FILE = 'battle-guard.json';

/** One short mark for everything that decides how a battle goes: a different one after an update means "try again". */
function codeVersion() {
  const h = createHash('sha1');
  for (const dir of ['./', '../src/sim/', '../src/world/', '../src/shared/']) {
    const at = fileURLToPath(new URL(dir, import.meta.url));
    for (const f of readdirSync(at).sort()) if (/\.m?js$/.test(f) && f !== 'patchNotes.js') h.update(f).update(readFileSync(join(at, f)));
  }
  return h.digest('hex').slice(0, 16);
}
let CODE = null;

export class BattleGuard {
  constructor(dir, { version = (CODE ??= codeVersion()), log = console.log } = {}) {
    this.file = join(dir, FILE); this.log = log; this.version = version;
    this.now = null; // { key, n, why }: the battle being fought (or that failed) and which go it is
    this.ahead = []; // keys of battles being fought ahead
    this.suspects = new Set(); // were being fought ahead when the server died: never fought ahead again
    this.pause = null; // { planet, ships, at, clock, why } while the game is paused
    this.next = 0; // goes already used up by the next battle (1 after a pause: one go, alone)
    this.resumed = false; // paused before, and the code has changed since: carry on
    let s = null;
    try { s = JSON.parse(readFileSync(this.file, 'utf8')); } catch {}
    if (!s) return;
    if (s.version === version) {
      this.now = s.now || null; this.pause = s.pause || null; this.next = s.next || 0;
      this.suspects = new Set([...(s.suspects || []), ...(s.ahead || [])]);
      if (this.now && !this.now.why) this.now.why = 'The server stopped while fighting it (most likely out of memory).';
    } else if (s.pause) { this.resumed = true; this.next = TRIES - 1; }
    else this.next = s.next || 0;
    this.write();
  }

  write() {
    try { writeJsonAtomic(this.file, { version: this.version, now: this.now, ahead: this.ahead, suspects: [...this.suspects].slice(-200), pause: this.pause, next: this.next }); }
    catch (e) { this.log(`Couldn't write ${FILE}: ${e?.message || e}`); }
  }

  /** Goes this battle has used up. */
  used(key) { return this.now?.key === key ? this.now.n : this.next; }

  start(key) { this.now = { key, n: this.used(key) + 1, why: null }; this.next = 0; this.write(); return this.now.n; }
  failed(why) { if (this.now) { this.now.why = why; this.write(); } }
  done() { this.now = null; this.write(); }
  setAhead(keys) { if (keys.join() !== this.ahead.join()) { this.ahead = keys; this.write(); } }

  /** Shutting down on purpose in the middle of a battle: that go doesn't count. */
  stop() { if (this.now && !this.now.why) this.now = this.now.n > 1 ? { ...this.now, n: this.now.n - 1, why: 'Interrupted.' } : null; this.ahead = []; this.write(); }

  setPause(p) { this.pause = p; this.write(); }
  release() { this.pause = null; this.now = null; this.next = TRIES - 1; this.write(); }

  /** A new game has nothing to do with the old one's battles. */
  static clear(dir) { try { unlinkSync(join(dir, FILE)); } catch {} }
}
