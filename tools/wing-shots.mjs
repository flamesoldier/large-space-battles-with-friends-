// Pictures of a battle fought in wings (src/sim/wings.js) where most is happening: opens a replay page in headless Chrome, goes to the thick of
// the fighting at each time, and says how long a frame takes to work out and what the tab holds.
//   node tools/wing-shots.mjs /abs/page.html /tmp/prefix "seconds:zoom,seconds:zoom" [width x height]     (zoom 0 = the whole field)
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const [page0, prefix, list, size = '1280x720'] = process.argv.slice(2), [width, height] = size.split('x').map(Number);
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-precise-memory-info'] });
const pg = await br.newPage({ viewport: { width, height } }), errs = []; let crashed = false;
pg.on('pageerror', (e) => errs.push(String(e.stack || e))); pg.on('crash', () => { crashed = true; });
const t0 = Date.now(); await pg.goto(page0.startsWith('http') ? page0 : 'file://' + page0, { timeout: 0 }); let fr = null;
while (!fr && !crashed && Date.now() - t0 < 500e3) { await pg.waitForTimeout(500).catch(() => {}); for (const f of pg.frames()) if (f !== pg.mainFrame() && await f.evaluate(() => !!window.battleViewer?.model && document.getElementById('progress').hidden).catch(() => false)) fr = f; }
if (!fr) { console.log(crashed ? 'THE TAB CRASHED' : 'not open', errs); await br.close(); process.exit(1); }
console.log(`open after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
for (const item of list.split(',')) {
  const [sec, zoom] = item.split(':').map(Number);
  const at = await fr.evaluate(([sec, zoom]) => {
    const v = window.battleViewer, m = v.model, t = sec * 10, D = m.death, n = new Map(); v.seek(t); let best = null, bn = 0;
    for (let i = 0; i < D.n; i++) if (Math.abs(D.t[i] - t) < 30) { const k = `${Math.round(D.x[i] / 200)},${Math.round(D.y[i] / 200)}`, c = (n.get(k) || 0) + 1; n.set(k, c); if (c > bn) { bn = c; best = [D.x[i], D.y[i]]; } }
    const b = m.bounds, w = v.renderer.canvas.clientWidth, h = v.renderer.canvas.clientHeight; v.cam.x = zoom && best ? best[0] : (b.minX + b.maxX) / 2; v.cam.y = zoom && best ? best[1] : (b.minY + b.maxY) / 2; v.cam.zoom = zoom || Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)); return [Math.round(v.cam.x), Math.round(v.cam.y), bn];
  }, [sec, zoom]);
  await pg.waitForTimeout(3500); await pg.screenshot({ path: `${prefix}-${sec}-${zoom}.png`, timeout: 180000 });
  console.log(`${sec} s, zoom ${zoom}, at ${at}`, await fr.evaluate(() => { const v = window.battleViewer, r = v.renderer.stats; return { ms: Math.round(v.drawMs), ships: r.ships, blocks: r.blocks, fx: r.effects, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) }; }));
}
console.log(crashed ? 'THE TAB CRASHED' : 'fine', errs.slice(0, 4)); await br.close();
