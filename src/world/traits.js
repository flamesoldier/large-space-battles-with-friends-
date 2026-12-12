/**
 * 3.0 species traits (owner, 12 Dec 2026: "when the game starts after choosing their name and planet a player should choose
 * their species name and bonus, so far i think the choices warlords(+10% bounty income, so they make 100,000 from bounty they
 * get 10,000 extra) or peaceful 10% tax and royalty income(if a player makes 1000cr/h with +100% royalties from the purist
 * government included they now make 1100)").
 *
 * Each player's species gets one trait, chosen once for good, stored on the species: world.species['p<id>'].trait = key.
 * No trait = no bonus (players in a game started before this choose theirs the next time they open the page).
 * More traits can be added here: `bounty` multiplies every bounty the player is paid, `income` the player's whole tax and
 * royalty income (after the government, admiral and every other bonus).
 *
 * Pure, imports nothing of the world rules (citizens.js and world.js both use it).
 */

export const TRAITS = {
  warlords: { name: 'Warlords', bounty: 0.1, blurb: 'Every bounty you are paid for ships and defences you destroy is 10% bigger.', example: '100,000 cr of bounty becomes 110,000.' },
  peaceful: { name: 'Peaceful', income: 0.1, blurb: 'Your tax and royalty income is 10% bigger, on top of every other bonus.', example: '1,000 cr/h (Purist royalties included) becomes 1,100 cr/h.' },
};
export const TRAIT_KEYS = Object.keys(TRAITS);

const spOf = (world, pid) => (pid === null || pid === undefined ? null : world.species?.[`p${pid}`] ?? null);

/** The player's trait key, or null (none chosen, no species, militia). */
export const traitOf = (world, pid) => { const t = spOf(world, pid)?.trait; return TRAITS[t] ? t : null; };
/** Tax and royalty income × this. */
export const traitIncomeMult = (world, pid) => 1 + (TRAITS[traitOf(world, pid)]?.income || 0);
/** Bounty × this. */
export const traitBountyMult = (world, pid) => 1 + (TRAITS[traitOf(world, pid)]?.bounty || 0);
/** Does this player still have a trait to choose? (citizen galaxies only, people still in, not bots) */
export const mayChooseTrait = (world, pid) => {
  const pl = world.players?.[pid], S = spOf(world, pid);
  return !!(world.citizens && pl && !pl.eliminated && !pl.bot && S && !TRAITS[S.trait]);
};

/** Choose your species' trait, once and for good. Returns { ok, error? }. */
export function chooseTrait(world, pid, key) {
  const S = spOf(world, pid);
  if (!world.citizens || !S) return { ok: false, error: 'You have no species in this galaxy.' };
  if (!TRAITS[key]) return { ok: false, error: 'No such species trait.' };
  if (TRAITS[S.trait]) return { ok: false, error: `Your species are ${TRAITS[S.trait].name} for good.` };
  if (world.players[pid]?.eliminated) return { ok: false, error: "You're out of the game." };
  S.trait = key;
  return { ok: true, trait: key };
}
