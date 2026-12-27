// Every economy number in one place, so it can be tuned in one place. Shared by the ship
// designer, the galaxy map and (later) the server.
//
// How ships are bought: a player buys a shipyard on one of their worlds for one design.
// The shipyard then builds that ship for free every SHIPYARD_INTERVAL_MIN minutes, forever,
// until an enemy takes the world (which destroys every shipyard on it) or the owner sells it.
// A world can hold any number of shipyards, but each one costs more than the last
// (SHIPYARD_CROWDING_VALUE), to push players to build on every world they hold rather than
// stacking everything on their home world. So the only price a player pays is the shipyard's,
// and it is set by the price of the ship it makes.

import { designCost } from './shipStats.js';

// Version 2.0 (owner, 18 Nov 2026): every SHIPYARD_INTERVAL_MIN each shipyard builds SHIPS_PER_BUILD
// ships, and all the shipyards on a world build at the same moment (the world's own build clock), so
// everything built there leaves together as one fleet. 1.0 was one ship every 30 min.
export const SHIPYARD_INTERVAL_MIN = 90;
export const SHIPS_PER_BUILD = 3; // 3.0 (owner, 14 Dec 2026: slows the growth of armies so battles stay within what the server can fight; was 5)

// A shipyard costs this many ships' worth of credits. At 10 it pays for itself after 10 ships
// (3 hours at 5 ships per 90 min); everything after that is profit while the world holds.
// 2.0: to be raised with the test games (owner plans dearer weapons and a higher crowding tax).
export const SHIPYARD_PRICE_MULT = 10;

/** List price of a shipyard for this design on an empty world. */
export const shipyardPrice = (design) => designCost(design) * SHIPYARD_PRICE_MULT;

// Crowding (owner, Nov 2026): a new shipyard costs a percentage more than its list price, set by
// the value of the shipyards already on that world: +100% for every SHIPYARD_CROWDING_VALUE
// credits of them (750,000 of yards there → 2×, 1.5 million → 3×). A percentage of the new yard's
// own price, so one big shipyard and many small ones of the same total pay the same share (the
// old rule, a flat 1% of the yards already there, let big shipyards dodge it). List prices, not
// what was paid, so it doesn't compound. Measured per world, so spreading out keeps list price.
// 2.0 (owner, 18 Nov 2026): +100% for every 325,000 cr (1.0: 750,000), for more, smaller fleets.
// 3.0 (owner, 7 Dec 2026): "there will be no shipyard tax as getting new admirals will be enough of an
// incentive to take planets": no crowding at all (Infinity makes the surcharge 0 and the multiplier 1).
export const SHIPYARD_CROWDING_VALUE = Infinity;
export const crowdingMult = (existingListValue) => 1 + existingListValue / SHIPYARD_CROWDING_VALUE;
export const crowdingSurcharge = (list, existingListValue) => Math.round(list * (existingListValue / SHIPYARD_CROWDING_VALUE));
export const shipyardPriceAt = (design, existingListValue) => shipyardPrice(design) + crowdingSurcharge(shipyardPrice(design), existingListValue);

// Defences (owner, Nov 2026: a friend lost his home world and wanted static defences): built
// from the same blocks but with no thrusters, they never move and can't leave their world.
// Bought once, outright (no shipyard): a defence costs this share of its blocks' price, and when
// it's destroyed it's gone. They are destroyed too if the world falls.
export const DEFENSE_PRICE_SHARE = 0.2;
export const defensePrice = (design) => Math.max(1, Math.round(designCost(design) * DEFENSE_PRICE_SHARE));
// Most defences one order can buy (just a guard against typos).
export const MAX_DEFENSE_ORDER = 1000000; // (25 Dec 2026, owner: "I want the game to have no limits (as much as possible)"; was 1,000)
// Most shipyards (or merchant shipyards) one order can buy (owner, 10 Dec 2026: "there should be an option to enter the amount of
// shipyards wanted"; the limit only guards against typos).
export const MAX_SHIPYARD_ORDER = 1000000; // (25 Dec 2026; was 100)

// Bounty: after every battle each player is paid this share of the value (full block price, defences
// and militia included) of the enemy ships they destroyed there (owner, 29 Nov 2026; payKillBounties in
// world.js). Each lost ship is shared out by the damage each enemy did to it, so allies don't pool.
export const BOUNTY_SHARE = 0.1; // 2.0 (owner, 18 Nov 2026: more ships, more fighting); was 0.2

// Selling a shipyard gives back this share of what was actually paid for it.
// Owner, 25 Nov 2026: full price, but only one sale per player every SELL_GAP_HOURS ("hard to sell bad
// designs but when attacked they can sell everything and not lose shipyards"). Was 0.65 (2.0, 18 Nov
// 2026); 1.0: 0.95 (before that 0.5).
export const SHIPYARD_SELL_REFUND = 1;
// A player can start selling one shipyard every this many hours (game time), counted from the moment
// the sale starts. A sale called off (Keep it) or lost with its world gives the turn back.
export const SELL_GAP_HOURS = 12;

// Selling a shipyard and building defences take time. 1.0 (owner, Nov 2026): 5 h, so neither could
// be done as a reaction to an attack. 2.0 (owner, 18 Nov 2026): 5 minutes, so defences CAN be built
// in reaction to an attack ("building defences will be much more important"); selling is just as
// quick but pays back less (SHIPYARD_SELL_REFUND). Both in hours. A shipyard being sold stops
// building and pays out when the time is up; defences are paid for up front and join the garrison
// when they're finished. If the world falls first, both are lost.
export const SELL_HOURS = 5 / 60;
export const DEFENSE_BUILD_HOURS = 0; // 14 Dec 2026 (owner: "make defences get built immediately… 5 minutes was stupid anyway"); was 5 / 60
/** Player text for how long a defence takes: "ready at once" or "ready in …" (fmt formats hours). */
export const defenceReadyText = (fmt) => (DEFENSE_BUILD_HOURS > 0 ? `ready in ${fmt(DEFENSE_BUILD_HOURS)}` : 'ready at once');
// 3.0 (owner, 7 Dec 2026): selling is replaced by Edit (change a shipyard to another design, pay the
// difference if dearer, nothing back if cheaper, as often as you like), which takes 5 minutes.
export const EDIT_HOURS = 5 / 60;

// Income: every world pays a fixed number of credits per hour into its owner's global pool.
// Home worlds pay HOME_INCOME. Every other world pays PLANET_INCOME_BASE plus
// PLANET_INCOME_PER_LANE for each hyperlane it has (owner, 22 Nov 2026: more lanes are harder
// to hold, so they should be worth more, and no random incomes). Set when the galaxy is made
// (`planetIncome()`), kept whoever owns it. Generated worlds have 1–7 lanes, ~3.4 on average,
// so 220–820 cr/h, ~460 on average (owner, 22 Nov 2026: a 3-lane world should make at least 420).
export const HOME_INCOME = 850;
// Bots get double income (owner, 22 Nov 2026: "the ai too easy… they are only needed for testing
// but can you give them double the income as a normal player would get"). Every world a bot holds
// pays it this many times its income (a bot's total income is shown doubled; a single world's
// income in its panel stays the normal figure).
export const BOT_INCOME_MULT = 2;
export const PLANET_INCOME_BASE = 120;
export const PLANET_INCOME_PER_LANE = 100;
export function planetIncome(lanes) { return PLANET_INCOME_BASE + PLANET_INCOME_PER_LANE * lanes; }
// 3.0 (owner, 15 Dec 2026: "lower the infinite curve of income scaling… 20,000 credits"). Was 40,000 (7 Dec), 20,000 before.
export const STARTING_CREDITS = 20000;

// ---------------------------------------------------------------- 3.0: citizens (owner, 7 Dec 2026)
// "for the income of a planet it should be based off its citizens, worlds will automatically make a housing dome
// every 6 hours and these increase max pop the population will always increase by 1% of empty pop space per hour.
// players will be able to buy housing domes themselves players will also be able to buy cloning vats which can make
// population at a flat rate… the costs of both these buildings should pay for themselves in 30 hours. citizens of a
// players species produce normal tax plus an equal amount as royalties (so double tax)… only a players home world
// starts with a players species all militia owned worlds come with their own species… new citizens are created at the
// ratio that already exists on the planet"; "make the starting planet income 4000 worth of citizens".
// Every citizen pays its world's holder CITIZEN_TAX cr/h, and the player whose species it is CITIZEN_ROYALTY cr/h on
// top (wherever it lives, whoever holds the world). Militia species pay no royalties to anyone.
export const CITIZEN_TAX = 1;
export const CITIZEN_ROYALTY = 1;
// A home world starts with this many of its player's own citizens: 1,000 × (tax + royalty) = 2,000 cr/h.
// 15 Dec 2026 (owner: "lower the infinite curve of income scaling… starting planet with 1000 citizens"). Was 2,000.
export const HOME_CITIZENS = 1000;
// Each housing dome houses this many citizens. Other worlds start with planetIncome(lanes) citizens of their own
// species (owner chose "lanes still count": a 3-lane world pays its holder 420 cr/h as before) and enough domes for them.
export const DOME_CAPACITY = 100;
export const AUTO_DOME_HOURS = 18; // 14 Dec 2026 (owner): every 18 h (was 6)
// Natural growth: this share of the empty housing fills each hour, at the ratio of species already there.
export const POP_GROWTH = 0.01;
// 3.0 governments, second version (owner, 11 Dec 2026: "Commonwealth could get a bonus to admirals(fleet attack,defence and
// world income)depending on how many species are at that admirals world. Commonwealth would no longer get their old bonus.
// Purist would get 100% extra royalties. Liberation get whenever one of there species gets put on a planet by any means they
// get an extra 1. so double population rate"). Replaces the Commonwealth's 1.5% growth (7 Dec 2026).
// Commonwealth: every species on an admiral's home world (owner, 16 Dec 2026: "gain 5% for every race instead of after the
// first"; 11-15 Dec: past the first) adds this to that admiral's income bonus (the world's tax). Income only since 28 Dec 2026
// (owner: "governments shouldn't get military bonuses, commonwealth should get a % income boost per type of citizen for that
// planets admiral. I want it to be stronger than the others bonuses at 3 types of citizens"; before: +5% ship damage, ship
// health and income). 60% (his, to keep up with the Liberation Front's double births): three species = +180% of the tax; a
// Purist's double royalties add at most +100% to a world. A species counts from this many citizens.
export const COMMONWEALTH_SPECIES_BONUS = 0.6;
export const COMMONWEALTH_MIN_CITIZENS = 1;
// Commonwealth safe haven (owner, 16 Dec 2026: "when a player with a commonwealth government loses a world 10% of their citizens
// leave to the nearest world controlled by that player these citizens can exceed housing… a mix of the citizens of that world"):
// this share of every species there flees, at least one citizen of each.
export const COMMONWEALTH_REFUGEES = 0.1;
// Purist Regime: royalties from its own species, wherever they live, × this (100% extra).
export const PURIST_ROYALTY_MULT = 2;
// Purist Regime, sending a species away (owner, 22 Dec 2026): an offer the other player hasn't answered lapses after this.
export const EXILE_OFFER_HOURS = 24;
// Liberation Front: every citizen of its species born anywhere (natural growth, cloning vats, merchants' cloning vats) comes
// with one more, × this (still never past a world's housing, except merchants' clones, which ignore housing as before).
export const LIBERATION_BIRTH_MULT = 2;
// Switching government takes this long; the old one stays in force until then (owner: "it takes 24 hours to switch during
// the switching time the player still benefits from the current government"). The first choice is at once.
export const GOV_SWITCH_HOURS = 24;
// A rebellion's fleet is worth this many hours of what the rebelling citizens pay (tax + royalty; natives only tax)
// (owner: "a mixed fleet rebellion equal to 72 hours worth of income of the citizens of that type").
export const REBEL_HOURS = 72;
// Liberation Front: after a player's species has risen up against a world's owner (a siege), it can't there again for this long
// (owner, 27 Dec 2026: a player kept a world tied up in sieges with the citizens his merchants kept bringing).
export const REBEL_AGAIN_HOURS = 12;
// A cloning vat makes this many of its world holder's own species an hour, while there is empty housing.
// Owner, 11 Dec 2026 ("world cloning vats half"): 5 an hour (was 10), so VAT_PRICE halves too (4,050, was 8,100).
export const VAT_RATE = 5;
// Population is counted on a fixed grid of game time (every 6 minutes), so the server and the page agree exactly
// however they split time up; income is constant between counts.
export const POP_STEP_HOURS = 0.1;
// Housing domes and cloning vats are priced to pay for themselves in this many hours when the new citizens are the
// buyer's own species on the buyer's world (tax + royalty). Change this one number to make both dearer or cheaper.
export const BUILDING_PAYBACK_HOURS = 40; // 14 Dec 2026 (owner chose 40 h, was 30: dome 1,410 cr, vat 6,930 cr)
const OWN = CITIZEN_TAX + CITIZEN_ROYALTY;
const K = -Math.log(1 - POP_GROWTH); // continuous fill rate per hour
// A dome adds DOME_CAPACITY empty housing; after h hours it holds cap × (1 − e^(−Kh)) more citizens, so it has earned
// OWN × cap × (h − (1 − e^(−Kh)) / K). Rounded to 10 cr. 1,410 cr at 40 h (820 at 30 h).
export const DOME_PRICE = Math.round((OWN * DOME_CAPACITY * (BUILDING_PAYBACK_HOURS - (1 - Math.exp(-K * BUILDING_PAYBACK_HOURS)) / K)) / 10) * 10;
// A vat adds VAT_RATE citizens an hour, but they take housing natural growth would have filled (K of it an hour), so
// after h hours it has earned about OWN × rate × (h²/2 − K h³/6). Rounded to 10 cr. 6,930 cr at 40 h (4,050 at 30 h).
const T = BUILDING_PAYBACK_HOURS;
export const VAT_PRICE = Math.round((OWN * VAT_RATE * (T * T / 2 - (K * T * T * T) / 6)) / 10) * 10;
// Most domes or vats one order can buy (a guard against typos).
export const MAX_BUILDING_ORDER = 1000000; // (25 Dec 2026; was 100)

// 3.0 bounty (owner, 7 Dec 2026: "big players can too easily kill smaller players so i want to introduce a dynamic
// bounty… 20%… down to 10%… a 5 planet player versus a 10 planet player would be similar to a 25 planet player versus
// a 50 planet player"; chose "compare to the victim"). The share of what a player destroys that they're paid is set by
// their worlds ÷ the victim's worlds: equal → BOUNTY_EVEN; BOUNTY_SPAN times as many or more → BOUNTY_MIN; BOUNTY_SPAN
// times fewer or less → BOUNTY_MAX; in between on a log scale, so only the ratio matters. Militia always
// pays BOUNTY_MAX, like pirates (owner, 16 Dec 2026; before: counted as 1 world).
// 14 Dec 2026 (owner, with 3 ships a build): 8–16% (was 10–20%). Later on 14 Dec (owner: "curve the exponential increase
// of income… a shipyard to pay itself back in 50 hours"): 5–15%, 10% even, 15% for pirates.
export const BOUNTY_MIN = 0.05;
export const BOUNTY_EVEN = 0.1;
export const BOUNTY_MAX = 0.15;
export const BOUNTY_SPAN = 4;
export function bountyRate(killerWorlds, victimWorlds) {
  const r = Math.max(1, killerWorlds) / Math.max(1, victimWorlds);
  const x = Math.log(r) / Math.log(BOUNTY_SPAN); // −1 … +1 across the span
  const v = x >= 0 ? BOUNTY_EVEN - (BOUNTY_EVEN - BOUNTY_MIN) * x : BOUNTY_EVEN + (BOUNTY_MAX - BOUNTY_EVEN) * -x;
  return Math.min(BOUNTY_MAX, Math.max(BOUNTY_MIN, v));
}

// Unclaimed worlds are held by militia ships worth NEUTRAL_GARRISON_BASE credits plus this many
// hours of the world's income (both 0 = undefended: the first fleet to arrive takes it). 2.0: 12 h
// (1.0: 4). The base (owner, 22 Nov 2026: militia was "too easy to take… enough for 1.5 attacks"):
// a starting player's first siege gathers 2–3 waves of its 20,000-credit start (~20–30k), so
// militia of ~21.5–24k holds against 2 waves and falls to 3, ~1.5 attacks a world on average.
export const NEUTRAL_GARRISON_BASE = 20000;
export const NEUTRAL_GARRISON_HOURS = 12;

// ---------------------------------------------------------------- 3.0: trade (owner, 7 Dec 2026)
// A merchant shipyard makes MERCHANT_SHIPS ships every MERCHANT_INTERVAL_MIN minutes; they set off at once on their
// world's trade route and are paid when they get back (the amount is fixed when they leave).
// Trade balance (owner, 9 Dec 2026: "merchant shipyards should make alot of money but can be countered by pirates…
// maybe 1 ship at a time"; chose 1 ship at 3x its price, an unarmed hauler paying for itself in ~11 h on a good route,
// cloning vats making 1 citizen at each world): was 5 ships for 10x (shipyardPrice), 60 + 40 / 100 / 300 a hold, 10 citizens.
export const MERCHANT_SHIPS = 1;
export const MERCHANT_INTERVAL_MIN = 90;
/** After every battle it fights, a pirate fleet rests this long before it can fight again (owner, 20 Dec 2026: first 90 min,
 * then "a 2 hour 50 minute resting time that way that can only attack the same trade route every second time it leaves and
 * makes them harder to hit all over the galaxy"). Just under 2 × MERCHANT_INTERVAL_MIN: one route, every second departure. */
export const PIRATE_REST_MIN = 170;
/** A merchant shipyard costs this many of the ship it makes. */
export const MERCHANT_YARD_MULT = 3;
export const merchantYardPrice = (design) => designCost(design) * MERCHANT_YARD_MULT;
/**
 * Credits a cargo hold earns every trip, whatever the route, and the extra for each world on the route that wants a
 * resource another world on the route makes. Measured on the default 14 × 15 map (3 seeds, best route from each world):
 * a bare one-hold hauler (2,285 cr, so a 6,855 cr merchant shipyard) pays for itself in ~10 h on a typical good
 * 5-world route (~1,000 a hold a trip; 1 in 10 worlds ~17 h, the best ~7 h), ~34 h on a 3-world one, ~100 h with no match.
 */
export const TRADE_BASE = 100;
export const RESOURCE_VALUE = { common: 100, uncommon: 200, rare: 400 };
/** Share of a trip's profit each world on the route held by another player takes as a toll. */
export const TOLL_SHARE = 0.05;
/** Citizens of the owner's species a Cloning vats unit makes at every world on the route, each trip (owner: 1, the minimum). */
// 11 Dec 2026: 5 (was 1), with the unit 5× dearer (owner: "clone vats for trade 5 times more expensive 5 times more effective").
export const CLONES_PER_VAT = 5;
/**
 * Pirates who rob merchants get one free cloning vat (a building, VAT_PRICE) for every this many vat units aboard;
 * the rest carries over to later raids (owner, 9 Dec 2026: "1 free vat for every 10 vats kept track over multiple raids").
 */
// 11 Dec 2026: 1 (was 10): every vat unit robbed is one free cloning vat (owner: "they now transfer 1 to 1").
export const VATS_PER_FREE_VAT = 1;
// Trade routes have no length limit (owner, 11 Dec 2026: "there should be no cap on how many planets you can have on a trade
// route the long time it takes to complete will balance this"; was MAX_ROUTE_STOPS 8). A route can't visit a world twice.
