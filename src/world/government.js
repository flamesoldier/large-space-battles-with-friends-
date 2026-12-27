// 3.0 governments (owner, 7 Dec 2026: "my players wanted government types this would be a research after pirates…
// once researched this would give you a choice between 3 government types the first gives the player a boost to citizen
// production speed from 1% to 1.5%. the second type enables you to fight a species(not their own) this gets rid of a
// species on a planet that player owns but the citizens create a mixed fleet rebellion equal to 72 hours worth of income
// of the citizens of that type if it was a militia species the fleet is a militia fleet if it was a player species the
// fleet belongs to that player if the militia or player takes the world they now own it, the citizen fleet never leaves.
// the 3rd government type can incite a rebellion of their own species on any world even if they don't own it but it has
// to be that players species").
//
// Owner's answers (AskUserQuestion): rebellions are fought after the usual 3-hour hold; no limit on how often; switching
// government took 24 hours (the old one stayed in force meanwhile) until 11 Dec 2026, when the choice became permanent.
//
// This file is pure (no world.js import): which government a player has, and the growth it gives. The rebellions
// themselves (purgeSpecies, inciteRebellion) are in world.js beside the sieges they start.
//
// Data: world.gov = { [pid]: { cur: key | null, next: key | null, at: game time the switch to `next` happens } }, made on
// the first choice (older saves have none: nobody has a government).

import { POP_GROWTH, GOV_SWITCH_HOURS, COMMONWEALTH_SPECIES_BONUS, COMMONWEALTH_REFUGEES, PURIST_ROYALTY_MULT, LIBERATION_BIRTH_MULT } from '../shared/economy.js';
import { hasTech, TECH } from './research.js';
import { HOUR_MS } from './rules.js';

// Second version (owner, 11 Dec 2026; numbers and his words in economy.js): the Commonwealth's admirals get an income bonus for every
// species on their home world (admiralBonus.js) and its worlds' citizens flee when one falls (world.js refugeesFlee), the Purist Regime doubles its royalties and the Liberation Front's
// species are born twice as fast (citizens.js, trade.js). Purging and taking up arms are unchanged.
const pct = (x) => `${Math.round(x * 100)}%`;
export const GOVS = [
  { key: 'commonwealth', name: 'Commonwealth', short: 'Many species, safe haven',
    what: `Each admiral's home world pays you +${pct(COMMONWEALTH_SPECIES_BONUS)} tax for every species living there (yours, other players' and natives alike): ${pct(3 * COMMONWEALTH_SPECIES_BONUS)} more with three. And your worlds are a safe haven: when you lose a world, ${pct(COMMONWEALTH_REFUGEES)} of every species there flees to your nearest world, even if its housing is full.`,
    unit: "Dimension Aurora Horror's summoning circle (20×20, 8,000 cr): at the start of every battle it summons a Dimension Aurora Horror from another dimension who strikes with a sword of light and gives your hardest-hit ships white shields. Fragile: she dies if the circle is shot up." },
  { key: 'purist', name: 'Purist Regime', short: 'Double royalties, purge other species',
    what: `Your own species pays you ${PURIST_ROYALTY_MULT}× the royalties, wherever it lives. And purge any species but your own from any of your worlds, as often as you like: each purge drives that species off that world, and they rise up against you as a rebel fleet worth 72 hours of their income. Natives rebel as militia, a player's species as that player's fleet. Or send a species away in peace to a world of a player you're not at war with, if they accept them.`,
    unit: "Dimension Umbra Horror's summoning mirror (20×20, 6,500 cr): at the start of every battle it summons a Dimension Umbra Horror from another dimension, fast and deadly, who crawls up to ships, leaps onto their hulls and tears at them with a quick burst of five claw strikes, and curses the enemy's hardest hitters: −30% damage for the rest of the battle. Fragile: she dies if the mirror is shot up." },
  { key: 'liberation', name: 'Liberation Front', short: 'Twice the births, take up arms',
    what: `Your species is born ${LIBERATION_BIRTH_MULT === 2 ? 'twice' : `${LIBERATION_BIRTH_MULT}×`} as fast wherever it lives: growth, cloning vats and merchants' cloning vats. And your species can take up arms: on your worlds and your allies' they become ships guarding the world for good, and doing this on an ally's world doesn't start a war with them; on a militia world, or a world of a player you're at war with, they rise up and fight for it (once every 12 hours a world). A fleet worth 72 hours of their income. You can still declare war on anyone, as usual.`,
    unit: "Dimension Inferno Horror's summoning gate (20×20, 11,500 cr): at the start of every battle it summons a Dimension Inferno Horror from another dimension that breathes cones of fireballs at close range and fires up your hardest hitters: +30% damage for the rest of the battle. Fragile: it dies if the gate is shot up." },
];
export const GOV = Object.fromEntries(GOVS.map((g) => [g.key, g]));
export const GOV_SWITCH_MS = GOV_SWITCH_HOURS * HOUR_MS;

/** Has this galaxy got governments at all (research games)? */
export const govOn = (world) => !!world.research && !!TECH.gov;

/** `pid`'s government in force at game time t (a switch counts from its time), or null. */
export function govOf(world, pid, t = world.clock) {
  const g = world.gov?.[pid];
  if (!g) return null;
  return g.next && t >= g.at ? g.next : g.cur;
}

/** The switch under way: { to, at } or null. */
export function govSwitch(world, pid, t = world.clock) {
  const g = world.gov?.[pid];
  return g?.next && t < g.at ? { to: g.next, at: g.at } : null;
}

/** Natural growth (share of empty housing an hour). Since 11 Dec 2026 the same for everyone (the Commonwealth's 1.5% is gone). */
export const growthOf = () => POP_GROWTH;

/** How many citizens each one born of `pid`'s species brings at time t (Liberation Front: 2). */
export const birthMult = (world, pid, t = world.clock) =>
  (pid !== null && pid !== undefined && world.gov && govOf(world, pid, t) === 'liberation' ? LIBERATION_BIRTH_MULT : 1);

/** `pid`'s royalties multiplier at time t (Purist Regime: 2). */
export const royaltyMult = (world, pid, t = world.clock) =>
  (pid !== null && pid !== undefined && world.gov && govOf(world, pid, t) === 'purist' ? PURIST_ROYALTY_MULT : 1);

/**
 * Pick a government. Since 11 Dec 2026 the choice is permanent (owner: "I want a government choice to be permanent and
 * I'll give each of them an extra unit"): the first pick is at once and nothing can change it afterwards. A switch
 * already under way in an older save (from when switching took GOV_SWITCH_HOURS) still happens at its time, then that
 * government stays for good. Returns { ok, error?, at? }.
 */
export function chooseGovernment(world, pid, key) {
  if (!govOn(world)) return { ok: false, error: 'This galaxy has no governments (it was started before version 3 research).' };
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (pl.eliminated) return { ok: false, error: 'You are out of the game.' };
  if (!GOV[key]) return { ok: false, error: 'No such government.' };
  if (!hasTech(world, pid, 'gov')) return { ok: false, error: 'Research Government first (Research button).' };
  world.gov ??= {};
  const g = world.gov[pid];
  if (!g) { world.gov[pid] = { cur: key, next: null, at: world.clock }; return { ok: true, at: world.clock }; }
  const have = govOf(world, pid);
  return { ok: false, error: `Your government is permanent: you have the ${GOV[have]?.name ?? 'government you chose'}${govSwitch(world, pid) ? ' (your change already under way still happens)' : ''}.` };
}

/** Can `pid` still pick a government (none yet)? */
export const govChosen = (world, pid) => !!world.gov?.[pid];
