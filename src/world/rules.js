// Galaxy and fleet movement rules. Money lives in src/shared/economy.js; this is space and time.

export const MAX_PLAYERS = 18; // owner, 13 Dec 2026: 18 players (was 14; 9 Dec: 14 players, 15 worlds each, was 10 / 7). Matches MAX_SEATS (18 colours)
export const MIN_PLAYERS = 2;
export const DEFAULT_PLANETS_PER_PLAYER = 15;

// Map scale, in galaxy units. Planets are at least PLANET_SPACING apart (home worlds get more room).
export const PLANET_SPACING = 58;
export const HOME_CLEARANCE = 95;

// Fleet travel. A fleet moves at its slowest ship's battle top speed (blocks per second, from
// shipStats) × TRAVEL_SCALE galaxy units per hour. Neighbouring worlds are ~70–100 units apart.
// 2.0 (owner, 18 Nov 2026): a third of 1.0's speed (TRAVEL_SCALE was 1), so a destroyer (7.7) takes
// about 30 hours through normal space and ~3 hours along a hyperlane.
export const TRAVEL_SCALE = 1 / 3;
// Moving along a hyperlane is this many times faster than flying through normal space, for a fleet
// whose slowest ship has LANE_REF_SPEED. On lanes speed counts for less (2.0, owner: in 1.0 everyone
// needed all-fast ships): lane speed ∝ speed^LANE_SPEED_EXP, so a ship twice as fast is 2^0.485 =
// 1.4× (40%) faster on a lane, half as fast is 0.71×. Normal space keeps full speed.
export const HYPERLANE_SPEEDUP = 10;
// 2.0 (owner, 19 Nov 2026): normal space is only half as fast as the same fleet on a hyperlane (was
// 10× slower). Only beaten fleets with no friendly lane neighbour fly through normal space in 2.0; at
// 10× a retreat could take a day or more, and a fleet heading for a world that fell meanwhile kept
// that world pinned the whole time.
// Owner, 5 Dec 2026: retreats through normal space are as fast as hyperlane travel (was half).
export const SPACE_VS_LANE = 1;
// 11 Dec 2026: map speeds became battle speeds (× BATTLE_SPEED_MULT 1.5, blocks.js), and this grew with them (was 7.7), so
// every fleet is exactly 1.5× as fast on lanes and in normal space as before, and speed still counts for as much.
export const LANE_REF_SPEED = 11.55; // a typical destroyer: its lane time is exactly 10× faster than space
export const LANE_SPEED_EXP = Math.log2(1.4);
// Ships slower than this (no real engines) can't leave their world: they are fixed defences.
export const MIN_FLEET_SPEED = 0.5;

// How long a battle may run (simulated seconds). 15 minutes (owner, 13 Nov 2026; was 8, and 4 while
// testing). The designer's test battle and Battle simulator use the same limit.
export const BATTLE_MAX_TIME = 900;

// A battle bigger than this is fought smaller (owner, 27 Dec 2026: "reduce numbers of both sizes so the ratio is the same but the fight
// can resolve"): its load is every ship's blocks + 900 a ship (battleSetup.js SHIP_LOAD), and past this every side's ships are divided
// by the same number, load / this, and the result multiplied back up. His "please?" was 49M, the World Forge battle that crashed the
// server 382M. 0 = never. (tools try other sizes with setBattleLoadMax.)
export let BATTLE_LOAD_MAX = 10e6;
export function setBattleLoadMax(v) { BATTLE_LOAD_MAX = v; }

// When a fleet reaches a world it means to attack (or defenders bar its way), the battle waits
// this long so reinforcements from both sides can arrive and join in. Game minutes.
// 2.0: 180 (owner, 18 Nov 2026; 1.0: 30), two build cycles, so each side gets two waves of
// reinforcements and fleets a few hyperlane hops away still make it.
export const BATTLE_HOLD_MIN = 180;

// Turn-taking locks run out (owner, 2 Dec 2026: "the safe from rule is permanently locking out planets if
// players don't choose to attack back… give it a time it cant attack for"). A world beaten off at
// another can't attack it again until it's attacked back from there, or this many game hours pass,
// whichever comes first. Measured (bot games, stand-in battles, 4/6/8 players, 5 days): locks were
// lifted by a strike back after a median 3–4 h, 90% within 7–12 h, but some lasted 40–88 h.
export const LOCK_HOURS = 12;

// Allies arriving together (owner, 25 Nov 2026): when allied attackers' fleets reach a world within
// this many game minutes of the siege opening, the world they take goes to one of them by lot,
// each one's chance = the credit value of the ships they arrived with (70k vs 30k: 70% / 30%).
// Otherwise the player who started the siege takes it, as before.
export const ARRIVE_TOGETHER_MIN = 1;

export const HOUR_MS = 3600 * 1000;

// Ten easy-to-tell-apart faction colours, in the order players get them by default.
// Respread 26 Nov 2026 (owner: "the 2 purples and the 2 oranges are too similar"): the old 18 had
// pairs only 6–10 apart (CIEDE2000; orange/orange 6.4, purple/purple 10.0, green/green 8.6); now no
// two of the 18 are closer than 15 and no two of the first ten closer than 18.7. Each slot keeps the
// same family where it could (Player 2 is still orange), so players don't suddenly change colour.
export const PLAYER_COLORS = ['#5ce8ff', '#ff9a1f', '#8fe04a', '#ff4f9a', '#b77cff', '#ffe23d', '#2fd1a0', '#ff5a3a', '#5b8cff', '#ececec'];
export const NEUTRAL_COLOR = '#6e7a8c';
// What a player can pick from when they choose their own colour online: the ten above plus a few more.
export const CHOOSABLE_COLORS = [...PLAYER_COLORS, '#f89890', '#309800', '#00b0f0', '#f8b8f8', '#989000', '#b07840', '#009878', '#e800e8'];
// The palette before 26 Nov 2026, slot for slot: upgradeWorld moves players on to the new colour in
// the same slot, and the replay viewer draws old replays in the new colours.
const OLD_COLORS = ['#86e8ff', '#ffb35c', '#a3f27c', '#ff6fa8', '#c59bff', '#ffe66b', '#5ce0c0', '#ff7a5c', '#7aa7ff', '#e8e8e8', '#ff4d4d', '#4dff88', '#3d7bff', '#ffa3e0', '#b8ff3d', '#ff9f1a', '#00c2c7', '#a17cff'];
// Owner, 26 Nov 2026 (after the first remap went live): "swap the oranges, the greens, the purples and the
// (player 7 / player 17 one) so that my players get the colours they want". These four pairs of new colours trade
// places: old #ffb35c → brown, old #ff9f1a → orange, and so on.
export const COLOR_SWAP = Object.fromEntries([['#ff9a1f', '#b07840'], ['#8fe04a', '#309800'], ['#b77cff', '#e800e8'], ['#2fd1a0', '#009878']]
  .flatMap(([a, b]) => [[a, b], [b, a]]));
// Second request the same evening (owner: "player 15 wants the player 3 colour and player 11 wants the player 8 colour";
// "player N" = slot N of CHOOSABLE_COLORS): olive ↔ light green, salmon ↔ red-orange. Swapped, so if someone already
// had the wanted colour they take the other one and no two players share a colour.
export const COLOR_SWAP2 = Object.fromEntries([['#989000', '#8fe04a'], ['#f89890', '#ff5a3a']].flatMap(([a, b]) => [[a, b], [b, a]]));
export const RECOLOR = Object.fromEntries(OLD_COLORS.map((c, k) => [c, COLOR_SWAP[CHOOSABLE_COLORS[k]] || CHOOSABLE_COLORS[k]]));
/** A colour from the old palette → its new one; anything else unchanged. */
export const recolor = (c) => (typeof c === 'string' && RECOLOR[c.toLowerCase()]) || c;

// 3.0 war planner (owner, 8 Dec 2026: "Loose, anything up to 1.5 : 1"): admirals with no orders look for fights no more
// uneven than this, either way, counting the credits of every ship and defence there (warPlan in world.js).
export const PLAN_FAIR = 1.5;

// 3.0 war council (13 Dec 2026): fair warning. An attack on a world with a real share of its holder's shipyards sets off only
// once the holder's fleets could be there for the battle, or this many game hours after it was decided, whichever is first,
// so nobody loses their shipyards to a raid timed for when their fleet was away (fairWarning in world.js).
export const PLAN_NOTICE_HOURS = 12;
