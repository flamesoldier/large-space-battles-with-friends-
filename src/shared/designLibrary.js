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
//
// On the game server (owner, the same day: "Can't we just have all of a players designs saved on our server?") the online
// page also keeps the list in step with the player's own Library on the server (syncWithServer, server/library.mjs), so
// it is the same on every device they log in from. The browser's copy stays: it is what the pages read, it works when
// the server can't be reached, and it is what hands the designs in again after a new game. Each design here remembers
// the server Library it was last handed to (`up`: "<epoch>:<player>"); a design deleted here is remembered in `gone`
// until the server has deleted it too. Newer save wins when a name was saved on two devices.

const LIB_KEY = 'lsb.designs.v1', DB = 'lsb-designs', STORE = 'kv', KEY = 'library', SYNC = 'sync'; // SYNC: { mark, gone: [{ name, t }] }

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
/**
 * Read the list (and the sync notes), change them and write them back as one step, so two frames of the game saving at
 * the same moment can't undo each other. change(list, notes) returns the new list (or null: leave everything alone).
 * Resolves with the list as stored, or null if the browser refused.
 */
function idbChange(db, change) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
      let out = null;
      const a = st.get(KEY), b = st.get(SYNC);
      b.onsuccess = () => {
        const notes = b.result && typeof b.result === 'object' ? b.result : { mark: '', gone: [] };
        if (!Array.isArray(notes.gone)) notes.gone = [];
        const lib = change(Array.isArray(a.result) ? a.result : [], notes);
        if (!lib) { out = Array.isArray(a.result) ? a.result : []; return; }
        st.put(lib, KEY); st.put(notes, SYNC); out = lib;
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = tx.onabort = () => resolve(null);
    } catch { resolve(null); }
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
  if (!db) { if (!lsSet(lib)) return false; cache = lib; return true; }
  const before = cache || [];
  // Names this page dropped are remembered as deleted (for the server); the rest of the list is this page's.
  const stored = await idbChange(db, (cur, notes) => {
    const names = new Set(lib.map((o) => o.name)), t = Date.now();
    for (const o of before) if (!names.has(o.name) && !notes.gone.some((g) => g.name === o.name)) notes.gone.push({ name: o.name, t });
    notes.gone = notes.gone.filter((g) => !names.has(g.name)); // saved again under that name
    return lib;
  });
  if (!stored) return false;
  cache = stored;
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

/**
 * Keep this browser's list in step with the player's Library on the game server (the online galaxy page calls this once
 * it is logged in; it then runs again whenever a design is saved or deleted in any frame, when the page is looked at
 * again and every few minutes). `api`: index() → { epoch, player, designs: [{ id, name, savedAt }] }, get(id) → design,
 * put(design) → { ok, error }, del(name) → { ok }; index() also gives gone: [{ name, t }], what the player deleted. onProblem(text)
 * hears what couldn't be handed in.
 */
export function syncWithServer(api, onProblem = () => {}) {
  let busy = false, again = false, timer = 0, told = '';
  const run = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try { await once(); } catch { /* the server can't be reached: next time */ }
    busy = false;
    if (again) { again = false; soon(); }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(run, 400); };
  const once = async () => {
    await libraryReady;
    const db = await open();
    if (!db) return; // no IndexedDB here: this browser keeps its own small list as before
    const ix = await api.index();
    if (!ix || !ix.ok) return;
    const mark = `${ix.epoch}:${ix.player}`;
    const server = new Map(ix.designs.map((d) => [d.name, d]));
    const now = await idbChange(db, (cur, notes) => { if (notes.mark === mark) return null; notes.mark = mark; notes.gone = []; return cur; }); // another game or player: nothing here counts as handed in or deleted there
    if (!now) return;
    const notes = await new Promise((res) => { try { const q = db.transaction(STORE).objectStore(STORE).get(SYNC); q.onsuccess = () => res(q.result || { gone: [] }); q.onerror = () => res({ gone: [] }); } catch { res({ gone: [] }); } });
    const deleted = [], handed = [], fetched = [], problems = [];
    let wrote = false;
    // 1. Deleted here: delete there (unless it was saved again there since).
    for (const g of notes.gone || []) {
      const sv = server.get(g.name);
      if (sv && sv.savedAt <= g.t) { const r = await api.del(g.name); if (!r || !r.ok) continue; server.delete(g.name); }
      deleted.push(g.name);
    }
    // 2. Saved here and not handed in yet: hand it in (unless the server's is newer).
    const goneThere = new Map((ix.gone || []).map((g) => [g.name, g.t]));
    for (const o of now) {
      if (o.up === mark && (server.has(o.name) || goneThere.has(o.name))) continue; // (marked but missing there with no word of a deletion: the server lost it, hand it in again)
      const sv = server.get(o.name);
      if (sv && sv.savedAt > (o.savedAt || 0)) continue;
      const { up, ...design } = o;
      const r = await api.put(design);
      if (r && r.ok) { handed.push(o); server.set(o.name, { id: r.id, name: o.name, savedAt: r.savedAt }); } else if (r && r.error) problems.push(`“${o.name}”: ${r.error}`);
    }
    // 3. On the server and not here (or newer there): fetch it.
    for (const sv of server.values()) {
      const mine = now.find((o) => o.name === sv.name);
      if (mine && (mine.savedAt || 0) >= sv.savedAt) continue;
      if ((notes.gone || []).some((g) => g.name === sv.name) && !deleted.includes(sv.name)) continue; // still to be deleted there
      const d = await api.get(sv.id);
      if (d && d.name === sv.name && typeof d.cells === 'string') fetched.push({ ...d, up: mark });
    }
    // Write it all down in one step, onto the list as it is now (a design may have been saved meanwhile).
    const stored = await idbChange(db, (cur, n2) => {
      let lib = cur.slice(), changed = false;
      for (const o of handed) { const k = lib.findIndex((x) => x.name === o.name && x.savedAt === o.savedAt); if (k >= 0 && !(lib[k].up === mark && o.up === mark)) { lib[k] = { ...lib[k], up: mark }; changed = true; } }
      for (const d of fetched) {
        if (n2.gone.some((g) => g.name === d.name)) continue;
        const k = lib.findIndex((x) => x.name === d.name);
        if (k < 0) { lib.push(d); changed = true; } else if ((lib[k].savedAt || 0) < d.savedAt) { lib[k] = d; changed = true; }
      }
      // 4. Handed in before and the server says it was deleted since (on another device): it goes here too.
      const kept = lib.filter((x) => !(x.up === mark && !server.has(x.name) && goneThere.has(x.name) && goneThere.get(x.name) >= (x.savedAt || 0)));
      if (kept.length !== lib.length) { lib = kept; changed = true; }
      if (fetched.length) lib.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)); // newest first, as saving puts them
      const g2 = n2.gone.filter((g) => !deleted.includes(g.name));
      if (g2.length !== n2.gone.length) { n2.gone = g2; changed = true; }
      wrote = changed;
      return changed ? lib : null;
    });
    if (stored) {
      cache = stored;
      if (wrote) { try { chan?.postMessage('changed'); } catch { /* nobody to tell */ } }
    }
    const text = problems.join(' ');
    if (text && text !== told) onProblem(text);
    told = text;
  };
  onLibraryChange(soon);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
  setInterval(run, 5 * 60e3);
  run();
  return run;
}
