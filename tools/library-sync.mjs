// Do a player's saved designs follow them from one device to another? (owner, 26 Dec 2026: "Can't we just have all of a
// players designs saved on our server?") Runs the real server on a throwaway data folder and two separate headless Chrome
// profiles ("computer" and "phone"). Needs dist/play.html (npm run build).
//   node tools/library-sync.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');

const DATA = mkdtempSync(join(tmpdir(), 'lsb-lib-')), PORT = 20000 + Math.floor(Math.random() * 20000), BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, LSB_DATA: DATA, PORT: String(PORT), HOST: '127.0.0.1' };
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log(`  ok: ${m}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newGame = () => {
  const out = execFileSync(process.execPath, ['server/admin.mjs', 'new-game', '--players', 'Ann,Ben', '--seed', '7', '--worlds', '4', '--force'], { env, encoding: 'utf8' }), m = {};
  for (const line of out.split('\n')) { const x = line.match(/^\s+(\S+)\s+([a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})$/); if (x) m[x[1]] = x[2]; }
  return m;
};
let server = null;
const start = async () => { server = spawn(process.execPath, ['server/server.mjs'], { env, stdio: 'ignore' }); for (let k = 0; k < 100; k++) { try { await fetch(BASE + '/'); return; } catch { await sleep(100); } } throw new Error('server did not start'); };
const stop = () => new Promise((res) => { server.once('exit', res); server.kill('SIGTERM'); });

const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// A device: its own browser profile. `seed`: designs saved the old way (localStorage) before this change.
// `blocked`: a browser that won't store anything for the page (no IndexedDB, localStorage refuses), as some private windows and full devices do.
const device = async (seed, blocked = false) => {
  const ctx = await br.newContext();
  if (blocked === 'full') await ctx.addInitScript(() => { // a device with no room left: the browser's database is there but takes nothing more
    IDBObjectStore.prototype.put = function () { throw new DOMException('no room', 'QuotaExceededError'); };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('lsb.designs')) throw new Error('full'); return set.call(this, k, v); };
  });
  else if (blocked) await ctx.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('blocked'); } });
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('lsb.designs')) throw new Error('full'); return set.call(this, k, v); };
  });
  if (seed) await ctx.addInitScript(() => {
    if (localStorage.getItem('test.seeded')) return;
    localStorage.setItem('test.seeded', '1');
    const b64 = (w, h) => { let s = ''; const row = String.fromCharCode(2).repeat(3 * 4096); for (let left = w * h; left > 0; left -= row.length) s += btoa(left >= row.length ? row : row.slice(0, left)); return s; };
    const mk = (name, w, h, savedAt) => ({ format: 'lsb-design', version: 1, name, cls: 'frigate', stance: 'line', w, h, hub: 0, cells: b64(w, h), savedAt });
    localStorage.setItem('lsb.designs.v1', JSON.stringify([mk('Giant', 999, 626, 3000), mk('Old two', 40, 20, 2000), mk('Old one', 30, 20, 1000)]));
  });
  const pg = await ctx.newPage();
  const login = async (pw) => {
    for (let k = 0; ; k++) { try { await pg.goto(BASE); break; } catch (e) { if (k > 5) throw e; await sleep(500); } } // (a page that was reloading itself as the server went down can cut the first try short)
    await pg.fill('#login-pw', pw); await pg.click('#login-go'); await pg.waitForTimeout(1500);
  };
  const here = () => pg.evaluate(() => new Promise((res) => { const r = indexedDB.open('lsb-designs'); r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get('library'); q.onsuccess = () => res((q.result || []).map((o) => `${o.name}:${o.cells.length}`).sort()); q.onerror = () => res(null); } catch { res([]); } }; r.onerror = () => res(null); }));
  const there = () => pg.evaluate(() => fetch('/api/library', { credentials: 'same-origin' }).then((r) => r.json()));
  const until = async (f, what) => { for (let k = 0; k < 150; k++) { if (await f()) return true; await sleep(200); } throw new Error(`timed out waiting for: ${what}`); };
  // What the designer frame does when a design is deleted there: the list without it, a note that it is gone, and word to the other frames.
  const deleteHere = (name) => pg.evaluate((name) => new Promise((res) => {
    const r = indexedDB.open('lsb-designs');
    r.onsuccess = () => {
      const tx = r.result.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), a = st.get('library'), b = st.get('sync');
      b.onsuccess = () => { const n = b.result || { mark: '', gone: [] }; n.gone.push({ name, t: Date.now() }); st.put(a.result.filter((o) => o.name !== name), 'library'); st.put(n, 'sync'); };
      tx.oncomplete = () => { new BroadcastChannel('lsb-designs').postMessage('changed'); res(true); };
    };
  }), name);
  // The designer as a player gets it (the galaxy page's Simulator button opens it in its frame).
  const designer = async () => {
    await pg.evaluate(() => document.getElementById('sim-btn').click());
    for (let k = 0; k < 100; k++) {
      for (const f of pg.frames()) if (f !== pg.mainFrame() && await f.evaluate(() => !!document.getElementById('save') && !!document.getElementById('lib-list')).catch(() => false)) { await sleep(2500); return f; }
      await sleep(200);
    }
    throw new Error('the designer did not open');
  };
  const save = async (fr, name) => {
    await fr.evaluate((name) => { const n = document.getElementById('name'); n.value = name; n.dispatchEvent(new Event('input')); document.getElementById('toast').textContent = ''; document.getElementById('save').click(); }, name);
    for (let k = 0; k < 100; k++) { const t = await fr.evaluate(() => document.getElementById('toast').textContent); if (t) return t; await sleep(200); }
    return '';
  };
  const listed = async (fr) => { await fr.evaluate(() => document.getElementById('library-btn').click()); await sleep(2500); return fr.evaluate(() => [...document.querySelectorAll('#lib-list .item b')].map((b) => b.textContent).sort()); };
  return { pg, login, here, there, until, deleteHere, designer, save, listed };
};

try {
  let pw = newGame();
  await start();
  const computer = await device(true);
  await computer.login(pw.Ann);
  await computer.until(async () => (await computer.there()).designs?.length === 3, 'the computer handing its three designs in');
  const sv = await computer.there();
  ok(sv.designs.map((d) => d.name).sort().join() === 'Giant,Old one,Old two', 'designs saved before today (the old way, in this browser) are on the server after logging in, a 999 × 626 giant among them');
  ok((await computer.here()).length === 3, 'and still in the browser');

  const phone = await device(false);
  await phone.login(pw.Ann);
  await phone.until(async () => (await phone.here())?.length === 3, 'the phone fetching them');
  ok((await phone.here()).join() === (await computer.here()).join(), 'the same player on another device gets all three, whole');

  await phone.deleteHere('Old one');
  await phone.until(async () => { const s = await phone.there(); return s.designs.length === 2 && s.gone.some((g) => g.name === 'Old one'); }, 'the server deleting it');
  ok(true, 'a design deleted on the phone is deleted on the server');
  await computer.pg.reload(); await sleep(1500);
  await computer.until(async () => (await computer.here())?.length === 2, 'the computer dropping it');
  ok(!(await computer.here()).some((x) => x.startsWith('Old one')), 'and goes from the computer too the next time it looks');

  const bens = await device(false);
  await bens.login(pw.Ben);
  await sleep(3000);
  ok((await bens.there()).designs.length === 0 && ((await bens.here()) || []).length === 0, 'another player sees none of them');

  // Saving in the designer says where it went.
  const said = await computer.save(await computer.designer(), 'From the computer');
  ok(/on the game server\.$/.test(said) && !/This browser/.test(said), `saving in the designer on the computer says: ${said}`);
  // A browser that won't store anything: the server keeps it, and the player is told.
  const priv = await device(false, true);
  await priv.login(pw.Ann);
  const said2 = await priv.save(await priv.designer(), 'Server only');
  ok(/on the game server\. This browser has no room/.test(said2), `in a browser that stores nothing it says: ${said2}`);
  ok((await priv.there()).designs.some((d) => d.name === 'Server only'), 'and the server has it');
  await priv.pg.reload(); await sleep(2000);
  const names = await priv.listed(await priv.designer());
  ok(names.includes('Server only') && names.includes('Giant') && names.includes('From the computer'), `opened again, that browser's Library lists everything the server has: ${names.join(', ')}`);
  const fullUp = await device(false, 'full');
  await fullUp.login(pw.Ann);
  const said3 = await fullUp.save(await fullUp.designer(), 'No room');
  ok(/on the game server\. This browser has no room/.test(said3) && (await fullUp.there()).designs.some((d) => d.name === 'No room'), `on a device with no room left it says the same, and the server has it`);
  await fullUp.pg.reload(); await sleep(2000);
  ok((await fullUp.listed(await fullUp.designer())).includes('No room'), 'and it is in that device\'s Library when the game is opened again');
  await computer.pg.reload(); await sleep(1500);
  await computer.until(async () => (await computer.here())?.length === 5, 'the computer fetching them');
  ok(['Server only', 'No room'].every((n) => true) && (await computer.here()).some((x) => x.startsWith('Server only')) && (await computer.here()).some((x) => x.startsWith('No room')), 'and the computer gets both');
  const mine = (await computer.here()).length;

  await stop();
  pw = newGame(); // a new game: the server's copies go, seats get new passwords
  await start();
  await computer.login(pw.Ann);
  await computer.until(async () => (await computer.there()).designs?.length === mine, 'the computer handing them in again');
  ok((await computer.here()).length === mine && mine === 5, 'after a new game the browser still has its designs and hands them in again under the new seat');
  console.log(`library-sync: ${checks} checks passed`);
} finally {
  await br.close();
  if (server && server.exitCode === null) await stop();
  rmSync(DATA, { recursive: true, force: true });
}
