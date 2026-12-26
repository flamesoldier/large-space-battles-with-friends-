// The designer's Select tool and both mirrors in headless Chrome, with a real mouse and a real finger (26 Dec 2026).
//   node tools/select-check.mjs [out-prefix]     needs dist/designer.html (npm run build:designer)
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
const out = process.argv[2] || '/tmp/select', url = 'file://' + resolve('dist/designer.html');
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
for (const phone of [false, true]) {
  const ctx = await br.newContext(phone ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1360, height: 800 } });
  const page = await ctx.newPage(), errs = [], tag = `${out}-${phone ? 'phone' : 'pc'}`;
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(url); await page.waitForTimeout(900);
  // A cell's middle on the screen; cells are counted from the hub.
  const at = (x, y) => page.evaluate(([x, y]) => {
    const { editor: e, cam } = shipDesigner, h = e.hub(), r = document.getElementById('grid').getBoundingClientRect();
    return [r.left + r.width / 2 + ((h % e.w) + x + 0.5 - cam.x) * cam.zoom, r.top + r.height / 2 + (((h / e.w) | 0) + y + 0.5 - cam.y) * cam.zoom];
  }, [x, y]);
  const cdp = await ctx.newCDPSession(page);
  const drag = async (a, b, held) => {
    const [x0, y0] = await at(...a), [x1, y1] = await at(...b);
    const go = async (type, x, y) => phone ? cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x, y }] })
      : type === 'move' ? page.mouse.move(x, y) : (await page.mouse.move(x, y), page.mouse[type]());
    await go('down', x0, y0); for (let k = 1; k <= 8; k++) await go('move', x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8);
    if (held) { await page.waitForTimeout(120); await page.screenshot({ path: `${tag}-${held}.png` }); }
    if (phone) await page.waitForTimeout(150); // a finger that stops: Chrome swallows a tap that follows a flick
    await go('up', x1, y1); await page.waitForTimeout(phone ? 350 : 80);
  };
  const press = async (s) => { await (phone ? page.tap(s) : page.click(s)); await page.waitForTimeout(80); };
  const n = (t) => page.evaluate((t) => shipDesigner.editor.cells.reduce((s, c) => s + (t ? c === t : c > 0), 0), t);
  const sel = (s) => `[data-sel="${s}"]`;
  await page.evaluate(() => { const e = shipDesigner.editor; e.clear(); const h = e.hub(), x = h % e.w, y = (h / e.w) | 0;
    e.rect(x - 10, y - 1, x + 10, y + 1, 2); e.setCell(x, y, 1); e.rect(x + 3, y - 4, x + 5, y - 2, 2); e.setCell(x + 5, y - 5, 5); e.changed(); shipDesigner.fit(); });
  await page.waitForTimeout(300);
  const start = await n(0);
  await press('[data-tool="select"]');
  await drag([2, -6], [6, -2], 'box');
  await page.screenshot({ path: `${tag}-selected.png` });
  await press(sel('dup')); await drag([7, -3], [phone ? 1 : 0, -3]); // the copy starts beside it
  await page.screenshot({ path: `${tag}-copy.png` });
  assert.equal(await n(0), start, 'a floating copy is not on the ship yet');
  await press(sel('place')); assert.equal(await n(0), start + 10, 'placed');
  await press(sel('dup')); assert.equal(await n(0), start + 10); await press(sel('none')); // the next copy, given up
  assert.equal(await n(0), start + 10, 'cancel');
  await press(phone ? '#undo2' : '#undo'); assert.equal(await n(0), start, 'undone in one go');
  await drag([2, -6], [6, -2]); await press(sel('rot')); await page.screenshot({ path: `${tag}-turned.png` });
  await press(phone ? '#undo2' : '#undo'); assert.equal(await n(0), start, 'Undo gives a turn up');
  await press(sel('copy')); await press(sel('del')); assert.equal(await n(0), start - 10, 'deleted');
  await press(sel('paste')); await press('#save'); assert.ok(await n(0) > start - 10, 'Save puts a pasted piece down first');
  if (!phone) {
    const b3 = await n(0);
    await page.keyboard.press('Escape'); await page.keyboard.press('Control+a'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
    await page.keyboard.press('Control+z'); assert.equal(await n(0), b3);
  }
  await press('#mirror'); await press('#mirror-x'); await page.evaluate(() => shipDesigner.fit());
  await press('[data-tool="pencil"]'); await press('.blk[data-block="2"]');
  const b4 = await n(0); await drag([9, -2], [9, -2]); assert.equal(await n(0), b4 + 4, 'both mirrors: four blocks');
  if (!phone) { const [x, y] = await at(8, -3); await page.mouse.move(x, y); }
  await page.waitForTimeout(100); await page.screenshot({ path: `${tag}-mirrors.png` });
  assert.deepEqual(errs, []);
  console.log(`${phone ? 'phone' : 'computer'}: ok`);
  await ctx.close();
}
await br.close();
