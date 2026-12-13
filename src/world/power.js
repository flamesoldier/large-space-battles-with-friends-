// How good each ship design really is in a fight, learned from the battles it fights (owner, 13 Dec 2026: "I want admirals to
// work just as well as a person commanding them… fight smartly… get good trades… all players' admirals to work together to get
// the most even battles"; asked whether "even" should go by real strength or by credits: "fine to judge by real strength… as long
// as better designs can be reliably predicted as fleet mixtures and counter designs will usually be made as a war progresses").
//
// Credits alone don't decide a battle: 100,000 cr of well-designed ships can beat 150,000 of poor ones. A person who has
// watched a few battles knows that; so do the admirals. So that it holds for mixed fleets and for counter-designs brought in
// during a war, the unit that is rated is the DESIGN, not the player, plus a correction for each design against each opposing
// player (a design can be good against one player's ships and poor against another's):
//
//   - every design has a rating (the log of a strength multiplier, 0 = par) and a count of how much it has been seen. A fleet's
//     true strength is the sum over its designs of ships × price × multiplier, so two fleets of the same player with different
//     mixtures are told apart;
//   - a design never seen starts at half its owner's average rating (a good designer's next ship is probably good too) and learns
//     fast: its first battles move it almost all the way to what they showed, later ones less (POWER_SLOW), and of two sides the
//     one whose designs are less well known takes more of the surprise, so a new counter-design is known after a battle or two
//     while the proven design it beat isn't thrown about;
//   - after every two-sided battle, three things are learned. (1) Between the sides: what each side's credits were worth against
//     the other's (Lanchester's square law: power₀ ÷ power₁ = hurt₁·v₁² ÷ (hurt₀·v₀²), multiplier = √power), compared with what
//     the ratings expected; the difference goes to the designs on each side by their share of its value. (2) Within each side:
//     a design that dealt more damage for its price than its side did, and lost a smaller share, is rated up against its
//     fleet-mates, and the other way round (so the good and the bad design in one fleet come apart). (3) Against this opponent:
//     part of the surprise goes into a correction for each design against that player's ships in particular (a counter-design
//     is good against the fleet it was built to beat, not against everyone).
//   Admirals' known bonuses are taken out first; big, even battles count most; one battle can only say so much.
//
// world.power = { d: { [designId]: [rating, seen] }, o: { [playerId | 'm']: [average rating, seen] }, x: { 'designId|playerId': offset } }
// ('m' = militia; x is that design against that player's ships in particular). Absent (older saves, no battles yet) = par for everything.
// Imports nothing from world.js (like admiralBonus.js).

export const POWER_MAX = 1.1; // ratings stay within ±this (a multiplier of ⅓ … 3)
export const POWER_STEP = 0.7; // the most one battle can say between the sides (a multiplier of 2 either way)
export const POWER_FULL = 30000; // credits on the smaller side for a battle to count in full
export const POWER_FAST = 0.8; // how far a design's first full battle moves it toward what the battle showed
export const POWER_SLOW = 0.25; // … and a well-known design's
export const POWER_WITHIN = 0.5; // how far one battle moves a design toward how it did against its own fleet-mates
export const POWER_PAIR = 0.3; // how far one battle moves a design's correction against that opponent
export const POWER_PAIR_MAX = 0.5;
export const POWER_PRIOR = 0.5; // a design never seen starts at this share of its owner's average

const keyOf = (o) => (o === null || o === undefined ? 'm' : o);
const clamp = (x, m) => Math.max(-m, Math.min(m, x));

/** A design's rating (log of the strength multiplier; 0 = par). `owner` is used for one never seen in a battle. */
export function designPower(world, d, owner) {
  const P = world.power;
  if (!P) return 0;
  const r = P.d?.[d];
  if (r) return r[0];
  const o = P.o?.[keyOf(owner)];
  return o ? POWER_PRIOR * o[0] : 0;
}

/** What a credit of this design counts for in the council's sums. */
export const designRate = (world, d, owner) => Math.exp(designPower(world, d, owner));

/** How much better (log) this design does against player e's ships in particular than its rating says. */
export function versusPower(world, d, e) {
  const X = world.power?.x;
  if (!X || e === null || e === undefined) return 0;
  return X[`${d}|${e}`] || 0;
}

/** A player's average rating so far (for tests and tools). */
export const powerOf = (world, o) => world.power?.o?.[keyOf(o)]?.[0] || 0;
export const rateOf = (world, o) => Math.exp(powerOf(world, o));

/**
 * Learn from a battle. `sides`: exactly two entries [{ parts: [{ o, d, value, lost, dealt?, k? }] }], one part per group of
 * ships (o owner, d design id, value and lost in credits, dealt = damage it did, k = the admirals' bonus those ships fought
 * with as a strength multiplier). Admirals' own ships are left out by the caller (they never die). Returns the difference
 * between what the battle showed and what was expected (for tests), or 0 if it says nothing.
 */
export function notePower(world, sides) {
  if (!sides || sides.length !== 2) return 0;
  const owners = sides.map((s) => [...new Set(s.parts.map((p) => keyOf(p.o)))]);
  const foe = [owners[1].length === 1 && owners[1][0] !== 'm' ? owners[1][0] : null, owners[0].length === 1 && owners[0][0] !== 'm' ? owners[0][0] : null]; // each side's one opponent, if it is one player
  const tot = sides.map((s, i) => {
    let value = 0, lost = 0, strength = 0, dealt = 0, rated = 0;
    for (const p of s.parts) {
      const r = designPower(world, p.d, p.o) + versusPower(world, p.d, foe[i]);
      value += p.value; lost += Math.min(p.lost, p.value); dealt += p.dealt || 0;
      strength += p.value * (p.k || 1) * Math.exp(r); rated += p.value * r;
    }
    return { value, lost, strength, dealt, mean: value > 0 ? rated / value : 0 };
  });
  if (!(tot[0].value > 0 && tot[1].value > 0)) return 0;
  const hurt = tot.map((t) => t.lost * (2 * t.value - t.lost) / (t.value * t.value)); // 0 … 1: the square-law damage each side took
  if (!(hurt[0] > 0 || hurt[1] > 0)) return 0; // nobody lost anything: says nothing
  const eps = 0.02;
  const shown = 0.5 * Math.log((hurt[1] + eps) / (hurt[0] + eps)) + Math.log(tot[1].value / tot[0].value);
  const expected = Math.log((tot[0].strength / tot[0].value) / (tot[1].strength / tot[1].value));
  const err = clamp(shown - expected, POWER_STEP);
  const small = Math.min(tot[0].value, tot[1].value), big = Math.max(tot[0].value, tot[1].value);
  const weight = Math.min(1, small / POWER_FULL) * Math.sqrt(small / big);
  if (!(weight > 1e-4)) return 0;
  const P = (world.power ??= {});
  P.d ??= {}; P.o ??= {}; P.x ??= {};
  const learn = (seen) => POWER_SLOW + (POWER_FAST - POWER_SLOW) / (1 + seen); // fast at first, slower once known
  // The side whose designs are less well known takes more of the surprise (a new counter-design beating a proven ship says
  // more about the new design than about the proven one).
  const unsure = sides.map((s, i) => s.parts.reduce((a, p) => a + p.value * learn(P.d[p.d]?.[1] || 0), 0) / tot[i].value);
  sides.forEach((s, i) => {
    const sign = (i === 0 ? 1 : -1) * unsure[i] / (unsure[0] + unsure[1]), T = tot[i];
    const lossS = T.lost / T.value, perS = T.dealt > 0 ? T.dealt / T.value : 0;
    for (const p of s.parts) {
      if (!(p.value > 0)) continue;
      const share = p.value / T.value;
      const cur = P.d[p.d] || [designPower(world, p.d, p.o), 0];
      const seen = cur[1], rate = learn(seen);
      const w = weight * Math.min(1, share * 2); // a design that was a sliver of its fleet learns little from that battle
      // (1) between the sides
      let r = cur[0] + rate * w * sign * err;
      // (2) against its own fleet-mates: damage dealt for its price, and the share of it that was lost
      if (s.parts.length > 1 && perS > 0) {
        const off1 = clamp(Math.log(((p.dealt || 0) / p.value + 0.05 * perS) / (perS * 1.05)), 1);
        const tough = clamp(Math.log((1 - Math.min(p.lost, p.value) / p.value + 0.15) / (1 - lossS + 0.15)), 1);
        const z = 0.5 * off1 + 0.5 * tough; // (strength ∝ √(damage × toughness))
        r += POWER_WITHIN * rate * w * (z - (cur[0] - T.mean));
      }
      P.d[p.d] = [clamp(r, POWER_MAX), Math.round((seen + w) * 1000) / 1000];
      // (3) part of the surprise is put down to this design against this opponent in particular
      if (foe[i] !== null) { const k = `${p.d}|${foe[i]}`; P.x[k] = clamp((P.x[k] || 0) + POWER_PAIR * w * sign * err, POWER_PAIR_MAX); }
      const k = keyOf(p.o), O = P.o[k] || [0, 0], a = Math.min(0.5, (w * share) / (O[1] + w * share + 1e-9) + 0.1 * w * share);
      P.o[k] = [clamp(O[0] + a * (P.d[p.d][0] - O[0]), POWER_MAX), Math.round((O[1] + w * share) * 1000) / 1000];
    }
  });
  return err;
}
