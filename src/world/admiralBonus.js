// 3.0 admiral bonuses (owner, 9 Dec 2026): the numbers are in src/shared/flagship.js (admiralBonusFor, BOONS). This module only
// reads the world (no imports from world.js, so citizens.js can use it for income without a circular import).
//
// - Damage and health: the ships of an admiral's own fleet in a battle he is in (planEvent tags their groups dmgK / hpK).
// - Income: the tax his home world pays its holder, while he is the holder's active admiral there.
// - Strategic worlds: P.boon (a BOONS key, made by setupBoons for new games) adds its one bonus to the admiral raised there.

import { admiralBonusFor } from '../shared/flagship.js';

/** Admiral A's bonuses { dmg, hp, income } (fractions: 0.15 = +15%). */
export const admiralBonus = (world, A) => admiralBonusFor(A.level, world.planets[A.planet]?.boon ?? null);

/** Tax multiplier of every world whose holder's active admiral there has an income bonus: Map(planetId → 1.15…). */
export function taxMults(world) {
  const out = new Map();
  if (!world.admirals) return out;
  for (const A of Object.values(world.admirals)) {
    if (!A.active) continue;
    const P = world.planets[A.planet];
    if (!P || P.owner !== A.owner) continue;
    const inc = admiralBonus(world, A).income;
    if (inc > 0) out.set(P.id, 1 + inc);
  }
  return out;
}

/** One world's tax multiplier (1 when it has none). */
export const taxMultAt = (world, P) => taxMults(world).get(P.id) ?? 1;
