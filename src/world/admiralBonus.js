// 3.0 admiral bonuses (owner, 9 Dec 2026): the numbers are in src/shared/flagship.js (admiralBonusFor, BOONS). This module only
// reads the world (no imports from world.js, so citizens.js can use it for income without a circular import).
//
// - Damage and health: the ships of an admiral's own fleet in a battle he is in (planEvent tags their groups dmgK / hpK).
// - Income: the tax his home world pays its holder, while he is the holder's active admiral there.
// - Strategic worlds: P.boon (a BOONS key, made by setupBoons for new games) adds its one bonus to the admiral raised there.

// - Commonwealth (11 Dec 2026; income only since 28 Dec): + COMMONWEALTH_SPECIES_BONUS income for every species on his home world, while
//   his player holds it and has the Commonwealth (at time t; income uses the last population count's time, so it stays
//   constant between counts like the rest of citizen income).

import { admiralBonusFor } from '../shared/flagship.js';
import { COMMONWEALTH_SPECIES_BONUS, COMMONWEALTH_MIN_CITIZENS } from '../shared/economy.js';
import { govOf } from './government.js';

/** Species with at least COMMONWEALTH_MIN_CITIZENS citizens on a world. */
export function speciesCount(world, planetId) {
  const C = world.citizens?.[planetId];
  if (!C) return 0;
  let n = 0;
  for (const v of Object.values(C.p)) if (v >= COMMONWEALTH_MIN_CITIZENS) n++;
  return n;
}

/** The Commonwealth's extra income for admiral A at time t (0.35 = +35%), and the species counted: { add, species }. */
export function commonwealthBonus(world, A, t = world.clock) {
  if (!world.gov || govOf(world, A.owner, t) !== 'commonwealth') return { add: 0, species: 0 };
  const P = world.planets[A.planet];
  if (!P || P.owner !== A.owner) return { add: 0, species: 0 };
  const species = speciesCount(world, P.id);
  return { add: Math.round(COMMONWEALTH_SPECIES_BONUS * species * 1000) / 1000, species };
}

/** Admiral A's bonuses { dmg, hp, income } (fractions: 0.15 = +15%) at time t. */
export const admiralBonus = (world, A, t = world.clock) => admiralBonusFor(A.level, world.planets[A.planet]?.boon ?? null, commonwealthBonus(world, A, t).add);

/** Tax multiplier of every world whose holder's active admiral there has an income bonus: Map(planetId → 1.15…). */
export function taxMults(world, t = world.clock) {
  const out = new Map();
  if (!world.admirals) return out;
  for (const A of Object.values(world.admirals)) {
    if (!A.active) continue;
    const P = world.planets[A.planet];
    if (!P || P.owner !== A.owner) continue;
    const inc = admiralBonus(world, A, t).income;
    if (inc > 0) out.set(P.id, 1 + inc);
  }
  return out;
}

/** One world's tax multiplier (1 when it has none). */
export const taxMultAt = (world, P, t = world.clock) => taxMults(world, t).get(P.id) ?? 1;
