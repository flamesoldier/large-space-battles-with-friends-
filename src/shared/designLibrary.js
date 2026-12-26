// A player's saved designs ("Library" in the designers, "Saved" in the Build windows).
//
// 26 Dec 2026 (owner: "My players said they couldnt save some designs when their local storage filled up"): they were one
// JSON text in localStorage (`lsb.designs.v1`), which a browser caps at about 5 million characters for the whole game. A
// design is 1.33 characters a cell, so an Aegis-sized hull (999 × 626) is 834,000: six of those and nothing more could be
// saved. Then, the same day ("Can't we just have all of a players designs saved on our server?"): they are kept on the
// game server, each player's own (server/library.mjs), so a Library is the same on every device.
//
// Where a design lives now:
// - on the game server, when the page is the online game and logged in. Saving hands it in at once; deleting deletes it.
// - in this browser's IndexedDB (no 5 MB cap: it grows with the disk), which is what the pages read. It makes the Library
//   open at once, works when the server can't be reached, and hands everything in again after a new game. What the old
//   localStorage list held is brought over the first time and then removed from there.
// - if the browser can't or won't store it (no room on the device, storage blocked, some private windows): in memory for
//   as long as the page is open, and on the server, which is then the only copy. The owner (26 Dec 2026): "It shouldn't
//   fail in private windows or with no free disk space because it would save on our server and it would tell them that":
//   saveLibrary() says where it went and the designer tells the player.
// - a page with no game server (the offline hot-seat page, a designer opened on its own): this browser only, as before.
//
// library() answers at once from memory (a page that has only just opened gets the old localStorage copy until
// `libraryReady`). Each design remembers the server Library it was handed to (`up`: "<epoch>:<player>"); a design deleted
// here is noted (`gone`) until the server has deleted it; the server remembers deletions too, and this browser only drops
// a design it had handed in when the server says it was deleted (one merely missing there is handed in again). The newer
// save of a name wins. The list is changed in one IndexedDB transaction, so the designer frame and the galaxy page (each
// has this module) can't undo each other; they tell each other of changes over a BroadcastChannel.

const LIB_KEY = 'lsb.designs.v1', DB = 'lsb-designs', STORE = 'kv', KEY = 'library', SYNC = 'sync'; // SYNC: { mark, gone: [{ name, t }] }

let cache = null, dbp = null;
let full = false; // the browser refused a write: from then on this page keeps its list in memory (and on the server)
const mem = { mark: '', gone: [] }; // the sync notes while there is no IndexedDB to keep them in
const watchers = new Set();
let onOutside = null; // syncWithServer's: another frame changed the list
let chan = null;
try { chan = new BroadcastChannel('lsb-designs'); chan.onmessage = () => refreshLibrary(); } catch { /* old browsers: this page just doesn't hear of saves made elsewhere */ }
const tellOthers = () => { try { chan?.postMessage('changed'); } catch { /* nobody to tell */ } };
const tellWatchers = () => { for (const f of watchers) { try { f(); } catch { /* a watcher's own trouble */ } } };

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
/** { ok, value }: value undefined when nothing has been stored yet. */
function idbGet(db) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly'), req = tx.objectStore(STORE).get(KEY);
      tx.oncomplete = () => resolve({ ok: true, value: req.result });
      tx.onerror = tx.onabort = () => resolve({ ok: false });
    } catch { resolve({ ok: false }); }
  });
}
function idbPut(db, lib) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(lib, KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    } catch { resolve(false); }
  });
}
/** Read the list and the sync notes, change them and write them back as one step. Resolves with the list as stored, or null if the browser refused. */
function idbChange(db, fn) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
      let out = null;
      const a = st.get(KEY), b = st.get(SYNC);
      b.onsuccess = () => {
        const notes = b.result && typeof b.result === 'object' ? b.result : { mark: '', gone: [] };
        if (!Array.isArray(notes.gone)) notes.gone = [];
        const cur = Array.isArray(a.result) ? a.result : [];
        const lib = fn(cur, notes);
        if (!lib) { out = cur; return; }
        st.put(lib, KEY); st.put(notes, SYNC); out = lib;
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = tx.onabort = () => resolve(null);
    } catch { resolve(null); }
  });
}
function lsGet() { try { const v = JSON.parse(localStorage.getItem(LIB_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function lsSet(lib) { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); return true; } catch { return false; } }

/**
 * Change the list: fn(list, notes) returns the new list, or null to leave it (it may still read them, and change the
 * notes only together with the list). → { lib, kept }: the list now, and whether this browser has it stored. When the
 * browser refuses (or has no IndexedDB) the change is made in memory, so the page carries on with it.
 */
async function change(fn) {
  const db = await open();
  if (db && !full) {
    const out = await idbChange(db, fn);
    if (out) return { lib: out, kept: true };
    full = true;
  }
  const cur = cache || lsGet();
  const lib = fn(cur, mem) || cur;
  return { lib, kept: !db && lsSet(lib) }; // without IndexedDB, localStorage is this browser's copy as it always was, while it fits
}

async function load() {
  const db = await open(), old = lsGet();
  if (!db) { cache = old; return; }
  const got = await idbGet(db);
  if (!got.ok) { cache = old; return; }
  let lib = Array.isArray(got.value) ? got.value : null;
  if (old.length || !lib) {
    // What localStorage still holds comes over (the first time: all of it; later: anything a page still on the old code
    // saved there), by name, the newer save winning. It is only removed from localStorage once it is safely written.
    const merged = lib ? lib.slice() : [];
    for (const o of old) {
      const k = merged.findIndex((m) => m.name === o.name);
      if (k < 0) merged.push(o); else if ((o.savedAt || 0) > (merged[k].savedAt || 0)) merged[k] = o;
    }
    if (await idbPut(db, merged)) { lib = merged; try { localStorage.removeItem(LIB_KEY); } catch { /* stays; merged again next time */ } }
    else { lib = merged; full = true; } // no room even for that: this page has them all in memory, and the server gets them
  }
  cache = lib;
}

/** Done once the saved designs have been read (and brought over from localStorage). Never rejects. */
export const libraryReady = load().catch(() => { cache = cache || lsGet(); });

/** The saved designs, newest first: [{ …encodeDesign(), savedAt }]. Don't change the list: copy it and saveLibrary(). */
export function library() { return cache || lsGet(); }

// ---- the game server
const online = () => typeof document !== 'undefined' && /^https?:/.test(document.baseURI || '');
let noServer = false; // this page isn't the game server's (it answered "no such thing")
async function call(path, body) {
  let res;
  try { res = await fetch(path, body === undefined ? { credentials: 'same-origin' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }); } catch { return { ok: false, status: 0 }; }
  let r = null;
  try { r = await res.json(); } catch { /* not the game server's answer */ }
  if (!r || typeof r !== 'object') { if (res.status === 404 || res.status === 405) noServer = true; return { ok: false, status: res.status }; }
  return { ...r, status: res.status };
}
const api = {
  index: () => call('/api/library'),
  get: (id) => call(`/api/library/${id}`),
  put: (design) => call('/api/library/put', { design }),
  del: (name) => call('/api/library/delete', { name }),
};
const why = (r) => (r.error ? r.error : r.status === 401 ? 'you are logged out' : 'the game server can\'t be reached');

/**
 * Store a new list (a copy of library() with a design added, replaced or taken out).
 * → { ok, local, server, error }: `local`: this browser has it stored; `server`: true handed to the game server (deletions
 * too), false it couldn't be (`error` says why; the galaxy page tries again by itself), null this page has no game
 * server. `ok`: it is safe somewhere. When it isn't, the list is left as it was.
 */
export async function saveLibrary(lib) {
  await libraryReady;
  const before = cache || [];
  const names = new Set(lib.map((o) => o.name));
  const dropped = before.filter((o) => !names.has(o.name)).map((o) => o.name);
  const fresh = lib.filter((o) => !before.includes(o));
  const a = await change((cur, notes) => {
    const t = Date.now();
    for (const name of dropped) if (!notes.gone.some((g) => g.name === name)) notes.gone.push({ name, t });
    notes.gone = notes.gone.filter((g) => !names.has(g.name)); // saved again under that name
    return lib;
  });
  let server = null, error = '';
  const marks = [], deleted = [];
  if (online() && !noServer) {
    server = true;
    for (const o of fresh) {
      const { up, ...design } = o;
      const r = await api.put(design);
      if (r.ok) marks.push([o, r.mark]); else if (!noServer) { server = false; error = why(r); }
    }
    for (const name of dropped) { const r = await api.del(name); if (r.ok) deleted.push(name); else if (!noServer) { server = false; error = why(r); } }
    if (noServer) server = null;
  }
  if (!a.kept && server !== true) { // nowhere to keep it: as it was
    if (full || !(await open())) await change((cur, notes) => { notes.gone = notes.gone.filter((g) => !dropped.includes(g.name)); return before; });
    return { ok: false, local: false, server, error };
  }
  let now = a;
  if (marks.length || deleted.length) {
    now = await change((cur, notes) => {
      const out = cur.slice();
      for (const [o, mark] of marks) { const k = out.findIndex((x) => x.name === o.name && x.savedAt === o.savedAt); if (k >= 0) out[k] = { ...out[k], up: mark }; }
      notes.gone = notes.gone.filter((g) => !deleted.includes(g.name));
      return out;
    });
  }
  cache = now.lib;
  tellOthers(); tellWatchers();
  return { ok: true, local: a.kept, server, error };
}

/** Read the list again (another page or frame of the game changed it). */
export async function refreshLibrary() {
  await libraryReady;
  const db = await open();
  if (db && !full) { const got = await idbGet(db); if (got.ok && Array.isArray(got.value)) cache = got.value; }
  else if (!db) { const l = lsGet(); if (l.length) cache = l; }
  tellWatchers();
  onOutside?.();
}

/** Call f whenever the list changes (here, in another frame, or from the server). */
export function onLibraryChange(f) { watchers.add(f); }

let busy = false, again = false, told = '';
/**
 * One pass of keeping this page's list in step with the player's Library on the game server: delete there what was
 * deleted here, hand in what hasn't been, fetch what is there and not here (saved on another device), drop what the
 * server says was deleted. Does nothing on a page with no game server or not logged in. onProblem(text) hears what the
 * server wouldn't take.
 */
export async function syncOnce(onProblem = () => {}) {
  if (busy) { again = true; return; }
  busy = true;
  try { await pass(onProblem); } catch { /* next time */ }
  busy = false;
  if (again) { again = false; return syncOnce(onProblem); }
}
async function pass(onProblem) {
  await libraryReady;
  if (!online() || noServer) return;
  const ix = await api.index();
  if (!ix.ok || !ix.epoch) return;
  const mark = `${ix.epoch}:${ix.player}`;
  const server = new Map(ix.designs.map((d) => [d.name, d]));
  const goneThere = new Map((ix.gone || []).map((g) => [g.name, g.t]));
  let goneHere = [];
  const a = await change((cur, notes) => {
    let fresh = false;
    if (notes.mark !== mark) { notes.mark = mark; notes.gone = []; fresh = true; } // another game or player: nothing here counts as handed in or deleted there
    goneHere = notes.gone.slice();
    return fresh ? cur : null;
  });
  const now = a.lib, deleted = [], handed = [], fetched = [], problems = [];
  // 1. Deleted here: delete there (unless it was saved again there since).
  for (const g of goneHere) {
    const sv = server.get(g.name);
    if (sv && sv.savedAt <= g.t) { const r = await api.del(g.name); if (!r.ok) continue; server.delete(g.name); }
    deleted.push(g.name);
  }
  // 2. Saved here and not handed in yet: hand it in (unless the server's is newer).
  for (const o of now) {
    if (o.up === mark && (server.has(o.name) || goneThere.has(o.name))) continue; // (marked but missing there with no word of a deletion: the server lost it, hand it in again)
    const sv = server.get(o.name);
    if (sv && sv.savedAt > (o.savedAt || 0)) continue;
    const { up, ...design } = o;
    const r = await api.put(design);
    if (r.ok) { handed.push(o); server.set(o.name, { id: r.id, name: o.name, savedAt: r.savedAt }); } else if (r.error) problems.push(`“${o.name}”: ${r.error}`);
  }
  // 3. On the server and not here (or newer there): fetch it.
  for (const sv of server.values()) {
    const mine = now.find((o) => o.name === sv.name);
    if (mine && (mine.savedAt || 0) >= sv.savedAt) continue;
    if (goneHere.some((g) => g.name === sv.name) && !deleted.includes(sv.name)) continue; // still to be deleted there
    const d = await api.get(sv.id);
    if (d.name === sv.name && typeof d.cells === 'string') { const { ok, status, ...design } = d; fetched.push({ ...design, up: mark }); }
  }
  // Write it all down in one step, onto the list as it is now (a design may have been saved meanwhile).
  let wrote = false;
  const b = await change((cur, notes) => {
    let lib = cur.slice(), changed = false;
    for (const o of handed) { const k = lib.findIndex((x) => x.name === o.name && x.savedAt === o.savedAt); if (k >= 0 && lib[k].up !== mark) { lib[k] = { ...lib[k], up: mark }; changed = true; } }
    for (const d of fetched) {
      if (notes.gone.some((g) => g.name === d.name)) continue;
      const k = lib.findIndex((x) => x.name === d.name);
      if (k < 0) { lib.push(d); changed = true; } else if ((lib[k].savedAt || 0) < d.savedAt) { lib[k] = d; changed = true; }
    }
    // 4. Handed in before and the server says it was deleted since (on another device): it goes here too.
    const kept = lib.filter((x) => !(x.up === mark && !server.has(x.name) && goneThere.has(x.name) && goneThere.get(x.name) >= (x.savedAt || 0)));
    if (kept.length !== lib.length) { lib = kept; changed = true; }
    if (fetched.length) lib.sort((p, q) => (q.savedAt || 0) - (p.savedAt || 0)); // newest first, as saving puts them
    const g2 = notes.gone.filter((g) => !deleted.includes(g.name));
    if (g2.length !== notes.gone.length) { notes.gone = g2; changed = true; }
    wrote = changed;
    return changed ? lib : null;
  });
  cache = b.lib;
  if (wrote) { tellOthers(); tellWatchers(); }
  const text = problems.join(' ');
  if (text && text !== told) onProblem(text);
  told = text;
}

/** The online galaxy page, once logged in: keep in step from now on (when a frame changes the list, when the page is looked at again, every few minutes). */
export function syncWithServer(onProblem = () => {}) {
  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => syncOnce(onProblem), 400); };
  onOutside = soon;
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
  setInterval(() => syncOnce(onProblem), 5 * 60e3);
  syncOnce(onProblem);
  return soon;
}
