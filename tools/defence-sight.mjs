// Can a defence's guns shoot an enemy that has come in among its own blocks? (owner, 21 Dec 2026: rockets behind a
// barrier "don't seem to fire" at enemies coming through the gap.) A U-shaped fort: a wall front and two side walls,
// a gap in the middle of the front, missile launchers and cannons at the back. One enemy sits just inside the gap,
// one off to the side inside the fort, one outside in front. Prints which guns fire at which.
// Usage: node tools/defence-sight.mjs
import { Battle } from '../src/sim/battle.js';
import { BT } from '../src/shared/blocks.js';
import { analyzeDesign } from '../src/shared/shipStats.js';

export function fort() {
  const w = 60, h = 61, cells = new Uint8Array(w * h);
  const set = (x, y, t) => { cells[y * w + x] = t; };
  for (let x = 0; x < w; x++) { set(x, 0, BT.HEAVY); set(x, h - 1, BT.HEAVY); } // side walls
  for (let y = 0; y < h; y++) { set(0, y, BT.FRAME); if (y < 26 || y > 34) set(w - 1, y, BT.HEAVY); } // back, and the front wall with a 9-block gap
  for (let y = 20; y <= 40; y++) { set(1, y, BT.FRAME); set(2, y, y % 4 === 0 ? BT.MISSILE : y % 4 === 2 ? BT.CANNON : BT.FRAME); }
  const hub = 30 * w + 1; cells[hub] = BT.HUB;
  return { name: 'Funnel fort', cls: 'battleship', w, h, cells, hub, stance: 'line' };
}
const brick = () => {
  const w = 6, h = 6, cells = new Uint8Array(36).fill(BT.HEAVY);
  cells[0] = BT.LASER; // armed (so it counts as a threat and the battle doesn't end at once); its arc points away from the fort
  return { name: 'Target', cls: 'corvette', w, h, cells, hub: 14, stance: 'line' };
};

export function run(where, seconds = 60) {
  const f = fort(), a = analyzeDesign(f);
  if (!a.ok) throw new Error(a.errors.join('; '));
  // Fort centre at (0, 0) facing +x: its grid runs x -30..30, y -30.5..30.5. Enemy fixed (so it stays put), unarmed.
  const b = new Battle({ designs: [f, brick()], ships: [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }, { design: 1, team: 1, x: where[0], y: where[1], a: Math.PI, fixed: true }], seed: 1, maxTime: seconds });
  const fe = b.ents[0], tg = b.ents[1], hp0 = tg.alive;
  let shots = 0; const n0 = () => b.R.shotKind?.n ?? 0; const s0 = n0();
  while (!b.done && b.tick < seconds * 10) b.step();
  shots = n0() - s0;
  if (process.env.DEBUG) console.log(b.tick, b.done, fe.weapons.map((w) => `${w.type}:${w.buried ? 'B' : (w.m0 >>> 0).toString(16) + '/' + (w.m1 >>> 0).toString(16)}`).join(' '));
  return { shots, hurt: hp0 - (tg.dead ? 0 : tg.alive), dead: !!tg.dead };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] !== "--demo") {
  for (const [name, p] of [['outside, in front', [120, 0]], ['just inside the gap', [15, 0]], ['inside, off to one side', [15, -18]], ['inside, far side', [12, 20]]]) {
    const r = run(p);
    console.log(`${name.padEnd(26)} shots ${String(r.shots).padStart(4)}  damage ${String(Math.round(r.hurt)).padStart(6)}${r.dead ? '  (destroyed)' : ''}`);
  }
}

/**
 * A small battle to watch (replay page): the funnel fort against gunboats holding still (fixed, so it's easy to see who
 * shoots whom), four inside the fort, three outside in front. `node tools/defence-sight.mjs --demo out.bin` writes the packed replay
 * (then `node tools/replay-page.mjs --file out.bin page.html "title"`).
 */
export async function demo(out) {
  const { packReplay } = await import('../src/shared/replayFormat.js');
  const { writeFileSync } = await import('node:fs');
  const w = 7, h = 5, cells = new Uint8Array(w * h).fill(BT.ARMOR);
  for (let y = 0; y < h; y++) cells[y * w] = BT.THRUSTER;
  cells[2 * w + w - 1] = BT.CANNON;
  const boat = { name: 'Gunboat', cls: 'corvette', w, h, cells, hub: 2 * w + 3, stance: 'charge' };
  cells[boat.hub] = BT.HUB;
  const ships = [{ design: 0, team: 0, x: 0, y: 0, a: 0, fixed: true }];
  for (const [x, y] of [[12, -16], [16, 14], [6, 2], [20, -4]]) ships.push({ design: 1, team: 1, x, y, a: Math.PI, fixed: true });
  for (let k = 0; k < 3; k++) ships.push({ design: 1, team: 1, x: 120, y: -20 + 20 * k, a: Math.PI, fixed: true });
  const b = new Battle({ designs: [fort(), boat], ships, seed: 3, maxTime: 90 });
  b.run();
  const r = b.toReplay();
  writeFileSync(out, packReplay(r.meta, r.cols));
  const left = b.ents.filter((e) => e.team === 1 && e.kind === 0 && !e.dead && !e.hubDead).length;
  const fe = b.ents[0];
  console.log(`demo: ${(b.tick / 10).toFixed(0)} s (${b.endReason}), gunboats left ${left} of ${ships.length - 1}, fort guns left ${fe.dead ? 0 : fe.weapons.length}`);
}
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === '--demo') await demo(process.argv[3]);
