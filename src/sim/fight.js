// The battle for a scenario (planEvent): block by block (battle.js); too big for that, every ship of it by sections (fleet.js); far too big
// even for that, every ship of it in wings (wings.js, still fleet.js).
import { Battle } from './battle.js';
import { FleetBattle } from './fleet.js';
import { planWings } from './wings.js';
import { battleOptions, placeWhole } from '../world/battleSetup.js';

/** opts.wings: { from, units } to try wings at other sizes (tools), or false for never. */
export function battleFor(B, opts = {}) {
  if (B.whole) {
    const W = opts.wings === false ? null : planWings(B, opts.wings);
    return new FleetBattle({ designs: B.designs, spots: W ? W.spots : placeWhole(B), wings: W ? W.wings : null, seed: B.seed, maxTime: B.maxTime, ...battleOptions(B) });
  }
  return new Battle({ designs: B.designs, ships: B.ships, seed: B.seed, maxTime: B.maxTime, ...battleOptions(B) });
}
