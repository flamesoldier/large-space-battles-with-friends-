// Can a player keep saving giant designs? (owner, 26 Dec 2026: "they couldnt save some designs when their local storage
// filled up".) Opens a designer page in headless Chrome with two designs already saved the old way (in localStorage) and a
// giant hull (999 × 626, an Aegis citadel's size) on the bench, presses Save under `n` different names, opens the Library,
// reloads the page and counts again.
//   node tools/library-fill.mjs /abs/dist/designer.html [n = 12]
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const [file, n = 12] = process.argv.slice(2);
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const ctx = await br.newContext();
await ctx.addInitScript(() => {
  if (localStorage.getItem('test.seeded')) return;
  localStorage.setItem('test.seeded', '1');
  const b64 = (w, h) => { let s = ''; const row = String.fromCharCode(2).repeat(3 * 4096); for (let left = w * h; left > 0; left -= row.length) s += btoa(left >= row.length ? row : row.slice(0, left)); return s; };
  const mk = (name, w, h) => ({ format: 'lsb-design', version: 1, name, cls: 'frigate', stance: 'line', w, h, hub: 0, cells: b64(w, h) });
  localStorage.setItem('lsb.designs.v1', JSON.stringify([{ ...mk('Old one', 30, 20), savedAt: 1 }, { ...mk('Old two', 40, 20), savedAt: 2 }]));
  localStorage.setItem('lsb.designer.current.v1', JSON.stringify(mk('Giant', 999, 626)));
});
const pg = await ctx.newPage();
const errs = [];
pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('file://' + file); await pg.waitForTimeout(2500);
const toast = () => pg.evaluate(() => document.getElementById('toast').textContent);
let saved = 0, firstNo = '';
for (let k = 1; k <= Number(n); k++) {
  await pg.fill('#name', `Giant ${k}`); await pg.dispatchEvent('#name', 'input');
  await pg.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await pg.click('#save');
  await pg.waitForFunction(() => document.getElementById('toast').textContent !== '', null, { timeout: 60000 }).catch(() => {});
  const t = await toast();
  if (/^Saved/.test(t)) saved++; else if (!firstNo) firstNo = `Giant ${k}: "${t}"`;
}
const count = async () => {
  await pg.click('#library-btn'); await pg.waitForTimeout(8000);
  const c = await pg.evaluate(() => document.querySelectorAll('#lib-list .item').length);
  await pg.keyboard.press('Escape');
  return c;
};
const listed = await count();
const where = () => pg.evaluate(async () => {
  const ls = (localStorage.getItem('lsb.designs.v1') || '').length;
  const idb = await new Promise((res) => { try { const r = indexedDB.open('lsb-designs'); r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get('library'); q.onsuccess = () => res(q.result ? q.result.length : 0); q.onerror = () => res(-1); } catch { res(0); } }; r.onerror = () => res(-1); } catch { res(-1); } });
  return { charactersStillInLocalStorage: ls, designsInTheBrowserDatabase: idb };
});
console.log(`saved ${saved} of ${n} giant designs${firstNo ? `; first refused: ${firstNo}` : ''}; the Library lists ${listed}`, await where());
await pg.reload(); await pg.waitForTimeout(2500);
console.log(`after reloading the page the Library lists ${await count()}`, errs.slice(0, 3));
// Deleting one: it leaves the list, and a note that it is gone is kept for the server (shared/designLibrary.js).
pg.on('dialog', (d) => d.accept());
await pg.click('#library-btn'); await pg.waitForTimeout(8000);
await pg.click('#lib-list .item [data-act=del]'); await pg.waitForTimeout(8000);
await pg.keyboard.press('Escape');
const gone = await pg.evaluate(() => new Promise((res) => { const r = indexedDB.open('lsb-designs'); r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get('sync'); q.onsuccess = () => res((q.result?.gone || []).map((g) => g.name)); } catch { res(null); } }; r.onerror = () => res(null); }));
console.log(`after deleting the first one the Library lists ${await count()}; noted as deleted:`, gone);
await br.close();
