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
