// Wings (owner, 30 Dec 2026: a battle of 3.4 million ships): in the very biggest battles small ships of one design fly and fight as a wing
// (src/sim/wings.js, fleet.js). Every ship of it is still there; this says where each one is round its wing's middle, a pure function of
// time shared by the battle (where shots leave and land) and the viewer (where ships are drawn).
import { hash01 } from './rng.js';

/** A wing of n ships of w x h: its rows and columns, a ship's room (gx, gy), its radius (r) and how far out a ship can ever be (R). */
export function wingShape(w, h, n) {
  const gap = Math.min(22, 7 + 0.3 * Math.max(w, h)), gx = w + gap, gy = h + gap, cols = Math.max(1, Math.round(Math.sqrt((n * gy) / (2 * gx)))), rows = Math.ceil(n / cols);
  return { n, cols, rows, gap, gx, gy, step: n % 61 ? 61 : n % 67 ? 67 : 71, W: cols * gx, H: rows * gy, r: Math.sqrt((cols * gx * rows * gy) / Math.PI), R: Math.hypot(cols * gx, rows * gy) * 0.85 + 2 * gap };
}

/** Ship j of wing u at tick t: out.x, out.y from the wing's middle. Neat rows at the start; they loosen and weave as the battle goes on. */
export function wingPlace(S, u, j, t, out) {
  const s = (j * S.step + u) % S.n, c = s % S.cols, r = (s / S.cols) | 0, k = Math.min(1, t / 2400), open = 1 + 0.45 * k, amp = S.gap * (0.25 + 0.9 * k), id = (u * 977 + j) | 0;
  const a = hash01(id, 1), b = hash01(id, 2), e = hash01(id, 3), f = hash01(id, 4);
  out.x = (c - (S.cols - 1) / 2 + (a - 0.5) * 0.5) * S.gx * open + amp * Math.sin(t * (0.012 + 0.022 * b) + e * 6.283);
  out.y = (r - (S.rows - 1) / 2 + (b - 0.5) * 0.5) * S.gy * open + amp * Math.sin(t * (0.012 + 0.022 * a) + f * 6.283);
  return out;
}
