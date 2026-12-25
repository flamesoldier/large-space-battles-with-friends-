// Where a design's blocking problems are, so the designer can point at them (owner, 25 Dec 2026: "One of my players was
// complaining they couldn't build their ship because of a red block (not connected to the ship) and couldn't find it").
// No DOM here, so it can be tested in Node.

import { analyzeDesign } from '../shared/shipStats.js';

/**
 * The spots that stop a design being built, in the design's own cells: { spots: [{ x0, y0, x1, y1, kind, n }], hubCut }.
 * kind 'loose': a clump of n blocks touching each other but not joined to the hub; 'unit': a broken or touching unit;
 * 'hub': the hub itself. hubCut: more blocks are cut off than joined to the hub, so it's the hub that is out of place:
 * the one spot is the hub, and nobody should be offered to remove "the loose blocks" (that would be the ship).
 */
export function problemSpots(design, info = analyzeDesign(design)) {
  const { w } = design, units = info.badGroups.map((q) => ({ x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1, kind: 'unit', n: 1 }));
  if (info.loose.length * 2 > info.blocks) {
    const x = design.hub % w, y = (design.hub / w) | 0;
    return { spots: [{ x0: x, y0: y, x1: x, y1: y, kind: 'hub', n: 1 }, ...units], hubCut: true };
  }
  const left = new Set(info.loose), spots = [];
  for (const start of info.loose) {
    if (!left.delete(start)) continue;
    const q = [start], s = { x0: w, y0: Infinity, x1: 0, y1: 0, kind: 'loose', n: 0 };
    for (let k = 0; k < q.length; k++) {
      const c = q[k], x = c % w, y = (c / w) | 0;
      s.x0 = Math.min(s.x0, x); s.x1 = Math.max(s.x1, x); s.y0 = Math.min(s.y0, y); s.y1 = Math.max(s.y1, y); s.n++;
      for (const m of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (left.delete(m)) q.push(m);
    }
    spots.push(s);
  }
  return { spots: [...spots, ...units], hubCut: false };
}
