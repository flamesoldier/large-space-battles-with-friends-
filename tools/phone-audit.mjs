// Phone audit (14 Dec 2026): opens a built page at a phone size with a touch screen, runs the steps
// given, and for each step saves a screenshot and counts what is hard to use with a thumb:
// buttons smaller than MIN px, text smaller than 12 px, things wider than the screen.
//   node tools/phone-audit.mjs dist/galaxy.html /tmp/ph/g "name=js expression" "drag=touch:100,300,200,300" "tip=hold:60,700" ...
// A step is name=code (run in the page; may be async). W/H/MIN env vars; FRAME=1 audits the first iframe.
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(process.env.PW_MODULES || '/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const [page0, prefix, ...steps] = process.argv.slice(2);
const W = Number(process.env.W || 390), H = Number(process.env.H || 844), MIN = Number(process.env.MIN || 40);
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await br.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.DPR || 2), hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
if (process.env.INIT) await ctx.addInitScript(process.env.INIT); // e.g. localStorage set before the page's own code runs
const pg = await ctx.newPage();
const errs = [];
pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await pg.goto(page0.startsWith('http') ? page0 : 'file://' + path.resolve(page0));
await pg.waitForTimeout(Number(process.env.WAIT || 1500));
const audit = (MIN) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null; if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
    const el = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
    if (!el || !(e.contains(el) || el.contains(e))) return null; return r; };
  const small = [], tiny = {}, wide = [];
  for (const e of document.querySelectorAll('button, a[href], select, input, summary, [role=button], [data-act], label')) {
    const r = vis(e); if (!r) continue;
    if (r.height < MIN || r.width < MIN) small.push(`${(e.textContent || e.title || e.id || e.tagName).trim().slice(0, 18)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let chars = 0, tinyChars = 0;
  for (let n; (n = tw.nextNode());) { const s = n.nodeValue.trim(); if (!s) continue; const p = n.parentElement; if (!vis(p)) continue; const fs = parseFloat(getComputedStyle(p).fontSize); chars += s.length; if (fs < 12) { tinyChars += s.length; tiny[fs] = (tiny[fs] || 0) + s.length; } }
  for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.width > innerWidth + 2 && r.height > 0 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"]')) { wide.push(`${e.tagName}#${e.id}.${String(e.className).slice(0, 14)} ${Math.round(r.width)}`); if (wide.length > 4) break; } }
  return { small: small.length, smallList: small.slice(0, 14), textChars: chars, under12px: tinyChars, sizes: tiny, pageWider: document.documentElement.scrollWidth > innerWidth + 2 ? document.documentElement.scrollWidth : 0, wide };
};
for (const st of steps) {
  const k = st.indexOf('='), name = st.slice(0, k), code = st.slice(k + 1);
  if (code.startsWith('touch:')) { // name=touch:x1,y1,x2,y2  a one-finger drag, photographed while the finger is still down
    const [x1, y1, x2, y2] = code.slice(6).split(',').map(Number), cdp = await ctx.newCDPSession(pg), pt = (x, y) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x1, y1) });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6) });
    await pg.waitForTimeout(250); await pg.screenshot({ path: `${prefix}-${name}.png` });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); console.log(name, 'drag done'); continue;
  }
  if (code.startsWith('tap:')) { const [x, y] = code.slice(4).split(',').map(Number); await pg.touchscreen.tap(x, y); await pg.waitForTimeout(400); console.log(name, 'tapped; #app class:', await pg.evaluate(() => document.getElementById('app')?.className)); continue; } // name=tap:x,y
  if (code.startsWith('hold:')) { // name=hold:x,y  a finger held still for 0.8 s (tooltips), photographed, then lifted
    const [x, y] = code.slice(5).split(',').map(Number), cdp = await ctx.newCDPSession(pg);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await pg.waitForTimeout(800); await pg.screenshot({ path: `${prefix}-${name}.png` });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); console.log(name, 'hold done'); continue;
  }
  const fr = process.env.FRAME ? (pg.frames().find((f) => f !== pg.mainFrame()) || pg) : pg;
  try { if (code) await fr.evaluate(`(async () => { ${code} })()`); } catch (e) { console.log(name, 'STEP FAILED', String(e).slice(0, 200)); }
  await pg.waitForTimeout(Number(process.env.STEPWAIT || 600));
  if (!process.env.NOSHOT) await pg.screenshot({ path: `${prefix}-${name}.png` });
  console.log(name, JSON.stringify(await fr.evaluate(audit, MIN)));
}
if (errs.length) console.log('page errors:', errs.slice(0, 5));
await br.close();
