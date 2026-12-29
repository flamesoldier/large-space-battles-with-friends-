// The third way to fight a battle (owner, 30 Dec 2026: "another engine for really really big battles"; his: 3,392,315 ships, 10 hours of work,
// then a recording too big to put together). Same resolver as fleet.js, but its units are WINGS: up to a few hundred small ships of one
// design that fly, aim and are shot at together. Every ship is there, fires, and dies on its own. How many ships to a wing follows from
// the battle: about WING_UNITS units whatever its size, small ships grouped first, a giant only when there is no other way.
// Defences, admirals' ships and merchants are never grouped. What a hit does to a ship of a wing: toughness() below.
import { placeWhole, shipsIn } from '../world/battleSetup.js';
import { wingShape } from '../shared/wings.js';

export const WING_FROM = 150e3, WING_UNITS = 110e3;

export function planWings(scen, { from = WING_FROM, units = WING_UNITS } = {}) {
  const G = scen.groups, ships = shipsIn(scen);
  if (!(ships > from)) return null;
  const D = scen.designs, room = scen.di.map((d) => (D[d].w + 22) * (D[d].h + 22));
  const per = (gi, K) => { const g = G[gi]; return g.fixed || g.flag || g.merchant ? 1 : Math.max(1, Math.min(g.n, 20000, Math.floor(K / room[gi]))); };
  const count = (K) => { let n = 0; for (let i = 0; i < G.length; i++) n += Math.ceil(G[i].n / per(i, K)); return n; };
  let alone = 0; for (const g of G) if (g.fixed || g.flag || g.merchant) alone += g.n;
  units = alone + Math.max(units - alone, units / 3); // (never whole fleets in one wing because a world has very many defences)
  let lo = 0, hi = 1024; while (count(hi) > units && hi < 1e13) { lo = hi; hi *= 2; }
  for (let q = 0; q < 30; q++) { const m = (lo + hi) / 2; if (count(m) > units) lo = m; else hi = m; }
  const designs = [], di = [], real = [], groups = [], at = [], cnt = []; let start = 0;
  G.forEach((g, gi) => { // each wing laid out as if it were one ship the size of its formation
    const m = per(gi, hi), n = Math.ceil(g.n / m), d = D[scen.di[gi]];
    let box = d; if (m > 1) { const S = wingShape(d.w, d.h, Math.ceil(g.n / n)); box = { ...d, w: S.W, h: S.H }; }
    di.push(designs.length); designs.push(box); real.push(scen.di[gi]); groups.push({ ...g, n, start }); at.push(start); cnt.push(n); start += n;
  });
  const spots = placeWhole({ ...scen, groups, designs, di }), num = new Int32Array(start), first = new Uint32Array(start);
  for (let k = 0; k < start; k++) spots.design[k] = real[spots.design[k]];
  G.forEach((g, gi) => { const n = cnt[gi]; for (let k = 0; k < n; k++) { const a = Math.floor((g.n * k) / n); first[at[gi] + k] = g.start + a; num[at[gi] + k] = Math.floor((g.n * (k + 1)) / n) - a; } });
  return { spots, wings: { ships, num, first, at, cnt } };
}

export const TOUGH_LOW = -10, TOUGH_N = 14;
/**
 * How many hits of a given size it takes to destroy one ship of a design, found by shooting one of them with fleet.js's own section
 * damage (make: a battle of just that ship): need[b] for hits of 2^(b + TOUGH_LOW) of its health; lost: the health gone when it dies.
 */
export function toughness(b, hpAll, scale) {
  const need = new Float32Array(TOUGH_N), rng = b.rng; let lost = 0, m = 0;
  for (let q = TOUGH_N - 1; q >= 0; q--) {
    if (q < 4) { need[q] = need[q + 1] * 2; continue; } // (hits this small only wear it down)
    const dmg = hpAll * 2 ** (q + TOUGH_LOW) * scale, tries = q > 7 ? 60 : 16; let n = 0;
    for (let k = 0; k < tries; k++) {
      b.dead[0] = 0; b.lost[0] = 0; b.shield[0] = 0; b.shDown[0] = 1; b.white[0] = 0; b.teamAlive[0] = 1; b.num[0] = 1; b.Sq.n = 0;
      for (let h = 0; h < 5000 && !b.dead[0]; h++) { const a = rng() * 6.283; n++; b.hit(0, dmg, 1, -1, 1, Math.cos(a), Math.sin(a)); if (b.cutUp) { b.breakUp(0); b.cutUp = null; } }
      lost += Math.min(hpAll, b.lost[0]); m++;
      for (const c in b.R) b.R[c].n = 0; for (const L of b.booms) L.length = 0;
    }
    need[q] = Math.max(1, n / tries);
  }
  return { need, hp: hpAll, lost: lost / m };
}
