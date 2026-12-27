// Is every design a player can pick really on the Battle simulator's list? (owner, 27 Dec 2026: "my player said his new
// defence designs arent showing up in the battle simulator"). Opens dist/designer.html in headless Chrome as the galaxy page
// does, in a game with 150 ship designs, with defences built and defences only saved. Needs npm run build.
//   node tools/sim-list.mjs [picture prefix]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeDesign } from '../src/shared/designs.js';
import { encodeDesign } from '../src/shared/shipStats.js';
import { BT } from '../src/shared/blocks.js';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const pic = process.argv[2];

const wall = (name, gun, loose = false) => { // a small defence: armour round a hub, guns down the front (or none)
  const w = 16, h = 12, cells = new Uint8Array(w * h).fill(BT.ARMOR), hub = 6 * w + 6;
  cells[hub] = BT.HUB;
  if (gun) for (let y = 1; y < h; y += 2) cells[y * w + w - 1] = gun;
  if (loose) for (let y = 0; y < h; y++) cells[y * w + 2] = 0;
  return encodeDesign({ name, cls: 'frigate', w, h, cells, hub, stance: 'line' });
};
const ship = encodeDesign({ ...makeDesign('frigate', 7), name: 'x' });
const designs = [];
for (let k = 0; k < 150; k++) designs.push({ name: `Ship ${k}`, owner: 'Ben', mine: false, fixed: false, defence: false, data: { ...ship, name: `Ship ${k}` } });
for (const n of ['Old wall', 'New wall']) designs.push({ name: n, owner: 'Ann', mine: true, fixed: true, defence: true, data: wall(n, BT.LASER) });
const saved = [wall('Saved gun wall', BT.LASER), wall('Saved bare wall', 0), wall('Saved draft wall', BT.LASER, true)].map((d, k) => ({ ...d, savedAt: 1000 + k }));

const page = readFileSync(new URL('../dist/designer.html', import.meta.url));
const host = `<!doctype html><body style="margin:0"><iframe id="f" style="border:0;width:100vw;height:100vh"></iframe><script>
  if (!localStorage.seeded) { localStorage.seeded = 1; localStorage.setItem('lsb.designs.v1', ${JSON.stringify(JSON.stringify(saved))}); }
  const f = document.getElementById('f'); f.onload = () => f.contentWindow.postMessage(${JSON.stringify({ type: 'lsb-designer-embed', mode: 'sim', credits: 5, designs })}, '*'); f.src = '/d';</script>`;
const srv = createServer((q, r) => { if (q.url.startsWith('/api')) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(q.url === '/d' ? page : host); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await (await br.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; process.exitCode = 1; } console.log(`  ${c ? 'ok' : 'FAILED'}: ${m}`); };
pg.on('pageerror', (e) => ok(false, `page error: ${e.message}`));
await pg.goto(`http://127.0.0.1:${srv.address().port}/`);
const fr = pg.frames().find((f) => f.url().endsWith('/d')) || await pg.waitForEvent('frameattached').then(() => pg.frames()[1]);
await fr.waitForSelector('#sim:not([hidden]) .sim-pick'); await pg.waitForTimeout(2500);
const side = (n) => `.sim-side[data-side="${n}"]`;
const names = (n) => fr.$$eval(`${side(n)} .sim-pick b`, (b) => b.map((x) => x.textContent));
const kinds = await fr.$(`${side(1)} [data-kind="def"]`);
let two = await names(1);
for (const n of ['Old wall', 'New wall', 'Saved gun wall', 'Saved bare wall']) ok(two.includes(n), `“${n}” is on side 2's list with nothing typed`);
ok(two.includes('Ship 149'), 'the newest ship is on side 2\'s list with nothing typed');
if (pic) await pg.screenshot({ path: `${pic}-all.png` });
for (const n of ['New wall', 'Saved gun wall', 'Saved bare wall']) { await fr.fill(`${side(1)} .sim-search`, n); ok((await names(1)).includes(n), `typing “${n}” finds it`); }
await fr.fill(`${side(1)} .sim-search`, '');
ok(!(await names(0)).some((n) => n.includes('wall')), 'no defences on side 1');
ok(!/wall/.test(await fr.textContent(`${side(0)} .sim-fleet`)), 'the starting example has no defence on side 1');
if (kinds) {
  await fr.click(`${side(1)} [data-kind="def"]`); two = await names(1);
  ok(two.includes('New wall') && !two.some((n) => n.startsWith('Ship ')), '“Defences” shows defences only');
  ok(/Saved draft wall/.test(await fr.textContent(`${side(1)} .sim-results`)), 'the draft is named, with why it can\'t fight');
  if (pic) await pg.screenshot({ path: `${pic}-defences.png` });
  await fr.fill(`${side(1)} .sim-search`, 'bare'); await pg.keyboard.press('Enter');
  ok(/Saved bare wall/.test(await fr.textContent(`${side(1)} .sim-fleet`)), 'an unarmed saved defence can be added');
  // Saved on another page (or fetched from the server) while the simulator is open: appears by itself.
  await pg.evaluate((d) => new Promise((res) => { const r = indexedDB.open('lsb-designs'); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), g = st.get('library'); g.onsuccess = () => st.put([d, ...g.result], 'library'); tx.oncomplete = () => { new BroadcastChannel('lsb-designs').postMessage('changed'); res(); }; }; }), { ...wall('Late wall', BT.LASER), savedAt: 9000 });
  await pg.waitForTimeout(600); await fr.fill(`${side(1)} .sim-search`, 'late');
  ok((await names(1)).includes('Late wall'), 'a defence saved elsewhere while it is open appears');
  ok(/Saved bare wall/.test(await fr.textContent(`${side(1)} .sim-fleet`)), 'and the fleet picked so far is still there');
  await fr.fill(`${side(0)} .sim-search`, 'Ship 149'); await pg.keyboard.press('Enter');
  await fr.click('#sim-run'); await fr.waitForSelector('#sim-res[open]', { timeout: 240000 });
  ok(/Saved bare wall/.test(await fr.textContent('#sim-res-body')), 'and it fights');
  await fr.click('#sim-res-close');
  if (pic) { await pg.setViewportSize({ width: 390, height: 844 }); await fr.fill(`${side(1)} .sim-search`, ''); await fr.locator(side(1)).scrollIntoViewIfNeeded(); await pg.waitForTimeout(300); await pg.screenshot({ path: `${pic}-phone.png` }); }
}
console.log(bad ? `${bad} FAILED` : 'All fine.');
await br.close(); srv.close();
