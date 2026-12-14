import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const sharp = require('sharp');
const [page0, prefix, ...specs] = process.argv.slice(2);
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const W = Number(process.env.W || 640), H = Number(process.env.H || 480);
const pg = await br.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errs = [];
pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await pg.goto('file://' + page0);
let fr = null;
for (let k = 0; k < 200 && !fr; k++) { await pg.waitForTimeout(100); for (const f of pg.frames()) if (f !== pg.mainFrame() && await f.evaluate(() => !!(window.battleViewer && window.battleViewer.model)).catch(() => false)) fr = f; }
if (!fr) { console.log('no model', errs); process.exit(1); }
await fr.evaluate(() => { document.querySelectorAll('.readout,.hint,.strip,#minimap,aside,.panel').forEach((e) => e.style && (e.style.visibility = 'hidden')); });
const HOR = Number(process.env.HOR || 4);
const witchPos = (t, wi) => fr.evaluate(([t, wi, HOR]) => {
  const F = window.battleViewer.model.fighter, ws = []; for (let f = 0; f < F.n; f++) if (F.hor[f] === HOR) ws.push(f);
  const f = ws[wi], s = F.start[f], m = F.start[f + 1] - s, q = F.q, i = F.fid[f];
  const T = (k) => k === 0 ? F.shotT0[i] : F.gmT[F.pt[s + k]] / 10, X = (k) => k === 0 ? F.shotX[i] / q : F.gmX[F.pt[s + k]] / q, Y = (k) => k === 0 ? F.shotY[i] / q : F.gmY[F.pt[s + k]] / q;
  let a = 0; while (a < m - 2 && T(a + 1) <= t) a++;
  const u = Math.max(0, Math.min(1, (t - T(a)) / Math.max(1e-6, T(a + 1) - T(a))));
  let x = X(a) + (X(a + 1) - X(a)) * u, y = Y(a) + (Y(a + 1) - Y(a)) * u;
  if (t > F.tB[f]) { // dead: follow her remains (the renderer's deathFrame)
    const E = window.battleViewer.model.expl;
    for (let i = 0; i < E.n; i++) if (E.dF && E.dF[i] === f) { const D = 9 * (1 - Math.exp(-(t - E.t[i]) / 30)); x = E.x[i] + E.dVx[i] * D; y = E.y[i] + E.dVy[i] * D; }
  }
  return { x, y, tA: F.tA[f], tB: F.tB[f], n: ws.length };
}, [t, wi, HOR]);
const snap = async (t, zoom, wi, lock) => {
  const p = lock || await witchPos(t, wi);
  await fr.evaluate(([t, zoom, x, y]) => { const v = window.battleViewer; v.seek(t); v.cam.x = x; v.cam.y = y; v.cam.zoom = zoom; }, [t, zoom, p.x, p.y]);
  await pg.waitForTimeout(140);
  return pg.screenshot({ type: 'png' });
};
for (const spec of specs) {
  if (spec.startsWith('cam:')) { // cam:seconds,zoom,x,y  (a fixed camera, no witch needed; 14 Dec 2026)
    const [t, zoom, x = 0, y = 0] = spec.slice(4).split(',').map(Number);
    const name = `${prefix}-t${t}-z${zoom}${x || y ? `-x${x}y${y}` : ''}.png`;
    await sharp(await snap(t * 10, zoom, 0, { x, y })).toFile(name); console.log(name); continue;
  }
  if (spec.startsWith('info')) { for (let wi = 0; wi < 8; wi++) { const p = await witchPos(0, wi).catch(() => null); if (!p || wi >= p.n) break; const st = await fr.evaluate(([wi, HOR]) => { const m = window.battleViewer.model, F = m.fighter, ws = []; for (let f = 0; f < F.n; f++) if (F.hor[f] === HOR) ws.push(f); const f = ws[wi], o = []; for (let k = F.atkS[f]; k < F.atkS[f + 1]; k++) o.push(m.laser.t[F.atkI[k]]); const sh = []; if (F.gfS) for (let k = F.gfS[f]; k < F.gfS[f + 1]; k++) sh.push(m.laser.t[F.gfI[k]]); return [o, sh, F.torn && F.torn[f] ? ' (torn back)' : '']; }, [wi, HOR]); console.log('creature', wi, 'from', p.tA, 'to', p.tB + st[2], 'strikes', st[0].join(' '), st[1].length ? 'shields ' + st[1].join(' ') : ''); } continue; }
  if (spec.startsWith('strip:')) {
    const [t0, t1, step, zoom, wi = 0, lockAt, dx = 0, dy = 0] = spec.slice(6).split(',').map(Number); // dx, dy: move a locked camera (e.g. onto the creature's summoning unit, 14 Dec 2026)
    let lock = lockAt >= 0 ? await witchPos(lockAt, wi) : null;
    if (lock) lock = { x: lock.x + dx, y: lock.y + dy };
    const tiles = []; for (let t = t0; t <= t1 + 1e-9; t += step) tiles.push([t, await snap(t, zoom, wi, lock)]);
    const cols = Math.min(tiles.length, Number(process.env.COLS || 4)), rows = Math.ceil(tiles.length / cols), tw = Number(process.env.TW || 400), th = Math.round(tw * H / W);
    const comp = []; for (let k = 0; k < tiles.length; k++) comp.push({ input: await sharp(tiles[k][1]).resize(tw, th).png().toBuffer(), left: (k % cols) * tw, top: ((k / cols) | 0) * th });
    const name = `${prefix}-strip-${t0}-${t1}-z${zoom}-w${wi}.png`;
    await sharp({ create: { width: cols * tw, height: rows * th, channels: 3, background: '#000' } }).composite(comp).png().toFile(name);
    console.log(name, tiles.map((x) => x[0].toFixed(1)).join(' '));
  } else {
    const [t, zoom, wi = 0, dx = 0, dy = 0] = spec.split(',').map(Number);
    const name = `${prefix}-t${t}-z${zoom}-w${wi}.png`;
    const p0 = await witchPos(t, wi);
    await sharp(await snap(t, zoom, wi, { x: p0.x + dx, y: p0.y + dy })).toFile(name); console.log(name);
  }
}
if (errs.length) console.log('PAGE ERRORS', errs.slice(0, 5));
await br.close();
