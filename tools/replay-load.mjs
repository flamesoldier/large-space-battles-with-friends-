// Does a replay page open? (owner, 26 Dec 2026: a player couldn't open the replay of a 28,597-ship battle.) Opens the page in
// headless Chrome as a player's browser would, and says how long each loading step took, how much memory the tab holds,
// any error (a tab that runs out of memory "crashes"), then saves a picture of the whole field and one close up.
//   node tools/replay-load.mjs /abs/page.html /tmp/shot [minutes to wait = 10]
// The page: node tools/next-battles.mjs … --out b.bin; npm run build:viewer; node tools/replay-page.mjs --file b.bin page.html Title
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const [page0, prefix = '/tmp/replay-load', minutes = 10] = process.argv.slice(2);
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-precise-memory-info'] });
const pg = await br.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errs = [];
let crashed = false;
pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
pg.on('crash', () => { crashed = true; });
const t0 = Date.now();
await pg.goto('file://' + page0, { timeout: 0 });
let fr = null, last = '';
while (!fr && !crashed && Date.now() - t0 < minutes * 60e3) {
  await pg.waitForTimeout(1000).catch(() => {});
  for (const f of pg.frames()) {
    if (f === pg.mainFrame()) continue;
    const s = await f.evaluate(() => ({ ok: !!(window.battleViewer && window.battleViewer.model), title: document.getElementById('progress-title')?.textContent || '' })).catch(() => null);
    if (!s) continue;
    if (s.title && s.title !== last) { last = s.title; console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s: ${last}`); }
    if (s.ok) fr = f;
  }
}
const secs = ((Date.now() - t0) / 1000).toFixed(0);
if (!fr) { console.log(crashed ? `THE TAB CRASHED after ${secs} s (out of memory)` : `not open after ${secs} s`, errs.slice(0, 5)); await br.close(); process.exit(1); }
const info = await fr.evaluate(() => {
  const m = window.battleViewer.model;
  let ships = 0, own = 0, blocks = 0;
  for (const e of m.ents) if (e.kind === 0) { ships++; blocks += e.lx.length; if (!e.tpl || e.death !== e.tpl.death) own++; }
  return { ships, shipsWithBlocksOfTheirOwn: own, blocks, wrecks: m.ents.length - ships, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) };
});
console.log(`open after ${secs} s`, info, errs.slice(0, 5));
const shot = async (name, zoom, at) => {
  const t1 = Date.now();
  await fr.evaluate(([zoom, at]) => {
    const v = window.battleViewer, b = v.model.bounds;
    v.pause?.(); v.seek?.(at);
    const z = zoom || Math.min(1280 / (b.maxX - b.minX), 720 / (b.maxY - b.minY));
    v.setCamera ? v.setCamera((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z) : Object.assign(v.cam, { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, zoom: z });
  }, [zoom, at]);
  await pg.waitForTimeout(3000);
  const ms = await fr.evaluate(() => window.battleViewer.drawMs);
  await pg.screenshot({ path: `${prefix}-${name}.png`, timeout: 180000 });
  await pg.waitForTimeout(1500);
  const ms2 = await fr.evaluate(() => window.battleViewer.drawMs);
  console.log(`  ${name}: the first frame takes ${Math.round(ms)} ms to work out here, a later one ${Math.round(ms2)} ms; saved after ${((Date.now() - t1) / 1000).toFixed(1)} s → ${prefix}-${name}.png`);
};
await shot('whole', 0, 200); // 20 s in (ticks)
await shot('close', 1.5, 200);
if (crashed) console.log('THE TAB CRASHED while drawing');
await br.close();
