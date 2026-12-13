// How good each player's ships really are in a fight, learned from the battles they fight (owner, 13 Dec 2026: "I want
// admirals to work just as well as a person commanding them… fight smartly… get good trades… all players' admirals to work
// together to get the most even battles").
//
// Credits alone don't decide a battle: one player's 100,000 cr of well-designed ships can beat another's 150,000. A person
// who has watched a few battles knows that; so do the admirals now. After every two-sided battle the result says how much
// each side's credits were worth against the other's (Lanchester's square law: strength ∝ fighting power per credit ×
// credits², so power₀ ÷ power₁ = losses₁(2·value₁ − losses₁) ÷ losses₀(2·value₀ − losses₀); a fleet's strength in credits
// is its value × √power). Each player keeps a rating (the log of that multiplier, 0 = par) nudged toward what each battle
// showed, more by big, even battles than by small or one-sided ones. The war council (world.js) multiplies every fleet's
// credits by its owner's rating when it weighs a fight, so "an even battle" means even in the fighting, not in the price.
//
// world.power = { [playerId | 'm' (militia)]: rating }. Absent (older saves, no battles yet) = 0 for everyone.
// Imports nothing from world.js (like admiralBonus.js).

export const POWER_RATE = 0.5; // how far one full-weight battle moves the ratings toward what it showed
export const POWER_MAX = 1.1; // ratings stay within ±this (a multiplier of ⅓ … 3)
export const POWER_STEP = 0.7; // the most one battle can say (a multiplier of 2 either way)
export const POWER_FULL = 30000; // credits on the smaller side for a battle to count in full

const keyOf = (o) => (o === null || o === undefined ? 'm' : o);

/** A player's rating (log of the strength multiplier; 0 = par). */
export const powerOf = (world, o) => world.power?.[keyOf(o)] || 0;

/** What a credit of this player's ships counts for in the council's sums. */
export const rateOf = (world, o) => Math.exp(powerOf(world, o));

/**
 * Learn from a battle. `sides`: exactly two entries [{ parts: [{ o, value, lost, k }] }] (k: the admirals' bonus those
 * ships fought with, as a strength multiplier, already known and so taken out of what the battle shows).
 * Returns the correction applied (for tests), or 0.
 */
export function notePower(world, sides) {
  if (!sides || sides.length !== 2) return 0;
  const tot = sides.map((s) => {
    let value = 0, lost = 0, strength = 0;
    for (const p of s.parts) { value += p.value; lost += Math.min(p.lost, p.value); strength += p.value * (p.k || 1) * rateOf(world, p.o); }
    return { value, lost, strength };
  });
  if (!(tot[0].value > 0 && tot[1].value > 0)) return 0;
  const hurt = tot.map((t) => t.lost * (2 * t.value - t.lost) / (t.value * t.value)); // 0 … 1: the square-law damage each side took
  if (!(hurt[0] > 0 || hurt[1] > 0)) return 0; // nobody lost anything: says nothing
  // ln(strength multiplier of side 0 ÷ side 1) the battle showed, and what the ratings (and bonuses) expected.
  // Lanchester's invariant is power₀·(v₀² − left₀²) = power₁·(v₁² − left₁²), i.e. power₀ ÷ power₁ = hurt₁·v₁² ÷ (hurt₀·v₀²),
  // and the multiplier is √power.
  const eps = 0.02;
  const shown = 0.5 * Math.log((hurt[1] + eps) / (hurt[0] + eps)) + Math.log(tot[1].value / tot[0].value);
  const mult = tot.map((t) => t.strength / t.value); // the multiplier each side was expected to fight with
  const expected = Math.log(mult[0] / mult[1]);
  let err = shown - expected;
  err = Math.max(-POWER_STEP, Math.min(POWER_STEP, err));
  const small = Math.min(tot[0].value, tot[1].value), big = Math.max(tot[0].value, tot[1].value);
  const weight = Math.min(1, small / POWER_FULL) * Math.sqrt(small / big);
  const step = POWER_RATE * weight * err;
  if (!(Math.abs(step) > 1e-6)) return 0;
  world.power ??= {};
  sides.forEach((s, i) => {
    const sign = i === 0 ? 0.5 : -0.5;
    for (const p of s.parts) {
      const k = keyOf(p.o), share = p.value / tot[i].value;
      world.power[k] = Math.max(-POWER_MAX, Math.min(POWER_MAX, (world.power[k] || 0) + sign * step * share));
    }
  });
  return step;
}
