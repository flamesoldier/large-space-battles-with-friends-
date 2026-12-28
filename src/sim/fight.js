// The battle for a scenario (planEvent): block by block (battle.js), or, too big for that, every ship of it by sections (fleet.js).
import { Battle } from './battle.js';
import { FleetBattle } from './fleet.js';
import { battleOptions, placeWhole } from '../world/battleSetup.js';

export function battleFor(B) {
  if (B.whole) return new FleetBattle({ designs: B.designs, spots: placeWhole(B), seed: B.seed, maxTime: B.maxTime, ...battleOptions(B) });
  return new Battle({ designs: B.designs, ships: B.ships, seed: B.seed, maxTime: B.maxTime, ...battleOptions(B) });
}
