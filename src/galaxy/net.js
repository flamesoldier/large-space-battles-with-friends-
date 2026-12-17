// The galaxy page's link to the game server (online mode, dist/play.html). The server owns the
// world; this keeps a copy up to date with a long poll and sends the player's actions. Which
// player you are comes from your login session on the server, never from the page.

// This page's build id (see tools/build-viewer.mjs). Sent with every request; when the server is
// running a newer build, onOutdated fires and the page asks the player to refresh.
export const BUILD = (typeof document !== 'undefined' && document.querySelector('meta[name="lsb-build"]')?.content) || '';
const H = BUILD ? { 'X-LSB-Build': BUILD } : {};

import { WorldCopy } from './worldDelta.js';

const json = async (res) => { try { return await res.json(); } catch { return { ok: false, error: `Server error (${res.status}).` }; } };

export class Net {
  constructor() {
    this.v = -1; this.wv = -1; // versions of what we have
    this.copy = new WorldCopy(); // the pieces of the world the server sent (it sends only what changed)
    this.replays = []; // replay ids (the server sends the list only when it changed)
    this.rv = -1; // version of that list
    this.cv = 0; this.cm = 0; // chat: version we have, newest message we hold (only a poll moves it: what we send ourselves may overtake someone else's)
    this.state = null; // last snapshot (without the world once we have it)
    this.received = 0; // performance.now() when gameNow was measured
    this.online = true;
    this.onState = null; // (snapshot with or without .world) → void
    this.onLoggedOut = null;
    this.polling = false;
    this.onOutdated = null; // () → void: the server runs a newer build than this page
  }

  /** Game time now, extrapolated from the last snapshot (capped, so a lost connection doesn't run away). */
  gameNow() {
    if (!this.state) return 0;
    const dt = Math.min(90000, performance.now() - this.received);
    // limit: a fast game's clock waits there while a battle is worked out (server HOLD_MS)
    return Math.min(this.state.limit ?? Infinity, this.state.gameNow + dt * this.state.speed);
  }

  async login(password) {
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }), credentials: 'same-origin' });
    return json(res);
  }
  async logout() {
    await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', credentials: 'same-origin' }).catch(() => {});
    this.polling = false;
  }

  take(s) {
    this.received = performance.now();
    this.v = s.v;
    if (s.wdelta) {
      try { s.world = this.copy.apply(s.wdelta, s.wv) ?? undefined; this.wv = this.copy.wv; } // undefined: an older answer that arrived late
      catch (e) { console.warn(e); this.v = -1; this.wv = -1; this.copy = new WorldCopy(); s.world = undefined; } // the next poll answers at once, with everything
    }
    if (s.replays) { this.replays = s.replays; this.rv = s.rc; }
    s.replays = this.replays;
    if (s.chat) { this.cv = s.chat.v; for (const m of s.chat.messages) this.cm = Math.max(this.cm, m.id); }
    this.state = { ...s, world: undefined, wdelta: undefined, chat: undefined };
    this.online = true;
    if (s.build && BUILD && s.build !== BUILD) this.onOutdated?.();
    this.onState?.(s);
  }

  /** First load: resolves true with the state applied, or false when not logged in. */
  async fetchState() {
    const res = await fetch(`/api/state?wv=${this.wv}&rc=${this.rv}&cv=${this.cv}&cm=${this.cm}`, { headers: H, credentials: 'same-origin' });
    if (res.status === 401) return false;
    if (res.status === 503) { this.noGame = true; return false; } // nothing set up on the server yet
    if (!res.ok) throw new Error(`Server error (${res.status})`);
    this.take(await res.json());
    return true;
  }

  /** Keep the copy fresh: the server answers when something changes (or every 25 s). */
  async poll() {
    if (this.polling) return;
    this.polling = true;
    let backoff = 1000;
    while (this.polling) {
      try {
        const res = await fetch(`/api/state?v=${this.v}&wv=${this.wv}&rc=${this.rv}&cv=${this.cv}&cm=${this.cm}`, { headers: H, credentials: 'same-origin' });
        if (res.status === 401) { this.polling = false; this.onLoggedOut?.(); return; }
        if (!res.ok) throw new Error(String(res.status));
        this.take(await res.json());
        backoff = 1000;
      } catch {
        this.online = false;
        this.onState?.(null);
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(15000, backoff * 2);
      }
    }
  }

  /** Send an action. Returns the server's result ({ ok, error?, ... }); the new state is applied first. */
  async act(action) {
    let res;
    try {
      res = await fetch('/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LSB-WV': String(this.wv), 'X-LSB-RC': String(this.rv), ...H }, body: JSON.stringify(action), credentials: 'same-origin' });
    } catch { return { ok: false, error: 'Can\'t reach the server. Check your connection and try again.' }; }
    if (res.status === 401) { this.polling = false; this.onLoggedOut?.(); return { ok: false, error: 'Please log in again.' }; }
    const r = await json(res);
    if (r.outdated) this.onOutdated?.();
    if (r.state) { this.take(r.state); delete r.state; }
    return r;
  }

  /** Chat: send a message ({ to: 'all' or a player id, text }) or say how far you've read ({ to, id }, '/read'). */
  async chat(body, what = '') {
    try {
      const res = await fetch(`/api/chat${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify(body), credentials: 'same-origin' });
      if (res.status === 401) return { ok: false, error: 'Please log in again.' };
      return await json(res);
    } catch { return { ok: false, error: 'Can\'t reach the server, so it wasn\'t sent. Try again.' }; }
  }

  /** 3.0: send your species' portrait (base64 of a small PNG/JPEG/WebP): { ok, img } or { ok: false, error }. */
  async portrait(data) {
    try {
      const res = await fetch('/api/portrait', { method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify({ data }), credentials: 'same-origin' });
      if (res.status === 401) return { ok: false, error: 'Please log in again.' };
      return await json(res);
    } catch { return { ok: false, error: 'Can\'t reach the server. Check your connection and try again.' }; }
  }

  /** A link anyone can open to watch this battle (owner, 26 Nov 2026): { ok, url } or { ok: false, error }. */
  async share(id) {
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
      if (res.status === 404) return { ok: false, error: 'That replay isn\'t on the server any more.' };
      if (res.status === 401) return { ok: false, error: 'Please log in again.' };
      return await res.json();
    } catch { return { ok: false, error: 'Can\'t reach the server. Check your connection and try again.' }; }
  }

  /** A replay: { bytes, ...meta } or null. onProgress(got, total) as it downloads (total 0 if unknown). */
  async replay(id, onProgress = null, signal = undefined) {
    const res = await fetch(`/api/replay/${encodeURIComponent(id)}`, { credentials: 'same-origin', signal });
    if (!res.ok) return null;
    let meta = {};
    try { meta = JSON.parse(decodeURIComponent(res.headers.get('X-Replay-Meta') || '{}')); } catch { /* no meta */ }
    return { bytes: await readWithProgress(res, onProgress), ...meta };
  }
}

/**
 * The body of a replay download, reporting progress (owner, 3 Dec 2026: big replays took so long after
 * Watch that friends thought they were broken). The server sends the replay gzipped and the browser
 * unzips it as it arrives, so progress is counted in unzipped bytes against X-Replay-Size.
 */
export async function readWithProgress(res, onProgress) {
  const total = Number(res.headers.get('X-Replay-Size')) || 0;
  if (!onProgress || !res.body?.getReader) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  let buf = total ? new Uint8Array(total) : null, got = 0, last = 0;
  const parts = [];
  onProgress(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (buf && got + value.length <= buf.length) buf.set(value, got);
    else { if (buf) { parts.push(buf.subarray(0, got)); buf = null; } parts.push(value); }
    got += value.length;
    const now = performance.now();
    if (now - last > 100) { last = now; onProgress(got, total); }
  }
  onProgress(got, total);
  if (buf) return got === buf.length ? buf : buf.slice(0, got);
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
