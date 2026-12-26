// A player's saved designs ("Saved designs" in the designers, "Saved" in the Build windows), kept in this browser.
//
// 26 Dec 2026 (owner: "My players said they couldnt save some designs when their local storage filled up"): they were one
// JSON text in localStorage (`lsb.designs.v1`), which a browser caps at about 5 million characters for the whole game. A
// design is 1.33 characters a cell, so an Aegis-sized hull (999 × 626) is 834,000: six of those and nothing more could be
// saved. They now live in the browser's IndexedDB (no such cap: it grows with the disk), and what was in localStorage is
// brought over the first time and then removed from there. Where IndexedDB can't be used (some private windows)
// localStorage is used as before.
//
// library() answers at once from memory; a page that has only just opened gets the old localStorage copy until
// `libraryReady`. saveLibrary(list) waits for that, writes, and tells every other open page and frame of the game
// (BroadcastChannel) to read it again, so the galaxy page sees a design saved in the designer frame.

const LIB_KEY = 'lsb.designs.v1', DB = 'lsb-designs', STORE = 'kv', KEY = 'library';

let cache = null, dbp = null;
const watchers = new Set();
let chan = null;
try { chan = new BroadcastChannel('lsb-designs'); chan.onmessage = () => refreshLibrary(); } catch { /* old browsers: this page just doesn't hear of saves made elsewhere */ }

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
function lsGet() { try { const v = JSON.parse(localStorage.getItem(LIB_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function lsSet(lib) { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); return true; } catch { return false; } }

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
    else lib = lib || old;
  }
  cache = lib;
}

/** Done once the saved designs have been read (and brought over from localStorage). Never rejects. */
export const libraryReady = load().catch(() => { cache = cache || lsGet(); });

/** The saved designs, newest first: [{ …encodeDesign(), savedAt }]. Don't change the list: copy it and saveLibrary(). */
export function library() { return cache || lsGet(); }

/** Store a new list. Resolves true once it is safely written; false (and the list unchanged) when the browser refused. */
export async function saveLibrary(lib) {
  await libraryReady;
  const db = await open();
  const ok = db ? await idbPut(db, lib) : lsSet(lib);
  if (!ok) return false;
  cache = lib;
  try { chan?.postMessage('changed'); } catch { /* nobody to tell */ }
  return true;
}

/** Read the list again (another page or frame of the game saved one). */
export async function refreshLibrary() {
  await libraryReady;
  const db = await open();
  if (db) { const got = await idbGet(db); if (got.ok && Array.isArray(got.value)) cache = got.value; }
  else cache = lsGet();
  for (const f of watchers) { try { f(); } catch { /* a watcher's own trouble */ } }
}

/** Call f whenever the list was changed somewhere else. */
export function onLibraryChange(f) { watchers.add(f); }
