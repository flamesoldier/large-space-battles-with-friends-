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
// government takes 24 hours and the old one stays in force meanwhile.
//
// This file is pure (no world.js import): which government a player has, and the growth it gives. The rebellions
// themselves (purgeSpecies, inciteRebellion) are in world.js beside the sieges they start.
//
// Data: world.gov = { [pid]: { cur: key | null, next: key | null, at: game time the switch to `next` happens } }, made on
// the first choice (older saves have none: nobody has a government).

import { COMMONWEALTH_GROWTH, POP_GROWTH, GOV_SWITCH_HOURS } from '../shared/economy.js';
import { hasTech, TECH } from './research.js';
import { HOUR_MS } from './rules.js';

export const GOVS = [
  { key: 'commonwealth', name: 'Commonwealth', short: 'Faster growth',
    what: `Citizens on every world you hold grow ${COMMONWEALTH_GROWTH * 100}% of the empty housing an hour instead of ${POP_GROWTH * 100}%.` },
  { key: 'purist', name: 'Purist Regime', short: 'Purge a species',
    what: 'Drive a species (not your own) off one of your worlds. They rise up against you: a rebel fleet worth 72 hours of their income fights you for the world. Natives rebel as militia, a player\'s species as that player\'s fleet.' },
  { key: 'liberation', name: 'Liberation Front', short: 'Take up arms',
    what: 'Your own species take up arms: on your worlds and your allies\' they become ships guarding the world for good; on a world you\'re at war with they rise up and fight for it. A fleet worth 72 hours of their income. Never declares war.' },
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

/** Natural growth (share of empty housing an hour) on worlds `pid` holds at time t. */
export const growthOf = (world, pid, t = world.clock) =>
  (pid !== null && pid !== undefined && govOf(world, pid, t) === 'commonwealth' ? COMMONWEALTH_GROWTH : POP_GROWTH);

/**
 * Pick a government. The first one is at once; after that the new one takes GOV_SWITCH_HOURS and the old one stays in
 * force until then. Picking the one in force while switching calls the switch off. Returns { ok, error?, at? }.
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
  // Settle a switch that has happened.
  if (g.next && world.clock >= g.at) { g.cur = g.next; g.next = null; }
  if (key === g.cur) {
    if (!g.next) return { ok: false, error: `You already have the ${GOV[key].name}.` };
    g.next = null; return { ok: true, at: world.clock }; // switch called off
  }
  if (g.next === key) return { ok: true, at: g.at };
  g.next = key; g.at = world.clock + GOV_SWITCH_MS;
  return { ok: true, at: g.at };
}
