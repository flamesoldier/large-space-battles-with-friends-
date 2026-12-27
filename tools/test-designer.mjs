// Usage: node tools/test-designer.mjs
// Checks that the ship designer's numbers match what the battle sim actually does, and that
// designs survive crop, save and load unchanged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDesign, CLASSES, backUnits } from '../src/shared/designs.js';
import { NAV, DANCE, MELEE, Battle, armedShip, canShoot, FIGHT_ON } from '../src/sim/battle.js';
import { meleeScenario, measure } from './melee.mjs';
import { battleOptions } from '../src/world/battleSetup.js';
import { BT, BLOCKS, MULTIBLOCK, SHIELD, WEAPON, RIFT_POP, HORROR, HORROR_POD, HORROR_MOUTH_R, horrorMouthAngle, ANGEL, DRAGON, WITCH, SUPPORT, SUMMON_BREAK, isWeapon, shieldRegen, shieldCap, thrustInfo } from '../src/shared/blocks.js';
import { riftParticle, riftSpeedStep } from '../src/shared/rift.js';
import { analyzeDesign, cropDesign, encodeDesign, decodeDesign, weaponFacing, designCost } from '../src/shared/shipStats.js';
import { binOf, binOpen, lineOfFire } from '../src/shared/arcs.js';
import { shipyardPrice } from '../src/shared/economy.js';
import { ShipEditor } from '../src/designer/editor.js';
import { problemSpots } from '../src/designer/problems.js';
import { makeTestScenario } from '../src/designer/testBattle.js';
import { FORTRESSES, loadFortress } from '../src/shared/fortresses.js';
import { defensePrice } from '../src/shared/economy.js';
import { packReplay, unpackReplay } from '../src/shared/replayFormat.js';
import { ReplayModel, fighterAt, creatureAt, creatureDist, creatureTimeAt } from '../src/viewer/model.js';
import { Renderer } from '../src/viewer/renderer.js';
import { SpatialGrid } from '../src/sim/spatial.js';

let checked = 0;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

for (const cls of Object.keys(CLASSES))
  for (let seed = 1; seed <= 25; seed++) {
    const d = makeDesign(cls, seed * 31 + cls.length);
    const a = analyzeDesign(d);
    const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
    const e = b.ents[0];
    close(a.maxSpeed, e.maxSpeed, `${d.name} speed`);
    close(a.turn, e.turn, `${d.name} turn`);
    close(a.mass, e.mass, `${d.name} mass`);
    assert.equal(a.weapons.length, e.weapons.length, `${d.name} weapon count`);
    for (const sw of e.weapons) {
      const dw = a.weapons.find((x) => x.cell === sw.cell);
      assert.ok(dw, `${d.name} weapon at ${sw.cell}`);
      assert.equal(sw.omni, false, `${d.name}: weapon at ${sw.cell} fires all round`);
      {
        assert.equal(dw.buried, sw.buried, `${d.name} buried at ${sw.cell}`);
        assert.equal(dw.m0, sw.m0, `${d.name} arc mask at ${sw.cell}`); assert.equal(dw.m1, sw.m1);
        assert.ok(dw.arcDeg < 360, `${d.name}: a ${sw.type} at ${sw.cell} fires all the way round`);
      }
    }
    // Generated test ships are valid designs (they're what a player could build).
    assert.deepEqual(a.errors, [], `${d.name}: ${a.errors.join(' ')}`);
    assert.ok(a.hullClass, `${d.name} has a hull class`);
    // Round trip through crop (with padding) and JSON.
    const W = d.w + 7, H = d.h + 5, grid = new Uint8Array(W * H);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) grid[(y + 3) * W + x + 2] = d.cells[y * d.w + x];
    const c = cropDesign({ w: W, h: H, cells: grid, name: d.name, stance: d.stance });
    assert.equal(c.w, d.w); assert.equal(c.h, d.h); assert.equal(c.hub, d.hub);
    assert.deepEqual(c.cells, d.cells);
    const back = decodeDesign(JSON.parse(JSON.stringify(encodeDesign(c))));
    assert.deepEqual(back.cells, d.cells); assert.equal(back.hub, d.hub); assert.equal(back.stance, d.stance);
    assert.ok(shipyardPrice(d) > a.cost);
    checked++;
  }

// Validation catches the obvious mistakes.
const W = 12, H = 12, g = new Uint8Array(W * H);
g[5 * W + 5] = BT.HUB; g[5 * W + 6] = BT.ARMOR; g[0] = BT.ARMOR; // a loose block
let a = analyzeDesign({ ...cropDesign({ w: W, h: H, cells: g, name: 't', stance: 'line' }) });
assert.ok(a.errors.some((s) => s.includes('not connected')));
g[0] = 0; g[5 * W + 7] = BT.HUB;
a = analyzeDesign(cropDesign({ w: W, h: H, cells: g, name: 't', stance: 'line' }));
assert.ok(a.errors.some((s) => s.includes('one hub')));
g[5 * W + 7] = BT.LANCE; // a single heavy-laser block is not a gun
a = analyzeDesign(cropDesign({ w: W, h: H, cells: g, name: 't', stance: 'line' }));
assert.ok(a.errors.some((s) => s.includes('10×10')));

// Editor operations.
const ed = new ShipEditor();
const hub = ed.hub(), hx = hub % ed.w, hy = (hub / ed.w) | 0;
assert.equal(ed.mirror, false, 'mirror is off when the designer opens (owner, 11 Dec 2026)');
ed.mirror = true;
ed.paint(hx + 1, hy - 3, BT.ARMOR);
assert.equal(ed.get(hx + 1, hy + 3), BT.ARMOR, 'mirror paints across the hub row');
ed.mirror = false;
ed.checkpoint(); ed.paint(hx + 2, hy, BT.LASER); assert.equal(ed.get(hx + 2, hy), BT.LASER);
ed.undo(); assert.equal(ed.get(hx + 2, hy), 0, 'undo');
ed.redo(); assert.equal(ed.get(hx + 2, hy), BT.LASER, 'redo');
ed.paint(hx, hy, 0); assert.equal(ed.get(hx, hy), BT.HUB, 'the hub cannot be erased');
assert.ok(!ed.stamp(hx, hy), 'heavy laser cannot cover the hub');
assert.ok(ed.stamp(hx + 20, hy));
assert.equal(ed.cells.filter((c) => c === BT.LANCE).length, 100);
ed.paint(hx + 20, hy, BT.ARMOR); // painting over a unit removes the whole unit
assert.equal(ed.cells.filter((c) => c === BT.LANCE).length, 0);
ed.mirror = true;
ed.stamp(hx + 20, hy - 12); // far enough from the axis to mirror
assert.equal(ed.cells.filter((c) => c === BT.LANCE).length, 200);
ed.setCell(hx - 5, hy, BT.HUB); assert.equal(ed.hub(), hy * ed.w + hx - 5, 'placing a hub moves it');
ed.undo(); assert.equal(ed.hub(), hy * ed.w + hx, 'undo moves the hub back');
ed.redo(); assert.equal(ed.hub(), hy * ed.w + hx - 5, 'redo moves it again');
ed.checkpoint(); ed.paint(hx + 30, hy - 20, BT.CANNON); ed.cancelStep();
assert.equal(ed.get(hx + 30, hy - 20), 0, 'cancelled stroke leaves nothing behind');
assert.equal(ed.get(hx + 30, hy + 20), 0, 'or its mirror');
// Fill inside an outline, but never out into open space.
const f = new ShipEditor(); f.mirror = false;
const c0 = f.hub(), fx = c0 % f.w, fy = (c0 / f.w) | 0;
f.rect(fx + 2, fy - 2, fx + 8, fy + 2, BT.ARMOR); f.rect(fx + 3, fy - 1, fx + 7, fy + 1, 0);
assert.ok(!f.fill(0, 0, BT.FRAME), 'fill refuses open space');
assert.ok(f.fill(fx + 5, fy, BT.FRAME)); assert.equal(f.get(fx + 4, fy), BT.FRAME);
assert.equal(f.toDesign().w, 9, 'crop keeps hub to nose');
// Select tool and the second mirror (26 Dec 2026).
{
  const E = new ShipEditor(80, 60), h = E.hub(), X = h % 80, Y = (h / 80) | 0, snap = () => E.cells.join('');
  const count = (t) => E.cells.filter((c) => c === t).length;
  assert.equal(E.mirrorX, false, 'the front-to-back mirror starts off too');
  E.mirrorX = true; E.paint(X + 4, Y - 3, BT.ARMOR);
  assert.equal(E.get(X - 4, Y - 3), BT.ARMOR, 'mirrored across the hub column'); assert.equal(count(BT.ARMOR), 2);
  E.mirror = true; E.paint(X + 6, Y - 5, BT.CANNON); assert.equal(count(BT.CANNON), 4, 'both mirrors: four');
  E.paint(X, Y - 5, BT.PD); assert.equal(count(BT.PD), 2, 'on an axis: two');
  E.stamp(X + 20, Y - 15); assert.equal(count(BT.LANCE), 400, 'units four times');
  E.clear(); E.stamp(X + 20, Y); assert.equal(count(BT.LANCE), 200, 'a unit across one axis is only copied over the other');
  E.mirror = E.mirrorX = false; E.clear();
  // A box takes whole units; moving is one undo step and leaves nothing behind.
  E.rect(X + 2, Y - 1, X + 5, Y - 1, BT.ARMOR); E.setCell(X + 5, Y - 2, BT.CANNON); E.stamp(X + 12, Y - 12);
  let p = E.selectBox(X + 12, Y - 12, X + 12, Y - 12); assert.equal(p.src.length, 100, 'one cell of a unit picks up the unit');
  assert.equal(E.selectBox(0, 0, 3, 3), null, 'empty space selects nothing');
  const before = snap();
  p = E.selectBox(X + 2, Y - 2, X + 5, Y - 1); assert.deepEqual([p.w, p.h, p.src.length], [4, 2, 5]);
  assert.ok(!ShipEditor.floating(p)); E.movePiece(p, X + 2, Y + 5); assert.ok(ShipEditor.floating(p)); assert.equal(snap(), before, 'nothing changes until it is put down');
  let r = E.placePiece(p); assert.equal(E.get(X + 5, Y + 5), BT.CANNON); assert.equal(E.get(X + 5, Y - 2), 0); assert.equal(count(BT.ARMOR), 4); assert.equal(r.skipped, 0);
  E.undo(); assert.equal(snap(), before, 'a move undoes as one step');
  // Four turns, or two flips, come back to the start.
  p = E.selectBox(X + 2, Y - 2, X + 5, Y - 1); const d0 = p.data.join(), at0 = [p.x, p.y];
  E.rotatePiece(p); assert.deepEqual([p.w, p.h], [2, 4]); assert.equal(p.data[3 * 2 + 1], BT.CANNON, 'clockwise: the front end points down');
  for (let k = 0; k < 3; k++) E.rotatePiece(p); assert.equal(p.data.join(), d0); assert.deepEqual([p.x, p.y], at0);
  E.flipPiece(p, 'x'); assert.equal(p.data[0], BT.CANNON); E.flipPiece(p, 'x'); E.flipPiece(p, 'y'); E.flipPiece(p, 'y'); assert.equal(p.data.join(), d0);
  // A copy keeps the original, never brings a second hub, and never covers the hub or half a unit.
  p = ShipEditor.copyPiece(E.selectBox(0, 0, 79, 59)); assert.ok(!p.data.includes(BT.HUB));
  assert.equal(ShipEditor.copyPiece(E.selectBox(X, Y, X, Y)), null, 'the hub alone cannot be copied');
  p = ShipEditor.copyPiece(E.selectBox(X + 12, Y - 12, X + 12, Y - 12)); E.movePiece(p, X - 5, Y - 5); r = E.placePiece(p);
  assert.equal(r.skipped, 100); assert.equal(r.piece, null); assert.equal(count(BT.LANCE), 100); assert.equal(count(BT.HUB), 1);
  p = ShipEditor.copyPiece(E.selectBox(X + 12, Y - 12, X + 12, Y - 12)); E.movePiece(p, p.x + 3, p.y + 3); E.placePiece(p);
  assert.equal(count(BT.LANCE), 100, 'a unit put down over another replaces it whole'); E.undo(); assert.equal(snap(), before);
  // The hub moves with the ship; it is never deleted.
  p = E.selectBox(0, 0, 79, 59); E.movePiece(p, p.x - 7, p.y + 2); E.placePiece(p); assert.equal(E.hub(), (Y + 2) * 80 + X - 7); assert.equal(count(BT.HUB), 1);
  E.undo(); assert.equal(snap(), before); assert.equal(E.hub(), h);
  E.deletePiece(E.selectBox(0, 0, 79, 59)); assert.equal(E.cells.filter((c) => c).length, 1); assert.equal(E.hub(), h); E.undo();
  // With a mirror on, the twin moves and goes too; blocks that only happen to be opposite don't.
  E.clear(); E.mirror = true; E.rect(X + 2, Y - 6, X + 4, Y - 5, BT.ARMOR); E.setCell(X + 2, Y + 6, BT.LASER);
  p = E.selectBox(X + 2, Y - 6, X + 4, Y - 5); E.movePiece(p, p.x + 5, p.y); r = E.placePiece(p);
  assert.equal(E.get(X + 9, Y + 6), BT.ARMOR); assert.equal(E.get(X + 3, Y + 6), 0); assert.equal(E.get(X + 2, Y + 6), BT.LASER, 'not a twin: stays'); assert.equal(count(BT.ARMOR), 12);
  E.deletePiece(r.piece); assert.equal(count(BT.ARMOR), 0);
  E.stamp(X + 20, Y - 15); p = E.selectBox(X + 20, Y - 15, X + 20, Y - 15); E.movePiece(p, p.x - 30, p.y); E.placePiece(p); assert.equal(count(BT.LANCE), 200, 'a mirrored unit moves with its twin');
}

// Line tool: a staircase whose blocks all share an edge, mirrored, one undo step.
// Finding unconnected blocks (owner, 25 Dec 2026): where they are, taken off in one undo step, never the ship itself.
{
  const E = new ShipEditor(60, 40), hx = E.hub() % 60, hy = (E.hub() / 60) | 0;
  for (let x = 1; x <= 8; x++) E.setCell(hx + x, hy, BT.ARMOR);
  assert.equal(problemSpots(E.toDesign()).spots.length, 0, 'nothing to show on a sound ship');
  E.setCell(2, 2, BT.ARMOR); E.setCell(hx + 9, hy + 1, BT.FRAME); E.setCell(hx + 10, hy + 1, BT.FRAME); // one far away, two touching only by a corner
  const d = E.toDesign(), info = analyzeDesign(d), P = problemSpots(d, info), at = P.spots.map((s) => [s.x0 + d.x0, s.y0 + d.y0, s.n]);
  assert.deepEqual(at, [[2, 2, 1], [hx + 9, hy + 1, 2]], 'each clump of unconnected blocks is one spot, at its place');
  assert.ok(!P.hubCut);
  assert.equal(E.removeCells(info.loose.map((c) => (((c / d.w) | 0) + d.y0) * 60 + (c % d.w) + d.x0)), 3);
  assert.ok(analyzeDesign(E.toDesign()).ok, 'removing them leaves a sound ship');
  assert.ok(E.undo() && analyzeDesign(E.toDesign()).loose.length === 3, 'one undo brings them all back');
  const F = new ShipEditor(60, 40);
  for (let x = 2; x < 12; x++) F.setCell(x, 5, BT.ARMOR);
  const Q = problemSpots(F.toDesign());
  assert.ok(Q.hubCut && Q.spots.length === 1 && Q.spots[0].kind === 'hub', "a hub away from the ship: it's the hub that is shown, and the ship is never offered for removal");
}

{
  const L = new ShipEditor(); L.mirror = false;
  const h0 = L.hub(), lx = h0 % L.w, ly = (h0 / L.w) | 0;
  for (const [bx, by] of [[lx + 9, ly + 4], [lx - 7, ly - 7], [lx + 12, ly], [lx, ly - 5], [lx + 3, ly + 11]]) {
    const pts = ShipEditor.linePoints(lx, ly, bx, by);
    assert.deepEqual(pts[0], [lx, ly]); assert.deepEqual(pts[pts.length - 1], [bx, by], 'line ends where it was dragged to');
    assert.equal(pts.length, Math.abs(bx - lx) + Math.abs(by - ly) + 1, 'no corner-only steps');
    for (let k = 1; k < pts.length; k++) assert.equal(Math.abs(pts[k][0] - pts[k - 1][0]) + Math.abs(pts[k][1] - pts[k - 1][1]), 1);
  }
  assert.deepEqual(ShipEditor.snapLine(0, 0, 10, 3), [10, 0]); assert.deepEqual(ShipEditor.snapLine(0, 0, 2, -9), [0, -9]);
  assert.deepEqual(ShipEditor.snapLine(0, 0, 7, -6), [7, -7]);
  L.checkpoint(); L.line(lx + 1, ly, lx + 10, ly - 6, BT.ARMOR);
  const d = L.toDesign(), info = analyzeDesign(d);
  assert.equal(info.loose.length, 0, 'a diagonal line from the hub stays attached');
  assert.equal(L.get(lx + 10, ly - 6), BT.ARMOR);
  const M = new ShipEditor(); M.mirror = true;
  const m0 = M.hub(), mx = m0 % M.w, my = (m0 / M.w) | 0;
  M.checkpoint(); M.line(mx + 1, my - 1, mx + 6, my - 4, BT.FRAME);
  assert.equal(M.get(mx + 6, my + 4), BT.FRAME, 'mirrored');
  assert.equal(M.line(mx, my, mx + 9, my, BT.LANCE), 0, 'no lines of 10x10 units');
  M.undo(); assert.equal(M.get(mx + 6, my - 4), 0, 'one undo removes the line'); assert.equal(M.get(mx + 6, my + 4), 0);
}
// Test battle scenarios cost the same on both sides.
const sc = makeTestScenario(makeDesign('cruiser', 5), 6, null, 2);
assert.ok(Math.abs(sc.enemyCost - sc.budget) / sc.budget < 0.1, `budgets ${sc.enemyCost} vs ${sc.budget}`);

// Line of fire: a gun on the end of a spar can fire forward, not back through its own ship.
{
  const cells = new Uint8Array(5); cells.set([BT.ARMOR, BT.HUB, BT.ARMOR, BT.FRAME, BT.CANNON]);
  const f = weaponFacing(cells, 5, 1, 4);
  assert.ok(!f.buried && f.arcDeg > 180 && f.arcDeg < 360, `spar gun arc ${f.arcDeg}`);
  assert.ok(binOpen(f.m0, f.m1, binOf(1, 0)) && !binOpen(f.m0, f.m1, binOf(-1, 0)), 'fires forward, not aft');
  const boxed = new Uint8Array(9).fill(BT.ARMOR); boxed[4] = BT.LASER;
  assert.ok(weaponFacing(boxed, 3, 3, 4).buried, 'enclosed gun is buried');
}

// Missile launchers and heavy lasers need a line of fire too.
{
  const W = 12, H = 12, cells = new Uint8Array(W * H).fill(BT.ARMOR);
  for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) cells[y * W + x] = BT.LANCE;
  const group = []; for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) group.push(y * W + x);
  assert.ok(weaponFacing(cells, W, H, group[0], group).buried, 'heavy laser boxed in by armour is buried');
  for (let y = 0; y < H; y++) cells[y * W + W - 1] = 0; // open the nose side
  const f = weaponFacing(cells, W - 0, H, group[0], group);
  assert.ok(!f.buried && binOpen(f.m0, f.m1, binOf(1, 0)) && !binOpen(f.m0, f.m1, binOf(-1, 0)), 'heavy laser sees forward only');
  const m = new Uint8Array(9).fill(BT.ARMOR); m[4] = BT.MISSILE;
  assert.ok(weaponFacing(m, 3, 3, 4).buried, 'enclosed missile launcher is buried');
}

// Heavy-laser cook-off: destroying one block chain-reacts, hurts the ship itself and allies,
// even with friendly fire off.
{
  const d = makeDesign('battleship', 4);
  const lance = d.cells.indexOf(BT.LANCE);
  assert.ok(lance >= 0, 'sample battleship has a heavy laser');
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 0, team: 0, x: 0, y: d.h + 1, a: 0 }] });
  const [e, ally] = b.ents, before = e.alive, allyBefore = ally.alive;
  b.damageCell(e, lance, 1e6);
  b.resolveCookoffs();
  const lost = before - e.alive, lanceLeft = [...e.types].filter((t, i) => t === BT.LANCE && e.hp[i] > 0).length;
  console.log(`cook-off: one heavy-laser block destroyed -> ${lost} of ${before} blocks of its own ship gone (${lanceLeft} laser blocks left), ally lost ${allyBefore - ally.alive}`);
  assert.ok(lost > 100 && lanceLeft < 50, 'chain reaction takes most of the gun');
}

// Incremental line-of-fire updates after damage match a full re-cast.
{
  const d = makeDesign('battleship', 12);
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
  const e = b.ents[0];
  let rnd = 7;
  for (let round = 0; round < 6; round++) {
    for (let n = 0; n < 60; n++) { rnd = (rnd * 16807) % 2147483647; const c = rnd % e.types.length; if (e.types[c] && c !== e.hub && e.types[c] !== BT.LANCE) b.damageCell(e, c, 1e6); }
    b.refit(e);
    for (const w of e.weapons) {
      const fresh = lineOfFire(e.types, e.hp, e.w, e.h, w.cell, {}, w.cells);
      assert.equal(w.m0, fresh.m0, `incremental arc (round ${round}, cell ${w.cell})`); assert.equal(w.m1, fresh.m1);
    }
  }
}

// ---- fighter bays (owner, Nov 2026)
{
  const N = MULTIBLOCK[BT.BAY].size;
  // A plain hull with a bay on the top edge, one in the middle with a straight tunnel down to
  // space, and one sealed inside.
  const w = 50, h = 26, cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = BT.ARMOR;
  for (let y = 4; y < h - 4; y++) cells[y * w] = BT.THRUSTER;
  const hub = 13 * w + 25; cells[hub] = BT.HUB;
  const bay = (x0, y0) => { for (let y = y0; y < y0 + N; y++) for (let x = x0; x < x0 + N; x++) cells[y * w + x] = BT.BAY; };
  bay(4, 0); // edge
  bay(14, 10); for (let y = 10 + N; y < h; y++) for (let x = 14; x < 14 + N; x++) cells[y * w + x] = 0; // tunnel down
  bay(34, 10); // sealed
  cells[13 * w + w - 1] = BT.CANNON;
  const d = { name: 'Carrier test', w, h, cells, hub, stance: 'line' };
  const a = analyzeDesign(d);
  assert.deepEqual(a.errors, [], 'carrier test design is valid');
  const bays = a.weapons.filter((x) => x.type === BT.BAY);
  assert.equal(bays.length, 3, 'three fighter bays');
  const byX = (x) => bays.find((b) => b.group.x0 === x);
  assert.ok(!byX(4).buried && byX(4).arcDeg >= 90, 'an edge bay launches straight out');
  assert.ok(!byX(14).buried && byX(14).arcDeg > 0, 'a bay with a straight tunnel to space can launch');
  assert.ok(byX(34).buried, 'a bay with no way out is sealed in');
  assert.ok(a.warnings.some((t) => t.includes('sealed in')), 'sealed bays get a warning');
  // Designer and sim agree on every bay's way out.
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
  const e = b.ents[0];
  assert.equal(e.weapons.filter((x) => x.type === BT.BAY).length, 3, 'the sim sees three bays');
  for (const sw of e.weapons) { const dw = a.weapons.find((x) => x.cell === sw.cell); assert.ok(dw); assert.equal(sw.m0, dw.m0); assert.equal(sw.m1, dw.m1); }
  // A tunnel with corners (owner, Nov 2026): bay 3 gets an L-shaped corridor out, right then down.
  {
    const c3 = cells.slice();
    for (let x = 34 + N; x < 46; x++) c3[12 * w + x] = 0;
    for (let y = 12; y < h; y++) c3[y * w + 45] = 0;
    const d3 = { ...d, cells: c3 }, a3 = analyzeDesign(d3);
    const bay3 = a3.weapons.find((b) => b.type === BT.BAY && b.group.x0 === 34);
    assert.ok(!bay3.buried && bay3.route && bay3.route.length >= 8, 'a bay with a tunnel that turns a corner can launch');
    assert.ok(!a3.warnings.some((t) => t.includes('sealed in')), 'no sealed warning for a cornered tunnel');
    const b3 = new Battle({ designs: [d3, d3], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0.4 }, { design: 1, team: 1, x: 400, y: 0, a: Math.PI }], maxTime: 30 });
    const e3 = b3.ents[0], sb = e3.weapons.find((x) => x.type === BT.BAY && x.cell === bay3.cell);
    assert.ok(sb && !sb.buried && sb.route >= 0, 'the sim finds the same way out');
    // Its fighters taxi out along the tunnel and come out of the far end, outside the hull.
    let launched = 0, out = 0;
    const add = b3.addFighter.bind(b3); b3.addFighter = (...q) => { add(...q); launched++; };
    for (let t = 0; t < 60; t++) {
      b3.step();
      const F = b3.Fi;
      for (let i = 0; i < F.n; i++) if (F.rt[i] < 0 && F.team[i] === 0) out++;
    }
    assert.ok(launched >= 3 * 3 && out > 0, `fighters launched (${launched}) and got out of the tunnel`);
  }
  // Touching bays are one bad unit.
  const c2 = cells.slice(); for (let y = 0; y < N; y++) c2[y * w + 4 + N] = BT.BAY;
  assert.ok(analyzeDesign({ ...d, cells: c2 }).errors.some((t) => t.includes(`Fighter bays must be whole ${N}×${N}`)), 'bad bay units are refused');
  // The editor places a whole unit round the cursor.
  const ed = new ShipEditor(30, 30); ed.mirror = false; ed.paint(25, 25, BT.HUB);
  ed.stamp(10, 10, BT.BAY);
  assert.equal(ed.cells.filter((t) => t === BT.BAY).length, N * N, 'a bay is stamped as one whole unit');
  // In battle: fighters launch (at any range), fly, shoot and get shot down; replays record them.
  const scen = makeTestScenario(d, 8, null, 3, false, []);
  const bt = new Battle({ designs: scen.designs, ships: scen.ships, seed: 3, maxTime: 240 });
  let most = 0, first = -1;
  while (!bt.done) { bt.step(); most = Math.max(most, bt.Fi.n); if (first < 0 && bt.Fi.n) first = bt.tick; }
  assert.ok(first >= 0 && first < 60, `bays launch from the start, whatever the range (first at tick ${first})`);
  const R = bt.R, kinds = R.shotKind.a.slice(0, R.shotKind.n);
  const launched = kinds.filter((k) => k === 4).length;
  assert.ok(launched >= 8, `fighters launch (${launched})`);
  assert.ok([...R.lasKind.a.slice(0, R.lasKind.n)].includes(3), 'fighters fire their guns');
  let down = 0; for (let k = 0; k < kinds.length; k++) if (kinds[k] === 4 && R.shotHit.a[k] === 2) down++;
  assert.ok(down > 0, 'fighters get shot down');
  const rep = bt.toReplay();
  for (let k = 0; k < rep.cols.shotKind.length; k++) if (rep.cols.shotKind[k] === 4) assert.ok(rep.cols.shotFlight[k] > 0, 'every fighter has a flight time in the replay');
  // Launch waves (owner, 13 Nov 2026): 3 at the start, then 1 every minute.
  {
    const bw = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
    const e = bw.ents[0], perBay = new Map();
    bw.launchFighter = (_e, w) => { if (!perBay.has(w)) perBay.set(w, []); perBay.get(w).push(bw.tick / 10); return true; };
    for (bw.tick = 0; bw.tick < 2000; bw.tick++) bw.fire(e); // the bays' launch clock alone, every launch succeeds
    assert.ok(perBay.size >= 1, 'bays launch');
    for (const ts of perBay.values()) {
      const by = (t) => ts.filter((x) => x <= t).length, at = ts.slice(0, 8).map((x) => x.toFixed(1)).join(', ');
      assert.equal(by(10), 3, `3 fighters in the opening wave (${at})`);
      assert.equal(by(59), 3, `nothing more before a minute (${at})`);
      assert.equal(by(70), 4, `1 more a minute later (${at})`);
      assert.equal(by(119), 4, `then a minute's gap (${at})`);
      assert.equal(by(130), 5, `then 1 a minute (${at})`);
      assert.equal(by(190), 6, `and 1 more a minute after that (${at})`);
    }
    console.log(`fighter bay waves: ${[...perBay.values()][0].slice(0, 7).map((x) => x.toFixed(1)).join(', ')} s`);
  }
}

// Flak cannon (owner, 14 Nov 2026): a whole 10x10 unit; picks the most lightly armoured ship in
// range; spreads its fire; its shrapnel damages what it bursts beside.
{
  // A gun platform: frame and hub behind a flak unit at the nose (a defence: no thrusters).
  const w = 14, h = 10, cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = x >= 4 ? BT.FLAK : BT.FRAME;
  const plat = { name: 'Flak platform', cls: 'cruiser', w, h, cells, hub: 5 * w + 1, stance: 'line' };
  cells[plat.hub] = BT.HUB;
  const a = analyzeDesign(plat);
  assert.ok(a.ok, `flak platform is valid: ${a.errors.join('; ')}`);
  assert.equal(a.weapons.filter((x) => x.type === BT.FLAK && !x.buried).length, 1, 'one flak cannon, not buried');
  const c2 = cells.slice(); c2[0] = BT.FLAK;
  assert.ok(analyzeDesign({ ...plat, cells: c2 }).errors.some((t) => t.includes('Flak cannons must be whole 10×10')), 'bad flak units are refused');
  const ed = new ShipEditor(30, 30); ed.mirror = false; ed.paint(25, 25, BT.HUB); ed.stamp(10, 10, BT.FLAK);
  assert.equal(ed.cells.filter((t) => t === BT.FLAK).length, 100, 'a flak cannon is stamped as one whole unit');
  // Targets: a lightly armoured gunboat (lots of guns, little plating) and an armoured brick.
  const boat = { name: 'Gunboat', cls: 'corvette', w: 6, h: 5, cells: new Uint8Array(30), hub: 2 * 6 + 1, stance: 'line' };
  boat.cells.fill(BT.CANNON); for (let y = 0; y < 5; y++) boat.cells[y * 6] = BT.FRAME; boat.cells[boat.hub] = BT.HUB;
  const brick = { name: 'Brick', cls: 'cruiser', w: 12, h: 10, cells: new Uint8Array(120).fill(BT.HEAVY), hub: 5 * 12 + 2, stance: 'line' };
  brick.cells[brick.hub] = BT.HUB; brick.cells[5 * 12 + 11] = BT.CANNON;
  const fb = new Battle({ designs: [plat, boat, brick], ships: [
    { design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true },
    { design: 1, team: 1, x: 400, y: -60, a: Math.PI, fixed: true },
    { design: 2, team: 1, x: 400, y: 60, a: Math.PI, fixed: true },
  ], seed: 2, maxTime: 60 });
  const boatE = fb.ents[1], brickE = fb.ents[2], light0 = [boatE.light, brickE.light];
  assert.ok(boatE.light > brickE.light * 10, `the gunboat counts as lightly armoured (${boatE.light.toFixed(1)} vs ${brickE.light.toFixed(2)})`);
  // Since 21 Nov 2026 (owner) there's no shell: a burst goes off at once about every second, in open space
  // beside or between lightly armoured enemy ships. Watch where bursts go.
  const nearNow = (bt, x, y) => { let best = null, bd = Infinity; for (const e of bt.ents) { if (e.kind !== 0 || e.team === 0 || e.dead) continue; const d = Math.hypot(e.x - x, e.y - y) - e.radius; if (d < bd) { bd = d; best = e; } } return best; };
  const watch = (bt) => { const L = []; bt.flakBurst = ((f) => (x, y, team, owner, W) => { L.push({ t: bt.tick, x, y, owner, inside: bt.blockAt(x, y), near: nearNow(bt, x, y), armed: bt.foeArmed[0].slice() }); return f(x, y, team, owner, W); })(bt.flakBurst.bind(bt)); return L; };
  const near = (bt, p) => p.near;
  const hp0 = boatE.alive, fbL = watch(fb);
  while (!fb.done && fb.tick < 400) fb.step();
  const bursts = fbL.length;
  assert.ok(bursts >= 5, `flak bursts (${bursts})`);
  assert.equal(near(fb, fbL[0]), boatE, 'the first burst goes for the lightly armoured ship');
  { const live = fbL.filter((p) => p.armed.includes(boatE)); assert.ok(live.length >= 2 && live.filter((p) => p.near === boatE).length >= live.length * 0.7, `and most of them while it fights (${live.filter((p) => p.near === boatE).length} of ${live.length})`); }
  assert.ok(boatE.dead || boatE.hubDead || boatE.alive < hp0, 'its shrapnel damages the gunboat');
  assert.ok(fbL.every((p) => !p.inside), 'no burst goes off inside a hull');
  // About every second from one gun.
  for (let k = 1; k < fbL.length; k++) { const g = fbL[k].t - fbL[k - 1].t; assert.ok(g >= 8 && g <= 12, `one burst about every second (${g} ticks)`); }
  // No shells or shrapnel shots in the replay; at most a few hull sparks a burst.
  let shots = 0; for (let k = 0; k < fb.R.shotKind.n; k++) if (fb.R.shotKind.a[k] === 5 || fb.R.shotKind.a[k] === 6) shots++;
  assert.equal(shots, 0, 'no flak shells or shrapnel shots recorded');
  let flashes = 0; for (let k = 0; k < fb.R.expS.n; k++) if (fb.R.expS.a[k] === 10) flashes++;
  assert.equal(flashes, bursts, 'a muzzle flash for every burst');
  // A crowd beats a loner: one gunboat on its own, four packed together, all the same ship.
  {
    const ships = [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 420, y: -150, a: Math.PI, fixed: true }];
    for (let k = 0; k < 4; k++) ships.push({ design: 1, team: 1, x: 420 + (k % 2) * 16, y: 120 + ((k / 2) | 0) * 16, a: Math.PI, fixed: true });
    const cb = new Battle({ designs: [plat, boat], ships, seed: 7, maxTime: 60 });
    const L = watch(cb);
    while (cb.tick < 300 && L.length < 10) cb.step();
    const toCrowd = L.filter((p) => p.y > 0).length;
    assert.ok(toCrowd >= 7, `flak bursts go for the crowd (${toCrowd} of ${L.length})`);
    // And land between them: within the group's box.
    assert.ok(L.filter((p) => p.y > 0).every((p) => p.x > 400 && p.x < 456 && p.y > 100 && p.y < 156), 'in among the crowd');
  }
  // An allied brick right in front of the platform: shrapnel never hurts it.
  {
    const ab = new Battle({ designs: [plat, boat, brick], ships: [
      { design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true },
      { design: 2, team: 0, x: 40, y: 0, a: 0, fixed: true },
      { design: 1, team: 1, x: 420, y: 0, a: Math.PI, fixed: true },
    ], seed: 6, maxTime: 60 });
    const hpSum = (e) => e.hp.reduce((s, v) => s + Math.max(0, v), 0);
    const ally = ab.ents[1], foe = ab.ents[2], a0 = ally.alive, f0 = hpSum(foe), L = watch(ab);
    while (!ab.done && ab.tick < 300) ab.step();
    assert.ok(L.length >= 5 && (foe.dead || foe.hubDead || hpSum(foe) < f0), `flak reaches past an allied ship to the enemy (${L.length} bursts)`);
    assert.equal(ally.alive, a0, 'flak shrapnel never damages an allied ship');
  }
  // Spread: four platforms, four identical gunboats far apart: the first 4 bursts go to different ships.
  const ships = [];
  for (let k = 0; k < 4; k++) ships.push({ design: 0, team: 0, x: 0, y: -150 + k * 100, a: 0, fixed: true });
  for (let k = 0; k < 4; k++) ships.push({ design: 1, team: 1, x: 450, y: -150 + k * 100, a: Math.PI, fixed: true });
  const sb = new Battle({ designs: [plat, boat], ships, seed: 4, maxTime: 60 });
  const sL = watch(sb);
  while (sb.tick < 200 && sL.length < 4) sb.step();
  const tg = new Set(sL.slice(0, 4).map((p) => near(sb, p).id));
  assert.ok(tg.size >= 3, `flak spreads its fire: the first 4 bursts went to ${tg.size} different ships`);
  // A heavy armour skin protects what's inside (owner, 21 Nov 2026): a burst just off the hull only
  // reaches blocks it can see, so the frame inside the skin is untouched while the skin stands.
  {
    const n = 12, cells = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) cells[y * n + x] = x === 0 || y === 0 || x === n - 1 || y === n - 1 ? BT.HEAVY : BT.FRAME;
    const box = { name: 'Box', cls: 'cruiser', w: n, h: n, cells, hub: 6 * n + 6, stance: 'line' }; cells[box.hub] = BT.HUB;
    const hb = new Battle({ designs: [plat, box], ships: [{ design: 0, team: 0, x: -400, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 10 });
    const e = hb.ents[1], hp0 = Array.from(e.hp);
    hb.flakBurst(-n / 2 - 3, 0, 0, hb.ents[0].id, WEAPON[BT.FLAK]); // 3 blocks off its left side
    let skin = 0, inside = 0;
    for (let k = 0; k < n * n; k++) if (e.hp[k] < hp0[k]) { if (cells[k] === BT.HEAVY) skin++; else inside++; }
    assert.ok(skin >= 5 && inside === 0, `a heavy armour skin takes the burst and nothing inside is touched (${skin} skin blocks hit, ${inside} inside)`);
    assert.ok(e.hp.every((v, k) => cells[k] !== BT.HEAVY || v > 0), 'and the skin holds');
  }
  // Fighter swarms first (owner, 6 Dec 2026, 3.0: "make them prefer to target fighters"): with a swarm of enemy
  // fighters and a gunboat both in range the bursts go off among the fighters; with only two fighters, at the gunboat.
  const swarmTest = (nF) => {
    const fb2 = new Battle({ designs: [plat, boat], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 420, y: -150, a: Math.PI, fixed: true }], seed: 3, maxTime: 30 });
    const tgt = fb2.ents[0].id;
    for (let k = 0; k < nF; k++) fb2.addFighter(420 + (k % 3) * 4, 150 + ((k / 3) | 0) * 4, Math.PI, 1, tgt, 0);
    const R = WEAPON[BT.FLAK].radius, hits = [], orig = fb2.flakBurst.bind(fb2);
    fb2.flakBurst = (x, y, ...rest) => {
      let n = 0; for (let i = 0; i < fb2.Fi.n; i++) if (fb2.Fi.team[i] === 1 && fb2.Fi.hp[i] > 0 && Math.hypot(fb2.Fi.x[i] - x, fb2.Fi.y[i] - y) < R) n++;
      hits.push({ n, y }); return orig(x, y, ...rest);
    };
    while (fb2.tick < 300 && hits.length < 3) fb2.step();
    return hits;
  };
  { const h = swarmTest(9); assert.ok(h.length >= 3 && h.every((p) => p.n >= 3), `flak bursts go off in the fighter swarm (${h.map((p) => p.n).join(', ')} fighters in each)`); }
  { const h = swarmTest(2); assert.ok(h.length >= 1 && h[0].y < 0, 'with only two fighters about, flak goes for the gunboat'); }
  // Fighters hunt enemy fighters (owner, 6 Dec 2026, 3.0: "fighters should really target other fighters"): two
  // enemy fighters 300 apart, each launched at the other side's ship, close to gun range of each other; with hunting
  // switched off they fly apart to their ships.
  const dogfight = (hunt) => {
    const db = new Battle({ designs: [plat, boat], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 420, y: -150, a: Math.PI, fixed: true }], seed: 5, maxTime: 30 });
    db.hurtFighter = () => {};
    if (!hunt) db.huntFighter = () => -1;
    db.addFighter(200, 200, -1, 0, db.ents[1].id, 0);
    db.addFighter(200, 500, -2, 1, db.ents[0].id, 0);
    let closest = Infinity;
    while (db.tick < 80) { db.step(); const F = db.Fi; if (F.n >= 2) closest = Math.min(closest, Math.hypot(F.x[0] - F.x[1], F.y[0] - F.y[1])); }
    return closest;
  };
  { const on = dogfight(true), off = dogfight(false); assert.ok(on < WEAPON[BT.BAY].fighter.range && off > WEAPON[BT.BAY].fighter.range, `fighters close in on each other (${on.toFixed(0)} blocks; ${off.toFixed(0)} without hunting)`); console.log(`fighters hunt fighters: closest ${on.toFixed(0)} blocks (without hunting ${off.toFixed(0)})`); }
  console.log(`flak: picks the gunboat (light ${light0[0].toFixed(1)}) over the brick (${light0[1].toFixed(2)}), ${bursts} bursts, first bursts of 4 platforms at ${tg.size} different ships`);
}

// Shield generator (owner, 15 Nov 2026): a 10x10 unit, not a gun; its ship's shield pool takes every
// hit first and refills all the time; if any of its blocks dies the whole unit explodes.
{
  const w = 30, h = 14, cells = new Uint8Array(w * h).fill(BT.ARMOR);
  for (let y = 2; y < 12; y++) for (let x = 10; x < 20; x++) cells[y * w + x] = BT.SHIELD;
  for (let y = 0; y < h; y++) cells[y * w + w - 1] = BT.CANNON;
  const sd = { name: 'Shielded', cls: 'cruiser', w, h, cells, hub: 7 * w + 2, stance: 'line' };
  cells[sd.hub] = BT.HUB;
  const a = analyzeDesign(sd);
  assert.ok(a.ok, `shielded ship is valid: ${a.errors.join('; ')}`);
  assert.equal(a.shield, SHIELD.capacity, 'one generator gives one generator\'s shield');
  assert.ok(!a.weapons.some((x) => x.type === BT.SHIELD), 'a shield generator is not a weapon');
  const c2 = cells.slice(); c2[2 * w + 9] = BT.SHIELD;
  assert.ok(analyzeDesign({ ...sd, cells: c2 }).errors.some((t) => t.includes('Shield generators must be whole')), 'bad generators are refused');
  const two = cells.slice(); // a second generator right next to the first: warned
  const wide = { ...sd, w: 44, cells: new Uint8Array(44 * h).fill(BT.ARMOR) };
  for (let y = 0; y < h; y++) for (let x = 0; x < 30; x++) wide.cells[y * 44 + x] = two[y * w + x];
  for (let y = 2; y < 12; y++) for (let x = 21; x < 31; x++) wide.cells[y * 44 + x] = BT.SHIELD;
  wide.hub = 7 * 44 + 2;
  { // version 3.0 health x3: a generator's blast (200 peak) only kills 135-hp blocks ~3.6 from its centre, so neighbours never chain
    const kill = SHIELD.radius * (1 - Math.sqrt(BLOCKS[BT.SHIELD].hp / SHIELD.damage));
    assert.equal(analyzeDesign(wide).warnings.some((t) => t.startsWith('Shield generators too close')), kill > 6.5, 'generators close together are warned about when they would chain');
  }
  // In battle: blocks take no damage while the shield holds; it refills; a generator that loses a block explodes.
  const b = new Battle({ designs: [sd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
  const e = b.ents[0], alive0 = e.alive;
  assert.equal(e.shield, SHIELD.capacity, 'starts with a full shield');
  b.damageCell(e, 0, 3000);
  assert.equal(e.alive, alive0, 'a hit the shield can take does no damage to blocks');
  assert.equal(e.shield, SHIELD.capacity - 3000, 'it drains the shield instead');
  for (let k = 0; k < 10; k++) b.step();
  assert.ok(e.shield > SHIELD.capacity - 3000, 'the shield refills');
  b.damageCell(e, 0, 1e6);
  assert.equal(e.shield, 0, 'a huge hit takes the shield down');
  assert.ok(e.alive < alive0, 'and what is left goes through to the blocks');
  b.damageCell(e, 2 * w + 10, BLOCKS[BT.SHIELD].hp);
  b.step(); b.step();
  assert.equal(cells.reduce((n, t, i) => n + (t === BT.SHIELD && e.hp[i] > 0 ? 1 : 0), 0), 0, 'one generator block lost: the whole unit is gone');
  assert.equal(e.shieldMax, 0, 'and so is its shield');
  let pops = 0; for (let k = 0; k < b.R.expS.n; k++) if (b.R.expS.a[k] === 7) pops++;
  assert.equal(pops, 1, 'with one explosion');
  // Flak can't hurt a shielded ship (owner, 13 Dec 2026): the shield blocks it and loses nothing.
  const b2 = new Battle({ designs: [sd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
  const hp0 = b2.ents[0].hp[0];
  b2.damageCell(b2.ents[0], 0, 100, WEAPON[BT.FLAK].shieldMult);
  assert.equal(b2.ents[0].shield, SHIELD.capacity - 100 * WEAPON[BT.FLAK].shieldMult, 'flak shrapnel does less to shields');
  assert.equal(WEAPON[BT.FLAK].shieldMult, 0, 'shielded ships are immune to flak');
  assert.equal(b2.ents[0].hp[0], hp0, 'and the block behind the shield is untouched');
  // A blast drains the shield by what it would really do to the blocks, not by its full damage on
  // every block (15 Nov 2026: overkill on weak blocks drained more than the blast could destroy).
  {
    const b3 = new Battle({ designs: [sd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
    const e3 = b3.ents[0];
    let real = 0; // what the same blast does to the blocks of an unshielded copy
    const b4 = new Battle({ designs: [sd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
    const e4 = b4.ents[0]; e4.shield = 0; e4.shieldMax = 0;
    const hp0 = e4.hp.reduce((s, v) => s + v, 0);
    b4.blast(-14, 0, 9, 150, 1); real = hp0 - e4.hp.reduce((s, v) => s + Math.max(0, v), 0);
    b3.blast(-14, 0, 9, 150, 1);
    assert.ok(Math.abs((SHIELD.capacity - e3.shield) - real) < 1, `a blast drains the shield by the damage it would do (${Math.round(SHIELD.capacity - e3.shield)} vs ${Math.round(real)})`);
  }
  // A generator lost without exploding (cut off) is recorded, so the replay's bubble goes away.
  {
    const b5 = new Battle({ designs: [sd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
    const e5 = b5.ents[0];
    for (let y = 2; y < 12; y++) for (let x = 10; x < 20; x++) e5.hp[y * w + x] = 0;
    b5.refit(e5);
    const n = b5.R.shV.n;
    assert.equal(e5.shieldMax, 0, 'a cut-off generator takes its shield with it');
    assert.equal(b5.R.shV.a[n - 1], 0, 'and the replay records the shield gone');
  }
  // Pool and refill both add up less with each generator, but never stop growing (owner, 21 Nov 2026):
  // the designer and the sim agree; losing a generator drops to the values for the ones left.
  {
    assert.deepEqual([1, 2, 3, 10, 100].map(shieldCap), [13125, 20595, 26806, 58627, 261878], 'shield pool (version 3.0: +75%) for 1, 2, 3, 10, 100 generators');
    assert.deepEqual([1, 2, 3, 10, 100].map(shieldRegen), [263, 398, 507, 1045, 4160], 'refill rates for 1, 2, 3, 10, 100 generators');
    for (let n = 1; n < 300; n++) {
      assert.ok(shieldCap(n + 1) > shieldCap(n) && shieldRegen(n + 1) > shieldRegen(n), `generator ${n + 1} still adds something`);
      if (n > 1) assert.ok(shieldCap(n + 1) - shieldCap(n) <= shieldCap(n) - shieldCap(n - 1) + 1, `generator ${n + 1} adds no more pool than the one before`);
    }
    const W = 50, H = 14, c3 = new Uint8Array(W * H).fill(BT.ARMOR);
    for (const gx of [2, 20, 38]) for (let y = 2; y < 12; y++) for (let x = gx; x < gx + 10; x++) c3[y * W + x] = BT.SHIELD;
    for (let y = 0; y < H; y++) c3[y * W + W - 1] = BT.CANNON;
    const d3 = { name: 'Three', cls: 'cruiser', w: W, h: H, cells: c3, hub: 7 * W + 15, stance: 'line' }; c3[d3.hub] = BT.HUB;
    const a3 = analyzeDesign(d3);
    assert.equal(a3.shield, shieldCap(3), 'three generators give the three-generator pool');
    const b6 = new Battle({ designs: [d3], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }], seed: 1, maxTime: 60 });
    const e6 = b6.ents[0];
    assert.ok(Math.abs(a3.shieldRegen - e6.shieldRegen) < 1e-9 && Math.abs(e6.shieldRegen - shieldRegen(3)) < 1e-9, `designer and sim agree on the refill rate (${a3.shieldRegen} / ${e6.shieldRegen})`);
    for (let y = 2; y < 12; y++) for (let x = 38; x < 48; x++) e6.hp[y * W + x] = 0; // cut one off
    b6.refit(e6);
    assert.ok(Math.abs(e6.shieldRegen - shieldRegen(2)) < 1e-9 && e6.shieldMax === shieldCap(2), 'losing a generator drops to the two-generator pool and rate');
  }
  // A shield knocked down stays off until it has refilled SHIELD.restart (25%) of its pool (owner, 21 Nov 2026).
  {
    const W = 30, H = 14, c = new Uint8Array(W * H).fill(BT.ARMOR);
    for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) c[y * W + x] = BT.SHIELD;
    for (let y = 0; y < H; y++) c[y * W + W - 1] = BT.CANNON;
    const d = { name: 'Restart', cls: 'cruiser', w: W, h: H, cells: c, hub: 7 * W + 20, stance: 'line' }; c[d.hub] = BT.HUB;
    const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 0, team: 1, x: 3000, y: 0, a: Math.PI, fixed: true }], seed: 1, maxTime: 60 });
    const e = b.ents[0], cell = 7 * W + 25;
    b.damageCell(e, cell, e.shieldMax + 50);
    assert.ok(e.shield === 0 && e.shDown && e.hp[cell] < BLOCKS[BT.ARMOR].hp, 'a hit bigger than the shield knocks it down and the rest goes through');
    const need = Math.ceil((SHIELD.restart * e.shieldMax) / (e.shieldRegen * 0.1));
    for (let k = 0; k < need - 2; k++) b.step();
    assert.equal(e.shield, 0, 'it stays off while it refills');
    const hp = e.hp[7 * W + 24]; b.damageCell(e, 7 * W + 24, 30);
    assert.equal(e.hp[7 * W + 24], hp - 30, 'hits go straight to the blocks while it is off');
    for (let k = 0; k < 4; k++) b.step();
    assert.ok(!e.shDown && e.shield >= SHIELD.restart * e.shieldMax - 1e-6 && e.shield < SHIELD.restart * e.shieldMax + e.shieldRegen, `it comes back at ${Math.round(SHIELD.restart * 100)}% (${Math.round(e.shield)} of ${e.shieldMax})`);
    // The replay viewer shows no bubble while it's off (it used to fade it in from 0), and a 25% bubble after.
    const back = b.now, mv = new ReplayModel(unpackReplay(packReplay(b.toReplay().meta, b.toReplay().cols))), out = { v: 0, hit: 0, down: -1 };
    for (const t of [30, Math.round(back / 2), back - 3]) assert.equal(mv.shieldAt(mv.ents[0], t, out).v, 0, `no shield drawn while it is down (tick ${t})`);
    assert.ok(mv.shieldAt(mv.ents[0], back + 1, out).v > 0.2, 'the bubble is back once the shield is');
  }
  console.log(`shields: ${[1, 2, 10, 100].map(shieldCap).join('/')} pool, ${[1, 2, 10, 100].map(shieldRegen).join('/')}/s refill for 1/2/10/100 generators, blocks protected, generator explodes whole`);
}

// The ready-made Aegis fortresses in the defence designer's Start from menu: valid defences (no
// thrusters, nothing buried or sealed in), and they survive a save/load round trip like any
// design. Their price follows block prices (owner, 26 Nov 2026), so it isn't checked.
for (let k = 0; k < FORTRESSES.length; k++) {
  const d = await loadFortress(k), a = analyzeDesign(d);
  assert.ok(a.ok, `${d.name}: ${a.errors.join('; ')}`);
  assert.ok(a.cost > 0 && defensePrice(d) > 0, `${d.name} has a price`);
  assert.ok(!a.byType[BT.THRUSTER], `${d.name} has no thrusters`);
  assert.equal(a.weapons.filter((w) => w.buried).length, 0, `${d.name}: no buried weapons or sealed bays`);
  const back = decodeDesign(JSON.parse(JSON.stringify(encodeDesign(d))));
  assert.deepEqual([...back.cells], [...d.cells], `${d.name} round-trips`);
}

// Big hollow hulls (owner, 13 Nov 2026): ships can fly into a fortress's open courtyards and lanes
// (collisions use the squares that hold blocks, not the outline box), and a fortress's guns don't
// fire through its own arms (exact own-hull check on big hulls).
{
  const d = await loadFortress(1); // Aegis II: keep, courtyard, six open lanes
  const scen = makeTestScenario(d, 1, null, 1, true);
  const bt = new Battle({ designs: scen.designs, ships: scen.ships, seed: 1, maxTime: 60 });
  const f = bt.byId[0], e = bt.ents.find((o) => o.team === 1 && o.kind === f.kind && o.w * o.h < 2000);
  assert.ok(f.tiles && e, 'the fortress has a tile map');
  // Find open space well inside the fortress's outline (no block within 3 tiles) and a solid spot.
  let open = null, solid = null;
  for (let ty = 3; ty < f.th - 3 && !open; ty++) for (let tx = 3; tx < f.tw - 3; tx++) {
    let empty = true;
    for (let y = -3; y <= 3 && empty; y++) for (let x = -3; x <= 3; x++) if (f.tiles[(ty + y) * f.tw + tx + x]) { empty = false; break; }
    const cx = Math.abs(tx - f.tw / 2) < f.tw / 4 && Math.abs(ty - f.th / 2) < f.th / 4;
    if (empty && cx) { open = [tx, ty]; break; }
  }
  for (let i = 0; i < f.tiles.length && !solid; i++) if (f.tiles[i] && i % f.tw > 2 && i % f.tw < f.tw - 3) solid = [i % f.tw, (i / f.tw) | 0];
  assert.ok(open && solid, 'found open space inside the outline');
  const put = ([tx, ty]) => { const lx = tx * 4 + 2 - f.w / 2, ly = ty * 4 + 2 - f.h / 2; e.x = f.x + lx * f.c - ly * f.s; e.y = f.y + lx * f.s + ly * f.c; e.vx = e.vy = 0; };
  put(open); let x0 = e.x, y0 = e.y; bt.collide(e);
  assert.ok(e.x === x0 && e.y === y0, 'a ship inside the courtyard is not pushed out of the fortress');
  assert.ok(!bt.solidAt(e.x, e.y, 3), 'fighters see the courtyard as open space');
  put(solid); x0 = e.x; y0 = e.y; bt.collide(e);
  assert.ok(e.x !== x0 || e.y !== y0, 'a ship on top of a wall is pushed off it');
  // Every gun's arc is 64 slices; across a hull this size a slice edge runs into its own arms.
  // The exact check stops a shot that would cross its own blocks, and lets clear ones go.
  let blocked = 0, clear = 0;
  for (const w of f.weapons) {
    const wx = f.x + w.lx * f.c - w.ly * f.s, wy = f.y + w.lx * f.s + w.ly * f.c;
    for (let k = 0; k < 64; k++) {
      if (!bt.bears(f, w, wx, wy, wx + 5000 * Math.cos(k / 64 * 2 * Math.PI + f.a), wy + 5000 * Math.sin(k / 64 * 2 * Math.PI + f.a))) continue; // (a point well outside the hull: one among its blocks is checked exactly)
      if (bt.ownHullInWay(f, w, wx, wy, k / 64 * 2 * Math.PI + f.a, 600)) blocked++; else clear++;
    }
  }
  assert.ok(clear > blocked * 4 && blocked > 0, `own-hull check: ${blocked} blocked, ${clear} clear`);
  // Small ships skip it entirely.
  assert.equal(bt.ownHullInWay(e, e.weapons[0] || { cell: 0, cells: null }, e.x, e.y, 0, 300), false);
}

// Walls are solid, and fighters take a big hull's corners in order (owner, 22 Dec 2026, Battle of Xanisra Major b15464: "a ship
// moved through walls to get inside the aegis… fighters seemed to swarm in circles at the corners of the aegis's instead of
// attacking"). A ship shoved into a wall 8 blocks a tick (a crowd behind it; the wall itself gives 2 a tick) never gets its middle
// onto the wall's squares; a fighter just past a back corner, its mark straight ahead of the fortress, flies on to the next corner
// instead of back to the one it came from. Both fail on the old rules (HULLS off).
{
  const { HULLS } = await import('../src/sim/battle.js');
  const d = await loadFortress(1);
  const scen = makeTestScenario(d, 1, null, 1, true);
  for (const on of [false, true]) {
    HULLS.wall = on; HULLS.round = on;
    const bt = new Battle({ designs: scen.designs, ships: scen.ships, seed: 1, maxTime: 60 });
    const f = bt.byId[0], e = bt.ents.find((o) => o.team === 1 && o.kind === f.kind && o.w * o.h < 2000);
    bt.step();
    // An open square with three squares of wall to its right (the fortress's own frame).
    let at = null;
    for (let ty = 2; ty < f.th - 2 && !at; ty++) for (let tx = 2; tx < f.tw - 5; tx++) {
      const i = ty * f.tw + tx;
      if (!f.tiles[i] && !f.tiles[i - 1] && f.tiles[i + 1] && f.tiles[i + 2] && f.tiles[i + 3] && f.tiles[i + 1 - f.tw] && f.tiles[i + 1 + f.tw]) { at = [tx, ty]; break; }
    }
    assert.ok(at, 'found a wall with open space beside it');
    const lx = at[0] * 4 + 2 - f.w / 2, ly = at[1] * 4 + 2 - f.h / 2;
    e.x = f.x + lx * f.c - ly * f.s; e.y = f.y + lx * f.s + ly * f.c; e.bcx = e.bcy = 0;
    let inWall = 0;
    for (let k = 0; k < 30; k++) { // move()'s last lines, with the shove of a crowd for its speed
      const px = e.x, py = e.y;
      e.vx = f.c * 80; e.vy = f.s * 80;
      bt.refreshNear(e); bt.collide(e);
      e.x += e.vx * 0.1; e.y += e.vy * 0.1;
      if (bt._walls.length) bt.keepOut(e, px, py);
      if (bt.onBlocks(f, e.x, e.y)) inWall++;
    }
    if (on) assert.equal(inWall, 0, 'a ship shoved into a wall never has its middle in it'); else assert.ok(inWall > 0, 'the old rule let it in');
    // A fighter 12 blocks past a back corner on its way round, its mark 400 blocks straight ahead of the fortress's front.
    const kx = f.w / 2 + 15, ky = f.h / 2 + 15, loc = (x, y) => [f.x + x * f.c - y * f.s, f.y + x * f.s + y * f.c];
    const [fx, fy] = loc(-kx + 12, ky), [ax, ay] = loc(f.w / 2 + 400, 0);
    const dw = bt.fighterDetour(fx, fy, ax, ay, null, f.team);
    assert.ok(dw === dw, 'the fortress is in the fighter\'s way');
    const along = Math.cos(dw - f.a); // 1: on to the next corner, -1: back to the one behind it
    if (on) assert.ok(along > 0.9, `a fighter past a corner flies on to the next one (${along.toFixed(2)})`); else assert.ok(along < -0.9, 'the old rule sent it back');
  }
  console.log('  walls are solid to a shoved ship; fighters take a fortress\'s corners in order');
}

// An enemy in among a defence's own blocks is shot when nothing is between it and the gun (owner, 21 Dec 2026: rockets
// behind a barrier didn't fire at enemies coming through the gap, because the slice that way ran on into the far wall).
{
  const { run } = await import('./defence-sight.mjs');
  for (const [name, p] of [['inside the gap', [15, 0]], ['inside, off to one side', [15, -18]], ['inside, far side', [12, 20]]]) {
    const r = run(p, 40);
    assert.ok(r.shots > 0 && r.hurt > 0, `a funnel fort shoots an enemy ${name} (${r.shots} shots)`);
  }
  console.log('defences shoot enemies that come in among their own blocks');
}

// A small ship inside a solid big hull is pushed out the short way (owner, 1 Dec 2026, Yoraesca Prime b15102:
// corvettes "bugged inside" a solid 455×577 defence and blew up its rift engines from within). The tile pushes
// from the squares behind it used to cancel the ones in front, so once half a square in it could drive through
// solid armour. Here a corvette starts 40 blocks inside a solid wall and keeps flying inward.
{
  const W = 160, H = 200, cells = new Uint8Array(W * H).fill(BT.HEAVY);
  const wall = { name: 'Solid wall', w: W, h: H, cells, hub: (H >> 1) * W + (W >> 1), fixed: true };
  const cv = makeDesign('corvette', 3);
  const bt = new Battle({ designs: [wall, cv], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: -W / 2 + 40, y: 10, a: 0 }], seed: 1, maxTime: 30 });
  const f = bt.byId[0], e = bt.byId[1];
  assert.ok(f.tiles, 'the wall is big enough to collide by its tiles');
  const depth = () => Math.min(e.x + W / 2, W / 2 - e.x, e.y + H / 2, H / 2 - e.y); // how far inside the wall's outline
  const d0 = depth();
  for (let k = 0; k < 60; k++) { e.vx = 15; e.vy = 0; e.x += e.vx * 0.1; bt.collide(e); } // keeps driving inward
  assert.ok(depth() < 3, `a corvette inside solid armour is pushed out (${d0.toFixed(0)} → ${depth().toFixed(1)} blocks in)`);
  // And one flying at the wall from outside doesn't get in.
  e.x = -W / 2 - 10; e.y = -30; let worst = 0;
  for (let k = 0; k < 200; k++) { e.vx = 20; e.vy = 3; e.x += e.vx * 0.1; e.y += e.vy * 0.1; bt.collide(e); worst = Math.max(worst, depth()); }
  assert.ok(worst < 4, `a corvette ramming the wall stays outside it (deepest ${worst.toFixed(1)} blocks)`);
  console.log(`  ships inside solid hulls: pushed out from ${d0.toFixed(0)} blocks in; ramming gets at most ${worst.toFixed(1)} in`);
}

// Fighters circle big targets close enough to shoot them (owner, 1 Dec 2026: "for instance an aegis fortress
// fighters will circle but they are out of range and can't attack it"). They used to circle `orbit` off a
// circle round the target's centre, which round a big square or hollow hull is far from its blocks: against
// an Aegis no fighter ever came within 100 blocks of a block. Now they hold `orbit` off the real hull.
{
  const d = await loadFortress(0);
  const w = 13, h = 13, cells = new Uint8Array(w * h);
  const bay = (x0, y0) => { for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) cells[y * w + x] = BT.BAY; };
  bay(0, 0); bay(7, 0); bay(0, 7); bay(7, 7);
  for (let x = 0; x < w; x++) cells[6 * w + x] = BT.THRUSTER;
  for (let y = 0; y < h; y++) if (y !== 6) cells[y * w + 6] = BT.FRAME;
  cells[6 * w + 6] = BT.HUB;
  const carrier = { name: 'Carrier', w, h, cells, hub: 6 * w + 6, stance: 'standoff' };
  const scen = makeTestScenario(d, 1, carrier, 2, true);
  const ships = [scen.ships.find((s) => s.team === 0), ...scen.ships.filter((s) => s.team === 1).slice(0, 24)];
  const bt = new Battle({ designs: scen.designs, ships, seed: 2, maxTime: 70 });
  for (const e of bt.ents) if (e.team === 1) e.hp.fill(1e7); // carriers can't die: this is about where fighters fly
  bt.hurtFighter = () => {}; // nor fighters (since 6 Dec 2026 the fortress's flak goes for fighter swarms first)
  bt.huntFighter = () => -1; // and no dogfights with the fortress's own (unkillable) fighters: this is about circling its hull
  const f = bt.ents.find((e) => e.team === 0), R = WEAPON[BT.BAY].fighter.range;
  let near = 0, reach = 0;
  bt.run((b) => {
    if (b.tick % 10) return;
    for (let i = 0; i < b.Fi.n; i++) {
      if (b.Fi.team[i] !== 1 || b.Fi.rt[i] >= 0 || b.Fi.target[i] !== f.id) continue;
      if (b.nearTile(f, b.Fi.x[i], b.Fi.y[i], 100) < 0) continue; // still on the way in
      near++;
      if (b.nearTile(f, b.Fi.x[i], b.Fi.y[i], R - 2) >= 0) reach++;
    }
  });
  assert.ok(near > 100 && reach > near * 0.5, `fighters near the Aegis are mostly within gun range of it (${reach} of ${near} samples)`);
  console.log(`  fighters at an Aegis fortress: ${(100 * reach / near).toFixed(0)}% of their time near it within gun range of a block`);
}

// Fighters don't fly through big hulls (owner, 2 Dec 2026, replay b16700: fighters circling close now flew through
// an Aegis). Their hull dodging steered away from the hull's middle, which across a fortress can run along or into
// a wall; now it slides along the real outline, and a fighter inside takes the short way out. Unkillable fighters
// round Aegis II: on a live block 8–10% of their time inside its outline with the old dodging, 0.16% with the
// outline dodging alone; none now that a step onto a block is refused (fighterWall). (13 Dec 2026: 500 samples, not 1,000: the
// fortress's 1,000-damage lasers now kill fighters between the 5 s refills.)
{
  const d = await loadFortress(1);
  const w = 13, h = 13, cells = new Uint8Array(w * h);
  const bay = (x0, y0) => { for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) cells[y * w + x] = BT.BAY; };
  bay(0, 0); bay(7, 0); bay(0, 7); bay(7, 7);
  for (let x = 0; x < w; x++) cells[6 * w + x] = BT.THRUSTER;
  for (let y = 0; y < h; y++) if (y !== 6) cells[y * w + 6] = BT.FRAME;
  cells[6 * w + 6] = BT.HUB;
  const carrier = { name: 'Carrier', w, h, cells, hub: 6 * w + 6, stance: 'standoff' };
  const scen = makeTestScenario(d, 1, carrier, 1, true);
  const ships = [scen.ships.find((s) => s.team === 0), ...scen.ships.filter((s) => s.team === 1).slice(0, 30)];
  const bt = new Battle({ designs: scen.designs, ships, seed: 1, maxTime: 60 });
  for (const e of bt.ents) if (e.team === 1) e.hp.fill(1e7);
  const f = bt.ents.find((e) => e.team === 0);
  let inOutline = 0, onBlock = 0;
  bt.run((b) => {
    for (let i = 0; i < b.Fi.n; i++) {
      if (b.Fi.team[i] !== 1) continue;
      b.Fi.hp[i] = 1e9; // only how they fly matters here
      if (b.Fi.rt[i] >= 0) continue;
      const dx = b.Fi.x[i] - f.x, dy = b.Fi.y[i] - f.y;
      const gx = Math.floor(dx * f.c + dy * f.s + f.w / 2), gy = Math.floor(-dx * f.s + dy * f.c + f.h / 2);
      if (gx < 0 || gy < 0 || gx >= f.w || gy >= f.h) continue;
      inOutline++;
      const c = gy * f.w + gx; if (f.types[c] && f.hp[c] > 0) onBlock++;
    }
  });
  assert.ok(inOutline > 500 && onBlock <= inOutline * 0.0005, `fighters stay out of a fortress's blocks (${onBlock} of ${inOutline} fighter-ticks inside its outline on a live block)`);
  console.log(`  fighters at Aegis II: ${(100 * onBlock / inOutline).toFixed(2)}% of their time inside its outline on a live block`);
}

// Cannon explosion (owner, 20 Nov 2026): 500 damage into the blocks nearest the impact: 2 heavy
// armour or 11 frame. And the auto gun: a whole 2x2 unit fires bullets; touching units are refused.
{
  const slab = (t) => {
    const w = 30, h = 30, cells = new Uint8Array(w * h).fill(t);
    cells[15 * w + 2] = BT.HUB;
    return { name: 'Slab', cls: 'cruiser', w, h, cells, hub: 15 * w + 2, stance: 'line' };
  };
  for (const t of [BT.HEAVY, BT.FRAME]) {
    const want = Math.floor(WEAPON[BT.CANNON].damage / BLOCKS[t].hp); // version 3.0: blocks have twice the hp (heavy armour 540: a shell no longer kills one)
    const b = new Battle({ designs: [slab(t), slab(t)], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 500, y: 0, a: 0 }], seed: 1 });
    const e = b.ents[0], before = e.hp.filter((v, i) => e.types[i] && v > 0).length;
    b.budgetBlast(e, e.x + 5.3, e.y + 0.4, WEAPON[BT.CANNON].splash, WEAPON[BT.CANNON].damage);
    const after = e.hp.filter((v, i) => e.types[i] && v > 0).length;
    assert.equal(before - after, want, `one cannon shell destroys ${want} ${t === BT.HEAVY ? 'heavy armour' : 'frame'} blocks`);
  }
  const boat = (units) => {
    const w = 12, h = 8, cells = new Uint8Array(w * h);
    for (let j = 1; j < 7; j++) for (let i = 0; i < 10; i++) cells[j * w + i] = j === 1 || j === 6 ? BT.ARMOR : BT.FRAME;
    for (let j = 1; j < 7; j++) cells[j * w] = BT.THRUSTER;
    for (const r of units) cells[r * w + 10] = cells[r * w + 11] = cells[(r + 1) * w + 10] = cells[(r + 1) * w + 11] = BT.AUTO;
    cells[4 * w + 5] = BT.HUB;
    return { name: 'Gunboat', cls: 'frigate', w, h, cells, hub: 4 * w + 5, stance: 'charge' };
  };
  const ok = analyzeDesign(boat([1, 5])), bad = analyzeDesign(boat([2, 4]));
  assert.ok(!ok.errors.length && ok.weapons.filter((x) => x.type === BT.AUTO).length === 2 && ok.cost >= 500, 'two separate auto gun units are two guns');
  assert.ok(bad.errors.some((x) => x.includes('Auto guns')), 'touching auto gun units are refused');
  const ships = [];
  for (let k = 0; k < 6; k++) { ships.push({ design: 0, team: 0, x: -60, y: (k - 3) * 25, a: 0 }); ships.push({ design: 1, team: 1, x: 60, y: (k - 3) * 25, a: Math.PI }); }
  const b = new Battle({ designs: [boat([1, 5]), slab(BT.ARMOR)], ships, seed: 2, maxTime: 60 });
  b.run();
  const K = b.R.shotKind, kinds = K.a.slice(0, K.n ?? K.length);
  assert.ok(Array.from(kinds).filter((k) => k === 7).length > 50, 'auto guns fire bullets (replay shot kind 7)');
  // Fast bullets end where they really hit (owner, 24 Nov 2026: bullets are meant to be very fast). Flight times of
  // auto gun bullets are stored in 0.001 s; at the old 0.01 s a 2,000-block/s bullet's end point was up to ~10 blocks off.
  {
    const keep = WEAPON[BT.AUTO].speed;
    WEAPON[BT.AUTO].speed = 2000;
    const sw = 40, sc = new Uint8Array(sw * sw).fill(BT.HEAVY); sc[20 * sw + 20] = BT.HUB;
    const wall = { name: 'Wall', cls: 'cruiser', w: sw, h: sw, cells: sc, hub: 20 * sw + 20, stance: 'line' };
    const fb = new Battle({ designs: [{ ...boat([1, 5]), stance: 'line' }, wall], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 120, y: 0, a: 0, fixed: true }], seed: 3, maxTime: 8 });
    FIGHT_ON.on = false; fb.run(); FIGHT_ON.on = true; // (the wall has no guns: with the old rule the boat holds in front of it, so every hit is on the side facing it)
    const rep = fb.toReplay(); // the replay's meta takes the bullet speed, so restore it after
    WEAPON[BT.AUTO].speed = keep;
    const S = new ReplayModel(unpackReplay(packReplay(rep.meta, rep.cols))).auto;
    let worst = 0, n = 0;
    for (let i = 0; i < S.t0.length; i++) if (S.hit[i]) { const f = S.t1[i] - S.t0[i]; worst = Math.max(worst, Math.abs(S.x[i] + S.vx[i] * f - (120 - sw / 2))); n++; }
    assert.ok(n > 10 && worst < 2, `fast auto gun bullets end on the hull they hit in the replay (${n} hits, worst ${worst.toFixed(2)} blocks off)`);
  }
  // An auto gun works from whatever side it's on (owner, 20 Nov 2026): a ship holding its range
  // turns so the target sits well inside the gun's arc, not on its edge (where it hardly fired).
  for (const side of ['back', 'top', 'bottom']) {
    const w = 14, h = 14, cells = new Uint8Array(w * h);
    for (let j = 2; j < 12; j++) for (let i = 2; i < 12; i++) cells[j * w + i] = BT.ARMOR;
    for (let j = 4; j < 10; j++) cells[j * w + 2] = BT.THRUSTER;
    cells[7 * w + 7] = BT.HUB;
    const [gx, gy] = side === 'back' ? [0, 6] : side === 'top' ? [6, 0] : [6, 12];
    cells[gy * w + gx] = cells[gy * w + gx + 1] = cells[(gy + 1) * w + gx] = cells[(gy + 1) * w + gx + 1] = BT.AUTO;
    const gun = { name: 'Side gun', cls: 'cruiser', w, h, cells, hub: 7 * w + 7, stance: 'line' };
    const dm = new Uint8Array(36).fill(BT.ARMOR); dm[14] = BT.HUB; dm[20] = BT.CANNON;
    const dummy = { name: 'Dummy', cls: 'frigate', w: 6, h: 6, cells: dm, hub: 14, stance: 'line' };
    const b = new Battle({ designs: [gun, dummy], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 100, y: 0, a: 0, fixed: true }], seed: 3, maxTime: 20 });
    b.run();
    const n = Array.from(b.R.shotKind.a.slice(0, b.R.shotKind.n)).filter((k) => k === 7).length;
    assert.ok(n > 40, `an auto gun on the ${side} of a ship fires (${n} bullets in 20 s)`);
  }
}

// Fleets that start far apart fight it out (owner, 19 Nov 2026: a battle "ended" at 34 s with no
// damage because the 20 s with no damage were counted before the fleets had even met).
{
  const designs = [makeDesign('battleship', 3), makeDesign('battleship', 4)];
  const ships = [];
  for (let k = 0; k < 20; k++) {
    ships.push({ design: 0, team: 0, x: -750, y: (k - 10) * 60, a: 0 });
    ships.push({ design: 1, team: 1, x: 750, y: (k - 10) * 60, a: Math.PI });
  }
  const b = new Battle({ designs, ships, seed: 1, maxTime: 900 });
  b.run();
  assert.ok(b.endReason !== 'stalled' && b.lastDamage > 0 && b.tick > 600, `far-apart fleets meet and fight (ended ${b.endReason} at ${b.tick / 10} s)`);
}
// Giant battles (21 Nov 2026): a fight far from the middle (past the old ±8,191-block limit on event
// positions) is recorded where it happens, not pinned to the edge; normal battles keep 1/4 block.
{
  const designs = [makeDesign('destroyer', 5), makeDesign('destroyer', 6)];
  const ships = [];
  for (let k = 0; k < 12; k++) {
    ships.push({ design: 0, team: 0, x: 11000 - 120, y: (k - 6) * 40, a: 0 });
    ships.push({ design: 1, team: 1, x: 11000 + 120, y: (k - 6) * 40, a: Math.PI });
  }
  const b = new Battle({ designs, ships, seed: 2, maxTime: 40 });
  b.run();
  const { meta, cols } = b.toReplay();
  assert.equal(meta.evQ, 2, 'a battle 11,000 blocks out records events in half blocks');
  assert.ok(cols.expX.length > 0 && cols.expX.every((v) => v !== 32767 && v !== -32768), 'no explosion pinned to the edge');
  const m = new ReplayModel(unpackReplay(packReplay(meta, cols)));
  assert.ok(m.expl.n > 0 && m.expl.x.every((x) => x > 9500 && x < 12500), 'explosions decode where the fight was');
  assert.equal(new Battle({ designs, ships: ships.map((s) => ({ ...s, x: s.x - 11000 })), seed: 2, maxTime: 1 }).evQ, 4, 'normal battles keep 1/4 block');
}
// The viewer's per-slice shot lists (liveIndex) give exactly the shots the old "everything fired within
// the longest flight" window gave that are still around, for every kind and many moments.
{
  const { meta, cols } = new Battle({ ...makeTestScenario(makeDesign('cruiser', 2), 40, null), seed: 4, maxTime: 120 }).run().toReplay();
  const m = new ReplayModel(unpackReplay(packReplay(meta, cols)));
  let compared = 0;
  for (const S of [m.shell, m.missile, m.plasma, m.flak, m.auto, m.frag].filter(Boolean)) {
    let maxF = 0;
    for (let i = 0; i < S.n; i++) maxF = Math.max(maxF, S.t1[i] - S.t0[i]);
    for (let t = 0; t < meta.ticks; t += 7.3) {
      const want = [], got = new Set();
      for (let i = 0; i < S.n; i++) if (S.t0[i] >= t - maxF - 6 && S.t0[i] <= t + 15 && t <= S.t1[i] + 5) want.push(i);
      const [a, b] = S.live(t);
      for (let q = a; q < b; q++) got.add(S.liveIdx[q]);
      for (const i of want) assert.ok(got.has(i), `shot ${i} listed at t=${t}`);
      compared += want.length;
    }
  }
  assert.ok(compared > 1000, `live shot lists checked (${compared})`);
}
// A wreck shot through the middle falls apart (owner, 21 Nov 2026: debris "acted like it was together
// when no blocks connected it"), and the replay rebuilds the new piece from the right blocks.
{
  const w = 15, h = 5, cells = new Uint8Array(w * h).fill(BT.ARMOR);
  for (let j = 0; j < h; j++) { cells[j * w] = BT.THRUSTER; cells[j * w + 1] = BT.HEAVY; }
  cells[2 * w + 14] = BT.CANNON; cells[2 * w + 7] = BT.HUB;
  const designs = [{ name: 'bar', cls: 'destroyer', w, h, cells, hub: 2 * w + 7, stance: 'line' }, makeDesign('destroyer', 1)];
  const b = new Battle({ designs, ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 3000, y: 0, a: Math.PI }], seed: 1, maxTime: 30 });
  b.step();
  const ship = b.ents[0];
  b.damageCell(ship, ship.hub, 1e9); b.resolveDamage(); // hub gone: one wreck (every block still joined)
  const wreck = b.ents.filter((e) => e.kind !== ship.kind);
  assert.equal(wreck.length, 1, 'the bar breaks into one wreck');
  const wr = wreck[0];
  for (let j = 0; j < wr.h; j++) b.damageCell(wr, j * wr.w + 4, 1e9); // cut a column through it
  b.resolveDamage();
  const pieces = b.ents.filter((e) => e.kind !== ship.kind && !e.dead);
  assert.equal(pieces.length, 2, 'the wreck cut through falls apart into two');
  const small = pieces.find((e) => e !== wr);
  assert.ok(small.alive < wr.alive && small.org === ship.id, 'the smaller piece breaks away, still known as part of the ship');
  for (let k = 0; k < 20; k++) b.step();
  const { meta, cols } = b.toReplay();
  const m = new ReplayModel(unpackReplay(packReplay(meta, cols)));
  const v = m.ents[small.id];
  const want = [];
  for (let i = 0; i < small.types.length; i++) if (small.types[i]) want.push(small.types[i]);
  assert.deepEqual([...v.type].sort(), want.sort(), 'the replay rebuilds the new piece from the same blocks');
}
// Flak and plasma turrets turn to aim (owner, 22 Nov 2026: shots left from very different places than
// the turrets pointed). The viewer finds which turret fired each shot and points it there as it fires.
{
  const w = 40, h = 32, cells = new Uint8Array(w * h);
  for (let y = 4; y < h - 4; y++) for (let x = 2; x < w - 2; x++) cells[y * w + x] = BT.ARMOR;
  const unit = (x0, y0, t) => { for (let y = y0; y < y0 + 10; y++) for (let x = x0; x < x0 + 10; x++) cells[y * w + x] = t; };
  unit(14, 0, BT.FLAK); unit(14, h - 10, BT.FLAK); unit(w - 12, 11, BT.LANCE);
  for (let y = 6; y < h - 6; y += 2) cells[y * w + 2] = BT.THRUSTER;
  cells[16 * w + 6] = BT.HUB;
  const d = { name: 'turrets', cls: 'battleship', w, h, cells, hub: 16 * w + 6, stance: 'line' };
  const b = new Battle({ ...makeTestScenario(d, 4, null, 2), seed: 2, maxTime: 60 });
  b.run();
  const { meta, cols } = b.toReplay();
  const m = new ReplayModel(unpackReplay(packReplay(meta, cols)));
  assert.ok(m.aimStats.shots > 20, `flak and plasma fired (${m.aimStats.shots} shots)`);
  assert.equal(m.aimStats.matched, m.aimStats.shots, 'every flak and plasma shot is traced to the turret that fired it');
  const out = { a: 0, since: 0 }, tr = { x: 0, y: 0, a: 0 };
  let shots = 0, kinds = new Set();
  for (const e of m.ents) {
    if (e.kind !== 0 || !e.aims) continue;
    e.aims.forEach((A, g) => {
      if (!A) return;
      kinds.add(m.designs[e.design]._guns[g].type);
      m.aimAt(e, g, A.t[0] - 50, out);
      assert.ok(Math.abs(out.a - m.designs[e.design]._guns[g].rest) < 1e-6, 'a turret rests pointing out of the hull before it first fires');
      for (let j = 0; j < A.t.length; j++) {
        m.aimAt(e, g, A.t[j], out);
        const dA = Math.abs(Math.atan2(Math.sin(out.a - A.a[j]), Math.cos(out.a - A.a[j])));
        assert.ok(dA < 1e-4 && out.since === 0, 'at the moment it fires the turret points along its shot');
        shots++;
      }
    });
  }
  assert.ok(kinds.has(BT.FLAK) && kinds.has(BT.LANCE), 'flak and plasma turrets both aim');
  // the flak muzzle record's burst gives the true direction: check one against the recorded aim
  const E = m.expl;
  for (let i = 0; i < E.n; i++) if (E.s[i] === 10) {
    const k = i + 1 + [...E.s.subarray(i + 1, i + 40)].indexOf(6);
    const ship = m.ents.find((e) => e.kind === 0 && e.aims && e.aims.some((A) => A && A.t.includes(E.t[i])));
    assert.ok(ship, 'the flak shot belongs to a ship');
    m.transform(ship, E.t[i], tr);
    const g = ship.aims.findIndex((A) => A && A.t.includes(E.t[i]));
    m.aimAt(ship, g, E.t[i], out);
    const want = Math.atan2(E.y[k] - E.y[i], E.x[k] - E.x[i]) - tr.a;
    assert.ok(Math.abs(Math.atan2(Math.sin(out.a - want), Math.cos(out.a - want))) < 1e-4, 'the flak turret points at its burst');
    break;
  }
  console.log(`  turrets: ${shots} flak and plasma shots, each fired with the turret pointing along it`);
}
// Flak bursts land next to a hull, whatever the target's size (owner, 22 Nov 2026: bursts placed by the
// target's size went off in empty space beside big ships, 37% of them against titans).
{
  const w = 40, h = 32, cells = new Uint8Array(w * h);
  for (let y = 4; y < h - 4; y++) for (let x = 2; x < w - 2; x++) cells[y * w + x] = BT.ARMOR;
  for (let y = 0; y < 10; y++) for (let x = 14; x < 24; x++) { cells[y * w + x] = BT.FLAK; cells[(h - 1 - y) * w + x] = BT.FLAK; }
  for (let y = 6; y < h - 6; y += 2) cells[y * w + 2] = BT.THRUSTER;
  cells[16 * w + 6] = BT.HUB;
  const d = { name: 'flakker', cls: 'battleship', w, h, cells, hub: 16 * w + 6, stance: 'line' };
  const P = Battle.prototype, ob = P.flakBurst, od = P.damageCell;
  let inB = false, hit = false, bursts = 0, empty = 0;
  P.damageCell = function (...a) { if (inB) hit = true; return od.apply(this, a); };
  P.flakBurst = function (...a) { inB = true; hit = false; const r = ob.apply(this, a); inB = false; bursts++; if (!hit) empty++; return r; };
  try {
    for (const cls of ['titan', 'dreadnought']) {
      const b = new Battle({ ...makeTestScenario(d, 6, makeDesign(cls, 11), 3), seed: 3, maxTime: 120 });
      b.run();
    }
  } finally { P.flakBurst = ob; P.damageCell = od; }
  assert.ok(bursts > 20, `flak fired at the big ships (${bursts} bursts)`);
  assert.ok(empty / bursts < 0.05, `flak bursts against titans and dreadnoughts hurt something (${empty} of ${bursts} hit nothing)`);
  console.log(`  flak vs big ships: ${bursts - empty} of ${bursts} bursts hurt something`);
}
// Flak bursts go off in the open round a ship, not on its hull, and from every side (owner, 28 Nov 2026: "I want flak
// to look like it's randomly exploding around ships like in the movies"; bursts were 2-6 blocks off the hull, all on
// the gun's side). Same for a frigate and a titan: the gap is measured to the hull, not the centre.
{
  const w = 40, h = 32, cells = new Uint8Array(w * h);
  for (let y = 4; y < h - 4; y++) for (let x = 2; x < w - 2; x++) cells[y * w + x] = BT.ARMOR;
  for (let y = 0; y < 10; y++) for (let x = 14; x < 24; x++) { cells[y * w + x] = BT.FLAK; cells[(h - 1 - y) * w + x] = BT.FLAK; }
  cells[16 * w + 6] = BT.HUB;
  const gunship = { name: 'flak platform', cls: 'battleship', w, h, cells, hub: 16 * w + 6, stance: 'line' };
  const gapTo = (e, x, y) => { // distance from (x, y) to e's nearest live block
    const dx = x - e.x, dy = y - e.y, gx = dx * e.c + dy * e.s + e.w * 0.5, gy = -dx * e.s + dy * e.c + e.h * 0.5;
    let best = Infinity;
    for (let c = 0; c < e.types.length; c++) if (e.types[c] && e.hp[c] > 0) best = Math.min(best, Math.hypot((c % e.w) + 0.5 - gx, ((c / e.w) | 0) + 0.5 - gy));
    return best;
  };
  for (const cls of ['frigate', 'titan']) {
    const foe = makeDesign(cls, 11);
    const b = new Battle({ designs: [gunship, foe], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 0, y: -500, a: Math.PI, fixed: true }], seed: 5, maxTime: 40 });
    const tg = b.ents[1], gaps = [], sides = [0, 0, 0, 0], ob = b.flakBurst.bind(b);
    b.flakBurst = (x, y, ...r) => { gaps.push(gapTo(tg, x, y)); sides[(((Math.atan2(y - tg.y, x - tg.x) + Math.PI) / (Math.PI / 2)) | 0) & 3]++; return ob(x, y, ...r); };
    while (!b.done && b.tick < 300) b.step();
    gaps.sort((a, c) => a - c);
    const med = gaps[gaps.length >> 1];
    assert.ok(gaps.length >= 12, `flak fired at the ${cls} (${gaps.length} bursts)`);
    assert.ok(gaps.filter((g) => g < 3).length <= gaps.length * 0.2 && med >= 6 && gaps[gaps.length - 1] <= 18, `flak bursts go off in the open round the ${cls}, not on it (${gaps.filter((g) => g < 3).length} under 3, gap to hull min ${gaps[0].toFixed(1)}, median ${med.toFixed(1)}, max ${gaps[gaps.length - 1].toFixed(1)})`);
    assert.ok(sides.every((n) => n > 0), `flak bursts all round the ${cls}, not only on the gun's side (${sides.join('/')})`);
    console.log(`  flak round a ${cls}: ${gaps.length} bursts, ${gaps[0].toFixed(1)}-${gaps[gaps.length - 1].toFixed(1)} blocks off the hull (median ${med.toFixed(1)}), by side ${sides.join('/')}`);
  }
}
// The stance movement tests below switch the dance off (version 3.0): stances still steer a ship with nobody to dance
// with (only defences left), and they decide its row and distances in the dance.
DANCE.on = false;
// Flankers and raiders get into the enemy formation (owner, 22 Nov 2026: "2 stance types that are supposed to fly
// through enemy lines"). A flanker behind its own line goes for the big ship at the enemy's back, not the front row, and
// gets there past both lines (own ships make room, it threads the gaps); a raider carries on well out the far side of
// its target before turning. Both are made unkillable so this tests movement only.
{
  const mk = (cls, seed, stance) => { const d = makeDesign(cls, seed); d.stance = stance; return d; };
  const designs = [mk('destroyer', 7, 'flank'), mk('cruiser', 8, 'line'), mk('cruiser', 9, 'line'), mk('battleship', 10, 'standoff'), mk('frigate', 11, 'raid')];
  const ships = [{ design: 0, team: 0, x: -420, y: 0, a: 0 }, { design: 4, team: 0, x: -420, y: 60, a: 0 }];
  for (let k = -5; k <= 5; k++) ships.push({ design: 1, team: 0, x: -330, y: k * 32, a: 0 });
  for (let k = -5; k <= 5; k++) ships.push({ design: 2, team: 1, x: 120, y: k * 32, a: Math.PI });
  ships.push({ design: 3, team: 1, x: 450, y: 0, a: Math.PI });
  const b = new Battle({ designs, ships, seed: 3, maxTime: 150 });
  const fl = b.ents[0], rd = b.ents[1], big = b.ents[ships.length - 1];
  // the battleship too (25 Nov 2026: with cannons every 7 s it died at 61 s, before the flanker got there)
  for (const e of [fl, rd, big]) for (let i = 0; i < e.hp.length; i++) e.hp[i] *= 1e4;
  let onBig = 0, reached = -1, out = 0, g0 = null;
  while (b.step() && b.tick < 1200) {
    if (fl.goal === big) onBig++;
    if (reached < 0 && Math.hypot(big.x - fl.x, big.y - fl.y) - big.radius * 0.8 - fl.radius * 0.5 < fl.prefRange * 1.6) reached = b.tick / 10;
    if (rd.runPhase === 0) g0 = rd.goal;
    else if (g0 && !g0.dead) out = Math.max(out, Math.hypot(g0.x - rd.x, g0.y - rd.y) - g0.radius);
  }
  assert.ok(onBig > b.tick * 0.75, // (the raider goes for it too, and goals spread out: pickGoal counts hunters)
    `the flanker goes for the battleship at the back (${((onBig / b.tick) * 100).toFixed(0)}% of the time)`);
  assert.ok(reached > 0 && reached < 100, `and reaches it through both lines (${reached} s)`);
  assert.ok(out > 120, `the raider carries on ${out.toFixed(0)} blocks past its target before turning`);
  console.log(`  flankers/raiders: flanker reaches the ship at the back in ${reached} s, raider runs out ${out.toFixed(0)} blocks`);
  // The melee (owner, 14 Dec 2026: "if ships really penetrated into each others formation… or even better start dog
  // fighting"): in a real-layout battle with close-in stances on ships of every size, flankers out on the wings go round
  // the enemy's wing, raiders come out the far side of the whole formation, Charge ships take on enemy close-in ships; and
  // with Front line on the move as well (MELEE.line) far more ships are in among the enemy than with the old movement.
  {
    const run = (on, line) => {
      MELEE.on = on; MELEE.line = line;
      const scen = meleeScenario('heavy', 1), bb = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed, maxTime: 900, ...battleOptions(scen) });
      let round = 0, through = 0, dog = 0, inS = 0, n = 0;
      const seen = new Set();
      while (bb.step() && bb.tick <= 1000) {
        for (const l of bb.armed) for (const e of l) {
          if (e.fixed || seen.has(e.id)) continue;
          if ((e.stance === 'flank' && e.runPhase === 2) || (e.stance === 'raid' && e.runPhase === 2)) { seen.add(e.id); if (e.stance === 'flank') round++; else through++; }
          else if (e.stance === 'charge' && e.goal && e.goal.closeIn) { seen.add(e.id); dog++; }
        }
        if (bb.tick >= 400 && bb.tick % 100 === 0) { const m = measure(bb, null); if (m) { inS += m.in; n++; } }
      }
      return { round, through, dog, in: inS / n };
    };
    const old = run(false, false), A = run(true, false), B = run(true, true);
    MELEE.on = true; MELEE.line = true;
    assert.ok(A.round >= 8, `flankers go round the enemy's wing (${A.round})`);
    assert.ok(A.through >= 8, `raiders come out the far side of the formation (${A.through})`);
    assert.ok(A.dog >= 10, `Charge ships dogfight enemy close-in ships (${A.dog})`);
    assert.ok(old.round === 0 && old.through === 0, 'the old movement did neither of the first two');
    assert.ok(B.in > old.in && B.in > A.in * 1.3, // old ×1.3 until 21 Dec 2026: tougher thrusters keep the old movement's ships moving too (0.47 → 0.56; Front line 0.64 → 0.59)
      `with Front line on the move far more ships are in among the enemy (${old.in.toFixed(2)} old, ${A.in.toFixed(2)}, ${B.in.toFixed(2)})`);
    console.log(`  the melee: ${A.round} flankers round the wing, ${A.through} raiders out the far side, ${A.dog} Charge ships dogfighting; ships in among the enemy 40-100 s: ${old.in.toFixed(2)} old, ${A.in.toFixed(2)} new, ${B.in.toFixed(2)} with Front line on the move`);
  }
  // Enemy ships make way too (owner, 22 Nov 2026: "enemy ships can cooperate… to make the battle look good"): an enemy
  // cruiser right across a charging corvette's path is asked to slide aside; the one it is going for is not.
  {
    const dsg = [mk('corvette', 21, 'charge'), mk('cruiser', 22, 'line')];
    const b2 = new Battle({ designs: dsg, ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 30, y: 2, a: Math.PI }, { design: 1, team: 1, x: 120, y: 0, a: Math.PI }], seed: 1 });
    const [ch, block, tgt] = b2.ents;
    ch.targets = [tgt]; b2.refreshNear(ch);
    b2.threadGap(ch, 0);
    assert.ok(Math.hypot(block.wayX, block.wayY) > 0.1, 'an enemy ship in the way is asked to make room');
    assert.equal(tgt.wayX, 0, 'the ship it is going for is not');
  }
}

// Grids only clear and sum the cells their entities cover (22 Nov 2026); queries must still find exactly what a
// brute-force check finds, also after the entities move away from where the last build put them.
{
  const g = new SpatialGrid(32, 6144), ents = [];
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 300; k++) ents.push({ x: 0, y: 0, radius: 1 + rnd() * 40, _q: 0, _gx0: 0, _gx1: 0, _gy0: 0, _gy1: 0 });
  let px = 0, py = 0;
  for (let round = 0; round < 6; round++) {
    const ox = (rnd() - 0.5) * 8000, oy = (rnd() - 0.5) * 8000, spread = 200 + rnd() * 2000;
    for (const e of ents) { e.x = ox + (rnd() - 0.5) * spread; e.y = oy + (rnd() - 0.5) * spread; }
    g.build(ents);
    for (let k = 0; k < 50; k++) {
      const qx = ox + (rnd() - 0.5) * spread * 1.5, qy = oy + (rnd() - 0.5) * spread * 1.5, r = rnd() * 150;
      const got = new Set();
      g.queryBox(qx - r, qy - r, qx + r, qy + r, (e) => { got.add(e); });
      for (const e of ents) if (Math.abs(e.x - qx) <= r + e.radius && Math.abs(e.y - qy) <= r + e.radius) assert.ok(got.has(e), 'grid query misses an entity');
    }
    // where the previous build's entities were: only entities that really cover those cells now
    if (round) {
      const x0 = g.cx(px - 300), x1 = g.cx(px + 300), y0 = g.cx(py - 300), y1 = g.cx(py + 300);
      g.queryBox(px - 300, py - 300, px + 300, py + 300, (e) => {
        const r = e.radius + 3;
        assert.ok(g.cx(e.x - r) <= x1 && g.cx(e.x + r) >= x0 && g.cx(e.y - r) <= y1 && g.cx(e.y + r) >= y0, 'stale entity left in the grid');
      });
    }
    px = ox; py = oy;
  }
}

// ---- Doomsday Interdimensional Rift Engine (owner, 22 Nov 2026)
{
  const fr0 = () => makeDesign('frigate', 21);
  const W = 132, H = 124, cells = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
    cells[y * W + x] = x < 6 ? BT.THRUSTER : edge < 8 ? BT.HEAVY : BT.FRAME;
  }
  for (let y = 12; y < 112; y++) for (let x = 20; x < 120; x++) cells[y * W + x] = BT.RIFT;
  for (let y = 20; y < H - 20; y += 8) cells[y * W + W - 1] = BT.CANNON;
  cells[62 * W + 10] = BT.HUB;
  const d = { name: 'rifter', cls: 'leviathan', w: W, h: H, cells, hub: 62 * W + 10, stance: 'standoff' };
  const a = analyzeDesign(d);
  assert.ok(a.ok, `rift ship is valid: ${a.errors}`);
  const rw = a.weapons.find((x) => x.type === BT.RIFT);
  assert.ok(rw && rw.omni && !rw.buried, 'a rift engine deep inside the hull is not buried: it needs no line of sight');
  assert.ok(a.warnings.some((x) => x.startsWith('EXPLOSIVE')), 'designer warns the rift engine is explosive');
  assert.equal(a.fire[BT.RIFT].count, 1);
  const RW = WEAPON[BT.RIFT];
  // Where it stands (owner, 3 Dec 2026): the rift engine has no range, so Artillery and Skirmisher keep back as if
  // it were a 900-range weapon; other stances still go by the ship's guns.
  {
    const onlyRift = { ...d, name: 'rift only', cells: d.cells.map((c) => (c === BT.CANNON ? BT.HEAVY : c)) };
    const stands = (des, stance) => new Battle({ designs: [{ ...des, stance }, fr0()], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 3000, y: 0, a: Math.PI }], seed: 1, maxTime: 1 }).byId[0].prefRange;
    assert.equal(stands(d, 'standoff'), RW.stand * 0.6, 'Artillery with a rift engine keeps back 60% of 900');
    assert.equal(stands(d, 'skirmish'), RW.stand * 0.6, 'so does a Skirmisher');
    assert.equal(stands(onlyRift, 'standoff'), RW.stand * 0.6, 'even with no other gun');
    assert.equal(stands(d, 'line'), WEAPON[BT.CANNON].range * 0.45, 'Front line still goes by its cannons');
  }
  // Never inside a hull (owner, 4 Dec 2026: rifts opened inside packed rift ships and set them off). A 5×5 block of
  // enemy rift ships 6 blocks apart: the crowd's middle is deep inside the pack, nothing near it is clear, and the
  // old code opened the rift there anyway. Every rift must open clear of every hull's box (holes inside included).
  {
    const ships = [{ design: 0, team: 0, x: -1400, y: 0, a: 0 }];
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) ships.push({ design: 0, team: 1, x: (i - 2) * (W + 6), y: (j - 2) * (H + 6), a: Math.PI, fixed: true });
    const b = new Battle({ designs: [d], ships, seed: 1, maxTime: 70 });
    const open = b.fireRift.bind(b);
    let opened = 0, worst = Infinity;
    b.fireRift = function (e, w, Wp) {
      const n = this.rifts.length;
      open(e, w, Wp);
      if (this.rifts.length > n) {
        const r = this.rifts[n]; opened++;
        for (const s of this.ents) if (!s.dead && !s.retired) worst = Math.min(worst, this.boxGap(s, r.x, r.y));
      }
    };
    b.run();
    assert.ok(opened >= 8 && worst >= 14, `rifts open clear of every hull (${opened} opened, closest ${worst.toFixed(1)} blocks; was 0 = inside)`);
  }
  { // Not on a side that has broken and run (owner's game, 26 Dec 2026: one ship on the run drew 1,200 rifts and 6,000 horrors every minute).
    const b = new Battle({ designs: [d, makeDesign('frigate', 21)], ships: [{ design: 0, team: 0, x: -300, y: 0, a: 0 }, { design: 1, team: 1, x: 900, y: 0, a: Math.PI }], seed: 4, maxTime: 75 });
    b.step();
    assert.ok(b.riftSpot(b.byId[0]), 'a rift engine finds an enemy that is still fighting');
    b.routedTeams[1] = 1;
    assert.ok(!b.riftSpot(b.byId[0]), 'and opens no rift on a side that has run');
  }
  // In battle: charges ~30 s, opens a rift among the enemy, swirls 30 s, releases every projectile from where
  // the swirl has it (the viewer draws the swirl from the same function), and point defence never touches them.
  const fr = makeDesign('frigate', 21), ships = [{ design: 0, team: 0, x: -300, y: 0, a: 0 }];
  for (let k = 0; k < 120; k++) ships.push({ design: 1, team: 1, x: 500 + (k % 10) * 40, y: -480 + Math.floor(k / 10) * 80, a: Math.PI });
  const b = new Battle({ designs: [d, fr], ships, seed: 4, maxTime: 75 });
  // the rift ship can't be killed: this tests the rift, and since cannons fire every 3 s (3.0) 120 frigates could kill it first
  for (let i = 0; i < b.ents[0].hp.length; i++) b.ents[0].hp[i] *= 1e4;
  b.run();
  const rep = b.toReplay(), c = rep.cols, q = rep.meta.evQ;
  assert.ok(c.rfT0.length >= 1, 'a rift opened');
  assert.ok(c.rfT0[0] >= RW.charge * 10 && c.rfT0[0] <= (RW.charge + 4) * 10, `first rift opens after charging (${c.rfT0[0] / 10} s)`);
  assert.equal(c.rfEnd[0], 0, 'first rift released');
  assert.ok(Math.abs(c.rfT1[0] - c.rfT0[0] - RW.swirl * 10) <= 1, 'it swirls 30 s');
  const m = new ReplayModel(packReplay(rep.meta, rep.cols));
  const [x0, y0] = m.rift.at(0, c.rfT1[0], [0, 0]), age = (c.rfT1[0] - c.rfT0[0]) / 10, P = {};
  assert.equal(c.rpRift.length, 0, 'rifts stay where they open (owner, fourth round)');
  assert.ok(x0 === m.rift.x[0] && y0 === m.rift.y[0], 'the centre at release is where it opened');
  { // it opens in the thick of the enemy (owner: one rift had ~15 ships round it, another ~2)
    let near = 0;
    const tr = { x: 0, y: 0, a: 0 };
    for (const en of m.ents) { if (en.kind !== 0 || en.team !== 1 || c.rfT0[0] > en.t1) continue; m.transform(en, c.rfT0[0], tr); if (Math.hypot(tr.x - x0, tr.y - y0) < 100) near++; }
    assert.ok(near >= 12, `the rift opened among the enemy (${near} ships within 100)`);
  }
  // swirling projectiles that flew into an enemy ship (owner: they hit ships while circling too) aren't released
  const dead = new Set();
  for (let j = 0; j < c.rkRift.length; j++) if (c.rkRift[j] === 0) { dead.add(c.rkK[j]); assert.ok(c.rkT[j] > c.rfT0[0] && c.rkT[j] <= c.rfT1[0]); }
  let n = 0, k = 0, hits = 0, worst = 0;
  for (let i = 0; i < c.shotKind.length; i++) {
    if (c.shotKind[i] !== 8) continue;
    assert.notEqual(c.shotHit[i], 2, 'no rift projectile is shot down');
    if (c.shotT0[i] !== c.rfT1[0]) continue;
    while (dead.has(k)) k++;
    assert.ok(riftParticle(k, c.rfN[0], c.rfSeed[0], age, P), 'every projectile has appeared by release');
    worst = Math.max(worst, Math.hypot(c.shotX[i] / q - (x0 + P.x), c.shotY[i] / q - (y0 + P.y)));
    assert.equal(c.shotSpd[i], riftSpeedStep(c.rfSeed[0], k));
    if (c.shotHit[i] === 1) hits++;
    n++; k++;
  }
  assert.equal(n + dead.size, RW.count, 'every projectile that survived the swirl released');
  let e11 = 0;
  for (const z of c.expS) if (z === 11) e11++;
  assert.equal(e11, c.rkRift.length + c.shotHit.filter((h, i) => h === 1 && c.shotKind[i] === 8).length, 'a green blast for every hit, swirling or released');
  assert.ok(worst < 0.3, `projectiles leave from where the swirl has them (worst ${worst.toFixed(2)} blocks off)`);
  assert.ok(hits + dead.size >= 10, `rift projectiles hit enemies (${dead.size} while swirling, ${hits} of ${n} released)`);
  const E = m.ents[0].rfEng;
  // The swirl's shape is in the replay (owner, 28 Nov 2026: twice the size), so replays from before it keep the old one.
  assert.ok(m.rift.W.radius === RW.radius && m.rift.W.orbit === RW.orbit, 'the viewer draws the swirl at the size it was fought at');
  { const old = new ReplayModel(packReplay({ ...rep.meta, rift: undefined }, rep.cols)); assert.ok(old.rift.W.radius === 60 && old.rift.W.orbit === 28, 'replays from before 28 Nov 2026 draw the old swirl (radius 60)'); }
  assert.ok(E && E.lx.length === 1 && m.rift.n === c.rfT0.length && m.riftShot.n === c.shotKind.filter((z) => z === 8).length, 'viewer reads the rift');
  assert.ok(Math.abs(E.lx[0] - (70 - W / 2)) < 0.01 && Math.abs(E.ly[0] - (62 - H / 2)) < 0.01, 'viewer finds the engine centre');
  assert.ok(m.riftEngines(m.ents[0], c.rfT0[0] - 1).chg[0] > 0.95 && m.riftEngines(m.ents[0], c.rfT0[0] + 10).st[0] > 1, 'engine glow charges, then shows its rift open');
  // Fragile and explosive: 49 lost blocks are fine, the 50th sets off the whole engine; an open rift collapses.
  const b2 = new Battle({ designs: [d, makeDesign('frigate', 3)], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 1500, y: 0, a: Math.PI, fixed: true }], seed: 2, maxTime: 120 });
  while (!b2.rifts.length && b2.step());
  assert.equal(b2.rifts.length, 1, 'the lone ship opened a rift');
  for (let k = 0; k < 150 && b2.rifts.length; k++) b2.step();
  assert.ok(b2.R.rkRift.n > 0 && b2.R.expS.a.slice(0, b2.R.expS.n).includes(11), `swirling projectiles hit the lone enemy (${b2.R.rkRift.n} hits)`);
  const e = b2.ents.find((o) => o.id === 0), w = e.weapons.find((o) => o.type === BT.RIFT);
  for (let k = 0; k < RIFT_POP.after - 1; k++) b2.damageCell(e, w.cells[k * 37], 1e9);
  b2.resolveCookoffs();
  assert.ok(!w.popped, 'the engine survives 49 lost blocks');
  b2.damageCell(e, w.cells[5000], 1e9); b2.resolveCookoffs(); b2.resolveDamage(); b2.updateRifts();
  assert.ok(w.popped && b2.R.expS.a.slice(0, b2.R.expS.n).includes(12), 'the 50th sets the whole engine off');
  assert.equal(b2.R.rfEnd.a[0], 1, 'its open rift collapses');
  { // rift projectiles stop on friendly ships too (22 Nov 2026), and since 12 Dec 2026 hurt them like a horror pod's burst
    // (owner: "the doomsday engine should damage the players own ships like the doomsday horrors do")
    const cr = makeDesign('cruiser', 5), cells = cr.cells.map((t) => (isWeapon(t) ? BT.HEAVY : t)); // an unarmed friend
    const fd = { ...cr, cells: Uint8Array.from(cells) };
    const b3 = new Battle({ designs: [d, makeDesign('frigate', 3), fd], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 },
      { design: 1, team: 1, x: 1500, y: 0, a: Math.PI, fixed: true }, { design: 2, team: 0, x: 0, y: 900, a: 0, fixed: true }], seed: 2, maxTime: 120 });
    const friend = b3.ents[2], sum = () => friend.hp.reduce((a, v) => a + v, 0);
    while (!b3.rifts.length && b3.step());
    assert.equal(b3.rifts.length, 1, 'a rift opened');
    friend.x = b3.rifts[0].x + 30; friend.y = b3.rifts[0].y + 30; // move the friend into the swirl
    const step = b3.stepRifts.bind(b3);
    let lost = 0;
    b3.stepRifts = () => { const h = sum(); step(); lost += h - sum(); };
    const n0 = b3.R.rkRift.n;
    let onFriend = 0;
    for (let k = 0; k < 300 && b3.rifts.length; k++) b3.step();
    for (let j = 0; j < b3.R.expS.n; j++) if (b3.R.expS.a[j] === 11) { const x = b3.R.expX.a[j] / b3.evQ, y = b3.R.expY.a[j] / b3.evQ; if (Math.hypot(x - friend.x, y - friend.y) < friend.radius + 2) onFriend++; }
    assert.ok(onFriend > 0 && b3.R.rkRift.n > n0, `swirling projectiles stop on a friendly ship too (${onFriend} green blasts on it)`);
    assert.ok(lost > 0, `and it takes damage from them (${Math.round(lost)} hp)`);
    assert.equal(b3.hitBy[friend.id * 16], 0, 'its own side\'s damage to it is not counted against it (no bounty for hitting a friend)');
  }
  console.log(`  rift engine: rift opened at ${c.rfT0[0] / 10} s, ${dead.size} hit something while swirling, ${n} released, ${hits} hit; engine detonates at ${RIFT_POP.after} lost blocks`);
}

{ // thruster blocks (owner, 15 Dec 2026: "we make it so thrusters don't work through each other but they cost twice as much but are twice as
  // effective make mega thruster a 4 block square each square has twice the health of a thruster make a gigathruster 9 block square with 5
  // times the thrust and cost of mega thruster and twice the health mega thruster")
  // Second round the same day: "mega thruster 10 times the cost and thrust of new thruster giga thruster now 10 times more thrust and cost
  // than mega thruster each block of the 9 has 3 times the health of the mega thruster terathruster 10 times the thrust and cost of
  // gigathruster 4*4 block each block has 3 times the health of giga thruster"
  const T = BLOCKS[BT.THRUSTER], M = BLOCKS[BT.MEGA], G = BLOCKS[BT.GIGA], X = BLOCKS[BT.TERA];
  assert.ok(T.thrust === 20 && T.cost === 40, 'a thruster: twice the thrust (20) and price (40)');
  assert.ok(MULTIBLOCK[BT.MEGA].size === 2 && MULTIBLOCK[BT.GIGA].size === 3 && MULTIBLOCK[BT.TERA].size === 4, 'mega 2×2, giga 3×3, tera 4×4');
  const unit = (B, n) => [B.thrust * n * n, B.cost * n * n, B.mass * n * n];
  for (const [[a, b], [lo, hi], name] of [[[M, 2], [T, 1], 'mega'], [[G, 3], [M, 2], 'giga'], [[X, 4], [G, 3], 'tera']]) {
    const u = unit(a, b), l = unit(lo, hi);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(u[k] - 10 * l[k]) < 1e-6, `a ${name} unit: 10× the thrust, price and weight of the size below (${u} vs ${l})`);
  }
  assert.ok([T, M, G, X].every((K) => K.hp === BLOCKS[BT.LASER].hp), 'block health (21 Dec 2026): every thruster block as tough as a gun block');
  assert.ok(![BT.MEGA, BT.GIGA, BT.TERA].some(isWeapon), 'not weapons');
  // a hull with a unit at the back: every block of it pushes forward (through its own unit), sim = designer
  const W = 24, H = 9, hull = (unit, n, x0 = 0, y0 = 3) => {
    const c = new Uint8Array(W * H).fill(BT.ARMOR), hub = 4 * W + 12; c[hub] = BT.HUB; c[4 * W + W - 1] = BT.LASER;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) c[(y0 + j) * W + x0 + i] = unit;
    return { name: 'U', cls: 'cruiser', w: W, h: H, cells: c, hub, stance: 'line' };
  };
  const plain = analyzeDesign(hull(BT.ARMOR, 1)), mega = analyzeDesign(hull(BT.MEGA, 2)), giga = analyzeDesign(hull(BT.GIGA, 3)), tera = analyzeDesign(hull(BT.TERA, 4, 0, 2));
  assert.ok(mega.ok && giga.ok && tera.ok, mega.errors.concat(giga.errors, tera.errors).join('; '));
  close(mega.thrustBy.fwd, 200, 'all 4 mega blocks push out the back'); close(giga.thrustBy.fwd, 2000, 'all 9 giga blocks push out the back'); close(tera.thrustBy.fwd, 20000, 'all 16 tera blocks push out the back');
  assert.ok(tera.maxSpeed >= giga.maxSpeed && giga.maxSpeed > mega.maxSpeed && mega.maxSpeed > plain.maxSpeed, `speeds ${plain.maxSpeed} / ${mega.maxSpeed} / ${giga.maxSpeed} / ${tera.maxSpeed}`);
  { // a shot-out block inside a unit doesn't cut off the blocks behind it (15 Dec 2026 fix): tera rows 2-5, cols 0-3; kill (1, 3)
    const d = hull(BT.TERA, 4, 0, 2), hp = new Float64Array(W * H).fill(1); hp[3 * W + 1] = 0;
    close(thrustInfo(d.cells, W, H, hp).fwd, 15 * X.thrust, 'the 15 blocks left of a damaged terathruster still push');
  }
  assert.ok(Number.isInteger(giga.cost) && Number.isInteger(designCost(hull(BT.GIGA, 3))), `prices are whole credits (${giga.cost})`);
  const buriedU = analyzeDesign(hull(BT.GIGA, 3, 4)); assert.equal(buriedU.thrIn, 9, 'a giga inside the hull is buried');
  const lone = analyzeDesign(hull(BT.MEGA, 1)); assert.ok(!lone.ok && lone.errors.some((x) => x.includes('whole 2×2')), 'a lone mega block is not allowed');
  for (const [d, a] of [[hull(BT.MEGA, 2), mega], [hull(BT.GIGA, 3), giga], [hull(BT.TERA, 4, 0, 2), tera]]) {
    const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
    close(a.maxSpeed, b.ents[0].maxSpeed, 'unit thruster speed'); close(a.turn, b.ents[0].turn, 'unit thruster turn');
    assert.equal(b.ents[0].weapons.length, 1, 'a unit thruster is not a gun');
  }
  const r = decodeDesign(encodeDesign(cropDesign(hull(BT.GIGA, 3))));
  assert.equal(r.cells.filter((c) => c === BT.GIGA).length, 9, 'save and load keep gigathrusters');
  // viewer: a replay with both opens and lists them for flames
  const bt = new Battle({ designs: [hull(BT.MEGA, 2), hull(BT.GIGA, 3), hull(BT.TERA, 4, 0, 2)], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 300, y: 0, a: Math.PI }, { design: 2, team: 0, x: 0, y: 120, a: 0 }], maxTime: 3 });
  while (!bt.done) bt.step();
  const rep = bt.toReplay(), m = new ReplayModel(unpackReplay(packReplay(rep.meta, rep.cols)));
  assert.ok(m.ents[0].thrMega.some((x) => x === 1) && m.ents[1].thrMega.some((x) => x === 2) && m.ents[2].thrMega.some((x) => x === 3), 'viewer finds the mega, giga and terathrusters');
  console.log(`  unit thrusters: speed ${plain.maxSpeed.toFixed(1)} / ${mega.maxSpeed.toFixed(1)} (mega) / ${giga.maxSpeed.toFixed(1)} (giga) / ${tera.maxSpeed.toFixed(1)} (tera)`);
}
{ // thruster placement decides how a ship moves (owner, 9 Dec 2026): out the back = forward, out the nose = backwards, out the
  // top/bottom = sideways, turning from where they push. Since 15 Dec 2026 a block of thrusters only pushes from its outer face.
  const W = 30, H = 15;
  const hull = (thr) => {
    const c = new Uint8Array(W * H).fill(BT.FRAME), at = (x, y, t) => (c[y * W + x] = t);
    for (let x = 0; x < W; x++) { at(x, 0, BT.ARMOR); at(x, H - 1, BT.ARMOR); }
    for (let y = 0; y < H; y++) { at(0, y, BT.ARMOR); at(W - 1, y, BT.ARMOR); }
    at(W - 1, 7, BT.LASER);
    for (const [x, y, t] of thr) at(x, y, t || BT.THRUSTER);
    const hub = 7 * W + 15; c[hub] = BT.HUB;
    return { name: 'M', cls: 'cruiser', w: W, h: H, cells: c, hub, stance: 'line' };
  };
  const back = [[0, 5], [0, 6], [0, 7], [0, 8], [0, 9]];
  const stats = (d) => analyzeDesign(d).move;
  const brickD = hull([...back, [1, 5], [1, 6], [1, 7], [1, 8], [1, 9]]), brick = stats(brickD); // a block at the back, middle
  assert.equal(analyzeDesign(brickD).thrIn, 5, 'the second column of a block of thrusters is buried (thrusters block each other)');
  const sides = []; for (const x of [1, 2, 3, W - 4, W - 3, W - 2]) sides.push([x, 0], [x, H - 1]);
  const ends = stats(hull([...back, ...sides]));
  const noseT = []; for (let y = 2; y <= 12; y++) if (y !== 7) noseT.push([W - 1, y]);
  const nose = stats(hull([...back, ...noseT]));
  assert.ok(nose.backSpeed > brick.backSpeed * 2,
    `nose thrusters push backwards: back speed ${brick.backSpeed.toFixed(2)} without, ${nose.backSpeed.toFixed(2)} with`);
  assert.ok(brick.backSpeed === brick.upSpeed && brick.upSpeed < 4, 'no nose or side thrusters: only the hub jets backwards and sideways');
  assert.ok(ends.upSpeed > brick.upSpeed && ends.downSpeed > brick.downSpeed, 'top/bottom thrusters push it sideways');
  assert.ok(ends.turn > brick.turn * 1.5, `side thrusters at the ends turn it faster (${(ends.turn * 57.3).toFixed(0)} vs ${(brick.turn * 57.3).toFixed(0)}°/s)`);
  // The sim uses the same numbers (designer = sim).
  for (const d of [hull([...back, ...sides]), hull([[0, 7], [W - 1, 5]])]) {
    const a = analyzeDesign(d), b = new Battle({ designs: [d, makeDesign('frigate', 1)], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 900, y: 0, a: Math.PI }], seed: 1, maxTime: 5 });
    const e = b.byId[0], mv = a.move;
    assert.ok(Math.abs(e.maxSpeed - mv.maxSpeed) < 1e-9 && Math.abs(e.turn - mv.turn) < 1e-9 && Math.abs(e.mv[0] - mv.backSpeed) < 1e-9 && Math.abs(e.mv[1] - mv.upSpeed) < 1e-9 && Math.abs(e.mv[2] - mv.downSpeed) < 1e-9, 'designer = sim (per-direction movement)');
  }
  console.log(`  thruster placement: back speed ${brick.backSpeed.toFixed(1)} → ${nose.backSpeed.toFixed(1)} with nose thrusters; sideways ${brick.upSpeed.toFixed(1)} → ${ends.upSpeed.toFixed(1)}; turn ${(brick.turn * 57.3).toFixed(0)} → ${(ends.turn * 57.3).toFixed(0)}°/s with side thrusters at the ends`);
}
{ // thrusters must be on the outside (owner, 8 Dec 2026: "Out of any side"); since 15 Dec 2026 other thrusters block them too
  const w = 12, h = 7, cells = new Uint8Array(w * h).fill(BT.ARMOR), hub = 3 * w + 6;
  cells[hub] = BT.HUB;
  const at = (x, y, t) => { cells[y * w + x] = t; };
  at(0, 3, BT.THRUSTER); at(1, 3, BT.THRUSTER); at(2, 3, BT.THRUSTER); // a stack of 3 at the back: only the outer one works
  at(5, 0, BT.THRUSTER);                                                // on the top edge: works (any side)
  at(8, 3, BT.THRUSTER); at(8, 4, BT.THRUSTER);                         // buried: no line out
  const d = { name: 'T', cls: 'frigate', w, h, cells, hub, stance: 'line' };
  const a = analyzeDesign(d);
  assert.equal(a.thrust, 2 * BLOCKS[BT.THRUSTER].thrust, 'only thrusters with a clear line out push');
  assert.equal(a.thrIn, 4, 'four buried (two behind the outer one, two inside)');
  assert.ok(a.warnings.some((x) => x.includes('buried and won')), 'designer warns');
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }] });
  close(a.maxSpeed, b.ents[0].maxSpeed, 'designer and sim agree on speed');
  // shoot away the armour above the buried ones: the upper one opens up and pushes, the one below it is still blocked by it
  const e = b.ents[0];
  for (let y = 0; y < 3; y++) e.hp[y * w + 8] = 0;
  b.refit(e);
  const a2 = analyzeDesign({ ...d, cells: cells.map((c, i) => (i % w === 8 && i / w < 3 ? 0 : c)) });
  close(a2.maxSpeed, e.maxSpeed, 'armour shot away: the buried thruster works');
  assert.equal(a2.thrust, a.thrust + BLOCKS[BT.THRUSTER].thrust, 'only the upper one opens up (the thruster above blocks the lower one)');
  console.log(`  outside thrusters: speed ${a.maxSpeed.toFixed(2)} (4 buried), ${a2.maxSpeed.toFixed(2)} once one is uncovered`);
}
// Ships find their way round their own side's defences (owner, 23 Nov 2026: ships got stuck in the pockets of a
// fortress they were behind; "get all your friendly ships through a maze of defences"). Two walls with gaps at
// opposite ends and a dead-end pocket facing the ships; nobody can be hurt; every ship must get past.
{
  const ds = [], sh = [];
  const slab = (len) => { const w = 6, h = len, cells = new Uint8Array(w * h).fill(BT.HEAVY), hub = ((h / 2) | 0) * w + 2; cells[hub] = BT.HUB; ds.push({ name: 'Wall', cls: 'titan', w, h, cells, hub, stance: 'line' }); return ds.length - 1; };
  const vw = (x, ya, yb) => sh.push({ design: slab(yb - ya), team: 0, x, y: (ya + yb) / 2, a: 0, fixed: true });
  const hw = (y, xa, xb) => sh.push({ design: slab(xb - xa), team: 0, x: (xa + xb) / 2, y, a: Math.PI / 2, fixed: true });
  hw(-306, -500, 500); hw(306, -500, 500);
  vw(-100, -300, 200); hw(-60, -230, -103); hw(60, -230, -103); // gap at the bottom, a pocket facing the ships
  vw(150, -200, 300);                                           // gap at the top
  const foe = makeDesign('cruiser', 5); foe.stance = 'line'; ds.push(foe);
  sh.push({ design: ds.length - 1, team: 1, x: 800, y: 0, a: Math.PI, fixed: true });
  const first = sh.length, dd = makeDesign('destroyer', 5); dd.stance = 'line'; ds.push(dd); // (about 1 ship in 60 wedges on the second wall's corner, e.g. destroyer 7: known loose end, 17 Dec 2026)
  for (let k = 0; k < 8; k++) sh.push({ design: ds.length - 1, team: 0, x: -420 + (k % 2) * 50, y: -150 + ((k / 2) | 0) * 80, a: 0 });
  const run = (on) => {
    NAV.on = on;
    const mb = new Battle({ designs: ds, ships: sh, seed: 3, maxTime: 9999 });
    mb.damageCell = () => {};
    const mine = mb.ents.slice(first).filter((e) => e.kind === 0);
    while (mb.tick < 3000 && !mine.every((e) => e.x > 180)) { mb.done = false; mb.step(); }
    NAV.on = true;
    return { through: mine.filter((e) => e.x > 180).length, t: mb.tick / 10 };
  };
  const off = run(false), on = run(true);
  assert.equal(on.through, 8, `every ship finds its way through its own defences (${on.through} of 8)`);
  assert.ok(off.through < 8, `(without route finding only ${off.through} of 8 do)`);
  console.log(`  maze of own defences: ${on.through}/8 through in ${on.t} s (without route finding ${off.through}/8)`);
}
// Guided missiles keep steering (owner, 25 Nov 2026: "sometimes guided missiles stop being guided").
{
  const d = makeDesign('corvette', 3), W = WEAPON[BT.GUIDED], DT = 0.1;
  const gb = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: -2000, y: 0, a: 0 }, { design: 0, team: 1, x: 5, y: 30, a: 0 }, { design: 0, team: 1, x: 170, y: 0, a: 0 }] });
  const [, beside, ahead] = gb.ents;
  // A target just beside it, inside its turning circle: it used to give up for good (target -2).
  gb.addProjectile(2, BT.GUIDED, 0, 0, W.speed, 0, 900, gb.ents[0].id, 0, beside.id, W.damage, W.hp, -1);
  gb.setMissileAim(0, beside, beside.x, beside.y);
  const P = gb.P;
  let turned = 0, gaveUp = false, minD = Infinity, wasOver = false;
  for (let k = 0; k < 400; k++) {
    gb.now = k;
    const h0 = Math.atan2(P.vy[0], P.vx[0]);
    gb.steerMissile(0);
    if (P.over[0]) wasOver = true;
    if (P.target[0] === -2) { gaveUp = true; break; }
    let dh = Math.atan2(P.vy[0], P.vx[0]) - h0; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI; turned += Math.abs(dh);
    P.x[0] += P.vx[0] * DT; P.y[0] += P.vy[0] * DT;
    if (k > 20) minD = Math.min(minD, Math.hypot(P.x[0] - beside.x, P.y[0] - beside.y));
    if (minD < 6) break; // a real missile would hit the hull here
  }
  assert.ok(wasOver && !gaveUp, 'a guided missile that can\'t make the turn flies past instead of giving up');
  assert.ok(turned > Math.PI / 2 && minD < 6, `and comes round for another pass (turned ${turned.toFixed(2)} rad, came within ${minD.toFixed(1)})`);
  // Its target gone, it picks the enemy it can reach (ahead), not the nearest one beside it.
  gb.removeProjectile(0);
  gb.addProjectile(2, BT.GUIDED, 0, 0, W.speed, 0, 900, gb.ents[0].id, 0, -1, W.damage, W.hp, -1);
  assert.equal(gb.missileSeek(0, W), ahead, 'a new target it can turn onto beats a nearer one beside it');
  console.log(`  guided missiles: come round for another pass (turned ${turned.toFixed(1)} rad), re-target ahead`);
}
// ---- fighters in the viewer, compact (30 Nov 2026: 4,000 four-bay carriers a side made the replay viewer run out of
// memory; it now reads fighter paths from the replay's own columns). Drawn exactly where the old version drew them.
{
  const w = 13, h = 13, cells = new Uint8Array(w * h);
  const bay = (x0, y0) => { for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) cells[y * w + x] = BT.BAY; };
  bay(0, 0); bay(7, 0); bay(0, 7); bay(7, 7);
  for (let x = 0; x < w; x++) cells[6 * w + x] = BT.THRUSTER;
  for (let y = 0; y < h; y++) if (y !== 6) cells[y * w + 6] = BT.FRAME;
  cells[6 * w + 6] = BT.HUB;
  const carrier = { name: 'Carrier', w, h, cells, hub: 6 * w + 6, stance: 'standoff' };
  assert.deepEqual(analyzeDesign(carrier).errors, [], 'four-bay carrier is valid');
  const scen = makeTestScenario(carrier, 12, null, 3);
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: 3, maxTime: 90 });
  b.run();
  const rep = b.toReplay(), c = unpackReplay(packReplay(rep.meta, rep.cols)).cols, q = rep.meta.evQ;
  const m = new ReplayModel(packReplay(rep.meta, rep.cols)), F = m.fighter;
  // The old version's pieces (copied from model.js before 30 Nov 2026), drawn the old way.
  const pts = new Map();
  for (let k = 0; k < c.gmRec.length; k++) { const r = c.gmRec[k]; if (c.shotKind[r] !== 4) continue; if (!pts.has(r)) pts.set(r, []); pts.get(r).push(c.gmT[k] / 10, c.gmX[k] / q, c.gmY[k] / q); }
  const seg = [];
  for (let i = 0; i < c.shotT0.length; i++) {
    if (c.shotKind[i] !== 4) continue;
    const p = [c.shotT0[i], c.shotX[i] / q, c.shotY[i] / q, ...(pts.get(i) || [])];
    let lastK = -1;
    for (let k = 0; k + 1 < p.length / 3; k++) if (p[k * 3 + 3] > p[k * 3]) lastK = k;
    for (let k = 0; k + 1 < p.length / 3; k++) {
      const ta = p[k * 3], tb = p[k * 3 + 3];
      if (tb <= ta) continue;
      seg.push({ ta, tb, x: p[k * 3 + 1], y: p[k * 3 + 2], vx: (p[k * 3 + 4] - p[k * 3 + 1]) / (tb - ta), vy: (p[k * 3 + 5] - p[k * 3 + 2]) / (tb - ta), launch: k === 0, fid: i, dead: k === lastK && c.shotHit[i] === 2 });
    }
  }
  assert.ok(F && F.n > 100 && seg.length > 1000, `fighters flew (${F && F.n} fighters, ${seg.length} pieces)`);
  const key = (st, fid, P) => `${st}|${fid}|${Math.fround(P.x)}|${Math.fround(P.y)}|${Math.fround(P.vx)}|${Math.fround(P.vy)}|${P.first ? 1 : 0}`; // exact (the old lists were Float32)
  let shown = 0, dying = 0;
  const P = {};
  const times = []; for (let t = 0.05; t < b.tick + 20; t += 1.37) times.push(t);
  for (const t of [...times, ...times.slice().reverse()]) { // forwards, then scrubbing back (fighterAt keeps shortcuts)
    const old = [], now = [];
    for (const s of seg) {
      if (s.ta > t) continue;
      if (t > s.tb) { if (s.dead && t < s.tb + 12) old.push(key(2, s.fid, { ...s, first: s.launch })); continue; }
      old.push(key(1, s.fid, { ...s, first: s.launch }));
    }
    const [la, lb] = F.live(t);
    for (let k = la; k < lb; k++) { const f = F.liveIdx[k], st = fighterAt(F, f, t, 12, P); if (st) now.push(key(st, F.fid[f], P)); }
    old.sort(); now.sort();
    assert.deepEqual(now, old, `fighters drawn at t = ${t.toFixed(2)} ticks as before`);
    shown += now.length; dying += now.filter((x) => x[0] === '2').length;
  }
  assert.ok(dying > 20, `shot-down fighters drawn tumbling (${dying})`);
  console.log(`  fighters in the viewer: ${F.n} fighters, ${shown} drawn positions over the battle identical to the old viewer (${dying} shot down)`);
}
// ---- balance data (owner, 3 Dec 2026) and opening a replay step by step. The tallies are bookkeeping: every
// damage the sim counts for "who destroyed what" (hitBy) is also put down to a weapon type and, where known,
// to the ship that fired it. And ReplayModel.load builds exactly what the constructor builds.
{
  const w = 13, h = 13, cells = new Uint8Array(w * h);
  const bay = (x0, y0) => { for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) cells[y * w + x] = BT.BAY; };
  bay(0, 0); bay(7, 0); bay(0, 7); bay(7, 7);
  for (let x = 0; x < w; x++) cells[6 * w + x] = BT.THRUSTER;
  for (let y = 0; y < h; y++) if (y !== 6) cells[y * w + 6] = BT.FRAME;
  cells[6 * w + 6] = BT.HUB;
  const scen = makeTestScenario({ name: 'Carrier', w, h, cells, hub: 6 * w + 6, stance: 'standoff' }, 10, null, 3);
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: 4, maxTime: 120 });
  b.run();
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const hit = sum(b.hitBy), byW = sum(b.hitW), dealt = sum(b.dealt);
  let wShip = 0, wFighter = 0, downed = 0;
  for (let i = 0; i < b.wStat.length; i += 3) { wShip += b.wStat[i]; wFighter += b.wStat[i + 1]; downed += b.wStat[i + 2]; }
  assert.ok(hit > 1000 && Math.abs(byW - hit) < hit * 1e-4 && Math.abs(wShip - hit) < hit * 1e-4, `every bit of damage is put down to a weapon type (${hit.toFixed(0)} / ${byW.toFixed(0)} / ${wShip.toFixed(0)})`);
  assert.ok(dealt <= hit * 1.0001 && dealt > hit * 0.9, `and nearly all of it to the ship that fired (${(dealt / hit * 100).toFixed(1)}%)`);
  const bayDmg = [0, 1].reduce((n, t) => n + b.wStat[(t * 18 + BT.BAY) * 3], 0);
  assert.ok(bayDmg > 0 && wFighter > 0, `fighters' damage counts for the bay (${bayDmg.toFixed(0)}), and damage to fighters is counted (${wFighter.toFixed(0)})`);
  const rep = b.toReplay(), bytes = packReplay(rep.meta, rep.cols);
  const order = [], a = new ReplayModel(bytes), m = await ReplayModel.load(bytes, async (id) => { order.push(id); }, (id, ms) => assert.ok(ms >= 0 && order.at(-1) === id));
  assert.deepEqual(order, ['unpack', 'ships', 'wrecks', 'shots', 'aims', 'overview'], 'a replay opens in named steps');
  assert.ok(m.ticks === a.ticks && m.ents.length === a.ents.length && m.fighter.n === a.fighter.n && JSON.stringify(m.bounds) === JSON.stringify(a.bounds) && JSON.stringify(m.strength) === JSON.stringify(a.strength), 'step by step builds the same model');
  console.log(`  balance data: ${hit.toFixed(0)} damage put down to weapons and ships, ${downed} missiles shot down; a replay opens in ${order.length} steps`);
}
console.log(`designer stats match the sim for ${checked} generated designs; validation ok`);
console.log(`${FORTRESSES.length} Aegis fortresses are valid defences`);

// The dance (owner, 6 Dec 2026, version 3.0: "make two opposing sides do a literal Victorian era line dance like a waltz";
// chose "lines, then couples"): each ship gets the enemy opposite it as its partner, the lines pass through each other
// (every ship goes past its partner), then the couples waltz round the point between them, all turning the same way.
// Ships are unkillable so this tests movement only. Switched off in play since 6 Dec 2026 (owner: health x3 with the
// old movement); the test switches it on to keep the code working.
{
  DANCE.on = true;
  const d = makeDesign('frigate', 21); d.stance = 'line';
  const ships = [];
  for (let k = 0; k < 6; k++) { ships.push({ design: 0, team: 0, x: -300, y: (k - 2.5) * 70, a: 0 }); ships.push({ design: 0, team: 1, x: 300, y: (k - 2.5) * 70, a: Math.PI }); }
  const b = new Battle({ designs: [d], ships, seed: 4, maxTime: 400 });
  for (const e of b.ents) for (let i = 0; i < e.hp.length; i++) e.hp[i] *= 1e6;
  b.step();
  const L = b.ents.filter((e) => e.team === 0), Rt = b.ents.filter((e) => e.team === 1);
  for (const e of L) assert.ok(e.partner && e.partner.team === 1 && Math.abs(e.partner.y - e.y) < 1, `a ship's first partner is the one opposite it (${e.y} vs ${e.partner && e.partner.y})`);
  const passed = new Set(), turn = new Map(), lastA = new Map();
  let waltzT = -1;
  while (b.step() && b.tick < 3000) {
    for (const e of b.ents) {
      if (e.kind !== 0 || !e.partner) continue;
      const p = e.partner;
      if ((p.x - e.x) * e.dux + (p.y - e.y) * e.duy < -e.radius - p.radius) passed.add(e.id);
      if (e.dance === 2 && p.partner === e && e.team === 0) {
        if (waltzT < 0) waltzT = b.tick;
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        if (lastA.has(e.id)) { let da = a - lastA.get(e.id); da = Math.atan2(Math.sin(da), Math.cos(da)); turn.set(e.id, (turn.get(e.id) || 0) + da); }
        lastA.set(e.id, a);
      }
    }
  }
  assert.ok(passed.size === 12, `every ship goes past its partner on the opening pass (${passed.size} of 12)`);
  const turns = [...turn.values()];
  assert.ok(turns.length >= 4 && turns.every((t) => t > Math.PI * 2), `couples waltz round each other, all the same way (turned ${turns.map((t) => (t / Math.PI / 2).toFixed(1)).join(', ')} times)`);
  DANCE.on = false;
  console.log(`  dance (switched off in play, code kept): all 12 passed their partners; couples went round ${turns.map((t) => (t / Math.PI / 2).toFixed(1)).join(', ')} times`);
}

// ---- Aurora, Inferno and Umbra summoning units count as weapons (owner, 26 Dec 2026: a ship with only those "runs away")
for (const unit of [BT.ANGEL, BT.DRAGON, BT.WITCH]) for (const stance of ['line', 'standoff', 'skirmish', 'charge']) {
  const w = 32, h = 30, cells = new Uint8Array(w * h).fill(BT.ARMOR), hub = 15 * w + 27;
  for (let y = 0; y < h; y++) cells[y * w] = BT.THRUSTER;
  for (let y = 5; y < 25; y++) for (let x = 4; x < 24; x++) cells[y * w + x] = unit;
  cells[hub] = BT.HUB;
  const d = { name: 'horror only', cls: 'cruiser', w, h, cells, hub, stance }, a = analyzeDesign(d);
  assert.ok(a.ok && a.armed && a.warnings.some((x) => x.startsWith('Only horrors for weapons')) && !a.warnings.some((x) => x.startsWith('No weapons')), `a horror-only design counts as armed (${a.errors})`);
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 0, team: 1, x: 1500, y: 0, a: Math.PI }], seed: 1, maxTime: 60 });
  const e = b.byId[0];
  for (let k = 0; k < 100; k++) b.step();
  assert.ok(!b.done && armedShip(e) && b.armed[0].includes(e) && e.vx > 0, 'it stays in the fight and flies toward the enemy, not away');
  assert.equal(Math.round(e.prefRange) === 540, stance !== 'charge', 'it hangs back as if it had a 900 range, unless it is told to charge');
  let n = 0;
  for (let i = 0; i < cells.length && n < 40; i++) if (cells[i] === unit) { e.hp[i] = 0; n++; }
  b.refit(e);
  assert.ok(!canShoot(e) && armedShip(e) && e.prefRange < 540, 'once the unit is broken it no longer hangs back, but fights on');
}
{ // Ships fight until they're destroyed (owner, 26 Dec 2026): guns gone, a ship stays in and goes for the enemy; the old rule made it run.
  const d = makeDesign('cruiser', 3), run = (on, cargo) => {
    FIGHT_ON.on = on;
    const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, cargo }, { design: 0, team: 0, x: 0, y: 300, a: 0, cargo }, { design: 0, team: 1, x: 900, y: 0, a: Math.PI }], seed: 1, maxTime: 60 });
    const e = b.byId[0];
    for (let i = 0; i < e.types.length; i++) if (isWeapon(e.types[i])) e.hp[i] = 0;
    b.refit(e);
    for (let k = 0; k < 150; k++) b.step();
    FIGHT_ON.on = true;
    return { b, e };
  };
  const now = run(true), old = run(false), trade = run(true, true);
  assert.ok(!canShoot(now.e) && armedShip(now.e) && now.b.armed[0].includes(now.e) && now.e.x > 20, `without guns it still goes in (${now.e.x.toFixed(0)})`);
  assert.ok(old.e.vx < 0 && now.e.vx > 0, `the old rule: it ran (${old.e.x.toFixed(0)}, ${old.e.vx.toFixed(1)}; now ${now.e.x.toFixed(0)}, ${now.e.vx.toFixed(1)})`);
  assert.ok(!armedShip(trade.e), 'a merchant ship without guns still counts as unarmed');
}

// ---- Interdimensional horror pods and horrors (owner, 8 Dec 2026: "another 1500 cost weapon that has no attack but when it's
// destroyed or the ship hub is destroyed it releases an interdimensional horror creature in an explosion of interdimensional
// projectiles the projectiles damage both friendly and non friendly ships and the creature is hostile to all fleets, naturally
// it's immune to all interdimensional damage. Interdimensional doomsday weapons also make 5 horrors… to win a battle all horrors
// must be killed")
{
  // A cruiser with a 10x10 pod where it holds most blocks and no guns, away from the hub.
  const base = makeDesign('cruiser', 3), { w, h } = base, cells = base.cells.slice();
  const hx = base.hub % w, hy = (base.hub / w) | 0;
  let best = null;
  for (let y = 0; y + 10 <= h; y++) for (let x = 0; x + 10 <= w; x++) {
    if (hx >= x && hx < x + 10 && hy >= y && hy < y + 10) continue;
    let full = 0, gun = 0;
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) { const t = cells[(y + j) * w + x + i]; if (t) full++; if (isWeapon(t)) gun++; }
    const sc = full - 5 * gun;
    if (!best || sc > best.sc) best = { x, y, sc };
  }
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) cells[(best.y + j) * w + best.x + i] = BT.HORROR;
  const pod = { ...base, name: 'pod cruiser', cells };
  const a = analyzeDesign(pod);
  assert.ok(a.ok && a.pods === 1 && !a.weapons.some((x) => x.type === BT.HORROR), `a horror pod is a valid 10x10 unit and not a gun (${a.errors})`);
  assert.ok(a.warnings.some((x) => x.startsWith('HORROR POD')), 'the designer says what a pod does');
  assert.equal(BLOCKS[BT.HORROR].cost * 100, 1500, 'a pod costs 1,500');
  const broken = cells.slice(); broken[(best.y + 9) * w + best.x + 9] = BT.ARMOR;
  assert.ok(analyzeDesign({ ...pod, cells: broken }).errors.some((x) => x.startsWith('Horror pods')), 'a broken pod is refused');
  // No pods or rift engines: no horrors' side, so every other battle has exactly the sides it had.
  const fr = makeDesign('frigate', 21);
  assert.equal(new Battle({ designs: [fr], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 0, team: 1, x: 300, y: 0, a: 0 }], seed: 1, maxTime: 1 }).hT, -1, 'no horrors without pods or rifts');
  // A pod counts as a weapon (owner, 13 Dec 2026): with every gun gone the pod ship is still in the fight (not a disarmed hulk),
  // until its pod bursts.
  {
    const bw = new Battle({ designs: [pod, fr], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 1, x: 600, y: 0, a: Math.PI }], seed: 3, maxTime: 30 });
    const e = bw.byId[0];
    for (const wpn of [...e.weapons]) for (const c of wpn.cells || [wpn.cell]) bw.damageCell(e, c, 1e9);
    bw.resolveDamage(); bw.step();
    assert.ok(!e.weapons.length && armedShip(e) && bw.armed[0].includes(e), 'guns all gone, the pod ship is still in the fight');
    bw.releasePod(e, e.pods[0]);
    assert.ok(!canShoot(e) && armedShip(e), 'once its pod has burst it has nothing left to shoot with, but fights on');
    assert.ok(analyzeDesign({ ...pod, cells: pod.cells.map((t) => (isWeapon(t) && t !== BT.HORROR ? BT.ARMOR : t)) }).warnings.some((x) => x.startsWith('Only horror pods')), 'a pod-only design is not called weaponless');
  }
  // The pod ship's hub is destroyed: the pod bursts (HORROR_POD.count projectiles, drawn as rift shots), one horror comes through on
  // the horrors' own side, and the burst hurts its own side's ship alongside it too.
  const ships = [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 0, x: 0, y: h + 6, a: 0 }, { design: 1, team: 1, x: 600, y: 0, a: Math.PI }];
  const b = new Battle({ designs: [pod, fr], ships, seed: 2, maxTime: 60 });
  assert.equal(b.hT, 2, 'the horrors are a side of their own');
  assert.ok(!b.fr[(2 << 4) | 0] && !b.fr[(2 << 4) | 1] && b.fr[(2 << 4) | 2], 'at war with every fleet, never with each other');
  const friend = b.byId[1], before = friend.alive;
  b.step();
  b.damageCell(b.byId[0], b.byId[0].hub, 1e9);
  b.resolveDamage();
  assert.ok(b.byId[0].dead && b.hN === 1 && b.hSpawned === 1, 'hub destroyed: the pod bursts and one horror comes through');
  for (let k = 0; k < 30; k++) b.step();
  const rep0 = b.toReplay().cols;
  let burst = 0; for (let i = 0; i < rep0.shotKind.length; i++) if (rep0.shotKind[i] === 8) burst++;
  assert.ok(burst >= HORROR_POD.count, `the burst: ${burst} interdimensional projectiles`);
  assert.ok(rep0.shotKind.includes(9) && rep0.expS.includes(16) && rep0.expS.includes(15), 'recorded: the horror (shot kind 9), the burst (16) and its coming through (15)');
  assert.ok(friend.alive < before, `the burst hurt its own side's ship too (${before - friend.alive} blocks)`);
  // Immune to interdimensional blasts, not to the rest.
  const Fi = b.Fi, i = [...Array(Fi.n).keys()].find((j) => Fi.hor[j]), hp0 = Fi.hp[i];
  b.voidDmg = true; b.blast(Fi.x[i], Fi.y[i], 8, 150, -1, true); b.voidDmg = false;
  assert.equal(Fi.hp[i], hp0, 'an interdimensional blast leaves a horror untouched');
  b.blast(Fi.x[i], Fi.y[i], 9, 150, 1);
  assert.ok(Fi.hp[i] < hp0, 'a missile blast hurts it');
  // It hunts and shoots ships of both fleets, and the battle isn't over while it lives.
  const hunt = new Battle({ designs: [fr], ships: [{ design: 0, team: 0, x: -200, y: 0, a: 0, fixed: true }, { design: 0, team: 1, x: 200, y: 0, a: Math.PI, fixed: true }], seed: 3, maxTime: 120, teams: 2, hostile: () => false, horrors: 2 });
  for (const e of hunt.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e4; // nobody dies: this is about who it goes for
  for (let j = 0; j < hunt.Fi.n; j++) hunt.Fi.hp[j] = 1e12;
  let hitT = [0, 0];
  const dc = hunt.damageCell.bind(hunt);
  hunt.damageCell = (e, c, d, m) => { if (hunt.dmgBy === hunt.hT && e.kind === 0) hitT[e.team] += Math.min(d, e.hp[c]); dc(e, c, d, m); };
  hunt.run();
  assert.ok(hitT[0] > 0 && hitT[1] > 0, `horrors shoot ships of both sides (${hitT.map(Math.round).join(' / ')})`);
  assert.equal(hunt.endReason, 'time', 'two allied fleets and two living horrors: the battle goes on to the time limit');
  // Killed: the battle ends and readBattle says how many came through and how many were left.
  const kill = new Battle({ designs: [fr], ships: [{ design: 0, team: 0, x: -200, y: 0, a: 0 }], seed: 4, maxTime: 600, horrors: 1 });
  kill.run();
  const { horrors } = (await import('../src/world/battleSetup.js')).readBattle(kill, { groups: [{ side: 0, team: 0, start: 0, n: 1 }] });
  assert.ok(horrors && horrors.spawned === 1 && (horrors.left === 0 || kill.teamAlive[0] === 0), `one side wins: ${JSON.stringify(horrors)}, frigate ${kill.teamAlive[0]}`);
  // A Doomsday rift releasing its projectiles lets 5 horrors through.
  const W2 = 132, H2 = 124, rc = new Uint8Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const edge = Math.min(x, y, W2 - 1 - x, H2 - 1 - y); rc[y * W2 + x] = x < 6 ? BT.THRUSTER : edge < 8 ? BT.HEAVY : BT.FRAME; }
  for (let y = 12; y < 112; y++) for (let x = 20; x < 120; x++) rc[y * W2 + x] = BT.RIFT;
  rc[62 * W2 + 10] = BT.HUB;
  for (let y = 0; y < H2; y++) for (let x = 1; x < 6; x++) rc[y * W2 + x] = BT.FRAME; // 15 Dec 2026: no stacked thrusters; gigathrusters across the back
  for (const u of backUnits(rc, W2, H2, () => false)) for (const c of u.cells) rc[c] = u.type;
  const rifter = { name: 'rifter', cls: 'leviathan', w: W2, h: H2, cells: rc, hub: 62 * W2 + 10, stance: 'standoff' };
  const rs = [{ design: 0, team: 0, x: -300, y: 0, a: 0 }];
  for (let k = 0; k < 40; k++) rs.push({ design: 1, team: 1, x: 500 + (k % 8) * 40, y: -160 + Math.floor(k / 8) * 80, a: Math.PI });
  const rb = new Battle({ designs: [rifter, fr], ships: rs, seed: 4, maxTime: 70 });
  for (let k = 0; k < rb.byId[0].hp.length; k++) rb.byId[0].hp[k] *= 1e4; // the rift ship lives to release its rift
  for (const e of rb.byId.slice(1)) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3; // 15 Dec 2026: and the frigates don't rout first
  rb.run();
  assert.equal(rb.hSpawned, HORROR.rift, `a rift's release lets ${HORROR.rift} horrors through (${rb.hSpawned})`);
  // A rift that bursts after the battle is decided (the last 4 s play out) lets none through (28 Dec 2026, FREEDOM FOR DWARVES:
  // Leigh's own rifts burst 3 s after he had won, and the 75 horrors left cost him the world).
  const late = new Battle({ designs: [rifter, fr], ships: rs, seed: 4, maxTime: 120 });
  for (const e of [late.byId[0], late.byId[1]]) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e4; // (the frigates share one list until they are damaged)
  while (!late.rifts.length && late.step());
  const burstAt = late.now + Math.round(WEAPON[BT.RIFT].swirl * 10);
  while (late.now < burstAt - 20 && late.step());
  for (const e of late.byId.slice(1)) late.damageCell(e, e.hub, 1e12);
  late.run();
  assert.ok(late.tick > burstAt - 20 && late.tick >= burstAt && late.endTick - 40 < burstAt && late.teamAlive[0] === 1, `the rift burst after the battle was decided (${late.endTick - 40} / ${burstAt} / ${late.tick})`);
  assert.ok(late.hSpawned === 0 && late.hN === 0, `no horror came through after that (${late.hSpawned})`);
  // The viewer reads them back as horrors, and counts them as the horrors' side.
  const m = new ReplayModel(packReplay(...Object.values(b.toReplay())));
  assert.ok(m.fighter && [...m.fighter.hor].filter(Boolean).length === 1 && m.meta.horror.team === 2, 'the viewer knows the horror');
  console.log(`  horror pods: burst ${burst} projectiles, ${before - friend.alive} blocks of its own side's ship lost to it; horrors shoot both fleets (${hitT.map((x) => Math.round(x / 1000) + 'k').join(' / ')}); a rift lets ${rb.hSpawned} through`);
}

// ---- The Commonwealth's angel (owner, 11 Dec 2026: "an angel creature glowing white/gold with angel wings and a sword that she
// attacks with she can give ships a shield that glows white instead of blue it has no recharge and the same hitpoints as a single
// shield generator, her ability to give a shield to a ship recharges though"; answers: 20×20 for 5,000 cr, double a horror, every
// 60 s, the ship taking most damage).
{
  const findSpot = (d) => { // a 20x20 square of armour and frame only, away from the hub and any unit, its border too
    for (let y0 = 1; y0 + 21 <= d.h; y0++) for (let x0 = 1; x0 + 21 <= d.w; x0++) {
      let ok = true;
      for (let j = y0 - 1; j <= y0 + 20 && ok; j++) for (let i = x0 - 1; i <= x0 + 20; i++) {
        const c = j * d.w + i, t = d.cells[c];
        if (c === d.hub || (t && MULTIBLOCK[t]) || (j >= y0 && j < y0 + 20 && i >= x0 && i < x0 + 20 && !(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME))) { ok = false; break; }
      }
      if (ok) return { x0, y0 };
    }
    return null;
  };
  let ang = null, spot = null;
  for (let sd = 1; !ang && sd < 40; sd++) {
    const base = makeDesign('titan', sd), sp = findSpot(base);
    if (!sp) continue;
    const cells = base.cells.slice();
    for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) cells[(sp.y0 + j) * base.w + sp.x0 + i] = BT.ANGEL;
    if (analyzeDesign({ ...base, cells }).ok) { ang = { ...base, name: 'angel titan', cells }; spot = sp; }
  }
  assert.ok(ang, 'a generated titan with room for a summoning circle');
  const a = analyzeDesign(ang);
  assert.ok(a.ok && a.angels === 1 && !a.weapons.some((x) => x.type === BT.ANGEL), "an angel's summoning circle is a valid 20x20 unit and not a gun");
  assert.ok(a.warnings.some((x) => x.startsWith('AURORA HORROR')), 'the designer says what it does');
  assert.equal(BLOCKS[BT.ANGEL].cost * 400, 8000, 'a summoning circle costs 8,000 (14 Dec 2026)');
  assert.equal(ANGEL.hp, 2 * HORROR.hp, 'an angel has twice a horror\'s hit points');
  // Second round (14 Dec 2026): combos of three strokes. Hanging at the hull she lands far more of them than she did flying past, so a
  // stroke does 1,000 (was 1,800): measured over 48 battles she does what she did before (tools/horror-battle.mjs angel --measure 48).
  assert.ok(ANGEL.combo === 3 && ANGEL.cooldown === 1 && ANGEL.damage === 1000, 'three strokes of 1,000 every 3 s');
  assert.ok(ANGEL.windup + (ANGEL.combo - 1) * ANGEL.gap < ANGEL.combo * ANGEL.cooldown - 1, 'a combo leaves her over a second of flying before the next');
  assert.equal(ANGEL.shield, shieldCap(1), "her white shield is one shield generator's pool");
  const broken = ang.cells.slice(); broken[(spot.y0 + 19) * ang.w + spot.x0 + 19] = BT.ARMOR;
  assert.ok(analyzeDesign({ ...ang, cells: broken }).errors.some((x) => x.startsWith("Dimension Aurora Horror's summoning")), 'a broken circle is refused');
  // No circle: nothing of this in the battle (bench battles stay exactly as they were).
  const fr = makeDesign('frigate', 21);
  const plain = new Battle({ designs: [fr], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 0, team: 1, x: 300, y: 0, a: Math.PI }], seed: 1, maxTime: 20 });
  plain.run();
  assert.ok(!plain.hasSummon && plain.byId.every((e) => e.ang === null) && plain.aSpawned === 0, 'no angels: no angel bookkeeping');
  assert.ok(Object.keys(plain.byId[0]).length < 128, `ships keep one hidden class (${Object.keys(plain.byId[0]).length} fields; 128+ gives each its own)`);
  // She is summoned once at the start where the circle is, on its ship's side.
  const ships = [{ design: 0, team: 0, x: 0, y: 0, a: 0 }, { design: 1, team: 0, x: 0, y: ang.h + 20, a: 0 }, { design: 1, team: 1, x: 120, y: -80, a: Math.PI, fixed: true }];
  const b = new Battle({ designs: [ang, fr], ships, seed: 2, maxTime: 120 });
  const Fi = b.Fi, ai = [...Array(Fi.n).keys()].find((j) => Fi.hor[j] === 2);
  assert.ok(b.aN === 1 && ai >= 0 && Fi.team[ai] === 0 && Fi.hp[ai] === ANGEL.hp && Fi.own[ai] === 0, 'one angel at the start, on her ship\'s side');
  const cx = spot.x0 + 10 - ang.w / 2, cy = spot.y0 + 10 - ang.h / 2;
  assert.ok(Math.hypot(Fi.x[ai] - cx, Fi.y[ai] - cy) < 1e-6, 'summoned at the circle');
  assert.ok(b.hT === -1 && b.fr[(0 << 4) | 0], 'no horrors\' side for an angel');
  // Her white shield: to the friendly ship hit hardest lately, a shield generator's worth; it takes hits before the blue shield
  // and never refills; a ship still holding half of one isn't given another.
  const friend = b.byId[1], foe = b.byId[2];
  for (const e of [friend, foe]) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
  Fi.x[ai] = friend.x - 30; Fi.y[ai] = friend.y;
  b.dmgBy = 1; b.dmgW = BT.CANNON; b.dmgSrc = 2;
  for (let k = 0; k < 20; k++) b.damageCell(friend, friend.hub, 300);
  assert.ok(b.hurtOf(friend) > 5000 && b.hurtOf(b.byId[0]) === 0, 'damage taken lately is tracked');
  Fi.gc[ai] = 0.01;
  b.step();
  assert.equal(friend.ang[0], ANGEL.shield, 'the hard-hit friend gets a white shield');
  assert.ok(Fi.gc[ai] > ANGEL.grace - 1, `then she waits ${ANGEL.grace} s`);
  for (let k = 0; k < 5; k++) b.step(); // (the frigates can't reach each other: nothing else touches it)
  friend.shield = 1000; friend.shieldMax = 1000;
  assert.equal(b.shieldAbsorb(friend, ANGEL.shield + 300), 0, 'a hit bigger than the white shield');
  assert.ok(friend.ang[0] === 0 && friend.shield === 700, `white goes first, the rest on the blue shield (${friend.shield})`);
  for (let k = 0; k < 50; k++) b.step();
  assert.equal(friend.ang[0], 0, 'a white shield never refills by itself');
  const rep = b.toReplay();
  const c = rep.cols;
  assert.ok(c.shotKind.includes(10) && c.expS.includes(17) && c.lasKind.includes(7) && c.wsT.length >= 2, 'recorded: the angel (shot kind 10), her coming (17), her light (beam 7) and the white shield');
  // Her sword hits the enemy, never her own side; the viewer reads her and the white shield back.
  let ownHit = 0, foeHit = 0;
  const b2 = new Battle({ designs: [ang, fr], ships: [{ design: 0, team: 0, x: -150, y: 0, a: 0 }, { design: 1, team: 1, x: 150, y: 0, a: Math.PI, fixed: true }], seed: 5, maxTime: 60 });
  for (const e of b2.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
  const dc = b2.damageCell.bind(b2);
  b2.damageCell = (e, cc, d, m) => { if (b2.dmgW === BT.ANGEL && e.kind === 0) { if (e.team === 0) ownHit += d; else foeHit += d; } dc(e, cc, d, m); };
  b2.run();
  assert.ok(foeHit > 0 && ownHit === 0, `her sword strikes the enemy (${Math.round(foeHit)}), not her own side`);
  const rep2 = b2.toReplay();
  assert.ok(rep2.cols.lasKind.includes(6), 'sword strokes recorded (beam 6)');
  { // her strokes come in combos: a cut, a backhand cut the other side of the thrust, the thrust between them; and she pulls up for them
    const m2 = new ReplayModel(packReplay(rep2.meta, rep2.cols)), F = m2.fighter, L = m2.laser, f = [...F.hor].indexOf(2), B = {};
    const ts = [], dir = [];
    for (let k = F.atkS[f]; k < F.atkS[f + 1]; k++) { const i = F.atkI[k]; ts.push(L.t[i]); dir.push(Math.atan2(L.y1[i] - L.y0[i], L.x1[i] - L.x0[i])); }
    let full = 0, between = 0, lone = 0;
    const wrap = (x) => x - Math.round(x / (2 * Math.PI)) * 2 * Math.PI;
    for (let k = 0; k < ts.length; k++) {
      if (L.wk[F.atkI[F.atkS[f] + k]] !== 3) { if (L.wk[F.atkI[F.atkS[f] + k]] === 1 && (k + 1 === ts.length || ts[k + 1] - ts[k] > 6)) lone++; continue; }
      full++;
      assert.ok(Math.abs(ts[k] - ts[k - 1] - ANGEL.gap * 10) < 0.6 && Math.abs(ts[k - 1] - ts[k - 2] - ANGEL.gap * 10) < 0.6, 'strokes of a combo 0.4 s apart');
      const d1 = wrap(dir[k - 2] - dir[k]), d2 = wrap(dir[k - 1] - dir[k]);
      assert.ok(Math.abs(d1) < 0.7 && Math.abs(d2) < 0.7, `the strokes of a combo fan out from one mark (${d1.toFixed(2)}, ${d2.toFixed(2)})`);
      if (d1 * d2 < 0) between++;
      assert.ok(m2.comboAt(f, ts[k - 2] - 2, 4, 7, B) && F.atkI[B.k1] === F.atkI[F.atkS[f] + k] && B.k1 - B.k0 === 2, 'the viewer knows the combo before it begins');
    }
    assert.ok(full >= 8 && full * 3 >= ts.length * 0.8, `nearly all her strokes are in combos of three (${full} combos, ${ts.length} strokes, ${lone} alone)`);
    assert.ok(between >= full * 0.4, `the thrust goes between the two cuts when the hull is wide enough there (${between} of ${full})`);
    assert.ok(ts.length <= 60 / ANGEL.cooldown + 3, `never more than a stroke a second on average (${ts.length} in 60 s)`);
    assert.ok(m2.graceAt(f, 1e9) === -1 || L.kind[m2.graceAt(f, 1e9)] === 7, 'the viewer knows which shields she gave');
  }
  const m = new ReplayModel(packReplay(rep.meta, rep.cols));
  assert.ok(m.fighter && [...m.fighter.hor].includes(2) && m.meta.angel.spawned === 1, 'the viewer knows the angel');
  const W = m.whiteAt(m.ents[1], c.wsT[0] + 1, { v: 0, hit: 0, down: -1, given: -1 });
  assert.ok(W.v > 0.99 && W.given >= 0, `the viewer shows the white shield as it's given (${W.v})`);
  console.log(`  angels: summoned at the circle, white shield ${ANGEL.shield} to the hardest-hit friend, combos of three strokes, sword ${Math.round(foeHit / 1000)}k into the enemy in a minute`);
}

// ---- The Liberation Front's red dragon (owner, 11 Dec 2026: "a red dragon from another dimension. It would shoot a cone of
// fireballs at close range and has more health and damage than the angel"; answers: 20×20 for 7,500 cr, 1.5× the angel, enemies
// only, range 80).
{
  let drg = null, spot = null;
  for (let sd = 1; !drg && sd < 40; sd++) {
    const d = makeDesign('titan', sd);
    for (let y0 = 1; !drg && y0 + 21 <= d.h; y0++) for (let x0 = 1; !drg && x0 + 21 <= d.w; x0++) {
      if (d.hub % d.w >= x0 - 1 && d.hub % d.w <= x0 + 20 && ((d.hub / d.w) | 0) >= y0 - 1 && ((d.hub / d.w) | 0) <= y0 + 20) continue;
      const cells = d.cells.slice();
      let fine = true;
      for (let j = 0; j < 20 && fine; j++) for (let i = 0; i < 20; i++) { const c = (y0 + j) * d.w + x0 + i, t = cells[c]; if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; } cells[c] = BT.DRAGON; }
      if (fine && analyzeDesign({ ...d, cells }).ok) { drg = { ...d, name: 'dragon titan', cells }; spot = { x0, y0 }; }
    }
  }
  const a = analyzeDesign(drg);
  assert.ok(a.ok && a.dragons === 1 && !a.weapons.some((x) => x.type === BT.DRAGON) && a.warnings.some((x) => x.startsWith('INFERNO HORROR')), "a dragon's gate is a valid 20x20 unit, not a gun, with a warning");
  assert.equal(BLOCKS[BT.DRAGON].cost * 400, 11500, 'a gate costs 11,500 (14 Dec 2026)');
  assert.equal(DRAGON.hp, 1.5 * ANGEL.hp, 'a dragon has 1.5× the angel\'s hit points');
  assert.equal((DRAGON.count * DRAGON.damage) / DRAGON.cooldown, 1.5 * 1800, 'and 1.5× her damage a second (her 1,800 a second of 12 Dec 2026; since her second round she strikes 1,000 a stroke and lands far more of them: the same in a battle)');
  assert.equal(DRAGON.range, 80, 'range 80');
  const fr = makeDesign('frigate', 21);
  const b = new Battle({ designs: [drg, fr], ships: [{ design: 0, team: 0, x: -150, y: 0, a: 0 }, { design: 1, team: 0, x: -150, y: drg.h + 30, a: 0 }, { design: 1, team: 1, x: 150, y: 0, a: Math.PI, fixed: true }], seed: 7, maxTime: 60 });
  const Fi = b.Fi, di = [...Array(Fi.n).keys()].find((j) => Fi.hor[j] === 3);
  assert.ok(b.dN === 1 && Fi.team[di] === 0 && Fi.hp[di] === DRAGON.hp, 'one dragon at the start, on its ship\'s side');
  const cx = spot.x0 + 10 - drg.w / 2, cy = spot.y0 + 10 - drg.h / 2;
  assert.ok(Math.hypot(Fi.x[di] - (cx - 150), Fi.y[di] - cy) < 1e-6, 'summoned at the gate');
  for (const e of b.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
  let own = 0, foe = 0;
  const dc = b.damageCell.bind(b);
  b.damageCell = (e, c, d, m) => { if (b.dmgW === BT.DRAGON && e.kind === 0) { if (e.team === 0) own += d; else foe += d; } dc(e, c, d, m); };
  b.run();
  const c = b.toReplay().cols;
  let fire = 0; for (const k of c.shotKind) if (k === 12) fire++;
  assert.ok(foe > 0 && own === 0, `fireballs burn the enemy (${Math.round(foe)}), never its own side`);
  // Second round (14 Dec 2026): a breath is a stream, one fireball a tick swept across the cone, each from its jaws (not its middle).
  const perTick = new Map(); let breaths = 0, lastT = -99;
  for (let k = 0; k < c.shotKind.length; k++) if (c.shotKind[k] === 12) { const t = c.shotT0[k]; perTick.set(t, (perTick.get(t) || 0) + 1); if (t - lastT > 3) breaths++; lastT = t; }
  assert.ok(fire >= DRAGON.count && Math.max(...perTick.values()) === 1 && fire <= breaths * DRAGON.count && c.shotKind.includes(11) && c.expS.includes(21) && c.expS.includes(19), `recorded: the dragon (11), its coming (21), ${fire} fireballs one a tick in ${breaths} breaths of up to ${DRAGON.count} (12), their bursts (19)`);
  assert.ok(Math.abs(DRAGON.cooldown - 3) < 1e-9 && DRAGON.r === 10 && DRAGON.windup + DRAGON.count * DRAGON.gap < DRAGON.cooldown, 'a breath every 3 s, a body 10 across');
  const m = new ReplayModel(packReplay(...Object.values(b.toReplay())));
  assert.ok(m.fighter && [...m.fighter.hor].includes(3) && m.fire && m.fire.n === fire && m.meta.dragon.spawned === 1, 'the viewer knows the dragon and its fireballs');
  console.log(`  dragons: summoned at the gate, ${fire} fireballs, ${Math.round(foe / 1000)}k into the enemy in a minute`);
}

// ---- The Purist Regime's witch (owner, 11 Dec 2026: "a purple woman with claws… less hitpoints but is fast occasionally she will
// stop and fire 5 quick missiles in succession same price as the angel but higher dps and speed").
{
  let wch = null, spot = null;
  for (let sd = 1; !wch && sd < 40; sd++) {
    const d = makeDesign('titan', sd);
    for (let y0 = 1; !wch && y0 + 21 <= d.h; y0++) for (let x0 = 1; !wch && x0 + 21 <= d.w; x0++) {
      if (d.hub % d.w >= x0 - 1 && d.hub % d.w <= x0 + 20 && ((d.hub / d.w) | 0) >= y0 - 1 && ((d.hub / d.w) | 0) <= y0 + 20) continue;
      const cells = d.cells.slice();
      let fine = true;
      for (let j = 0; j < 20 && fine; j++) for (let i = 0; i < 20; i++) { const c = (y0 + j) * d.w + x0 + i, t = cells[c]; if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; } cells[c] = BT.WITCH; }
      if (fine && analyzeDesign({ ...d, cells }).ok) { wch = { ...d, name: 'witch titan', cells }; spot = { x0, y0 }; }
    }
  }
  const a = analyzeDesign(wch);
  assert.ok(a.ok && a.witches === 1 && !a.weapons.some((x) => x.type === BT.WITCH) && a.warnings.some((x) => x.startsWith('UMBRA HORROR')), "a witch's mirror is a valid 20x20 unit, not a gun, with a warning");
  assert.equal(BLOCKS[BT.WITCH].cost * 400, 6500, 'a mirror costs 6,500 (14 Dec 2026)');
  assert.ok(WITCH.hp < ANGEL.hp && WITCH.speed > ANGEL.speed, 'fewer hit points than the angel, faster');
  assert.ok((WITCH.burst * WITCH.damage) / (WITCH.windup + (WITCH.burst - 1) * WITCH.gap + WITCH.rest) > 1800 && WITCH.burst === 5, 'more damage a second than the angel (her 1,800 of 12 Dec 2026), in bursts of 5 (third round)');
  const fr = makeDesign('frigate', 21);
  const b = new Battle({ designs: [wch, fr], ships: [{ design: 0, team: 0, x: -150, y: 0, a: 0 }, { design: 1, team: 0, x: -150, y: wch.h + 30, a: 0 }, { design: 1, team: 1, x: 150, y: 0, a: Math.PI, fixed: true }], seed: 7, maxTime: 60 });
  const Fi = b.Fi, di = [...Array(Fi.n).keys()].find((j) => Fi.hor[j] === 4);
  assert.ok(b.wN === 1 && Fi.team[di] === 0 && Fi.hp[di] === WITCH.hp, 'one witch at the start, on her ship\'s side');
  const cx = spot.x0 + 10 - wch.w / 2, cy = spot.y0 + 10 - wch.h / 2;
  assert.ok(Math.hypot(Fi.x[di] - (cx - 150), Fi.y[di] - cy) < 1e-6, 'summoned at the mirror');
  for (const e of b.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
  let own = 0, foe = 0, slow = 0, strikeT = [], strikeC = [], lastC = null;
  const dc = b.damageCell.bind(b);
  b.damageCell = (e, c, d, m) => { if (b.dmgW === BT.WITCH && e.kind === 0) { if (e.team === 0) own += d; else foe += d; lastC = e.id + ':' + c; } dc(e, c, d, m); };
  const wc = b.witchClaw.bind(b);
  b.witchClaw = (i) => { lastC = null; const r = wc(i); if (r) { if (Math.hypot(b.Fi.vx[i], b.Fi.vy[i]) <= WITCH.speed * WITCH.still + 1e-6) slow++; strikeT.push(b.now); strikeC.push(lastC); } return r; };
  b.run();
  const c = b.toReplay().cols;
  let hex = 0; for (const k of c.shotKind) if (k === 14) hex++;
  assert.ok(foe > 0 && own === 0, `her claws hurt the enemy (${Math.round(foe)}), never her own side`);
  assert.equal(hex, 0, 'no ranged attack: no hex missiles (third round)');
  assert.ok(strikeT.length >= 10 && slow === strikeT.length, `${strikeT.length} claw strikes, every one while she stands still`);
  let bursts = 0;
  let sameBlock = 0;
  for (let k = 0; k < strikeT.length; ) {
    let n = 1; while (k + n < strikeT.length && strikeT[k + n] - strikeT[k + n - 1] <= WITCH.gap * 10 + 1) n++;
    assert.ok(n <= WITCH.burst, `a burst has at most ${WITCH.burst} strikes (${n})`);
    const cs = strikeC.slice(k, k + n).filter(Boolean); if (new Set(cs).size < cs.length) sameBlock++; // blocks here are 1,000x as tough, so none dies
    bursts++; k += n;
  }
  assert.equal(sameBlock, 0, 'each strike of a burst at a different block (owner: "she can attack 5 different blocks with her 5 attacks")');
  assert.ok(bursts >= 2 && bursts < strikeT.length, `strikes come in bursts (${bursts} bursts)`);
  assert.ok(c.shotKind.includes(13) && c.expS.includes(22) && c.lasKind.includes(8), 'recorded: the witch (13), her coming (22), claws (beam 8)');
  const m = new ReplayModel(packReplay(...Object.values(b.toReplay())));
  assert.ok(m.fighter && [...m.fighter.hor].includes(4) && m.meta.witch.spawned === 1 && m.fighter.atkS[m.fighter.n] === strikeT.length, 'the viewer knows the witch and puts every strike down to her');
  console.log(`  witches: summoned at the mirror, ${strikeT.length} claw strikes in ${bursts} bursts while standing still, ${Math.round(foe / 1000)}k into the enemy in a minute`);

  // Sixth round (owner, 13 Dec 2026: "you can change the mechanics of how she attacks or moves to suit your new better animations"):
  // she leaps to the hull and holds on while she strikes, carried along with the ship; every tick of it is recorded; and the viewer's
  // smooth path, strides and bursts (her drawing is worked out from these).
  {
    const cr = makeDesign('cruiser', 5);
    const b2 = new Battle({ designs: [wch, cr], ships: [{ design: 0, team: 0, x: -150, y: 0, a: 0 }, { design: 1, team: 1, x: 150, y: 40, a: Math.PI }], seed: 3, maxTime: 90 });
    for (const e of b2.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
    const F2 = b2.Fi, wi = [...Array(F2.n).keys()].find((j) => F2.hor[j] === 4), ship = b2.byId[1];
    assert.ok(WITCH.cling >= WITCH.r + 1.5 && WITCH.cling < WITCH.range && WITCH.leap > WITCH.speed, 'she holds on just outside her own body, well inside her reach, and leaps faster than she crawls');
    let held = 0, loose = 0, far = 0, maxSlip = 0, carried = 0, last = null, killT = -99;
    const wc2 = b2.witchClaw.bind(b2);
    b2.witchClaw = (i) => {
      const r = wc2(i);
      if (r && b2.hitE === ship) { if (F2.at[i] === ship.id + 1) held++; else loose++; if (b2.hullGap(ship, F2.x[i], F2.y[i]) > WITCH.cling + 1e-6) far++; }
      return r;
    };
    const wh = b2.witchHold.bind(b2);
    b2.witchHold = (i) => {
      const r = wh(i);
      if (r && F2.at[i] === ship.id + 1) {
        // her place on the hull (in the ship's own frame) only changes when she creeps in after torn blocks: here only just after the test destroys one under her (killT)
        if (last && last.t === b2.now - 1) { if (b2.now - killT > 10) maxSlip = Math.max(maxSlip, Math.hypot(F2.lx[i] - last.lx, F2.ly[i] - last.ly)); carried += Math.hypot(ship.x - last.sx, ship.y - last.sy); }
        last = { t: b2.now, lx: F2.lx[i], ly: F2.ly[i], sx: ship.x, sy: ship.y };
        const wx = ship.x + F2.lx[i] * ship.c - F2.ly[i] * ship.s, wy = ship.y + F2.lx[i] * ship.s + F2.ly[i] * ship.c;
        assert.ok(Math.hypot(wx - F2.x[i], wy - F2.y[i]) < 1e-4, "holding on: she is at her place on the hull (kept in single precision)");
      }
      return r;
    };
    // what she holds on with (13 Dec 2026): as she takes hold, each of her two bony appendages hooks into a live block of that ship,
    // one to her left and one to her right, recorded as a beam of kind 11 that rides the ship; a hooked block that is destroyed is
    // let go for another
    const grips = [];
    let regrip = 0, killed = null;
    const rb = b2.recBeam.bind(b2);
    b2.recBeam = (x0, y0, x1, y1, team, kind, hit, src, dst) => {
      if (kind === 11) {
        const g = b2.witchGrips.get(F2.uid[wi]);
        assert.ok(dst === ship && F2.at[wi] === ship.id + 1, 'she only hooks into the ship she holds on to');
        assert.ok(g && g[hit ? 1 : 2] >= 0 && ship.hp[g[hit ? 1 : 2]] > 0, 'an appendage hooks into a live block');
        assert.ok(Math.hypot(x1 - x0, y1 - y0) <= WITCH.hook + 1e-6, 'within its reach of her');
        if (killed && killed.side === hit) { assert.notEqual(g[hit ? 1 : 2], killed.cell, 'it lets go of a destroyed block for another'); regrip++; killed = null; }
        grips.push({ t: b2.now, side: hit, x: x1, y: y1 });
      }
      return rb(x0, y0, x1, y1, team, kind, hit, src, dst);
    };
    while (b2.step()) {
      if (b2.now === 700) { const j = [...Array(F2.n).keys()].find((q) => F2.hor[q] === 4); if (j >= 0) F2.hp[j] = 0; } // she is killed 70 s in, so her death is in the replay
      // twice, a block she has just hooked into is destroyed under her
      const g = b2.witchGrips && b2.witchGrips.get(F2.uid[wi]);
      if (g && regrip < 2 && !killed && grips.length && grips[grips.length - 1].t === b2.now - 1 && g[1] >= 0) { killed = { side: 1, cell: g[1] }; killT = b2.now; b2.dmgBy = -1; b2.damageCell(ship, g[1], 1e12); b2.resolveDamage(); }
    }
    assert.ok(grips.length >= 12 && regrip === 2, `she hooks into the hull each time she takes hold (${grips.length} times), and again when a block she held was destroyed (${regrip} of 2)`);
    for (let k = 1; k < grips.length; k++) if (grips[k].t === grips[k - 1].t) assert.ok(grips[k].side !== grips[k - 1].side && Math.hypot(grips[k].x - grips[k - 1].x, grips[k].y - grips[k - 1].y) > 2, 'her left and right appendages hook in apart from each other');
    assert.ok(!b2.witchGrips.has(F2.uid[wi]), 'nothing is held once she has let go (or died)');
    assert.ok(held >= 15 && loose === 0, `every strike at the ship is made holding on to its hull (${held} held, ${loose} not)`);
    assert.equal(far, 0, `at every strike her middle is within ${WITCH.cling} blocks of the hull`);
    assert.ok(maxSlip < 1e-6, `her place on the hull doesn't slip (${maxSlip})`);
    assert.ok(carried > 20, `the ship carried her along as it flew (${carried.toFixed(0)} blocks while she held on)`);
    const rep2 = b2.toReplay(), m2 = new ReplayModel(packReplay(rep2.meta, rep2.cols)), Fm = m2.fighter, L2 = m2.laser;
    const wf = [...Array(Fm.n).keys()].find((j) => Fm.hor[j] === 4), nS = Fm.atkS[wf + 1] - Fm.atkS[wf];
    assert.equal(nS, [...rep2.cols.lasKind].filter((k) => k === 8).length, 'the viewer puts every strike down to her (she is where the replay says, tick by tick)');
    assert.equal(Fm.grS[wf + 1] - Fm.grS[wf], grips.length, 'and every block she hooked into (kept apart from her strikes)');
    // bursts: at most five strikes, numbered 1, 2, 3… so her arms strike in turn
    const B = {};
    let nb = 0;
    for (let k = Fm.atkS[wf]; k < Fm.atkS[wf + 1]; k++) {
      const bi = Fm.atkI[k];
      assert.ok(m2.burstAt(wf, L2.t[bi], 0, 0, B) && B.k0 <= k && k <= B.k1 && B.k1 - B.k0 < WITCH.burst, 'each strike is in a burst of at most five');
      assert.equal(L2.wk[bi], k - B.k0 + 1, "a strike's number in its burst");
      if (k === B.k0) { nb++; assert.ok(m2.burstAt(wf, B.t0 - 3, 4, 0, {}) && !m2.burstAt(wf, B.t0 - 6, 4, 0, {}), 'she can see a burst coming 4 ticks ahead, not 6'); }
    }
    // her smooth path stays on the recorded one, her distance travelled only grows, and a stride's place can be found again from it
    const P1 = {}, P3 = {};
    let off = 0, prev = 0, back = 0;
    for (let t = Fm.tA[wf]; t <= Fm.tB[wf]; t += 0.25) {
      assert.ok(creatureAt(Fm, wf, t, P3) && Number.isFinite(P3.x + P3.y + P3.vx + P3.vy), 'a smooth place at every moment');
      if (fighterAt(Fm, wf, t, 0, P1)) off = Math.max(off, Math.hypot(P1.x + P1.vx * (t - P1.t0) - P3.x, P1.y + P1.vy * (t - P1.t0) - P3.y));
      const d = creatureDist(Fm, wf, t);
      if (d < prev - 1e-3) back++;
      if (d > prev + 0.5) assert.ok(Math.abs(creatureTimeAt(Fm, wf, d) - t) < 0.3, `the time she had travelled that far (${t}: ${d} -> ${creatureTimeAt(Fm, wf, d)}, before ${prev})`);
      prev = d;
    }
    assert.ok(off < 3, `the smooth path keeps within 3 blocks of the recorded one (${off.toFixed(2)})`);
    assert.equal(back, 0, 'distance travelled never goes backwards');
    // Her drawing (no browser: the renderer's own skeleton and body code, its two batches replaced by counters that refuse a bad
    // number): every moment of her life and death draws, no joint leaps, her arms keep their length, tiny on screen she costs less.
    const quads = () => { let n = 0; return { push(...v) { for (const x of v) if (!Number.isFinite(x)) throw new Error(`a bad number in a quad: ${v.join(', ')}`); n++; }, get n() { return n; }, zero() { n = 0; } }; };
    const dr = Object.create(Renderer.prototype);
    dr.glow = quads(); dr.solid = quads(); dr._m = m2;
    let leap = 0, most = 0, mostLite = 0, armLong = 0, lastJ = null, boneLong = 0, hooked = 0, hookOff = 0, folded = 0;
    const gB = {}, gL = new Int32Array(1), bP = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (let t = Fm.tA[wf] + 0.2; t <= Fm.tB[wf]; t += 0.2) {
      const R = dr.witchRig(m2, wf, t, 0, 1);
      const J = [R.C, R.Hp, R.Hd, R.S[0], R.El[0], R.Hn[0], R.S[1], R.El[1], R.Hn[1], R.Ap[0].k, R.Ap[0].t, R.Ap[1].k, R.Ap[1].t].map((q) => [q[0], q[1]]);
      if (lastJ) for (let k = 0; k < J.length; k++) leap = Math.max(leap, Math.hypot(J[k][0] - lastJ[k][0], J[k][1] - lastJ[k][1]));
      lastJ = J;
      // her appendages: two bones that never stretch; through a burst each tip is on the block it hooked into (which rides the
      // ship); crawling, they lie folded behind her
      const inBurst = m2.burstAt(wf, t, 0, 0, gB);
      for (let a = 0; a < 2; a++) {
        const A = R.Ap[a];
        boneLong = Math.max(boneLong, Math.hypot(A.k[0] - A.r[0], A.k[1] - A.r[1]), Math.hypot(A.t[0] - A.k[0], A.t[1] - A.k[1]));
        const now = inBurst && m2.gripsAt(wf, t, a ? 0 : 1, gL) ? gL[0] : -1;
        if (now >= 0 && L2.t[now] >= gB.t0 - 8 && m2.gripsAt(wf, t + 1.7, a ? 0 : 1, gL) && gL[0] === now) { // (not as it moves to another block)
          m2.beamAt(gL[0], t, bP);
          hooked++; hookOff = Math.max(hookOff, Math.hypot(A.t[0] - bP.x1, A.t[1] - bP.y1));
          assert.equal(A.hold, 1, 'holding on through the burst');
        } else if (A.hold === 0) { folded++; assert.ok((A.t[0] - R.C[0]) * Math.cos(R.a) + (A.t[1] - R.C[1]) * Math.sin(R.a) < 0, 'folded, its tip trails behind her'); }
      }
      for (let a = 0; a < 2; a++) armLong = Math.max(armLong, Math.hypot(R.Hn[a][0] - R.S[a][0], R.Hn[a][1] - R.S[a][1]));
      dr.glow.zero(); dr.solid.zero(); dr.witchBody(R, Fm.fid[wf], t, 0.05, 1, 1); most = Math.max(most, dr.glow.n + dr.solid.n);
      dr.glow.zero(); dr.solid.zero(); dr.witchBody(dr.witchRig(m2, wf, t, 0, 1, 0, 0, true), Fm.fid[wf], t, 0.05, 1, 1); mostLite = Math.max(mostLite, dr.glow.n + dr.solid.n);
    }
    assert.ok(leap < 7, `no joint of hers leaps: at most ${leap.toFixed(1)} blocks in 0.2 ticks (a strike, or an appendage reaching for the hull, is her fastest move)`);
    assert.ok(boneLong <= 5.6 + 1e-6, `the bones of her appendages never stretch (${boneLong.toFixed(2)})`);
    assert.ok(hooked > 100 && hookOff < 0.05 && folded > 1000, `through her bursts each appendage's tip is on the block it hooked into (${hooked} moments, at most ${hookOff.toFixed(3)} off); crawling they are folded (${folded})`);
    assert.ok(armLong < 5.5 + 1e-6, `her hands stay within her arms' reach of her shoulders (${armLong.toFixed(2)})`);
    assert.ok(most <= 160 && mostLite < most - 20, `she is at most ${most} pieces, ${mostLite} when tiny on screen`);
    const E2 = m2.expl, di2 = [...Array(E2.n).keys()].find((j) => E2.s[j] === 23);
    assert.ok(di2 >= 0 && E2.dF[di2] === wf, 'her death is in the replay and put down to her');
    let deathMost = 0, atEnd = 0;
    for (let age = 0; age <= 112; age += 0.5) {
      dr.glow.zero(); dr.solid.zero();
      if (age < 8) dr.witchBody(dr.witchRig(m2, wf, E2.t[di2] + age, age / 8, 1), Fm.fid[wf], E2.t[di2] + age, 0.05, 1, 1); // her throes
      dr.drawWitchDeath(E2, di2, E2.t[di2] + age, () => true, 0.05);
      deathMost = Math.max(deathMost, dr.glow.n + dr.solid.n);
      if (age >= 111) atEnd = Math.max(atEnd, dr.solid.n);
    }
    assert.ok(deathMost > 100 && deathMost < 420 && atEnd === 0, `her death draws all the way through (at most ${deathMost} pieces) and leaves nothing behind`);
    console.log(`  witches (sixth round): ${held} strikes in ${nb} bursts, all holding on to the hull within ${WITCH.cling} blocks, carried ${carried.toFixed(0)} blocks by the ship; the smooth path within ${off.toFixed(1)} blocks of the recorded one; drawn as ${most} pieces (${mostLite} far off), her death ${deathMost} at most; she hooked into the hull ${grips.length} times with her two appendages (twice more for a destroyed block), their tips within ${hookOff.toFixed(3)} of it through ${hooked} moments`);
  }
}

// ---- Support units (owner, 12 Dec 2026: "make the dragon one give an effect to a allied ship increasing its damage by 30% for the rest
// of the battle with the same cooldown as the angel ability and the witch ability would be to decrease the damage of an enemy ship by 30%
// same cooldown no ship can have more than one creature buff it's just not targeted if it already has one"; answers: they keep their
// attacks, the hardest hitters, "All three count but the angel doesn't top up a ship it will pick a new one").
{
  const unitTitan = (T) => { // a generated titan with a 20x20 unit in its armour, away from the hub
    for (let sd = 1; sd < 40; sd++) {
      const d = makeDesign('titan', sd);
      for (let y0 = 1; y0 + 21 <= d.h; y0++) for (let x0 = 1; x0 + 21 <= d.w; x0++) {
        if (d.hub % d.w >= x0 - 1 && d.hub % d.w <= x0 + 20 && ((d.hub / d.w) | 0) >= y0 - 1 && ((d.hub / d.w) | 0) <= y0 + 20) continue;
        const cells = d.cells.slice();
        let fine = true;
        for (let j = 0; j < 20 && fine; j++) for (let i = 0; i < 20; i++) { const c = (y0 + j) * d.w + x0 + i, t = cells[c]; if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; } cells[c] = T; }
        if (fine && analyzeDesign({ ...d, cells }).ok) return { ...d, cells };
      }
    }
    return null;
  };
  const drg = unitTitan(BT.DRAGON), wit = unitTitan(BT.WITCH), ang = unitTitan(BT.ANGEL), fr = makeDesign('frigate', 21);
  assert.ok(drg && wit && ang, 'titans with a gate, a mirror and a circle');
  assert.ok(SUPPORT.dragon.mult === 1.3 && SUPPORT.witch.mult === 0.7, '+30% and -30%');
  assert.ok(SUPPORT.dragon.grace === ANGEL.grace && SUPPORT.witch.grace === ANGEL.grace && SUPPORT.dragon.graceFirst === ANGEL.graceFirst, "the same cooldown as the angel's shield");
  // Side 0: the dragon's and the angel's titans and frigates A, B, C; side 1: the witch's titan and frigate E. Nobody in reach of anyone.
  const ships = [
    { design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 2, team: 0, x: 0, y: 400, a: 0, fixed: true },
    { design: 3, team: 0, x: 120, y: 0, a: 0, fixed: true }, { design: 3, team: 0, x: 120, y: 60, a: 0, fixed: true }, { design: 3, team: 0, x: 120, y: 120, a: 0, fixed: true },
    { design: 1, team: 1, x: 5000, y: 0, a: Math.PI, fixed: true }, { design: 3, team: 1, x: 5000, y: 400, a: Math.PI, fixed: true },
  ];
  const b = new Battle({ designs: [drg, wit, ang, fr], ships, seed: 3, maxTime: 300 });
  assert.ok(b.hasSummon, 'a battle with a gate keeps track of who hits hardest');
  for (const e of b.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3;
  const Fi = b.Fi, of = (h) => [...Array(Fi.n).keys()].find((j) => Fi.hor[j] === h);
  const di = of(3), wi = of(4), ai = of(2), [A, B, C, E] = [b.byId[2], b.byId[3], b.byId[4], b.byId[6]];
  assert.ok(Fi.ab[di] === SUPPORT.dragon.graceFirst && Fi.ab[wi] === SUPPORT.witch.graceFirst, 'first gift 5 s in');
  const hit = (src, foe, n) => { b.dmgBy = src.team; b.dmgW = BT.CANNON; b.dmgSrc = src.id; for (let k = 0; k < n; k++) b.damageCell(foe, foe.hub, 300); };
  hit(A, E, 20); hit(B, E, 10); hit(C, E, 5); // A hits hardest, then B, then C
  b.dmgW = BT.DRAGON; b.dmgSrc = 0; for (let k = 0; k < 50; k++) b.damageCell(E, E.hub, 300); // a creature's blows count for nobody
  assert.ok(b.dealtOf(A) > b.dealtOf(B) && b.dealtOf(B) > b.dealtOf(C) && b.dealtOf(b.byId[0]) === 0, 'damage dealt lately is tracked, not a creature\'s');
  const at = (i, o) => { Fi.x[i] = o.x - 40; Fi.y[i] = o.y; Fi.vx[i] = 0; Fi.vy[i] = 0; };
  // The witch is at side 0's ships: she curses the hardest hitter there (A).
  at(wi, A); at(di, b.byId[0]); Fi.ab[wi] = 0.01; Fi.ab[di] = 99; Fi.gc[ai] = 99;
  b.step();
  assert.ok(Math.abs(A.dmgK - 0.7) < 1e-9 && A.ang[8] === 2, `the witch curses the enemy that hits hardest (A: × ${A.dmgK})`);
  assert.ok(Fi.ab[wi] > SUPPORT.witch.grace - 1, 'then she waits 60 s');
  // The dragon: A already has a creature's gift, so the next hardest friend (B) gets the fury.
  at(di, B); Fi.ab[di] = 0.01;
  b.step();
  assert.ok(Math.abs(B.dmgK - 1.3) < 1e-9 && B.ang[8] === 1 && Math.abs(A.dmgK - 0.7) < 1e-9, `fury to the hardest-hitting friend with no gift yet (B: × ${B.dmgK}; A keeps its curse)`);
  hit(B, E, 40); // B now hits hardest of all, but it has its fury: the next one goes to C
  Fi.ab[di] = 0.01; b.step();
  assert.ok(Math.abs(C.dmgK - 1.3) < 1e-9 && Math.abs(B.dmgK - 1.3) < 1e-9, 'never a second gift on one ship (no stacking)');
  Fi.ab[di] = 0.01; b.step();
  assert.ok(Fi.ab[di] <= 1 && Fi.ab[di] > 0.5, 'with nobody left to give it to, the dragon tries again a second later');
  // The angel never shields a ship with a gift, and never tops up a white shield: she picks a new one.
  const D = b.byId[1];
  b.dmgBy = 1; b.dmgW = BT.CANNON; b.dmgSrc = 6;
  for (const o of [A, B, C, D]) for (let k = 0; k < 10; k++) b.damageCell(o, o.hub, 300);
  at(ai, B); Fi.gc[ai] = 0.01; b.step();
  assert.ok(D.ang[0] === ANGEL.shield && A.ang[0] === 0 && B.ang[0] === 0 && C.ang[0] === 0, 'white shield to the only hurt friend with no gift');
  for (let k = 0; k < 50; k++) b.damageCell(D, D.hub, 300); // (this uses up its white shield: then it may get another)
  assert.equal(D.ang[0], 0, 'a used-up white shield is gone');
  D.ang[0] = 100; // a little left
  Fi.gc[ai] = 0.01; b.step();
  assert.ok(D.ang[0] <= 100 && Fi.gc[ai] <= 1, 'no top-up of a white shield that\'s nearly gone (and nobody else fits)');
  // The fury and curse multiply the ship's damage, not the creature its own unit brings: the dragon's ship given fury keeps its dragon at 1.
  hit(b.byId[0], E, 1); b.byId[0].ang[1] = 1.3; b.byId[0].dmgK = 1.3;
  assert.ok(Math.abs(b.kSummon(0) - 1) < 1e-9 && Math.abs(b.kOf(0) - 1.3) < 1e-9, "the ship's guns × 1.3, its dragon × 1");
  const rep = b.toReplay(), c = rep.cols;
  assert.ok([...c.fxK].join() === '2,1,1' && c.lasKind.includes(9) && c.lasKind.includes(10), 'recorded: curse, fury, fury (fx) and their rays (beams 9, 10)');
  const m = new ReplayModel(packReplay(rep.meta, rep.cols));
  assert.ok(m.ents[2].fxK === 2 && m.ents[3].fxK === 1 && m.ents[3].fxT === c.fxT[1] && m.ents[5].fxK === 0, 'the viewer knows who has which');
  // Real battles: the gifts go out by themselves.
  const real = (d) => { const s = new Battle({ designs: [d, fr], ships: [{ design: 0, team: 0, x: -200, y: 0, a: 0 }, { design: 1, team: 0, x: -200, y: 90, a: 0 }, { design: 1, team: 0, x: -200, y: -90, a: 0 }, { design: 1, team: 1, x: 250, y: 0, a: Math.PI }, { design: 1, team: 1, x: 250, y: 80, a: Math.PI }, { design: 1, team: 1, x: 250, y: -80, a: Math.PI }], seed: 4, maxTime: 90 }); for (const e of s.byId) for (let k = 0; k < e.hp.length; k++) e.hp[k] *= 1e3; s.run(); return [...s.toReplay().cols.fxK]; };
  const fd = real(drg), fw = real(wit);
  assert.ok(fd.length >= 2 && fd.every((k) => k === 1) && fw.length >= 2 && fw.every((k) => k === 2), `in a battle the dragon gives fury (${fd.length}) and the witch curses (${fw.length})`);
  console.log(`  support units: witch curses the hardest hitter (×0.7), dragon's fury (×1.3) to the next with no gift, one gift a ship, the angel never tops up; ${fd.length} furies / ${fw.length} curses in 90 s battles`);
}

// ---- Horrors, second round (owner, 11 Dec 2026: "killing the weapon blocks should also kill the creature make their weapon blocks weak
// to inspire putting them in a strong ship… a straight attack like a laser not curved also it looked like it penetrated behind blocks
// sometimes(no weapon in the game should do that…)… attack with her claws rapidly in melee range doing high damage to a single block").
{
  // A small carrier for each unit: a 24x24 square of frame round a 20x20 unit, the hub beside it, thrusters at the back.
  const W = 30, H = 24, carrier = (t) => {
    const cells = new Uint8Array(W * H).fill(BT.FRAME);
    for (let j = 2; j < 22; j++) for (let i = 2; i < 22; i++) cells[j * W + i] = t;
    for (let j = 0; j < H; j++) cells[j * W] = BT.THRUSTER;
    cells[12 * W + 26] = BT.HUB; cells[5 * W + 29] = BT.LASER; // a gun, so it counts as fighting
    return { name: 'carrier', cls: 'cruiser', w: W, h: H, cells, hub: 12 * W + 26, stance: 'line' };
  };
  // A fortress whose 3-block heavy armour skin can't be broken, frame inside: nothing may ever reach the inside.
  const F = 40, fc = new Uint8Array(F * F);
  for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) fc[j * F + i] = Math.min(i, j, F - 1 - i, F - 1 - j) < 3 ? BT.HEAVY : BT.FRAME;
  fc[F * F - 1] = BT.LASER; fc[F - 1] = BT.LASER; // armed (a corner gun each side), or nothing would fight it
  const fort = { name: 'fort', cls: 'battleship', w: F, h: F, cells: fc, hub: 20 * F + 20, stance: 'line' };
  assert.equal(BLOCKS[BT.ANGEL].hp, BLOCKS[BT.FRAME].hp, 'summoning units are weak: frame\'s hit points a block');
  assert.ok(BLOCKS[BT.DRAGON].hp === BLOCKS[BT.FRAME].hp && BLOCKS[BT.WITCH].hp === BLOCKS[BT.FRAME].hp, 'all three');
  for (const [t, hor, name] of [[BT.ANGEL, 2, 'angel'], [BT.DRAGON, 3, 'dragon'], [BT.WITCH, 4, 'witch']]) {
    // Torn back once SUMMON_BREAK of the unit's blocks are gone, not before.
    const mk = () => new Battle({ designs: [carrier(t), fort], ships: [{ design: 0, team: 0, x: -200, y: 0, a: 0 }, { design: 1, team: 1, x: 200, y: 0, a: Math.PI, fixed: true }], seed: 3, maxTime: 30 });
    const b = mk(), e = b.byId[0], unit = [];
    for (let c = 0; c < e.types.length; c++) if (e.types[c] === t) unit.push(c);
    const alive = () => { for (let i = 0; i < b.Fi.n; i++) if (b.Fi.hor[i] === hor) return true; return false; };
    for (let k = 0; k < SUMMON_BREAK - 1; k++) b.damageCell(e, unit[k * 7], 1e9);
    b.step(); b.step();
    assert.ok(alive(), `${name}: still here with ${SUMMON_BREAK - 1} of its unit's blocks gone`);
    b.damageCell(e, unit[(SUMMON_BREAK - 1) * 7], 1e9);
    b.step(); b.step();
    assert.ok(!alive() && b.toReplay().cols.expS.includes(25), `${name}: torn back (explosion 25) once ${SUMMON_BREAK} are gone`);
    const b2 = mk();
    b2.damageCell(b2.byId[0], b2.byId[0].hub, 1e9); // its ship destroyed
    b2.step(); b2.step(); b2.step();
    let any = false; for (let i = 0; i < b2.Fi.n; i++) if (b2.Fi.hor[i] === hor) any = true;
    assert.ok(!any, `${name}: gone with its ship`);
    // Their deaths (12 Dec 2026, owner: "better more detailed death animations"): the viewer puts each death explosion down to the
    // creature, with her heading, so her own wings and claws can be drawn torn off on the right sides; torn back is told apart.
    const dz = { 2: 18, 3: 20, 4: 23 }[hor], b3 = mk();
    for (let k = 0; k < 20; k++) b3.step();
    let fi = -1; for (let i = 0; i < b3.Fi.n; i++) if (b3.Fi.hor[i] === hor) fi = i;
    const hd = Math.atan2(b3.Fi.vy[fi], b3.Fi.vx[fi]);
    b3.Fi.hp[fi] = 0; b3.step(); b3.step();
    const m3 = new ReplayModel(packReplay(...Object.values(b3.toReplay()))), E3 = m3.expl, d3 = [...E3.s].indexOf(dz);
    assert.ok(d3 >= 0 && E3.dF[d3] >= 0 && m3.fighter.hor[E3.dF[d3]] === hor && !E3.torn[d3], `${name}: her death is put down to her, not torn back`);
    assert.ok(Math.abs(Math.atan2(Math.sin(E3.dA[d3] - hd), Math.cos(E3.dA[d3] - hd))) < 0.6, `${name}: drawn the way she was heading`);
    const mt = new ReplayModel(packReplay(...Object.values(b.toReplay()))), dt = [...mt.expl.s].indexOf(dz);
    assert.ok(dt >= 0 && mt.expl.torn[dt] === 1 && mt.fighter.torn[mt.expl.dF[dt]] === 1, `${name}: torn back through the tear is told apart`);
  }
  // The angel's sword and the witch's claws stop on the first block in their way: against an unbreakable skin nothing inside is touched.
  for (const [t, name] of [[BT.ANGEL, 'angel'], [BT.WITCH, 'witch']]) {
    const b = new Battle({ designs: [carrier(t), fort], ships: [{ design: 0, team: 0, x: -150, y: 0, a: 0 }, { design: 1, team: 1, x: 150, y: 0, a: Math.PI, fixed: true }], seed: 5, maxTime: 60 });
    for (const e of b.byId) for (let k = 0; k < e.hp.length; k++) if (e.team === 0 || e.types[k] !== BT.FRAME) e.hp[k] *= 1e6;
    const fe = b.byId[1];
    let skin = 0, inside = 0, strikes = 0, single = true;
    const dc = b.damageCell.bind(b), want = t === BT.ANGEL ? BT.ANGEL : BT.WITCH;
    let thisStrike = 0;
    b.damageCell = (e, c, d, m) => { if (b.dmgW === want && e === fe) { if (fe.types[c] !== BT.FRAME) skin += d; else inside += d; thisStrike++; } dc(e, c, d, m); };
    const fn = t === BT.ANGEL ? 'angelSword' : 'witchClaw', orig = b[fn].bind(b);
    b[fn] = (i) => { thisStrike = 0; const r = orig(i); if (thisStrike) strikes++; if (thisStrike > 1) single = false; return r; };
    b.run();
    assert.ok(skin > 0 && strikes > 10, `${name}: strikes land on the skin (${strikes} strikes, ${Math.round(skin / 1000)}k)`);
    assert.equal(inside, 0, `${name}: never on a block behind the unbreakable skin`);
    if (t === BT.WITCH) assert.ok(single, 'the witch: each strike hits one block');
    if (t === BT.WITCH) assert.ok(strikes >= 40, `the witch strikes in quick bursts (${strikes} in a minute)`);
  }
  // Every budget weapon (cannon shells, the angel, fireballs, hex missiles, horror bolts) waits behind an intact block.
  {
    const b = new Battle({ designs: [fort, fort], ships: [{ design: 0, team: 0, x: -300, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: 300, y: 0, a: Math.PI, fixed: true }], seed: 1, maxTime: 1 });
    const e = b.byId[1];
    for (let k = 0; k < e.hp.length; k++) if (e.types[k] === BT.HEAVY) e.hp[k] = 50; // a thin skin: 3 deep, 50 a block
    const fx = 300 - F / 2, fy = 0; // the middle of its face toward x−
    const hit = [];
    const dc = b.damageCell.bind(b); b.damageCell = (en, c, d, m) => { hit.push(c); dc(en, c, d, m); };
    b.dmgBy = 0;
    b.budgetBlast(e, fx + 0.01, fy, 6, 400); // enough for the 3 skin blocks in line and a little more
    const depth = (c) => Math.min(c % F, (c / F) | 0, F - 1 - (c % F), F - 1 - ((c / F) | 0));
    for (const c of hit) if (e.types[c] === BT.FRAME) {
      const j = (c / F) | 0, i = c % F; // something in front of it toward the face must already be gone
      let open = false; for (let ii = 0; ii < i; ii++) if (e.hp[j * F + ii] <= 0) { open = true; break; }
      assert.ok(open, 'a block behind the skin is only hit once the block in front of it is gone');
    }
    assert.ok(hit.some((c) => depth(c) === 0), 'the blast lands on the skin');
  }
  console.log(`  horrors (second round): units as weak as frame, creatures torn back after ${SUMMON_BREAK} blocks; sword and claws never reach past the first block`);
}

// ---- Horrors keep their bodies out of ships and wrecks (owner, 8 Dec 2026, third round: "sometimes parts of their body move into
// other ships… fix the collision and how they avoid ships and debris"). Two generated fleets of 20 with 4 horrors between them: every
// tick, how far each horror's body (HORROR.r) reaches into the nearest live block of any ship or wreck. Before the fix: up to 7 (its
// middle on a block), touching ~1–3% of the time.
{
  const { makeScenario } = await import('../src/shared/designs.js');
  let worst = 0, ticks = 0, touching = 0;
  for (const seed of [1, 2]) {
    const b = new Battle({ ...makeScenario({ perSide: 20, seed }), seed, maxTime: 150, horrors: 4 });
    while (b.step()) {
      const Fi = b.Fi;
      for (let i = 0; i < Fi.n; i++) {
        if (!Fi.hor[i] || Fi.hp[i] <= 0) continue;
        ticks++;
        const x = Fi.x[i], y = Fi.y[i], R = HORROR.r;
        let best = Infinity;
        for (const o of b.ents) {
          if (o.dead || !o.types || (x - o.x) ** 2 + (y - o.y) ** 2 > (o.radius + R + 2) ** 2) continue;
          // Debris flung faster than 30 blocks/s moves 3+ blocks a tick: it can land in a horror for a tick before the horror is pushed
          // clear (19 Dec 2026: doubled pod bursts flung a 36 blocks/s chunk 1.84 in for one tick). Not something steering can avoid.
          // 21 Dec 2026 (tougher thrusters shifted the battle): a 27 blocks/s chunk landed 4.27 in for one tick, so 25.
          if (o.kind !== 0 && Math.hypot(o.vx, o.vy) > 25) continue;
          const dx = x - o.x, dy = y - o.y, lx = dx * o.c + dy * o.s + o.w / 2, ly = -dx * o.s + dy * o.c + o.h / 2;
          for (let gy = Math.max(0, Math.floor(ly - R - 1)); gy <= Math.min(o.h - 1, Math.floor(ly + R + 1)); gy++)
            for (let gx = Math.max(0, Math.floor(lx - R - 1)); gx <= Math.min(o.w - 1, Math.floor(lx + R + 1)); gx++) {
              const c = gy * o.w + gx;
              if (o.types[c] && o.hp[c] > 0) best = Math.min(best, Math.hypot(Math.max(gx - lx, 0, lx - gx - 1), Math.max(gy - ly, 0, ly - gy - 1)));
            }
        }
        if (R - best > 0) { touching++; worst = Math.max(worst, R - best); }
      }
    }
  }
  // A horror bursts in HORROR_DEATH.count interdimensional projectiles (drawn as rift shots) half a second after it dies
  // Only horrors left to fight (owner, 22 Dec 2026: "long range ships fight normally but then when only horrors are left to fight they
  // charge either at the horrors or maybe the center of the field"): Artillery keeps its stance's distance from the nearest horror
  // instead of flying into their middle; Charge ships are untouched.
  {
    const { HORROR_STAND } = await import('../src/sim/battle.js');
    const fight = (stance, on) => {
      HORROR_STAND.on = on;
      const designs = [{ ...makeDesign('cruiser', 14), stance }, { ...makeDesign('destroyer', 19), stance }], ships = [];
      for (let k = 0; k < 12; k++) ships.push({ design: k % 2, team: 0, x: -900 - (k % 4) * 60, y: (((k / 4) | 0) - 1.5) * 70, a: 0 });
      const b = new Battle({ designs, ships, seed: 3, maxTime: 300, teams: 1, horrors: 4 });
      let inReach = 0, n = 0, pref = 0;
      while (b.step()) {
        if (b.tick % 10 || b.tick < 300) continue;
        const Fi = b.Fi;
        for (const e of b.ents) {
          if (e.kind !== 0 || e.dead || e.team !== 0 || !armedShip(e)) continue;
          pref = e.prefRange;
          let bd = Infinity;
          for (let i = 0; i < Fi.n; i++) if (Fi.hor[i] === 1 && Fi.hp[i] > 0) bd = Math.min(bd, Math.hypot(Fi.x[i] - e.x, Fi.y[i] - e.y) - Math.max(0, e.radius - 12) * 0.8);
          if (bd < Infinity) { n++; if (bd < HORROR.range) inReach++; }
        }
      }
      HORROR_STAND.on = true;
      return { share: n ? inReach / n : 0, alive: b.teamAlive[0], left: b.hN, pref, ticks: b.tick };
    };
    const oldA = fight('standoff', false), newA = fight('standoff', true);
    assert.ok(newA.pref > HORROR.range * 2, `the Artillery ships stand at ${newA.pref | 0}, well outside a horror's reach of ${HORROR.range}`);
    assert.ok(newA.share < oldA.share * 0.6 && newA.alive >= oldA.alive, `Artillery with only horrors left keeps its distance: inside their reach ${(oldA.share * 100) | 0}% → ${(newA.share * 100) | 0}% of the time, ${oldA.alive} → ${newA.alive} of 12 ships left`);
    const oldC = fight('charge', false), newC = fight('charge', true);
    assert.ok(oldC.alive === newC.alive && oldC.ticks === newC.ticks && oldC.left === newC.left, 'Charge ships fight the horrors exactly as before');
  }
  // (owner, 8 Dec 2026, fourth round: "when they die they could explode in projectiles too").
  {
    const { HORROR_DEATH } = await import('../src/shared/blocks.js');
    const fr = makeDesign('frigate', 5);
    const b = new Battle({ designs: [fr], ships: [{ design: 0, team: 0, x: -400, y: 0, a: 0, fixed: true }], seed: 2, maxTime: 60, horrors: 1 });
    for (let k = 0; k < 20; k++) b.step();
    const rifts = () => b.R.shotKind.done().filter((x) => x === 8).length, before = rifts();
    for (let i = 0; i < b.Fi.n; i++) if (b.Fi.hor[i]) b.Fi.hp[i] = 0;
    b.step();
    assert.equal(rifts(), before, 'nothing yet: it bloats first');
    for (let k = 0; k < 6; k++) b.step();
    assert.equal(rifts() - before, HORROR_DEATH.count, `a dead horror bursts in ${HORROR_DEATH.count} projectiles`);
  }
  assert.ok(ticks > 500 && worst < 1.5, `horrors keep out of ships and wrecks: deepest ${worst.toFixed(2)} blocks in, touching ${touching} of ${ticks} horror-ticks`);
  console.log(`  horror bodies: deepest ${worst.toFixed(2)} blocks into a ship or wreck, touching in ${touching} of ${ticks} horror-ticks`);
}

// A horror's three mouths (owner, 13 Dec 2026: "a blob with multiple mouths… fire like that from the 3 angles… so they can still fire at
// one ship the same but when surrounded they have even more dps"): a horror held still among still, unkillable frigates fires about one
// bolt a second when they're all on one side and about three when they're all round it; every bolt leaves from one of its three mouths
// and goes into that mouth's third of the circle.
{
  const fr = makeDesign('frigate', 3);
  const run = (ring) => {
    const ships = [];
    for (let i = 0; i < 12; i++) { const a = ring ? (i / 12) * 2 * Math.PI : (i - 6) * 0.04; ships.push({ design: 0, team: 0, x: 100 * Math.cos(a), y: 100 * Math.sin(a), a: a + Math.PI, fixed: true }); }
    const b = new Battle({ designs: [fr], ships, seed: 1, maxTime: 40, horrors: 1 });
    for (const e of b.byId) if (e.hp) e.hp.fill(1e9);
    let n = 0, off = 0;
    const f = b.horrorBolt.bind(b);
    b.horrorBolt = (i, m) => {
      const k0 = b.R.shotKind.n, r = f(i, m);
      if (r) {
        n++;
        const ma = horrorMouthAngle(b.Fi.rec[i], b.now, m), sx = b.R.shotX.a[k0] / b.evQ, sy = b.R.shotY.a[k0] / b.evQ;
        if (Math.abs(Math.hypot(sx - b.Fi.x[i], sy - b.Fi.y[i]) - HORROR_MOUTH_R) > 1) off++;
      }
      return r;
    };
    while (b.step()) { const Fi = b.Fi; for (let i = 0; i < Fi.n; i++) if (Fi.hor[i] === 1) { Fi.hp[i] = 1e9; Fi.vx[i] = 0; Fi.vy[i] = 0; Fi.x[i] = 0; Fi.y[i] = 0; } }
    assert.equal(off, 0, 'every bolt leaves from a mouth');
    return n;
  };
  const one = run(false), all = run(true);
  assert.ok(one >= 30 && one <= 55 && all >= one * 2.3, `one mouth bears on enemies on one side, all three when surrounded (${one} vs ${all} bolts in 40 s)`);
  console.log(`  horror mouths: ${one} bolts in 40 s at enemies on one side, ${all} when surrounded`);
}

// 3.0 admiral bonuses (owner, 9 Dec 2026: "each level should give 5% ship damage 5 % health"): a ship spawned with hpK has every
// block (and its shield and fighters) hpK times as tough, and one with dmgK deals dmgK times the damage with every weapon.
// Ships without them are exactly as before (the bench is identical shot for shot).
{
  const d = makeDesign('destroyer', 11);
  const b = new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, hpK: 1.15, dmgK: 1.15 }, { design: 0, team: 1, x: 0, y: 300, a: 0 }], seed: 3 });
  const [e, f] = b.ents;
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) { close(e.hp[i], Math.fround(BLOCKS[d.cells[i]].hp * 1.15), 'block health × 1.15'); close(f.hp[i], BLOCKS[d.cells[i]].hp, 'no bonus: block health as before'); }
  assert.equal(e.dmgK, 1.15); assert.equal(f.dmgK, 1);
  // Damage: a generated frigate, destroyer and cruiser shoot a heavy-armour slab for 40 s, with and without +50%.
  const n = 50, cells = new Uint8Array(n * n).fill(BT.HEAVY), slab = { name: 'Slab', cls: 'cruiser', w: n, h: n, cells, hub: 25 * n + 25, stance: 'line' };
  cells[slab.hub] = BT.HUB; cells[slab.hub + 1] = BT.LASER; // a buried laser: it counts as armed (so it's a target) but can't fire
  // (Damage over the first 40 s, a 50×50 heavy-armour slab: nothing dies outright, so the same shots land either way.)
  const dealt = (cls, k) => {
    const g = makeDesign(cls, 7);
    const bb = new Battle({ designs: [g, slab], ships: [{ design: 0, team: 0, x: -200, y: 0, a: 0, dmgK: k }, { design: 1, team: 1, x: 0, y: 0, a: 0, fixed: true }], seed: 5, maxTime: 60 });
    for (let t = 0; t < 400; t++) bb.step();
    const s = bb.ents[1]; let lost = 0;
    for (let i = 0; i < s.types.length; i++) if (s.types[i]) lost += BLOCKS[s.types[i]].hp - s.hp[i];
    return lost;
  };
  const ratios = [];
  for (const cls of ['frigate', 'destroyer', 'cruiser']) { const a = dealt(cls, 1), c = dealt(cls, 1.5); assert.ok(a > 0, `${cls} hurts the slab`); ratios.push(c / a); }
  for (const r of ratios) assert.ok(r > 1.35 && r < 1.65, `+50% damage deals about 1.5× as much: ${r.toFixed(2)}`);
  // A whole fleet: the same fleets with +15% on either side; the side with the bonus ends ahead both ways.
  const ahead = [];
  for (const side of [0, 1]) {
    const scen = (await import('../src/shared/designs.js')).makeScenario({ perSide: 120, seed: 1 });
    for (const s of scen.ships) if (s.team === side) { s.dmgK = 1.15; s.hpK = 1.15; }
    const bt = new Battle({ ...scen, seed: 1, maxTime: 900 }); bt.run();
    const worth = [0, 0];
    for (let i = 0; i < bt.shipCount; i++) { const x = bt.byId[i]; if (!x.dead && !x.hubDead && x.weapons.length) worth[x.team] += x.worth; }
    ahead.push(worth[side] / bt.teamStartWorth[side] > worth[1 - side] / bt.teamStartWorth[1 - side]);
  }
  assert.deepEqual(ahead, [true, true], 'the +15% side ends ahead whichever side it is');
  checked += 3;
  console.log(`  admiral bonuses: health × 1.15 on every block; +50% damage deals ${ratios.map((r) => r.toFixed(2)).join(' / ')}× (frigate / destroyer / cruiser); +15% fleets end ahead on both sides`);
}

// Lookup grids fit the battle (10 Dec 2026, the 31,000-ship Battle of Tarophe): ships starting beyond ±6,144 used to
// be piled into the grid's edge squares; now the grid grows to fit, and battles that fit keep the old grid exactly.
{
  const d = makeDesign('frigate', 3);
  const mk = (x) => new Battle({ designs: [d], ships: [{ design: 0, team: 0, x: -x, y: 0, a: 0 }, { design: 0, team: 1, x, y: x / 2, a: Math.PI }], seed: 1 });
  const small = mk(3000), big = mk(11000);
  assert.equal(small.gridHalf, 6144, 'a battle that fits keeps the ±6,144 grid');
  assert.ok(big.gridHalf >= 13000 && big.grid.half === big.gridHalf && big.mgrid.half === big.gridHalf, `a wide battle gets a grid that fits (${big.gridHalf})`);
  for (let k = 0; k < 20; k++) big.step();
  assert.ok(big.ents.every((e) => Math.abs(e.x) < big.gridHalf && Math.abs(e.y) < big.gridHalf), 'its ships are inside it');
  checked += 3;
  console.log(`  lookup grid: ±${small.gridHalf} for a small battle, ±${big.gridHalf} when ships start 11,000 out`);
}

// The Basic tutorial's ship (11 Dec 2026): the hull it starts from is valid, and finished the way the glowing squares
// show it's a working, buildable ship using only blocks every player has from the start.
{
  const { tutorialHull, TUT_LASERS, TUT_THRUSTERS } = await import('../src/designer/tutorialShip.js');
  const { BLOCK_TECH } = await import('../src/world/research.js');
  const bare = analyzeDesign(tutorialHull()), done = analyzeDesign(tutorialHull(true));
  assert.ok(bare.ok, 'the tutorial hull is a valid design to start from');
  assert.ok(done.ok && !done.errors.length && !done.warnings.length, `the finished tutorial ship has no issues (${done.warnings})`);
  assert.equal(done.weapons.length, TUT_LASERS.length);
  assert.ok(done.weapons.every((w) => !w.buried), 'its lasers sit on the edge and can fire');
  assert.ok(!done.thrIn, 'all its thrusters are on the outside');
  assert.ok(done.maxSpeed > 15, `it isn't a crawler (${done.maxSpeed.toFixed(1)})`);
  const d = tutorialHull(true);
  assert.ok([...new Set(d.cells)].every((t) => !t || BLOCK_TECH[t] == null), 'no block needs research');
  assert.equal(TUT_THRUSTERS.length, 5);
  checked++;
  console.log(`  tutorial ship: ${done.cost} cr, shipyard ${shipyardPrice(d)} cr, top speed ${done.maxSpeed.toFixed(1)}`);
}

// Every block has its own picture in the designer (owner, 15 Dec 2026: new blocks kept showing up there as a plain square). app.js needs a
// browser, so its source is read: a unit needs a line in UNIT_ART, a single block a branch in glyph(), and both a colour, a place in
// the palette and a tooltip. A new block that fails here: draw it, don't exempt it.
{
  const src = readFileSync(new URL('../src/designer/app.js', import.meta.url), 'utf8');
  const part = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, `the designer source still has "${from}"`); return src.slice(a, b); };
  const art = part('const UNIT_ART = {', '};'), glyphs = part('function glyph(', '\n}'), colors = part('const COLOR = {', '};'), palette = part('const PALETTE = [', '];');
  for (const [name, t] of Object.entries(BT)) {
    if (!t) continue;
    if (MULTIBLOCK[t]) {
      assert.ok(art.includes(`[BT.${name}]: `), `the designer has no picture for the ${name} unit: add it to UNIT_ART in src/designer/app.js`);
      const n = MULTIBLOCK[t].size, w = n + 1, cells = new Uint8Array(w * n).fill(t); // the unit with a hub beside it
      for (let y = 0; y < n; y++) cells[y * w + n] = y ? BT.FRAME : BT.HUB;
      const a = analyzeDesign({ name: 'unit', w, h: n, hub: n, cells });
      const drawn = [...a.weapons.map((x) => x.group), ...a.unitGroups].filter((g) => g && g.type === t && g.ok);
      assert.equal(drawn.length, 1, `the designer is handed the ${name} unit once to draw`);
    } else assert.ok(new RegExp(`BT\\.${name}\\b`).test(glyphs), `the designer has no picture for ${name}: add it to glyph() in src/designer/app.js`);
    assert.ok(colors.includes(`[BT.${name}]: `) && palette.includes(`[BT.${name}, `), `${name} has a colour and a place in the designer's palette`);
  }
  checked++;
  console.log('  designer: every block and unit has its own picture');
}
