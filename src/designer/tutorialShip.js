// The Basic tutorial's ship (11 Dec 2026): a plain armoured hull the player finishes in the designer by putting 2 lasers
// on its top and bottom edges and 5 thrusters along its back (the glowing squares). No DOM, so the tests can check it.
import { BT } from '../shared/blocks.js';

export const TUT_W = 13, TUT_H = 9, TUT_HUB = [6, 4];
export const TUT_LASERS = [[8, 1], [8, 7]];
export const TUT_THRUSTERS = [[0, 2], [0, 3], [0, 4], [0, 5], [0, 6]];

/** The hull as the tutorial starts it (no guns, no engines), or finished (what the player is shown how to make). */
export function tutorialHull(finished = false) {
  const cells = new Uint8Array(TUT_W * TUT_H), set = (x, y, t) => { cells[y * TUT_W + x] = t; };
  for (let y = 2; y <= 6; y++) for (let x = 1; x <= 11; x++) set(x, y, BT.ARMOR);
  for (let y = 3; y <= 5; y++) set(12, y, BT.ARMOR);
  set(TUT_HUB[0], TUT_HUB[1], BT.HUB);
  if (finished) { for (const [x, y] of TUT_LASERS) set(x, y, BT.LASER); for (const [x, y] of TUT_THRUSTERS) set(x, y, BT.THRUSTER); }
  return { name: 'My first ship', cls: 'frigate', w: TUT_W, h: TUT_H, cells, hub: TUT_HUB[1] * TUT_W + TUT_HUB[0], stance: 'line' };
}

/**
 * The Defences tour's starter defence (14 Dec 2026, owner: "make it a very small defence because at the start of the game
 * players shouldn't be spending money on defence… few blocks and a laser"): a small armour block, hub inside, one laser
 * on the front (right-hand) edge, which faces the enemy. Costs well under 100 cr as a defence.
 */
export const TUT_DEF_W = 6, TUT_DEF_H = 5, TUT_DEF_LASER = [5, 2];
export function tutorialDefence() {
  const cells = new Uint8Array(TUT_DEF_W * TUT_DEF_H), set = (x, y, t) => { cells[y * TUT_DEF_W + x] = t; };
  for (let y = 0; y < TUT_DEF_H; y++) for (let x = 0; x < 5; x++) set(x, y, BT.ARMOR);
  set(2, 2, BT.HUB);
  set(TUT_DEF_LASER[0], TUT_DEF_LASER[1], BT.LASER);
  return { name: 'Starter defence', cls: 'frigate', w: TUT_DEF_W, h: TUT_DEF_H, cells, hub: 2 * TUT_DEF_W + 2, stance: 'line' };
}
