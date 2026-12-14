// How easily ships reach the old turn-rate cap (raw 2.5; soft cap since 15 Dec 2026, MOVE.turnCap). For each generated class: its raw turn (MOVE.turnK × torque ÷ I,
// before the cap) and how many thrusters a player needs in the corners (side-facing, at nose and tail) to reach the cap,
// and what share of its mass/price that is. Usage: node tools/turn-rate.mjs
import { BT, BLOCKS, thrustInfo, moveStats, MOVE } from '../src/shared/blocks.js';
import { makeDesign } from '../src/shared/designs.js';

const S = 1.5;
const raw = (info) => (MOVE.turnK * Math.min(info.tp, info.tn)) / info.I;
console.log(`turnK ${MOVE.turnK}; raw turn shown before the soft cap ${MOVE.turnCap} × tanh(raw ÷ ${MOVE.turnCap}) (top ${Math.round(MOVE.turnCap * S * 57.3)}°/s; the old hard cap was raw 2.5 = 215°/s)\n`);
console.log('class        raw turn (min/median/max of 20)   capped share | corner thrusters to cap (blocks, % of mass)');
for (const cls of ['corvette', 'frigate', 'destroyer', 'cruiser', 'battleship', 'titan', 'dreadnought']) {
  const rs = [];
  let capCorner = [];
  for (let s = 1; s <= 20; s++) {
    const d = makeDesign(cls, s * 7919);
    const info = thrustInfo(d.cells, d.w, d.h);
    rs.push(raw(info));
    if (s <= 3) {
      // Add k thrusters at each of the 4 corners' outer cells (top/bottom rows at the nose and tail) until it caps.
      let k = 0, mass = info.mass;
      for (k = 1; k < 4000; k++) {
        const w = d.w, h = d.h + 2, cells = new Uint8Array(w * h);
        for (let y = 0; y < d.h; y++) for (let x = 0; x < w; x++) cells[(y + 1) * w + x] = d.cells[y * d.w + x];
        let put = 0;
        for (let x = 0; x < w && put < 4 * k; x++) for (const xx of [x, w - 1 - x]) for (const y of [0, h - 1]) {
          if (put >= 4 * k) break;
          const i = y * w + xx; if (!cells[i]) { cells[i] = BT.THRUSTER; put++; }
        }
        const inf = thrustInfo(cells, w, h);
        if (raw(inf) >= 2.5) { mass = inf.mass; capCorner.push(`${put} (${Math.round((put * 1.5 * 100) / mass)}%)`); break; }
      }
      if (k >= 4000) capCorner.push('never');
    }
  }
  rs.sort((a, b) => a - b);
  const capped = rs.filter((r) => r >= 2.5).length / rs.length;
  console.log(`${cls.padEnd(12)} ${rs[0].toFixed(2).padStart(6)} ${rs[10].toFixed(2).padStart(6)} ${rs[19].toFixed(2).padStart(6)}                ${(capped * 100).toFixed(0).padStart(3)}%   | ${capCorner.join(', ')}`);
}
