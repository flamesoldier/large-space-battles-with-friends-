// Headless, server-side battle resolver.
//
// Design rules that make thousands of ships feasible:
//  * Runs offline when a fleet arrives (OGame/Travian style), never in real time.
//    A battle that takes 20 s to compute is fine; nobody is watching it live.
//  * 2D. Ships are grids of blocks. No rigid-body physics, no ship-ship collision
//    response beyond a soft separation nudge.
//  * One shared broadphase grid; every projectile does an exact ray-vs-block-grid
//    walk (DDA) only against ships whose bounding circle it actually crosses.
//  * Debris chunks drift with constant velocity/spin, so the viewer can compute
//    their position at any time with a formula and nothing has to be recorded.
//  * Everything is recorded as events + low-rate transform samples (see toReplay()).

import { BT, BLOCKS, WEAPON, MULTIBLOCK, COOKOFF, FLAK_POP, RIFT_POP, HORROR, HORROR_POD, HORROR_DEATH, HORROR_MOUTHS, HORROR_MOUTH_R, horrorMouthAngle, ANGEL, DRAGON, WITCH, SUPPORT, SUMMON_BREAK, SHIELD, shieldRegen, shieldCap, isWeapon, isThruster, thrustInfo, thrustTrack, thrustLost, thrustNow, moveStats, MOVE, swingOf, flakBurstValue } from '../shared/blocks.js';
import { riftParticle, riftXY, riftSpawnAt, riftSpeedStep, riftLoops, RIFT_PREC } from '../shared/rift.js';
import { lineOfFire, updateLineOfFire, binOf, binOpen, binAngle, ARC_BINS } from '../shared/arcs.js';
import { bayRoute } from '../shared/bayRoute.js';
import { mulberry32 } from '../shared/rng.js';
import { Col } from '../shared/replayFormat.js';
import { SpatialGrid } from './spatial.js';

export const DT = 0.1; // 10 ticks per simulated second
export const TRACK_EVERY = 4; // ship transform sample every 0.4 s (viewer uses spline interpolation)
// Debris shoved by a ship is re-recorded at most this often (ticks). The viewer blends into each
// record over this window, so pushed debris is drawn where the sim had it.
export const SHOVE_EVERY = 3;
export const MISSILE_EVERY = 3; // missile position sample every 0.3 s
// A replay may grow to this many bytes of recorded events (27 Dec 2026; owner: "a battle finally crashed the server"): past it the
// recording stops there (cutReplay) and the battle is fought on to its end unrecorded. The 1,710 giants and 350,000 fighters over
// World Forge would have recorded about 2 GB every 150 s, ~12 GB in all: more than the server has. His biggest so far was 1.13 GB.
export const REPLAY_MAX = 1.5e9;
// What stops being recorded then: fighters' and missiles' paths, block deaths, explosions, beams, wrecks, rift hits. (Shots and pushed
// debris go on: the battle reads those back. They are cut off when the replay is put together.)
const CUT_COLS = ['gmRec', 'gmT', 'gmX', 'gmY', 'bdT', 'bdEnt', 'bdCell', 'bdCause', 'expT', 'expX', 'expY', 'expS',
  'lasT', 'lasX', 'lasY', 'lasAng', 'lasLen', 'lasKind', 'lasTeam', 'lasHit', 'lasSrc', 'lasDst', 'lasSX', 'lasSY', 'lasDX', 'lasDY',
  'chParent', 'chT0', 'chX', 'chY', 'chA', 'chVx', 'chVy', 'chVa', 'chMinI', 'chMinJ', 'chW', 'chH', 'chC0', 'chN', 'chCells', 'rkRift', 'rkK', 'rkT'];
const NOPUSH = () => -1;
export const POS_Q = 4; // position quantisation: 1/4 block
const TWO_PI = Math.PI * 2;
const ANG_Q = 2048 / Math.PI; // 4096 steps per turn
export const EV_Q = 4; // event positions stored as Int16 in 1/4 block (±8191 blocks) in normal-sized battles
// Giant battles (21 Nov 2026, owner: "the most epic and massive battles imaginable") can spread past
// ±8191 blocks, where shots, explosions and beams were pinned to the edge. Each battle picks its own
// step from how far its ships start out (meta.evQ, which the viewer already reads): 1/4 block as
// always up to EV_REACH, then 1/2, 1 or 2 blocks. EV_SPARE allows for shots and missiles flying on
// past the fleets and for ships moving out during the battle.
const EV_SPARE = 3000;
// Lookup grids (see the constructor): ±GRID_HALF blocks, grown in steps of 2,048 to the ships' furthest start + GRID_SPARE.
const GRID_HALF = 6144, GRID_SPARE = 2000, GRID_MAX = 40960;
const gridHalfFor = (reach) => (reach + GRID_SPARE <= GRID_HALF ? GRID_HALF : Math.min(GRID_MAX, Math.ceil((reach + GRID_SPARE) / 2048) * 2048));
export function evQFor(reach) {
  let q = EV_Q;
  while (q > 0.5 && (reach + EV_SPARE) * q > 32767) q /= 2;
  return q;
}
const VEL_Q = 64; // shoved-debris velocities stored as Int16 in 1/64 block per second
const qVel = (v) => { const r = Math.round(v * VEL_Q); return r > 32767 ? 32767 : r < -32768 ? -32768 : r; };
const q16 = (v, q) => { const r = Math.round(v * q); return r > 32767 ? 32767 : r < -32768 ? -32768 : r; };
const qAng = (a) => Math.round((wrapAngle(a) / TWO_PI) * 65536) & 0xffff;
const wrapAngle = (a) => a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);
const SHIP = 0, CHUNK = 1;
// Ships find their way round their own side's defences (owner, 23 Nov 2026: ships got stuck in the pockets of a
// fortress they were behind; "defences generate no fly zones but only for allies but i still want ships to be able
// to weave through defences"). See navGrid / navHeading.
export const NAV = { on: true };
// Only horrors left to fight (owner, 22 Dec 2026: a player "noticed that long range ships fight normally but then when only
// horrors are left to fight they charge either at the horrors or maybe the center of the field"): with no enemy ship left a ship
// flew straight at the middle of all the horrors (8 Dec 2026) and never stopped at its stance's distance, because the stance
// rules only looked at a ship target. Now it goes for the horror NEAREST to it (MV_HX / MV_HY, looked up every SPACING_EVERY
// ticks from teamStats' list) and keeps its stance's distance from that one, exactly as it would from a ship: Artillery and
// Front line close to their distance and hold there with their guns on it (backing off slowly when pressed), Skirmishers kite.
// Charge ships, Flankers and Raiders keep the old rule (passes through the horrors' middle): going for the nearest horror one
// by one, or stopping beside it, cost them far more ships. `on: false` is the old rule for everyone (tools/horror-range.mjs
// measures both).
export const HORROR_STAND = { on: true };
// Big hulls (owner, 22 Dec 2026, Battle of Xanisra Major b15464: "a ship moved through walls to get inside the aegis… fighters
// seemed to swarm in circles at the corners of the aegis's instead of attacking"). `wall`: a ship is never pushed out of a wall
// on the far side (see collide / tileOverlap). `round`: a fighter going round its own side's big hull takes the corners in
// order (see fighterDetour). `false` is the old rule for either (tools/wall-audit.mjs measures both).
export const HULLS = { wall: true, round: true };
const NAV_MARGIN = 80; // open space kept round the defences in a side's map
const NAV_CELLS = 400000; // the map's cells are 4 blocks or bigger, so no map has more than about this many
const NAV_CHECK = 10; // ticks between a ship's checks that its way to its target is clear
const NAV_REBUILD = 50; // at most this often a side's map is rebuilt after its defences lose blocks
const FIGHTER_LOOK_GUNS = 8; // ships with this many guns look once a tick for enemy fighters near them before each gun searches (nearestFighter)
const NAV_FIELDS = 32; // distance maps kept per side's map (see navField)
const NAV_KEEP = 1024, NAV_KEEP_BYTES = 384e6; // …and how many more with the same answers are kept beside them, by count and by memory over all of a battle's maps (26 Dec 2026)
const NAV_INF = 0xffffffff; // navReach: no way there
const NAV_GOAL = 24; // a distance map's goal is the square of this many map squares it falls in (about 100 blocks)
const NAV_SECTORS = 16; // a goal outside the map: which of these stretches of its edge faces it
const NAV_DX = [-1, 0, 1, -1, 1, -1, 0, 1], NAV_DY = [-1, -1, -1, 0, 0, 1, 1, 1];
export const FACE_MARGIN = 4; // holdFacing keeps the target this many arc slices (5.6° each) inside a gun's arc
export const W_TYPES = 24; // 24 since the witch's mirror (BT.WITCH 23: her claws and hex missiles); // block types (BT.*) a damage tally is kept for (balance data); 21 since the horror pod (BT.HORROR 20), 22 since the angel's summoning circle (BT.ANGEL 21: her sword), 23 since the dragon's gate (BT.DRAGON 22: its fireballs)
export const MAX_TEAMS = 16; // sides in one battle (players plus militia); fr[] is indexed (a << 4) | b
// Debris stays hittable and solid for the whole battle (owner: debris is part of the fight).
// The retire mechanism is kept as a cap that can be set if very long battles ever get slow.
const CHUNK_RETIRE_TICKS = Infinity;
const FLAK_STAND = [4, 16]; // a burst goes off this many blocks short of the hull it was walked to (fireFlak; owner, 28 Nov 2026: in the gaps round ships, not touching them; was 2-6)
// Flak prefers fighter swarms (owner, 6 Dec 2026, 3.0: "make them prefer to target fighters"): up to FLAK_FPICKS random enemy
// fighters in range are looked at; if the best one has FLAK_SWARM_MIN or more enemy fighters within 0.6 × radius of it, the burst
// goes off in the middle of them instead of near a ship.
const FLAK_FPICKS = 12, FLAK_SWARM_MIN = 3;
const FLAK_PICKS = 16, FLAK_RECENT = 30, FLAK_CROWD_R = 40, FLAK_CROWD_EVERY = 10; // flak: ships looked at per burst, ticks a target counts as just hit, crowd radius beyond its hull, crowd recount (ticks)
const K_KINETIC = 0, K_SHELL = 1, K_MISSILE = 2, K_PLASMA = 3, K_FIGHTER = 4, K_FLAK = 5, K_FRAG = 6, K_AUTO = 7, K_RIFT = 8, K_VOID = 9, K_HORROR = 10, K_HBOLT = 11, K_FIRE = 12, K_HEX = 13; // K_HEX: a witch's hex missile (11 Dec 2026), recorded as shot kind 14; // K_FIRE: a dragon's fireball (11 Dec 2026), recorded as shot kind 12; // K_HBOLT: a horror's green bolt (8 Dec 2026, second round), recorded as rift shots (kind 8); K_VOID: a horror pod's burst (8 Dec 2026), recorded as rift shots (kind 8); K_HORROR: a horror (recorded as shot kind 9, a path like a fighter's) // K_AUTO: auto gun bullets (20 Nov 2026), handled like shells; K_RIFT: the rift engine's green projectiles (22 Nov 2026)
const RIFT_W = WEAPON[BT.RIFT];
// Rift spot (riftSpot; owner, 22 Nov 2026, fourth round: open among as many enemy ships as possible, and stay put):
// enemy ships looked at as candidate centres, swirl reach (a ship this close to the centre counts 1), outer reach (counts
// half), clear space wanted round the centre, how far from the crowd's middle it may move to find it.
// Reach, spread and shift scale with the swirl (they were set for radius 60; owner made it 120 on 28 Nov 2026).
const RIFT_SCALE = WEAPON[BT.RIFT].radius / 60;
const RIFT_PICKS = 40, RIFT_REACH = 70 * RIFT_SCALE, RIFT_OUTER = 110 * RIFT_SCALE, RIFT_CLEAR = 15, RIFT_SHIFT = 40 * RIFT_SCALE, RIFT_APART = 160 * RIFT_SCALE;
const MERCHANT_ESCAPE = 400, MERCHANT_ESCAPE_MIN = 150, MERCHANT_ESCAPE_EVERY = 10, MERCHANT_SAFE = 20; // 3.0 piracy: how far a merchant ship must run to get away (escapeMerchants)
const RIFT_FAR = 1500; // furthest from the crowd's middle a rift looks for open space before giving up for a second (4 Dec 2026)
// Fighters (owner, Nov 2026): launched by fighter bays, kept in their own list (this.Fi), not P.
const FIGHTER = WEAPON[BT.BAY].fighter;
const FIGHTER_R = 2; // how close a shot must pass to hit one (blocks)
const ANG_W = 0, ANG_WQ = 2, ANG_QT = 3, ANG_H = 4, ANG_HT = 5; // slots of a ship's `ang` (angels, 11 Dec 2026)
// Support units (12 Dec 2026): ANG_FK = the damage factor a dragon's fury or a witch's curse put on it (0: none), ANG_FX = which (1 fury,
// 2 curse; a white shield is ANG_W > 0), ANG_D / ANG_DT = damage it dealt to enemy ships lately and when (see dealtOf).
const ANG_FK = 1, ANG_D = 6, ANG_DT = 7, ANG_FX = 8, ANG_N = 9;
const HORROR_POP_TICKS = 5; // a dead horror bursts this many ticks after it dies (the viewer's HORROR_POP)
const HORROR_SKIN = 1.5; // a horror keeps its body (HORROR.r) this much further off hulls and wrecks (8 Dec 2026, third round)
const HORROR_SHOVE = 3; // a ship ramming a horror can shove it aside at up to this × its own speed
const HORROR_LOOK = [0.5, 1.1, 1.8]; // seconds ahead a horror looks for hulls and wrecks in its way (it turns slowly)
const WITCH_GRIP = [0.62, 0.42, 0.85, 0.25, 1.1, 0.08, -0.15, -0.35, -0.6, -0.9]; // a witch's two bony appendages hook into the hull this far (radians) either side of straight ahead of her: outside the stretch her claws tear up; the others are tried, in this order, when that line finds no block (at a corner of the hull the last ones reach across to her other side; 13 Dec 2026)
const WITCH_BOX = 5; // a witch holding on to a hull never brings her middle closer than this to the box round its blocks (13 Dec 2026)
const WITCH_SPREAD = [-2.4, 2.4, -1.2, 1.2, 0]; // blocks to the side of straight at the hull for a witch's strikes 1..5 of a burst: side by side, left and right in turn (11 Dec 2026)
// Fighters hunt enemy fighters (owner, 6 Dec 2026, 3.0: "fighters should really target other fighters"): every
// FIGHTER_LOOK ticks a fighter looks for an enemy fighter near it (see huntFighter) and chases it, leading it a little;
// with none about it goes for ships as before.
const FIGHTER_HUNT = 400, FIGHTER_NEAR = 80, FIGHTER_SAMPLE = 16, FIGHTER_LOOK = 20, FIGHTER_IDLE = 15;
const FIGHTER_BURN = 1.3; // a fighter chasing an enemy fighter out of its gun range flies this much faster (catches up, then dogfights)
const DETOUR_M = 30; // blocks round a big hull's grid in which a fighter with that hull in its way heads for a corner of it (fighterDetour, 14 Dec 2026)
const DETOUR_R = 8, MARK_CELL = 4, MARK_TICKS = 20, MARK_MAX = 96, MARK_AHEAD = 3; // markField: squares of margin round the grid; marks this many squares apart share a map, kept this long; maps kept at once; squares a fighter looks along the way
// Fighters spread out (28 Dec 2026; a player's idea, Alex: forces pushing units out of congested spots, not exact collisions). Each side's
// fighters are added up in squares `cell` blocks across; a steering fighter bends its heading sideways, at most `bend` radians, away from
// the friends in the squares round it closer than `gap` on average. Worked out for all of them at once every `every` ticks (buildCrowd).
// No fighter is ever compared with another.
export const FIGHTER_SPREAD = { on: true, cell: 6, bend: 0.6, gap: 9, every: 3 };
const FIGHTER_BEND = 30; // circling: blocks off the wanted distance from the hull at which a fighter turns fully in or out (1 Dec 2026)
// Spacing between ships (see Battle.spacing): hull gap they try to keep, how hard it bends
// their heading and slides them sideways, and how often it's refreshed.
const SPACING_GAP = 40, SPACING_TURN = 3, SPACING_SLIDE = 1, SPACING_EVERY = 5;
// Neighbour lists (owner, 22 Nov 2026: "ship movement also takes compute"): every SPACING_EVERY ticks
// each ship asks the grid once for everything within its radius + NEAR_MARGIN (+ the other's
// radius) and keeps the list; spacing and the every-tick collision test both read it instead of
// querying the grid themselves. The margin covers how far two ships (≤ 22 blocks/s each) or a
// shoved wreck can close in the ticks until the next refresh.
const NEAR_MARGIN = 50; // ≥ SPACING_GAP, so spacing sees everyone it should keep clear of
const SPACING_LOOK = 1.2, SPACING_GOAL = 0.4; // look-ahead (s); share of the gap kept from what it's going for
const HUNT_SPREAD = 1, CHARGE_SIDE = 20, CHARGE_OUT = 80; // goal spreading; Charge passes (see steerGoal)
const TEAM_CELL = 64; // cell size of each side's own ship grid (buildTeamGrids)
// A ship shoved hard (collisions can throw one at several times its top speed) refreshes early once it
// has moved this far from where its list was made, so the margin still holds for wrecks drifting in.
const NEAR_MOVE = 8;
// Flankers and raiders (owner, 22 Nov 2026: "2 stance types that are supposed to fly through enemy lines… I want them to
// have the opportunity to fly into enemy formations"). They look further ahead than other ships and steer for the
// clearest way through the ships in front of them, friend or foe (threadGap: THREAD_TRIES headings THREAD_STEP apart
// either side of where they want to go, looking THREAD_LOOK seconds ahead), and when they do touch a hull they slide
// along it instead of bouncing off. Their goal ships are picked deeper in the enemy formation (pickGoal: GOAL_DEPTH
// blocks behind the enemy's middle count like e (2.7×) the mass), and a raider carries on through and out the far side
// of the formation before it turns for its next run (RAID_OUT blocks past its target or RAID_OUT_T seconds).
const THREAD_EVERY = 10; // ticks between threadGap looks (a multiple of SPACING_EVERY)
const GOAL_SAMPLE = 24; // enemy ships a flanker or raider looks at when picking its goal
const THREAD_TRIES = 6, THREAD_STEP = 0.16, THREAD_LOOK = 2.5, GOAL_REACH = 900, GOAL_DEPTH = 100, RAID_OUT = 150, RAID_OUT_T = 10;
// Close-in stances (owner, 22 Nov 2026, second round: "in battle scenes the coolest scenes the armies go straight into one
// another and then break out into a chaotic melee… enemy ships can cooperate with each other to make the battle look good";
// he chose: only the close-in stances dive in, Front line keeps holding): Charge (and the old Brawler) thread gaps, slide
// along hulls and get room made for them too, and ships of BOTH sides on their path slide aside (threadGap).
const knifeStance = (st) => st === 'flank' || st === 'raid' || st === 'charge' || st === 'brawl';
// Debris still over the ship it broke off from is pushed out at up to this speed (blocks/s).
const OWN_CLEAR_SPEED = 6;
// Hulls with at least this many grid cells (80 × 80) get two exact checks that small ships don't
// need (owner, 13 Nov 2026, Aegis fortresses): collisions against a coarse map of where their
// blocks really are (TILE × TILE cells per tile) instead of their outline box, so ships and
// fighters can fly into a hollow fortress's courtyards and lanes; and a check of the real shot
// line through their own blocks before a gun fires, since a 5.6° arc slice is tens of blocks wide
// across a 1,000-block hull and shots were leaving through a gap and flying through the far arm.
const BIG_HULL_CELLS = 6400, TILE = 4;
const LOOSE_CAP = 12000, LOOSE_WORK = 60000; // looseParts: squares looked at for one piece, and in all, before it gives up and floods the hull
const CLEAR_CAP = 64; // buildClear: how far out the distance to the nearest hull is measured (a rift projectile's loop is up to 60 across)
// resolveDamage looks only at the blocks a hull lost when it can (27 Dec 2026). The count of gun credits it keeps (refit's gunCost) is
// taken down as blocks go, which is exact only while every such price is a whole number of 64ths (they all are: 6.25, 28.75…).
const NO_TRACK = typeof process !== 'undefined' && process.env && process.env.LSB_NO_TRACK === '1'; // tests: big hulls' thrust and mass the old way (the same battle as before 27 Dec 2026, shot for shot)
const REFIT_CHECK = typeof process !== 'undefined' && process.env && process.env.LSB_REFIT_CHECK === '1'; // tests: every quick refit is checked against a whole one
// Fighters with nothing to dogfight steer every FIGHTER_STEER ticks (27 Dec 2026; owner: "I'm happy with changing the battles if
// humans cant really notice the difference like if ships change targets slower because they check for enemies less often"): on the
// tick after their place is written to the replay (every MISSILE_EVERY ticks: the viewer joins those places with straight lines
// anyway), turning that many ticks' worth at once. Every tick still: keeping off hulls (fighterWall), a fighter with a hull or wreck
// ahead, going round a big hull or at a wall, a fighter after an enemy fighter or horror, and every horror (at first they steered
// every third tick too: fleets then seemed to clear horrors more slowly, see HISTORY.md). LSB_FIGHTER_STEER=1: every tick, as before.
// Not as straightforward as it seems (27 Dec 2026): making a tick cheaper by letting things look less often can make the battle
// dearer. Five more such changes (lines of fire once a second, wrecks against giants every other tick, and so on) made a tick a
// fifth cheaper, and the same fleet took 474 s, not 344 s, to clear 700 horrors: more ticks, more wrecks, more ships lost. All
// taken out. Try such a change on whole battles with several seeds (tools/next-battles.mjs --seed, --side 1 --horrors 700).
const FIGHTER_STEER = typeof process !== 'undefined' && process.env && process.env.LSB_FIGHTER_STEER ? Math.max(1, Number(process.env.LSB_FIGHTER_STEER) | 0) : MISSILE_EVERY;
const STEER_PHASE = 1 % FIGHTER_STEER;
const FAST_REFIT = Object.keys(BLOCKS).every((t) => !(BLOCKS[t].cost > 0) || Number.isInteger(BLOCKS[t].cost * 64) || isThruster(Number(t)));
const CREATURE_SHUT = 3; // seconds a creature stays shut in a big hull before it tears back through outside (creatureFree)
/** Seconds a creature is carried along by a flying wreck, faster than it can fly itself, before it tears back through behind the wreck
 *  (creatureDrop; 25 Dec 2026, World Forge: the last horrors rode off in the hollows of broken Aegis pieces at 40-60, ships top out at 33). */
export const CREATURE_CARRY = { on: true, s: 10, k: 1.2 }; // k: carried = moving at more than this x its own speed
// A ship holding its distance drifts sideways at this share of its back-off speed (see move()).
const HOLD_DRIFT = 1;
// Plasma cannon aiming: an ally within this many blocks of the line counts as in the way.
const LANCE_SPEED = WEAPON[BT.LANCE].speed;
// Shrapnel against plating (owner, 15 Nov 2026): frame, armour and heavy armour take only this share of its damage.
const FRAG_VS = WEAPON[BT.FLAK].vs;
// e.mv slots (3.0 thruster placement, 9 Dec 2026): reverse / sideways speeds, turn rate each way, per-tick blend factors each way.
const MV_BACK = 0, MV_UP = 1, MV_DOWN = 2, MV_TP = 3, MV_TN = 4, MV_KF = 5, MV_KB = 6, MV_KU = 7, MV_KD = 8, MV_KSTOP = 9, MV_HD = 10, MV_HDT = 11, MV_AP = 12, MV_AN = 13, MV_HX = 14, MV_HY = 15, MV_HT = 16, MV_SUM = 17, MV_HANG = 18, MV_GUN = 19, MV_PLT = 20, MV_OK = 21, MV_COW = 22, MV_N = 23; // MV_HD / MV_HDT: a close-in ship's course and the tick it was set (see MELEE)
const LANCE_COOK_SCALE = BLOCKS[BT.LANCE].hp / COOKOFF.refHp;
const LANCE_PAD = 20; // lanceCount: how far past a beam line's box ships are looked for
const LANCE_ALLY_MARGIN = 0; // 0: ~1 in 3 shots hits an ally first, 4 enemies killed per ally (owner wants friendly fire); 5: almost never, but it holds fire far more
const NONE = 0xffffffff; // 'no entity' in replay id columns

// Combat stances, chosen per ship design. range(e, direct, shortest, longest, far, near) -> preferred distance.
//   direct   = main gun range (cannon, else laser, else missile), shortest = shortest gun range
//   (point defence and heavy lasers left out), longest = longest of those, far = longest of any
//   weapon (heavy lasers too), near = shortest of any weapon (point defence too).
// Flank and raid steer by a goal ship (`e.goal`, picked in `pickGoal`); their range is how
// close they pass or circle it.
const close = (e, d, s, l, f, n) => Math.max(14, Math.min(60, n * 0.5));
export const STANCES = {
  charge:   { label: 'Charge',      range: (e) => e.radius + 14 },            // dive in, point blank
  brawl:    { label: 'Brawler',     range: (e, d, s) => s * 0.4 },           // close range, inside enemy guns
  line:     { label: 'Front line',  range: (e, d) => d * 0.45 },             // holds the front, in range of all its guns
  standoff: { label: 'Artillery',   range: (e, d, s, l, f) => f * 0.6 },     // hangs back at 60% of its longest weapon, holds there guns on target
  skirmish: { label: 'Skirmisher',  range: (e, d, s, l, f) => f * 0.6 },     // the old artillery: turns and opens the range when pressed (kiting)
  escort:   { label: 'Escort',      range: (e, d) => d * 0.6 },              // screen a big friendly ship
  flank:    { label: 'Flanker',     range: close },                          // through the enemy line, circles their big ships
  raid:     { label: 'Raider',      range: close },                          // attack runs: straight through, out, turn, again
};

// The melee (owner, 14 Dec 2026: "big battles tend to be just 2 sides mashing into one another i feel like if ships really
// penetrated into each others formation that would be really cool or even better start dog fighting… its what i designed
// flankers, raiders and charge to do but none of it works that well… if enemy ships have to move out of the way of attacking
// ships that's completely fine"). The three close-in stances each get their own way into the enemy formation (steerMelee):
//   Flanker: the ones toward the ends of the line sweep round the enemy's wing and fall on its back row from behind;
//            the ones in the middle go straight through as before. Then they circle the big ship they picked.
//   Raider:  attack runs right through the enemy formation and out the far side, a wide turn, and back through again.
//   Charge:  dives in and dogfights: it goes for enemy close-in ships near it first and gets on their tails (two ships
//            hunting each other end up circling); with none about it makes point-blank passes on ships deep in the formation.
// All of them fly wide arcs instead of turning on the spot (their course turns no tighter than a circle of MELEE_ARC +
// MELEE_ARC_R × their radius blocks, so passes, loops and circles can be seen), keep their speed up (the hull only turns its
// guns away from the way it's going when its thrusters can still carry it that way), and what they're going for is measured
// against the enemy formation as it stood (each side's `fU` axis and spread, teamStats).
// MELEE.team is for tests: only that side uses it (new against old on the same fleets).
export const MELEE = { on: true, team: -1, line: true, lineTeam: -1 };
// Which ships fight on the move like that: Front line, and Artillery whose stance distance is inside the melee anyway (a
// short-ranged ship on Artillery, like the 664 point-blank "Tanky Paladins" of the Selenar Prime battle, which stood as a wall).
const MELEE_ZONE = 250;
// A ship whose only weapons are summoning units (Aurora, Inferno, Umbra; point defence and pods don't change that) hangs back as if they
// had the Doomsday rift engine's 900 range, on Front line, Artillery and Skirmisher (owner, 26 Dec 2026). MV_SUM: its whole summoning units.
const SUMMON_HOLD = 0.6 * WEAPON[BT.RIFT].stand;
const hangsBack = (e) => e.mv !== null && e.mv[MV_HANG] === 1;
const lineMoves = (e) => MELEE.line && MELEE.on && !hangsBack(e) && (e.stance === 'line' || (e.stance === 'standoff' && e.prefRange < MELEE_ZONE)) && !e.fixed && !e.still && (MELEE.team < 0 || MELEE.team === e.team) && (MELEE.lineTeam < 0 || MELEE.lineTeam === e.team);
const MELEE_ARC = 20, MELEE_ARC_R = 1.5;
const FLANK_WING = 1.8, FLANK_WIDE = 220, FLANK_ROUND = 0.75; // the wing is this many spreads off the enemy's middle, the sweep passes this far outside it; flankers further out than FLANK_ROUND spreads go round
const RAID_FAR = 1.3, RAID_CLEAR = 150; // a raider is through when it's this many spreads (+ blocks) past the enemy's middle
const DOG_REACH = 200, DOG_TAIL = 12; // Charge: an enemy close-in ship this near is fought first; it steers for a point this far (plus both hulls) behind it
// Spearheads: on the way in, raiders, Charge ships and the flankers going through close up into columns LANE_W apart
// (each side's columns between the other's, so they pass each other and hit the enemy's main body, not each other), and
// pick what they go for in their own column. They keep station just ahead of their own main body (everything that
// isn't close-in) until it is about to open fire (its front within CHARGE_GO of the enemy's), then all go in together.
const LANE_W = 450, LANE_PULL = 150, CHARGE_GO = 400, CHARGE_LEAD = 40, CHARGE_NEAR = 300;
// Front line on the move (MELEE.line; owner, 14 Dec 2026, after a real 5,370-ship battle stayed two walls: "whatever it takes
// to get it looking cool it was the number 1 complaint of my players so build what you have to"): long passes right
// through the enemy fleet. It picks a ship well ahead of it (up to LINE_RUN away, the further and the more dead ahead the
// better), flies past it LINE_PASS of its stance distance off, carries on LINE_OUT (+ up to 200) blocks, and picks again;
// with nothing left ahead it comes about in a wide arc and goes back through. It threads gaps and slides along hulls like
// the close-in stances, and ships holding their distance make way for it.
const LINE_PASS = 0.5, LINE_OUT = 150, LINE_RUN = 600;
const FACE_KEEP = 0.7; // strafing: the hull turns off its course only if its thrusters still give this share of its speed that way

// Every weapon object gets its line-of-fire fields up front (one object shape, see makeEntity).
const arcFields = () => ({ popped: false, sq: 0, wv: 0, ft: -1, route: -1, rtT: 0, omni: false, buried: false, m0: 0, m1: 0, ox: 0, oy: 0, bx0: 1, by0: 1, bx1: 0, by1: 0, blk: null, shr: false });

// A guided missile that can't make the turn onto its target flies past and comes round again, at most
// this many times, then gives up and flies straight (owner, 25 Nov 2026).
const MISSILE_PASSES = 3;

// The dance (owner, 6 Dec 2026, version 3.0: "make two opposing sides do a literal Victorian era line dance like a waltz…
// I want it to look closer to a dance than a mash of ships"; chose "lines, then couples" and "stances set where you dance").
// Every ship that can move is given an enemy partner at the start, opposite it across the two lines (same row, same place
// along the line). The lines advance and pass through each other, each ship keeping its partner on its right shoulder at its
// stance's distance and turning its guns on it as it goes by; once past, it casts off (wheels away from its partner) and comes
// back to waltz: the two circle round the point between them, every couple turning the same way, while the couples drift
// round the middle of the battle the other way (the ballroom's line of dance). A ship whose partner dies takes the nearest
// enemy with the fewest dancers. Defences never dance: a ship with only defences left to fight uses its stance as before.
// Rows by stance: Charge / Flanker / Raider in front, passing closest; Front line in the middle; Artillery / Skirmisher behind,
// passing wide at their longer range and a little slower.
// Switched off (owner, 6 Dec 2026: "just use the old movement i don't like the dance at the moment"); the code stays, the
// test in tools/test-designer.mjs switches it on to keep it working.
export const DANCE = { on: false };
const DANCE_ROW = { charge: 0, flank: 0, raid: 0, brawl: 0, line: 1, escort: 1, standoff: 2, skirmish: 2 };
const DANCE_PASS_SPEED = [1, 1, 0.8]; // share of top speed on the opening pass, by row
const DANCE_PASS_WIDE = 240; // widest pass (blocks to the side of its partner): Artillery's 420 sent the back row far off to the side
const DANCE_RUN = 60; // blocks past its partner (plus both hulls) before casting off
const DANCE_WHEEL_T = 15; // seconds at most spent casting off
const DANCE_SPIN = 1; // every couple turns the same way round (+1: clockwise on screen, y down)
const DANCE_WALTZ = 0.85; // share of the slower partner's top speed spent going round
const DANCE_DRIFT = 0.2; // share of top speed the couples drift round the middle of the battle (the line of dance)
const DANCE_PULL = 0.8; // per second: how hard a dancer corrects its distance from the couple's middle
const DANCE_LOOK = 24; // enemies looked at when choosing a new partner
const DANCE_PERIOD = 30; // seconds at most for a couple to go once round: far-apart stances waltz closer than they'd stand, slow ships closer still

/**
 * A ship that counts as armed: it has a working gun, or a horror pod that hasn't burst (owner, 13 Dec 2026: "Having a pod is
 * still considered a weapon even if it doesn't attack"), so a ship stripped of its guns but holding a pod isn't a disarmed
 * hulk: it stays in the battle until it is destroyed and its pods burst. The same for an Aurora, Inferno or Umbra summoning unit
 * while it's whole enough to hold its creature here (owner, 26 Dec 2026), also once the creature itself has been destroyed.
 */
/** Ticks (0.1 s) with no damage and nobody closing before a battle ends as stalled (owner, 18 Dec 2026: 60 s, was 20 s). */
export const STALL_TICKS = 600;

/** Seconds until a shot at `speed` from the origin meets a target at (dx, dy) moving at (vx, vy): the smallest positive root of
 *  |d + v t| = speed t; if it can never catch it, the plain distance ÷ speed. */
export function leadTime(dx, dy, vx, vy, speed) {
  const a = vx * vx + vy * vy - speed * speed, b = 2 * (dx * vx + dy * vy), c = dx * dx + dy * dy;
  if (Math.abs(a) < 1e-6) { if (b < 0) return -c / b; }
  else {
    const q = b * b - 4 * a * c;
    if (q >= 0) {
      const r = Math.sqrt(q), t1 = (-b - r) / (2 * a), t2 = (-b + r) / (2 * a);
      const t = t1 > 0 && t2 > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
      if (t > 0) return t;
    }
  }
  return Math.sqrt(c) / speed;
}
/**
 * FIGHT_ON (owner, 26 Dec 2026: "The disarm rule in general is disliked ships should just fight till they are dead"). A ship whose
 * guns are gone stays in the fight until it is destroyed: it goes in close, draws fire, holds the field and is kept afterwards. Enemies
 * shoot at ships that can still shoot first. A side beaten by value still breaks and runs (his choice). Merchant ships keep the old rule
 * (an unarmed one runs), and pirates with no gun left between them break off: they can't rob anyone. on: false is the old rule (tests, tools).
 */
export const FIGHT_ON = { on: true };
/** Still in the fight. */
export function armedShip(e) { return canShoot(e) || (FIGHT_ON.on && !e.cargo && !e.dead && !e.hubDead); }
/** The same, for reading a finished battle of either resolver (a ship of fleet.js has no blocks of its own and says so itself). */
export function stillArmed(e) { return e.types === undefined ? e.armed : armedShip(e); }
/** Has a working gun, a whole pod or a whole summoning unit. */
export function canShoot(e) { return e.weapons.length > 0 || (e.pods !== null && e.pods.up > 0) || (e.mv !== null && e.mv[MV_SUM] > 0); }

export class Battle {
  // maxTime: 4 minutes while testing; the plan for launch is 30 minutes so every battle resolves.
  // teams: how many sides (each player in a free-for-all is its own side, up to MAX_TEAMS).
  // hostile(a, b): whether sides a and b fight; by default every side fights every other side.
  // Sides that don't fight each other are allies: their shots don't hurt each other.
  constructor({ designs, ships, seed = 1, maxTime = 240, friendlyFire = false, teams = 2, hostile = null, horrors = 0, replayMax = REPLAY_MAX }) {
    this.replayMax = replayMax > 0 ? replayMax : REPLAY_MAX; // (tools and tests cut a small battle's replay)
    this.repCut = -1; this.cutN = null; this.cutTrack = null; this.cutChunks = 0; // cutReplay
    // friendlyFire off: allied hulls still block shots (rounds stop on them), they just take no damage.
    this.friendlyFire = friendlyFire;
    this.designs = designs;
    this.rng = mulberry32(seed);
    this.tick = 0;
    this.now = 0;
    this.maxTicks = Math.round(maxTime / DT);
    this.endTick = -1;
    this.done = false;
    // Why the battle ended ('destroyed', 'rout', 'stalled', 'time') and the side that broke and ran
    // in a rout (-1 otherwise). A routed side has lost even though some of its ships still fire.
    this.endReason = null;
    this.lastClosing = 0; // last tick an armed ship was still flying in toward its enemy (see step)
    this.navG = []; this.navDirty = new Uint8Array(MAX_TEAMS); this.hasFixed = false; // each side's map of its own and allied defences (see navGrid)
    this.routed = -1;
    this.ents = [];
    this.byId = [];
    this.shipCount = ships.length;
    // Who destroyed what (owner, 29 Nov 2026: bounty by the ships each player destroys): damage each
    // ship took from each side at war with it, hull and shield, at hitBy[ship * MAX_TEAMS + side].
    // dmgBy is the side whose weapon is dealing damage right now (-1: nobody's, e.g. a cook-off).
    this.hitBy = new Float32Array(ships.length * MAX_TEAMS);
    this.dmgBy = -1;
    // Balance data (owner, 3 Dec 2026: record which weapons and designs do the work). Bookkeeping only:
    // nothing here changes how a battle plays. dmgW is the block type of the weapon dealing damage now,
    // dmgSrc the ship that fired it (-1 unknown). dealt[ship]: damage it did to enemy ships (hull and
    // shield); hitW[ship * W_TYPES + type]: damage it took from enemy weapons of that type;
    // wStat[(side * W_TYPES + type) * 3 + k]: k 0 damage to enemy ships, 1 damage to enemy fighters,
    // 2 missiles shot down.
    this.dmgW = 0; this.dmgSrc = -1;
    this.dealt = new Float32Array(ships.length);
    this.teleports = []; // [[ship id, tick]]: admirals' ships that teleported out (3.0), and merchant ships that got away from pirates
    this.cargoTeam = new Uint8Array(16); // sides with merchant ships: they never rout (they run or are destroyed ship by ship)
    this.guns = new Int32Array(16); // battles with merchant ships only: how many ships of each side can still shoot (teamStats). While a side has any, its unarmed merchant ships are no target (escortsFirst, 23 Dec 2026)
    this.hasCargo = false; // 3.0 piracy: any merchant ships here (they can get away: escapeMerchants)
    this.hitW = new Float32Array(ships.length * W_TYPES);
    this.wStat = new Float64Array(MAX_TEAMS * W_TYPES * 3);
    // Sides. fr[(a << 4) | b] is 1 when a and b are friends (the same side, or allies).
    this.nT = Math.max(2, Math.min(MAX_TEAMS, teams | 0));
    for (const sp of ships) if (sp.team >= this.nT) this.nT = Math.min(MAX_TEAMS, sp.team + 1);
    // Interdimensional horrors (owner, 8 Dec 2026) are a side of their own, at war with every fleet: added only when a
    // battle can have any (horror pods or Doomsday rift engines on a ship, or horrors holding the world: `horrors`), so
    // every other battle has exactly the sides it always had. hT = that side (-1: none), hN = horrors alive now.
    let hSrc = (horrors | 0) > 0;
    if (!hSrc) for (const d of designs) if (d && d.cells && (d.cells.includes(BT.HORROR) || d.cells.includes(BT.RIFT))) { hSrc = true; break; }
    this.hT = -1; this.hN = 0; this.hSpawned = 0; this.hDealt = 0;
    if (hSrc && this.nT < MAX_TEAMS) { this.hT = this.nT; this.nT++; }
    // Angels (owner, 11 Dec 2026: the Commonwealth's unit, ANGEL): summoned once at the start by each summoning circle, on
    // their ship's side. aN = angels alive now. Battles with no circle never look at any of this.
    this.aN = 0; this.aSpawned = 0; this._angelSpawn = [];
    this.fitMaps = new Map(); // big hull -> where a creature can fly out from (fitMap)
    this.sumUnits = new Map(); // ship id -> [its summoning units' cells, ...] (refit counts the whole ones: they are weapons)
    this.summons = []; // { uid, e, cells, t, alive }: each creature and the summoning unit that holds it here (owner, 11 Dec 2026: "killing the weapon blocks should also kill the creature")
    this.wN = 0; this.wSpawned = 0; // interdimensional witches (11 Dec 2026, the Purist Regime's unit)
    this.dN = 0; this.dSpawned = 0; // red dragons (11 Dec 2026, the Liberation Front's unit), summoned the same way
    // hasSummon: a design with an angel's circle, a dragon's gate or a witch's mirror. Only then do ships keep `ang` (how hard they've
    // been hit and hit lately, and any white shield, fury or curse on them); every other battle never looks at it.
    this.hasSummon = false;
    for (const d of designs) if (d && d.cells && (d.cells.includes(BT.ANGEL) || d.cells.includes(BT.DRAGON) || d.cells.includes(BT.WITCH))) { this.hasSummon = true; break; }
    this.voidDmg = false; // an interdimensional blast is going off: horrors don't feel it (blast)
    this.sweepOrg = -1; // sweep skips wrecks of this ship too (a pod's burst flies out through its own ship's wreckage)
    const nT = this.nT;
    this.fr = new Uint8Array(MAX_TEAMS * MAX_TEAMS);
    this.foes = [];
    for (let a = 0; a < nT; a++) {
      this.foes.push([]);
      for (let b = 0; b < nT; b++) {
        const foe = a !== b && (a === this.hT || b === this.hT || (hostile ? !!hostile(a, b) : true));
        this.fr[(a << 4) | b] = foe ? 0 : 1;
        if (foe) this.foes[a].push(b);
      }
    }
    this.routedTeams = new Uint8Array(nT); // sides that broke and are running
    this.teamAlive = new Array(nT).fill(0);
    this.teamStart = new Array(nT).fill(0);
    // Credit value of each side's ships at the start, and of its armed ships now (teamStats). The
    // rout check goes by value, not ship count (owner, Nov 2026: 80 small ships dying fast made a
    // side with 20 big ships still fighting run).
    this.teamStartWorth = new Array(nT).fill(0);
    this.armedWorth = new Array(nT).fill(0);
    this._worth = new Map(); // design index -> credit value
    this._ti0 = new Map(); this._nBlocks = new Map(); // design index -> thrustInfo of the whole ship (refit), its number of blocks
    this.hBursts = []; // [tick, x, y, …]: horrors that died and burst a little later (8 Dec 2026, fourth round)
    this.horX = 0; this.horY = 0; // middle of the live horrors (8 Dec 2026), where ships with no enemy ship left go
    this.foeCx = new Array(nT).fill(0); // centre of each side's armed enemies
    this.danceInit = false; this.midX = 0; this.midY = 0; // the dance: partners given out yet; middle of every armed ship
    this._dDes = 0; this._dFace = null; this._dK = 1; this._dFar = false; // danceSteer's answers
    this.bodyFront = new Float64Array(nT); this.bodyV = new Float64Array(nT); this.meleeGo = new Uint8Array(nT); this.mid0 = null; this._mk = 1; // each side's main body (see LANE_W): how far forward its front is, how fast it advances, has it gone in; the middle of the battle at the start
    this.fUx = new Float64Array(nT); this.fUy = new Float64Array(nT); this.fDep = new Float64Array(nT); this.fLat = new Float64Array(nT); // the enemy formation as each side sees it: the way to it (unit), its spread along and across that (see MELEE)
    this.ownCx = new Array(nT).fill(0); this.ownCy = new Array(nT).fill(0); // centre of each side's own armed ships (flankers' and raiders' goals, see pickGoal)
    this.foeCy = new Array(nT).fill(0);
    this.foeArmed = [];
    this.foeFight = new Array(nT).fill(0); // how many of each side's armed enemies belong to a side that hasn't broken and run (21 Dec 2026)
    // The lookup grids cover ±GRID_HALF, or more when the ships start further out (owner, 10 Dec 2026: the 31,000-ship
    // Battle of Tarophe took 18 min to compute; 21,531 of its ships started outside ±6,144 and were all piled into the
    // grid's edge squares, so every one of them looked through thousands of others every tick). Anything beyond the
    // grid is still found (clamped into the edge), only slower; battles that fit keep exactly the old grid.
    let reach0 = 0;
    for (const s of ships) reach0 = Math.max(reach0, Math.abs(s.x || 0), Math.abs(s.y || 0));
    this.gridHalf = gridHalfFor(reach0);
    this.grid = new SpatialGrid(32, this.gridHalf);
    this.mgrid = new SpatialGrid(64, this.gridHalf);
    this.fgrid = new SpatialGrid(64, this.gridHalf); // live fighters, rebuilt each tick (updateFighters)
    // Each side's ships in their own coarse grid, rebuilt each tick: target picking (think) searches only its
    // enemies' grids, instead of every ship and wreck round it (owner, 22 Nov 2026: cheaper movement and AI).
    this.tgrid = []; this.tlist = []; this.foeGrids = [];
    this.bgrid = new SpatialGrid(32, this.gridHalf); this.blist = []; // the big hulls (tile maps) alone, filed as in the main grid: fighterDetour (27 Dec 2026)
    for (let t = 0; t < nT; t++) { this.tgrid.push(null); this.tlist.push([]); }
    this.fobjs = []; this._fpool = [];
    // 27 Dec 2026: the fighter grid again, once for each side with only the fighters and creatures that side fights (fgF[side]), and
    // once with only the creatures (fgB: bodies). Thousands of a side's own fighters round the horrors they chase were looked through
    // by every search for an enemy. Built with fgrid, from the same list in the same order, so every search finds what it did.
    this.fgF = []; this.fgOwn = []; this.fgL = []; this.fgB = this.fgrid; this.fgBown = null; this.fgBL = [];
    for (let t = 0; t < MAX_TEAMS; t++) { this.fgF.push(this.fgrid); this.fgOwn.push(null); this.fgL.push([]); }
    this._ft0 = new Uint8Array(1024); // each fighter slot's side when the grids were built
    // Where any fighter or creature's body is, in 8-block squares (27 Dec 2026): a shot whose step crosses none of them has no fighter to
    // hit and doesn't look (fighterOnSegment; 2 million rift projectiles a tick each walked the fighter grid). Built with fgrid.
    this.focc = null; this.foccN = 0; this.foccOK = false; this.foccBox = [0, 0, -1, -1];
    this._moved = []; // slots another fighter was moved into since (removeFighter): huntFighter
    this.fragQ = []; // flak shrapnel made during updateProjectiles, added once the loop is done (see flakBurst)
    this.fFoe = new Int32Array(nT); this.fFoeLast = new Int32Array(nT); // enemy fighters alive, per side: 0 means nobody needs to look for any
    this._fCount = new Int32Array(nT);
    this._ft = 0;
    this._ffE = null; this._ffT = -1; this._ffR = 0; this._ffD = Infinity; // nearestFighter's one look for this ship this tick (fighterNear)
    this._ax = 0; this._ay = 0; this._hx = 0; this._hy = 0; this._hnx = 0; this._hny = 0; this._tin = false; this._mx = 0; this._my = 0; this._sx = 0; this._sy = 0;
    this._near = []; // collision candidates, reused every call
    this._tbx = 0; this._tby = 0; // push direction from tileOverlap
    this._ntx = 0; this._nty = 0; // nearest block square from nearTile
    this._collect = (o) => { this._near.push(o); };
    this._ob = new Float64Array(3 * 256); this._thread = false; // threadGap scratch, steerGoal's "on its way" flag
    this._walls = []; // big hulls the ship being moved is up against (collide -> keepOut)
    this._rem = new Float64Array(4); this.markFields = new Map(); this._markQ = null; // fighterDetour: the way on from each corner; the way to a mark among a big hull's arms (markField)
    this.newChunks = []; // wrecks made last tick: not in the grid the ships move by yet (see refreshNear)
    this.shoved = []; // debris pushed by ships since its last shove record
    this.cookoffs = []; // world x, y pairs of heavy-laser blocks destroyed this tick
    this.crK = null; this.crS = null; this.crU = null; this.crN = 0; // fighters added up by squares (buildCrowd)
    this.flakPops = []; // ship, cell pairs of flak cannon blocks destroyed this tick
    this.rifts = []; // open rifts (rift engine): { e, w, x, y, n, seed, rec, t0, alive, px, py } (see fireRift, stepRifts)
    this._rp = { x: 0, y: 0, vx: 0, vy: 0, r: 0, rr: 0, grow: 0 };
    // 27 Dec 2026 (owner: "a battle finally crashed the server": 1,710 giants defending World Forge, 379.5M blocks, 13 GB before the
    // first shot). A ship shares its design's blocks and their health (_hull0) until it is first damaged (ownHull; mv MV_COW), and its
    // guns' block lists and lines of fire with every ship of its design (_recipe; a gun's blk is copied when it first changes, w.shr).
    this._hull0 = new Map(); this._recipe = new Map();
    this.deaths = new Map(); // entity → the cells it has lost since resolveDamage last looked at it (27 Dec 2026: see stillWhole)
    this._touched = new Uint8Array(256);
    this.track = new Map(); // big hull that has lost blocks → its thrust and mass sums, kept up to date (blocks.js thrustTrack)
    this._thrList = new Map(); // design → its thruster cells
    this.clr = null; this.clrT = -1; this.clrV = 0; this.clrX0 = 0; this.clrX1 = -1; this.clrY0 = 0; this.clrY1 = -1; // how far each grid cell is from any hull (buildClear)
    this._stK = 1; this._again = false; // updateFighters → steerFighter / horrorBody (FIGHTER_STEER)
    this._gone = null; this._goneFor = null; // resolveDamage: the blocks makeChunk takes off the ship being looked at
    this.stamp = new Int32Array(8192);
    this.stampGen = 1;
    this.queue = new Int32Array(8192);
    this.initProjectiles(8192);
    this.earlyShots = false; this.earlyRec = new Set(); // replay records of shots fired by fighters and creatures (updateFighters): they move the tick they're fired (shotEnd)
    this.fUid = 0; // fighters' ids for hunting (an index can change when a fighter is removed)
    this.initFighters(256);
    this.fRoutes = []; // fighter bay routes out of their ships: { e, pts } (see bayExit)
    this.initRecorder();
    this.perf = { ticks: 0, ms: 0, raycasts: 0, peakProjectiles: 0, peakEntities: 0 };
    let reach = 0; // how far out the ships start: sets the replay's event position step (evQFor)
    for (const s of ships) reach = Math.max(reach, Math.abs(s.x || 0), Math.abs(s.y || 0));
    this.evQ = evQFor(reach);
    for (const s of ships) this.spawnShip(s);
    for (let t = 0; t < nT; t++) this.foeGrids.push([]);
    this.grid.build(this.ents);
    this.buildTeamGrids();
    this.recordTracks();
    // Horrors holding the world (a world they took, 8 Dec 2026) start round it, where the world is (0, 0).
    for (let k = 0; k < (horrors | 0) && this.hT >= 0; k++) {
      const a = (k * 2.39996) % TWO_PI, d = 25 + 9 * Math.sqrt(k);
      this.addHorror(Math.cos(a) * d, Math.sin(a) * d, a, false);
    }
    // Every angel's summoning circle summons its angel where it is, facing the way its ship faces.
    // A unit deep in a big hull (owner, 21 Dec 2026: Aurora circles buried in an Aegis's armoured core summoned their horrors into
    // sealed rooms inside it, where they stayed all battle): the creature comes through at the nearest open spot it can fly out from.
    for (const [e, lx, ly, t, cells] of this._angelSpawn) {
      let sx = e.x + lx * e.c - ly * e.s, sy = e.y + lx * e.s + ly * e.c;
      if (e.tiles && this.shutIn(e, sx, sy)) { this.freeSpot(e, sx, sy); sx = this._fsx; sy = this._fsy; }
      (t === BT.DRAGON ? this.addDragon : t === BT.WITCH ? this.addWitch : this.addAngel).call(this, sx, sy, e.a, e.team, e.id);
      this.summons.push({ uid: this.Fi.uid[this.Fi.n - 1], e, cells, t, alive: -1 });
    }
    this._angelSpawn.length = 0;
  }

  // ---------------------------------------------------------------- setup
  /** How many blocks a design has. */
  designBlocks(di) {
    let n = this._nBlocks.get(di);
    if (n === undefined) { n = 0; for (const t of this.designs[di].cells) if (t) n++; this._nBlocks.set(di, n); }
    return n;
  }

  spawnShip(spec) {
    const d = this.designs[spec.design];
    // 3.0 admiral bonuses (owner, 9 Dec 2026): his own fleet's ships get hpK × block health (and shield) and dmgK × damage.
    // Both 1 for everyone else, so battles without admirals are exactly as before.
    const hpK = spec.hpK > 0 ? spec.hpK : 1, hkey = spec.design + '|' + hpK;
    let H0 = this._hull0.get(hkey); // the design's blocks at full health: every ship of it shares these until first damaged (ownHull)
    if (!H0) {
      const hp = new Float32Array(d.w * d.h);
      let alive = 0;
      for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) { hp[i] = BLOCKS[d.cells[i]].hp * hpK; alive++; }
      this._hull0.set(hkey, H0 = { hp, alive });
    }
    const e = this.makeEntity(SHIP, spec.team, d.w, d.h, d.cells, H0.hp);
    e.hpK = hpK; e.dmgK = spec.dmgK > 0 ? spec.dmgK : 1;
    e.alive = H0.alive;
    e.x = spec.x; e.y = spec.y; e.a = spec.a; e.c = Math.cos(e.a); e.s = Math.sin(e.a);
    e.design = spec.design;
    e.fixed = !!spec.fixed;
    if (e.fixed) this.hasFixed = true;
    if (spec.cargo) { this.hasCargo = true; this.cargoTeam[spec.team] = 1; }
    e.cargo = !!spec.cargo; // 3.0 piracy (7 Dec 2026): a merchant ship counts as in the fight while its hull lives, armed or not (pirates chase it, it runs)
    e.flag = !!spec.flag; // 3.0: an admiral's flagship teleports out instead of being destroyed (teleport())
    e.hub = d.hub;
    e.stance = STANCES[d.stance] ? d.stance : 'line';
    e.closeIn = e.stance === 'flank' || e.stance === 'raid' || e.stance === 'charge' || e.stance === 'brawl';
    e.knife = knifeStance(e.stance) || lineMoves(e);
    e.orbit = this.rng() < 0.5 ? 1 : -1;
    e.dRow = DANCE_ROW[e.stance] ?? 1;
    e.targets = [];
    e.retarget = this.rng();
    e.weapons = [];
    const volley = 3 + this.rng() * 10; // all missile launchers on a ship share one volley timer
    let launcher = 0;
    let RC = this._recipe.get(spec.design);
    if (RC) {
      // Not the first ship of its design: the same guns and units in the same order with the same dice, their block lists and lines of
      // fire shared with the first (27 Dec 2026; 3.4 million guns in the World Forge battle each had their own, 64 rays cast apiece).
      for (const tw of RC.W) {
        const t = tw.type;
        let cd;
        if (!tw.cells) cd = t === BT.MISSILE || t === BT.GUIDED ? volley + 0.15 * launcher++ : this.rng() * 2;
        else if (t === BT.RIFT) cd = RIFT_W.charge + this.rng() * 3;
        else { const cd0 = this.rng(); cd = t === BT.BAY ? 1 + cd0 * 2 : t === BT.AUTO ? cd0 * 0.6 : 4 + cd0 * 6; }
        e.weapons.push({ ...tw, cd });
      }
      for (const [cells, lx, ly] of RC.pods) { (e.pods ||= Object.assign([], { up: 0 })).push({ cells, lx, ly, popped: false }); e.pods.up++; }
      for (const [lx, ly, t, group] of RC.sums) { this._angelSpawn.push([e, lx, ly, t, group]); const U = this.sumUnits.get(e.id); if (U) U.push(group); else this.sumUnits.set(e.id, [group]); }
      for (const [cells, lx, ly] of RC.gens) (e.gens ||= []).push({ cells, lx, ly, popped: false });
    } else {
      RC = { W: [], pods: [], sums: [], gens: [] };
      for (let i = 0; i < e.types.length; i++) {
        const t = e.types[i];
        if (!isWeapon(t) || MULTIBLOCK[t]) continue;
        const cd = t === BT.MISSILE || t === BT.GUIDED ? volley + 0.15 * launcher++ : this.rng() * 2;
        e.weapons.push({ cell: i, cells: null, type: t, lx: (i % d.w) + 0.5 - d.w / 2, ly: ((i / d.w) | 0) + 0.5 - d.h / 2, cd, ...arcFields() });
      }
      // Multi-block weapons: each connected group of their blocks is one gun, aimed from its centre.
      const seen = new Uint8Array(e.types.length);
      for (let i = 0; i < e.types.length; i++) {
        if (!MULTIBLOCK[e.types[i]] || seen[i]) continue;
        const group = [i], t = e.types[i];
        seen[i] = 1;
        for (let k = 0; k < group.length; k++) {
          const c = group[k], x = c % d.w;
          for (const n of [x > 0 ? c - 1 : -1, x < d.w - 1 ? c + 1 : -1, c - d.w, c + d.w])
            if (n >= 0 && n < e.types.length && !seen[n] && e.types[n] === t) { seen[n] = 1; group.push(n); }
        }
        if (t === BT.CARGO || t === BT.CLONE || isThruster(t)) continue; // unit thrusters (15 Dec 2026) push block by block (thrustInfo); merchant holds (piracy, 7 Dec 2026): cargo, not guns
        if (t === BT.HORROR) { // horror pod (8 Dec 2026): no attack; it bursts when destroyed (releasePod)
          let px = 0, py = 0;
          for (const c of group) { px += (c % d.w) + 0.5 - d.w / 2; py += ((c / d.w) | 0) + 0.5 - d.h / 2; }
          (e.pods ||= Object.assign([], { up: 0 })).push({ cells: group, lx: px / group.length, ly: py / group.length, popped: false });
          RC.pods.push([group, px / group.length, py / group.length]);
          e.pods.up++;
          continue;
        }
        let sx = 0, sy = 0;
        for (const c of group) { sx += (c % d.w) + 0.5 - d.w / 2; sy += ((c / d.w) | 0) + 0.5 - d.h / 2; }
        if (t === BT.ANGEL || t === BT.DRAGON || t === BT.WITCH) { RC.sums.push([sx / group.length, sy / group.length, t, group]); this._angelSpawn.push([e, sx / group.length, sy / group.length, t, group]); const U = this.sumUnits.get(e.id); if (U) U.push(group); else this.sumUnits.set(e.id, [group]); continue; } // summons its creature at the start (constructor); it lives while the unit does (checkSummons)
        if (t === BT.SHIELD) { // not a gun: it feeds the ship's shield pool
          (e.gens ||= []).push({ cells: group, lx: sx / group.length, ly: sy / group.length, popped: false });
          RC.gens.push([group, sx / group.length, sy / group.length]);
          continue;
        }
        if (t === BT.RIFT) { // the rift engine needs no line of sight: it charges, then opens a rift (fireRift)
          e.weapons.push({ cell: group[0], cells: group, type: t, lx: sx / group.length, ly: sy / group.length, cd: RIFT_W.charge + this.rng() * 3, ...arcFields(), omni: true });
          continue;
        }
        // Fighter bays launch their opening wave early; plasma cannons charge for 4-10 s.
        const cd0 = this.rng();
        const wpn = { cell: group[0], cells: group, type: t, lx: sx / group.length, ly: sy / group.length, cd: t === BT.BAY ? 1 + cd0 * 2 : t === BT.AUTO ? cd0 * 0.6 : 4 + cd0 * 6, ...arcFields() };
        if (t === BT.BAY) wpn.sq = WEAPON[BT.BAY].waves[0]; // fighters still to launch in this wave (wave index w.wv)
        e.weapons.push(wpn);
      }
      for (const w of e.weapons) {
        if (w.type !== BT.RIFT) lineOfFire(e.types, e.hp, e.w, e.h, w.cell, w, w.cells);
        w.shr = w.blk !== null; // its line of fire is the design's from here on (arcs.js copies it when it first changes)
        RC.W.push({ ...w });
      }
      this._recipe.set(spec.design, RC);
    }
    for (const w of e.weapons) if (w.type === BT.BAY) this.bayExit(e, w, true);
    if (e.gens) {
      e.shieldMax = shieldCap(e.gens.length) * e.hpK; e.shield = e.shieldMax; e.shieldRegen = shieldRegen(e.gens.length) * e.hpK;
      this.recShield(e);
    }
    e.track = [];
    e.t1 = 65535;
    this.refit(e);
    e.mv[MV_COW] = 1; // its blocks are still the design's own (ownHull)
    this.teamAlive[e.team]++;
    this.teamStart[e.team]++;
    let worth = this._worth.get(spec.design);
    if (worth === undefined) { worth = 0; for (const t of d.cells) if (t) worth += BLOCKS[t].cost || 0; this._worth.set(spec.design, (worth = Math.max(1, worth))); }
    e.worth = worth;
    this.teamStartWorth[e.team] += worth;
  }

  makeEntity(kind, team, w, h, types, hp = null) {
    const e = {
      id: this.byId.length, kind, team, w, h, types, hp: hp || new Float32Array(w * h), alive: 0,
      x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0, c: 1, s: 0,
      radius: Math.hypot(w, h) / 2, dead: false, retired: false, dirty: false, hubDead: false, _q: 0, t0: this.now,
      // Every field declared up front so ships and chunks share one object shape:
      // adding fields later makes V8 deoptimise every entity access (measured ~40% slower).
      _threatTick: -1, _threats: [], _gx0: 0, _gx1: 0, _gy0: 0, _gy1: 0,
      design: 0, hub: -1, stance: 'line', orbit: 1, targets: [], retarget: 0, weapons: [], track: null, t1: 65535, flag: false, cargo: false, escaped: false, escFrom: -1, escT: -1, cargoLeft: 0, vatsLeft: 0,
      escortCount: 0, slot: 0, parent: -1, shoved: false, shoveRec: -1000,
      goal: null, hunters: 0, runPhase: 0, runA: 0, runT: 0, thrA: 0, knife: false, wayX: 0, wayY: 0, // flank / raid steering; thrA: heading offset through the gap ahead (see threadGap); way: a friendly flanker or raider asking this ship to make room (see threadGap, spacing)
      closeIn: false, sepX: 0, sepY: 0, // spacing push away from nearby ships (see `spacing`)
      nbr: null, nbrT: -1000, nbrX: 0, nbrY: 0, // ships and wrecks near it, refreshed every SPACING_EVERY ticks or once it has moved NEAR_MOVE (see refreshNear)
      fixed: false, // a defence: never moves or turns, and nothing can shove it
      navOn: false, navT: -1000, navWx: 0, navWy: 0, // finding its way round its own side's defences, and the point it steers for (see navHeading)
      org: -1, oi: 0, oj: 0, ow: 0, // debris: the ship it first broke off and where its grid sits in that ship's grid
      still: false, // can't move under its own power: a defence, or a ship with every thruster gone (see refit)
      // Collision box: centre (local) and half size, shrunk to the live blocks as they are lost.
      bcx: 0, bcy: 0, bhw: w / 2, bhh: h / 2,
      tiles: null, tw: 0, th: 0, // big hulls: which TILE × TILE squares hold a live block (see buildTiles)
      gapTo: -1, gapT: -1000, gap: 0, // cached distance to the first real block of a big target (see gapTo)
      tdist: null, odist: null, tdistT: -1000, tdirty: false, // big hulls: distance from each tile to the nearest live one (see nearGap)
      mass: 1, maxSpeed: 0, turn: 0, agility: 0, mv: null, // mv: per-direction movement (MV_* slots; refit, move). One typed array, not ten fields: V8
      // gives object literals of 128+ properties a map each, so every ship would get its own hidden class (measured: compute ×2)
      prefRange: 60, reach: 60, ward: null, // reach: main gun range (flankers and raiders turn their guns on their goal within it)
      face: null, faceMax: 0, faceIn: null, faceInMax: 0, // faceIn: face with the arc edges trimmed (holdFacing); firepower that bears on a target at each of the 64 directions round the ship (see refit / holdFacing)
      worth: 0, // credit value of the ship's design (rout check)
      dmgK: 1, hpK: 1, // 3.0 admiral bonuses: damage and health multipliers of his fleet's ships (see spawnShip)
      light: 0, flakIn: -999, crowd: 0, crowdT: -999, crowdN: -1, // flak: how lightly armoured it is for its guns (see refit), tick a flak burst last went for it, enemy ships packed round it (counted at crowdT) and its nearest neighbour's id
      partner: null, dance: 0, dancers: 0, dRow: 1, dux: 1, duy: 0, dT: 0, // the dance (see DANCE): enemy partner, phase (0 opening pass, 1 casting off, 2 waltz), how many enemies have it as partner, row, the way its line advances, when it began casting off
      pods: null, // horror pods (8 Dec 2026): { cells, lx, ly, popped }
      gens: null, shield: 0, shieldMax: 0, shieldRegen: 0, shDown: false, shCharge: 0, shQ: -1, shT: -1000, // shield generators and the ship's shield pool (see SHIELD)
      ang: null, // angels, dragons and witches (11–12 Dec 2026), only in battles with one: Float64Array [white shield, fury/curse factor, its last recorded level, tick of that record, damage taken lately, tick of that, damage dealt lately, tick of that, fury/curse] (see ANG_*). One field: the literal is at 127 properties (see mv)
    };
    this.byId.push(e);
    this.ents.push(e);
    if (w * h > this.stamp.length) { this.stamp = new Int32Array(w * h * 2); this.queue = new Int32Array(w * h * 2); }
    return e;
  }

  /** Collision box from the live blocks' cell bounds (x0..x1, y0..y1 inclusive). */
  setBox(e, x0, x1, y0, y1) {
    if (x1 < 0) return;
    e.bhw = (x1 - x0 + 1) / 2; e.bhh = (y1 - y0 + 1) / 2;
    e.bcx = (x0 + x1 + 1) / 2 - e.w / 2; e.bcy = (y0 + y1 + 1) / 2 - e.h / 2;
  }

  /** Distance from (x, y) to e's box round its live blocks (0 inside it). */
  boxGap(e, x, y) {
    const dx = x - e.x, dy = y - e.y, lx = dx * e.c + dy * e.s - e.bcx, ly = -dx * e.s + dy * e.c - e.bcy;
    const ox = Math.abs(lx) - e.bhw, oy = Math.abs(ly) - e.bhh;
    return ox > 0 ? (oy > 0 ? Math.hypot(ox, oy) : ox) : oy > 0 ? oy : 0;
  }

  /** Shrink a wreck's collision box after it loses blocks. */
  fitChunkBox(e) {
    let x0 = e.w, x1 = -1, y0 = e.h, y1 = -1;
    for (let i = 0, x = 0, y = 0; i < e.types.length; i++, x === e.w - 1 ? (x = 0, y++) : x++)
      if (e.types[i] && e.hp[i] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    this.setBox(e, x0, x1, y0, y1);
    this.buildTiles(e);
  }

  /** Big hulls only: a cleared tile map to fill in (null for small hulls). */
  prepTiles(e) {
    if (e.w * e.h < BIG_HULL_CELLS) return null;
    const tw = Math.ceil(e.w / TILE), th = Math.ceil(e.h / TILE);
    if (!e.tiles) { e.tiles = new Uint8Array(tw * th); e.tw = tw; e.th = th; } else e.tiles.fill(0);
    return e.tiles;
  }

  /** Big hulls only: mark the TILE × TILE squares of the grid that still hold a live block. */
  buildTiles(e) {
    const T = this.prepTiles(e);
    if (!T) return;
    const tw = e.tw, w = e.w, types = e.types, hp = e.hp;
    for (let y = 0; y < e.h; y++) {
      const row = y * w, trow = ((y / TILE) | 0) * tw;
      for (let x = 0; x < w; x++) if (types[row + x] && hp[row + x] > 0) T[trow + ((x / TILE) | 0)] = 1;
    }
    e.tdirty = true;
  }

  /** Recompute mobility and weapon list after blocks are lost. */
  refit(e, D = null, DW = null) {
    // D (27 Dec 2026, from resolveDamage): the blocks lost since the last refit, when nothing else has changed (no piece broke off).
    // Then only they are looked at, and what the count of every block below would find is kept from last time (mv MV_GUN, MV_PLT,
    // the box, the tiles; the units no lost block belongs to). The mass is thrustInfo's (the very same sum).
    let mass = 0, thrust = 0, range = 0, gunCost = 0, plating = 0, hasThr = false, live = 0;
    let x0 = e.w, x1 = -1, y0 = e.h, y1 = -1;
    const TC = D ? this._touched : null; // TC[type] = 1: a block of that type was among those lost
    if (D) {
      TC.fill(0);
      gunCost = e.mv[MV_GUN]; plating = e.mv[MV_PLT]; live = e.alive;
      for (let k = 0; k < D.length; k++) {
        const t = DW ? DW[k] : e.types[D[k]]; // DW: what each was (those gone with a piece that broke off are no longer in types)
        TC[t] = 1;
        if (isThruster(t)) hasThr = true;
        else if (t >= BT.LASER && t !== BT.SHIELD && t !== BT.RIFT && t !== BT.CARGO && t !== BT.CLONE) gunCost -= BLOCKS[t].cost;
        else if (t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME) plating--;
      }
      this.dropTiles(e, D);
      this.shrinkBox(e, D);
    }
    const T = D ? null : this.prepTiles(e), tw = e.tw; // big hulls: the tile map is filled in the same pass
    if (T) e.tdirty = true;
    for (let i = 0, x = 0, y = 0; !D && i < e.types.length; i++, x === e.w - 1 ? (x = 0, y++) : x++) {
      const t = e.types[i];
      if (!t || e.hp[i] <= 0) continue;
      live++;
      if (T) T[((y / TILE) | 0) * tw + ((x / TILE) | 0)] = 1;
      mass += BLOCKS[t].mass;
      if (isThruster(t)) hasThr = true;
      else if (t >= BT.LASER && !isThruster(t) && t !== BT.SHIELD && t !== BT.RIFT && t !== BT.CARGO && t !== BT.CLONE) gunCost += BLOCKS[t].cost;
      else if (t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME) plating++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // only thrusters with a clear line out of the hull push, each the ways it's open to
    // 26 Dec 2026: a ship with every block still there moves as its design does, worked out once a design (a real fleet of
    // 27,455 merchant ships of one design spent 20 s on this before the battle's first tick).
    let ti = null;
    const whole = e.design >= 0 && e.kind === SHIP ? this.designBlocks(e.design) === live && this.designs[e.design].cells.length === e.types.length : false;
    if (whole) ti = this._ti0.get(e.design);
    let tracked = false;
    if (!ti) {
      if (!whole && FAST_REFIT && !NO_TRACK && e.kind === SHIP && e.w * e.h >= BIG_HULL_CELLS) { // a big hull that has lost blocks: its sums are kept (blocks.js thrustTrack)
        let st = this.track.get(e);
        if (st && D) { if (st.ok) thrustLost(st, e.types, e.hp, D, DW); }
        else { st = thrustTrack(e.types, e.w, e.h, e.hp); this.track.set(e, st); }
        if (st.ok) {
          let L = this._thrList.get(e.design);
          if (!L) { const c = this.designs[e.design].cells, a = []; for (let i = 0; i < c.length; i++) if (isThruster(c[i])) a.push(i); this._thrList.set(e.design, L = Int32Array.from(a)); }
          ti = thrustNow(st, e.types, e.hp, L); tracked = true;
        }
      }
      if (!ti) { ti = thrustInfo(e.types, e.w, e.h, e.hp); if (whole) this._ti0.set(e.design, ti); }
    }
    thrust = ti.all;
    if (D || tracked) mass = ti.mass; // (the same sum as the count above; a tracked hull's is its own, however this refit was reached)
    if (!D) this.setBox(e, x0, x1, y0, y1);
    if (REFIT_CHECK && D) this.checkRefit(e, gunCost, plating, ti, tracked);
    // Flak goes for lightly armoured ships first (owner, 14 Nov 2026: "a high weapon to armour and
    // frame ratio"): credits of guns per block of armour and frame.
    e.light = gunCost / (plating + 10);
    let wLost = !D;
    if (D) for (let k = 0; k < e.weapons.length && !wLost; k++) wLost = TC[e.weapons[k].type] === 1;
    if (wLost) e.weapons = e.weapons.filter((w) => {
      if (D && !TC[w.type]) return true; // it lost nothing
      if (!w.cells) return e.hp[w.cell] > 0;
      let alive = 0;
      for (const c of w.cells) if (e.hp[c] > 0) alive++;
      return alive >= w.cells.length * MULTIBLOCK[w.type].minIntact;
    });
    // A shield generator that has lost blocks without exploding (cut off from the ship) is gone too.
    if (e.gens && (!D || TC[BT.SHIELD])) for (const g of e.gens) {
      if (g.popped) continue;
      for (const c of g.cells) if (e.hp[c] <= 0) {
        g.popped = true;
        this.shieldLost(e);
        if (e.shield > e.shieldMax) e.shield = e.shieldMax;
        this.recShield(e, true); // the replay must hear of it (with no generators left nothing else records the shield, so its bubble stayed up)
        break;
      }
    }
    for (const w of e.weapons) { // armour shot away can open new arcs (and new ways out for fighter bays)
      if (w.type === BT.RIFT) continue; // needs no line of sight
      updateLineOfFire(e.types, e.hp, e.w, e.h, w);
      if (w.type === BT.BAY) this.bayExit(e, w, false);
    }
    // How much firepower bears on a target in each direction (owner, Nov 2026: ships holding their
    // range turn so their guns face the enemy, instead of turning away from it).
    if (!e.face) e.face = new Float32Array(ARC_BINS);
    e.face.fill(0);
    for (const w of e.weapons) {
      const W = WEAPON[w.type];
      if (w.type === BT.PD || w.type === BT.BAY || w.type === BT.RIFT || w.buried) continue;
      const v = (W.kind === 'flak' ? flakBurstValue(W) : W.damage || 1) / W.cooldown;
      for (let k = 0; k < ARC_BINS; k++) if (w.omni || binOpen(w.m0, w.m1, k)) e.face[k] += v;
    }
    e.faceMax = 0;
    for (let k = 0; k < ARC_BINS; k++) if (e.face[k] > e.faceMax) e.faceMax = e.face[k];
    // The same, trimmed to directions well inside the arcs (owner, 20 Nov 2026: an auto gun on the
    // back of a ship hardly fired). holdFacing took the least turn among equally good directions,
    // which for a gun that doesn't face forward is the very edge of its arc: the target sat on the
    // border and the gun (a few blocks from the ship's centre) mostly didn't bear. Each direction
    // counts the least firepower within FACE_MARGIN slices either side, the widest margin that
    // still keeps 90% of the best firepower. Nose guns facing the target are unchanged.
    if (!e.faceIn) e.faceIn = new Float32Array(ARC_BINS);
    for (let m = FACE_MARGIN; m >= 0; m--) {
      let best = 0;
      for (let k = 0; k < ARC_BINS; k++) {
        let v = e.face[k];
        for (let j = 1; j <= m && v > 0; j++) v = Math.min(v, e.face[(k + j) & (ARC_BINS - 1)], e.face[(k - j + ARC_BINS) & (ARC_BINS - 1)]);
        e.faceIn[k] = v;
        if (v > best) best = v;
      }
      e.faceInMax = best;
      if (best >= e.faceMax * 0.9) break;
    }
    // Point defence doesn't drive positioning. "Direct" range is the main gun: cannons if fitted, else lasers.
    let shortest = Infinity, longest = 0, cannon = 0, laser = 0, far = 0, near = Infinity;
    for (const w of e.weapons) {
      // The rift engine has no range (it opens among the enemy wherever they are). Owner, 3 Dec 2026: ships with
      // one sit back as far as a 900-range weapon would put them, so it counts in `far` (Artillery, Skirmisher) only.
      if (w.type === BT.RIFT) { far = Math.max(far, WEAPON[BT.RIFT].stand); continue; }
      const W = WEAPON[w.type], wr = W.range;
      far = Math.max(far, wr); near = Math.min(near, wr);
      if (w.type === BT.PD || w.type === BT.LANCE || w.type === BT.FLAK) continue;
      const r = WEAPON[w.type].range;
      if (w.type === BT.CANNON) cannon = r;
      if (w.type === BT.LASER) laser = r;
      if (w.type !== BT.MISSILE && w.type !== BT.GUIDED && w.type !== BT.BAY) shortest = Math.min(shortest, r);
      longest = Math.max(longest, r);
    }
    range = cannon || laser || longest; // missile boats stand off at missile range, not at 60
    e.mass = Math.max(1, mass);
    e.still = e.fixed || thrust === 0;
    if (e.fixed) for (let t = 0; t < this.navDirty.length; t++) this.navDirty[t] = 1; // its blocks changed: maps are out of date
    // The hub has weak manoeuvring jets, so a ship that loses every engine still crawls.
    // 3.0 (9 Dec 2026): thruster placement decides how it moves: a speed and an acceleration each way, a turn rate each way
    // (moveStats in blocks.js). The rates are turned into per-tick blend factors here, so move() does no exp() per tick.
    const mob = moveStats(ti, e.w);
    e.maxSpeed = mob.maxSpeed; e.turn = mob.turn; e.agility = mob.agility;
    const mv = e.mv || (e.mv = new Float64Array(MV_N)), kOf = (r) => 1 - Math.exp(-r * DT);
    mv[MV_BACK] = mob.backSpeed; mv[MV_UP] = mob.upSpeed; mv[MV_DOWN] = mob.downSpeed; mv[MV_TP] = mob.turnP; mv[MV_TN] = mob.turnN;
    { const sp = swingOf(mob.turnP), sn = swingOf(mob.turnN); mv[MV_AP] = sp > 0 ? (mob.turnP * mob.turnP) / (2 * sp) : 0; mv[MV_AN] = sn > 0 ? (mob.turnN * mob.turnN) / (2 * sn) : 0; } // swing: how fast its spin builds each way (0 = at once)
    mv[MV_KF] = kOf(mob.agility); mv[MV_KB] = kOf(mob.backAg); mv[MV_KU] = kOf(mob.upAg); mv[MV_KD] = kOf(mob.downAg); mv[MV_KSTOP] = kOf(MOVE.damp * mob.agility);
    e.reach = range || 60;
    e.prefRange = STANCES[e.stance].range(e, range || 60, shortest === Infinity ? 60 : shortest, longest || 60, far || 60, near === Infinity ? 60 : near);
    if (this.hasSummon) {
      const U = this.sumUnits.get(e.id);
      let up = 0;
      if (D && !TC[BT.ANGEL] && !TC[BT.DRAGON] && !TC[BT.WITCH]) up = mv[MV_SUM];
      else if (U) for (const cells of U) { let lost = 0; for (const c of cells) if (!e.types[c] || e.hp[c] <= 0) lost++; if (lost < SUMMON_BREAK) up++; }
      mv[MV_SUM] = up;
      mv[MV_HANG] = up > 0 && !e.closeIn && !e.weapons.some((w) => w.type !== BT.PD) ? 1 : 0;
      if (mv[MV_HANG]) e.prefRange = SUMMON_HOLD;
    }
    e.knife = knifeStance(e.stance) || lineMoves(e); // (its distance decides whether Artillery fights on the move)
    mv[MV_GUN] = gunCost; mv[MV_PLT] = plating;
  }

  /**
   * Line of fire: the directions this weapon can shoot without hitting its own ship
   * (src/shared/arcs.js). Recomputed when blocks are lost, so shooting away the armour around
   * a gun opens up its arc. Applies to every weapon; the heavy laser looks out from the centre
   * of its 10x10 unit.
   */
  facing(e, w) {
    lineOfFire(e.types, e.hp, e.w, e.h, w.cell, w, w.cells);
    if (w.type === BT.BAY) this.bayExit(e, w, true);
  }

  /**
   * Fighter bay with no straight open line to space (owner, Nov 2026): it can still launch if a
   * path of empty cells, corners allowed, leads out of the ship (`bayRoute`, shared with the
   * designer). The route is worked out once, in ship-local coordinates, and kept: blocks are never
   * added in battle, so it stays open. A sealed bay looks again after losing blocks, at most every
   * 2 s. Sets `w.route` (index into `this.fRoutes`, -1 none) and `w.buried`.
   */
  bayExit(e, w, force) {
    if (w.m0 || w.m1 || w.route >= 0) { w.buried = false; return; }
    w.buried = true;
    if (!force && this.now < w.rtT) return;
    w.rtT = this.now + 20;
    const r = bayRoute(e.types, e.hp, e.w, e.h, w.cells);
    if (!r) return;
    const pts = new Float32Array(r.length);
    for (let k = 0; k < r.length; k += 2) { pts[k] = r[k] - e.w / 2; pts[k + 1] = r[k + 1] - e.h / 2; }
    w.route = this.fRoutes.length;
    this.fRoutes.push({ e, pts });
    w.buried = false;
  }

  /** Can this weapon bear on point (tx, ty)? One rotation, one atan2 and a bit test. */
  bears(e, w, wx, wy, tx, ty) {
    if (w.omni) return true;
    const dx = tx - wx, dy = ty - wy;
    if (!w.buried && binOpen(w.m0, w.m1, binOf(dx * e.c + dy * e.s, -dx * e.s + dy * e.c))) return true;
    // A closed slice means a ray that way meets one of its own blocks somewhere before leaving the grid. A target in
    // among its own blocks (an enemy come through the gap in a fort's wall, or into the bay of a U-shaped hull) may be
    // nearer than that block: then look along the real line to it (owner, 21 Dec 2026: rockets behind a barrier didn't
    // fire at enemies coming through the gap; the far wall closed the slice). Outside the grid's box the slice is right.
    if (w.type === BT.BAY) return false;
    const ox = tx - e.x, oy = ty - e.y, lx = ox * e.c + oy * e.s, ly = -ox * e.s + oy * e.c;
    if (lx * 2 >= e.w || lx * 2 <= -e.w || ly * 2 >= e.h || ly * 2 <= -e.h) return false;
    return !this.ownHullInWay(e, w, wx, wy, Math.atan2(dy, dx), Math.hypot(dx, dy), true);
  }

  // ---------------------------------------------------------------- main loop
  step() {
    if (this.done) return false;
    const t0 = performance.now();
    this.now = this.tick + 1;
    if (this.newChunks.length) { const nc = this.newChunks; let m = 0; for (const c of nc) if (c.t0 >= this.now - 1 && !c.dead) nc[m++] = c; nc.length = m; }
    this.teamStats();
    if (!this.danceInit) { this.danceInit = true; if (DANCE.on) this.initDance(); }

    for (let k = 0; k < this.ents.length; k++) {
      const e = this.ents[k];
      if (e.dead) continue;
      if (e.kind === SHIP) {
        this.think(e); this.move(e);
        if (e.shieldMax > 0) {
          if (e.shDown) { // knocked down: refills out of sight until it has SHIELD.restart of the pool, then comes back
            e.shCharge += e.shieldRegen * DT;
            if (e.shCharge >= SHIELD.restart * e.shieldMax) { e.shield = Math.min(e.shieldMax, e.shCharge); e.shDown = false; e.shCharge = 0; }
          } else if (e.shield < e.shieldMax) e.shield = Math.min(e.shieldMax, e.shield + e.shieldRegen * DT);
          this.recShield(e);
        }
      }
      else {
        e.x += e.vx * DT; e.y += e.vy * DT; e.a += e.va * DT;
        e.c = Math.cos(e.a); e.s = Math.sin(e.a);
        if (this.now - e.t0 > CHUNK_RETIRE_TICKS) e.retired = true;
      }
    }
    this.recordShoves();
    for (let k = 0; k < this.ents.length; k++) if (this.ents[k].dead) this.release(this.ents[k]);
    this.ents = this.ents.filter((e) => !e.dead && !e.retired);
    this.grid.build(this.ents);
    this.buildTeamGrids();
    if (this.rifts.length || this.P.n > 3000 + 6 * this.ents.length || this.Fi.n > 400 + this.ents.length / 2) this.buildClear(); // many shots or fighters about: most are nowhere near a hull (sweep, solidAt, horrorBody)

    this.earlyShots = true; this.updateFighters(); this.earlyShots = false; // shots fired here move this same tick (see shotEnd)
    this.updateProjectiles();
    this.buildMissileGrid();
    const n = this.ents.length;
    for (let k = 0; k < n; k++) { const e = this.ents[k]; if (e.kind === SHIP && !e.dead) this.fire(e); }
    if (this.rifts.length) this.stepRifts();
    this.resolveCookoffs();
    this.resolveDamage();
    if (this.hasCargo && this.tick % MERCHANT_ESCAPE_EVERY === 0) this.escapeMerchants();
    if (this.rifts.length) this.updateRifts();
    if (this.now % TRACK_EVERY === 0) this.recordTracks();
    if (this.repCut < 0 && (this.tick & 15) === 15) { // has the replay outgrown what can be kept? (REPLAY_MAX)
      const R = this.R;
      let n = 0;
      for (const k in R) n += R[k].n * R[k].a.BYTES_PER_ELEMENT;
      if (n > this.replayMax) this.cutReplay();
    }

    this.tick++;
    this.perf.ticks++;
    this.perf.ms += performance.now() - t0;
    this.perf.peakProjectiles = Math.max(this.perf.peakProjectiles, this.P.n);
    this.perf.peakEntities = Math.max(this.perf.peakEntities, this.ents.length);

    // End when a side has no warships left, when the fleets have disengaged (60 s with no (STALL_TICKS; 20 s until 18 Dec 2026, owner: "make it 60 seconds of no damage before a battle ends")
    // damage dealt), or at the time limit. Ships still flying in count as engaging (owner, 19 Nov
    // 2026: a 2.0 battle whose fleets started far apart "ended" at 34 s before anyone met, because
    // the 20 s were counted from the start).
    const stalled = this.tick > 300 && this.now - Math.max(this.lastDamage || 0, this.lastClosing) > STALL_TICKS;
    // Rout: a side down to <20% of its starting value (credits) still able to fight, and outgunned
    // 2:1 by value by its enemies together (against it plus its allies). By value, not ship count
    // (owner, Nov 2026), so a swarm of cheap ships dying fast doesn't make the big ships run. It breaks and runs (its ships flee like disarmed hulks and no longer
    // count as holding the field); the others fight on if any of them are still enemies.
    let newRout = -1;
    if (this.endTick < 0) {
      const nT = this.nT, armed = this.armed, worth = this.armedWorth, R = this.routedTeams;
      for (let t = 0; t < nT; t++) {
        if (!armed[t].length || R[t] || this.cargoTeam[t] || t === this.hT) continue; // horrors never run
        if (FIGHT_ON.on && this.hasCargo && this.guns[t] === 0) { R[t] = 1; continue; } // pirates with no gun left between them break off
        if (worth[t] >= this.teamStartWorth[t] * 0.2) continue;
        // Outgunned 2:1: its enemies against it and its allies together (a small allied
        // contingent doesn't run while its friends are winning).
        let foes = 0, friends = 0;
        for (let o = 0; o < nT; o++) if (!R[o]) { if (this.fr[(t << 4) | o]) friends += worth[o]; else foes += worth[o]; }
        if (foes > 2 * friends) { R[t] = 1; if (newRout < 0) newRout = t; if (this.routed < 0) this.routed = t; }
      }
    }
    // The battle is over when no two sides still in the fight are enemies. Horrors are in the fight while any live
    // (owner, 8 and 28 Dec 2026: "they should have to be killed to finish the battle"; ones left at the time limit don't stop a win).
    let fighting = false;
    const inFight = (t) => (t === this.hT ? this.hN > 0 : this.armed[t].length > 0 && !this.routedTeams[t]);
    for (let t = 0; t < this.nT && !fighting; t++) {
      if (!inFight(t)) continue;
      for (const o of this.foes[t]) if (inFight(o)) { fighting = true; break; }
    }
    if (this.endTick < 0 && (!fighting || stalled || this.tick >= this.maxTicks)) {
      this.endTick = this.tick + 40; // let the last missiles and debris play out
      this.endReason = !fighting ? (newRout >= 0 ? 'rout' : 'destroyed') : stalled ? 'stalled' : 'time';
    }
    if (this.endTick >= 0 && this.tick >= this.endTick) this.done = true;
    return !this.done;
  }

  run(onProgress) {
    while (this.step()) if (onProgress && this.tick % 50 === 0) onProgress(this);
    return this;
  }

  /** Every side's live ships into its own grid (TEAM_CELL blocks a cell); sides with no ships are skipped. */
  buildTeamGrids() {
    const L = this.tlist, nT = this.nT;
    for (let t = 0; t < nT; t++) L[t].length = 0;
    const BL = this.blist;
    BL.length = 0;
    for (const e of this.ents) if (e.kind === SHIP && !e.dead) { L[e.team].push(e); if (e.tiles) BL.push(e); }
    if (BL.length) this.bgrid.build(BL);
    for (let t = 0; t < nT; t++) {
      if (!L[t].length) { if (this.tgrid[t]) this.tgrid[t].ents = null; continue; }
      (this.tgrid[t] ||= new SpatialGrid(TEAM_CELL, this.gridHalf)).build(L[t]);
    }
    for (let t = 0; t < nT; t++) {
      const fg = this.foeGrids[t]; fg.length = 0;
      for (const o of this.foes[t]) if (this.tgrid[o] && this.tgrid[o].ents) fg.push(this.tgrid[o]);
    }
  }

  teamStats() {
    // Only armed ships count: disarmed hulks retreat and no longer hold the field.
    const nT = this.nT, sx = new Array(nT).fill(0), sy = new Array(nT).fill(0);
    this.armed = [];
    for (let t = 0; t < nT; t++) { this.armed.push([]); this.armedWorth[t] = 0; }
    for (const e of this.ents)
      if (e.kind === SHIP && !e.dead && (armedShip(e) || e.cargo)) { sx[e.team] += e.x; sy[e.team] += e.y; this.armed[e.team].push(e); this.armedWorth[e.team] += e.worth; e.hunters = 0; }
    if (this.hasCargo) { const G = this.guns; G.fill(0); for (let t = 0; t < nT; t++) for (const e of this.armed[t]) if (armedShip(e)) G[t]++; }
    // How many close-in ships are going for each ship (their goal), so goals spread out (pickGoal).
    for (let t = 0; t < nT; t++) for (const e of this.armed[t]) if (e.goal && !e.goal.dead) e.goal.hunters++;
    if (this.hT >= 0) this.armedWorth[this.hT] = this.hN * HORROR.worth; // horrors count against every side in a rout
    if (this.hN > 0) { // the horrors' middle: ships with no enemy ship left go for them (they're slower than most ships, 8 Dec 2026)
      const Fi = this.Fi; let hx = 0, hy = 0, hn = 0;
      for (let i = 0; i < Fi.n; i++) if (Fi.hor[i] === 1 && Fi.hp[i] > 0) { hx += Fi.x[i]; hy += Fi.y[i]; hn++; }
      if (hn) { this.horX = hx / hn; this.horY = hy / hn; }
      // ...and where each one is, for ships to find the one nearest them (HORROR_STAND)
      if (!this.hPos || this.hPos.length < 2 * hn) this.hPos = new Float32Array(2 * hn + 64);
      const hp = this.hPos; let k = 0;
      for (let i = 0; i < Fi.n; i++) if (Fi.hor[i] === 1 && Fi.hp[i] > 0) { hp[k++] = Fi.x[i]; hp[k++] = Fi.y[i]; }
      this.hCnt = hn;
    } else this.hCnt = 0;
    // Dancers: how many enemies have each ship as their partner; and the middle of every armed ship (the couples drift round it).
    let ax = 0, ay = 0, an = 0;
    for (let t = 0; t < nT; t++) for (const e of this.armed[t]) { e.dancers = 0; ax += e.x; ay += e.y; an++; }
    for (let t = 0; t < nT; t++) for (const e of this.armed[t]) if (e.partner && !e.partner.dead) e.partner.dancers++;
    if (an) { this.midX = ax / an; this.midY = ay / an; if (!this.mid0) this.mid0 = [this.midX, this.midY]; }
    // Each side's enemies: one list (the other side's, with two sides) and their centre.
    for (let t = 0; t < nT; t++) {
      const foes = this.foes[t];
      let pool, x = 0, y = 0;
      if (foes.length === 1) { pool = this.armed[foes[0]]; x = sx[foes[0]]; y = sy[foes[0]]; }
      else { pool = []; for (const o of foes) { for (const e of this.armed[o]) pool.push(e); x += sx[o]; y += sy[o]; } }
      this.foeArmed[t] = pool;
      // The enemies' middle is that of the sides still fighting (owner, 21 Dec 2026, Zephuvex III: "ships don't seem to target horrors
      // properly": 213 ships chased the last 7 of a side that had broken and run across the map for 450 s while 60 horrors held the
      // world). Only when every armed enemy has run is it theirs (then, with horrors alive, move() goes for the horrors instead).
      let fx = 0, fy = 0, fn = 0;
      for (const o of foes) if (!this.routedTeams[o]) { fx += sx[o]; fy += sy[o]; fn += this.armed[o].length; }
      this.foeFight[t] = fn;
      if (fn) { this.foeCx[t] = fx / fn; this.foeCy[t] = fy / fn; }
      else if (pool.length) { this.foeCx[t] = x / pool.length; this.foeCy[t] = y / pool.length; }
      const m = this.armed[t].length;
      if (m) { this.ownCx[t] = sx[t] / m; this.ownCy[t] = sy[t] / m; }
      // The enemy formation (MELEE): which way it lies and how far it spreads along and across that. The way is set when
      // the fleets are apart and only turns slowly, so it still means "their side" once the two are in among each other.
      if (m && pool.length) {
        const fx = this.foeCx[t], fy = this.foeCy[t];
        let ux = fx - this.ownCx[t], uy = fy - this.ownCy[t];
        const ul = Math.hypot(ux, uy), had = this.fUx[t] !== 0 || this.fUy[t] !== 0;
        if (!had) { if (ul > 1) { this.fUx[t] = ux / ul; this.fUy[t] = uy / ul; } else { this.fUx[t] = t % 2 ? -1 : 1; } }
        else if (ul > 300 && ux * this.fUx[t] + uy * this.fUy[t] > 0) { const k = 0.01; // (never turns right round: once the fleets have passed through each other it still means the way they came)
          ux = this.fUx[t] + (ux / ul - this.fUx[t]) * k; uy = this.fUy[t] + (uy / ul - this.fUy[t]) * k; const l = Math.hypot(ux, uy) || 1; this.fUx[t] = ux / l; this.fUy[t] = uy / l; }
        ux = this.fUx[t]; uy = this.fUy[t];
        let sd = 0, sl = 0;
        for (let k = 0; k < pool.length; k++) { const o = pool[k], px = o.x - fx, py = o.y - fy, d = px * ux + py * uy, l = py * ux - px * uy; sd += d * d; sl += l * l; }
        this.fDep[t] = Math.sqrt(sd / pool.length); this.fLat[t] = Math.sqrt(sl / pool.length);
        // Its own main body, and the moment its close-in ships go in (see LANE_W).
        if (!this.meleeGo[t]) {
          let n = 0, sp = 0, sp2 = 0, sv = 0, mob = 0;
          for (const e of this.armed[t]) {
            if (e.fixed || e.still) continue;
            mob++;
            if (e.closeIn || hangsBack(e)) continue; // (ships hanging back behind their horrors are no main body to go in with)
            const p = e.x * ux + e.y * uy; n++; sp += p; sp2 += p * p; sv += e.vx * ux + e.vy * uy;
          }
          if (n < 3 || n < mob * 0.15) this.meleeGo[t] = 1; // no main body to wait for
          else {
            const mean = sp / n, front = mean + Math.sqrt(Math.max(0, sp2 / n - mean * mean));
            this.bodyFront[t] = front; this.bodyV[t] = sv / n;
            const foeFront = fx * ux + fy * uy - 1.2 * this.fDep[t];
            if (foeFront - front < CHARGE_GO || (this.now > 100 && sv / n < 1.5) || this.now > 600) this.meleeGo[t] = 1;
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- AI
  think(e) {
    e.retarget -= DT;
    if (e.targets.length && e.targets[0].dead) e.targets = e.targets.filter((t) => !t.dead);
    if (e.retarget > 0 && e.targets.length) return;
    e.retarget = 0.8 + this.rng() * 0.8;
    // Big ships keep more targets, so guns all along a long hull have something to shoot at.
    const maxT = e.radius < 40 ? 4 : Math.min(24, 4 + ((e.radius / 20) | 0));
    const best = [], bd = [], fr = this.fr.subarray(e.team << 4, (e.team << 4) + 16);
    const fn = (o) => {
      if (o.kind !== SHIP || o.dead || fr[o.team]) return;
      // Ships that can still shoot back come first. Disarmed hulks (and ships of a side that has
      // broken and run) are only finished off when they're close, so nobody chases a fleeing
      // wreck across the map while the fight goes on.
      const d0 = (o.x - e.x) ** 2 + (o.y - e.y) ** 2;
      // Merchant ships are what pirates came for, but the armed ones first (owner, 23 Dec 2026, Hesisvex IV: "how did the armed merchant
      // live? thats the issue": every pirate was after an unarmed runner it could never catch, all at the same top speed, for 12 minutes,
      // and none went for the last armed merchant, which saved the cargo at the time limit). While its side has a ship that can still
      // shoot, an unarmed merchant is like a disarmed hulk: shot when it's close, never chased.
      const threat = (armedShip(o) || (o.cargo && this.guns[o.team] === 0)) && !this.routedTeams[o.team];
      if (!threat && d0 > 150 * 150) return;
      const d = d0 * (threat && (!FIGHT_ON.on || canShoot(o)) ? 1 : 9);
      let k = best.length;
      while (k > 0 && bd[k - 1] > d) k--;
      if (k >= maxT) return;
      best.splice(k, 0, o); bd.splice(k, 0, d);
      if (best.length > maxT) { best.pop(); bd.pop(); }
    };
    // Rings of TEAM_CELL (64) cells over the enemies' own grids; the limits are the old ones in 32-block rings.
    const r32 = (e.radius / 32) | 0, rings = Math.ceil((10 + r32) / 2);
    fn.done = (ring) => { const r = 2 * ring + 1; return (best.length >= maxT && r >= 1 + r32) || (best.length > 0 && r >= 3 + r32); };
    SpatialGrid.queryRingsMulti(this.foeGrids[e.team], e.x, e.y, rings, fn);
    if (!best.length) {
      // Nobody close: pick the nearest of a random sample of enemy warships and go get them.
      const pool = this.foeArmed[e.team];
      for (let k = 0; k < Math.min(16, pool.length); k++) fn(pool[(this.rng() * pool.length) | 0]);
      // Merchants with armed ships left: the sample is mostly unarmed runners (no target yet), so look at every one for an armed ship.
      if (!best.length && this.hasCargo) for (const o of pool) if (o.cargo && armedShip(o)) fn(o);
    }
    e.targets = best;
    if (e.stance === 'escort' && (!e.ward || e.ward.dead)) this.pickWard(e);
    // Charge ships pick their goal the same way (owner, 22 Nov 2026: "make both fleets entirely out of close-in designs…
    // hopefully we should get a complete mix of both sides"): diving for big ships deep in the enemy formation instead of
    // the nearest one mixed two all-close-in fleets more (enemies among each ship's 6 nearest ~0.27 → ~0.35 at 60–90 s).
    const dp = DANCE.on && !e.fixed ? this.dancePartner(e) : null;
    if (dp) { // dancing: its partner goes first in its guns' list (steering is the dance's, not the stance's goal)
      if (!best.includes(dp)) { best.unshift(dp); if (best.length > maxT) best.pop(); }
    } else if (e.stance === 'flank' || e.stance === 'raid' || e.stance === 'charge' || lineMoves(e)) {
      this.pickGoal(e);
      // Guns fire at the goal too (it goes first), as well as at whatever is nearest.
      const g = e.goal;
      if (g && !best.includes(g)) { best.unshift(g); if (best.length > maxT) best.pop(); }
    }
  }

  /**
   * The ship a flanker circles or a raider makes its run on.
   *   flank: the biggest enemy warship within reach (prefers one 2x its own mass or more).
   *   raid: a big, near enemy, kept for the whole run and changed after each pass.
   */
  pickGoal(e) {
    const g = e.goal, live = g && !g.dead && armedShip(g) && !this.routedTeams[g.team] && !this.fr[(e.team << 4) | g.team];
    const melee = MELEE.on && (MELEE.team < 0 || MELEE.team === e.team);
    if (melee) {
      // Charge dogfights: an enemy close-in ship near it comes before the ship it was diving for.
      if (live && e.stance === 'charge' && !g.closeIn) {
        for (const o of e.targets) if (o.closeIn && !o.fixed && armedShip(o) && (o.x - e.x) ** 2 + (o.y - e.y) ** 2 < DOG_REACH * DOG_REACH) { e.goal = o; e.runPhase = 0; e.runT = 0; return; }
      }
      if (live && (e.stance === 'raid' || e.stance === 'flank' && e.runPhase < 2 || (g.x - e.x) ** 2 + (g.y - e.y) ** 2 < GOAL_REACH * GOAL_REACH)) return;
      e.goal = null;
      if (e.stance === 'charge' || !e.closeIn) e.runPhase = 0; // (a raider's and a flanker's phase is where it is on its way: steerMelee's)
    } else {
      if (live && (e.stance === 'raid' || (g.x - e.x) ** 2 + (g.y - e.y) ** 2 < GOAL_REACH * GOAL_REACH)) return;
      e.goal = null; e.runPhase = 0;
    }
    let best = null, bs = -Infinity;
    const pool = this.foeArmed[e.team];
    // Which way is "deeper into the enemy": from our side's middle to theirs (owner, 22 Nov 2026: they're meant to go
    // through the enemy line, not stop at its front). Deeper than the enemy's middle scores more.
    const t = e.team, fx = this.foeCx[t], fy = this.foeCy[t];
    let ux = fx - this.ownCx[t], uy = fy - this.ownCy[t];
    const ul = Math.hypot(ux, uy);
    if (ul > 1) { ux /= ul; uy /= ul; } else { ux = 0; uy = 0; }
    // The melee: deeper is along the way the enemy lay (it doesn't flip once the fleets are in among each other); a raider
    // on its way back through wants them the other way; a Charge ship stays with what's near it and likes a dogfight.
    let near = 200, dog = 0;
    const line = !e.closeIn, hv = Math.hypot(e.vx, e.vy), hx = hv > 1 ? e.vx / hv : e.c, hy = hv > 1 ? e.vy / hv : e.s; // the way it's going
    if (melee) {
      ux = this.fUx[t]; uy = this.fUy[t];
      if (e.stance === 'raid' && e.runPhase >= 2) { ux = -ux; uy = -uy; }
      if (e.stance === 'charge') { near = 120; dog = 1.5; }
      if (line) { near = 90; ux = 0; uy = 0; } // Front line on the move: what's in front of it, not what's deep
    }
    // Its column (see LANE_W): what it goes for lies ahead of it, not off to the side.
    const rx = -this.fUy[t], ry = this.fUx[t], laneC = melee && this.mid0 ? this.laneOf(e, rx, ry) : 0, m0 = this.mid0;
    const score = (o) => {
      if (this.routedTeams[o.team]) return; // a side that has run is no goal (it isn't kept as one either: live, above)
      if (o.cargo && this.guns[o.team] > 0 && !armedShip(o)) return; // an unarmed merchant while its side can still shoot: no goal (see pickTargets)
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d > GOAL_REACH) return;
      if (melee) {
        if (line) { // Front line on the move: something well ahead to fly past (defences and giant hulls it fights the old way, holding)
          if (o.fixed || o.tiles) return;
          const sc = 1.5 * ((o.x - e.x) * hx + (o.y - e.y) * hy) / (d || 1) + (d < LINE_RUN ? d : LINE_RUN) / (LINE_RUN / 2) + 0.3 * Math.log(o.mass) - HUNT_SPREAD * o.hunters / Math.max(1, o.radius / 10);
          if (sc > bs) { bs = sc; best = o; }
          return;
        }
        const depth = (o.x - fx) * ux + (o.y - fy) * uy;
        const off = m0 && e.stance !== 'flank' && e.stance !== 'line' ? Math.abs((o.x - m0[0]) * rx + (o.y - m0[1]) * ry - laneC) / LANE_PULL : 0;
        const sc = Math.log(o.mass) - d / near + Math.max(-2, Math.min(3, depth / GOAL_DEPTH)) - HUNT_SPREAD * o.hunters / Math.max(1, o.radius / 10) + (o.closeIn && !o.fixed ? dog : 0) - (o.fixed ? 1 : 0) - (off < 3 ? off : 3) - (FIGHT_ON.on && !canShoot(o) ? 2 : 0);
        if (sc > bs) { bs = sc; best = o; }
        return;
      }
      // Bigger is better, but not at any distance: 10x the mass is worth ~460 further away, and a ship GOAL_DEPTH
      // behind the enemy's middle counts like one 2.7x the mass, so they go for the big ships at the back.
      const depth = (o.x - fx) * ux + (o.y - fy) * uy;
      // Spread out (owner, 22 Nov 2026, congestion): every friend already going for it counts against it, less for
      // big ships (room for one hunter per 10 blocks of radius).
      const sc = Math.log(o.mass) - d / 200 + Math.max(-2, Math.min(3, depth / GOAL_DEPTH)) - HUNT_SPREAD * o.hunters / Math.max(1, o.radius / 10);
      if (sc > bs) { bs = sc; best = o; }
    };
    for (const o of e.targets) score(o);
    if (pool.length <= GOAL_SAMPLE) for (const o of pool) score(o); // few enemies: look at every one
    else for (let k = 0; k < GOAL_SAMPLE; k++) score(pool[(this.rng() * pool.length) | 0]);
    e.goal = best;
  }

  // ---------------------------------------------------------------- the dance (see DANCE)
  /** Partners at the start: each side's rows against the enemy's same rows, matched by place along the line. */
  initDance() {
    for (let t = 0; t < this.nT; t++) {
      const mine = this.armed[t].filter((e) => !e.fixed && e.maxSpeed > 0);
      const foes = this.foeArmed[t].filter((e) => !e.fixed);
      if (!mine.length || !foes.length) continue;
      let ux = this.foeCx[t] - this.ownCx[t], uy = this.foeCy[t] - this.ownCy[t];
      const ul = Math.hypot(ux, uy);
      if (ul > 1) { ux /= ul; uy /= ul; } else { ux = t % 2 ? -1 : 1; uy = 0; }
      const rx = -uy, ry = ux; // along the line
      const lat = (o) => o.x * rx + o.y * ry;
      const all = foes.slice().sort((a, b) => lat(a) - lat(b));
      for (let row = 0; row < 3; row++) {
        const ours = mine.filter((e) => e.dRow === row).sort((a, b) => lat(a) - lat(b));
        if (!ours.length) continue;
        let theirs = all.filter((o) => o.dRow === row);
        if (!theirs.length) theirs = all;
        ours.forEach((e, i) => {
          e.partner = theirs[Math.min(theirs.length - 1, Math.floor(((i + 0.5) / ours.length) * theirs.length))];
          e.dance = 0; e.dux = ux; e.duy = uy;
        });
      }
    }
  }

  /** e's partner if it's still worth dancing with, else a new one (null: nobody to dance with, use the stance). */
  dancePartner(e) {
    const p = e.partner;
    if (p && !p.dead && armedShip(p) && !this.routedTeams[p.team] && !this.fr[(e.team << 4) | p.team]) return p;
    if (e.fixed || !(e.maxSpeed > 0)) return null;
    // Nearest enemy that can dance, fewest dancers first (each one already taken counts like 300 blocks further).
    let best = null, bs = Infinity;
    const score = (o) => {
      if (o.dead || o.fixed || !armedShip(o) || this.routedTeams[o.team] || this.fr[(e.team << 4) | o.team]) return;
      const free = !o.partner || o.partner.dead || o.partner === e;
      const sc = Math.hypot(o.x - e.x, o.y - e.y) + 300 * o.dancers - (free ? 150 : 0);
      if (sc < bs) { bs = sc; best = o; }
    };
    for (const o of e.targets) score(o);
    const pool = this.foeArmed[e.team];
    if (pool.length <= DANCE_LOOK) for (const o of pool) score(o);
    else for (let k = 0; k < DANCE_LOOK; k++) score(pool[(this.rng() * pool.length) | 0]);
    e.partner = best;
    if (!best) return null;
    best.dancers++;
    if (e.dance < 2 && (!p || p.dead)) { /* lost its partner on the opening pass: pass the new one */ }
    else e.dance = 2;
    // Someone free takes the hand offered: a couple.
    const q = best.partner;
    if (!best.fixed && (!q || q.dead || !armedShip(q) || this.routedTeams[q.team])) { best.partner = e; best.dance = 2; }
    return best;
  }

  /** Steering for a dancing ship: sets this._dDes (heading to travel), _dFace (heading to face or null), _dK (share of top speed). */
  danceSteer(e, p) {
    const clear = (e.radius + p.radius) * 0.8 + 25;
    let dx = p.x - e.x, dy = p.y - e.y;
    const dist = Math.hypot(dx, dy) || 1;
    const toP = Math.atan2(dy, dx);
    const inReach = dist - p.radius * 0.8 - e.radius * 0.5 < e.reach * 0.95;
    this._dFar = false;
    const ux = e.dux, uy = e.duy, rx = -uy, ry = ux;
    if (e.dance === 0) {
      // Opening pass: on along the line's way, keeping the partner on the right shoulder at the stance's distance.
      const D = Math.max(clear, Math.min(DANCE_PASS_WIDE, e.prefRange));
      const s = dx * ux + dy * uy; // how far ahead the partner still is
      if (s < -(DANCE_RUN + e.radius + p.radius)) { e.dance = 1; e.dT = this.now; }
      else {
        const lat = dx * rx + dy * ry - D; // > 0: too far to its left, steer right
        const k = Math.max(-1.5, Math.min(1.5, lat / Math.max(40, Math.abs(s) * 0.6)));
        this._dDes = Math.atan2(uy + ry * k, ux + rx * k);
        this._dFace = inReach ? this.holdFacing(e, toP) : null;
        this._dK = DANCE_PASS_SPEED[e.dRow] ?? 1;
        return;
      }
    }
    if (e.dance === 1) {
      // Casting off: wheel away from the partner (to the left), until heading back the way it came.
      const hx = e.c, hy = e.s;
      if (hx * ux + hy * uy > -0.5 && this.now - e.dT < DANCE_WHEEL_T / DT) {
        this._dDes = e.a - 1.2; // turn left as hard as it can (angles grow clockwise on screen, y down)
        this._dFace = null;
        this._dK = 1;
        return;
      }
      e.dance = 2;
    }
    // Waltz: round the point between the two (or round the partner if it dances with someone else).
    const mutual = p.partner === e;
    const vmax = Math.max(0.1, mutual && p.maxSpeed > 0 ? Math.min(e.maxSpeed, p.maxSpeed) : e.maxSpeed);
    const lap = (vmax * DANCE_WALTZ * DANCE_PERIOD) / Math.PI; // the distance apart that goes round in DANCE_PERIOD (round the middle: half that each)
    const Dw = Math.max(clear, Math.min(mutual ? Math.min(e.prefRange, p.prefRange) : e.prefRange, mutual ? lap : lap / 2));
    const R = mutual ? Dw / 2 : Dw;
    const cx = mutual ? (e.x + p.x) / 2 : p.x, cy = mutual ? (e.y + p.y) / 2 : p.y;
    let nx = e.x - cx, ny = e.y - cy;
    const nd = Math.hypot(nx, ny) || 1;
    nx /= nd; ny /= nd;
    const tan = vmax * DANCE_WALTZ * Math.min(1, nd / R); // slows near the middle so it doesn't spin on the spot
    let vx = -ny * DANCE_SPIN * tan, vy = nx * DANCE_SPIN * tan;
    const rad = Math.max(-e.maxSpeed, Math.min(e.maxSpeed, (R - nd) * DANCE_PULL));
    vx += nx * rad; vy += ny * rad;
    // Line of dance: the couple drifts round the middle of the battle, the other way round from its turn.
    const mx = cx - this.midX, my = cy - this.midY, md = Math.hypot(mx, my);
    if (md > 50) { const k = (vmax * DANCE_DRIFT) / md; vx += my * DANCE_SPIN * k; vy += -mx * DANCE_SPIN * k; }
    const v = Math.hypot(vx, vy);
    this._dDes = Math.atan2(vy, vx);
    this._dK = Math.min(1, v / Math.max(0.1, e.maxSpeed));
    this._dFace = inReach ? this.holdFacing(e, toP) : (nd > R * 1.3 ? null : this.holdFacing(e, toP));
    this._dFar = nd > R * 1.3;
  }

  /**
   * Escorts screen a big friendly warship (at least 3x their mass) that still has room:
   * each ward takes a limited number of escorts, roughly one per 6 blocks of its radius,
   * so they spread across the fleet instead of all piling onto the same titan.
   */
  pickWard(e) {
    let best = null, bestScore = Infinity;
    for (let t = 0; t < this.nT; t++) if (this.fr[(e.team << 4) | t]) for (const o of this.armed[t]) {
      if (o === e || o.mass <= e.mass * 3 || o.escortCount >= Math.max(2, Math.round(o.radius / 6))) continue;
      const d2 = (o.x - e.x) ** 2 + (o.y - e.y) ** 2;
      if (d2 > 500 * 500) continue;
      const score = d2 / o.mass; // close and big is best
      if (score < bestScore) { bestScore = score; best = o; }
    }
    e.ward = best;
    if (best) e.slot = best.escortCount++;
  }

  move(e) {
    const fresh = (e.id + this.now) % SPACING_EVERY === 0 || this.now - e.nbrT >= SPACING_EVERY;
    if (fresh) this.refreshNear(e);
    if (e.fixed) { e.vx = 0; e.vy = 0; e.va = 0; this.collide(e); return; } // defences hold their spot (and push debris off)
    const wx = e.x + e.bcx * e.c - e.bcy * e.s, wy = e.y + e.bcx * e.s + e.bcy * e.c; // the middle of its box before it turns and moves (keepOut)
    const tg = e.targets[0];
    let tx, ty, hor = false; // hor: no enemy ship left, it is fighting the horror nearest to it (HORROR_STAND)
    const disarmed = !armedShip(e) || this.routedTeams[e.team] === 1; // routed sides run too
    if (tg && !disarmed) { tx = tg.x; ty = tg.y; }
    else if (this.foeFight[e.team] || (this.foeArmed[e.team].length && !(this.hN > 0 && e.team !== this.hT))) { tx = this.foeCx[e.team]; ty = this.foeCy[e.team]; }
    else if (this.hN > 0 && e.team !== this.hT) { // only horrors left (or ships of sides that have run): go and fight them
      tx = this.horX; ty = this.horY;
      if (HORROR_STAND.on && !disarmed && !e.closeIn && this.hCnt > 0) { // the nearest one, at its stance's distance (22 Dec 2026; not Charge, Flankers and Raiders)
        const m = e.mv;
        if (fresh || !m[MV_HT]) {
          const hp = this.hPos; let bd = Infinity, bk = 0;
          for (let k = 0, n = 2 * this.hCnt; k < n; k += 2) { const q = (hp[k] - e.x) ** 2 + (hp[k + 1] - e.y) ** 2; if (q < bd) { bd = q; bk = k; } }
          m[MV_HX] = hp[bk]; m[MV_HY] = hp[bk + 1]; m[MV_HT] = this.now + 1;
        }
        tx = m[MV_HX]; ty = m[MV_HY]; hor = true;
      }
    } else { tx = e.x + e.c; ty = e.y + e.s; }
    const dx = tx - e.x, dy = ty - e.y;
    // Stance distances are roughly hull to hull: a giant's guns and its target's hull are a long
    // way from their centres. (No effect on small ships.)
    // A big hollow target (a fortress): the distance to its first real block along the way in,
    // so ships fly into its open lanes and courtyards instead of stopping at its outline.
    // Charging ships measure along the way in to its centre (so they fly down lanes into courtyards);
    // ships holding a distance measure to its nearest real block (owner, 14 Nov 2026: ships "danced in
    // a circle" in front of an Aegis fortress: a few blocks sideways, the line to the centre swapped
    // between a wall ~85 away and an open lane ~165 away, so they kept flipping between flying in and
    // holding, spinning on the spot).
    const d = tg && tg.tiles ? Math.max(1, (e.stance === 'charge' ? this.gapTo(e, tg) : this.nearGap(e, tg)) - Math.max(0, e.radius - 12) * 0.8)
      : Math.max(1, Math.hypot(dx, dy) - (tg ? Math.max(0, tg.radius - 12) * 0.8 : 0) - Math.max(0, e.radius - 12) * 0.8);
    // Still flying in to its distance: the battle hasn't stalled, the fleets just haven't met yet.
    if (!disarmed && d > e.prefRange * 1.1) this.lastClosing = this.now;
    let desired = Math.atan2(dy, dx);
    if (disarmed) desired += Math.PI; // crippled: run away from the enemy fleet
    const pr = e.prefRange;
    let slow = false, hold = false, backX = 0, backY = 0, thread = false, face = null, melee = false;
    let ward = e.stance === 'escort' && e.ward && !e.ward.dead ? e.ward : null;
    let wantK = 1;
    // Escorts break station to attack anything that gets within 250 of their ward.
    if (ward && tg && (tg.x - ward.x) ** 2 + (tg.y - ward.y) ** 2 < 250 * 250) ward = null;
    const dp = DANCE.on && !disarmed && !ward ? this.dancePartner(e) : null;
    if (dp) {
      this.danceSteer(e, dp);
      desired = this._dDes; face = this._dFace; wantK = this._dK;
      if (e.dance < 2 || this._dFar) this.lastClosing = this.now; // still coming together: not a stalled battle
    } else if (ward && !disarmed) {
      // Hold station between the ward and the enemy, engaging whatever comes in range.
      const ex = tg ? tg.x - ward.x : this.foeCx[e.team] - ward.x, ey = tg ? tg.y - ward.y : this.foeCy[e.team] - ward.y;
      // Each escort has its own slot on an arc out in front of the ward, toward the enemy.
      const cap = Math.max(2, Math.round(ward.radius / 6));
      const ang = Math.atan2(ey, ex) + ((e.slot % cap) / (cap - 1) - 0.5) * 2.2;
      const off = ward.radius + 35;
      const sx = ward.x + Math.cos(ang) * off, sy = ward.y + Math.sin(ang) * off;
      const qx = sx - e.x, qy = sy - e.y, qd = Math.hypot(qx, qy);
      desired = qd > 6 ? Math.atan2(qy, qx) : Math.atan2(ey, ex);
      slow = qd < 25;
    } else if (!disarmed && (e.stance === 'flank' || e.stance === 'raid' || ((e.stance === 'charge' || lineMoves(e)) && e.goal && !e.goal.dead))) {
      // Charge ships circle their goal point blank at full speed like flankers, instead of stopping beside it (owner,
      // 22 Nov 2026: "in a totally close-in… scenario ships should be going at full speed all the time unless slowing
      // down turning").
      if (MELEE.on && (MELEE.team < 0 || MELEE.team === e.team)) { desired = this.steerMelee(e, desired, pr); melee = true; wantK = this._mk; }
      else [desired, slow] = this.steerGoal(e, desired, pr);
      thread = this._thread;
      // Flying past or circling its goal, it turns its guns on it and keeps going the way it was (owner, 22 Nov 2026:
      // "ships move past each other broadsiding each other"): the hull faces where most of its firepower bears on the
      // goal (holdFacing), the ship travels along the run or the circle.
      const g = e.goal;
      if (g && !g.dead) {
        const gdx = g.x - e.x, gdy = g.y - e.y, gd = Math.hypot(gdx, gdy) - g.radius * 0.8 - e.radius * 0.5;
        if (gd < e.reach * 0.9) face = this.holdFacing(e, Math.atan2(gdy, gdx));
      }
    } else if ((tg || hor) && !disarmed && e.stance === 'skirmish') {
      // Skirmisher (owner, Nov 2026): the old artillery rule, kiting on purpose. Too close, it turns
      // away and opens the range (its forward guns stop bearing while it runs).
      if (d < pr * 0.7) { desired += Math.PI - e.orbit * 0.4; }
      else if (d < pr * 0.8) { desired += e.orbit * Math.PI * 0.5; slow = true; }
      else if (d < pr * 1.1) { desired += e.orbit * 0.5; slow = true; }
    } else if ((tg || hor) && !disarmed) {
      // Every other stance (owner, Nov 2026: "people assume ships move forward to that range then
      // fight"): close to its distance, then hold there, turned so the most firepower bears on
      // the target, braking to a stop. Pressed hard (under 60% of its distance) it backs off
      // slowly, still facing the enemy, instead of turning and running.
      if (d > pr) { slow = d < pr * 1.15 && e.stance !== 'charge'; thread = e.closeIn && d > pr * 1.5; } // (closeIn, not knife: Front line closing on defences the old way doesn't thread)
      else {
        desired = this.holdFacing(e, desired);
        hold = true;
        // Drift slowly sideways round the target (each ship its own way), so the line keeps moving.
        backX = -dy * e.orbit * HOLD_DRIFT; backY = dx * e.orbit * HOLD_DRIFT;
        if (d < pr * 0.6 && e.stance !== 'charge') { backX -= dx; backY -= dy; }
      }
    }
    // Its own side's defences in the way: fly round them (a planned route through gaps it fits).
    // A ship holding its distance does the same while its own defences block its shots (it moves until it has a clear line).
    if (this.hasFixed && NAV.on && !disarmed && !ward) {
      const g = e.knife && e.goal && !e.goal.dead ? e.goal : null;
      const h = this.navHeading(e, g ? g.x : tx, g ? g.y : ty, hold);
      if (h !== null) { desired = h; if (hold) { hold = false; slow = true; backX = 0; backY = 0; } }
    } else e.navOn = false;
    // Spacing (owner, Nov 2026: the front was too crowded to see the shots): every ship steers
    // away from ships crowding it, friend or foe, but only sideways or forwards, never back, so
    // it still goes where its stance wants and the lines spread out instead of piling up.
    if (fresh) { this.spacing(e); if (thread && (e.id + this.now) % THREAD_EVERY === 0) this.threadGap(e, desired); }
    let sx = e.sepX, sy = e.sepY;
    // A flanker or raider on its way in steers through the gap it found instead of being pushed round by the crowd.
    if (thread) desired += e.thrA; else e.thrA = 0;
    if (face !== null) thread = true; // strafing: the crowd slides it, it doesn't turn it (as for holding ships)
    if (thread && (sx || sy)) { // ...and only sideways or forwards, never back against the way it's going
      const fx = Math.cos(desired), fy = Math.sin(desired), dot = sx * fx + sy * fy;
      if (dot < 0) { sx -= dot * fx; sy -= dot * fy; }
    }
    // A ship holding its distance only slides out of the crowd (below), it doesn't turn: holdFacing
    // picks the gun-bearing heading needing the least turn, so each bend from the crowd became its
    // next heading and it spun on the spot (owner, 14 Nov 2026, in front of an Aegis fortress).
    if ((sx || sy) && !hold && face === null) { // close-in ships on their way in turn round others too (strafing ones only slide)
      const fx = Math.cos(desired), fy = Math.sin(desired), dot = sx * fx + sy * fy;
      if (dot < 0) { sx -= dot * fx; sy -= dot * fy; }
      desired = Math.atan2(fy + sy * SPACING_TURN, fx + sx * SPACING_TURN);
    }
    const mv = e.mv;
    if (melee) {
      // Wide arcs: its course turns no tighter than a circle it can be seen flying (never tighter than the hull can turn).
      const R = MELEE_ARC + MELEE_ARC_R * e.radius, w = (e.maxSpeed / R) * DT;
      let hd = this.now - mv[MV_HDT] > 3 ? (e.vx * e.vx + e.vy * e.vy > 1 ? Math.atan2(e.vy, e.vx) : e.a) : mv[MV_HD];
      const dh = wrapAngle(desired - hd);
      hd += dh > w ? w : dh < -w ? -w : dh;
      mv[MV_HD] = hd; mv[MV_HDT] = this.now; desired = hd;
      // Guns on its goal while it flies by, but never at the cost of its speed: turned that way, can its thrusters still
      // carry it along its course? (Sideways and backwards are as fast as the thrusters facing that way make them.)
      if (face !== null) {
        const rel = desired - face, cf = Math.cos(rel), sf = Math.sin(rel);
        const kf = cf >= 0 ? 1 : mv[MV_BACK] / (-cf * e.maxSpeed + 1e-9), kl = (sf >= 0 ? mv[MV_DOWN] : mv[MV_UP]) / (Math.abs(sf) * e.maxSpeed + 1e-9);
        if ((kf < kl ? kf : kl) < FACE_KEEP) face = null;
      }
    }
    const da = wrapAngle((face !== null ? face : desired) - e.a), top = da > 0 ? mv[MV_TP] : mv[MV_TN];
    const acc = da > 0 ? mv[MV_AP] : mv[MV_AN];
    if (acc > 0) {
      // Swing (17 Dec 2026, see MOVE in blocks.js): the hull's spin (e.va) builds up to its turn rate and comes off it again at a
      // steady rate (set in refit, slower for slow turners), braking in time to stop on the heading it wants, so a slow turner
      // swings round instead of flicking about.
      const ad = da < 0 ? -da : da;
      let w = Math.sqrt(2 * acc * ad); if (w > top) w = top; if (da < 0) w = -w;
      const dv = acc * DT, dw = w - e.va;
      let va = e.va + (dw > dv ? dv : dw < -dv ? -dv : dw), st = va * DT;
      if (va * da > 0 && (st < 0 ? -st : st) >= ad) { st = da; va = 0; } // there this tick: stop on it
      e.va = va; e.a = wrapAngle(e.a + st);
    } else { const mt = top * DT; e.a = wrapAngle(e.a + (da > mt ? mt : da < -mt ? -mt : da)); }
    e.c = Math.cos(e.a); e.s = Math.sin(e.a);
    // Travelling one way while facing another (strafing past its goal): thrust along the way it's going.
    const tc = face !== null ? Math.cos(desired) : e.c, ts = face !== null ? Math.sin(desired) : e.s;
    {
      const want = hold ? 0 : (slow && !disarmed ? e.maxSpeed * 0.55 : e.maxSpeed) * wantK;
      // Manoeuvring jets slide it sideways out of a crowd as well as turning it.
      const lat = e.maxSpeed * SPACING_SLIDE;
      // Holding ground: stop, or back away slowly (30% speed) without turning from the enemy.
      let bx = 0, by = 0;
      if (backX || backY) { const bl = Math.hypot(backX, backY) || 1, bs = e.maxSpeed * 0.3; bx = (backX / bl) * bs; by = (backY / bl) * bs; }
      // 3.0 thruster placement (9 Dec 2026): the velocity it wants, in the ship's own frame (along the nose, and sideways), held to
      // what its thrusters can do each way, and reached at each direction's own rate (slowing down at least at the dampers' rate).
      const gx = tc * want + bx + sx * lat, gy = ts * want + by + sy * lat, c = e.c, s = e.s;
      let uf = gx * c + gy * s, ul = gy * c - gx * s;
      uf = uf > e.maxSpeed ? e.maxSpeed : uf < -mv[MV_BACK] ? -mv[MV_BACK] : uf;
      ul = ul > mv[MV_DOWN] ? mv[MV_DOWN] : ul < -mv[MV_UP] ? -mv[MV_UP] : ul;
      let vf = e.vx * c + e.vy * s, vl = e.vy * c - e.vx * s;
      const kStop = mv[MV_KSTOP];
      let kf = uf > vf ? mv[MV_KF] : mv[MV_KB];
      if ((vf > 0 && uf < vf) || (vf < 0 && uf > vf)) kf = kf > kStop ? kf : kStop;
      let kl = ul > vl ? mv[MV_KD] : mv[MV_KU];
      if ((vl > 0 && ul < vl) || (vl < 0 && ul > vl)) kl = kl > kStop ? kl : kStop;
      vf += (uf - vf) * kf; vl += (ul - vl) * kl;
      e.vx = vf * c - vl * s; e.vy = vf * s + vl * c;
    }
    this.collide(e);
    e.x += e.vx * DT; e.y += e.vy * DT;
    if (this._walls.length) this.keepOut(e, wx, wy);
  }


  /**
   * A side's map of its own and its allies' defences (owner, 23 Nov 2026: "defences generate no fly zones but only
   * for allies"): squares of C blocks over the defences plus NAV_MARGIN, `occ` 1 where a live defence block is,
   * `d2` = twice the distance in squares to the nearest such square (chamfer). Built when first wanted, rebuilt at most
   * every NAV_REBUILD ticks after a defence loses blocks. Enemy defences aren't in it: ships attack those.
   */
  navGrid(team) {
    let G = this.navG[team];
    if (G && (!this.navDirty[team] || this.now - G.t < NAV_REBUILD)) return G.empty ? null : G;
    this.navDirty[team] = 0;
    const defs = [];
    for (const f of this.ents) if (f.fixed && f.kind === SHIP && !f.dead && f.alive > 0 && this.fr[(team << 4) | f.team]) defs.push(f);
    if (!defs.length) { this.navG[team] = { empty: true, t: this.now }; return null; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of defs) { x0 = Math.min(x0, f.x - f.radius); y0 = Math.min(y0, f.y - f.radius); x1 = Math.max(x1, f.x + f.radius); y1 = Math.max(y1, f.y + f.radius); }
    x0 -= NAV_MARGIN; y0 -= NAV_MARGIN; x1 += NAV_MARGIN; y1 += NAV_MARGIN;
    const C = Math.max(4, Math.ceil(Math.sqrt(((x1 - x0) * (y1 - y0)) / NAV_CELLS)));
    const W = Math.ceil((x1 - x0) / C), H = Math.ceil((y1 - y0) / C), N = W * H;
    // 26 Dec 2026: `recent` is the NAV_FIELDS distance maps the rules keep, `fields` those plus more with the same answers
    // (see navField); the squares are drawn into a second buffer, so a rebuild that changes nothing costs nothing after.
    const fresh = !G || G.empty || G.N !== N;
    if (fresh) G = { N, occ: new Uint8Array(N), d2: new Uint16Array(N), spare: null, d2o: null, moved: false, fields: new Map(), recent: new Map(), pool: [], gen: 0 };
    // distance maps are kept: defences only lose blocks, so their routes still work (just not always the shortest)
    const occ = fresh ? G.occ : (G.spare ||= new Uint8Array(N));
    if (!fresh) occ.fill(0);
    for (const f of defs) {
      const w = f.w, h = f.h, c = f.c, s = f.s, types = f.types, hp = f.hp;
      for (let j = 0; j < h; j++) {
        const ly = j + 0.5 - h / 2;
        for (let i = 0; i < w; i++) {
          const k = j * w + i;
          if (!types[k] || hp[k] <= 0) continue;
          const lx = i + 0.5 - w / 2;
          const cx = ((f.x + lx * c - ly * s - x0) / C) | 0, cy = ((f.y + lx * s + ly * c - y0) / C) | 0;
          if (cx >= 0 && cy >= 0 && cx < W && cy < H) occ[cy * W + cx] = 1;
        }
      }
    }
    if (!fresh) {
      let same = G.x0 === x0 && G.y0 === y0 && G.C === C && G.W === W && G.H === H;
      if (same) { const o = G.occ; for (let k = 0; k < N; k++) if (o[k] !== occ[k]) { same = false; break; } }
      if (same) { G.t = this.now; this.navG[team] = G; return G; } // blocks were lost but no square came free: the same map
      this.navTurn(G); // while the old map is still here
      G.moved = !(G.x0 === x0 && G.y0 === y0 && G.C === C && G.W === W && G.H === H);
      G.spare = G.occ; G.occ = occ; G.gen++;
      (G.d2o ||= new Uint16Array(N)).set(G.d2);
    }
    Object.assign(G, { empty: false, t: this.now, x0, y0, C, W, H });
    // Distance to the nearest defence square: 2 per straight step, 3 per diagonal one.
    const d2 = G.d2;
    for (let k = 0; k < N; k++) d2[k] = occ[k] ? 0 : 65000;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x; let v = d2[k];
      if (!v) continue;
      if (x > 0) v = Math.min(v, d2[k - 1] + 2);
      if (y > 0) { v = Math.min(v, d2[k - W] + 2); if (x > 0) v = Math.min(v, d2[k - W - 1] + 3); if (x < W - 1) v = Math.min(v, d2[k - W + 1] + 3); }
      d2[k] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const k = y * W + x; let v = d2[k];
      if (!v) continue;
      if (x < W - 1) v = Math.min(v, d2[k + 1] + 2);
      if (y < H - 1) { v = Math.min(v, d2[k + W] + 2); if (x < W - 1) v = Math.min(v, d2[k + W + 1] + 3); if (x > 0) v = Math.min(v, d2[k + W - 1] + 3); }
      d2[k] = v;
    }
    if (!fresh) this.navMend(G);
    this.navG[team] = G;
    return G;
  }

  /** Whether a ship needing `need` (d2 units) of room can fly straight from square (ax, ay) to (bx, by). Squares within
   *  `esc` of (ex, ey) only need as much room as (ex, ey) has, so a ship already against a wall can get away from it
   *  (but not cut a corner). */
  navLine(G, ax, ay, bx, by, need, ex, ey, esc) {
    const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1, W = G.W;
    const low = ex >= 0 && ey >= 0 && ex < W && ey < G.H ? Math.min(need, G.d2[ey * W + ex]) : need; // near it: no tighter than where it is
    for (let k = 0; k <= n; k++) {
      const x = (ax + ((bx - ax) * k) / n) | 0, y = (ay + ((by - ay) * k) / n) | 0;
      if (x < 0 || y < 0 || x >= W || y >= G.H) continue;
      const c = y * W + x, v = G.d2[c];
      if (G.occ[c] || (v < need && (v < low || Math.abs(x - ex) > esc || Math.abs(y - ey) > esc))) return false;
    }
    return true;
  }

  /**
   * Distance (2 a straight step, 3 a diagonal one) to the squares round goal square (gx, gy), through squares with at
   * least `need` room: a Dijkstra search shared by every ship of that size going there, grown only as far as the
   * ships asking need (`navReach`) and carried on when one further away asks. Kept per map (up to NAV_FIELDS, oldest
   * dropped); the goal is rounded to NAV_GOAL squares.
   */
  navField(G, gx, gy, need, sector = -1) {
    const bx = ((gx / NAV_GOAL) | 0) * NAV_GOAL, by = ((gy / NAV_GOAL) | 0) * NAV_GOAL; // the goal's NAV_GOAL × NAV_GOAL square
    gx = Math.min(G.W - 1, bx + (NAV_GOAL >> 1)); gy = Math.min(G.H - 1, by + (NAV_GOAL >> 1));
    const key = sector >= 0 ? -(sector * 64 + Math.min(63, need)) - 1 : (gy * G.W + gx) * 64 + Math.min(63, need);
    // 26 Dec 2026 (owner: "battles are taking a long time to compute"; a real 5,492-ship battle among 30 giant defences):
    // its ships wanted 244 distance maps in the first 30 s and over 500 every 5 s once the fighting began, and each one
    // dropped was worked out again from nothing (4,483 times in 5 s: half the battle's compute). The rules are unchanged:
    // the NAV_FIELDS last used are kept as they are (`recent`, in the same order as ever) and any other is a new map.
    // But a map worked out on the defences' map as it is now (`gen`) has the same answers as a new one, so those are
    // kept as well (`fields`, as many as NAV_KEEP_BYTES holds) and handed out in a new one's place. `vcur` is how far the
    // new one would have grown by now: navTurn puts the kept one exactly there before the defences' map changes under
    // it, and navMend carries the others over to the changed map. Every answer is the one the old code gave.
    const R = G.recent;
    let F = G.fields.get(key);
    if (R.has(key)) { R.delete(key); R.set(key, 1); G.fields.delete(key); G.fields.set(key, F); return F; } // most recently used last
    if (R.size >= NAV_FIELDS) R.delete(R.keys().next().value);
    R.set(key, 1);
    if (F && F.gen === G.gen) { G.fields.delete(key); G.fields.set(key, F); F.vcur = 0; return F; }
    if (F) G.fields.delete(key);
    else {
      let maps = 0;
      for (const g of this.navG) if (g && !g.empty) maps++;
      if (G.fields.size >= Math.max(NAV_FIELDS, Math.min(NAV_KEEP, (NAV_KEEP_BYTES / (2 * G.N * Math.max(1, maps))) | 0))) { const k = G.fields.keys().next().value; F = G.fields.get(k); G.fields.delete(k); }
      else F = G.pool.pop() || { d: new Uint16Array(G.N), inf: 0xffff, b: [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)], bn: new Int32Array(4), left: 0, cur: 0, need: 0, gx: 0, gy: 0, sector: -1, sr: 0, gen: 0, vcur: 0 };
    }
    F.need = need; F.gx = gx; F.gy = gy; F.sector = sector; F.gen = G.gen; F.vcur = 0;
    this.navSeed(G, F);
    G.fields.set(key, F);
    return F;
  }

  /** A distance map's start: nothing reached but the squares round its goal. */
  navSeed(G, F) {
    const gx = F.gx, gy = F.gy, need = F.need, sector = F.sector;
    F.d.fill(F.inf); F.bn.fill(0); F.left = 0; F.cur = 0; F.sr = 0;
    const W = G.W, H = G.H, occ = G.occ, d2 = G.d2, d = F.d;
    // Seeds: a goal outside the map is the stretch of its edge facing that way (NAV_SECTORS of them round the middle);
    // a goal on the map, the open squares round it (wider until some are found).
    if (sector >= 0) {
      const cx = W / 2, cy = H / 2;
      for (let k = 0; k < 2 * (W + H); k++) {
        const x = k < W ? k : k < W + H ? W - 1 : k < 2 * W + H ? 2 * W + H - 1 - k : 0;
        const y = k < W ? 0 : k < W + H ? k - W : k < 2 * W + H ? H - 1 : 2 * (W + H) - 1 - k;
        const sc = Math.floor(((Math.atan2(y + 0.5 - cy, x + 0.5 - cx) + Math.PI) / TWO_PI) * NAV_SECTORS) % NAV_SECTORS;
        const c = y * W + x;
        if (sc === sector && !occ[c] && d2[c] >= need && d[c] !== 0) { d[c] = 0; this.navPush(F, c, 0); }
      }
    }
    for (let r = NAV_GOAL >> 1; r <= 4 * NAV_GOAL && !F.left; r *= 2) {
      F.sr = r; // how far out it had to look (navMend)
      for (let y = Math.max(0, gy - r); y <= Math.min(H - 1, gy + r); y++) for (let x = Math.max(0, gx - r); x <= Math.min(W - 1, gx + r); x++) {
        const c = y * W + x;
        if (!occ[c] && d2[c] >= need && d[c] !== 0) { d[c] = 0; this.navPush(F, c, 0); }
      }
    }
  }

  /** A distance map whose distances have outgrown 16 bits (a very long way round) carries on in 32. */
  navWiden(F) {
    const d = F.d, w = new Uint32Array(d.length);
    for (let k = 0; k < d.length; k++) w[k] = d[k] === 0xffff ? NAV_INF : d[k];
    F.d = w; F.inf = NAV_INF;
  }

  /**
   * The defences' map is about to change (navGrid; G still holds the old one). Each of the NAV_FIELDS distance maps the
   * rules keep is put exactly where the old code's would be: grown to the end if a ship in a square nothing can reach
   * asked (navReach answers that without growing it), worked out again to `vcur` if it was handed out in a new one's
   * place and had grown further than that. From here on it grows on the new map, as ever. The others wait for navMend.
   */
  navTurn(G) {
    for (const [key, F] of G.fields) {
      if (!G.recent.has(key)) { if (F.gen !== G.gen) { G.fields.delete(key); if (G.pool.length < NAV_FIELDS) G.pool.push(F); } continue; }
      const V = F.vcur;
      if (V === NAV_INF) { if (F.left > 0) this.navGrow(G, F, NAV_INF); }
      else if (F.left > 0 ? F.cur !== V : V <= F.cur) { this.navSeed(G, F); this.navGrow(G, F, V - 1); }
    }
  }

  /**
   * The defences' map has changed (G.spare, G.d2o: the old one). The distance maps the rules don't keep would each be
   * made new on the changed map the next time a ship asked; instead they are carried over to it here. Defences only
   * lose blocks, so squares only open: each newly open square takes its distance from the squares round it and passes
   * any shorter way on (the same distances a new map gives, for the work of the squares that changed). A map whose own
   * starting squares might change is dropped, and all of them if anything closed or the map itself moved.
   */
  navMend(G) {
    const N = G.N, W = G.W, H = G.H, occ = G.occ, d2 = G.d2, occ0 = G.spare, d20 = G.d2o;
    let open = !G.moved;
    const ch = [];
    for (let k = 0; k < N && open; k++) {
      if (occ[k] === occ0[k] && d2[k] === d20[k]) continue;
      if (occ[k] > occ0[k] || d2[k] < d20[k]) open = false; else ch.push(k);
    }
    const byNeed = new Map();
    for (const [key, F] of G.fields) {
      if (G.recent.has(key)) continue;
      let ok = open;
      if (ok) {
        const need = F.need;
        let D = byNeed.get(need);
        if (!D) { D = ch.filter((k) => !occ[k] && d2[k] >= need && (occ0[k] || d20[k] < need)); byNeed.set(need, D); }
        const sr = F.sr, gx = F.gx, gy = F.gy, edge = F.sector >= 0;
        for (let i = 0; i < D.length && ok; i++) {
          const c = D[i], x = c % W, y = (c - x) / W;
          if ((Math.abs(x - gx) <= sr && Math.abs(y - gy) <= sr) || (edge && (x === 0 || y === 0 || x === W - 1 || y === H - 1))) ok = false;
        }
        if (ok && D.length) this.navOpen(G, F, D);
      }
      if (ok) F.gen = G.gen;
      else { G.fields.delete(key); if (G.pool.length < NAV_FIELDS) G.pool.push(F); }
    }
  }

  /** navMend for one distance map: squares D have opened. Distances already final (below F.cur) are put right here;
   *  anything from F.cur on goes into the map's own queue, to be reached when a ship asks that far. */
  navOpen(G, F, D) {
    const W = G.W, H = G.H, occ = G.occ, d2 = G.d2, need = F.need, cur = F.cur, inf = F.inf, d = F.d;
    const heap = this._navHeap || (this._navHeap = []); // distance × 2^20 + square, smallest first
    heap.length = 0;
    const push = (v) => { let i = heap.length; heap.push(v); while (i > 0) { const p = (i - 1) >> 1; if (heap[p] <= v) break; heap[i] = heap[p]; i = p; } heap[i] = v; };
    const pop = () => {
      const top = heap[0], v = heap.pop(), n = heap.length;
      if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1] < heap[c]) c++; if (heap[c] >= v) break; heap[i] = heap[c]; i = c; } heap[i] = v; }
      return top;
    };
    for (let i = 0; i < D.length; i++) {
      const c = D[i], x = c % W, y = (c - x) / W;
      let best = d[c];
      for (let n = 0; n < 8; n++) {
        const ox = NAV_DX[n], oy = NAV_DY[n], nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const v = d[ny * W + nx];
        if (v === inf || v > cur) continue; // only distances that are final
        const nf = v + (ox && oy ? 3 : 2);
        if (nf < best) best = nf;
      }
      if (best < d[c]) { d[c] = best; if (best < cur) push(best * 1048576 + c); else this.navPush(F, c, best); }
    }
    while (heap.length) {
      const v = pop(), c = v % 1048576, tf = (v - c) / 1048576;
      if (d[c] !== tf) continue;
      const x = c % W, y = (c - x) / W;
      for (let n = 0; n < 8; n++) {
        const ox = NAV_DX[n], oy = NAV_DY[n], nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nc = ny * W + nx;
        if (occ[nc] || d2[nc] < need) continue;
        const nf = tf + (ox && oy ? 3 : 2);
        if (nf < d[nc]) { d[nc] = nf; if (nf < cur) push(nf * 1048576 + nc); else this.navPush(F, nc, nf); }
      }
    }
  }

  /** Dial's bucket queue: steps cost 2 or 3, so four buckets by distance (mod 4) hold the whole frontier. */
  navPush(F, c, f) {
    const k = f & 3;
    let a = F.b[k];
    if (F.bn[k] === a.length) { const z = new Int32Array(a.length * 2); z.set(a); a = F.b[k] = z; }
    a[F.bn[k]++] = c; F.left++;
  }

  /** Square c's distance in field F, growing the field until it is final; NAV_INF: no way there. */
  navReach(G, F, c) {
    let v = F.d[c];
    if (v === F.inf) {
      // A square no ship of this size fits in is never reached: the old code grew the whole map to find that out (26 Dec
      // 2026: 300 times every 5 s in a real battle, ships against their own fortress's walls). navTurn does it if it matters.
      if (G.occ[c] || G.d2[c] < F.need) { F.vcur = NAV_INF; return NAV_INF; }
      if (F.left > 0) { this.navGrow(G, F, 0, c); v = F.d[c]; }
      if (v === F.inf) { F.vcur = NAV_INF; return NAV_INF; }
    } else if (F.left > 0 && F.cur <= v) this.navGrow(G, F, 0, c);
    if (v >= F.vcur) F.vcur = v + 1;
    return v;
  }

  /** Grow field F until square c's distance is final, or (c < 0) every square up to distance `level` is; or nothing is left to reach. */
  navGrow(G, F, level, c = -1) {
    const W = G.W, H = G.H, occ = G.occ, d2 = G.d2, need = F.need, bn = F.bn;
    let d = F.d;
    while (F.left > 0 && F.cur <= (c < 0 ? level : d[c] === F.inf ? NAV_INF : d[c])) {
      const k = F.cur & 3;
      if (!bn[k]) { F.cur++; continue; }
      const top = F.b[k][--bn[k]]; F.left--;
      const tf = F.cur;
      if (d[top] !== tf) continue; // a stale entry
      if (tf >= 0xfff0 && F.inf === 0xffff) { this.navWiden(F); d = F.d; }
      const x = top % W, y = (top - x) / W;
      for (let n = 0; n < 8; n++) {
        const ox = NAV_DX[n], oy = NAV_DY[n], nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nc = ny * W + nx;
        if (occ[nc] || d2[nc] < need) continue;
        const nf = tf + (ox && oy ? 3 : 2);
        if (nf < d[nc]) { d[nc] = nf; this.navPush(F, nc, nf); }
      }
    }
  }

  /**
   * Heading for a ship whose own side's defences stand between it and (px, py): down the distance map to that place,
   * toward the furthest square along the way it can see. null when the way is clear, so it steers as usual.
   */
  navHeading(e, px, py, thin = false) {
    const G = this.navGrid(e.team);
    if (!G) { e.navOn = false; return null; }
    const C = G.C, sx = (e.x - G.x0) / C, sy = (e.y - G.y0) / C;
    if (sx < 0 || sy < 0 || sx >= G.W || sy >= G.H) { e.navOn = false; return null; }
    const hw = Math.min(e.bhw, e.bhh), n0 = Math.ceil(2 * ((hw + 1.5) / C + 0.5)), need = n0 <= 6 ? n0 : (n0 + 3) & ~3; // fewer sizes, so more ships share a field
    const isx = sx | 0, isy = sy | 0, W = G.W;
    const gx = Math.max(0, Math.min(W - 1, ((px - G.x0) / C) | 0)), gy = Math.max(0, Math.min(G.H - 1, ((py - G.y0) / C) | 0));
    if ((e.id + this.now) % NAV_CHECK === 0) e.navOn = !this.navLine(G, sx, sy, (px - G.x0) / C, (py - G.y0) / C, thin ? 1 : need, isx, isy, 1); // holding: only a shot has to get through
    if (!e.navOn) return null;
    if (this.now - e.navT >= 5) { // pick the square to steer for every half second
      e.navT = this.now;
      const ux = (px - G.x0) / C, uy = (py - G.y0) / C, out = ux < 0 || uy < 0 || ux >= W || uy >= G.H;
      const sector = out ? Math.floor(((Math.atan2(uy - G.H / 2, ux - W / 2) + Math.PI) / TWO_PI) * NAV_SECTORS) % NAV_SECTORS : -1;
      const FF = this.navField(G, gx, gy, need, sector), esc = Math.ceil(need / 2) + 2;
      let c = isy * W + isx;
      if (this.navReach(G, FF, c) === 0xffffffff) { // against a wall: the best square close by
        let best = -1, bf = 0xffffffff;
        for (let y = Math.max(0, isy - esc); y <= Math.min(G.H - 1, isy + esc); y++) for (let x = Math.max(0, isx - esc); x <= Math.min(W - 1, isx + esc); x++) {
          const k = y * W + x; if (G.occ[k] || G.d2[k] < need) continue;
          const v = this.navReach(G, FF, k); if (v < bf) { bf = v; best = k; }
        }
        if (best < 0) { e.navOn = false; return null; } // nowhere to go from here: steer as usual
        c = best;
      }
      // Walk downhill; keep the furthest square still in sight.
      const F = FF.d; // (after the reaches: a map that outgrows 16 bits changes its array)
      let far = c;
      for (let step = 0; step < 24 && F[c] > 0; step++) {
        const x = c % W, y = (c - x) / W;
        let nb = -1, nf = F[c];
        for (let k = 0; k < 8; k++) {
          const nx = x + NAV_DX[k], ny = y + NAV_DY[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= G.H) continue;
          const v = F[ny * W + nx]; if (v < nf) { nf = v; nb = ny * W + nx; }
        }
        if (nb < 0) break;
        c = nb;
        if (!this.navLine(G, sx, sy, (c % W) + 0.5, ((c / W) | 0) + 0.5, need, isx, isy, esc)) break;
        far = c;
      }
      if (F[far] === 0) { e.navOn = false; return null; } // there: steer as usual
      e.navWx = G.x0 + ((far % W) + 0.5) * C; e.navWy = G.y0 + (((far / W) | 0) + 0.5) * C;
    }
    return Math.atan2(e.navWy - e.y, e.navWx - e.x);
  }

  /**
   * Heading for a ship holding its distance: the target sits in the direction (of 64 round the
   * ship) where the most firepower bears (`e.face`, from refit), choosing among the best ones
   * (within 90% of the most) the one needing the least turn. Nose guns: face it; broadside guns:
   * side on. No gun bears anywhere: face it. `to` is the direction to the target.
   */
  holdFacing(e, to) {
    if (!(e.faceMax > 0)) return to;
    const f = e.faceIn, lim = e.faceInMax * 0.9;
    let best = to, bt = Infinity;
    for (let k = 0; k < ARC_BINS; k++) {
      if (f[k] < lim) continue;
      const h = to - binAngle(k), t = Math.abs(wrapAngle(h - e.a));
      if (t < bt) { bt = t; best = h; }
    }
    return best;
  }

  /**
   * Everything (ships and wrecks) whose circle comes within NEAR_MARGIN of e's, from one grid query;
   * kept in e.nbr until the next refresh. A superset of what spacing and collide need until then.
   */
  refreshNear(e) {
    // The grid walked right here, each entity looked at once by its mark in the grid (not a callback into a list and a
    // mark written on every entity): the same neighbours in the same order (14 Dec 2026, compute).
    const R = e.radius + NEAR_MARGIN, ex = e.x, ey = e.y, g = this.grid, ents = g.ents;
    const out = e.nbr || (e.nbr = []);
    let m = 0;
    if (ents) {
      const q = ++g.qid, n = g.n, start = g.start, count = g.count, items = g.items, mark = g.mark;
      const x0 = g.cx(ex - R), x1 = g.cx(ex + R), y0 = g.cx(ey - R), y1 = g.cx(ey + R);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const c = y * n + x, s = start[c], cnt = count[c];
          for (let k = 0; k < cnt; k++) {
            const i = items[s + k];
            if (mark[i] === q) continue;
            mark[i] = q;
            const o = ents[i];
            if (o === e || o.dead || o.retired) continue;
            const rr = R + o.radius;
            if ((o.x - ex) ** 2 + (o.y - ey) ** 2 < rr * rr) out[m++] = o;
          }
        }
    }
    out.length = m;
    // Wrecks made last tick aren't in the grid yet (it was built before they broke off).
    for (const o of this.newChunks) {
      if (o.t0 !== this.now - 1 || o.dead) continue;
      const rr = R + o.radius;
      if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 < rr * rr) out.push(o);
    }
    e.nbrT = this.now; e.nbrX = e.x; e.nbrY = e.y;
  }

  /**
   * A flanker or raider on its way in: of the headings within THREAD_TRIES × THREAD_STEP either side of where it wants
   * to go, the one whose path over the next THREAD_LOOK seconds is clearest of hulls (friend, foe or big wreck; its own
   * goal doesn't count), preferring small turns and the gap it already picked. Stored in e.thrA as an offset, looked
   * at again every THREAD_EVERY ticks with its own grid query out to that distance.
   */
  threadGap(e, desired) {
    const L = Math.max(40, e.maxSpeed * THREAD_LOOK), hw = e.bhh + 2, ob = this._ob, near = this._near;
    const g = e.goal || (e.stance === 'charge' || e.stance === 'brawl' ? e.targets[0] : null); // what it's going for doesn't count as in the way
    // Looks further than its neighbour list reaches: its own grid query, out to L ahead.
    const R = L + e.radius;
    near.length = 0;
    this.grid.queryBox(e.x - R, e.y - R, e.x + R, e.y + R, this._collect);
    let n = 0;
    for (const o of near) {
      if (o === g || o.dead || (o.kind === CHUNK && o.radius < 3)) continue;
      const px = o.x - e.x, py = o.y - e.y, rad = o.radius * 0.75 + hw;
      if (px * px + py * py > (L + rad) * (L + rad)) continue;
      ob[n++] = px; ob[n++] = py; ob[n++] = rad;
      if (n >= ob.length) break;
    }
    if (!n) { e.thrA = 0; near.length = 0; return; }
    let best = 0, bc = Infinity;
    for (let k = -THREAD_TRIES; k <= THREAD_TRIES; k++) {
      const off = k * THREAD_STEP, dx = Math.cos(desired + off), dy = Math.sin(desired + off);
      let cost = Math.abs(off) * 0.8 + Math.abs(off - e.thrA) * 0.4;
      for (let m = 0; m < n; m += 3) {
        const px = ob[m], py = ob[m + 1], rad = ob[m + 2], t = px * dx + py * dy;
        if (t < -rad * 0.5 || t > L + rad) continue;
        const lat = Math.abs(px * dy - py * dx);
        if (lat >= rad) continue;
        cost += (1.5 - (t > 0 ? Math.min(1, t / L) : 0)) * (1 - lat / rad);
      }
      if (cost < bc) { bc = cost; best = off; }
    }
    e.thrA = best;
    // Ships in the way make room, friend AND foe (owner, 22 Nov 2026: "enemy ships can cooperate with each other to make
    // the battle look good"): each ship on the chosen path (not another close-in ship, not a defence, not what it's going
    // for) is asked to slide sideways off it (picked up in its next spacing), so lines open a lane and it flies through.
    const dx = Math.cos(desired + best), dy = Math.sin(desired + best);
    for (const o of near) {
      if (o.kind !== SHIP || o.dead || o.closeIn || (o.knife && !e.closeIn) || o.fixed || o === g) continue; // (Front line on a pass makes way for close-in ships, not for other Front line)
      const px = o.x - e.x, py = o.y - e.y, t = px * dx + py * dy;
      if (t < 0 || t > L) continue;
      const cr = px * dy - py * dx, rad = o.radius * 0.75 + hw + 6, lat = Math.abs(cr);
      if (lat >= rad) continue;
      const k = (1 - lat / rad) * (1 - 0.5 * t / L) * (cr >= 0 ? 1 : -1);
      o.wayX += dy * k; o.wayY -= dx * k;
    }
    near.length = 0;
  }

  /**
   * Push away from ships whose hulls are within SPACING_GAP of this one's (any side), weighted
   * so the lighter ship gives way more. Stored in sepX/sepY (length up to ~1), refreshed every
   * SPACING_EVERY ticks. Ships only, not debris (ships plough through wrecks).
   */
  spacing(e) {
    // Every ship keeps clear of every other, friend AND foe (owner, 22 Nov 2026: "the congestion is the real enemy…
    // there is no space to see their weapons fire or miss or cool manoeuvres"). Close-in ships used to ignore enemies
    // and nobody moved away from an enemy close-in ship, so an all-close-in battle had no spacing between sides at all.
    // What a ship is going for (its goal, or a charging ship's target) it keeps only SPACING_GOAL of the gap from.
    // It looks SPACING_LOOK ahead: two ships closing on each other start moving apart before they touch.
    const near = e.nbr, er = e.radius * 0.7;
    const skip = e.goal || (e.stance === 'charge' ? e.targets[0] : null);
    let sx = 0, sy = 0;
    for (const o of near) {
      if (o === e || o.kind !== SHIP || o.dead) continue;
      const gap = o === skip ? SPACING_GAP * SPACING_GOAL : SPACING_GAP;
      if (o.tiles) { // a big hollow hull: keep clear of its real blocks, not a circle round it
        const reach = er + gap, t = this.nearTile(o, e.x, e.y, reach);
        if (t < 0) continue;
        const dx = e.x - this._ntx, dy = e.y - this._nty, dc = Math.hypot(dx, dy) || 0.01;
        const push = (1 - dc / reach) * (2 * o.mass) / (o.mass + e.mass);
        sx += (dx / dc) * push; sy += (dy / dc) * push;
        continue;
      }
      let dx = e.x - o.x, dy = e.y - o.y;
      const want = er + o.radius * 0.7 + gap;
      // Where the two will be closest within SPACING_LOOK, if closer than now (blended with now).
      const rvx = e.vx - o.vx, rvy = e.vy - o.vy, rv2 = rvx * rvx + rvy * rvy;
      if (rv2 > 1e-6) {
        const t = -(dx * rvx + dy * rvy) / rv2;
        if (t > 0) { const tt = t < SPACING_LOOK ? t : SPACING_LOOK, fx = dx + rvx * tt, fy = dy + rvy * tt; dx = fx * 0.6 + dx * 0.4; dy = fy * 0.6 + dy * 0.4; }
      }
      const dc = Math.hypot(dx, dy) || 0.01;
      if (dc >= want) continue;
      const push = (1 - dc / want) * (2 * o.mass) / (o.mass + e.mass);
      sx += (dx / dc) * push; sy += (dy / dc) * push;
    }
    if (e.wayX || e.wayY) { sx += e.wayX * 1.5; sy += e.wayY * 1.5; e.wayX = 0; e.wayY = 0; } // making room for a close-in ship (threadGap)
    const l = Math.hypot(sx, sy);
    if (l > 1) { sx /= l; sy /= l; }
    e.sepX = sx; e.sepY = sy;
  }

  /**
   * The melee (see MELEE): where a close-in ship wants to go this tick. Sets this._thread (look for a way through the
   * ships ahead). e.runPhase is where it is on its way:
   *   flank  0 not decided, 1 out to the enemy's wing, 2 round behind their back row, 3 on its goal (circling)
   *   raid   0 run in, 1 on through and out the far side, 2 run in from behind, 3 back through and out the near side
   *   charge 0 run in / on its tail, 1 out past it (passes on ships that aren't dogfighting)
   */
  /** The middle of e's column (see LANE_W), as a distance along the line from the middle of the battle at its start. */
  laneOf(e, rx, ry) {
    const L = (e.x - this.mid0[0]) * rx + (e.y - this.mid0[1]) * ry, off = (e.team & 1) * 0.5;
    return (Math.round(L / LANE_W - off) + off) * LANE_W;
  }

  /**
   * On its way in, not yet at the enemy's front (see LANE_W): close up into its column and keep station ahead of the main
   * body until it goes in (this._mk: the share of its speed it wants). Null when it has a fight on its hands already
   * (an enemy within CHARGE_NEAR, or a Charge ship's dogfight).
   */
  laneIn(e, g) {
    const t = e.team, ux = this.fUx[t], uy = this.fUy[t];
    if (g && e.stance === 'charge' && g.closeIn && (g.x - e.x) ** 2 + (g.y - e.y) ** 2 < DOG_REACH * DOG_REACH) return null;
    let near = Infinity;
    for (const o of e.targets) { const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2; if (d < near) near = d; }
    const close = near < CHARGE_NEAR * CHARGE_NEAR;
    if (!this.meleeGo[t] && !close) {
      const ahead = e.x * ux + e.y * uy - this.bodyFront[t], k = this.bodyV[t] / (e.maxSpeed + 1e-9) + (CHARGE_LEAD - ahead) / 100;
      this._mk = k < 0.15 ? 0.15 : k > 1 ? 1 : k;
    } else if (close) return null;
    const rx = -uy, ry = ux, L = (e.x - this.mid0[0]) * rx + (e.y - this.mid0[1]) * ry;
    let k = (this.laneOf(e, rx, ry) - L) / LANE_PULL;
    k = (k > 1 ? 1 : k < -1 ? -1 : k) * 0.9;
    return Math.atan2(uy + ry * k, ux + rx * k);
  }

  steerMelee(e, desired, pr) {
    this._mk = 1;
    const t = e.team, ux = this.fUx[t], uy = this.fUy[t], fx = this.foeCx[t], fy = this.foeCy[t];
    const px = e.x - fx, py = e.y - fy, dep = px * ux + py * uy, lat = py * ux - px * uy; // how deep into the enemy formation, how far along it
    const sd = this.fDep[t], sl = this.fLat[t];
    this._thread = true;
    e.runT += DT;
    if (!e.closeIn) { // Front line (and short-ranged Artillery): long passes right through the enemy (see LINE_PASS)
      const g = e.goal, dx = g.x - e.x, dy = g.y - e.y, dc = Math.hypot(dx, dy) || 1;
      if (e.runPhase === 0) {
        const side = g.radius * 0.7 + e.radius + pr * LINE_PASS;
        const passed = dc < side * 1.5 + 20 && dx * e.vx + dy * e.vy < 0;
        if (passed || e.runT > 30) { e.runPhase = 1; e.runA = Math.atan2(e.vy, e.vx); e.runT = 0; }
        return Math.atan2(g.y + (dx / dc) * side * e.orbit - e.y, g.x - (dy / dc) * side * e.orbit - e.x);
      }
      if (e.runT * (e.maxSpeed + 1) > LINE_OUT + (e.id % 5) * 50) { e.runPhase = 0; e.runT = 0; e.orbit = -e.orbit; e.goal = null; this.pickGoal(e); }
      return e.runA;
    }
    if (e.stance === 'flank') {
      if (e.runPhase === 0) { // round the wing, or straight through? The outer ones go round, by the side they're on.
        e.runT = 0;
        if (Math.abs(lat) > FLANK_ROUND * sl && sl > 60 && dep < -sd) { e.runPhase = 1; e.orbit = lat > 0 ? 1 : -1; }
        else e.runPhase = 3;
      }
      if (e.runPhase < 3) {
        const side = e.orbit, wing = FLANK_WING * sl + FLANK_WIDE + e.radius, back = sd * 1.3 + 80;
        // 1: out to a point off the wing, level with their front; 2: on to one behind their back row, then in.
        const wd = e.runPhase === 1 ? -sd : back, wl = side * (e.runPhase === 1 ? wing : wing * 0.8);
        const dd = wd - dep, dl = wl - lat;
        if (e.runPhase === 1 && (dep > -sd - 40 || dd * dd + dl * dl < 70 * 70)) { e.runPhase = 2; e.runT = 0; }
        else if (e.runPhase === 2 && (dep > back - 50 || e.runT > 60)) { e.runPhase = 3; e.runT = 0; e.goal = null; this.pickGoal(e); }
        if (e.runPhase < 3) return Math.atan2(dd * uy + dl * ux, dd * ux - dl * uy);
      }
      const g = e.goal;
      if (!e.runA && dep < -(sd * 1.2 + 60)) { const h = this.laneIn(e, null); if (h !== null) return h; } // going through: in with the spearheads
      e.runA = 1; // (a flanker's runA: it has reached the enemy)
      if (!g || g.dead) return desired;
      const dx = g.x - e.x, dy = g.y - e.y, dc = Math.hypot(dx, dy) || 1, to = Math.atan2(dy, dx);
      const d = (g.tiles ? this.gapTo(e, g) : dc - g.radius * 0.8) - e.radius * 0.5;
      // It circles wide enough for the arc it flies (a tight circle would have it spiralling in and out).
      const want = Math.max(pr, (MELEE_ARC + MELEE_ARC_R * e.radius) * 0.9);
      if (d > want * 1.8) return to;
      this._thread = false;
      const k = Math.max(-1, Math.min(1, (d - want) / want));
      return to + e.orbit * (Math.PI / 2 - 0.9 * k);
    }
    const g = e.goal;
    if (e.runPhase === 0 && dep < -(sd * 1.2 + 60)) { const h = this.laneIn(e, g); if (h !== null) return h; }
    if (!g || g.dead) return desired;
    const dx = g.x - e.x, dy = g.y - e.y, dc = Math.hypot(dx, dy) || 1, to = Math.atan2(dy, dx);
    if (e.stance === 'raid') {
      const dir = e.runPhase >= 2 ? -1 : 1; // out through their formation, or back through it
      if ((e.runPhase & 1) === 0) { // run in, aiming beside the target so the pass skims its hull
        const side = g.radius * 0.7 + e.radius + pr * 0.5;
        const ax = g.x - (dy / dc) * side * e.orbit, ay = g.y + (dx / dc) * side * e.orbit;
        const passed = dc < g.radius + e.radius + pr * 1.5 + 20 && dx * e.vx + dy * e.vy < 0;
        if (passed || e.runT > 30) { e.runPhase |= 1; e.runA = Math.atan2(e.vy + dir * uy * e.maxSpeed, e.vx + dir * ux * e.maxSpeed); e.runT = 0; }
        return Math.atan2(ay - e.y, ax - e.x);
      }
      // On through and out the far side of the whole formation (not just past the target), then round for the next run.
      const lim = Math.max(8, Math.min(30, (2 * RAID_FAR * sd + 2 * RAID_CLEAR) / (e.maxSpeed + 1)));
      if (dir * dep > RAID_FAR * sd + RAID_CLEAR || e.runT > lim) {
        e.runPhase = (e.runPhase + 1) & 3; e.runT = 0; e.orbit = -e.orbit; e.goal = null;
        this.pickGoal(e);
        return e.runA;
      }
      return e.runA;
    }
    // Charge. A dogfight: get on its tail (a point behind it, the way it's flying), flat out.
    const gs = Math.hypot(g.vx, g.vy);
    if (g.closeIn && !g.fixed && gs > 0.3 * g.maxSpeed) {
      const back = g.radius + e.radius + DOG_TAIL;
      e.runPhase = 0;
      if (dc < back * 0.6) return to + e.orbit * 0.9; // right on top of it: swing out
      return Math.atan2(g.y - (g.vy / gs) * back - e.y, g.x - (g.vx / gs) * back - e.x);
    }
    // Anything else: point-blank strafing passes (CHARGE_SIDE off the hull, CHARGE_OUT out the far side, then the next one).
    if (e.runPhase === 0) {
      const side = g.radius * 0.7 + e.radius + CHARGE_SIDE;
      const ax = g.x - (dy / dc) * side * e.orbit, ay = g.y + (dx / dc) * side * e.orbit;
      const passed = dc < g.radius + e.radius + pr * 1.5 + 20 && dx * e.vx + dy * e.vy < 0;
      if (passed || e.runT > 30) { e.runPhase = 1; e.runA = Math.atan2(e.vy, e.vx); e.runT = 0; }
      return Math.atan2(ay - e.y, ax - e.x);
    }
    if (dc > g.radius + CHARGE_OUT + e.radius * 2 || e.runT > RAID_OUT_T) {
      e.runPhase = 0; e.runT = 0; e.orbit = -e.orbit; e.goal = null;
      this.pickGoal(e);
      return e.runA;
    }
    return e.runA;
  }

  /**
   * Flankers and raiders steer by their goal ship. Returns [heading, slow].
   *   flank: fly straight at it, ignoring the ships in between, then circle it close in at full
   *          speed (its guns fire at whatever is in range on the way).
   *   raid:  run in at full speed aiming to skim past its side, carry on out the far side, turn
   *          and come back for another pass, at a new target.
   */
  steerGoal(e, desired, pr) {
    const g = e.goal;
    this._thread = true; // on its way somewhere: look for the way through (threadGap)
    if (!g || g.dead) return [desired, false];
    const dx = g.x - e.x, dy = g.y - e.y, dc = Math.hypot(dx, dy) || 1;
    const to = Math.atan2(dy, dx), d = (g.tiles ? this.gapTo(e, g) : dc - g.radius * 0.8) - e.radius * 0.5;
    // Charge ships make point-blank strafing passes (CHARGE_SIDE off the hull, CHARGE_OUT out the far side) instead of
    // circling on top of their goal (owner, 22 Nov 2026: congestion).
    if (e.stance === 'flank') {
      if (d > pr * 1.6) return [to, false];
      this._thread = false; // circling its goal
      // Circle it: tangent, bent in or out to hold the distance.
      const k = Math.max(-1, Math.min(1, (d - pr) / pr));
      return [to + e.orbit * (Math.PI / 2 - 0.9 * k), false];
    }
    // Raider. 0: run in, aiming beside the target so the pass skims its hull.
    e.runT += DT;
    if (e.runPhase === 0) {
      const side = g.radius * 0.7 + e.radius + (e.stance === 'charge' ? CHARGE_SIDE : pr * 0.5);
      const ax = g.x - (dy / dc) * side * e.orbit, ay = g.y + (dx / dc) * side * e.orbit;
      const passed = dc < g.radius + e.radius + pr * 1.5 && dx * e.vx + dy * e.vy < 0;
      if (passed || e.runT > 40) { e.runPhase = 1; e.runA = e.a; e.runT = 0; }
      return [Math.atan2(ay - e.y, ax - e.x), false];
    }
    // 1: carry on out the far side; then turn back for a new pass (maybe at a new target).
    // Out through the far side of the formation, not just past the target (owner, 22 Nov 2026).
    const OUT = e.stance === 'charge' ? CHARGE_OUT : RAID_OUT;
    if (dc > g.radius + OUT + e.radius * 2 || e.runT > RAID_OUT_T) {
      e.runPhase = 0; e.runT = 0; e.orbit = -e.orbit; e.goal = null;
      this.pickGoal(e);
      return [to, false];
    }
    return [e.runA, false];
  }

  /**
   * Ships don't fly through each other or through debris: each ship's hull rectangle is pushed
   * out of any other ship's or wreck's rectangle it overlaps (either team), using a
   * separating-axis test on the 4 box axes. The lighter one gets shoved more; a wreck is shoved
   * here too, since debris has no move() of its own. Rectangles, not exact blocks: cheap and it
   * stops the visible overlap. Boxes shrink to the blocks still there (`setBox`), so nothing
   * bumps into the empty space where half a ship used to be. A piece that breaks off still
   * overlapping its ship's box passes through that ship only until the two have drifted clear,
   * then collides with it like any other wreck. Debris doesn't collide with other debris
   * (pieces of one break-up start overlapping).
   */
  collide(e) {
    if (!e.nbr || (e.x - e.nbrX) ** 2 + (e.y - e.nbrY) ** 2 > NEAR_MOVE * NEAR_MOVE) this.refreshNear(e); // thrown (or put) far from where its list was made
    const R = e.radius, near = e.nbr;
    const ehw = e.bhw, ehh = e.bhh;
    const ex = e.x + e.bcx * e.c - e.bcy * e.s, ey = e.y + e.bcx * e.s + e.bcy * e.c;
    const walls = this._walls, wall = HULLS.wall && !e.tiles && !e.fixed;
    walls.length = 0;
    for (let n = 0; n < near.length; n++) {
      const o = near[n];
      if (o === e || o.dead || o.retired) continue;
      const own = o.kind === CHUNK && o.parent === e.id; // broke off this ship: ignore until clear of it
      const dx = o.x + o.bcx * o.c - o.bcy * o.s - ex, dy = o.y + o.bcx * o.s + o.bcy * o.c - ey;
      if (dx * dx + dy * dy > (R + o.radius) ** 2) { if (own) o.parent = -1; continue; }
      if (wall && o.tiles && o.kind === SHIP) walls.push(o); // a fortress or a giant close by: move() keeps e out of its walls (keepOut)
      // Separating axes: e's forward and side, then o's. Keep the one with the least overlap.
      let best = Infinity, bx = 0, by = 0;
      for (let k = 0; k < 4; k++) {
        const ux = k === 0 ? e.c : k === 1 ? -e.s : k === 2 ? o.c : -o.s;
        const uy = k === 0 ? e.s : k === 1 ? e.c : k === 2 ? o.s : o.c;
        const re = ehw * Math.abs(e.c * ux + e.s * uy) + ehh * Math.abs(-e.s * ux + e.c * uy);
        const ro = o.bhw * Math.abs(o.c * ux + o.s * uy) + o.bhh * Math.abs(-o.s * ux + o.c * uy);
        const dist = dx * ux + dy * uy, pen = re + ro - Math.abs(dist);
        if (pen <= 0) { best = 0; break; }
        if (pen < best) { best = pen; bx = dist > 0 ? -ux : ux; by = dist > 0 ? -uy : uy; }
      }
      // A big hollow hull (a fortress with courtyards and lanes) collides by the squares that
      // really hold blocks, not its outline box: ships can fly into the open space inside it.
      let embedded = false;
      if (!own && best > 0 && (e.tiles || o.tiles)) {
        best = this.tileOverlap(e, o, ex, ey);
        bx = this._tbx; by = this._tby; embedded = this._tin;
      }
      if (own) {
        if (best <= 0) { o.parent = -1; continue; }
        // Still over the ship it broke off from (owner: debris sitting on its own ship looks
        // gross): push the piece out along the shortest way, without knocking the ship. It
        // drifts clear at up to OWN_CLEAR_SPEED faster than the ship, and is still let through
        // the hull meanwhile, so it never jams against it.
        // Deeper inside a big hull, faster out.
        const ux = -bx, uy = -by, rel = (o.vx - e.vx) * ux + (o.vy - e.vy) * uy, want = OWN_CLEAR_SPEED + best * 0.5;
        if (rel < want) { const dv = Math.min(want - rel, 1.5); o.vx += ux * dv; o.vy += uy * dv; }
        const sh = Math.min(best, 4) * 0.15;
        o.x += ux * sh; o.y += uy * sh;
        if (!o.shoved) { o.shoved = true; this.shoved.push(o); }
        continue;
      }
      if (best <= 0) continue;
      // The lighter one gets shoved more; a defence (fixed) never moves, so the other takes it all.
      const pen = Math.min(best, embedded ? 12 : 4), share = e.fixed ? 0 : o.fixed ? 1 : o.mass / (o.mass + e.mass); // inside solid hull: out faster
      const push = pen * share;
      e.x += bx * push * 0.5; e.y += by * push * 0.5; // positional correction
      if (e.knife && o.kind === SHIP && (e.closeIn || e.goal !== null)) { // (Front line only while it's on a pass)
        // Close-in ships slide along a ship they touched, keeping their speed past it, instead of bouncing off.
        // (Wrecks they plough through like everyone else: sliding along wrecks too was tried and left them slower,
        // 89% → 77% of top speed for Charge ships in an all-close-in battle.)
        const vn = e.vx * bx + e.vy * by;
        if (vn < 0) {
          const sp = Math.hypot(e.vx, e.vy);
          let tx = e.vx - vn * bx, ty = e.vy - vn * by, tl = Math.hypot(tx, ty);
          if (tl < 0.2 * sp) { tx = -by * e.orbit; ty = bx * e.orbit; tl = 1; } // head on: go round its own way
          e.vx = (tx / tl) * sp; e.vy = (ty / tl) * sp;
        }
        e.vx += bx * push * 0.5; e.vy += by * push * 0.5;
      } else { e.vx += bx * push * 2; e.vy += by * push * 2; } // and a nudge so they steer apart
      if (o.kind === CHUNK) {
        const op = pen - push; // the wreck takes the rest, the other way
        o.x -= bx * op * 0.5; o.y -= by * op * 0.5;
        o.vx -= bx * op * 2; o.vy -= by * op * 2;
        if (!o.shoved) { o.shoved = true; this.shoved.push(o); }
      }
    }
  }

  /** Is world point (x, y) on a square of big hull o that holds blocks? */
  onBlocks(o, x, y) {
    const dx = x - o.x, dy = y - o.y;
    const tx = Math.floor((dx * o.c + dy * o.s + o.w / 2) / TILE), ty = Math.floor((-dx * o.s + dy * o.c + o.h / 2) / TILE);
    return tx >= 0 && ty >= 0 && tx < o.tw && ty < o.th && o.tiles[ty * o.tw + tx] === 1;
  }

  /**
   * Walls are solid (owner, 22 Dec 2026, Battle of Xanisra Major b15464: "a ship moved through walls to get inside the aegis"): 50
   * flankers crowded into the angle between two arms of an Aegis pushed each other harder than the wall pushed back (a wall gives at
   * most 2 blocks a tick, every neighbour adds its own shove), a ship's middle went into the wall, and from there "the short way out"
   * (tileOverlap) was the far side: 28 ships ended up in the closed-in spaces inside the fortress. Now a ship's middle (of its box of
   * live blocks) never goes onto a square of a fortress's or a giant's hull that holds blocks: the step that would put it there (or
   * right across one) is cut down to the part along one of the hull's own two directions that stays clear, so it slides along the
   * wall, and the speed into the wall is lost. The step counts its turn too (a shot-up ship's box is off its middle and swings as
   * it turns). A ship already in a wall when its step began (a giant sailed onto it, or it lost the blocks on its far side) is left
   * to tileOverlap's short way out. (px, py): where the middle of its box was before this tick's turn and step; this._walls: the
   * big hulls near it (collide).
   */
  keepOut(e, px, py) {
    for (const B of this._walls) {
      const mx = e.x + e.bcx * e.c - e.bcy * e.s - px, my = e.y + e.bcx * e.s + e.bcy * e.c - py;
      if (!this.wallOn(B, px, py, mx, my) || this.onBlocks(B, px, py)) continue;
      const c = B.c, s = B.s, lx = mx * c + my * s, ly = -mx * s + my * c; // the step in the hull's frame
      const ax = lx * c, ay = lx * s, bx = -ly * s, by = ly * c;
      const okA = lx !== 0 && !this.wallOn(B, px, py, ax, ay), okB = ly !== 0 && !this.wallOn(B, px, py, bx, by);
      const keepA = okA && (!okB || Math.abs(lx) >= Math.abs(ly)), keepB = okB && !keepA;
      e.x += (keepA ? ax : keepB ? bx : 0) - mx; e.y += (keepA ? ay : keepB ? by : 0) - my;
      let vl = e.vx * c + e.vy * s, vt = -e.vx * s + e.vy * c;
      if (!keepA && vl * lx > 0) vl = 0;
      if (!keepB && vt * ly > 0) vt = 0;
      e.vx = vl * c - vt * s; e.vy = vl * s + vt * c;
    }
  }

  /**
   * Does the step (mx, my) from (px, py) end on, or cross, a square of big hull o that holds blocks (looked at every 2 blocks), or
   * slip cornerwise between two such squares (a wall shot down to a chain of squares touching at their corners is still a wall)?
   */
  wallOn(o, px, py, mx, my) {
    const n = Math.max(1, Math.ceil(Math.hypot(mx, my) / 2)), tw = o.tw, th = o.th, T = o.tiles;
    const dx = px - o.x, dy = py - o.y, sx = (mx * o.c + my * o.s) / n, sy = (-mx * o.s + my * o.c) / n;
    let gx = dx * o.c + dy * o.s + o.w / 2, gy = -dx * o.s + dy * o.c + o.h / 2;
    let tx0 = Math.floor(gx / TILE), ty0 = Math.floor(gy / TILE);
    for (let k = 1; k <= n; k++) {
      gx += sx; gy += sy;
      const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
      if (tx === tx0 && ty === ty0) continue;
      const inX = tx >= 0 && tx < tw, inY = ty >= 0 && ty < th, inX0 = tx0 >= 0 && tx0 < tw, inY0 = ty0 >= 0 && ty0 < th;
      if (inX && inY && T[ty * tw + tx] === 1) return true;
      if (tx !== tx0 && ty !== ty0 && inX && inY0 && T[ty0 * tw + tx] === 1 && inX0 && inY && T[ty * tw + tx0] === 1) return true;
      tx0 = tx; ty0 = ty;
    }
    return false;
  }

  /**
   * Distance from e to the first square of big target tg that holds a block, along the straight
   * line from e to tg's centre (walked square by square over tg's tile map). Cached for 5 ticks.
   * If the line meets no block (shouldn't happen: the hub is at the centre), the centre distance.
   */
  gapTo(e, tg) {
    if (e.gapTo === tg.id && this.now - e.gapT < 5) return e.gap;
    const dx = e.x - tg.x, dy = e.y - tg.y, full = Math.hypot(dx, dy);
    let gap = full;
    // e's position in tg's grid, in tile units; walk toward the centre.
    const gx = (dx * tg.c + dy * tg.s + tg.w / 2) / TILE, gy = (-dx * tg.s + dy * tg.c + tg.h / 2) / TILE;
    const ex = tg.w / 2 / TILE, ey = tg.h / 2 / TILE, ddx = ex - gx, ddy = ey - gy;
    // clip the start to the grid
    let t0 = 0;
    if (ddx !== 0) { const a = (0 - gx) / ddx, b = (tg.tw - gx) / ddx; t0 = Math.max(t0, Math.min(a, b)); }
    if (ddy !== 0) { const a = (0 - gy) / ddy, b = (tg.th - gy) / ddy; t0 = Math.max(t0, Math.min(a, b)); }
    if (t0 < 1) {
      let ix = Math.floor(gx + ddx * t0), iy = Math.floor(gy + ddy * t0);
      const stx = ddx > 0 ? 1 : -1, sty = ddy > 0 ? 1 : -1;
      const tdx = ddx !== 0 ? Math.abs(1 / ddx) : Infinity, tdy = ddy !== 0 ? Math.abs(1 / ddy) : Infinity;
      const sx0 = gx + ddx * t0, sy0 = gy + ddy * t0;
      let tmx = ddx > 0 ? (ix + 1 - sx0) / ddx + t0 : ddx < 0 ? (ix - sx0) / ddx + t0 : Infinity;
      let tmy = ddy > 0 ? (iy + 1 - sy0) / ddy + t0 : ddy < 0 ? (iy - sy0) / ddy + t0 : Infinity;
      let t = t0;
      for (let guard = tg.tw + tg.th + 2; guard > 0 && t <= 1; guard--) {
        if (ix >= 0 && iy >= 0 && ix < tg.tw && iy < tg.th && tg.tiles[iy * tg.tw + ix]) { gap = full * t; break; }
        if (tmx < tmy) { t = tmx; ix += stx; tmx += tdx; } else { t = tmy; iy += sty; tmy += tdy; }
      }
    }
    e.gapTo = tg.id; e.gapT = this.now; e.gap = gap;
    return gap;
  }

  /**
   * Distance from e's centre to the nearest square of big hull tg that holds a block. Uses a
   * distance map over tg's tiles (two-pass chamfer, rebuilt at most once a second after it loses
   * blocks); outside tg's grid, the distance to the grid edge is added. Smooth as e moves, unlike
   * gapTo, so it's what ships holding a distance use.
   */
  nearGap(e, tg) {
    if (tg.tdirty && this.now - tg.tdistT >= 10) this.buildTileDist(tg);
    const dx = e.x - tg.x, dy = e.y - tg.y;
    const gx = dx * tg.c + dy * tg.s + tg.w / 2, gy = -dx * tg.s + dy * tg.c + tg.h / 2;
    const ox = gx < 0 ? -gx : gx > tg.w ? gx - tg.w : 0, oy = gy < 0 ? -gy : gy > tg.h ? gy - tg.h : 0;
    const ix = Math.min(tg.tw - 1, Math.max(0, (gx / TILE) | 0)), iy = Math.min(tg.th - 1, Math.max(0, (gy / TILE) | 0));
    return Math.hypot(ox, oy) + tg.tdist[iy * tg.tw + ix] * TILE;
  }

  /**
   * Big hull e: which of its tiles a creature's body (HORROR.r + HORROR_SKIN off every block) can reach from outside the grid, flying
   * only over tiles with that much room (21 Dec 2026, creatureFree). 1 = reachable. Kept in this.fitMaps (no new entity field: the
   * entity literal is at its limit), rebuilt with the hull's distance map.
   */
  fitMap(e) {
    if (!e.tdist || (e.tdirty && this.now - e.tdistT >= 10)) this.buildTileDist(e);
    let f = this.fitMaps.get(e);
    if (f && f.t === e.tdistT) return f.ok;
    const tw = e.tw, th = e.th, n = tw * th, D = e.tdist, need = (HORROR.r + HORROR_SKIN + TILE / 2) / TILE;
    if (!f) this.fitMaps.set(e, f = { ok: new Uint8Array(n), q: new Int32Array(n), t: 0 });
    const ok = f.ok, Q = f.q;
    ok.fill(0);
    let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) {
      const x = i % tw, y = (i / tw) | 0;
      if (D[i] >= need && (x === 0 || y === 0 || x === tw - 1 || y === th - 1)) { ok[i] = 1; Q[qt++] = i; }
    }
    while (qh < qt) {
      const i = Q[qh++], x = i % tw, y = (i / tw) | 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, ny = y + oy;
        if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
        const j = ny * tw + nx;
        if (ok[j] || D[j] < need) continue;
        ok[j] = 1; Q[qt++] = j;
      }
    }
    f.t = e.tdistT;
    return ok;
  }

  /** Is world point (x, y) inside big hull e's grid somewhere a creature can't fly out from (fitMap, nor from a tile beside it)? Outside the grid: false. */
  shutIn(e, x, y) {
    const dx = x - e.x, dy = y - e.y, gx = dx * e.c + dy * e.s + e.w / 2, gy = -dx * e.s + dy * e.c + e.h / 2;
    const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
    if (tx < 0 || ty < 0 || tx >= e.tw || ty >= e.th) return false;
    const ok = this.fitMap(e), tw = e.tw;
    // A reachable tile next to it will do: a body kept HORROR.r + skin off the outside of the hull can sit on a tile whose centre is closer.
    for (let y = Math.max(0, ty - 1); y <= Math.min(e.th - 1, ty + 1); y++) for (let x = Math.max(0, tx - 1); x <= Math.min(tw - 1, tx + 1); x++) if (ok[y * tw + x]) return false;
    return true;
  }

  /** The reachable tile (fitMap) of big hull e nearest world point (x, y): its centre in _fsx, _fsy (just outside the grid if none). */
  freeSpot(e, x, y) {
    const ok = this.fitMap(e), tw = e.tw, th = e.th, dx = x - e.x, dy = y - e.y;
    const gx = dx * e.c + dy * e.s + e.w / 2, gy = -dx * e.s + dy * e.c + e.h / 2;
    let best = -1, bd = Infinity;
    for (let i = 0, n = tw * th; i < n; i++) {
      if (!ok[i]) continue;
      const d = ((i % tw) * TILE + TILE / 2 - gx) ** 2 + (((i / tw) | 0) * TILE + TILE / 2 - gy) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    let lx, ly;
    if (best >= 0) { lx = (best % tw) * TILE + TILE / 2 - e.w / 2; ly = ((best / tw) | 0) * TILE + TILE / 2 - e.h / 2; }
    else { // nowhere inside: straight out past the nearest edge
      const m = Math.min(gx, e.w - gx, gy, e.h - gy), pad = HORROR.r + HORROR_SKIN + 2;
      lx = gx - e.w / 2; ly = gy - e.h / 2;
      if (m === gx) lx = -e.w / 2 - pad; else if (m === e.w - gx) lx = e.w / 2 + pad; else if (m === gy) ly = -e.h / 2 - pad; else ly = e.h / 2 + pad;
    }
    this._fsx = e.x + lx * e.c - ly * e.s; this._fsy = e.y + lx * e.s + ly * e.c;
  }

  /**
   * A creature (any horror) shut in a big hull for CREATURE_SHUT s (owner, 21 Dec 2026, Ixinar replay: an Aurora horror shoved into a
   * sealed room of an Aegis stayed there): it tears back through at the nearest open spot it can fly out from, with its arrival flash.
   * Checked once a second each. True if it moved.
   */
  creatureFree(i) {
    const Fi = this.Fi, x = Fi.x[i], y = Fi.y[i];
    let o = null;
    this.grid.queryBox(x, y, x, y, (e) => { if (!o && e.tiles && !e.dead && this.shutIn(e, x, y)) o = e; });
    if (!o) { Fi.tr[i] = 0; return false; }
    if (++Fi.tr[i] < CREATURE_SHUT) return false;
    Fi.tr[i] = 0;
    this.freeSpot(o, x, y);
    this.fighterPoint(i, this.now); // where it was (the viewer shows the jump at one tick)
    Fi.x[i] = this._fsx; Fi.y[i] = this._fsy;
    this.fighterPoint(i, this.now);
    const h = Fi.hor[i];
    this.recExplosion(this._fsx, this._fsy, h === 2 ? 17 : h === 3 ? 21 : h === 4 ? 22 : 15);
    return true;
  }

  /**
   * A creature (any horror) carried along by a flying wreck for CREATURE_CARRY.s s (owner, 25 Dec 2026, World Forge: he was beaten, but
   * the last two horrors were pushed off the map in the hollows of big Aegis pieces, faster than any ship, so the battle ran to the time
   * limit and Leigh was "beaten off"): it tears back through just behind the wreck, out of its way, with its arrival flash. Checked
   * once a second each. True if it moved.
   */
  creatureDrop(i) {
    const Fi = this.Fi, h = Fi.hor[i], K = CREATURE_CARRY, own = (h === 4 ? WITCH : h === 3 ? DRAGON : h === 2 ? ANGEL : HORROR).speed;
    if (!K.on) return false;
    const x = Fi.x[i], y = Fi.y[i], R = HORROR.r + HORROR_SKIN + 4, vx = Fi.vx[i], vy = Fi.vy[i];
    let o = null;
    if (vx * vx + vy * vy > (own * K.k) ** 2) this.grid.queryBox(x - R, y - R, x + R, y + R, (e) => {
      if (e.kind !== CHUNK || e.dead || e.vx * e.vx + e.vy * e.vy <= own * own || (o && o.alive >= e.alive)) return;
      const dx = x - e.x, dy = y - e.y;
      if (Math.abs(dx * e.c + dy * e.s - e.bcx) < e.bhw + R && Math.abs(-dx * e.s + dy * e.c - e.bcy) < e.bhh + R) o = e;
    });
    if (!o) { Fi.cr[i] = 0; return false; }
    if (++Fi.cr[i] < K.s) return false;
    Fi.cr[i] = 0;
    // Straight back along the wreck's path from where it is, to the first open spot past the wreck's whole outline.
    const v = Math.hypot(o.vx, o.vy), ux = -o.vx / v, uy = -o.vy / v, cx = o.x + o.bcx * o.c - o.bcy * o.s, cy = o.y + o.bcx * o.s + o.bcy * o.c;
    let d = Math.max(0, Math.hypot(o.bhw, o.bhh) + R - ((x - cx) * ux + (y - cy) * uy));
    for (let k = 0; k < 40 && this.solidAt(x + ux * d, y + uy * d, R); k++) d += 2 * R;
    this.fighterPoint(i, this.now); // where it was (the viewer shows the jump at one tick)
    Fi.x[i] = x + ux * d; Fi.y[i] = y + uy * d; Fi.vx[i] = ux * own; Fi.vy[i] = uy * own;
    this.fighterPoint(i, this.now);
    this.recExplosion(Fi.x[i], Fi.y[i], h === 2 ? 17 : h === 3 ? 21 : h === 4 ? 22 : 15);
    return true;
  }

  /** Distance (in tiles) from every tile of big hull e to the nearest one holding a block. */
  buildTileDist(e) {
    const tw = e.tw, th = e.th, T = e.tiles, n = tw * th, R2 = Math.SQRT2;
    if (!e.tdist || e.tdist.length !== n) e.tdist = new Float32Array(n);
    const D = e.tdist;
    for (let i = 0; i < n; i++) D[i] = T[i] ? 0 : 1e9;
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const i = y * tw + x; let v = D[i];
      if (x > 0 && D[i - 1] + 1 < v) v = D[i - 1] + 1;
      if (y > 0) {
        const u = i - tw;
        if (D[u] + 1 < v) v = D[u] + 1;
        if (x > 0 && D[u - 1] + R2 < v) v = D[u - 1] + R2;
        if (x < tw - 1 && D[u + 1] + R2 < v) v = D[u + 1] + R2;
      }
      D[i] = v;
    }
    for (let y = th - 1; y >= 0; y--) for (let x = tw - 1; x >= 0; x--) {
      const i = y * tw + x; let v = D[i];
      if (x < tw - 1 && D[i + 1] + 1 < v) v = D[i + 1] + 1;
      if (y < th - 1) {
        const u = i + tw;
        if (D[u] + 1 < v) v = D[u] + 1;
        if (x < tw - 1 && D[u + 1] + R2 < v) v = D[u + 1] + R2;
        if (x > 0 && D[u - 1] + R2 < v) v = D[u - 1] + R2;
      }
      D[i] = v;
    }
    // The way out of the grid (14 Dec 2026, fighterDetour): steps over open squares from each open square to the grid's edge (diagonal
    // only where both squares beside it are open, so it never squeezes between two corners). Closed-in squares stay at 1e9.
    if (!e.xdist || e.xdist.length !== n) { e.xdist = new Float32Array(n); e.xq = new Int32Array(n); }
    const X = e.xdist, Q = e.xq;
    let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) {
      const x = i % tw, y = (i / tw) | 0;
      if (!T[i] && (x === 0 || y === 0 || x === tw - 1 || y === th - 1)) { X[i] = 0; Q[qt++] = i; } else X[i] = 1e9;
    }
    while (qh < qt) {
      const i = Q[qh++], x = i % tw, y = (i / tw) | 0, v = X[i];
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
        const j = ny * tw + nx;
        if (T[j] || X[j] < 1e9) continue;
        if (ox && oy && (T[y * tw + nx] || T[ny * tw + x])) continue;
        X[j] = v + (ox && oy ? R2 : 1); Q[qt++] = j;
      }
    }
    // And the other way round (1 Dec 2026): distance from every tile holding blocks to the nearest open one
    // (outside the grid counts as open), so a ship that ends up inside solid hull knows the short way out.
    if (!e.odist || e.odist.length !== n) e.odist = new Float32Array(n);
    const O = e.odist;
    // (22 Dec 2026, HULLS.wall: a closed-in space inside the hull is no way out. A ship squeezed into a wall beside one was pushed on
    // into it, "through walls to get inside the aegis".)
    const shut = HULLS.wall;
    for (let i = 0; i < n; i++) O[i] = T[i] || (shut && X[i] >= 1e9) ? 1e9 : 0;
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const i = y * tw + x; let v = O[i];
      if (!v) continue;
      v = Math.min(v, x > 0 ? O[i - 1] + 1 : 1, y > 0 ? O[i - tw] + 1 : 1);
      if (y > 0) { if (x > 0 && O[i - tw - 1] + R2 < v) v = O[i - tw - 1] + R2; if (x < tw - 1 && O[i - tw + 1] + R2 < v) v = O[i - tw + 1] + R2; }
      O[i] = v;
    }
    for (let y = th - 1; y >= 0; y--) for (let x = tw - 1; x >= 0; x--) {
      const i = y * tw + x; let v = O[i];
      if (!v) continue;
      v = Math.min(v, x < tw - 1 ? O[i + 1] + 1 : 1, y < th - 1 ? O[i + tw] + 1 : 1);
      if (y < th - 1) { if (x < tw - 1 && O[i + tw + 1] + R2 < v) v = O[i + tw + 1] + R2; if (x > 0 && O[i + tw - 1] + R2 < v) v = O[i + tw - 1] + R2; }
      O[i] = v;
    }
    e.tdirty = false; e.tdistT = this.now;
  }

  /** Nearest square of big hull o that holds a block, within `reach` of (x, y): sets _ntx/_nty (world), returns its index or -1. */
  nearTile(o, x, y, reach) {
    const dx = x - o.x, dy = y - o.y;
    const gx = dx * o.c + dy * o.s + o.w / 2, gy = -dx * o.s + dy * o.c + o.h / 2;
    const tx0 = Math.max(0, Math.floor((gx - reach) / TILE)), tx1 = Math.min(o.tw - 1, Math.floor((gx + reach) / TILE));
    const ty0 = Math.max(0, Math.floor((gy - reach) / TILE)), ty1 = Math.min(o.th - 1, Math.floor((gy + reach) / TILE));
    let best = -1, bd = reach * reach;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const i = ty * o.tw + tx;
      if (!o.tiles[i]) continue;
      const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2, d2 = (cx - gx) ** 2 + (cy - gy) ** 2;
      if (d2 < bd) { bd = d2; best = i; }
    }
    if (best >= 0) {
      const lx = (best % o.tw) * TILE + TILE / 2 - o.w / 2, ly = ((best / o.tw) | 0) * TILE + TILE / 2 - o.h / 2;
      this._ntx = o.x + lx * o.c - ly * o.s; this._nty = o.y + lx * o.s + ly * o.c;
    }
    return best;
  }

  /**
   * Overlap of e's box with o's box where one (or both) is a big hull with a tile map: each
   * TILE × TILE square of the big one that holds a block is a small box, separated from the other
   * one's box by the same 4-axis test as collide(). Returns the deepest overlap (0 = none) and puts
   * the direction pushing e away from o in _tbx/_tby (the sum of every overlapping square's push).
   */
  tileOverlap(e, o, ex, ey) {
    // B owns the tiles (the bigger one if both have them); S is the other, seen as its box.
    const eBig = e.tiles && (!o.tiles || e.w * e.h >= o.w * o.h);
    const B = eBig ? e : o, S = eBig ? o : e;
    const scx = S === e ? ex : o.x + o.bcx * o.c - o.bcy * o.s, scy = S === e ? ey : o.y + o.bcx * o.s + o.bcy * o.c;
    const shw = S.bhw, shh = S.bhh, sc = S.c, ss = S.s, bc = B.c, bs = B.s;
    // S's box corners in B's grid (cell) coordinates -> range of tiles to look at.
    let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
    for (let k = 0; k < 4; k++) {
      const hx = k & 1 ? shw : -shw, hy = k & 2 ? shh : -shh;
      const wx = scx + hx * sc - hy * ss - B.x, wy = scy + hx * ss + hy * sc - B.y;
      const gx = wx * bc + wy * bs + B.w / 2, gy = -wx * bs + wy * bc + B.h / 2;
      if (gx < gx0) gx0 = gx; if (gx > gx1) gx1 = gx; if (gy < gy0) gy0 = gy; if (gy > gy1) gy1 = gy;
    }
    const tx0 = Math.max(0, Math.floor(gx0 / TILE)), tx1 = Math.min(B.tw - 1, Math.floor(gx1 / TILE));
    const ty0 = Math.max(0, Math.floor(gy0 / TILE)), ty1 = Math.min(B.th - 1, Math.floor(gy1 / TILE));
    let deepest = 0, sx = 0, sy = 0;
    this._tin = false;
    const hT = TILE / 2;
    // The four axes and how far S and a tile reach along each are the same for every tile: worked out once (26 Dec 2026, compute: a
    // giant among thousands of wrecks spent 40% of a battle here).
    const AX = this._oax || (this._oax = new Float64Array(12));
    for (let k = 0; k < 4; k++) {
      const ux = k === 0 ? sc : k === 1 ? -ss : k === 2 ? bc : -bs, uy = k === 0 ? ss : k === 1 ? sc : k === 2 ? bs : bc;
      const rs = shw * Math.abs(sc * ux + ss * uy) + shh * Math.abs(-ss * ux + sc * uy);
      const rt = hT * Math.abs(bc * ux + bs * uy) + hT * Math.abs(-bs * ux + bc * uy);
      AX[3 * k] = ux; AX[3 * k + 1] = uy; AX[3 * k + 2] = rs + rt;
    }
    const tiles = B.tiles;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (!tiles[ty * B.tw + tx]) continue;
      const lx = tx * TILE + hT - B.w / 2, ly = ty * TILE + hT - B.h / 2;
      const tcx = B.x + lx * bc - ly * bs, tcy = B.y + lx * bs + ly * bc;
      const dx = tcx - scx, dy = tcy - scy; // from S to the tile
      let best = Infinity, ux0 = 0, uy0 = 0;
      for (let k = 0; k < 12; k += 3) {
        const ux = AX[k], uy = AX[k + 1], dist = dx * ux + dy * uy, pen = AX[k + 2] - Math.abs(dist);
        if (pen <= 0) { best = 0; break; }
        if (pen < best) { best = pen; ux0 = dist > 0 ? -ux : ux; uy0 = dist > 0 ? -uy : uy; } // pushes S away from the tile
      }
      if (best <= 0) continue;
      sx += ux0 * best; sy += uy0 * best;
      if (best > deepest) deepest = best;
    }
    // S's middle inside a square that holds blocks (owner, 1 Dec 2026: corvettes "bugged inside" a solid
    // defence and blew up its rift engines from within): the squares behind it pushed it further in as hard as
    // those in front pushed it out, so the sum cancelled and it drifted through solid armour. Push it the
    // short way out instead, as deep as it is in.
    if (deepest) {
      const wx = scx - B.x, wy = scy - B.y;
      const cx = Math.floor((wx * bc + wy * bs + B.w / 2) / TILE), cy = Math.floor((-wx * bs + wy * bc + B.h / 2) / TILE);
      if (cx >= 0 && cy >= 0 && cx < B.tw && cy < B.th && B.tiles[cy * B.tw + cx]) {
        if (!B.odist || (B.tdirty && this.now - B.tdistT >= 10)) this.buildTileDist(B);
        const O = B.odist, ci = cy * B.tw + cx;
        let bv = O[ci], gx = 0, gy = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = cx + ox, ny = cy + oy;
          const v = nx < 0 || ny < 0 || nx >= B.tw || ny >= B.th ? 0 : O[ny * B.tw + nx];
          if (v < bv) { bv = v; gx = ox; gy = oy; }
        }
        if (gx || gy) {
          this._tin = true;
          sx = gx * bc - gy * bs; sy = gx * bs + gy * bc;
          deepest = Math.max(deepest, O[ci] * TILE + Math.min(shw, shh));
        }
      }
    }
    const l = Math.hypot(sx, sy);
    if (!deepest || l < 1e-9) { this._tbx = 0; this._tby = 0; return 0; }
    // Directions above push S; e is pushed the same way if it is S, the other way if it is B.
    const sign = S === e ? 1 : -1;
    this._tbx = (sx / l) * sign; this._tby = (sy / l) * sign;
    return deepest;
  }

  /**
   * Big hulls only (BIG_HULL_CELLS): would a shot from the weapon at (x0, y0) heading `ang` cross
   * one of its own ship's live blocks within `len`? The weapon's own cells (a plasma unit's 10 × 10)
   * don't count. Small ships return false at once (their 64-slice arcs are exact enough) unless `any`.
   */
  ownHullInWay(e, w, x0, y0, ang, len, any = false) {
    if (!any && e.w * e.h < BIG_HULL_CELLS) return false;
    const W_ = e.w, H_ = e.h, c = e.c, s = e.s, types = e.types, hp = e.hp;
    let sx0 = w.cell % W_, sx1 = sx0, sy0 = (w.cell / W_) | 0, sy1 = sy0; // skip box: the weapon itself
    if (w.cells) for (const k of w.cells) { const x = k % W_, y = (k / W_) | 0; if (x < sx0) sx0 = x; if (x > sx1) sx1 = x; if (y < sy0) sy0 = y; if (y > sy1) sy1 = y; }
    let dx = x0 - e.x, dy = y0 - e.y;
    const gx0 = dx * c + dy * s + W_ * 0.5, gy0 = -dx * s + dy * c + H_ * 0.5;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ddx = (ca * c + sa * s) * len, ddy = (-ca * s + sa * c) * len;
    let ix = Math.floor(gx0), iy = Math.floor(gy0);
    if (ix < 0 || iy < 0 || ix >= W_ || iy >= H_) return false;
    const stx = ddx > 0 ? 1 : -1, sty = ddy > 0 ? 1 : -1;
    const tdx = ddx !== 0 ? Math.abs(1 / ddx) : Infinity, tdy = ddy !== 0 ? Math.abs(1 / ddy) : Infinity;
    let tmx = ddx > 0 ? (ix + 1 - gx0) / ddx : ddx < 0 ? (ix - gx0) / ddx : Infinity;
    let tmy = ddy > 0 ? (iy + 1 - gy0) / ddy : ddy < 0 ? (iy - gy0) / ddy : Infinity;
    for (let guard = W_ + H_ + 2; guard > 0; guard--) {
      const i = iy * W_ + ix;
      if (types[i] && hp[i] > 0 && (ix < sx0 || ix > sx1 || iy < sy0 || iy > sy1)) return true;
      if (tmx < tmy) { if (tmx > 1) return false; ix += stx; tmx += tdx; if (ix < 0 || ix >= W_) return false; }
      else { if (tmy > 1) return false; iy += sty; tmy += tdy; if (iy < 0 || iy >= H_) return false; }
    }
    return false;
  }

  /**
   * Re-record debris that ships have pushed, so the viewer draws it where it really is (debris
   * otherwise drifts in a straight line from where it broke off). At most every SHOVE_EVERY
   * ticks per piece; the last record after a contact ends carries its final drift.
   */
  recordShoves() {
    const L = this.shoved, R = this.R;
    let k = 0;
    for (let i = 0; i < L.length; i++) {
      const o = L[i];
      if (o.dead || o.retired) { o.shoved = false; continue; }
      if (this.now - o.shoveRec < SHOVE_EVERY) { L[k++] = o; continue; }
      R.svT.push(this.now); R.svEnt.push(o.id);
      R.svX.push(q16(o.x, this.evQ)); R.svY.push(q16(o.y, this.evQ)); R.svVx.push(qVel(o.vx)); R.svVy.push(qVel(o.vy));
      // Carry on from the stored (rounded) state, so sim and replay don't drift apart.
      o.x = R.svX.a[R.svX.n - 1] / this.evQ; o.y = R.svY.a[R.svY.n - 1] / this.evQ;
      o.vx = R.svVx.a[R.svVx.n - 1] / VEL_Q; o.vy = R.svVy.a[R.svVy.n - 1] / VEL_Q;
      o.shoveRec = this.now; o.shoved = false;
    }
    L.length = k;
  }

  // ---------------------------------------------------------------- weapons
  initProjectiles(cap) {
    this.P = {
      n: 0, cap,
      x: new Float64Array(cap), y: new Float64Array(cap), vx: new Float64Array(cap), vy: new Float64Array(cap),
      life: new Int32Array(cap), kind: new Uint8Array(cap), owner: new Int32Array(cap), team: new Uint8Array(cap),
      // Guided missiles: the point they steer for, in the target's own frame (ax, ay; see steerMissile).
      ax: new Float32Array(cap), ay: new Float32Array(cap),
      // Guided missiles that couldn't make a turn: `over` 1 while flying straight past to come round
      // again, `pass` = how many times that has happened (see steerMissile).
      over: new Uint8Array(cap), pass: new Uint8Array(cap),
      target: new Int32Array(cap), dmg: new Float32Array(cap), rec: new Int32Array(cap), t0: new Int32Array(cap),
      wtype: new Uint8Array(cap), hp: new Float32Array(cap),
    };
  }

  addProjectile(kind, wtype, x, y, vx, vy, life, owner, team, target, dmg, hp, rec) {
    let P = this.P;
    if (P.n === P.cap) {
      const old = P;
      this.initProjectiles(old.cap * 2);
      P = this.P;
      for (const k of Object.keys(P)) if (ArrayBuffer.isView(P[k])) P[k].set(old[k]);
      P.n = old.n;
    }
    const i = P.n++;
    P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = life; P.kind[i] = kind; P.wtype[i] = wtype;
    P.owner[i] = owner; P.team[i] = team; P.target[i] = target; P.dmg[i] = dmg; P.hp[i] = hp; P.rec[i] = rec; P.t0[i] = this.now;
    if (this.earlyShots && rec >= 0) this.earlyRec.add(rec);
    P.over[i] = 0; P.pass[i] = 0;
  }

  removeProjectile(i) {
    const P = this.P, j = --P.n;
    if (i === j) return;
    for (const k in P) { const a = P[k]; if (ArrayBuffer.isView(a)) a[i] = a[j]; }
  }

  /** Spatial index of live heavy missiles, rebuilt each tick, so point defence can find them. */
  buildMissileGrid() {
    const P = this.P, objs = [];
    for (let i = 0; i < P.n; i++) if (P.kind[i] === K_MISSILE) objs.push({ x: P.x[i], y: P.y[i], radius: 1, i, _q: 0 });
    this.mobjs = objs;
    this.mgrid.build(objs, 0);
  }

  fire(e) {
    const tl = e.targets.length;
    for (let k = 0; k < e.weapons.length; k++) {
      const w = e.weapons[k];
      w.cd -= DT;
      if (w.cd > 0) continue;
      const W = WEAPON[w.type];
      this.dmgW = w.type; this.dmgSrc = e.id;
      if (W.kind === 'rift') { this.fireRift(e, w, W); continue; }
      const wx = e.x + w.lx * e.c - w.ly * e.s, wy = e.y + w.lx * e.s + w.ly * e.c;
      if (W.kind === 'pd') {
        w.cd = this.firePD(e, w, wx, wy, W) ? W.cooldown * (0.85 + 0.3 * this.rng()) : 0.25;
        continue;
      }
      if (W.kind === 'bay') {
        // A wave leaves a few tenths of a second apart; the next wave (W.waves, then 1 each) one cooldown later.
        if (this.launchFighter(e, w, wx, wy)) {
          if (--w.sq > 0) w.cd = W.squadronGap;
          else { w.wv++; w.sq = W.waves[w.wv] ?? 1; w.cd = W.cooldown; }
        }
        else w.cd = 0.5;
        continue;
      }
      if (W.kind === 'flak') {
        // A burst about every second (21 Nov 2026), no shell: see fireFlak.
        w.cd = this.fireFlak(e, w, wx, wy, W) ? W.cooldown * (0.8 + 0.4 * this.rng()) : 0.4;
        continue;
      }
      if (!tl) { if (!this.fireAtFighter(e, w, wx, wy, W)) w.cd = 0.3; continue; }
      // Preferred target first, then any other target that is in range and inside this weapon's arc.
      // Missiles and heavy lasers all go for the primary target so volleys land together.
      const spreadFire = W.kind !== 'missile' && W.kind !== 'lance';
      // Missiles pick the biggest ship in range (a 9-block blast is wasted on a corvette, and big
      // ships are slow enough to hit). Every launcher on a ship picks the same one, so the volley
      // still lands together.
      const big = W.kind === 'missile';
      let tg = null, ax = 0, ay = 0, best = -1;
      const r2 = W.range * W.range;
      for (let j = 0; j < tl; j++) {
        const o = e.targets[spreadFire ? (k + j) % tl : j];
        if (big && o.alive <= best) continue;
        const d2 = (o.x - wx) ** 2 + (o.y - wy) ** 2;
        let px, py;
        if (d2 <= r2) {
          if (!this.bears(e, w, wx, wy, o.x, o.y)) continue;
          [px, py] = this.aimPoint(o);
        } else {
          // Centre out of range, but a big ship's near side may be in range: aim at a block there.
          if (o.radius < 12 || Math.sqrt(d2) - o.radius > W.range) continue;
          if (!this.aimInRange(o, wx, wy, r2)) continue;
          px = this._ax; py = this._ay;
          if (!this.bears(e, w, wx, wy, px, py)) continue;
        }
        tg = o; ax = px; ay = py;
        if (!big) break;
        best = o.alive;
      }
      // This gun has no enemy ship it can reach and bear on: it turns on enemy fighters (owner,
      // Nov 2026: gun by gun, so a gun that would otherwise sit idle shoots them).
      if (!tg) { if (!this.fireAtFighter(e, w, wx, wy, W)) w.cd = 0.2 + this.rng() * 0.2; continue; }
      if (W.kind === 'lance') {
        if (this.lanceAim(e, w, wx, wy, W, ax, ay)) { ax = this._ax; ay = this._ay; }
        w.cd = this.firePlasma(e, w, wx, wy, ax, ay, tg, W) ? W.cooldown : 0.5;
        continue;
      }
      // A big hull doesn't shoot through itself (see ownHullInWay), looking only as far as the target (one in among its
      // blocks is shot, 21 Dec 2026). Missiles fly over ships.
      if (W.kind === 'laser' && this.ownHullInWay(e, w, wx, wy, Math.atan2(ay - wy, ax - wx), Math.min(W.range, Math.hypot(ax - wx, ay - wy) + tg.radius))) { w.cd = 0.3; continue; }
      // Launchers keep in step (no jitter) so a ship's missiles always leave as one volley.
      // Auto guns fire on a steady beat (0.1 s = every tick): no reload jitter, which would skip ticks.
      w.cd = W.auto ? Math.max(0, w.cd) + W.cooldown : W.kind === 'missile' ? W.cooldown : W.cooldown * (0.85 + 0.3 * this.rng());
      if (W.kind === 'laser') { if (!this.fireLaser(e, wx, wy, ax, ay, W)) w.cd = 0.3; continue; }
      // Shells and missiles are unguided: aimed with lead at launch, then fly dead straight.
      // Lead is capped: a heavy missile can take 30 s to arrive, and leading a manoeuvring ship
      // that far ahead sent volleys sideways or even backwards. Past maxLead, aim where it is.
      // Shells (owner, 22 Dec 2026: "cannons seem to be shooting way too far in front of a ship") lead by the true intercept time,
      // not range ÷ speed (too long when the target comes in), and never more than maxLead s: a cannon shell takes 5-8 s to cross
      // its range, and a ship that turns or swings in that time was missed by up to ~200 blocks ahead of it.
      const t = Math.min(W.kind === 'shell' ? leadTime(ax - wx, ay - wy, tg.vx, tg.vy, W.speed) : Math.hypot(ax - wx, ay - wy) / W.speed, W.maxLead ?? Infinity);
      const ang = Math.atan2(ay + tg.vy * t - wy, ax + tg.vx * t - wx) + (this.rng() - 0.5) * 2 * W.spread;
      const kind = W.kind === 'shell' ? (W.auto ? K_AUTO : K_SHELL) : K_MISSILE;
      if (kind !== K_MISSILE && this.ownHullInWay(e, w, wx, wy, ang, Math.min(W.range, Math.hypot(ax - wx, ay - wy) + tg.radius))) { w.cd = W.auto ? W.cooldown : 0.3; continue; }
      const rec = this.shotStart(kind, e.team, wx, wy, ang, !!W.guided);
      this.addProjectile(kind, w.type, wx, wy, Math.cos(ang) * W.speed, Math.sin(ang) * W.speed,
        Math.round(W.life / DT), e.id, e.team, tg.id, W.damage * e.dmgK, W.hp || 0, rec);
      if (W.guided) this.setMissileAim(this.P.n - 1, tg, ax, ay);
    }
  }

  /**
   * Doomsday Interdimensional Rift Engine (owner, 22 Nov 2026). No line of sight, no range: charged
   * (w.sq 0), it opens a rift in an empty space in the middle of the enemy's ships (riftSpot) and swirls
   * for W.swirl s (w.sq 1) while its projectiles gather (src/shared/rift.js, nothing simulated or recorded
   * meanwhile: the viewer draws the swirl from the rift record); then it releases them (releaseRift) and
   * charges again. A rift whose engine is lost collapses (updateRifts).
   */
  fireRift(e, w, W) {
    if (w.sq === 0) {
      if (!this.riftSpot(e)) { w.cd = 1; return; } // no enemy left to aim at, or no open space near them: look again in a second
      const q = this.evQ, x = Math.round(this._ax * q) / q, y = Math.round(this._ay * q) / q; // on the replay's grid, so sim and viewer swirl round the same point
      const seed = (this.rng() * 65536) | 0, n = W.count, R = this.R;
      const rec = R.rfT0.push(this.now);
      R.rfT1.push(0); R.rfX.push(q16(x, q)); R.rfY.push(q16(y, q)); R.rfN.push(n); R.rfSeed.push(seed); R.rfTeam.push(e.team);
      R.rfEnd.push(2); R.rfSrc.push(e.id); R.rfLX.push(q16(w.lx, q)); R.rfLY.push(q16(w.ly, q));
      this.rifts.push({ e, w, x, y, n, seed, rec, t0: this.now, lp: null, pt: null, alive: new Uint8Array(n).fill(1), px: new Float32Array(n).fill(NaN), py: new Float32Array(n) });
      w.sq = 1; w.cd = W.swirl;
      return;
    }
    const k = this.rifts.findIndex((r) => r.w === w);
    if (k >= 0) { this.releaseRift(this.rifts[k]); this.rifts.splice(k, 1); }
    w.sq = 0; w.cd = W.charge;
  }

  /**
   * Where a rift opens (it never moves after): the crowdiest of up to RIFT_PICKS armed enemy ships (a spot
   * near a rift already open counts far less, so several engines spread out), × random 0.9–1.1; then the
   * middle of the enemy ships round it, moved to the nearest point within RIFT_SHIFT with RIFT_CLEAR blocks
   * of open space round it. Sets _ax/_ay; false if no enemy.
   */
  riftSpot(e) {
    // Owner, 22 Nov 2026 (fourth round): one rift opened by ~15 ships, another by ~2. The old pick scored a ship's
    // surroundings by value and took their value-weighted middle, so one big ship dragged it into empty space.
    // Now: every candidate (an enemy ship) scores the enemy ships within the swirl's reach (1 each, half out to
    // RIFT_OUTER); the best is moved to the middle of the ships in its reach (mean shift, 3 steps), then to the
    // nearest clear spot within RIFT_SHIFT of that, else it opens right there.
    // Ships of a side that has broken and run are no reason to open one (26 Dec 2026, "please?": one ship on the run drew 1,200 rifts, and
    // 6,000 more horrors, every minute). The same rule as move() and pickGoal have for them since 21 Dec.
    let pool = this.foeArmed[e.team];
    for (const o of this.foes[e.team]) if (this.routedTeams[o]) { pool = pool.filter((q) => !this.routedTeams[q.team]); break; }
    const n = pool.length;
    if (!n) return false;
    let best = null, bs = -1;
    const m = Math.min(RIFT_PICKS, n);
    for (let k = 0; k < m; k++) {
      const o = n <= RIFT_PICKS ? pool[k] : pool[(this.rng() * n) | 0];
      if (o.dead) continue;
      let v = this.riftCrowd(e.team, o.x, o.y);
      for (const r of this.rifts) if ((r.x - o.x) ** 2 + (r.y - o.y) ** 2 < RIFT_APART * RIFT_APART) v *= 0.15;
      v *= 0.9 + 0.2 * this.rng();
      if (v > bs) { bs = v; best = o; }
    }
    if (!best) return false;
    let cx = best.x, cy = best.y;
    for (let it = 0; it < 3; it++) {
      if (!this.riftCrowd(e.team, cx, cy, true)) break;
      cx = this._mx; cy = this._my;
    }
    // Owner, 4 Dec 2026: "rifts should never open up inside ships, even those with closed up holes inside the ship"
    // (packed rift ships: it opened inside one and set off its engine). It used to open in the middle anyway when
    // nothing within RIFT_SHIFT was clear; now the rings carry on outward (8 apart to RIFT_SHIFT, then 16) to
    // RIFT_FAR, and if nowhere is clear it doesn't open: the engine looks again in a second (fireRift).
    // riftClear measures to each hull's box round its live blocks, so holes inside a hull never count as open.
    for (let rad = 0, step = 8; rad <= RIFT_FAR; rad += step) {
      if (rad > RIFT_SHIFT) step = 16;
      const k = rad === 0 ? 1 : rad <= RIFT_SHIFT ? (rad / 8) * 6 : Math.ceil((TWO_PI * rad) / 8), a0 = this.rng() * TWO_PI; // inner rings as before 4 Dec
      for (let j = 0; j < k; j++) {
        const a = a0 + (j * TWO_PI) / k, x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
        if (this.riftClear(x, y)) { this._ax = x; this._ay = y; return true; }
      }
    }
    return false;
  }

  /** Enemy ships of `team` round (x, y): 1 each within RIFT_REACH, ½ out to RIFT_OUTER. With mean, their middle (counted the same way) goes in _mx/_my. */
  riftCrowd(team, x, y, mean) {
    const fr = this.fr, T = team << 4, R = RIFT_OUTER, R2 = R * R, N2 = RIFT_REACH * RIFT_REACH;
    let v = 0, sx = 0, sy = 0;
    this.grid.queryBox(x - R, y - R, x + R, y + R, (s) => {
      if (s.kind !== SHIP || s.dead || fr[T | s.team]) return;
      const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d2 >= R2) return;
      const w = d2 < N2 ? 1 : 0.5;
      v += w; sx += s.x * w; sy += s.y * w;
    });
    if (mean && v) { this._mx = sx / v; this._my = sy / v; }
    return v;
  }

  /** No ship or wreck within RIFT_CLEAR of (x, y)? (Boxes round their live blocks.) */
  riftClear(x, y) {
    let ok = true;
    const R = RIFT_CLEAR;
    this.grid.queryBox(x - R, y - R, x + R, y + R, (s) => { if (!s.dead && !s.retired && this.boxGap(s, x, y) < R) { ok = false; return true; } });
    return ok;
  }

  /** The swirl is over: every projectile flies off from where the swirl has it now (see rift.js). */
  releaseRift(r) {
    const W = RIFT_W, a = (this.now - r.t0) * DT, p = this._rp, life = Math.round(W.life / DT);
    for (let k = 0; k < r.n; k++) {
      if (!r.alive[k] || !riftParticle(k, r.n, r.seed, a, p)) continue;
      const step = riftSpeedStep(r.seed, k), v = (W.speed * step) / 200;
      const x = r.x + p.x, y = r.y + p.y;
      const rec = this.shotStart(K_RIFT, r.e.team, x, y, Math.atan2(p.vy, p.vx), false, step);
      this.addProjectile(K_RIFT, BT.RIFT, x, y, p.vx * v, p.vy * v, life, -1, r.e.team, -1, W.damage * r.e.dmgK, 0, rec);
    }
    this.endRift(r, 0);
    // Owner, 8 Dec 2026: "Interdimensional doomsday weapons also make 5 horrors when the projectiles explode out."
    for (let k = 0; k < HORROR.rift; k++) {
      const ang = this.rng() * TWO_PI, d = 6 + this.rng() * 14;
      this.addHorror(r.x + Math.cos(ang) * d, r.y + Math.sin(ang) * d, ang);
    }
  }

  /**
   * Swirling projectiles explode on any enemy ship they fly into (owner, 22 Nov 2026: "the projectiles should
   * hit enemy ships as they circle around as well"). Each tick every projectile that has appeared sweeps
   * from where the swirl had it last tick to where it has it now (enemy ships only: friends and wrecks are
   * flown through); a hit is a blast like a released one's (explosion 11), recorded as rkRift/rkK/rkT so the
   * viewer stops drawing it there. Only survivors are released.
   */
  stepRifts() {
    // 27 Dec 2026, same battle shot for shot. Was a fifth of "please?"'s first 110 s (1,200 rifts × 2,000 projectiles, each placed
    // and looked up in the grid every tick). A projectile flies a loop of radius rho round a centre that creeps round the eye
    // (rift.js riftLoops), so with no hull or wreck within rho of that centre (buildClear) it can't hit anything this tick and isn't
    // even placed; where it was a tick ago is worked out again when it is next needed (r.pt). The rest go through sweep as before.
    const p = this._rp, R = this.R, W = RIFT_W, now = this.now, C = this._rc || (this._rc = []);
    const REACH = W.radius * 0.5 * 2.25 + 2; // no projectile ever swirls further from the eye (rift.js: cd + rho)
    if (this.clrT !== now) this.buildClear();
    for (const r of this.rifts) {
      const a = (now - r.t0) * DT, a0 = (now - 1 - r.t0) * DT, team = r.e.team, n = r.n, rx = r.x, ry = r.y;
      this.dmgW = BT.RIFT; this.dmgSrc = r.e.id;
      if (!r.lp) { r.lp = riftLoops(n, r.seed, W); r.pt = new Int32Array(n).fill(-2); }
      const bx = r.lp.bx, by = r.lp.by, rho = r.lp.rho, dr = r.lp.dr, pt = r.pt, ca = Math.cos(RIFT_PREC * a), sa = Math.sin(RIFT_PREC * a);
      let nc = -1; // the hulls and wrecks whose boxes reach into the swirl (C), listed when the first projectile needs them
      // How many have appeared (they appear in order): the first guess from the same sum turned round, then the very comparison as before.
      let m = Math.min(n, Math.max(0, Math.floor((a * Math.max(1, n)) / (W.swirl * 0.92)) - 1));
      while (m < n && !(a < riftSpawnAt(m, n, W))) m++;
      while (m > 0 && a < riftSpawnAt(m - 1, n, W)) m--;
      const alive = r.alive, F = this.clr, gn = this.grid.n, half = this.grid.half, cs = this.grid.cs, X0 = this.clrX0, X1 = this.clrX1, Y0 = this.clrY0, Y1 = this.clrY1;
      for (let k = 0; k < m; k++) {
        if (!alive[k]) continue;
        // (+ 1.5: the centre moved up to 0.7 since last tick, where this tick's step starts from, and the loop's numbers are rounded)
        const lx = rx + bx[k] * ca - dr[k] * by[k] * sa, ly = ry + by[k] * ca + dr[k] * bx[k] * sa, reach = rho[k] + 1.5;
        if (lx > -half && lx < half && ly > -half && ly < half) { // clearAt, written out
          const gx = Math.floor((lx + half) / cs), gy = Math.floor((ly + half) / cs);
          if (gx < X0 || gx > X1 || gy < Y0 || gy > Y1 ? CLEAR_CAP > reach : F[gy * gn + gx] > reach) continue;
        }
        if (nc < 0) { C.length = 0; this.grid.queryBox(rx - REACH, ry - REACH, rx + REACH, ry + REACH, (s) => { if (!s.dead && !s.retired && this.boxGap(s, rx, ry) <= REACH) C.push(s); }); nc = C.length; }
        let near = false;
        for (let j = 0; j < nc; j++) { // boxGap(C[j], lx, ly) <= reach, without the square root (a hair generous: it only decides whether to look)
          const o = C[j], dx = lx - o.x, dy = ly - o.y, ox = Math.abs(dx * o.c + dy * o.s - o.bcx) - o.bhw, oy = Math.abs(-dx * o.s + dy * o.c - o.bcy) - o.bhh;
          if (ox <= reach && oy <= reach && (ox <= 0 || oy <= 0 || ox * ox + oy * oy <= reach * reach * 1.0001)) { near = true; break; }
        }
        if (!near) continue; // the map is coarse; by the boxes themselves nothing is within its loop either
        let x0, y0;
        if (pt[k] === now - 1) { x0 = r.px[k]; y0 = r.py[k]; }
        else if (riftXY(k, n, r.seed, a0, p)) { x0 = Math.fround(rx + p.x); y0 = Math.fround(ry + p.y); }
        else x0 = NaN;
        riftXY(k, n, r.seed, a, p);
        const x = rx + p.x, y = ry + p.y;
        r.px[k] = x; r.py[k] = y; pt[k] = now;
        if (x0 !== x0 || !this.sweep(x0, y0, x, y, -1)) continue; // x0 NaN: it has only just appeared. Hits any ship or wreck
        const t = this.hitT, hx = x0 + (x - x0) * t, hy = y0 + (y - y0) * t;
        // Hurts every side, its own included, like a horror pod's burst (owner, 12 Dec 2026: "the doomsday engine should damage
        // the players own ships like the doomsday horrors do"); horrors are immune. Counted as its side's damage.
        this.voidDmg = true; this.blast(hx, hy, RIFT_W.splash, RIFT_W.damage * r.e.dmgK, team, true, false, team); this.voidDmg = false;
        this.recExplosion(hx, hy, 11);
        r.alive[k] = 0;
        R.rkRift.push(r.rec); R.rkK.push(k); R.rkT.push(now);
      }
    }
  }

  /** end: 0 released, 1 collapsed (its engine was lost), 2 still open when the battle ended. */
  endRift(r, end) {
    this.R.rfT1.set(r.rec, this.now); this.R.rfEnd.set(r.rec, end);
  }

  /** Rifts whose engine blew up, broke off or went down with its ship collapse. An open rift keeps the battle going. */
  updateRifts() {
    const L = this.rifts;
    for (let k = 0; k < L.length; k++) {
      const r = L[k];
      if (r.e.dead || r.w.popped || !r.e.weapons.includes(r.w)) { this.endRift(r, 1); r.w.sq = 0; L.splice(k--, 1); continue; }
      this.lastClosing = this.now;
    }
  }

  /** A horror pod lost a block: once HORROR_POD.after of them are gone it bursts (releasePod). */
  popPod(e, i) {
    if (!e.pods) return;
    let p = null;
    for (const o of e.pods) if (!o.popped && o.cells.includes(i)) { p = o; break; }
    if (!p) return;
    let lost = 0;
    for (const c of p.cells) if (e.hp[c] <= 0) lost++;
    if (lost >= HORROR_POD.after) this.releasePod(e, p);
  }

  /**
   * A ship with horror pods took damage: if its hub is gone (the ship is destroyed) every pod still whole bursts (owner:
   * "when it's destroyed or the ship hub is destroyed"); a pod cut off from the hub bursts too (it's as good as destroyed).
   * An admiral's ship jumping out (teleport) takes its pods with it.
   */
  checkPods(e, whole = false) {
    if (e.hubDead || e.alive <= 0) { if (!e.flag) for (const p of e.pods) this.releasePod(e, p); return; }
    if (whole) return; // nothing has come loose (stillWhole), so no pod is cut off
    let seen = -1;
    for (const p of e.pods) {
      if (p.popped) continue;
      if (seen < 0) seen = this.flood(e, e.hub);
      for (const c of p.cells) if (e.hp[c] > 0 && this.stamp[c] !== seen) { this.releasePod(e, p); break; }
    }
  }

  /**
   * A horror pod bursts (owner, 8 Dec 2026): the rest of the pod is destroyed, HORROR_POD.count interdimensional projectiles
   * fly out every way from its centre (drawn like released rift projectiles; their blasts hurt every side, see K_VOID in
   * moveProjectiles), and one horror comes through where it was. Explosion 16 marks the burst.
   */
  releasePod(e, p) {
    if (p.popped) return;
    p.popped = true;
    e.pods.up--;
    this.killCells(e, p.cells);
    const x = e.x + p.lx * e.c - p.ly * e.s, y = e.y + p.lx * e.s + p.ly * e.c;
    this.recExplosion(x, y, 16);
    const W = HORROR_POD, n = W.count, life = Math.round(W.life / DT), a0 = this.rng() * TWO_PI;
    this.dmgW = BT.HORROR; this.dmgSrc = e.id;
    for (let k = 0; k < n; k++) {
      const ang = a0 + ((k + this.rng()) * TWO_PI) / n, step = 170 + ((this.rng() * 61) | 0), v = (RIFT_W.speed * step) / 200; // 85-115% in the replay's 0.5% steps
      const rec = this.shotStart(K_VOID, e.team, x, y, ang, false, step);
      this.addProjectile(K_VOID, BT.HORROR, x, y, Math.cos(ang) * v, Math.sin(ang) * v, life, e.id, e.team, -1, W.damage, 0, rec);
    }
    this.addHorror(x, y, this.rng() * TWO_PI);
  }

  /**
   * A horror dies in a burst of interdimensional projectiles (owner, 8 Dec 2026, fourth round: "when they die they could explode in
   * projectiles too"): HORROR_DEATH.count of them fly out every way from where it was, like a pod's burst (K_VOID: their blasts hurt
   * every side and wrecks, never horrors), recorded as rift shots. Projectiles are added to this.P, not the fighters' list, so this
   * is safe inside updateFighters.
   */
  horrorBurst(x, y) {
    const W = HORROR_DEATH, n = W.count, life = Math.round(W.life / DT), a0 = this.rng() * TWO_PI;
    for (let k = 0; k < n; k++) {
      const ang = a0 + ((k + this.rng()) * TWO_PI) / n, step = 170 + ((this.rng() * 61) | 0), v = (RIFT_W.speed * step) / 200;
      const rec = this.shotStart(K_VOID, this.hT, x, y, ang, false, step);
      this.addProjectile(K_VOID, BT.HORROR, x, y, Math.cos(ang) * v, Math.sin(ang) * v, life, -1, this.hT, -1, W.damage, 0, rec);
    }
  }

  /**
   * A horror's mouth m fires a green bolt (owner, 8 Dec 2026, second round: "slowly fly round shooting green projectiles"; 13 Dec
   * 2026: three mouths, each firing only over its own third of the circle, horrorMouthAngle): at a block of the ship it circles if one
   * in reach lies in that third, else the nearest other ship there, else an enemy fighter there, led for the bolt's flight. The bolt
   * (K_HBOLT, drawn as a rift shot) flies at HORROR.bolt and spends HORROR.damage on the blocks nearest where it hits, like a
   * cannon shell. False if nothing is in reach.
   */
  horrorBolt(i, m) {
    const Fi = this.Fi, H = HORROR, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = H.range, r2 = r * r;
    const ma = horrorMouthAngle(Fi.rec[i], this.now, m), mc = Math.cos(ma), ms = Math.sin(ma), half = Math.PI / HORROR_MOUTHS;
    const inSec = (px, py) => { const dx = px - x, dy = py - y; return Math.abs(Math.atan2(dx * ms - dy * mc, dx * mc + dy * ms)) <= half; };
    let ax = 0, ay = 0, vx = 0, vy = 0, got = false;
    const tryShip = (o) => {
      if (!o || o.dead || o.kind !== SHIP || this.fr[(team << 4) | o.team] || Math.hypot(o.x - x, o.y - y) - o.radius > r) return false;
      for (let k = 0; k < 3; k++) if (this.aimInRange(o, x, y, r2) && inSec(this._ax, this._ay)) { ax = this._ax; ay = this._ay; vx = o.vx; vy = o.vy; return true; }
      return false;
    };
    got = tryShip(this.byId[Fi.target[i]]); // the ship it circles first
    if (!got) { // else the nearest other ship in this mouth's third
      let bd = Infinity, best = null;
      // (27 Dec 2026: from its enemies' own ship grids, not the grid with every wreck in it: thousands of wrecks round a late horror)
      const look = (o) => {
        if (o.dead || o.kind !== SHIP || o.id === Fi.target[i] || this.fr[(team << 4) | o.team]) return;
        const d = Math.hypot(o.x - x, o.y - y) - o.radius;
        if (d < bd && d <= r && inSec(o.x, o.y)) { bd = d; best = o; }
      };
      for (const g of this.foeGrids[team]) g.queryBox(x - r, y - r, x + r, y + r, look);
      if (best) got = tryShip(best);
    }
    if (!got && this.fFoe[team]) { // else an enemy fighter in reach on that side
      let bd = r2, j = -1;
      this.fgF[team].queryBox(x - r, y - r, x + r, y + r, (o) => {
        const q = o.i;
        if (Fi.hp[q] <= 0 || !this.fighterFoe(q, team)) return;
        const d = (Fi.x[q] - x) ** 2 + (Fi.y[q] - y) ** 2;
        if (d < bd && inSec(Fi.x[q], Fi.y[q])) { bd = d; j = q; }
      });
      if (j >= 0) { ax = Fi.x[j]; ay = Fi.y[j]; vx = Fi.vx[j]; vy = Fi.vy[j]; got = true; }
    }
    if (!got) return false;
    const ox = x + mc * HORROR_MOUTH_R, oy = y + ms * HORROR_MOUTH_R; // out of that mouth
    const t = Math.min(Math.hypot(ax - ox, ay - oy) / H.bolt, 4);
    const ang = Math.atan2(ay + vy * t - oy, ax + vx * t - ox), life = Math.round((r * 1.6) / H.bolt / DT);
    this.dmgBy = team; this.dmgW = BT.HORROR; this.dmgSrc = -1;
    const step = Math.round((H.bolt * 200) / RIFT_W.speed), rec = this.shotStart(K_HBOLT, team, ox, oy, ang, false, step);
    this.addProjectile(K_HBOLT, BT.HORROR, ox, oy, Math.cos(ang) * H.bolt, Math.sin(ang) * H.bolt, life, -1, team, -1, H.damage, 0, rec);
    return true;
  }

  /** A horror's three mouths, each with its own reload (Fi.cd, Fi.gc, Fi.ab: a horror uses none of them otherwise). */
  horrorMouths(i) {
    const Fi = this.Fi;
    for (let m = 0; m < HORROR_MOUTHS; m++) {
      const T = m === 0 ? Fi.cd : m === 1 ? Fi.gc : Fi.ab;
      if ((T[i] -= DT) > 0) continue;
      T[i] = this.horrorBolt(i, m) ? HORROR.cooldown * (0.85 + 0.3 * this.rng()) : 0.2;
    }
  }


  /**
   * Where a creature's strike lands (owner, 11 Dec 2026: "a straight attack like a laser not curved also it looked like it penetrated
   * behind blocks sometimes"): aimed at a block of the ship it's after within `r` (aimInRange), but the strike goes in a straight
   * line from the creature (toward the nearest stretch of the hull, ±0.45 rad, or a block in reach) and stops on the first live block
   * of anything it meets (that ship's outer blocks, a wreck, a friend), so
   * it never reaches a block behind another. Sets hitE / hitCell and _hx, _hy (where it lands). False if nothing is in reach.
   */
  strikeLine(i, r, off = null) {
    const Fi = this.Fi, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i];
    const tg = this.byId[Fi.target[i]];
    if (!tg || tg.dead || tg.kind !== SHIP || this.fr[(team << 4) | tg.team] || Math.hypot(tg.x - x, tg.y - y) - tg.radius > r) return false;
    // At the nearest stretch of its hull (a little either side, so strikes spread over the blocks there; `off` = a set turn from
    // straight at it, for strikes that should land side by side), else at a block in reach.
    let dx, dy;
    if (this.hullGap(tg, x, y) <= r) { const a = Math.atan2(-this._hny, -this._hnx) + (off === null ? (this.rng() - 0.5) * 0.9 : off); dx = Math.cos(a); dy = Math.sin(a); }
    else if (this.aimInRange(tg, x, y, r * r)) { dx = this._ax - x; dy = this._ay - y; }
    else return false;
    const dd = Math.hypot(dx, dy) || 1, x1 = x + (dx / dd) * r, y1 = y + (dy / dd) * r;
    if (!this.sweep(x, y, x1, y1, -1)) return false;
    this._hx = x + (x1 - x) * this.hitT; this._hy = y + (y1 - y) * this.hitT;
    return true;
  }

  /**
   * An angel horror strikes with her sword (owner, 11 Dec 2026: "a sword that she attacks with"; then "a straight attack like a
   * laser"): a straight beam of light from her blade to the first block in its way (strikeLine), spending ANGEL.damage on the
   * blocks nearest where it lands like a cannon shell (never past an intact block: budgetBlast), else an enemy fighter or horror in
   * reach. Recorded as beam kind 6 (the viewer draws a straight lance of light). False if nothing is in reach.
   */
  angelSword(i, off = null) {
    const Fi = this.Fi, A = ANGEL, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = A.range, k = this.kSummon(Fi.own[i]);
    this.dmgBy = team; this.dmgW = BT.ANGEL; this.dmgSrc = Fi.own[i];
    // A stroke of her combo (second round, 14 Dec 2026): along the way to her mark (Fi.ft, lx, ly: angelGuard), turned `off`; when
    // nothing is there any more, at the nearest stretch of the hull she's at as before.
    let hit = false;
    const mk = off !== null && Fi.ft[i] >= 0 ? this.byId[Fi.ft[i]] : null;
    if (mk && !mk.dead && mk.kind === SHIP && !this.fr[(team << 4) | mk.team]) {
      const a0 = Math.atan2(mk.y + Fi.ly[i] - y, mk.x + Fi.lx[i] - x);
      for (let tr = off === 0 ? 1 : 0; tr < 2 && !hit; tr++) { // a cut that would pass the hull's end by: straight at her mark instead
        const a = a0 + (tr ? 0 : off), x1 = x + Math.cos(a) * r, y1 = y + Math.sin(a) * r;
        if (this.sweep(x, y, x1, y1, -1)) { this._hx = x + (x1 - x) * this.hitT; this._hy = y + (y1 - y) * this.hitT; hit = true; }
      }
    }
    if (hit || this.strikeLine(i, r) || (off !== null && (this.strikeLine(i, r) || this.strikeLine(i, r)))) { // in a combo: two more tries at the hull's nearest stretch, so a miss doesn't cut it short
      const o = this.hitE, hx = this._hx, hy = this._hy;
      if (this.canDamage(o, team) && (o.kind !== SHIP || !this.fr[(team << 4) | o.team])) this.budgetBlast(o, hx, hy, A.splash, A.damage * k);
      this.recBeam(x, y, hx, hy, team, 6, 1, null, o);
      return true;
    }
    const j = this.nearestFighter(x, y, r, team);
    if (j < 0) return false;
    this.hurtFighter(j, A.damage * k);
    this.recBeam(x, y, Fi.x[j], Fi.y[j], team, 6, 1);
    return true;
  }

  /**
   * An angel horror begins a combo (second round, 14 Dec 2026): Fi.sv = strokes to come, Fi.ab = the wind-up (then the time to the
   * next stroke), Fi.at = which combo this is (odd and even open with a cut from opposite sides), Fi.hd = the way she faces. Her mark
   * is the nearest point of the hull she's at, kept as an offset from that ship's middle in Fi.lx, Fi.ly with the ship in Fi.ft (the
   * fields a dragon keeps its mark in), so she turns to face one spot; Fi.ft = -1 when it's a fighter. False if nothing is in reach.
   */
  angelGuard(i) {
    const Fi = this.Fi, A = ANGEL, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = A.range, tg = this.byId[Fi.target[i]];
    let mk = null;
    if (tg && !tg.dead && tg.kind === SHIP && !this.fr[(team << 4) | tg.team] && Math.hypot(tg.x - x, tg.y - y) - tg.radius <= r) {
      const g = this.hullGap(tg, x, y);
      if (g <= r - 1) { mk = tg; Fi.lx[i] = x - this._hnx * g - tg.x; Fi.ly[i] = y - this._hny * g - tg.y; }
      else if (this.aimInRange(tg, x, y, r * r)) { mk = tg; Fi.lx[i] = this._ax - tg.x; Fi.ly[i] = this._ay - tg.y; }
    }
    if (!mk && this.nearestFighter(x, y, r, team) < 0) return false;
    Fi.ft[i] = mk ? mk.id : -1;
    Fi.sv[i] = A.combo; Fi.ab[i] = A.windup - DT / 2; Fi.at[i]++; Fi.cd[i] = 0; Fi.hd[i] = Math.atan2(Fi.vy[i], Fi.vx[i]);
    if ((this.now - Fi.t0[i]) % MISSILE_EVERY !== 0) this.fighterPoint(i, this.now); // where she pulls up
    return true;
  }

  /** Is angel horror i, sword raised, facing within ANGEL.face of her mark? (A fighter for a mark: yes, she just strikes.) */
  angelFacing(i) {
    const Fi = this.Fi, tg = Fi.ft[i] >= 0 ? this.byId[Fi.ft[i]] : null;
    if (!tg || tg.dead) return true;
    let da = Math.atan2(tg.y + Fi.ly[i] - Fi.y[i], tg.x + Fi.lx[i] - Fi.x[i]) - Fi.hd[i];
    da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
    return Math.abs(da) <= ANGEL.face;
  }

  /**
   * What a dragon breathes at (owner, 11 Dec 2026: "shoot a cone of fireballs at close range"): a block of the ship it circles within
   * DRAGON.range, else an enemy fighter or horror in reach. Sets _ax, _ay (the point) and _avx, _avy (how it moves), and _atg (the
   * ship, or null for a fighter). False if nothing is in reach.
   */
  dragonAim(i) {
    const Fi = this.Fi, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = DRAGON.range;
    const tg = this.byId[Fi.target[i]];
    if (tg && !tg.dead && tg.kind === SHIP && !this.fr[(team << 4) | tg.team] && Math.hypot(tg.x - x, tg.y - y) - tg.radius <= r && this.aimInRange(tg, x, y, r * r)) {
      this._avx = tg.vx; this._avy = tg.vy; this._atg = tg;
      return true;
    }
    const j = this.nearestFighter(x, y, r, team);
    if (j < 0) return false;
    this._ax = Fi.x[j]; this._ay = Fi.y[j]; this._avx = Fi.vx[j]; this._avy = Fi.vy[j]; this._atg = null;
    return true;
  }

  /**
   * A dragon starts a breath (second round, 14 Dec 2026): Fi.sv = fireballs to come, Fi.gc = the wind-up, Fi.at = which breath this
   * is (odd and even sweep the cone opposite ways). The block it picked is kept as an offset from its ship's middle in Fi.lx, Fi.ly
   * (the taxi fields, which a creature never uses), so the whole breath plays over one spot while the ship and the dragon move;
   * Fi.ft = that ship's id (-1: a fighter, aimed afresh for every fireball). False if nothing is in reach.
   */
  dragonInhale(i) {
    const Fi = this.Fi;
    if (!this.dragonAim(i)) return false;
    const tg = this._atg;
    Fi.sv[i] = DRAGON.count; Fi.gc[i] = DRAGON.windup - DT / 2; Fi.at[i]++; Fi.cd[i] = 0; Fi.hd[i] = Math.atan2(Fi.vy[i], Fi.vx[i]);
    Fi.ft[i] = tg ? tg.id : -1; Fi.lx[i] = tg ? this._ax - tg.x : 0; Fi.ly[i] = tg ? this._ay - tg.y : 0;
    if ((this.now - Fi.t0[i]) % MISSILE_EVERY !== 0) this.fighterPoint(i, this.now); // where it swings round from
    return true;
  }

  /** Is dragon i, drawing breath, pointing within DRAGON.face of the spot it means to breathe at? (A fighter for a mark: yes, it just breathes.) */
  dragonFacing(i) {
    const Fi = this.Fi, tg = Fi.ft[i] >= 0 ? this.byId[Fi.ft[i]] : null;
    if (!tg || tg.dead) return true;
    let da = Math.atan2(tg.y + Fi.ly[i] - Fi.y[i], tg.x + Fi.lx[i] - Fi.x[i]) - Fi.hd[i];
    da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
    return Math.abs(da) <= DRAGON.face;
  }

  /**
   * The next fireball of a dragon's breath (K_FIRE, shot kind 12): from its jaws (DRAGON.mouth ahead of its middle, the neck turned
   * towards the mark by up to DRAGON.neck), at the spot the breath is playing over, led for its flight, the n-th of DRAGON.count
   * across the cone. False (the breath ends) when the mark is gone or out of reach and nothing else is in reach.
   */
  dragonBreath(i) {
    const Fi = this.Fi, D = DRAGON, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = D.range * 1.15;
    let ax, ay, vx, vy;
    const tg = Fi.ft[i] >= 0 ? this.byId[Fi.ft[i]] : null;
    if (tg && !tg.dead && tg.kind === SHIP && !this.fr[(team << 4) | tg.team] && (tg.x + Fi.lx[i] - x) ** 2 + (tg.y + Fi.ly[i] - y) ** 2 <= r * r) {
      ax = tg.x + Fi.lx[i]; ay = tg.y + Fi.ly[i]; vx = tg.vx; vy = tg.vy;
    } else {
      if (!this.dragonAim(i)) return false;
      const t2 = this._atg;
      ax = this._ax; ay = this._ay; vx = this._avx; vy = this._avy;
      if (Fi.sv[i] < D.count) { // its mark gone in the middle of a breath: it carries on at another only if that is in front of it (else the breath ends there)
        let off = Math.atan2(ay - y, ax - x) - Fi.hd[i]; off -= Math.round(off / (2 * Math.PI)) * 2 * Math.PI;
        if (Math.abs(off) > D.neck) return false;
      }
      Fi.ft[i] = t2 ? t2.id : -1; if (t2) { Fi.lx[i] = ax - t2.x; Fi.ly[i] = ay - t2.y; }
    }
    const dist = Math.hypot(ax - x, ay - y), t = Math.min(dist / D.fire, 2), a0 = Math.atan2(ay + vy * t - y, ax + vx * t - x);
    const n = D.count - Fi.sv[i], way = Fi.at[i] & 1 ? 1 : -1;
    const ang = a0 + way * D.cone * ((n + 0.5) / D.count * 2 - 1) + (this.rng() - 0.5) * 0.08;
    // its jaws: the neck turns towards the mark as far as it can
    const head = Fi.hd[i];
    let da = ang - head; da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
    const na = head + Math.max(-D.neck, Math.min(D.neck, da)), reach = Math.max(0, Math.min(D.mouth, dist - 4));
    const mx = x + Math.cos(na) * reach, my = y + Math.sin(na) * reach;
    const life = Math.round((D.range * 1.3) / D.fire / DT), k = this.kSummon(Fi.own[i]);
    this.dmgBy = team; this.dmgW = BT.DRAGON; this.dmgSrc = Fi.own[i];
    const step = 170 + Math.floor(this.rng() * 61), v = (D.fire * step) / 200; // 85–115% of its speed, in the replay's steps
    const rec = this.shotStart(K_FIRE, team, mx, my, ang, false, step);
    this.addProjectile(K_FIRE, BT.DRAGON, mx, my, Math.cos(ang) * v, Math.sin(ang) * v, life, Fi.own[i], team, -1, D.damage * k, 0, rec);
    return true;
  }

  /**
   * A witch horror rakes with her claws (owner, 11 Dec 2026: "she should attack with her claws rapidly in melee range doing high
   * damage to a single block with each strike"; third round: bursts of WITCH.burst while standing still): each strike at the first block in a straight line toward a block of the
   * ship she's at within WITCH.range (strikeLine: never one behind another), all of WITCH.damage on that one block; else an enemy
   * fighter or horror in reach. Beam kind 8.
   */
  witchClaw(i) {
    const Fi = this.Fi, W = WITCH, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = W.range, k = this.kSummon(Fi.own[i]);
    this.dmgBy = team; this.dmgW = BT.WITCH; this.dmgSrc = Fi.own[i];
    // Each strike of a burst at a different block (owner, 11 Dec 2026: "she can attack 5 different blocks with her 5 attacks"): the
    // strikes sweep across the stretch of hull in front of her, left and right in turn, and a block already struck in this burst is
    // passed over for another (up to 4 more tries) even if it still stands.
    const n = W.burst - Fi.sv[i], hit = this.witchHit || (this.witchHit = new Map());
    let seen = hit.get(Fi.uid[i]);
    if (!seen || n === 0) { seen = []; hit.set(Fi.uid[i], seen); }
    let found = false;
    const tg = this.byId[Fi.target[i]], gap = tg && !tg.dead ? Math.max(2, this.hullGap(tg, x, y)) : 10;
    for (let tr = 0; tr < 6 && !found; tr++) {
      // blocks to the side of straight ahead: this strike's place in the sweep first, then nearer the middle, then anywhere in reach
      const side = tr === 0 ? WITCH_SPREAD[n % WITCH_SPREAD.length] : tr < 3 ? WITCH_SPREAD[n % WITCH_SPREAD.length] * (0.6 - 0.3 * tr) + (this.rng() - 0.5) : (this.rng() - 0.5) * 6;
      if (!this.strikeLine(i, r, tr === 5 ? null : Math.atan2(side, gap))) continue;
      found = true;
      for (let q = 0; q < seen.length; q += 2) if (seen[q] === this.hitE.id && seen[q + 1] === this.hitCell && this.hitE.hp[this.hitCell] > 0) { found = false; break; }
    }
    if (found) {
      const o = this.hitE, hx = this._hx, hy = this._hy;
      seen.push(o.id, this.hitCell);
      if (this.canDamage(o, team) && (o.kind !== SHIP || !this.fr[(team << 4) | o.team])) this.damageCell(o, this.hitCell, W.damage * k);
      this.recBeam(x, y, hx, hy, team, 8, 1, null, o);
      return true;
    }
    const j = this.nearestFighter(x, y, r, team);
    if (j < 0) return false;
    this.hurtFighter(j, W.damage * k);
    this.recBeam(x, y, Fi.x[j], Fi.y[j], team, 8, 1);
    return true;
  }

  /**
   * A witch horror in a burst at a ship (owner, 13 Dec 2026: "you can change the mechanics of how she attacks or moves to suit your new
   * better animations"): during the wind-up she leaps at the nearest stretch of its hull (WITCH.leap blocks/s) until her middle is
   * WITCH.cling off it, then holds on: her place is kept in the ship's own frame (Fi.lx, Fi.ly; Fi.at = its id + 1), so she is carried
   * along as it flies and turns, facing the hull, and she creeps in after the blocks she tears away. Sets her position for this tick
   * and returns true; false when there's no hull to hold (the ship gone, or she's striking at fighters): she stands still as before.
   */
  witchHold(i) {
    const Fi = this.Fi, W = WITCH, tg = this.byId[Fi.target[i]];
    if (!tg || tg.dead || tg.kind !== SHIP || this.fr[(Fi.team[i] << 4) | tg.team]) { Fi.at[i] = 0; return false; }
    let x = Fi.x[i], y = Fi.y[i];
    const held = Fi.at[i] === tg.id + 1;
    if (held) { x = tg.x + Fi.lx[i] * tg.c - Fi.ly[i] * tg.s; y = tg.y + Fi.lx[i] * tg.s + Fi.ly[i] * tg.c; }
    const box = this.hullGap(tg, x, y), nx = this._hnx, ny = this._hny;
    if (!held && box > W.range) return false; // too far to leap (a burst begun at a fighter)
    // How far off the block straight in front of her is: a small ship's "hull" (hullGap) is the box round its blocks, and its real
    // outline can lie blocks inside that (a stepped bow, a notch), so she'd stop short and strike with her arms at full stretch.
    let g = box;
    const far = W.range + W.cling;
    if (this.sweep(x, y, x - nx * far, y - ny * far, -1) && this.hitE === tg && this.hitT * far > g) g = this.hitT * far;
    // ...but never so deep into the box that her body would be among its blocks
    const d = g > W.cling ? Math.max(0, Math.min((held ? W.creep : W.leap) * DT, g - W.cling, box - WITCH_BOX)) : 0;
    x -= nx * d; y -= ny * d;
    if (held || g - d <= W.cling + 1e-6 || box - d <= WITCH_BOX + 1e-6) { // on the hull: remember her place on it
      const dx = x - tg.x, dy = y - tg.y;
      Fi.lx[i] = dx * tg.c + dy * tg.s; Fi.ly[i] = -dx * tg.s + dy * tg.c; Fi.at[i] = tg.id + 1;
    }
    Fi.x[i] = x; Fi.y[i] = y;
    const sp = W.speed * W.still; // her heading is her velocity's: facing the hull, barely moving
    Fi.vx[i] = -nx * sp; Fi.vy[i] = -ny * sp;
    if (Fi.at[i] === tg.id + 1) this.witchGrip(i, tg, nx, ny, !held);
    return true;
  }

  /**
   * What a witch horror holds on to the hull with (owner, 13 Dec 2026: holding on with nothing "looks like she is breaking physics,
   * could she hold on to the ship with something maybe two long bony appendages"): one block of the ship to her left and one to her
   * right, the first a line WITCH_GRIP either side of straight ahead of her meets (never the block the other holds or one beside it). Each is recorded as a beam of kind 11 from her to
   * that block (hit 1 = her left, 0 = her right), which the viewer draws as her two appendages hooked in there; a block she holds
   * that is destroyed is let go and another found (looked for at most every 0.3 s). For looks only: it changes nothing in the battle.
   */
  witchGrip(i, tg, nx, ny, fresh) {
    const Fi = this.Fi, uid = Fi.uid[i], x = Fi.x[i], y = Fi.y[i], G = this.witchGrips || (this.witchGrips = new Map());
    let g = G.get(uid);
    if (fresh || !g || g[0] !== tg.id) { g = [tg.id, -1, -1, 0, 0]; G.set(uid, g); } // the ship, the block each appendage holds, the tick each may look again
    const base = Math.atan2(-ny, -nx), far = WITCH.hook; // as far as an appendage reaches from her middle
    for (let s = 0; s < 2; s++) {
      if ((g[1 + s] >= 0 && tg.hp[g[1 + s]] > 0) || this.now < g[3 + s]) continue;
      g[1 + s] = -1; g[3 + s] = this.now + 3;
      for (const off of WITCH_GRIP) {
        const a = base + (s ? -off : off), x1 = x + Math.cos(a) * far, y1 = y + Math.sin(a) * far;
        if (!this.sweep(x, y, x1, y1, -1) || this.hitE !== tg) continue;
        const o = g[2 - s], c = this.hitCell; // not the block her other appendage holds, nor one right beside it
        if (o >= 0 && Math.abs(o % tg.w - c % tg.w) < 3 && Math.abs(((o / tg.w) | 0) - ((c / tg.w) | 0)) < 3) continue;
        g[1 + s] = this.hitCell;
        this.recBeam(x, y, x + (x1 - x) * this.hitT, y + (y1 - y) * this.hitT, Fi.team[i], 11, s ? 0 : 1, null, tg);
        break;
      }
    }
  }

  /** A witch horror's burst is over: she lets go of the hull and sets off along it, the way she circles, bent a little outward. */
  witchLetGo(i) {
    const Fi = this.Fi, tg = this.byId[Fi.target[i]], held = Fi.at[i] > 0;
    Fi.at[i] = 0;
    if (this.witchGrips) this.witchGrips.delete(Fi.uid[i]);
    if (!held || !tg || tg.dead) return;
    this.hullGap(tg, Fi.x[i], Fi.y[i]);
    const a = Math.atan2(-this._hny, -this._hnx) + (Fi.rec[i] & 1 ? 1 : -1) * (Math.PI / 2 + 0.3);
    Fi.vx[i] = Math.cos(a) * WITCH.speed; Fi.vy[i] = Math.sin(a) * WITCH.speed;
  }

  /**
   * Can a witch horror start a burst of claw strikes: the hull of the ship she's after within WITCH.range of her, or an enemy fighter
   * or horror that close (owner, 11 Dec 2026, third round: "i don't want her to a have a ranged attack anymore just a quick 5 melee
   * strike whilst standing still").
   */
  witchNear(i) {
    const Fi = this.Fi, x = Fi.x[i], y = Fi.y[i], r = WITCH.range, tg = this.byId[Fi.target[i]];
    if (tg && !tg.dead && tg.kind === SHIP && !this.fr[(Fi.team[i] << 4) | tg.team] && this.hullGap(tg, x, y) <= r - 1) return true;
    return this.nearestFighter(x, y, r, Fi.team[i]) >= 0;
  }

  /**
   * An angel gives a white shield (owner, 11 Dec 2026: "she can give ships a shield that glows white instead of blue it has no
   * recharge and the same hitpoints as a single shield generator, her ability to give a shield to a ship recharges though";
   * answers: every 60 s, to "The ship taking most damage"): of the friendly ships within ANGEL.aura, the one hit hardest over
   * about the last ANGEL.hurtWin s that has no creature's gift on it (owner, 12 Dec 2026: "the angel doesn't top up a ship it will pick
   * a new one": no white shield left, no dragon's fury, no witch's curse). It gets a full white shield (ANGEL.shield). Recorded as beam kind 7 (a ray of light from her) and the shield's level
   * (wsT/wsEnt/wsV). False if nobody near her has been hit lately: she tries again a second later.
   */
  angelGrace(i) {
    const Fi = this.Fi, A = ANGEL, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = A.aura;
    let best = null, bs = 0;
    this.grid.queryBox(x - r, y - r, x + r, y + r, (o) => {
      if (o.kind !== SHIP || o.dead || o.ang === null || !this.fr[(team << 4) | o.team]) return;
      if ((o.x - x) ** 2 + (o.y - y) ** 2 > (r + o.radius) ** 2) return;
      const h = this.hurtOf(o);
      if (h <= 1 || o.ang[ANG_W] > 0 || o.ang[ANG_FX] !== 0) return; // one creature's gift a ship (owner, 12 Dec 2026): never one with a white shield left, a dragon's fury or a witch's curse
      if (h > bs) { bs = h; best = o; }
    });
    if (!best) return false;
    best.ang[ANG_W] = A.shield;
    this.recWhite(best, true);
    this.recBeam(x, y, best.x, best.y, team, 7, 1, null, best);
    return true;
  }

  /**
   * A dragon gives fury, a witch a curse (owner, 12 Dec 2026: "make the dragon one give an effect to a allied ship increasing its
   * damage by 30% for the rest of the battle with the same cooldown as the angel ability and the witch ability would be to decrease
   * the damage of an enemy ship by 30% same cooldown no ship can have more than one creature buff it's just not targeted if it already
   * has one"; answer: the hardest hitters). Of the ships within SUPPORT.*.aura of it (a dragon: its own side and allies; a witch: the
   * enemy) with no creature's gift on them, the one that dealt the most damage to enemy ships lately (dealtOf). Its dmgK × mult for
   * the rest of the battle. Recorded as beam kind 9 (fury) / 10 (curse) to it and an effect record (fxT / fxEnt / fxK 1 or 2).
   * False if nobody fits: it tries again a second later.
   */
  creatureBoon(i) {
    const Fi = this.Fi, dragon = Fi.hor[i] === 3, S = dragon ? SUPPORT.dragon : SUPPORT.witch, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = S.aura;
    let best = null, bs = 1;
    this.grid.queryBox(x - r, y - r, x + r, y + r, (o) => {
      if (o.kind !== SHIP || o.dead || o.ang === null || !o.weapons.length || this.routedTeams[o.team]) return;
      if (dragon !== !!this.fr[(team << 4) | o.team]) return; // fury for friends, a curse for enemies
      if (o.ang[ANG_W] > 0 || o.ang[ANG_FX] !== 0) return; // one creature's gift a ship
      if ((o.x - x) ** 2 + (o.y - y) ** 2 > (r + o.radius) ** 2) return;
      const d = this.dealtOf(o);
      if (d > bs) { bs = d; best = o; }
    });
    if (!best) return false;
    const a = best.ang;
    a[ANG_FX] = dragon ? 1 : 2; a[ANG_FK] = S.mult;
    best.dmgK *= S.mult;
    const R = this.R;
    R.fxT.push(this.now); R.fxEnt.push(best.id); R.fxK.push(a[ANG_FX]);
    this.recBeam(x, y, best.x, best.y, team, dragon ? 9 : 10, 1, null, best);
    return true;
  }

  /** Damage ship e has dealt to enemy ships lately (fades over SUPPORT.dealWin s): what dragons and witches go by. */
  dealtOf(e) {
    const a = e.ang;
    if (a === null) return 0;
    return a[ANG_D] * Math.exp(-((this.now - a[ANG_DT]) * DT) / SUPPORT.dealWin);
  }

  /** Damage ship e has taken lately (fades over ANGEL.hurtWin s): what an angel goes by. */
  hurtOf(e) {
    const a = e.ang;
    if (a === null) return 0;
    return a[ANG_H] * Math.exp(-((this.now - a[ANG_HT]) * DT) / ANGEL.hurtWin);
  }

  /** Record a ship's white shield level (0..255 of ANGEL.shield) when it has moved enough since the last record (or `force`). */
  recWhite(e, force = false) {
    const a = e.ang, q = Math.round((255 * Math.max(0, a[ANG_W])) / ANGEL.shield);
    if (q === a[ANG_WQ]) return;
    const edge = q === 0 || q === 255 || a[ANG_WQ] <= 0;
    if (!force && !edge && (Math.abs(q - a[ANG_WQ]) < 4 || this.now - a[ANG_QT] < 3)) return;
    const R = this.R;
    R.wsT.push(this.now); R.wsEnt.push(e.id); R.wsV.push(q);
    a[ANG_WQ] = q; a[ANG_QT] = this.now;
  }

  /** A rift engine lost a block: once RIFT_POP.after are gone the whole engine detonates. */
  popRift(e, i) {
    let w = null;
    for (const o of e.weapons) if (o.type === BT.RIFT && !o.popped && o.cells.includes(i)) { w = o; break; }
    if (!w) return;
    let lost = 0;
    for (const c of w.cells) if (e.hp[c] <= 0) lost++;
    if (lost < RIFT_POP.after) return;
    w.popped = true;
    this.killCells(e, w.cells);
    const x = e.x + w.lx * e.c - w.ly * e.s, y = e.y + w.lx * e.s + w.ly * e.c;
    this.recExplosion(x, y, 12); // 12: rift engine detonating
    this.voidDmg = true; this.blast(x, y, RIFT_POP.radius, RIFT_POP.damage, -1, true); this.voidDmg = false;
  }

  /**
   * Flak cannon (owner, 21 Nov 2026: "fire once every 2-3 seconds and at random space between heavy
   * concentrations of enemy ships with no primary projectile, just fire then flak burst… meant to take
   * out large quantities of weak back line ships that just don't die because other weapons can't
   * reach them"). No shell: the burst goes off at once, in open space between enemy ships.
   * Picks from up to FLAK_PICKS random armed enemy ships in range it can bear on: score = how lightly
   * armoured it is (`light`) × how many enemy ships are packed round it (`crowd`), halved if another
   * burst went for it in the last FLAK_RECENT ticks (so hundreds of flak guns spread out), × random.
   * The burst lands at a random spot on the line between it and its nearest neighbour (`crowdN`), or
   * just off its hull if it has none, moved out of any hull it falls on. With no ship to shoot it
   * bursts among enemy fighters. Returns false if there was nothing to fire at.
   */
  fireFlak(e, w, wx, wy, W) {
    const pool = this.foeArmed[e.team], r2 = W.range * W.range, n = pool.length;
    let tg = null, bs = 0, ax = 0, ay = 0;
    if (this.fFoe[e.team] && this.flakSwarm(e, w, wx, wy, W)) { ax = this._sx; ay = this._sy; } // a fighter swarm first
    else {
    for (let k = 0, tries = 0; k < FLAK_PICKS && tries < FLAK_PICKS * 3 && n; tries++) {
      const o = pool[(this.rng() * n) | 0];
      if (o.dead) continue;
      const d2 = (o.x - wx) ** 2 + (o.y - wy) ** 2;
      let px, py;
      // Its middle only when the whole hull is in range. Owner, 22 Dec 2026 ("flak cannons were targeting a spot in front of the
      // aegis shooting at nothing"): a giant whose middle was in range but not all of it was aimed at its middle, and bursts walked
      // toward that point; an Aegis is hollow there, so once the ships round it were gone about half its bursts went off in the
      // empty courtyard 40-50 blocks from any block. Now it aims at a live block in range, as for a giant whose middle is out of range.
      if (d2 <= r2 && (o.radius < 12 || Math.sqrt(d2) + o.radius + FLAK_STAND[1] <= W.range)) { px = o.x; py = o.y; }
      else {
        if (o.radius < 12 || Math.sqrt(d2) - o.radius > W.range || !this.aimInRange(o, wx, wy, r2)) continue;
        px = this._ax; py = this._ay;
      }
      k++;
      if (this.now - o.crowdT >= FLAK_CROWD_EVERY) this.countCrowd(o);
      let sc = (o.light + 0.05) * (1 + o.crowd) * (0.6 + 0.8 * this.rng());
      if (this.now - o.flakIn < FLAK_RECENT) sc *= 0.4;
      if (!(W.shieldMult > 0) && (o.shield > 0 || (o.ang !== null && o.ang[ANG_W] > 0))) sc *= 0.02; // its shield is up: flak can't hurt it (13 Dec 2026)
      if (sc <= bs || !this.bears(e, w, wx, wy, px, py)) continue;
      tg = o; bs = sc; ax = px; ay = py;
    }
    if (tg) {
      // Where to burst. Start from a spot between it and its nearest neighbour (or, alone, a spot
      // toward the gun from the point aimed at), then walk from there toward one of its real blocks
      // and burst just short of the first hull met (owner, 22 Nov 2026: bursts placed by the
      // target's size often went off in empty space next to big or long ships, 37% of them
      // against titans; now they land FLAK_STAND blocks off a hull).
      // Owner, 28 Nov 2026 ("flak isn't hitting in empty spaces between ships… I want flak to look like
      // it's randomly exploding around ships like in the movies"): bursts now go off FLAK_STAND 4-16
      // blocks off the hull (was 2-6, so the fireball sat on the hull), and a lone target is approached
      // from any side, not only the gun's. Distances are from the hull, so it's the same for a frigate
      // and an Aegis citadel. Every burst still reaches the hull: radius 20 > 16.
      const nb = tg.crowdN >= 0 ? this.byId[tg.crowdN] : null, whole = Math.hypot(tg.x - wx, tg.y - wy) + tg.radius + FLAK_STAND[1] <= W.range;
      const stand = FLAK_STAND[0] + (FLAK_STAND[1] - FLAK_STAND[0]) * this.rng(), sc = W.scatter || 0;
      let sx, sy, bx, by;
      if (nb && !nb.dead) {
        const u = 0.3 + 0.4 * this.rng();
        sx = tg.x + (nb.x - tg.x) * u; sy = tg.y + (nb.y - tg.y) * u;
      } else {
        // Alone: from a random side; a ship only partly in range (a giant), from the gun's half.
        const g = Math.atan2(wy - tg.y, wx - tg.x), a = whole ? this.rng() * 2 * Math.PI : g + (this.rng() - 0.5) * Math.PI;
        const off = tg.radius + FLAK_STAND[1] + 4;
        sx = tg.x + Math.cos(a) * off; sy = tg.y + Math.sin(a) * off;
      }
      sx += (this.rng() * 2 - 1) * sc; sy += (this.rng() * 2 - 1) * sc;
      if (whole) [bx, by] = this.aimPoint(tg); else { bx = ax; by = ay; } // ax/ay: a block of it in range
      const L = Math.hypot(bx - sx, by - sy);
      ax = sx; ay = sy;
      if (L > 0.5 && !this.blockAt(sx, sy)) {
        const ux = (bx - sx) / L, uy = (by - sy) / L;
        let d = Math.max(0, L - 400); // a giant: start no more than 400 blocks out
        // Only the target's own blocks stop the walk (22 Dec 2026: it stopped at any block, so late in a battle round an Aegis a burst
        // could go off beside a friendly hull or a piece of debris, hurting nothing), half a block a step so a lone block isn't stepped over.
        for (; d < L; d += 0.5) if (this.liveBlockOf(tg, sx + ux * d, sy + uy * d)) break;
        const back = d - stand; // may be behind the start spot: further out into open space
        ax = sx + ux * back; ay = sy + uy * back;
      }
      tg.flakIn = this.now;
    } else {
      if (!this.fFoe[e.team]) return false;
      const j = this.nearestFighter(wx, wy, W.range, e.team, e, w);
      if (j < 0) return false;
      ax = this.Fi.x[j]; ay = this.Fi.y[j];
    }
    }
    const ang = Math.atan2(ay - wy, ax - wx);
    if (this.ownHullInWay(e, w, wx, wy, ang, W.range)) return false;
    // Never inside a hull: try a few spots round it, then walk back toward the gun.
    if (this.blockAt(ax, ay)) {
      let ok = false;
      for (let t = 0; t < 6 && !ok; t++) {
        const r = 4 + t * 3, a = this.rng() * 2 * Math.PI, px = ax + Math.cos(a) * r, py = ay + Math.sin(a) * r;
        if (!this.blockAt(px, py)) { ax = px; ay = py; ok = true; }
      }
      if (!ok) {
        const d = Math.hypot(ax - wx, ay - wy) || 1, ux = (wx - ax) / d, uy = (wy - ay) / d;
        for (let s = 1; s < d && this.blockAt(ax, ay); s++) { ax += ux; ay += uy; }
      }
    }
    this.recExplosion(wx, wy, 10); // 10: muzzle flash at the gun
    this.flakBurst(ax, ay, e.team, e.id, W);
    this.recExplosion(ax, ay, 6); // 6: flak burst
    return true;
  }

  /**
   * Flak's fighter-swarm pick (owner, 6 Dec 2026, 3.0): looks at up to FLAK_FPICKS random enemy fighters within
   * range, counts the enemy fighters within 0.6 × W.radius of each, and takes the biggest group whose middle the
   * gun bears on. If that group has FLAK_SWARM_MIN or more, sets _sx/_sy (its middle) and returns true.
   */
  flakSwarm(e, w, wx, wy, W) {
    const Fi = this.Fi, n = Fi.n, r2 = W.range * W.range, team = e.team, q = W.radius * 0.6, q2 = q * q;
    let best = 0, bc = 0, bx = 0, by = 0;
    for (let k = 0, tries = 0; k < FLAK_FPICKS && tries < FLAK_FPICKS * 4 && n; tries++) {
      const j = (this.rng() * n) | 0;
      if (Fi.hp[j] <= 0 || !this.fighterFoe(j, team)) continue;
      const x = Fi.x[j], y = Fi.y[j];
      if ((x - wx) ** 2 + (y - wy) ** 2 > r2) continue;
      k++;
      let c = 0, sx = 0, sy = 0;
      this.fgrid.queryBox(x - q, y - q, x + q, y + q, (o) => {
        const i = o.i;
        if (Fi.hp[i] <= 0 || !this.fighterFoe(i, team)) return;
        const dx = Fi.x[i] - x, dy = Fi.y[i] - y;
        if (dx * dx + dy * dy > q2) return;
        c++; sx += Fi.x[i]; sy += Fi.y[i];
      });
      const sc = c * (0.8 + 0.4 * this.rng());
      if (!c || sc <= best) continue;
      const cx = sx / c, cy = sy / c;
      if (!this.bears(e, w, wx, wy, cx, cy)) continue;
      best = sc; bc = c; bx = cx; by = cy;
    }
    if (bc < FLAK_SWARM_MIN) return false;
    this._sx = bx; this._sy = by;
    return true;
  }

  /**
   * True if a live block of e lies on the line from (gx, gy) (the burst, in e's grid) to block (i, j),
   * d blocks apart: the shrapnel stops on the first block it meets, so that block is hidden. Steps back
   * from the block toward the burst every half block, until it leaves the grid or reaches the burst.
   */
  flakHidden(e, gx, gy, i, j, d) {
    const cx = i + 0.5, cy = j + 0.5, n = Math.floor(d * 2), ux = (gx - cx) / d, uy = (gy - cy) / d;
    const w = e.w, h = e.h, types = e.types, hp = e.hp, self = j * w + i;
    for (let k = 1; k < n; k++) {
      const x = cx + ux * k * 0.5, y = cy + uy * k * 0.5;
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const q = (y | 0) * w + (x | 0);
      if (q !== self && types[q] && hp[q] > 0) return true;
    }
    return false;
  }

  /** Enemy ships packed round o (centres within FLAK_CROWD_R of its hull) and the nearest of them. */
  countCrowd(o) {
    const R = o.radius + FLAK_CROWD_R;
    let n = 0, best = Infinity, bid = -1;
    this.grid.queryBox(o.x - R, o.y - R, o.x + R, o.y + R, (q) => {
      if (q === o || q.dead || q.kind !== SHIP || q.team !== o.team) return false;
      const d2 = (q.x - o.x) ** 2 + (q.y - o.y) ** 2;
      if (d2 > R * R) return false;
      n++;
      if (d2 < best) { best = d2; bid = q.id; }
      return false;
    });
    o.crowd = n; o.crowdN = bid; o.crowdT = this.now;
  }

  /**
   * A flak burst at (x, y) (21 Nov 2026, owner: "in real life you can't really see the flak
   * projectiles, only the explosions… meant to take out large quantities of weak back line ships"):
   * every enemy block within W.radius takes W.damage × (1 − d / radius), linear so the whole cloud
   * hurts; shields take W.shieldMult of it, enemy fighters in it take the same. Friends are never hurt;
   * wrecks are (like a missile blast). Thin blocks near it die (frame 45 hp within ~7 blocks at 80
   * peak), heavy armour shrugs it off, so it guts packed swarms of small ships and scratches big
   * armoured hulls. Before this it threw shrapnel rays (14-21 Nov), and most pieces flew off into
   * empty space between small ships: in a test against 222 back-line missile boats 58% of pieces
   * hit nothing and each boat took ~1,400 damage to kill.
   */
  flakBurst(x, y, team, owner, W) {
    this.dmgBy = team;
    const k = this.kOf(owner), R = W.radius, peak = W.damage * k, sm = W.shieldMult, hit = this._flakHit || (this._flakHit = []);
    hit.length = 0;
    this.grid.queryBox(x - R, y - R, x + R, y + R, (e) => { if (!e.dead && !e.retired && e.id !== owner) hit.push(e); });
    for (const e of hit) {
      if (!this.canDamage(e, team)) continue;
      const dx = x - e.x, dy = y - e.y;
      if (dx * dx + dy * dy > (R + e.radius) ** 2) continue;
      const gx = dx * e.c + dy * e.s + e.w * 0.5, gy = -dx * e.s + dy * e.c + e.h * 0.5, w = e.w, h = e.h;
      // The hull's outer blocks only (28 Dec 2026; a player's idea, Alex: a "frontier"). The three blocks beside this one on the burst's
      // side all live = the line to the burst starts through one of them, so flakHidden would say hidden: skipped on three
      // reads, before any distance or line. And only the part of each row inside the circle. The same blocks take the same damage.
      for (let j = Math.max(0, Math.floor(gy - R - 0.5)), j1 = Math.min(h - 1, Math.ceil(gy + R)); j <= j1; j++) {
        const oy = j + 0.5 - gy, half = R * R - oy * oy;
        if (half <= 0) continue;
        const hx = Math.sqrt(half), sy = oy > 0 ? -1 : 1, edge = j + sy < 0 || j + sy >= h;
        for (let i = Math.max(0, Math.floor(gx - hx - 0.5)), i1 = Math.min(w - 1, Math.ceil(gx + hx)); i <= i1; i++) {
          const c = j * w + i, types = e.types, hp = e.hp; // read afresh: damageCell may give the hull its own (ownHull)
          if (!types[c] || hp[c] <= 0) continue;
          const ox = i + 0.5 - gx, sx = ox > 0 ? -1 : 1;
          if (!edge && i + sx >= 0 && i + sx < w && ox * ox + oy * oy > 2.3) {
            const a = c + sx, b = c + sy * w, q = b + sx;
            if (hp[a] > 0 && hp[b] > 0 && hp[q] > 0 && types[a] && types[b] && types[q]) continue;
          }
          const d = Math.hypot(ox, oy);
          if (d >= R) continue;
          // The first block on each line from the burst takes the full damage, no drop-off; blocks behind
          // it are shielded (owner, 21 Nov 2026: "does 40 damage to the first block in its explosion
          // radius so all blocks block all damage but no damage drop-off").
          if (d > 1 && this.flakHidden(e, gx, gy, i, j, d)) continue;
          const dmg = peak * (FRAG_VS[e.types[c]] ?? 1);
          if (dmg > 0) this.damageCell(e, c, Math.min(dmg, e.hp[c]), sm);
        }
      }
    }
    if (this.fobjs.length && this.fFoe[team]) {
      const Fi = this.Fi;
      this.fgrid.queryBox(x - R, y - R, x + R, y + R, (o) => {
        const j = o.i;
        if (Fi.hp[j] <= 0 || !this.fighterFoe(j, team)) return;
        const d = Math.hypot(Fi.x[j] - x, Fi.y[j] - y);
        if (d < R) this.hurtFighter(j, (W.fighterDamage ?? W.damage) * k);
      });
    }
  }

  /** Try a few random live blocks of a big target for one within range (sets _ax, _ay). */
  aimInRange(tg, wx, wy, r2) {
    // A big hull: random picks anywhere on it are nearly always out of a short-range gun's reach
    // (and ships now fly inside hollow fortresses, so hundreds of guns try every tick). Pick
    // squares near the gun instead, using the tile map, then a live block in that square.
    if (tg.tiles) {
      const r = Math.sqrt(r2), dx = wx - tg.x, dy = wy - tg.y;
      const gx = dx * tg.c + dy * tg.s + tg.w / 2, gy = -dx * tg.s + dy * tg.c + tg.h / 2;
      for (let tries = 0; tries < 8; tries++) {
        const px = Math.floor(gx + (this.rng() * 2 - 1) * r), py = Math.floor(gy + (this.rng() * 2 - 1) * r);
        if (px < 0 || py < 0 || px >= tg.w || py >= tg.h || !tg.tiles[((py / TILE) | 0) * tg.tw + ((px / TILE) | 0)]) continue;
        const x0 = px - (px % TILE), y0 = py - (py % TILE);
        for (let k = 0; k < TILE * TILE; k++) {
          const cx = x0 + (k % TILE), cy = y0 + ((k / TILE) | 0);
          if (cx >= tg.w || cy >= tg.h) continue;
          const ci = cy * tg.w + cx;
          if (!tg.types[ci] || tg.hp[ci] <= 0) continue;
          const lx = cx + 0.5 - tg.w / 2, ly = cy + 0.5 - tg.h / 2;
          const x = tg.x + lx * tg.c - ly * tg.s, y = tg.y + lx * tg.s + ly * tg.c;
          if ((x - wx) ** 2 + (y - wy) ** 2 <= r2) { this._ax = x; this._ay = y; return true; }
          break;
        }
      }
      return false;
    }
    for (let tries = 0; tries < 8; tries++) {
      const ci = (this.rng() * tg.types.length) | 0;
      if (!tg.types[ci] || tg.hp[ci] <= 0) continue;
      const lx = (ci % tg.w) + 0.5 - tg.w / 2, ly = ((ci / tg.w) | 0) + 0.5 - tg.h / 2;
      const x = tg.x + lx * tg.c - ly * tg.s, y = tg.y + lx * tg.s + ly * tg.c;
      if ((x - wx) ** 2 + (y - wy) ** 2 <= r2) { this._ax = x; this._ay = y; return true; }
    }
    const [x, y] = this.aimPoint(tg); // a few more chances on badly damaged hulls
    if ((x - wx) ** 2 + (y - wy) ** 2 <= r2 && (x !== tg.x || y !== tg.y)) { this._ax = x; this._ay = y; return true; }
    return false;
  }

  /**
   * A random live block of the target, so hits spread over the hull. Never a destroyed block:
   * aiming into a hole sent shots through the wreck at whatever was behind it.
   */
  aimPoint(tg) {
    const n = tg.types.length;
    let ci = -1;
    for (let tries = 0; tries < 6 && ci < 0; tries++) {
      const c = (this.rng() * n) | 0;
      if (tg.types[c] && tg.hp[c] > 0) ci = c;
    }
    if (ci < 0) { // badly damaged: walk from a random cell to the next live one
      const s0 = (this.rng() * n) | 0;
      if (n < 4096) { for (let k = 0; k < n; k++) { const c = (s0 + k) % n; if (tg.types[c] && tg.hp[c] > 0) { ci = c; break; } } }
      else {
        ci = this.nextLive(tg, s0);
        if (REFIT_CHECK) { let w = -1; for (let k = 0; k < n; k++) { const c = (s0 + k) % n; if (tg.types[c] && tg.hp[c] > 0) { w = c; break; } } if (w !== ci) throw new Error(`nextLive ${ci} but the walk finds ${w}`); }
      }
      if (ci < 0) return [tg.x, tg.y];
    }
    const lx = (ci % tg.w) + 0.5 - tg.w / 2, ly = ((ci / tg.w) | 0) + 0.5 - tg.h / 2;
    return [tg.x + lx * tg.c - ly * tg.s, tg.y + lx * tg.s + ly * tg.c];
  }


  /**
   * The first live block of a big hull at or after cell s0 (round to the start again), or -1: what aimPoint's walk finds, without
   * walking a mostly empty 400,000-cell grid for every shot (27 Dec 2026, Rhodehedron Gardens: 9,700 ships firing at one shot-up
   * giant spent a seventh of the battle's time in that walk). A list of the hull's live cells in order is kept per hull; blocks only
   * ever die, so an old list still holds every live cell: the search starts in it and skips the ones lost since. Made again
   * when a third of it has died.
   */
  nextLive(tg, s0) {
    const M = this._liveCells || (this._liveCells = new WeakMap());
    let L = M.get(tg);
    const types = tg.types, hp = tg.hp;
    if (!L || L.len !== types.length || tg.alive * 3 < L.n * 2) {
      const n = types.length;
      let c = 0;
      for (let i = 0; i < n; i++) if (types[i] && hp[i] > 0) c++;
      const a = new Int32Array(c);
      c = 0;
      for (let i = 0; i < n; i++) if (types[i] && hp[i] > 0) a[c++] = i;
      L = { a, n: c, len: n };
      M.set(tg, L);
    }
    const a = L.a, n = L.n;
    if (!n) return -1;
    let lo = 0, hi = n; // the first entry >= s0
    while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < s0) lo = m + 1; else hi = m; }
    for (let k = 0; k < n; k++) { const c = a[(lo + k) % n]; if (types[c] && hp[c] > 0) return c; }
    return -1;
  }

  /** Point defence: nearest enemy missile in range first, otherwise an enemy ship that close. */
  firePD(e, w, wx, wy, W) {
    this.dmgBy = e.team;
    const P = this.P, r = W.range;
    let best = -1, bd = r * r;
    // Enemy missiles near the ship are gathered once per tick and shared by all its PD blocks.
    if (e._threatTick !== this.now) {
      e._threatTick = this.now;
      const list = e._threats, R = e.radius + r;
      list.length = 0;
      if (this.mobjs.length) this.mgrid.queryBox(e.x - R, e.y - R, e.x + R, e.y + R, (o) => { if (!this.fr[(e.team << 4) | P.team[o.i]]) list.push(o.i); });
    }
    for (const i of e._threats) {
      if (P.hp[i] <= 0) continue;
      const d = (P.x[i] - wx) ** 2 + (P.y[i] - wy) ** 2;
      if (d < bd && this.bears(e, w, wx, wy, P.x[i], P.y[i])) { bd = d; best = i; }
    }
    if (best >= 0) {
      const tx = P.x[best], ty = P.y[best];
      // An enemy ship in the way soaks the burst instead. Allied ships don't (owner, 13 Nov 2026:
      // point defence shoots through its own and allied ships at missiles, as it does at fighters).
      if (this.sweep(wx, wy, tx, ty, e.id) && this.hitT < 0.97 && !this.fr[(e.team << 4) | this.hitE.team]) {
        if (this.canDamage(this.hitE, e.team)) this.damageCell(this.hitE, this.hitCell, W.damage * e.dmgK);
        this.recBeam(wx, wy, wx + (tx - wx) * this.hitT, wy + (ty - wy) * this.hitT, e.team, 1, 1, e, this.hitE);
      } else {
        const was = P.hp[best];
        P.hp[best] -= W.missileDamage * e.dmgK;
        if (was > 0 && P.hp[best] <= 0) this.wStat[(e.team * W_TYPES + BT.PD) * 3 + 2]++;
        this.recBeam(wx, wy, tx, ty, e.team, 1, 1, e, null);
      }
      return true;
    }
    // No missile: enemy fighters come before ships (owner, Nov 2026), within the same 80.
    const j = this.nearestFighter(wx, wy, r, e.team, e, w);
    // Point defence shoots through its own hull at missiles and fighters (owner, 13 Nov 2026: "that's
    // needed"), so no own-hull check here or for missiles above; only bursts at ships are checked.
    if (j >= 0) {
      const Fi = this.Fi;
      this.hurtFighter(j, (W.fighterDamage ?? W.damage) * e.dmgK); // point defence is the fighter counter (rework, Nov 2026)
      this.recBeam(wx, wy, Fi.x[j], Fi.y[j], e.team, 1, 1, e, null);
      return true;
    }
    const rs = r;
    for (const tg of e.targets) {
      if (Math.hypot(tg.x - wx, tg.y - wy) - tg.radius > rs) continue;
      // Aim at a block of the target that is actually in reach.
      if (!this.aimInRange(tg, wx, wy, rs * rs) || !this.bears(e, w, wx, wy, this._ax, this._ay)) continue;
      if (this.ownHullInWay(e, w, wx, wy, Math.atan2(this._ay - wy, this._ax - wx), rs)) continue;
      this.fireBeam(e, wx, wy, this._ax, this._ay, rs, W.damage * e.dmgK, 1);
      return true;
    }
    return false;
  }

  fireBeam(e, x0, y0, ax, ay, range, damage, kind) {
    this.dmgBy = e.team;
    const dx = ax - x0, dy = ay - y0, d = Math.hypot(dx, dy) || 1;
    const x1 = x0 + (dx / d) * range, y1 = y0 + (dy / d) * range;
    const hit = this.sweep(x0, y0, x1, y1, e.id);
    let ex = x1, ey = y1;
    if (hit) {
      ex = x0 + (x1 - x0) * this.hitT; ey = y0 + (y1 - y0) * this.hitT;
      if (this.canDamage(this.hitE, e.team)) this.damageCell(this.hitE, this.hitCell, damage);
    }
    // A miss ends in empty space: a fixed world point (pinning it to the shooter swung it round as the shooter turned).
    this.recBeam(x0, y0, ex, ey, e.team, kind, hit ? 1 : 0, e, hit ? this.hitE : null);
  }

  /**
   * Laser: a smaller cousin of the heavy laser. The beam carries a damage budget and burns
   * through blocks (and on into whatever is behind) until it is spent. Holds fire (returns
   * false) if a friendly ship is first in line, so a slow-recharging shot isn't wasted.
   * Sweeps from hit to hit rather than scanning the whole line, since the budget is small.
   */
  // A horror stops a laser beam (owner, 14 Dec 2026: "it looked like lasers penetrated through the horrors which would of hurt the ones behind
  // it making each laser do 1000-5000 damage instead of 1000"): the first enemy horror on the line (hor 1) takes what is left of the beam
  // after any hull in front of it, and the beam ends there. Since 14 Dec 2026 the Aurora, Inferno and Umbra horrors too (owner: "laserbeams
  // should do there full damage and not go through them"; they were burnt all along the beam, which went on through). Fighters are still burnt out all along it (up to where it ends).
  fireLaser(e, x0, y0, ax, ay, W) {
    this.dmgBy = e.team;
    const dx = ax - x0, dy = ay - y0, d = Math.hypot(dx, dy) || 1;
    let x1 = x0 + (dx / d) * W.range, y1 = y0 + (dy / d) * W.range;
    const hj = (this.hN || this.aN || this.dN || this.wN) && this.fFoe[e.team] ? this.horrorOnSegment(x0, y0, x1, y1, e.team) : -1;
    if (hj >= 0) { x1 = x0 + (x1 - x0) * this._ft; y1 = y0 + (y1 - y0) * this._ft; } // the beam goes no further than the horror
    let sx = x0, sy = y0, budget = W.damage * e.dmgK, last = null, ex = x1, ey = y1, hitH = false;
    for (let guard = 0; guard < 48; guard++) {
      if (!this.sweep(sx, sy, x1, y1, e.id)) break;
      const o = this.hitE, cell = this.hitCell, t = this.hitT;
      const hx = sx + (x1 - sx) * t, hy = sy + (y1 - sy) * t;
      if (!this.canDamage(o, e.team)) {
        if (!last) return false; // a friend is first in line: wait
        ex = hx; ey = hy; last = o; budget = 0; break; // a friendly hull stops the beam
      }
      if (o.shield > 0 || (o.ang !== null && o.ang[ANG_W] > 0)) { const left = this.shieldAbsorb(o, budget); last = o; if (left <= 0) { budget = 0; ex = hx; ey = hy; break; } budget = left; }
      const hp = o.hp[cell], dmg = Math.min(hp, budget);
      this.damageCell(o, cell, dmg);
      budget -= dmg; last = o;
      if (budget <= 0) { ex = hx; ey = hy; break; }
      sx = hx; sy = hy;
    }
    if (hj >= 0 && budget > 0) { this.hurtFighter(hj, budget); budget = 0; hitH = true; } // nothing stopped it before the horror
    // The end sits on whatever stopped the beam; if it burned through everything, it ends in
    // empty space at a fixed world point. (It used to be pinned to the shooter there, so the far
    // end swung round with the shooter's turn: lasers looked as if they retargeted wildly.)
    // Enemy fighters on the beam's path are burnt out of the sky (a 400-damage beam kills any).
    if (this.fFoe[e.team]) this.fightersOnSegment(x0, y0, ex, ey, (j) => { if (!this.Fi.hor[j] && this.fighterFoe(j, e.team)) this.hurtFighter(j, W.damage * e.dmgK); }); // a horror only by the beam's end (above)
    this.recBeam(x0, y0, ex, ey, e.team, 0, last || hitH ? 1 : 0, e, budget <= 0 && last ? last : null);
    return true;
  }

  /**
   * Record a beam. `src` is the ship that fired it and `dst` the entity its far end sits on (the
   * ship or wreck it hit, or the shooter itself for a miss); both may be null. The viewer draws
   * each end attached to its entity, so a fading beam stays on the block it hit instead of
   * pointing at where that block was.
   */
  recBeam(x0, y0, x1, y1, team, kind, hit, src = null, dst = null) {
    const R = this.R;
    // World position and angle/length only for ends that aren't attached (zeros compress away).
    R.lasT.push(this.now); R.lasX.push(src ? 0 : q16(x0, this.evQ)); R.lasY.push(src ? 0 : q16(y0, this.evQ));
    R.lasAng.push(dst ? 0 : qAng(Math.atan2(y1 - y0, x1 - x0))); R.lasLen.push(dst ? 0 : Math.round(Math.hypot(x1 - x0, y1 - y0)));
    R.lasTeam.push(team); R.lasHit.push(hit); R.lasKind.push(kind);
    R.lasSrc.push(src ? src.id : NONE); R.lasDst.push(dst ? dst.id : NONE);
    // Ends in the local frame of their entity (zero when not attached).
    let dx = src ? x0 - src.x : 0, dy = src ? y0 - src.y : 0;
    R.lasSX.push(src ? q16(dx * src.c + dy * src.s, this.evQ) : 0); R.lasSY.push(src ? q16(-dx * src.s + dy * src.c, this.evQ) : 0);
    dx = dst ? x1 - dst.x : 0; dy = dst ? y1 - dst.y : 0;
    R.lasDX.push(dst ? q16(dx * dst.c + dy * dst.s, this.evQ) : 0); R.lasDY.push(dst ? q16(-dx * dst.s + dy * dst.c, this.evQ) : 0);
  }

  updateProjectiles() {
    this.moveProjectiles();
    // Shrapnel from this tick's flak bursts joins now (it starts moving next tick).
    const q = this.fragQ;
    for (let k = 0; k < q.length; k += 10) this.addProjectile(K_FRAG, q[k], q[k + 1], q[k + 2], q[k + 3], q[k + 4], q[k + 5], q[k + 6], q[k + 7], -1, q[k + 8], 0, q[k + 9]);
    q.length = 0;
  }

  moveProjectiles() {
    const P = this.P, R = this.R;
    for (let i = 0; i < P.n; i++) {
      const kind = P.kind[i], rec = P.rec[i];
      if (kind === K_MISSILE && P.hp[i] <= 0) {
        // Shot down by point defence.
        this.guidedPoint(i, P.x[i], P.y[i], this.now);
        this.shotEnd(rec, this.now, 2);
        this.recExplosion(P.x[i], P.y[i], 0);
        this.removeProjectile(i--);
        continue;
      }
      if (kind === K_MISSILE && WEAPON[P.wtype[i]].guided) this.steerMissile(i);
      this.dmgBy = P.team[i]; this.dmgW = P.wtype[i]; this.dmgSrc = P.owner[i];
      const x0 = P.x[i], y0 = P.y[i], x1 = x0 + P.vx[i] * DT, y1 = y0 + P.vy[i] * DT;
      if (kind === K_FLAK) {
        // Proximity fuse: the shell flies through every ship and wreck, friend or foe (owner, 15 Nov
        // 2026: so it reaches the back lines), and bursts in the open within `fuse` of its target's
        // hull box, or where it was aimed. Checked at 4 points along the step (a step is ~7.5 blocks).
        const W = WEAPON[P.wtype[i]], tg = P.target[i] >= 0 ? this.byId[P.target[i]] : null;
        let t = -1;
        if (tg && !tg.dead) {
          for (let k = 1; k <= 4; k++) if (this.boxGap(tg, x0 + (x1 - x0) * k / 4, y0 + (y1 - y0) * k / 4) <= W.fuse) { t = k / 4; break; }
        }
        if (t < 0 && P.life[i] <= 1) t = 1;
        if (t >= 0) {
          let bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t;
          if (tg && tg.flakIn > 0) tg.flakIn--;
          // Never burst inside a hull (owner, 15 Nov 2026: shells flew through a wreck or another ship
          // and went off inside it, so all the shrapnel hit one spot): move the burst along the shell's
          // path to the nearest open space (see flakOpen), and end the shell there.
          if (this.blockAt(bx, by)) {
            const back = (this.now - 1 + t - this.R.shotT0.a[rec]) * W.speed * DT; // never back past the gun
            const d = this.flakOpen(bx, by, P.vx[i], P.vy[i], W.speed, tg, back);
            bx = this._ax; by = this._ay; t += d / (W.speed * DT);
          }
          this.flakBurst(bx, by, P.team[i], P.owner[i], WEAPON[P.wtype[i]]);
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(bx, by, 6); // 6: flak burst
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_FRAG) {
        // Shrapnel: stops on the first thing it meets; only enemies take damage.
        const hit = this.sweep(x0, y0, x1, y1, P.owner[i], -1);
        if (this.fFoe[P.team[i]]) {
          const j = this.fighterOnSegment(x0, y0, x1, y1, P.team[i], hit ? this.hitT : 1);
          if (j >= 0) {
            this.hurtFighter(j, P.dmg[i]);
            this.shotEnd(rec, this.now - 1 + this._ft, 1);
            this.removeProjectile(i--);
            continue;
          }
        }
        if (hit) {
          if (this.canDamage(this.hitE, P.team[i])) { const he = this.hitE, hc = this.hitCell; this.damageCell(he, hc, P.dmg[i] * (FRAG_VS[he.types[hc]] ?? 1), WEAPON[BT.FLAK].shieldMult); }
          this.shotEnd(rec, this.now - 1 + this.hitT, 1);
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_RIFT) {
        // Rift projectile: explodes on the first ship (friend or foe) or wreck it meets; since 12 Dec 2026 the blast hurts
        // every side like a horror pod's (owner: "the doomsday engine should damage the players own ships like the doomsday
        // horrors do"; before: "hit friendly ships but do no damage", 22 Nov 2026). Horrors are immune.
        const rhit = this.sweep(x0, y0, x1, y1, -1), fj = this.voidFighter(x0, y0, x1, y1, rhit);
        if (rhit || fj >= 0) {
          const t = fj >= 0 ? this._ft : this.hitT, hx = fj >= 0 ? this.Fi.x[fj] : x0 + (x1 - x0) * t, hy = fj >= 0 ? this.Fi.y[fj] : y0 + (y1 - y0) * t;
          this.voidDmg = true; this.blast(hx, hy, RIFT_W.splash, P.dmg[i], P.team[i], true, false, P.team[i]); this.voidDmg = false;
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(hx, hy, 11); // 11: green rift blast
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_VOID) {
        // A horror pod's burst (8 Dec 2026): like a rift projectile, but its blast hurts every side (owner: "the projectiles
        // damage both friendly and non friendly ships"), never horrors. It flies out through its own ship's hull and wreckage
        // (sweepOrg), else nearly all of it would go off on the ship it burst from. Since 19 Dec 2026 it also goes off on the first
        // fighter in its way (voidFighter). A horror's death burst is the same projectile.
        this.sweepOrg = P.owner[i];
        const hit = this.sweep(x0, y0, x1, y1, P.owner[i]);
        this.sweepOrg = -1;
        const fj = this.voidFighter(x0, y0, x1, y1, hit);
        if (hit || fj >= 0) {
          const t = fj >= 0 ? this._ft : this.hitT, hx = fj >= 0 ? this.Fi.x[fj] : x0 + (x1 - x0) * t, hy = fj >= 0 ? this.Fi.y[fj] : y0 + (y1 - y0) * t;
          this.voidDmg = true; this.blast(hx, hy, HORROR_POD.splash, P.dmg[i], -1, true); this.voidDmg = false;
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(hx, hy, 11);
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_FIRE) {
        // A dragon's fireball (11 Dec 2026): stops on the first ship or wreck of any side, or enemy fighter; burns only enemies
        // (owner: "Enemies only"), spending its damage on the blocks nearest where it hits. Explosion 19, a burst of flame.
        const hit = this.sweep(x0, y0, x1, y1, -1);
        const j = this.fFoe[P.team[i]] ? this.fighterOnSegment(x0, y0, x1, y1, P.team[i], hit ? this.hitT : 1) : -1;
        if (j >= 0 || hit) {
          let hx, hy, t;
          this.dmgBy = P.team[i]; this.dmgW = BT.DRAGON; this.dmgSrc = P.owner[i];
          if (j >= 0) { t = this._ft; hx = this.Fi.x[j]; hy = this.Fi.y[j]; this.hurtFighter(j, P.dmg[i]); }
          else {
            t = this.hitT; hx = x0 + (x1 - x0) * t; hy = y0 + (y1 - y0) * t;
            if (this.canDamage(this.hitE, P.team[i])) this.budgetBlast(this.hitE, hx, hy, DRAGON.splash, P.dmg[i]);
          }
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(hx, hy, 19);
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_HEX) {
        // A witch's hex missile (11 Dec 2026): like a dragon's fireball, stops on the first ship or wreck of any side, or enemy fighter,
        // and burns only enemies. Explosion 24, a burst of violet light.
        const hit = this.sweep(x0, y0, x1, y1, -1);
        const j = this.fFoe[P.team[i]] ? this.fighterOnSegment(x0, y0, x1, y1, P.team[i], hit ? this.hitT : 1) : -1;
        if (j >= 0 || hit) {
          let hx, hy, t;
          this.dmgBy = P.team[i]; this.dmgW = BT.WITCH; this.dmgSrc = P.owner[i];
          if (j >= 0) { t = this._ft; hx = this.Fi.x[j]; hy = this.Fi.y[j]; this.hurtFighter(j, P.dmg[i]); }
          else {
            t = this.hitT; hx = x0 + (x1 - x0) * t; hy = y0 + (y1 - y0) * t;
            if (this.canDamage(this.hitE, P.team[i])) this.budgetBlast(this.hitE, hx, hy, WITCH.hexSplash, P.dmg[i]);
          }
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(hx, hy, 24);
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_HBOLT) {
        // A horror's green bolt (8 Dec 2026): stops on the first fighter, ship or wreck it meets (any side: horrors are at war
        // with everyone) and spends its damage on the blocks nearest where it hits. Explosion 11, the green blast.
        const hit = this.sweep(x0, y0, x1, y1, -1);
        const j = this.fFoe[P.team[i]] ? this.fighterOnSegment(x0, y0, x1, y1, P.team[i], hit ? this.hitT : 1) : -1;
        if (j >= 0 || hit) {
          let hx, hy, t;
          this.dmgBy = P.team[i]; this.dmgW = BT.HORROR; this.dmgSrc = -1;
          if (j >= 0) { t = this._ft; hx = this.Fi.x[j]; hy = this.Fi.y[j]; this.hurtFighter(j, P.dmg[i]); }
          else {
            t = this.hitT; hx = x0 + (x1 - x0) * t; hy = y0 + (y1 - y0) * t;
            if (this.canDamage(this.hitE, P.team[i])) this.budgetBlast(this.hitE, hx, hy, HORROR.splash, P.dmg[i]);
          }
          this.shotEnd(rec, this.now - 1 + t, 1);
          this.recExplosion(hx, hy, 11);
          this.removeProjectile(i--);
          continue;
        }
      } else if (kind === K_PLASMA) {
        // A plasma bolt burns every fighter it passes, friend or foe, like everything else. Since 14 Dec 2026 it stops at the first enemy horror
        // (pod, Aurora, Inferno or Umbra) and spends all that's left of it there (owner: "laserbeams should do there full damage and not go through
        // them same with plasma"; before, a horror took a flat `plasma` (2,500) and the bolt flew on).
        const hj = (this.hN || this.aN || this.dN || this.wN) && this.fFoe[P.team[i]] ? this.horrorOnSegment(x0, y0, x1, y1, P.team[i]) : -1, ht = hj >= 0 ? this._ft : 1;
        const ex = x0 + (x1 - x0) * ht, ey = y0 + (y1 - y0) * ht;
        if (this.fobjs.length) this.fightersOnSegment(x0, y0, ex, ey, (j) => { if (!this.Fi.hor[j]) this.Fi.hp[j] = 0; });
        if (this.plasmaStep(i, x0, y0, ex, ey)) {
          this.shotEnd(rec, this.now - 1 + ht * this.hitT, 1);
          this.recExplosion(this._ax, this._ay, 5); // 5: the spent bolt's final blast
          this.removeProjectile(i--);
          continue;
        }
        if (hj >= 0) {
          this.dmgBy = P.team[i]; this.dmgW = P.wtype[i]; this.dmgSrc = P.owner[i];
          this.hurtFighter(hj, P.dmg[i]);
          this.shotEnd(rec, this.now - 1 + ht, 1);
          this.recExplosion(ex, ey, 5);
          this.removeProjectile(i--);
          continue;
        }
      } else {
      // Heavy missiles fly over their own side's ships; everything else stops on whatever it meets.
      const hit = this.sweep(x0, y0, x1, y1, P.owner[i], kind === K_MISSILE ? P.team[i] : -1);
      // A cannon shell stops on an enemy fighter if it meets one before any hull.
      if ((kind === K_SHELL || kind === K_AUTO) && this.fFoe[P.team[i]]) {
        const j = this.fighterOnSegment(x0, y0, x1, y1, P.team[i], hit ? this.hitT : 1);
        if (j >= 0) {
          const t = this._ft, hx = x0 + (x1 - x0) * t, hy = y0 + (y1 - y0) * t;
          this.hurtFighter(j, P.dmg[i]);
          this.shotEnd(rec, this.now - 1 + t, 1);
          if (kind === K_SHELL) this.recExplosion(hx, hy, WEAPON[P.wtype[i]].budget ? 8 : 1);
          this.removeProjectile(i--);
          continue;
        }
      }
      if (hit) {
        const t = this.hitT, hx = x0 + (x1 - x0) * t, hy = y0 + (y1 - y0) * t;
        const ok = this.canDamage(this.hitE, P.team[i]);
        const W = WEAPON[P.wtype[i]];
        if (kind === K_MISSILE) this.blast(hx, hy, W.splash, P.dmg[i], P.team[i]);
        else if (ok && W.budget) this.budgetBlast(this.hitE, hx, hy, W.splash, P.dmg[i]);
        else if (ok && W.auto) this.damageCell(this.hitE, this.hitCell, P.dmg[i]); // a bullet hurts just the block it hits
        else if (ok) this.splash(this.hitE, hx, hy, W.splash, P.dmg[i]);
        this.guidedPoint(i, hx, hy, this.now - 1 + t);
        this.shotEnd(rec, this.now - 1 + t, 1);
        // Auto gun bullets record no explosion: the viewer draws a spark where each one ends.
        if (kind !== K_AUTO) this.recExplosion(hx, hy, kind === K_MISSILE ? 2 : W.budget ? 8 : 1);
        this.removeProjectile(i--);
        continue;
      }
      }
      P.x[i] = x1; P.y[i] = y1;
      if (kind === K_MISSILE && (this.now - P.t0[i]) % MISSILE_EVERY === 0 && WEAPON[P.wtype[i]].guided) this.guidedPoint(i, x1, y1, this.now);
      if (--P.life[i] <= 0) {
        this.guidedPoint(i, x1, y1, this.now);
        this.shotEnd(rec, this.now, 0);
        this.removeProjectile(i--);
        continue;
      }
    }
  }

  /**
   * Guided missile: turn toward the target (led, like at launch) at up to W.turn rad/s. If the
   * target is gone, pick the nearest enemy ship within W.seek; with none, fly straight on.
   */
  /** A guided missile steers for this world point on tg, kept in tg's frame so it moves with it. */
  setMissileAim(i, tg, x, y) {
    const dx = x - tg.x, dy = y - tg.y;
    this.P.ax[i] = dx * tg.c + dy * tg.s; this.P.ay[i] = -dx * tg.s + dy * tg.c;
  }

  /**
   * Big hollow target: is the missile's aim point still on a square holding a block? If not (shot
   * away), try a few squares near it for one that is. Returns false if none was found.
   */
  missileAimLive(i, tg) {
    const P = this.P;
    const on = (lx, ly) => {
      const gx = Math.floor((lx + tg.w / 2) / TILE), gy = Math.floor((ly + tg.h / 2) / TILE);
      return gx >= 0 && gy >= 0 && gx < tg.tw && gy < tg.th && tg.tiles[gy * tg.tw + gx] === 1;
    };
    if (on(P.ax[i], P.ay[i])) return true;
    for (let tries = 0; tries < 10; tries++) {
      const r = 8 + tries * 6, lx = P.ax[i] + (this.rng() * 2 - 1) * r, ly = P.ay[i] + (this.rng() * 2 - 1) * r;
      if (on(lx, ly)) { P.ax[i] = lx; P.ay[i] = ly; return true; }
    }
    return false;
  }

  /**
   * A guided missile whose target is gone picks a new one (owner, 25 Nov 2026: "sometimes guided missiles
   * stop being guided"): the enemy ship within W.seek it can reach soonest, counting the turn it needs
   * (distance + turning radius × bearing), not simply the nearest. The nearest was often right beside
   * it, inside its turning circle, and it gave up at once (2/3 of all give-ups came within 3 s of a new
   * target). Ships it can't turn onto still count, but well behind any it can.
   */
  missileSeek(i, W) {
    const P = this.P, team = P.team[i], x = P.x[i], y = P.y[i], R = W.seek, r = W.speed / W.turn;
    const cur = Math.atan2(P.vy[i], P.vx[i]);
    let best = Infinity, tg = null;
    this.grid.queryBox(x - R, y - R, x + R, y + R, (o) => {
      if (o.dead || o.retired || o.kind !== SHIP || this.fr[(team << 4) | o.team]) return;
      const dx = o.x - x, dy = o.y - y, D = Math.hypot(dx, dy);
      if (D > R + o.radius) return;
      let b = Math.atan2(dy, dx) - cur;
      b -= Math.round(b / (2 * Math.PI)) * 2 * Math.PI;
      const near = Math.max(0, D - o.radius * 0.8); // to its hull, roughly, so a big ship isn't "far"
      let cost = near + r * Math.abs(b);
      if (near < 2 * r * Math.abs(Math.sin(b)) && Math.abs(b) > 0.3) cost += 4 * r; // can't turn onto it from here
      if (cost < best) { best = cost; tg = o; }
    });
    return tg;
  }

  steerMissile(i) {
    const P = this.P, W = WEAPON[P.wtype[i]], team = P.team[i];
    if (P.target[i] === -2) return; // gave up after MISSILE_PASSES missed passes: flies straight on
    let tg = this.byId[P.target[i]];
    if (!tg || tg.dead || tg.retired || tg.kind !== SHIP || this.fr[(team << 4) | tg.team]) {
      tg = null;
      if ((this.now - P.t0[i]) % 5 === 0) { // look for a new target now and then, not every tick
        tg = this.missileSeek(i, W);
        P.target[i] = tg ? tg.id : -1;
        P.over[i] = 0; P.pass[i] = 0;
        // New target: its centre, or for a big hull the nearest square of it that holds a block.
        if (tg) { if (tg.tiles && this.nearTile(tg, P.x[i], P.y[i], W.seek) >= 0) this.setMissileAim(i, tg, this._ntx, this._nty); else this.setMissileAim(i, tg, tg.x, tg.y); }
      }
      if (!tg) return;
    }
    // Steer for the block it was launched at (owner, 14 Nov 2026), not the target's centre: a hollow
    // fortress's centre is open courtyard, and missiles circled it until they ran out. If that part of
    // a big hull is shot away, it picks a square still standing nearby (checked every 5 ticks).
    if (tg.tiles && (this.now - P.t0[i]) % 5 === 0) this.missileAimLive(i, tg);
    const gx = tg.x + P.ax[i] * tg.c - P.ay[i] * tg.s, gy = tg.y + P.ax[i] * tg.s + P.ay[i] * tg.c;
    const x = P.x[i], y = P.y[i], vx = P.vx[i], vy = P.vy[i];
    const t = Math.min(Math.hypot(gx - x, gy - y) / W.speed, W.maxLead);
    const want = Math.atan2(gy + tg.vy * t - y, gx + tg.vx * t - x), cur = Math.atan2(vy, vx);
    let d = want - cur;
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    // Inside the circle it can't turn tighter than (radius speed / turn, ~38 blocks) it would chase the
    // target round and round (owner, 14 Nov 2026: missiles "dancing in a circle" in front of an Aegis
    // fortress). A point at distance D and bearing d is out of reach when D < 2r·sin|d|. It flies
    // straight on past (it can still hit what's ahead) until the point is in reach again, then turns
    // round for another pass (owner, 25 Nov 2026: it used to give up for good and look unguided). After
    // MISSILE_PASSES such passes it does give up.
    // Once flying past it keeps straight until it's two turning circles away, so it comes round in one
    // clean turn (at the edge of reach it would otherwise flip between turning and not every tick).
    const D = Math.hypot(gx + tg.vx * t - x, gy + tg.vy * t - y), r2 = 2 * (W.speed / W.turn);
    if (P.over[i] && D < r2) return;
    if (D < r2 * Math.abs(Math.sin(d)) && Math.abs(d) > 0.3) {
      P.over[i] = 1;
      if (++P.pass[i] > MISSILE_PASSES) P.target[i] = -2;
      return;
    }
    P.over[i] = 0;
    const step = W.turn * DT, a = cur + Math.max(-step, Math.min(step, d));
    P.vx[i] = Math.cos(a) * W.speed; P.vy[i] = Math.sin(a) * W.speed;
  }

  // ---------------------------------------------------------------- fighters
  // Fighters (owner, Nov 2026): launched by fighter bays, not made of blocks. Like missiles they
  // are separate flying objects with hit points, but they live until killed, circle an enemy ship
  // shooting a small gun at it, and dogfight enemy fighters. Kept in their own list (this.Fi) so
  // their indexes only change in updateFighters(), where dead ones are removed: everything else
  // just lowers their hit points.
  initFighters(cap) {
    this.Fi = {
      n: 0, cap,
      x: new Float64Array(cap), y: new Float64Array(cap), vx: new Float64Array(cap), vy: new Float64Array(cap),
      hp: new Float32Array(cap), team: new Uint8Array(cap), target: new Int32Array(cap), rec: new Int32Array(cap),
      t0: new Int32Array(cap), cd: new Float32Array(cap), ln: new Int32Array(cap),
      // Taxiing out of its carrier along a bay route: route index (-1 = flying free), next point, local position.
      rt: new Int32Array(cap), rs: new Int32Array(cap), lx: new Float32Array(cap), ly: new Float32Array(cap),
      own: new Int32Array(cap), // the carrier that launched it (balance data)
      uid: new Int32Array(cap), ft: new Int32Array(cap), fi: new Int32Array(cap), // its id; the enemy fighter it hunts (id, last index)
      hor: new Uint8Array(cap), // 1: an interdimensional horror (8 Dec 2026), 2: an angel (11 Dec 2026), 0: a fighter
      ab: new Float32Array(cap), // a dragon or witch (12 Dec 2026): seconds until its fury / curse is ready (creatureBoon)
      at: new Int32Array(cap), // a dragon (14 Dec 2026): how many breaths it has begun (odd and even sweep opposite ways; its mark is in ft, lx, ly: dragonInhale). // a witch (13 Dec 2026): the ship whose hull she's holding on to while she strikes, as its id + 1 (0: none); her place on it is lx, ly (the taxi fields, which a creature never uses otherwise)
      hd: new Float32Array(cap), // a dragon drawing breath or breathing: the way it faces (its velocity can be shoved about: steerFighter)
      tr: new Uint8Array(cap), // a creature: seconds in a row it has been shut in a big hull (creatureFree)
      cr: new Uint8Array(cap), // a creature: seconds in a row a flying wreck has carried it along (creatureDrop)
      cx: new Float32Array(cap), cy: new Float32Array(cap), // the push out of the crowd round it (buildCrowd)
      st: new Uint8Array(cap), // ticks since it last steered (FIGHTER_STEER); +128: steer next tick whatever
      gc: new Float32Array(cap), sv: new Uint8Array(cap), // sv: a witch's hex missiles left in the salvo she's firing (gc: her time to the next one) // an angel: seconds until she can give a white shield again
    };
  }

  addFighter(x, y, ang, team, target, ln, own = -1) {
    let Fi = this.Fi;
    if (Fi.n === Fi.cap) {
      const old = Fi;
      this.initFighters(old.cap * 2);
      Fi = this.Fi;
      for (const k of Object.keys(Fi)) if (ArrayBuffer.isView(Fi[k])) Fi[k].set(old[k]);
      Fi.n = old.n;
    }
    const i = Fi.n++;
    Fi.x[i] = x; Fi.y[i] = y; Fi.vx[i] = Math.cos(ang) * FIGHTER.speed; Fi.vy[i] = Math.sin(ang) * FIGHTER.speed;
    Fi.hp[i] = FIGHTER.hp * (own >= 0 ? this.byId[own].hpK : 1); Fi.team[i] = team; Fi.target[i] = target; Fi.t0[i] = this.now;
    Fi.cd[i] = 0.5 + this.rng() * 0.5; Fi.ln[i] = ln; Fi.rt[i] = -1; Fi.own[i] = own;
    Fi.uid[i] = ++this.fUid; Fi.ft[i] = -1; Fi.fi[i] = -1; Fi.hor[i] = 0; Fi.tr[i] = 0; Fi.cr[i] = 0; Fi.gc[i] = 0; Fi.sv[i] = 0; Fi.ab[i] = 0; Fi.at[i] = 0; Fi.st[i] = 0; Fi.cx[i] = 0; Fi.cy[i] = 0;
    Fi.rec[i] = this.shotStart(K_FIGHTER, team, x, y, ang);
  }

  /**
   * An interdimensional horror comes through at (x, y) heading `ang` (owner, 8 Dec 2026): from a horror pod that burst, a
   * Doomsday rift releasing its projectiles, or holding its world at the start. It lives in the fighters' list (fighter-like:
   * one pool of hit points, every weapon that hits fighters hits it) on the horrors' own side, at war with everyone.
   * Recorded as shot kind 9 with a path like a fighter's; `flash` adds the tear it comes through (explosion 15).
   */
  addHorror(x, y, ang, flash = true) {
    if (this.hT < 0 || this.endTick >= 0) return; // the battle is decided (its last 4 s play out): none come through any more, a winner's own late rift included (28 Dec 2026, FREEDOM FOR DWARVES)
    this.addFighter(x, y, ang, this.hT, -1, 0, -1);
    const Fi = this.Fi, i = Fi.n - 1;
    Fi.hor[i] = 1; Fi.hp[i] = HORROR.hp; Fi.cd[i] = 1 + this.rng(); Fi.gc[i] = 1 + this.rng(); Fi.ab[i] = 1 + this.rng(); // its three mouths' timers (horrorMouths)
    Fi.vx[i] = Math.cos(ang) * HORROR.speed; Fi.vy[i] = Math.sin(ang) * HORROR.speed;
    this.R.shotKind.set(Fi.rec[i], 9);
    this.hN++; this.hSpawned++;
    if (flash) this.recExplosion(x, y, 15);
    this.lastClosing = this.now; // something new is coming for everyone
  }

  /**
   * An angel is summoned at (x, y) heading `ang` for side `team` by ship `own`'s summoning circle (owner, 11 Dec 2026). Like a
   * horror she lives in the fighters' list (Fi.hor 2), with ANGEL's numbers (her hit points × her ship's admiral health bonus);
   * recorded as shot kind 10 with a path like a fighter's, and a pillar of light where she comes through (explosion 17).
   */
  addAngel(x, y, ang, team, own) {
    this.addFighter(x, y, ang, team, -1, 0, own);
    const Fi = this.Fi, i = Fi.n - 1;
    Fi.hor[i] = 2; Fi.hp[i] = ANGEL.hp * (own >= 0 ? this.byId[own].hpK : 1); Fi.cd[i] = 1 + this.rng(); Fi.gc[i] = ANGEL.graceFirst;
    Fi.vx[i] = Math.cos(ang) * ANGEL.speed; Fi.vy[i] = Math.sin(ang) * ANGEL.speed;
    this.R.shotKind.set(Fi.rec[i], 10);
    this.aN++; this.aSpawned++;
    this.recExplosion(x, y, 17);
  }

  /**
   * A red dragon comes through at (x, y) for side `team`, summoned by ship `own`'s gate (owner, 11 Dec 2026). Like the angel (Fi.hor
   * 3), with DRAGON's numbers; recorded as shot kind 11 with a path like a fighter's, and a red tear where it comes through
   * (explosion 21).
   */
  addDragon(x, y, ang, team, own) {
    this.addFighter(x, y, ang, team, -1, 0, own);
    const Fi = this.Fi, i = Fi.n - 1;
    Fi.hor[i] = 3; Fi.hp[i] = DRAGON.hp * (own >= 0 ? this.byId[own].hpK : 1); Fi.cd[i] = 1 + this.rng(); Fi.ab[i] = SUPPORT.dragon.graceFirst;
    Fi.vx[i] = Math.cos(ang) * DRAGON.speed; Fi.vy[i] = Math.sin(ang) * DRAGON.speed;
    this.R.shotKind.set(Fi.rec[i], 11);
    this.dN++; this.dSpawned++;
    this.recExplosion(x, y, 21);
  }

  /**
   * An interdimensional witch comes through at (x, y) for side `team`, summoned by ship `own`'s mirror (owner, 11 Dec 2026). Like the
   * angel (Fi.hor 4), with WITCH's numbers; recorded as shot kind 13 with a path like a fighter's, and a violet tear where she comes
   * through (explosion 22). Her first salvo comes 3–6 s in.
   */
  addWitch(x, y, ang, team, own) {
    this.addFighter(x, y, ang, team, -1, 0, own);
    const Fi = this.Fi, i = Fi.n - 1;
    Fi.hor[i] = 4; Fi.hp[i] = WITCH.hp * (own >= 0 ? this.byId[own].hpK : 1); Fi.cd[i] = 1 + this.rng(); Fi.gc[i] = 0; Fi.ab[i] = SUPPORT.witch.graceFirst;
    Fi.vx[i] = Math.cos(ang) * WITCH.speed; Fi.vy[i] = Math.sin(ang) * WITCH.speed;
    this.R.shotKind.set(Fi.rec[i], 13);
    this.wN++; this.wSpawned++;
    this.recExplosion(x, y, 22);
  }

  /**
   * A creature lives only while the unit that summoned it holds (owner, 11 Dec 2026: "killing the weapon blocks should also kill
   * the creature make their weapon blocks weak to inspire putting them in a strong ship"): once SUMMON_BREAK of its unit's blocks
   * are destroyed or broken off, or its ship is destroyed or teleports out, the creature is torn back to where it came from (its
   * hit points go to 0, so it dies like any other kill this tick). Counted only when its ship has lost blocks since last look.
   */
  checkSummons() {
    const Fi = this.Fi;
    let w = 0;
    for (const S of this.summons) {
      const e = S.e;
      let gone = e.dead;
      if (!gone && e.alive !== S.alive) {
        S.alive = e.alive;
        let lost = 0;
        for (const c of S.cells) if (e.types[c] !== S.t || e.hp[c] <= 0) lost++;
        gone = lost >= SUMMON_BREAK;
      }
      if (!gone) { this.summons[w++] = S; continue; }
      for (let i = 0; i < Fi.n; i++) if (Fi.uid[i] === S.uid) { if (Fi.hp[i] > 0) { Fi.hp[i] = 0; this.recExplosion(Fi.x[i], Fi.y[i], 25); } break; } // 25: the tear it's pulled back through
    }
    this.summons.length = w;
  }

  removeFighter(i) {
    const Fi = this.Fi, j = --Fi.n;
    if (i === j) return;
    this._moved.push(i);
    for (const k in Fi) { const a = Fi[k]; if (ArrayBuffer.isView(a)) a[i] = a[j]; }
  }

  /** Can a shot from `team` hurt fighter j? */
  fighterFoe(j, team) { return this.friendlyFire || !this.fr[(team << 4) | this.Fi.team[j]]; }

  /**
   * Launch a fighter whenever there is an enemy ship anywhere (owner: no range limit, as long as
   * the battle goes on): out along the open line of fire (arcs.js) nearest the target's direction,
   * flying straight until it's clear of its own ship. A bay on the hull edge has a wide opening;
   * one deep inside needs a straight empty tunnel.
   */
  launchFighter(e, w, wx, wy) {
    if (w.buried) return false;
    let tg = null;
    for (const o of e.targets) if (!o.dead) { tg = o; break; }
    if (!tg) { // nothing tracked nearby: the nearest armed enemy ship anywhere
      let bd = Infinity;
      for (const o of this.foeArmed[e.team] || []) { const d = (o.x - wx) ** 2 + (o.y - wy) ** 2; if (d < bd) { bd = d; tg = o; } }
    }
    if (!tg) return false;
    const dx = tg.x - wx, dy = tg.y - wy, k0 = binOf(dx * e.c + dy * e.s, -dx * e.s + dy * e.c);
    let k = -1;
    for (let s = 0; s <= ARC_BINS / 2 && k < 0; s++) {
      if (binOpen(w.m0, w.m1, (k0 + s) % ARC_BINS)) k = (k0 + s) % ARC_BINS;
      else if (binOpen(w.m0, w.m1, (k0 - s + ARC_BINS) % ARC_BINS)) k = (k0 - s + ARC_BINS) % ARC_BINS;
    }
    if (k < 0) {
      // No straight line out: taxi out along the bay's route through the hull.
      if (w.route < 0) return false;
      const pts = this.fRoutes[w.route].pts;
      const ax = pts[2] - pts[0], ay = pts[3] - pts[1];
      this.addFighter(wx, wy, Math.atan2(ax * e.s + ay * e.c, ax * e.c - ay * e.s), e.team, tg.id, 0, e.id);
      const i = this.Fi.n - 1;
      this.Fi.rt[i] = w.route; this.Fi.rs[i] = 1; this.Fi.lx[i] = pts[0]; this.Fi.ly[i] = pts[1];
      return true;
    }
    // Along the middle of the open slice: that's the line the arc check proved is clear.
    const ang = binAngle(k) + e.a;
    // Flying straight until clear of its own ship. A big hull (fortress, giant): only until out of its grid along that line, not
    // its whole radius again (14 Dec 2026: fighters from an Aegis's back bays flew straight backwards ~26 s, through ships behind).
    let reach = e.radius + Math.hypot(w.lx, w.ly);
    if (e.tiles) {
      const la = binAngle(k), cx = Math.cos(la), cy = Math.sin(la), hw = e.w / 2, hh = e.h / 2;
      const tx = cx > 1e-9 ? (hw - w.lx) / cx : cx < -1e-9 ? (-hw - w.lx) / cx : Infinity, ty = cy > 1e-9 ? (hh - w.ly) / cy : cy < -1e-9 ? (-hh - w.ly) / cy : Infinity;
      reach = Math.min(reach, Math.max(0, Math.min(tx, ty)) + 4);
    }
    const ln = Math.ceil(reach / (FIGHTER.speed * DT)) + 1;
    this.addFighter(wx, wy, ang, e.team, tg.id, ln, e.id);
    return true;
  }

  /** Steer, fly, then shoot. Runs before other shots move, so they see where fighters are now. */
  updateFighters() {
    const Fi = this.Fi, objs = this.fobjs, pool = this._fpool;
    this.foccOK = false; // (the squares are last tick's until the grids are built again below)
    const HB = this.hBursts; // dead horrors bursting this tick (0.5 s after they died, when the viewer shows the body split open)
    if (HB.length) { let w = 0; for (let k = 0; k < HB.length; k += 3) { if (HB[k] <= this.now) this.horrorBurst(HB[k + 1], HB[k + 2]); else { HB[w++] = HB[k]; HB[w++] = HB[k + 1]; HB[w++] = HB[k + 2]; } } HB.length = w; }
    if (this.summons.length) this.checkSummons();
    this.fFoeLast.set(this.fFoe); // steering (below) reads last tick's count: fFoe is rebuilt after it
    this.fFoe.fill(0);
    if (!Fi.n) { objs.length = 0; for (let t = 0; t < this.nT; t++) this.fgF[t] = this.fgrid; this.fgB = this.fgrid; this._moved.length = 0; return; }
    for (let i = 0; i < Fi.n; i++) {
      if (Fi.hp[i] <= 0) { // shot down
        this.fighterPoint(i, this.now);
        this.shotEnd(Fi.rec[i], this.now, 2);
        if (Fi.hor[i] === 4 && this.witchGrips) this.witchGrips.delete(Fi.uid[i]);
        this.recExplosion(Fi.x[i], Fi.y[i], Fi.hor[i] === 1 ? 14 : Fi.hor[i] === 2 ? 18 : Fi.hor[i] === 3 ? 20 : Fi.hor[i] === 4 ? 23 : 0); // 14: a horror dying, 18: an angel, 20: a dragon, 23: a witch
        if (Fi.hor[i] === 1) { this.hN--; this.hBursts.push(this.now + HORROR_POP_TICKS, Fi.x[i], Fi.y[i]); } // it bloats, then bursts (horrorBurst)
        else if (Fi.hor[i] === 2) this.aN--;
        else if (Fi.hor[i] === 3) this.dN--;
        else if (Fi.hor[i] === 4) this.wN--;
        this.removeFighter(i--);
        continue;
      }
      if (Fi.rt[i] >= 0) { this.taxiFighter(i); this.fighterPoint(i, this.now); continue; } // every tick: corners stay sharp
      if (Fi.hor[i] === 4 && Fi.sv[i] > 0 && this.witchHold(i)) { this.fighterPoint(i, this.now); continue; } // a witch at a hull, striking: she leaps to it and holds on (every tick recorded: the leap stays sharp, and she rides the ship)
      if (Fi.hor[i] && (this.now + Fi.rec[i]) % 10 === 0 && (this.creatureFree(i) || this.creatureDrop(i))) continue; // shut in a big hull: out again (21 Dec 2026); carried off by a wreck: dropped (25 Dec 2026)
      if (Fi.ln[i] > 0) Fi.ln[i]--;
      else {
        const hr = Fi.hor[i], st = Fi.st[i], k = (st & 127) + 1;
        if (hr !== 0 || Fi.ft[i] >= 0 || k >= FIGHTER_STEER || st > 127 || (this.now - Fi.t0[i]) % FIGHTER_STEER === STEER_PHASE) { this._stK = k > FIGHTER_STEER ? FIGHTER_STEER : k; this.steerFighter(i); Fi.st[i] = this._again ? 128 : 0; }
        else Fi.st[i] = k;
        if (hr) this.horrorBody(i);
        else if (this.fighterWall(i)) Fi.st[i] |= 128;
      }
      Fi.x[i] += Fi.vx[i] * DT; Fi.y[i] += Fi.vy[i] * DT;
      if ((this.now - Fi.t0[i]) % MISSILE_EVERY === 0 || ((Fi.hor[i] === 3 || Fi.hor[i] === 2) && Fi.sv[i] > 0)) this.fighterPoint(i, this.now); // a dragon swinging round to breathe: every tick, so the replay has the turn as it was
    }
    const cnt = this._fCount;
    cnt.fill(0);
    objs.length = 0; // emptied only now: steering (above) looks enemy fighters up in last tick's fgrid
    for (let i = 0; i < Fi.n; i++) {
      const o = pool[i] || (pool[i] = { x: 0, y: 0, radius: FIGHTER_R, i: 0, _q: 0, _gx0: 0, _gx1: 0, _gy0: 0, _gy1: 0 });
      o.x = Fi.x[i]; o.y = Fi.y[i]; o.i = i; o.radius = Fi.hor[i] === 3 ? DRAGON.r : Fi.hor[i] ? HORROR.r : FIGHTER_R; // a dragon's body is bigger (14 Dec 2026)
      objs.push(o);
      cnt[Fi.team[i]]++;
    }
    for (let t = 0; t < this.nT; t++) for (const o of this.foes[t]) this.fFoe[t] += cnt[o];
    if (this.friendlyFire) for (let t = 0; t < this.nT; t++) this.fFoe[t] = Fi.n;
    this.fgrid.build(objs, 0);
    if (FIGHTER_SPREAD.on && this.now % FIGHTER_SPREAD.every === 0) this.buildCrowd();
    { // each side's enemies, and the bodies, in grids of their own (see fgF in the constructor)
      const n = Fi.n, fr = this.fr, team = Fi.team;
      for (let t = 0; t < this.nT; t++) {
        if (this.friendlyFire || this.fFoe[t] === n || this.fFoe[t] === 0) { this.fgF[t] = this.fgrid; continue; }
        const L = this.fgL[t], T = t << 4;
        L.length = 0;
        for (let i = 0; i < n; i++) if (!fr[T | team[i]]) L.push(objs[i]);
        (this.fgOwn[t] ||= new SpatialGrid(64, this.gridHalf)).build(L, 0);
        this.fgF[t] = this.fgOwn[t];
      }
      const nb = this.hN + this.aN + this.dN + this.wN;
      if (nb === n || nb <= 1) this.fgB = this.fgrid;
      else {
        const L = this.fgBL;
        L.length = 0;
        for (let i = 0; i < n; i++) if (objs[i].radius >= HORROR.r) L.push(objs[i]);
        (this.fgBown ||= new SpatialGrid(64, this.gridHalf)).build(L, 0);
        this.fgB = this.fgBown;
      }
      if (this._ft0.length < n) this._ft0 = new Uint8Array(n * 2);
      this._ft0.set(team.subarray(0, n));
      this._moved.length = 0;
      // the 8-block squares any body covers (its box, a hair wider)
      const half = this.gridHalf, N = Math.ceil(half / 4), B = this.foccBox;
      if (!this.focc || this.foccN !== N) { this.focc = new Uint8Array(N * N); this.foccN = N; B[0] = 0; B[1] = 0; B[2] = -1; B[3] = -1; }
      const O = this.focc;
      for (let y = B[1]; y <= B[3]; y++) O.fill(0, y * N + B[0], y * N + B[2] + 1);
      let bx0 = N, by0 = N, bx1 = -1, by1 = -1, ok = true;
      for (let i = 0; i < n; i++) {
        const o = objs[i], r = o.radius + 0.01;
        const x0 = Math.floor((o.x - r + half) / 8), x1 = Math.floor((o.x + r + half) / 8), y0 = Math.floor((o.y - r + half) / 8), y1 = Math.floor((o.y + r + half) / 8);
        if (!(x0 >= 0 && y0 >= 0 && x1 < N && y1 < N)) { ok = false; break; } // one is off the map: no shortcut this tick
        if (x0 < bx0) bx0 = x0; if (x1 > bx1) bx1 = x1; if (y0 < by0) by0 = y0; if (y1 > by1) by1 = y1;
        for (let y = y0; y <= y1; y++) for (let x = x0, c = y * N + x0; x <= x1; x++, c++) O[c] = 1;
      }
      if (!ok) { bx0 = 0; by0 = 0; bx1 = N - 1; by1 = N - 1; } // (wipe it all next time)
      B[0] = bx0; B[1] = by0; B[2] = bx1; B[3] = by1;
      this.foccOK = ok;
    }
    for (let i = 0; i < Fi.n; i++) {
      if ((Fi.hor[i] === 3 || Fi.hor[i] === 4) && (Fi.ab[i] -= DT) <= 0) Fi.ab[i] = this.creatureBoon(i) ? (Fi.hor[i] === 3 ? SUPPORT.dragon : SUPPORT.witch).grace : 1; // a dragon's fury / a witch's curse, when ready and someone fits
      if (Fi.hor[i] === 4) { // a witch horror: up close she stops and strikes WITCH.burst times, WITCH.gap s apart, then crawls on for WITCH.rest s
        if (Fi.sv[i] > 0) { // Fi.sv = strikes left in the burst, Fi.gc = time to the next one (she's stopped: steerFighter)
          if ((Fi.gc[i] -= DT) <= 0) {
            if (this.witchClaw(i)) { Fi.sv[i]--; Fi.gc[i] = WITCH.gap; } else Fi.sv[i] = 0;
            if (!Fi.sv[i]) { Fi.cd[i] = WITCH.rest * (0.85 + 0.3 * this.rng()); this.witchLetGo(i); }
          }
        } else if ((Fi.cd[i] -= DT) <= 0) {
          if (this.witchNear(i)) {
            Fi.sv[i] = WITCH.burst; Fi.gc[i] = WITCH.windup; Fi.at[i] = 0;
            if ((this.now - Fi.t0[i]) % MISSILE_EVERY !== 0) this.fighterPoint(i, this.now); // where her leap starts from
          } else Fi.cd[i] = 0.2;
        }
        continue;
      }
      if (Fi.hor[i] === 3) { // a dragon (second round, 14 Dec 2026): it draws breath for DRAGON.windup s, then breathes DRAGON.count fireballs DRAGON.gap s apart
        if (Fi.sv[i] > 0) { // Fi.sv = fireballs left in this breath, Fi.gc = time to the next one (it hangs in the air facing its mark: steerFighter)
          if ((Fi.gc[i] -= DT) <= 0) {
            const first = Fi.sv[i] === DRAGON.count;
            // It faces its mark before it breathes (14 Dec 2026): still swinging round, it holds its fire up to DRAGON.wait s longer.
            if (first && Fi.gc[i] > -DRAGON.wait && !this.dragonFacing(i)) continue;
            if (first) Fi.cd[i] = Math.max(0, -Fi.gc[i]); // how long it waited: taken off the rest after this breath
            if (this.dragonBreath(i)) { Fi.sv[i]--; Fi.gc[i] = DRAGON.gap - DT / 2; } else Fi.sv[i] = 0;
            if (!Fi.sv[i]) Fi.cd[i] = Math.max(0.4, (DRAGON.cooldown - DRAGON.windup - DRAGON.count * DRAGON.gap) * (0.85 + 0.3 * this.rng()) - Fi.cd[i]);
          }
        } else if ((Fi.cd[i] -= DT) <= 0 && !this.dragonInhale(i)) Fi.cd[i] = 0.2;
        continue;
      }
      if (Fi.hor[i] === 1) { this.horrorMouths(i); continue; }
      if (Fi.hor[i] === 2) { // an angel horror (second round, 14 Dec 2026): in reach she hangs in the air facing her mark and strikes ANGEL.combo times, ANGEL.gap s apart, then flies on
        if ((Fi.gc[i] -= DT) <= 0) Fi.gc[i] = this.angelGrace(i) ? ANGEL.grace : 1; // her white shield, when it's ready and someone needs it
        if (Fi.sv[i] > 0) { // Fi.sv = strokes left in this combo, Fi.ab = time to the next one (she hangs in the air: steerFighter)
          if ((Fi.ab[i] -= DT) <= 0) {
            const A = ANGEL, n = A.combo - Fi.sv[i];
            if (n === 0 && Fi.ab[i] > -A.wait && !this.angelFacing(i)) continue; // still swinging round: she holds the stroke a little
            if (n === 0) Fi.cd[i] = Math.max(0, -Fi.ab[i]); // how long she waited: taken off the rest after the combo
            const way = Fi.at[i] & 1 ? 1 : -1, off = n === A.combo - 1 ? 0 : (n & 1 ? way : -way) * A.fan; // cut, backhand cut, thrust
            if (this.angelSword(i, off)) { Fi.sv[i]--; Fi.ab[i] = A.gap - DT / 2; } else Fi.sv[i] = 0;
            if (!Fi.sv[i]) { // the rest: the whole cycle is ANGEL.cooldown a stroke made, so her damage a second is what it was
              const done = n + (Fi.ab[i] > 0 ? 1 : 0); // strokes that landed (Fi.ab was set again only by a stroke that did)
              Fi.cd[i] = done ? Math.max(0.3, A.cooldown * done * (0.85 + 0.3 * this.rng()) - A.windup - (done - 1) * A.gap - Fi.cd[i]) : 0.2;
            }
          }
        } else if ((Fi.cd[i] -= DT) <= 0 && !this.angelGuard(i)) Fi.cd[i] = 0.2;
        continue;
      }
      Fi.cd[i] -= DT;
      if (Fi.cd[i] > 0 || Fi.rt[i] >= 0) continue; // no shooting while still inside its carrier
      Fi.cd[i] = this.fighterGun(i) ? FIGHTER.cooldown * (0.85 + 0.3 * this.rng()) : 0.2;
    }
  }

  /**
   * Fighters never step onto a big hull's blocks (owner, 2 Dec 2026: "some still make it in a little"; steering alone
   * sometimes can't turn in time at a corner). If this tick's step would end within a block of a live block of a
   * tile-map hull, the part of its velocity going into the hull is taken out and the rest kept at full speed, so it
   * slides along the wall; if even that lands on blocks it waits this tick (velocity zeroed for the step only).
   */
  fighterWall(i) {
    const Fi = this.Fi, x = Fi.x[i], y = Fi.y[i], SP = Fi.hor[i] ? HORROR.speed : FIGHTER.speed;
    let vx = Fi.vx[i], vy = Fi.vy[i];
    const o = this.bigBlockNear(x + vx * DT, y + vy * DT);
    if (!o) return false;
    this.hullGap(o, x, y);
    const nx = this._hnx, ny = this._hny, into = vx * nx + vy * ny;
    if (into < 0) { vx -= into * nx; vy -= into * ny; }
    const sp = Math.hypot(vx, vy);
    if (sp > 1e-6) { vx *= SP / sp; vy *= SP / sp; } else { vx = nx * SP; vy = ny * SP; }
    if (this.bigBlockNear(x + vx * DT, y + vy * DT) && !this.bigBlockNear(x, y)) {
      // Nowhere to slide this tick: hold here, still facing along the wall, and try again next tick.
      Fi.vx[i] = vx * 1e-6; Fi.vy[i] = vy * 1e-6;
      return true;
    }
    Fi.vx[i] = vx; Fi.vy[i] = vy;
    return true; // at a wall: it steers again next tick (FIGHTER_STEER)
  }

  /**
   * A horror is a body HORROR.r across, not a point (owner, 8 Dec 2026, third round: "sometimes parts of their body move
   * into other ships… fix the collision and how they avoid ships and debris"). After steering, if this tick's step would
   * leave it closer than HORROR.r + HORROR_SKIN to any ship's or wreck's hull (the box round its live blocks; the real
   * outline for big hulls), or closer than 2 × HORROR.r to another horror, the step is bent out by the shortfall, so it
   * slides round instead of sinking in; a ship ramming it shoves it aside. The step stays a velocity (the replay records
   * points every 0.3 s and the viewer joins them), at most HORROR_SHOVE × its speed.
   */
  horrorBody(i) {
    const Fi = this.Fi, H = Fi.hor[i] === 4 ? WITCH : Fi.hor[i] === 3 ? DRAGON : Fi.hor[i] === 2 ? ANGEL : HORROR, R = H.r + HORROR_SKIN, x = Fi.x[i], y = Fi.y[i]; // angels (11 Dec 2026) too: same body size
    let px = x + Fi.vx[i] * DT, py = y + Fi.vy[i] * DT;
    for (let pass = 0; pass < 3; pass++) { // other bodies give way first, so the push off a hull has the last word (13 Dec 2026: a horror squeezed
      // between another horror and a stream of debris was pushed back into a chip)
      let moved = false;
      if (this.hN + this.aN + this.dN + this.wN > 1) { // other horrors and angels, where last tick's fighter grid has them (its own entry is exactly at x, y)
        const far = H.r + Math.max(HORROR.r, DRAGON.r);
        this.fgB.queryBox(px - far, py - far, px + far, py + far, (o) => {
          if (o.radius < HORROR.r || (o.x === x && o.y === y)) return; // fighters aren't bodies
          const dx = px - o.x, dy = py - o.y, d = Math.hypot(dx, dy), need = H.r + o.radius;
          if (d >= need) return;
          const k = (need - d) / 2 / (d || 1); // each gives way half
          px += (d ? dx : 1) * k; py += (d ? dy : 0) * k; moved = true;
        });
      }
      // (No hull's box within reach, even after its step this tick: nothing to ask the grid. buildClear, 27 Dec 2026.)
      if (!(this.clrT === this.now && this.clearAt(px, py) > R * 1.4143 + this.clrV + 0.01)) this.grid.queryBox(px - R, py - R, px + R, py + R, (o) => {
        if (o.dead || !o.types) return;
        // Against where the ship or wreck will be after its own step this tick (ships move after fighters).
        const qx = px - (o.vx || 0) * DT, qy = py - (o.vy || 0) * DT;
        const dx = qx - o.x, dy = qy - o.y, lx = dx * o.c + dy * o.s - o.bcx, ly = -dx * o.s + dy * o.c - o.bcy;
        if (!(Math.abs(lx) < o.bhw + R && Math.abs(ly) < o.bhh + R)) return;
        // A ship can also swing its ends round or change course this tick (3.0 thrusters: sideways pushes): keep that much further off.
        const Rs = o.kind === 0 && !o.fixed ? R + Math.min(2, o.turn * DT * Math.max(o.bhw, o.bhh)) : R;
        const g = this.hullGap(o, qx, qy);
        if (g >= Rs) return;
        px += this._hnx * (Rs - g); py += this._hny * (Rs - g); moved = true;
      });
      if (!moved) break;
    }
    let vx = (px - x) / DT, vy = (py - y) / DT;
    const sp = Math.hypot(vx, vy), cap = H.speed * HORROR_SHOVE;
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    Fi.vx[i] = vx; Fi.vy[i] = vy;
  }

  /**
   * A fighter on its way to (ax, ay) with a big hull of its own side or an ally (tile map: a fortress, a giant; not tg) in the way (owner, 14 Dec 2026: "friendly
   * fighters get slid along the aegis fortress instead of heading to the enemy"): sliding along a wall the way it was going trapped
   * them in the pockets between a fortress's arms, and some stopped dead in a corner. Only while the straight line on is blocked by
   * the hull's squares: inside its grid it takes the way out (xdist, buildTileDist); just outside (DETOUR_M) it heads for the corner of
   * the grid that takes it round on the shorter side. The world heading, or NaN (nothing in the way); _dtr = the hull.
   */
  fighterDetour(x, y, ax, ay, tg, team) {
    let best = NaN;
    this._dtr = null;
    if (!this.blist.length) return best; // no big hull anywhere
    // (27 Dec 2026: the big hulls' own grid, filed cell for cell as the main one: the same hulls in the same order, without every wreck
    // and small ship round a late fighter being looked through to find them.)
    this.bgrid.queryBox(x - 1, y - 1, x + 1, y + 1, (o) => {
      if (best === best || o.dead || !o.tiles || o === tg || o.kind !== SHIP || (o.team !== team && !this.fr[(team << 4) | o.team])) return; // its own side's and allies' only (owner, 14 Dec 2026: enemy fighters already fly along an Aegis well)
      const hw = o.w / 2, hh = o.h / 2, M = DETOUR_M;
      const dx = x - o.x, dy = y - o.y, lx = dx * o.c + dy * o.s, ly = -dx * o.s + dy * o.c;
      if (Math.abs(lx) > hw + M || Math.abs(ly) > hh + M) return;
      const ex = ax - o.x, ey = ay - o.y, tx = ex * o.c + ey * o.s, ty = -ex * o.s + ey * o.c;
      if (!this.tilesOnLine(o, lx, ly, tx, ty)) return;
      let la = NaN;
      // What it's after is in among this hull's arms (or right beside it): the way there over open squares (markField).
      if (HULLS.round && Math.abs(tx) < hw + M && Math.abs(ty) < hh + M) la = this.markWay(o, lx, ly, tx, ty);
      if (la === la) { /* found */ } else
      if (Math.abs(lx) < hw && Math.abs(ly) < hh) { // in the grid: one square nearer the way out
        if (!o.tdist || (o.tdirty && this.now - o.tdistT >= 10)) this.buildTileDist(o);
        const X = o.xdist, T = o.tiles, tw = o.tw, th = o.th, gx = lx + hw, gy = ly + hh, cx = Math.floor(gx / TILE), cy = Math.floor(gy / TILE);
        if (cx < 0 || cy < 0 || cx >= tw || cy >= th) return;
        const v0 = X[cy * tw + cx];
        if (v0 >= 1e9) return; // on a hull square or closed in: the usual steering
        if (v0 === 0) { // on the edge: straight out
          const m = Math.min(gx, o.w - gx, gy, o.h - gy);
          la = m === gx ? Math.PI : m === o.w - gx ? 0 : m === gy ? -Math.PI / 2 : Math.PI / 2;
        } else {
          let bv = v0, bx = 0, by = 0;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const nx = cx + ox, ny = cy + oy;
            if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
            if (ox && oy && (T[cy * tw + nx] || T[ny * tw + cx])) continue;
            const v = X[ny * tw + nx];
            if (v < bv) { bv = v; bx = nx; by = ny; }
          }
          if (bv >= v0) return;
          la = Math.atan2((by + 0.5) * TILE - gy, (bx + 0.5) * TILE - gx);
        }
      } else { // just outside: the corner (half the margin out) that makes the way round shortest, not one it is already at
        const kx = hw + M / 2, ky = hh + M / 2;
        let bd = Infinity;
        if (HULLS.round) {
          // The corners in order (22 Dec 2026): how far it still is from each corner, straight on if the hull's box isn't in the way,
          // else by the next corner along; then the corner it can fly straight to with the shortest way in all. (Before, a fighter at a
          // corner from which the hull was still in the way was sent to the next corner, and eight blocks on back to the first, "the
          // corner that makes the way shortest": Xanisra Major, 60% of an Aegis's fighters' time spent circling its corners.)
          const rem = this._rem;
          for (let q = 0; q < 4; q++) { const qx = q & 1 ? kx : -kx, qy = q & 2 ? ky : -ky; rem[q] = this.segHitsBox(qx, qy, tx, ty, hw, hh) ? Infinity : Math.hypot(tx - qx, ty - qy); }
          for (let pass = 0; pass < 2; pass++) for (let q = 0; q < 4; q++) rem[q] = Math.min(rem[q], 2 * kx + rem[q ^ 1], 2 * ky + rem[q ^ 2]);
          let br = Infinity;
          for (let q = 0; q < 4; q++) {
            const qx = q & 1 ? kx : -kx, qy = q & 2 ? ky : -ky, d0 = Math.hypot(qx - lx, qy - ly);
            if (rem[q] === Infinity || d0 < 1 || this.segHitsBox(lx, ly, qx, qy, hw, hh)) continue;
            const d = d0 + rem[q];
            if (d < bd - 1e-6 || (d < bd + 1e-6 && rem[q] < br)) { bd = d; br = rem[q]; la = Math.atan2(qy - ly, qx - lx); }
          }
        }
        if (la !== la) for (let q = 0; q < 4; q++) {
          const qx = q & 1 ? kx : -kx, qy = q & 2 ? ky : -ky, d0 = Math.hypot(qx - lx, qy - ly);
          if (d0 < 8 || this.segHitsBox(lx, ly, qx, qy, hw, hh)) continue;
          const d = d0 + Math.hypot(tx - qx, ty - qy);
          if (d < bd) { bd = d; la = Math.atan2(qy - ly, qx - lx); }
        }
        if (la !== la) return;
      }
      best = la + Math.atan2(o.s, o.c);
      this._dtr = o;
    });
    return best;
  }

  /**
   * The way for a fighter to a mark in among the arms of its own side's big hull o (22 Dec 2026, HULLS.round): steps over open
   * squares from every square of o's grid, and of a margin DETOUR_R squares round it (so the way can lead round the outside of an
   * arm), to the square of (tx, ty) (o's frame, blocks from its middle). Diagonal steps only where both squares beside are open,
   * as for the way out (buildTileDist). One map serves every mark within MARK_CELL squares for MARK_TICKS ticks (and until the hull
   * loses blocks); at most MARK_MAX maps are kept. Sixteenths of a square in a Uint16Array, 0xffff = no way. null: the mark is
   * outside the margin.
   */
  markField(o, tx, ty) {
    const R = DETOUR_R, tw = o.tw, th = o.th, ew = tw + 2 * R, eh = th + 2 * R;
    const cx = Math.floor((tx + o.w / 2) / TILE) + R, cy = Math.floor((ty + o.h / 2) / TILE) + R;
    if (cx < 0 || cy < 0 || cx >= ew || cy >= eh) return null;
    if (!o.tdist || (o.tdirty && this.now - o.tdistT >= 10)) this.buildTileDist(o);
    const key = (o.id * 512 + ((cy / MARK_CELL) | 0)) * 512 + ((cx / MARK_CELL) | 0);
    let f = this.markFields.get(key);
    if (f && f.hull === o.tdistT && this.now - f.t < MARK_TICKS) return f;
    if (!f) {
      if (this.markFields.size >= MARK_MAX) this.markFields.clear();
      this.markFields.set(key, f = { d: new Uint16Array(ew * eh), q: null, t: 0, hull: 0, ew, eh });
    }
    const D = f.d, T = o.tiles, Q = this._markQ && this._markQ.length >= ew * eh ? this._markQ : (this._markQ = new Int32Array(ew * eh));
    f.t = this.now; f.hull = o.tdistT;
    D.fill(0xffff);
    const open = (x, y) => { const gx = x - R, gy = y - R; return gx < 0 || gy < 0 || gx >= tw || gy >= th || !T[gy * tw + gx]; };
    let qh = 0, qt = 0;
    // From the mark's own square; if that one holds blocks (it is hard against a wall), from the open squares beside it.
    if (open(cx, cy)) { D[cy * ew + cx] = 0; Q[qt++] = cy * ew + cx; }
    else for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if (nx >= 0 && ny >= 0 && nx < ew && ny < eh && open(nx, ny)) { D[ny * ew + nx] = 0; Q[qt++] = ny * ew + nx; }
    }
    while (qh < qt) {
      const i = Q[qh++], x = i % ew, y = (i / ew) | 0, v = D[i];
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= ew || ny >= eh) continue;
        const j = ny * ew + nx;
        if (D[j] !== 0xffff || !open(nx, ny)) continue;
        if (ox && oy && (!open(nx, y) || !open(x, ny))) continue;
        D[j] = Math.min(0xfffe, v + (ox && oy ? 23 : 16)); Q[qt++] = j;
      }
    }
    return f;
  }

  /** The heading (o's frame) from (lx, ly) along markField's way to (tx, ty), looking MARK_AHEAD squares on; NaN: no way from here. */
  markWay(o, lx, ly, tx, ty) {
    const f = this.markField(o, tx, ty);
    if (!f) return NaN;
    const R = DETOUR_R, D = f.d, ew = f.ew, eh = f.eh, T = o.tiles, tw = o.tw, th = o.th;
    const gx = lx + o.w / 2 + R * TILE, gy = ly + o.h / 2 + R * TILE;
    let cx = Math.floor(gx / TILE), cy = Math.floor(gy / TILE);
    if (cx < 0 || cy < 0 || cx >= ew || cy >= eh) return NaN;
    let v = D[cy * ew + cx];
    if (v === 0xffff || v === 0) return NaN;
    const open = (x, y) => { const ax = x - R, ay = y - R; return ax < 0 || ay < 0 || ax >= tw || ay >= th || !T[ay * tw + ax]; };
    let moved = false;
    for (let k = 0; k < MARK_AHEAD && v > 0; k++) {
      let bv = v, bx = -1, by = -1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox, ny = cy + oy;
        if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= ew || ny >= eh) continue;
        const u = D[ny * ew + nx];
        if (u >= bv) continue;
        if (ox && oy && (!open(nx, cy) || !open(cx, ny))) continue;
        bv = u; bx = nx; by = ny;
      }
      if (bx < 0) break;
      cx = bx; cy = by; v = bv; moved = true;
    }
    return moved ? Math.atan2((cy + 0.5) * TILE - gy, (cx + 0.5) * TILE - gx) : NaN;
  }

  /** Does the line from (x0, y0) to (x1, y1), in o's frame (blocks from its middle), cross a square of o's that holds blocks? */
  tilesOnLine(o, x0, y0, x1, y1) {
    const hw = o.w / 2, hh = o.h / 2, dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1; // the part of the line inside the grid (Liang-Barsky; the four edges written out, 27 Dec 2026: it made five arrays a call)
    for (let k = 0; k < 4; k++) {
      const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy, q = k === 0 ? x0 + hw : k === 1 ? hw - x0 : k === 2 ? y0 + hh : hh - y0;
      if (p === 0) { if (q < 0) return false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    const len = Math.hypot(dx, dy) || 1, T = o.tiles, tw = o.tw, th = o.th;
    for (let d = Math.max(t0 * len, TILE); d <= t1 * len; d += TILE / 2) { // from a square ahead: its own square may hold the wall it slides along
      const tx = Math.floor((x0 + (dx * d) / len + hw) / TILE), ty = Math.floor((y0 + (dy * d) / len + hh) / TILE);
      if (tx >= 0 && ty >= 0 && tx < tw && ty < th && T[ty * tw + tx]) return true;
    }
    return false;
  }

  /** Does the segment cross the inside of the box |x| < hw, |y| < hh? */
  segHitsBox(x0, y0, x1, y1, hw, hh) {
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, x0 + hw], [dx, hw - x0], [-dy, y0 + hh], [dy, hh - y0]]) {
      if (p === 0) { if (q <= 0) return false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return t1 - t0 > 1e-6;
  }

  /** A tile-map (big) hull with a live block within a block of (x, y), or null. */
  bigBlockNear(x, y) {
    if (this.clrT === this.now && this.clearAt(x, y) > 1.5) return null; // no hull's box within reach (buildClear; 28 Dec 2026)
    let hit = null;
    this.grid.queryBox(x - 1, y - 1, x + 1, y + 1, (o) => {
      if (hit || o.dead || !o.tiles) return;
      const dx = x - o.x, dy = y - o.y;
      const gx = Math.floor(dx * o.c + dy * o.s + o.w / 2), gy = Math.floor(-dx * o.s + dy * o.c + o.h / 2);
      if (gx < -1 || gy < -1 || gx > o.w || gy > o.h) return;
      for (let j = Math.max(0, gy - 1); j <= Math.min(o.h - 1, gy + 1) && !hit; j++)
        for (let k = Math.max(0, gx - 1); k <= Math.min(o.w - 1, gx + 1); k++) {
          const c = j * o.w + k;
          if (o.types[c] && o.hp[c] > 0) { hit = o; break; }
        }
    });
    return hit;
  }

  /**
   * A fighter still inside its carrier follows the bay's route (ship-local points, so it moves
   * with the ship) at full speed. Out past the hull, or if the carrier is destroyed, it flies free
   * along the last leg and steers normally a couple of ticks later.
   */
  taxiFighter(i) {
    const Fi = this.Fi, R = this.fRoutes[Fi.rt[i]], e = R.e, pts = R.pts, n = pts.length / 2;
    if (e.dead) { Fi.rt[i] = -1; Fi.ln[i] = 2; return; }
    let step = FIGHTER.speed * DT, lx = Fi.lx[i], ly = Fi.ly[i], k = Fi.rs[i];
    while (step > 0 && k < n) {
      const dx = pts[k * 2] - lx, dy = pts[k * 2 + 1] - ly, d = Math.hypot(dx, dy);
      if (d <= step) { lx = pts[k * 2]; ly = pts[k * 2 + 1]; step -= d; k++; }
      else { lx += (dx / d) * step; ly += (dy / d) * step; step = 0; }
    }
    Fi.lx[i] = lx; Fi.ly[i] = ly; Fi.rs[i] = k;
    Fi.x[i] = e.x + lx * e.c - ly * e.s; Fi.y[i] = e.y + lx * e.s + ly * e.c;
    // Heading = the leg it's on (or the last one), turned with the ship; moving with the ship too.
    const j = Math.min(k, n - 1), ax = pts[j * 2] - pts[j * 2 - 2], ay = pts[j * 2 + 1] - pts[j * 2 - 1], d = Math.hypot(ax, ay) || 1;
    Fi.vx[i] = ((ax * e.c - ay * e.s) / d) * FIGHTER.speed + e.vx; Fi.vy[i] = ((ax * e.s + ay * e.c) / d) * FIGHTER.speed + e.vy;
    if (k >= n) { Fi.rt[i] = -1; Fi.ln[i] = 2; }
  }

  /**
   * Head for the target ship, then circle it `orbit` blocks off its hull (half the fighters each
   * way round). A dead or disarmed target: every 5 ticks look for the nearest armed enemy ship.
   */
  steerFighter(i) {
    const Fi = this.Fi, hor = Fi.hor[i] !== 0, F = Fi.hor[i] === 4 ? WITCH : Fi.hor[i] === 3 ? DRAGON : Fi.hor[i] === 2 ? ANGEL : hor ? HORROR : FIGHTER, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i]; // hor: a horror or an angel (a body, not a fighter)
    const sk = this._stK; // ticks this steering stands for (FIGHTER_STEER)
    const prey = !hor && this.fFoeLast[team] ? this.huntFighter(i) : -1; // horrors and angels go for ships, swatting fighters only in reach
    let tg = prey >= 0 ? null : this.byId[Fi.target[i]];
    // A horror turns on whatever armed ship is nearest, looking again every 2 s (it doesn't chase one ship across the map).
    if (hor && tg && (this.now + Fi.rec[i]) % 20 < sk) tg = null;
    if (prey < 0 && (!tg || tg.dead || tg.kind !== SHIP || !armedShip(tg) || this.fr[(team << 4) | tg.team])) {
      tg = null;
      if ((this.now + Fi.rec[i]) % 5 < sk) {
        const pool = this.foeArmed[team] || [];
        let bd = Infinity;
        const look = (o) => { const d = (o.x - x) ** 2 + (o.y - y) ** 2; if (d < bd) { bd = d; tg = o; } };
        if (pool.length <= 32) for (const o of pool) look(o);
        else {
          if (hor) this.grid.queryBox(x - 250, y - 250, x + 250, y + 250, (o) => { if (o.kind === SHIP && !o.dead && armedShip(o) && !this.fr[(team << 4) | o.team]) look(o); });
          if (!tg) for (let k = 0; k < 24; k++) look(pool[(this.rng() * pool.length) | 0]);
        }
        Fi.target[i] = tg ? tg.id : -1;
      }
    }
    // A dragon drawing breath or breathing steers by the heading it remembers (Fi.hd), not by the way it last moved: a shove off a
    // hull or another body turned its velocity, and with it its "heading", away from its mark in the middle of a breath (14 Dec 2026).
    const breathing = (Fi.hor[i] === 3 || Fi.hor[i] === 2) && Fi.sv[i] > 0; // an angel horror in a combo hangs in the air facing her mark the same way (14 Dec 2026)
    const dir = Fi.rec[i] & 1 ? 1 : -1, cur = breathing ? Fi.hd[i] : Math.atan2(Fi.vy[i], Fi.vx[i]);
    let want, speed = F.speed, detour = null;
    const casting = Fi.hor[i] === 4 && Fi.sv[i] > 0; // a witch horror striking: she stops almost dead, facing her mark
    if (casting) speed *= WITCH.still;
    if (breathing) speed *= F.hover; // it hangs in the air, swung round to face its mark
    if (prey >= 0) { // dogfight: chase the enemy fighter, leading it a little; out of gun range, afterburner
      // Where the prey was at the start of this tick: fighters earlier in the list have already moved, later ones not,
      // and steering by the newer position gave whichever side's fighters come later in the list the better aim.
      const back = prey < i ? DT : 0, px = Fi.x[prey] - Fi.vx[prey] * back, py = Fi.y[prey] - Fi.vy[prey] * back;
      const pd = Math.hypot(px - x, py - y), t = Math.min(pd / F.speed, 1.5) * 0.5;
      if (pd > F.range * 0.8) speed *= FIGHTER_BURN;
      want = Math.atan2(py + Fi.vy[prey] * t - y, px + Fi.vx[prey] * t - x);
    } else if (!tg) want = cur + dir; // nothing to fight: circle where it is
    else {
      // Distance to the target's real hull, not to a circle round its centre (owner, 1 Dec 2026: fighters
      // circled Aegis fortresses out of gun range: the circle round a big square or hollow hull is up to
      // ~100+ blocks from its nearest block along most of the way round).
      const g = this.hullGap(tg, x, y);
      if (hor) this.lastClosing = this.now; // a horror or angel coming for a ship keeps the battle going
      if (g > F.orbit + 40) { // on the way in: lead the target a little
        const d = Math.hypot(tg.x - x, tg.y - y), t = Math.min(d / F.speed, 2);
        const big = tg.tiles && g > 0; // a big hull: head for its nearest real block, not its (maybe hollow) middle
        want = big
          ? Math.atan2(-this._hny * g + tg.vy * t, -this._hnx * g + tg.vx * t)
          : Math.atan2(tg.y + tg.vy * t - y, tg.x + tg.vx * t - x);
        if (!hor) { // another big hull in the way: round it, not along it (fighterDetour)
          const ax = big ? x - this._hnx * g : tg.x, ay = big ? y - this._hny * g : tg.y, dw = this.fighterDetour(x, y, ax, ay, tg, team);
          if (dw === dw) { want = dw; detour = this._dtr; }
        }
      } else { // circling: along the hull, bent in or out to hold `orbit` blocks off it
        want = Math.atan2(-this._hny, -this._hnx) + dir * (Math.PI / 2 - Math.max(-0.7, Math.min(0.7, (g - F.orbit) / FIGHTER_BEND)));
      }
    }
    if (!hor && detour === null && (tg || prey >= 0) && (Fi.cx[i] !== 0 || Fi.cy[i] !== 0)) {
      const push = Fi.cy[i] * Math.cos(want) - Fi.cx[i] * Math.sin(want); // the part of it to its side
      want += Math.max(-1, Math.min(1, push)) * FIGHTER_SPREAD.bend * (prey >= 0 ? 0.5 : 1);
    }
    if (casting && tg) want = Math.atan2(tg.y - y, tg.x - x); // a witch faces the ship she's firing at
    if (breathing) { const bt = Fi.ft[i] >= 0 ? this.byId[Fi.ft[i]] : null; if (bt && !bt.dead) want = Math.atan2(bt.y + Fi.ly[i] - y, bt.x + Fi.lx[i] - x); } // a dragon faces the spot it breathes at
    // Keep out of hulls and wrecks (owner: no flying through ships and debris; real collisions would
    // cost too much): look 0.7 s ahead, and if that point is inside a ship's or wreck's box, steer
    // round it the way it is already turning, a little outward.
    // Already inside one (a ship moved onto it, a wreck broke off over it): turn straight out.
    // Big hulls (tile maps: fortresses, giants) use the outline right there, not the direction from their
    // middle, which across a 700-block fortress can point along or into a wall (owner, 2 Dec 2026).
    // Horrors (8 Dec 2026, third round) are a body HORROR.r across and turn slowly: they look further ahead with their whole
    // body, and slide along the hull's outline (its nearest side), not off at an angle from its middle.
    const bodyPad = hor ? F.r + HORROR_SKIN : 0;
    let o = this.solidAt(x, y, hor ? bodyPad * 0.6 : 1), boost = 2.5;
    if (o) {
      if (o.tiles || hor) { this.hullGap(o, x, y); want = Math.atan2(this._hny, this._hnx); } else want = Math.atan2(y - o.y, x - o.x);
    } else {
      if (breathing) { // a dragon breathing keeps facing its mark: with a hull or wreck close ahead it all but stops (horrorBody still holds it off)
        o = null;
        const hx = Math.cos(cur) * speed, hy = Math.sin(cur) * speed;
        if (this.solidAt(x + hx * 0.5, y + hy * 0.5, bodyPad) || this.solidAt(x + hx * 1.1, y + hy * 1.1, bodyPad)) speed *= 0.15;
      } else if (hor) { for (const s of HORROR_LOOK) if ((o = this.solidAt(x + Fi.vx[i] * s, y + Fi.vy[i] * s, bodyPad))) break; }
      else o = this.solidAt(x + Fi.vx[i] * 0.3, y + Fi.vy[i] * 0.3, 3) || this.solidAt(x + Fi.vx[i] * 0.7, y + Fi.vy[i] * 0.7, 3);
      boost = 1.5;
      if (o && (o.tiles || hor)) {
        // Slide along the hull the way it's already going, angled a little away from it.
        this.hullGap(o, x, y);
        // Going round a big hull (fighterDetour): slide the way the detour heads, not the way it happens to be going.
        const nx = this._hnx, ny = this._hny, s = (o === detour ? -ny * Math.cos(want) + nx * Math.sin(want) : -ny * Fi.vx[i] + nx * Fi.vy[i]) >= 0 ? 1 : -1;
        want = Math.atan2(s * nx + 0.6 * ny, -s * ny + 0.6 * nx);
      } else if (o) {
        const side = (x - o.x) * Fi.vy[i] - (y - o.y) * Fi.vx[i] >= 0 ? 1 : -1;
        want = Math.atan2(y - o.y, x - o.x) + side * 1.2;
      }
    }
    let da = want - cur;
    da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
    const step = (o ? F.turn * boost : breathing ? F.turn * F.swing : F.turn) * DT * sk, a = cur + Math.max(-step, Math.min(step, da));
    if (breathing) Fi.hd[i] = a;
    Fi.vx[i] = Math.cos(a) * speed; Fi.vy[i] = Math.sin(a) * speed;
    this._again = o !== null || detour !== null; // a hull or wreck ahead, or on its way round one: it steers again next tick (FIGHTER_STEER)
  }

  /**
   * Each side's fighters (not creatures, not those still in their carrier) added up by FIGHTER_SPREAD.cell squares: how many and the sums
   * of their places, in a hashed table (a square whose slot another holds is left out: only a push missed). 28 Dec 2026.
   */
  buildCrowd() {
    const Fi = this.Fi, n = Fi.n, S = FIGHTER_SPREAD.cell;
    if (!this.crK || this.crK.length < n * 4) {
      const m = 1 << Math.max(12, Math.ceil(Math.log2(n * 4 + 1)));
      this.crK = new Float64Array(m).fill(-1); this.crS = new Float64Array(m * 3); this.crU = new Int32Array(m); this.crN = 0;
    }
    const K = this.crK, V = this.crS, U = this.crU, mask = K.length - 1;
    for (let k = 0; k < this.crN; k++) K[U[k]] = -1;
    let used = 0;
    for (let i = 0; i < n; i++) {
      if (Fi.hor[i] || Fi.rt[i] >= 0) continue;
      const cx = Math.floor(Fi.x[i] / S) + 32768, cy = Math.floor(Fi.y[i] / S) + 32768, key = (cx * 65536 + cy) * 16 + Fi.team[i];
      const h = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(Fi.team[i] + 1, 83492791)) & mask, v = h * 3;
      if (K[h] === -1) { K[h] = key; U[used++] = h; V[v] = 0; V[v + 1] = 0; V[v + 2] = 0; }
      else if (K[h] !== key) continue;
      V[v]++; V[v + 1] += Fi.x[i]; V[v + 2] += Fi.y[i];
    }
    this.crN = used;
    // Each one's push away from the friends in its square and the eight round it, for steerFighter to turn into a bend.
    const G = FIGHTER_SPREAD.gap;
    for (let i = 0; i < n; i++) {
      Fi.cx[i] = 0; Fi.cy[i] = 0;
      if (Fi.hor[i] || Fi.rt[i] >= 0) continue;
      const x = Fi.x[i], y = Fi.y[i], cx = Math.floor(x / S) + 32768, cy = Math.floor(y / S) + 32768, tk = Math.imul(Fi.team[i] + 1, 83492791);
      let px = 0, py = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const kx = cx + a, ky = cy + b, h = (Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ tk) & mask;
        if (K[h] !== (kx * 65536 + ky) * 16 + Fi.team[i]) continue;
        let m = V[h * 3], mx = V[h * 3 + 1], my = V[h * 3 + 2];
        if (!a && !b) { m--; mx -= x; my -= y; } // not itself
        if (m < 1) continue;
        let dx = x - mx / m, dy = y - my / m, d = Math.sqrt(dx * dx + dy * dy);
        if (d >= G) continue;
        const f = (1 - d / G) * (m < 4 ? m : 4);
        if (d < 0.5) { const q = Fi.rec[i] & 1 ? 1 : -1; dx = -Fi.vy[i] * q; dy = Fi.vx[i] * q; d = Math.sqrt(dx * dx + dy * dy) || 1; } // right on top of them: off to its own side
        px += (dx / d) * f; py += (dy / d) * f;
      }
      Fi.cx[i] = px; Fi.cy[i] = py;
    }
  }

  /**
   * The enemy fighter fighter i is hunting (its index now), or -1. Keeps its prey while it lives and stays within
   * FIGHTER_HUNT × 1.5, looking again every FIGHTER_LOOK ticks; with none, every FIGHTER_IDLE ticks. A look is
   * bounded so dense swarms stay cheap: the nearest enemy within FIGHTER_NEAR (every fighter there looked at: stopping
   * after the first few favoured one side, since the grid is scanned left to right), else FIGHTER_SAMPLE random fighters, the nearest enemy within FIGHTER_HUNT. Fighters still taxiing out of a
   * carrier aren't hunted.
   */
  huntFighter(i) {
    const Fi = this.Fi, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], phase = this.now + Fi.rec[i];
    let j = Fi.fi[i];
    if (j >= 0 && (j >= Fi.n || Fi.uid[j] !== Fi.ft[i])) j = -1; // its slot moved (a fighter was removed): look again
    if (j >= 0 && (Fi.hp[j] <= 0 || (Fi.x[j] - x) ** 2 + (Fi.y[j] - y) ** 2 > (FIGHTER_HUNT * 1.5) ** 2)) j = -1;
    if (j >= 0 && phase % FIGHTER_LOOK >= this._stK) return j;
    if (j < 0 && Fi.ft[i] === -2 && phase % FIGHTER_IDLE >= this._stK) return -1; // looked lately, none about
    let best = -1, bd = Infinity;
    const ok = (k) => k < Fi.n && Fi.hp[k] > 0 && Fi.rt[k] < 0 && this.fighterFoe(k, team);
    const r = FIGHTER_NEAR;
    {
      // Its side's enemies only (fgF), the walk written out. The grids are last tick's: a slot a fighter was moved into since
      // (another was shot down) may now hold an enemy where the grid filed a friend; the old search met it there, so those are
      // looked at too (_moved, by the cells the old one was filed in).
      const g = this.fgF[team], n = g.n, start = g.start, count = g.count, items = g.items, ents = g.ents, q = ++g.qid, r2 = r * r;
      const x0 = g.cx(x - r), x1 = g.cx(x + r), y0 = g.cx(y - r), y1 = g.cx(y + r);
      for (let cy = y0; cy <= y1; cy++) {
        for (let c = cy * n + x0, cEnd = cy * n + x1; c <= cEnd; c++) {
          const m = count[c];
          if (!m) continue;
          for (let p = start[c], pEnd = p + m; p < pEnd; p++) {
            const o = ents[items[p]];
            if (o._q === q) continue;
            o._q = q;
            const k = o.i;
            if (ok(k)) { const d = (Fi.x[k] - x) ** 2 + (Fi.y[k] - y) ** 2; if (d < bd && d <= r2) { bd = d; best = k; } }
          }
        }
      }
      const M = this._moved;
      if (g !== this.fgrid && M.length) {
        const F = this.fgrid, ft0 = this._ft0, T = team << 4, fr = this.fr;
        for (let p = 0; p < M.length; p++) {
          const k = M[p];
          if (!fr[T | ft0[k]] || F.ex1[k] < x0 || F.ex0[k] > x1 || F.ey1[k] < y0 || F.ey0[k] > y1) continue; // filed as an enemy: met above; or outside the search
          if (ok(k)) { const d = (Fi.x[k] - x) ** 2 + (Fi.y[k] - y) ** 2; if (d < bd && d <= r2) { bd = d; best = k; } }
        }
      }
    }
    if (best < 0) {
      bd = FIGHTER_HUNT * FIGHTER_HUNT;
      for (let s = 0; s < FIGHTER_SAMPLE; s++) {
        const k = (this.rng() * Fi.n) | 0;
        if (!ok(k)) continue;
        const d = (Fi.x[k] - x) ** 2 + (Fi.y[k] - y) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
    }
    if (best >= 0) j = best;
    if (j < 0) { Fi.ft[i] = -2; Fi.fi[i] = -1; return -1; }
    Fi.ft[i] = Fi.uid[j]; Fi.fi[i] = j;
    return j;
  }

  /** True if (x, y) lies on a live block of any ship or wreck. */
  /** True if ship o has a live block at (x, y). */
  liveBlockOf(o, x, y) {
    const dx = x - o.x, dy = y - o.y, gx = Math.floor(dx * o.c + dy * o.s + o.w / 2), gy = Math.floor(-dx * o.s + dy * o.c + o.h / 2);
    if (gx < 0 || gy < 0 || gx >= o.w || gy >= o.h) return false;
    const i = gy * o.w + gx;
    return o.types[i] !== 0 && o.hp[i] > 0;
  }

  blockAt(x, y) {
    let hit = false;
    this.grid.queryBox(x, y, x, y, (o) => {
      if (o.dead || o.retired) return false;
      const dx = x - o.x, dy = y - o.y;
      if (dx * dx + dy * dy > (o.radius + 1) ** 2) return false;
      const gx = Math.floor(dx * o.c + dy * o.s + o.w / 2), gy = Math.floor(-dx * o.s + dy * o.c + o.h / 2);
      if (gx < 0 || gy < 0 || gx >= o.w || gy >= o.h) return false;
      const i = gy * o.w + gx;
      if (o.types[i] && o.hp[i] > 0) { hit = true; return true; }
      return false;
    });
    return hit;
  }

  /**
   * A flak shell about to burst inside a hull at (x, y): the nearest point along its path that is in
   * open space (never inside its target's box), trying back along the path first, then ahead, a block
   * at a time, up to 120 blocks. Sets _ax/_ay; returns how far it moved (negative = back).
   */
  flakOpen(x, y, vx, vy, speed, tg, back) {
    const ux = vx / speed, uy = vy / speed;
    for (let d = 1; d <= 120; d++) {
      for (const s of [-d, d]) {
        if (-s > back) continue;
        const px = x + ux * s, py = y + uy * s;
        if (this.blockAt(px, py) || (s > 0 && tg && !tg.dead && this.boxGap(tg, px, py) <= 0)) continue;
        this._ax = px; this._ay = py;
        return s;
      }
    }
    this._ax = x; this._ay = y;
    return 0;
  }

  /** A ship or wreck whose box (grown by `pad`) holds the point (x, y), or null. */
  solidAt(x, y, pad) {
    if (this.clrT === this.now && this.clearAt(x, y) > pad * 1.4143 + 0.01) return null; // no hull's box within reach (buildClear; 27 Dec 2026)
    let hit = null;
    this.grid.queryBox(x - 1, y - 1, x + 1, y + 1, (o) => {
      if (hit || o.dead) return;
      const dx = x - o.x, dy = y - o.y, lx = dx * o.c + dy * o.s - o.bcx, ly = -dx * o.s + dy * o.c - o.bcy;
      if (!(Math.abs(lx) < o.bhw + pad && Math.abs(ly) < o.bhh + pad)) return;
      if (!o.tiles) { hit = o; return; }
      // A big hollow hull: only the squares that hold blocks are solid (fighters fly into courtyards).
      const gx = lx + o.bcx + o.w / 2, gy = ly + o.bcy + o.h / 2;
      const tx0 = Math.max(0, Math.floor((gx - pad) / TILE)), tx1 = Math.min(o.tw - 1, Math.floor((gx + pad) / TILE));
      const ty0 = Math.max(0, Math.floor((gy - pad) / TILE)), ty1 = Math.min(o.th - 1, Math.floor((gy + pad) / TILE));
      for (let ty = ty0; ty <= ty1 && !hit; ty++) for (let tx = tx0; tx <= tx1; tx++) if (o.tiles[ty * o.tw + tx]) { hit = o; break; }
    });
    return hit;
  }

  /**
   * Distance from (x, y) to the hull of ship o, and (in _hnx/_hny) the world direction pointing away from
   * it there. Ordinary hulls: the box round their live blocks. Big hulls with a tile map: the distance map
   * over their tiles (nearGap's), read smoothly between tile centres, so a fighter follows the real outline
   * of a fortress, its arms and its courtyards. Used by fighters to circle `orbit` blocks off the hull.
   */
  hullGap(o, x, y) {
    const dx = x - o.x, dy = y - o.y;
    let nx, ny, g;
    if (!o.tiles) {
      const lx = dx * o.c + dy * o.s - o.bcx, ly = -dx * o.s + dy * o.c - o.bcy;
      const ox = Math.abs(lx) - o.bhw, oy = Math.abs(ly) - o.bhh, sx = lx < 0 ? -1 : 1, sy = ly < 0 ? -1 : 1;
      if (ox > 0 || oy > 0) {
        nx = ox > 0 ? sx * ox : 0; ny = oy > 0 ? sy * oy : 0;
        g = Math.hypot(nx, ny); nx /= g; ny /= g;
      } else { g = 0; if (ox > oy) { nx = sx; ny = 0; } else { nx = 0; ny = sy; } }
    } else {
      if (!o.tdist || (o.tdirty && this.now - o.tdistT >= 10)) this.buildTileDist(o);
      const gx = dx * o.c + dy * o.s + o.w / 2, gy = -dx * o.s + dy * o.c + o.h / 2;
      // On a square that holds blocks (inside the hull): the short way out, from the open-distance map
      // (owner, 2 Dec 2026: fighters flew through an Aegis; inside, the distance map is flat at 0, so the
      // old fallback pointed away from the middle, which across a fortress can run along or into a wall).
      const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
      if (tx >= 0 && ty >= 0 && tx < o.tw && ty < o.th && o.tiles[ty * o.tw + tx]) {
        const O = o.odist, ci = ty * o.tw + tx;
        let bv = O[ci], bx = 0, by = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx2 = tx + ox, ny2 = ty + oy;
          const v = nx2 < 0 || ny2 < 0 || nx2 >= o.tw || ny2 >= o.th ? 0 : O[ny2 * o.tw + nx2];
          if (v < bv) { bv = v; bx = ox; by = oy; }
        }
        if (bx || by) {
          const l = Math.hypot(bx, by); nx = bx / l; ny = by / l;
          this._hnx = nx * o.c - ny * o.s; this._hny = nx * o.s + ny * o.c;
          return -Math.max(0, O[ci] * TILE - TILE / 2); // negative: this far in
        }
      }
      g = this.tileGapAt(o, gx, gy);
      nx = this.tileGapAt(o, gx + 2, gy) - this.tileGapAt(o, gx - 2, gy);
      ny = this.tileGapAt(o, gx, gy + 2) - this.tileGapAt(o, gx, gy - 2);
      let l = Math.hypot(nx, ny);
      if (l < 1e-6) { nx = gx - o.w / 2; ny = gy - o.h / 2; l = Math.hypot(nx, ny) || 1; } // flat spot: away from the middle
      nx /= l; ny /= l;
    }
    this._hnx = nx * o.c - ny * o.s; this._hny = nx * o.s + ny * o.c;
    return g;
  }

  /** Big hull o: distance (blocks) from grid point (gx, gy) to its nearest tile holding a block, bilinear between tile centres. */
  tileGapAt(o, gx, gy) {
    const D = o.tdist, tw = o.tw, th = o.th;
    const ox = gx < 0 ? -gx : gx > o.w ? gx - o.w : 0, oy = gy < 0 ? -gy : gy > o.h ? gy - o.h : 0;
    let u = gx / TILE - 0.5, v = gy / TILE - 0.5;
    u = u < 0 ? 0 : u > tw - 1 ? tw - 1 : u; v = v < 0 ? 0 : v > th - 1 ? th - 1 : v;
    const i0 = Math.min(tw - 2, u | 0), j0 = Math.min(th - 2, v | 0);
    if (i0 < 0 || j0 < 0) return Math.hypot(ox, oy) + D[(v | 0) * tw + (u | 0)] * TILE; // a 1-tile-wide map
    const fu = u - i0, fv = v - j0, k = j0 * tw + i0;
    const t = (D[k] * (1 - fu) + D[k + 1] * fu) * (1 - fv) + (D[k + tw] * (1 - fu) + D[k + tw + 1] * fu) * fv;
    return Math.hypot(ox, oy) + Math.max(0, t * TILE - TILE / 2);
  }

  /** Fighter gun: an enemy fighter in reach first (dogfights), else the ship it is circling. */
  fighterGun(i) {
    this.dmgBy = this.Fi.team[i]; this.dmgW = BT.BAY; this.dmgSrc = this.Fi.own[i];
    const Fi = this.Fi, F = FIGHTER, team = Fi.team[i], x = Fi.x[i], y = Fi.y[i], r = F.range;
    const j = this.nearestFighter(x, y, r, team);
    if (j >= 0) {
      this.hurtFighter(j, F.damage * this.kOf(Fi.own[i]));
      this.recBeam(x, y, Fi.x[j], Fi.y[j], team, 3, 1);
      return true;
    }
    const tg = this.byId[Fi.target[i]];
    if (!tg || tg.dead || tg.kind !== SHIP || Math.hypot(tg.x - x, tg.y - y) - tg.radius > r) return false;
    if (!this.aimInRange(tg, x, y, r * r)) return false;
    const dx = this._ax - x, dy = this._ay - y, dd = Math.hypot(dx, dy) || 1;
    const x1 = x + (dx / dd) * r, y1 = y + (dy / dd) * r;
    if (this.sweep(x, y, x1, y1, -1)) {
      const o = this.hitE, t = this.hitT;
      if (this.canDamage(o, team)) this.damageCell(o, this.hitCell, F.damage * this.kOf(Fi.own[i]));
      this.recBeam(x, y, x + (x1 - x) * t, y + (y1 - y) * t, team, 3, 1, null, o);
    } else this.recBeam(x, y, x1, y1, team, 3, 0);
    return true;
  }

  /**
   * Nearest enemy fighter (of `team`) within r of (x, y), or -1. With a ship and weapon given,
   * only fighters that weapon can bear on.
   */
  nearestFighter(x, y, r, team, e = null, w = null) {
    if (!this.fFoe[team]) return -1;
    // A ship's gun (26 Dec 2026): one look per ship a tick says whether any enemy fighter is near the ship at all. A
    // fortress's thousands of idle guns each searched their own reach every few ticks: 13 million searches in a real
    // battle's first 30 s, 1 in 400 finding anything.
    if (e && e.weapons.length >= FIGHTER_LOOK_GUNS) {
      if (this._ffE !== e || this._ffT !== this.now || this._ffR < r) { this._ffE = e; this._ffT = this.now; this._ffR = r; this._ffD = this.fighterNear(e, r); }
      if (this._ffD - Math.hypot(x - e.x, y - e.y) > r + 0.01) return -1; // the nearest one to the ship is out of this gun's reach
    }
    const Fi = this.Fi, hp = Fi.hp, fx = Fi.x, fy = Fi.y, ft = Fi.team, fr = this.fr, ff = this.friendlyFire, tk = team << 4;
    let best = -1, bd = r * r;
    // SpatialGrid.queryBox's walk, written out: no function made and called per search.
    const g = this.fgF[team], n = g.n, start = g.start, count = g.count, items = g.items, ents = g.ents, q = ++g.qid;
    const x0 = g.cx(x - r), x1 = g.cx(x + r), y0 = g.cx(y - r), y1 = g.cx(y + r);
    for (let cy = y0; cy <= y1; cy++) {
      for (let c = cy * n + x0, cEnd = cy * n + x1; c <= cEnd; c++) {
        const m = count[c];
        if (!m) continue;
        for (let k = start[c], kEnd = k + m; k < kEnd; k++) {
          const o = ents[items[k]];
          if (o._q === q) continue;
          o._q = q;
          const j = o.i;
          if (hp[j] <= 0 || !(ff || !fr[tk | ft[j]])) continue;
          const d = (fx[j] - x) ** 2 + (fy[j] - y) ** 2;
          if (d >= bd || (e && !this.bears(e, w, x, y, fx[j], fy[j]))) continue;
          bd = d; best = j;
        }
      }
    }
    return best;
  }

  /** How far from e's middle the nearest live enemy fighter (or horror) is, looking as far as a gun of `reach` anywhere on e could shoot; Infinity: none. */
  fighterNear(e, reach) {
    const Fi = this.Fi, hp = Fi.hp, fx = Fi.x, fy = Fi.y, ft = Fi.team, fr = this.fr, ff = this.friendlyFire, tk = e.team << 4;
    const g = this.fgF[e.team], n = g.n, start = g.start, count = g.count, items = g.items, ents = g.ents, q = ++g.qid;
    const x = e.x, y = e.y, r = e.radius + reach;
    const x0 = g.cx(x - r), x1 = g.cx(x + r), y0 = g.cx(y - r), y1 = g.cx(y + r);
    let bd = Infinity;
    for (let cy = y0; cy <= y1; cy++) {
      for (let c = cy * n + x0, cEnd = cy * n + x1; c <= cEnd; c++) {
        const m = count[c];
        if (!m) continue;
        for (let k = start[c], kEnd = k + m; k < kEnd; k++) {
          const o = ents[items[k]];
          if (o._q === q) continue;
          o._q = q;
          const j = o.i;
          if (hp[j] <= 0 || !(ff || !fr[tk | ft[j]])) continue;
          const d = (fx[j] - x) ** 2 + (fy[j] - y) ** 2;
          if (d < bd) bd = d;
        }
      }
    }
    return Math.sqrt(bd);
  }

  /** Cannons and lasers with no enemy ship in reach shoot at an enemy fighter. False if none. */
  fireAtFighter(e, w, wx, wy, W) {
    if (!this.fFoe[e.team] || (W.kind !== 'shell' && W.kind !== 'laser')) return false;
    const j = this.nearestFighter(wx, wy, W.range, e.team, e, w);
    if (j < 0) return false;
    const Fi = this.Fi, fx = Fi.x[j], fy = Fi.y[j];
    if (W.kind === 'laser') {
      // A big slow-charging laser is bad at tracking a small fast fighter (rework, Nov 2026): it
      // hits only `fighterHit` of the time; a miss sweeps just past it (drawn, and it may still hit
      // whatever is beyond).
      let tx = fx, ty = fy;
      if (this.rng() >= (W.fighterHit ?? 1)) {
        const d = Math.hypot(fx - wx, fy - wy) || 1, side = this.rng() < 0.5 ? -1 : 1, off = FIGHTER_R + 2;
        tx += (-(fy - wy) / d) * off * side; ty += ((fx - wx) / d) * off * side;
      }
      if (this.ownHullInWay(e, w, wx, wy, Math.atan2(ty - wy, tx - wx), W.range) || !this.fireLaser(e, wx, wy, tx, ty, W)) return false;
    } else {
      const t = Math.hypot(fx - wx, fy - wy) / W.speed;
      const ang = Math.atan2(fy + Fi.vy[j] * t - wy, fx + Fi.vx[j] * t - wx) + (this.rng() - 0.5) * 2 * W.spread;
      if (this.ownHullInWay(e, w, wx, wy, ang, W.range)) return false;
      const K = W.auto ? K_AUTO : K_SHELL;
      const rec = this.shotStart(K, e.team, wx, wy, ang);
      this.addProjectile(K, w.type, wx, wy, Math.cos(ang) * W.speed, Math.sin(ang) * W.speed,
        Math.round(W.life / DT), e.id, e.team, -1, W.damage * e.dmgK, 0, rec);
    }
    w.cd = W.auto ? Math.max(0, w.cd) + W.cooldown : W.cooldown * (0.85 + 0.3 * this.rng());
    return true;
  }

  /** First enemy horror (hor 1) whose body the segment passes through, or -1; sets _ft (where along the segment, 0-1). */
  horrorOnSegment(x0, y0, x1, y1, team) { // any horror since 14 Dec 2026 (pod horrors and the Aurora, Inferno and Umbra horrors), each by its own size
    const Fi = this.Fi, R = Math.max(HORROR.r, ANGEL.r, DRAGON.r, WITCH.r), sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy || 1e-9;
    let best = -1, bt = 2;
    this.fgrid.queryBox(Math.min(x0, x1) - R, Math.min(y0, y1) - R, Math.max(x0, x1) + R, Math.max(y0, y1) + R, (o) => {
      const j = o.i;
      const h = Fi.hor[j];
      if (!h || Fi.hp[j] <= 0 || !this.fighterFoe(j, team)) return;
      const r = (h === 4 ? WITCH : h === 3 ? DRAGON : h === 2 ? ANGEL : HORROR).r;
      let t = ((Fi.x[j] - x0) * sdx + (Fi.y[j] - y0) * sdy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (t < bt && (x0 + sdx * t - Fi.x[j]) ** 2 + (y0 + sdy * t - Fi.y[j]) ** 2 <= r * r) { bt = t; best = j; }
    });
    this._ft = bt;
    return best;
  }

  /** First enemy fighter the segment passes within FIGHTER_R of, before param tMax; sets _ft. */
  fighterOnSegment(x0, y0, x1, y1, team, tMax, anyone = false) { // anyone: any side's fighter or creature, never a horror (interdimensional shots, 19 Dec 2026)
    const Fi = this.Fi, R = this.hN || this.aN || this.dN || this.wN ? Math.max(HORROR.r, ANGEL.r, DRAGON.r, WITCH.r) : FIGHTER_R, sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy || 1e-9;
    let best = -1, bt = tMax;
    if (this.foccOK) { // no body in any 8-block square the step crosses: nothing here to hit
      const half = this.gridHalf, N = this.foccN, O = this.focc;
      const ax0 = Math.floor(((x0 < x1 ? x0 : x1) + half) / 8), ax1 = Math.floor(((x0 > x1 ? x0 : x1) + half) / 8), ay0 = Math.floor(((y0 < y1 ? y0 : y1) + half) / 8), ay1 = Math.floor(((y0 > y1 ? y0 : y1) + half) / 8);
      if (ax0 >= 0 && ay0 >= 0 && ax1 < N && ay1 < N && (ax1 - ax0 + 1) * (ay1 - ay0 + 1) <= 64) {
        let any = false;
        for (let y = ay0; y <= ay1 && !any; y++) for (let x = ax0, c = y * N + ax0; x <= ax1; x++, c++) if (O[c]) { any = true; break; }
        if (!any) { this._ft = bt; return -1; }
      }
    }
    // SpatialGrid.queryBox's walk, written out (27 Dec 2026): two million rift projectiles in flight each made a function for it every tick.
    const g = anyone ? this.fgrid : this.fgF[team], n = g.n, start = g.start, count = g.count, items = g.items, ents = g.ents, q = ++g.qid;
    const hp = Fi.hp, fx = Fi.x, fy = Fi.y, hor = Fi.hor, ft = Fi.team, fr = this.fr, ff = this.friendlyFire, tk = team << 4;
    const cx0 = g.cx((x0 < x1 ? x0 : x1) - R), cx1 = g.cx((x0 > x1 ? x0 : x1) + R), cy0 = g.cx((y0 < y1 ? y0 : y1) - R), cy1 = g.cx((y0 > y1 ? y0 : y1) + R);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let c = cy * n + cx0, cEnd = cy * n + cx1; c <= cEnd; c++) {
        const m = count[c];
        if (!m) continue;
        for (let k = start[c], kEnd = k + m; k < kEnd; k++) {
          const o = ents[items[k]];
          if (o._q === q) continue;
          o._q = q;
          const j = o.i;
          if (hp[j] <= 0 || (anyone ? hor[j] === 1 : !(ff || !fr[tk | ft[j]]))) continue;
          let t = ((fx[j] - x0) * sdx + (fy[j] - y0) * sdy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const r = o.radius; // a horror is bigger than a fighter
          if (t >= bt || (x0 + sdx * t - fx[j]) ** 2 + (y0 + sdy * t - fy[j]) ** 2 > r * r) continue;
          bt = t; best = j;
        }
      }
    }
    this._ft = bt;
    return best;
  }

  /**
   * An interdimensional projectile (a pod's or horror's burst, a rift engine's) goes off on the first fighter in its way, any side's,
   * before the hull it would hit (`hit`: sweep found one, at hitT); never on a horror (owner, 19 Dec 2026: "horror pods and the horrors
   * don't do damage to fighters"; they flew straight through fighters; then "they should still burst on fighters"). Its blast is the
   * usual one, centred on that fighter. Returns the fighter (_ft: where on the step), or -1.
   */
  voidFighter(x0, y0, x1, y1, hit) {
    return this.fobjs.length ? this.fighterOnSegment(x0, y0, x1, y1, -1, hit ? this.hitT : 1, true) : -1;
  }

  /** Call fn(j) for every live fighter the segment passes within FIGHTER_R of. */
  fightersOnSegment(x0, y0, x1, y1, fn) {
    const Fi = this.Fi, R = this.hN || this.aN || this.dN || this.wN ? Math.max(HORROR.r, ANGEL.r, DRAGON.r, WITCH.r) : FIGHTER_R, sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy || 1e-9;
    this.fgrid.queryBox(Math.min(x0, x1) - R, Math.min(y0, y1) - R, Math.max(x0, x1) + R, Math.max(y0, y1) + R, (o) => {
      const j = o.i;
      if (Fi.hp[j] <= 0) return;
      let t = ((Fi.x[j] - x0) * sdx + (Fi.y[j] - y0) * sdy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if ((x0 + sdx * t - Fi.x[j]) ** 2 + (y0 + sdy * t - Fi.y[j]) ** 2 <= o.radius * o.radius) fn(j);
    });
  }

  /** Record a point on a fighter's path (t in ticks), like guidedPoint. */
  fighterPoint(i, t) {
    const R = this.R, Fi = this.Fi;
    R.gmRec.push(Fi.rec[i]); R.gmT.push(Math.round(t * 10)); R.gmX.push(q16(Fi.x[i], this.evQ)); R.gmY.push(q16(Fi.y[i], this.evQ));
  }

  /** Record a point on a guided missile's path (t in ticks); the viewer draws straight pieces between them. */
  guidedPoint(i, x, y, t) {
    const P = this.P;
    if (P.kind[i] !== K_MISSILE || !WEAPON[P.wtype[i]].guided) return;
    const R = this.R;
    R.gmRec.push(P.rec[i]); R.gmT.push(Math.round(t * 10)); R.gmX.push(q16(x, this.evQ)); R.gmY.push(q16(y, this.evQ));
  }

  // Straight projectiles need only launch time, point, angle and flight time: the viewer
  // recomputes every position, so nothing is recorded while they fly (guided missiles add
  // a point every MISSILE_EVERY ticks, see guidedPoint).
  shotStart(kind, team, x, y, ang, guided = false, spd = 0) {
    const R = this.R;
    const rec = R.shotT0.push(this.now);
    R.shotSpd.push(spd); // speed × 200 / the kind's shotSpeed, 0 = exactly shotSpeed (only shrapnel varies)
    R.shotFlight.push(0); R.shotX.push(q16(x, this.evQ)); R.shotY.push(q16(y, this.evQ)); R.shotAng.push(qAng(ang));
    R.shotHit.push(0); R.shotTeam.push(team); R.shotKind.push(kind === K_HEX ? 14 : kind === K_FIRE ? 12 : kind === K_RIFT || kind === K_VOID || kind === K_HBOLT ? 8 : kind === K_AUTO ? 7 : kind === K_FRAG ? 6 : kind === K_FLAK ? 5 : kind === K_FIGHTER ? 4 : guided ? 3 : kind === K_MISSILE ? 1 : kind === K_PLASMA ? 2 : 0);
    return rec;
  }
  /** hit: 0 expired, 1 hit something, 2 shot down by point defence. */
  shotEnd(rec, t1, hit) {
    const R = this.R;
    // A shot fired by a fighter or creature (updateFighters: a dragon's fireball, a horror's bolt…) moves in the tick it's fired, from where
    // the replay draws it at shotT0, so its flight is counted from a tick earlier (owner, 14 Dec 2026: fireballs went through a ship that
    // was too close. A fireball that hit in its first tick had a flight below 0, which wrapped round to ~6,550 s, so the viewer drew it
    // flying on through the hull; the rest were drawn stopping one tick (~9 blocks) short of where they burst). meta.earlyShots says so.
    const t0 = R.shotT0.a[rec] - (this.earlyRec.size && this.earlyRec.delete(rec) ? 1 : 0);
    // Auto gun bullets (kind 7) are stored in 0.001 s (owner, 24 Nov 2026: bullets meant to be very fast; at 0.01 s a
    // 1,000-block/s bullet's end point was up to 5 blocks off); meta.autoFlightMs tells the viewer. Up to 65 s.
    R.shotFlight.set(rec, Math.min(65535, Math.max(0, Math.round((t1 - t0) * (R.shotKind.a[rec] === 7 ? 100 : 10)))));
    R.shotHit.set(rec, hit);
  }
  recExplosion(x, y, size) {
    const R = this.R;
    R.expT.push(this.now); R.expX.push(q16(x, this.evQ)); R.expY.push(q16(y, this.evQ)); R.expS.push(size);
  }

  // ---------------------------------------------------------------- hit detection
  /** Find the first live block hit by segment (x0,y0)->(x1,y1). Sets hitE/hitCell/hitT. */
  sweep(x0, y0, x1, y1, ownerId, skipTeam = -1, shipsOnly = false) {
    // Walks only the grid cells the segment crosses, nearest first, and stops once the next cell starts beyond the
    // best hit so far (owner, 10 Dec 2026: the Battle of Tarophe spent half its time here; it used to look through
    // every cell of the segment's bounding box, ~120 for a diagonal laser instead of ~22, and never stopped early).
    // Exact: every entity is stored in each cell its circle (+ the grid's margin) overlaps, so a block a segment
    // hits lies in a cell the segment crosses, at or after that cell's entry point.
    const sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy || 1e-9;
    // No hull or wreck within the step's length of where it starts (buildClear, when this tick has one): nothing to hit. 27 Dec 2026.
    if (this.clrT === this.now && len2 < CLEAR_CAP * CLEAR_CAP * 0.9 && this.clearAt(x0, y0) > Math.sqrt(len2) + 0.05) return false;
    const g = this.grid, q = ++g.qid, ents = g.ents, n = g.n, cs = g.cs, last = n - 1;
    const fx = (x0 + g.half) / cs, fy = (y0 + g.half) / cs, fdx = sdx / cs, fdy = sdy / cs;
    let ix = Math.floor(fx), iy = Math.floor(fy);
    const stx = fdx > 0 ? 1 : -1, sty = fdy > 0 ? 1 : -1;
    const tdx = fdx !== 0 ? Math.abs(1 / fdx) : Infinity, tdy = fdy !== 0 ? Math.abs(1 / fdy) : Infinity;
    let tmx = fdx > 0 ? (ix + 1 - fx) / fdx : fdx < 0 ? (ix - fx) / fdx : Infinity;
    let tmy = fdy > 0 ? (iy + 1 - fy) / fdy : fdy < 0 ? (iy - fy) / fdy : Infinity;
    let bestT = 2, bestE = null, bestCell = -1, tIn = 0, lastC = -1;
    for (let guard = Math.ceil(Math.abs(fdx)) + Math.ceil(Math.abs(fdy)) + 3; guard > 0; guard--) {
      if (tIn > bestT) break;
      const c = (iy < 0 ? 0 : iy > last ? last : iy) * n + (ix < 0 ? 0 : ix > last ? last : ix); // off the grid: its edge cell
      if (c !== lastC) {
        lastC = c;
        const s = g.start[c], m = g.count[c];
        for (let k = 0; k < m; k++) {
          const e = ents[g.items[s + k]];
          if (e._q === q) continue;
          e._q = q;
          if (e.dead || e.retired || e.id === ownerId || (e.org >= 0 && e.org === this.sweepOrg) || (skipTeam >= 0 && e.kind === SHIP && this.fr[(skipTeam << 4) | e.team]) || (shipsOnly && e.kind !== SHIP)) continue;
          // Bounding circle vs segment.
          let t = ((e.x - x0) * sdx + (e.y - y0) * sdy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = x0 + sdx * t - e.x, py = y0 + sdy * t - e.y;
          if (px * px + py * py > e.radius * e.radius) continue;
          this.perf.raycasts++;
          const ht = this.raycast(e, x0, y0, x1, y1, bestT);
          if (ht >= 0 && ht < bestT) { bestT = ht; bestE = e; bestCell = this._cell; }
        }
      }
      if (tmx > 1 && tmy > 1) break;
      if (tmx < tmy) { tIn = tmx; ix += stx; tmx += tdx; } else { tIn = tmy; iy += sty; tmy += tdy; }
    }
    if (!bestE) return false;
    this.hitE = bestE; this.hitCell = bestCell; this.hitT = bestT;
    return true;
  }

  /**
   * For every cell of the main grid: no live block of any ship or wreck is nearer than this to any point in the cell (a lower
   * bound, 0 = can't say, at most CLEAR_CAP), from each hull's box round its live blocks. Good for the rest of the tick: hulls don't
   * move again before the next grid is built, blocks only go, and a piece that breaks off starts inside its hull's box. One pass
   * over the hulls (27 Dec 2026); it lets a shot or a swirling rift projectile out in the open skip its search for something to hit
   * (1,200 rifts of 2,000 projectiles in "please?", then 2 million of them in flight).
   */
  buildClear() {
    const g = this.grid, n = g.n, cs = g.cs, half = g.half, HD = cs * Math.SQRT1_2 + 0.01, far = CLEAR_CAP + HD, m = Math.ceil(far / cs);
    if (!this.clr) this.clr = new Float32Array(n * n);
    const F = this.clr, X0 = Math.max(0, g.bx0 - m), X1 = Math.min(n - 1, g.bx1 + m), Y0 = Math.max(0, g.by0 - m), Y1 = Math.min(n - 1, g.by1 + m);
    this.clrX0 = X0; this.clrX1 = X1; this.clrY0 = Y0; this.clrY1 = Y1; this.clrT = this.now;
    for (let y = Y0; y <= Y1; y++) F.fill(CLEAR_CAP, y * n + X0, y * n + X1 + 1);
    const ents = this.ents;
    let vmax = 0;
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (e.dead || e.retired) continue;
      const v2 = e.vx * e.vx + e.vy * e.vy;
      if (v2 > vmax) vmax = v2;
      const c = e.c, s = e.s, bcx = e.bcx, bcy = e.bcy, bhw = e.bhw, bhh = e.bhh, ex = e.x, ey = e.y;
      const mx = ex + bcx * c - bcy * s, my = ey + bcx * s + bcy * c; // the box's middle, and how far it reaches each way along x and y
      const ax = Math.abs(c) * bhw + Math.abs(s) * bhh + far, ay = Math.abs(s) * bhw + Math.abs(c) * bhh + far;
      const x0 = Math.max(X0, Math.floor((mx - ax + half) / cs)), x1 = Math.min(X1, Math.floor((mx + ax + half) / cs));
      const y0 = Math.max(Y0, Math.floor((my - ay + half) / cs)), y1 = Math.min(Y1, Math.floor((my + ay + half) / cs));
      for (let cy = y0; cy <= y1; cy++) {
        const dy = (cy + 0.5) * cs - half - ey;
        for (let cx = x0, i = cy * n + x0; cx <= x1; cx++, i++) {
          const dx = (cx + 0.5) * cs - half - ex;
          const ox = Math.abs(dx * c + dy * s - bcx) - bhw, oy = Math.abs(-dx * s + dy * c - bcy) - bhh; // boxGap
          const d = (ox > 0 ? (oy > 0 ? Math.sqrt(ox * ox + oy * oy) : ox) : oy > 0 ? oy : 0) - HD;
          if (d < F[i]) F[i] = d > 0 ? d : 0;
        }
      }
    }
    this.clrV = Math.sqrt(vmax) * DT; // the furthest any of them goes in a tick (horrorBody)
  }

  /** buildClear's bound at (x, y): nothing live is nearer than this. Only when this.clrT === this.now. */
  clearAt(x, y) {
    const g = this.grid, half = g.half;
    if (!(x > -half && x < half && y > -half && y < half)) return 0; // off the grid (its edge cells hold whatever is out there): can't say
    const cx = Math.floor((x + half) / g.cs), cy = Math.floor((y + half) / g.cs);
    if (cx < this.clrX0 || cx > this.clrX1 || cy < this.clrY0 || cy > this.clrY1) return CLEAR_CAP;
    return this.clr[cy * g.n + cx];
  }

  /** Grid DDA (Amanatides & Woo) in the ship's local block grid. Returns segment param or -1. */
  raycast(e, x0, y0, x1, y1, tMax) {
    const c = e.c, s = e.s, w = e.w, h = e.h, types = e.types, hp = e.hp;
    let dx = x0 - e.x, dy = y0 - e.y;
    const gx0 = dx * c + dy * s + w * 0.5, gy0 = -dx * s + dy * c + h * 0.5;
    dx = x1 - e.x; dy = y1 - e.y;
    const ddx = dx * c + dy * s + w * 0.5 - gx0, ddy = -dx * s + dy * c + h * 0.5 - gy0;
    let t0 = 0, t1 = tMax < 1 ? tMax : 1, r;
    // Liang-Barsky clip to [0,w]x[0,h]
    if (ddx === 0) { if (gx0 < 0 || gx0 > w) return -1; }
    else {
      r = -gx0 / ddx; const r2 = (w - gx0) / ddx;
      const lo = r < r2 ? r : r2, hi = r < r2 ? r2 : r;
      if (lo > t0) t0 = lo; if (hi < t1) t1 = hi;
    }
    if (ddy === 0) { if (gy0 < 0 || gy0 > h) return -1; }
    else {
      r = -gy0 / ddy; const r2 = (h - gy0) / ddy;
      const lo = r < r2 ? r : r2, hi = r < r2 ? r2 : r;
      if (lo > t0) t0 = lo; if (hi < t1) t1 = hi;
    }
    if (t0 > t1) return -1;
    let ix = Math.floor(gx0 + ddx * t0), iy = Math.floor(gy0 + ddy * t0);
    if (ix < 0) ix = 0; else if (ix >= w) ix = w - 1;
    if (iy < 0) iy = 0; else if (iy >= h) iy = h - 1;
    const stx = ddx > 0 ? 1 : -1, sty = ddy > 0 ? 1 : -1;
    const tdx = ddx !== 0 ? Math.abs(1 / ddx) : Infinity, tdy = ddy !== 0 ? Math.abs(1 / ddy) : Infinity;
    let tmx = ddx > 0 ? (ix + 1 - gx0) / ddx : ddx < 0 ? (ix - gx0) / ddx : Infinity;
    let tmy = ddy > 0 ? (iy + 1 - gy0) / ddy : ddy < 0 ? (iy - gy0) / ddy : Infinity;
    let t = t0;
    for (let guard = w + h + 2; guard > 0; guard--) {
      const i = iy * w + ix;
      if (types[i] && hp[i] > 0) { this._cell = i; return t; }
      if (tmx < tmy) { t = tmx; if (t > t1) return -1; ix += stx; tmx += tdx; if (ix < 0 || ix >= w) return -1; }
      else { t = tmy; if (t > t1) return -1; iy += sty; tmy += tdy; if (iy < 0 || iy >= h) return -1; }
    }
    return -1;
  }

  /** Shots always stop on whatever they hit; with friendly fire off, allied ships just shrug it off. */
  /** Damage multiplier of ship id (an admiral's fleet: dmgK), 1 for anything else (-1, wrecks, horrors). */
  kOf(id) {
    return id >= 0 && id < this.shipCount ? this.byId[id].dmgK : 1;
  }

  /** A creature's damage multiplier: its summoning ship's admiral bonus, without any fury or curse on that ship (12 Dec 2026). */
  kSummon(id) {
    if (!(id >= 0 && id < this.shipCount)) return 1;
    const e = this.byId[id], f = e.ang !== null ? e.ang[ANG_FK] : 0;
    return f > 0 ? e.dmgK / f : e.dmgK;
  }

  canDamage(target, team) {
    return this.friendlyFire || target.kind !== SHIP || !this.fr[(team << 4) | target.team];
  }

  /**
   * A hit on ship e: its shield pool takes it first (at `m` per point: flak shrapnel drains shields
   * more slowly). Returns the damage that gets through to the blocks.
   */
  shieldAbsorb(e, dmg, m = 1) {
    this.lastDamage = this.now;
    if (e.ang !== null && e.ang[ANG_W] > 0) { // an angel's white shield goes first (11 Dec 2026); it never refills by itself
      const a = e.ang, w = dmg * m;
      if (w < a[ANG_W]) { a[ANG_W] -= w; this.recWhite(e); return 0; }
      dmg -= a[ANG_W] / m; a[ANG_W] = 0; this.recWhite(e, true);
      if (!(e.shield > 0)) return dmg;
    }
    const s = dmg * m;
    if (s < e.shield) { e.shield -= s; return 0; }
    const left = dmg - e.shield / m;
    e.shield = 0;
    e.shDown = true; e.shCharge = 0; // stays off until it has refilled SHIELD.restart of its pool
    return left;
  }

  /**
   * A destroyed ship or wreck leaving the battle (27 Dec 2026): byId keeps it for ever (ids, the replay's ship list), but a dead giant's
   * 2-3 MB of blocks need not stay with it: 2 GB by the end of the World Forge battle. Its blocks read as nothing there and no health,
   * which is what a destroyed hull's are (its live blocks all went into wrecks), from one shared run of zeros: never written to
   * (damageCell stops at health 0).
   */
  release(e) {
    const n = e.w * e.h;
    if (!this._zeroHp || this._zeroHp.length < n) { this._zeroHp = new Float32Array(n); this._zeroTy = new Uint8Array(n); }
    e.hp = this._zeroHp.subarray(0, n); e.types = this._zeroTy.subarray(0, n); // (its tile maps stay: a sixteenth the size, and a fighter may still be steering by them)
    if (e.mv !== null) e.mv[MV_COW] = 0;
    this.track.delete(e);
  }

  /** A ship about to lose health or blocks for the first time: from here its blocks and their health are its own (see _hull0). */
  ownHull(e) {
    e.hp = e.hp.slice(); e.types = e.types.slice(); e.mv[MV_COW] = 0;
  }

  damageCell(e, i, dmg, m = 1) {
    const before = e.hp[i];
    if (before <= 0) return;
    const by = this.dmgBy, tally = by >= 0 && e.id < this.shipCount && !this.fr[(by << 4) | e.team];
    if (e.shield > 0 || (e.ang !== null && e.ang[ANG_W] > 0)) {
      const d0 = dmg;
      dmg = this.shieldAbsorb(e, dmg, m);
      if (tally) this.tally(e, by, (d0 - Math.max(0, dmg)) * Math.min(1, m)); // what the shield really lost (flak: nothing, 13 Dec 2026)
      if (dmg <= 0) return;
    }
    if (tally) this.tally(e, by, dmg < before ? dmg : before);
    if (e.mv !== null && e.mv[MV_COW] === 1) this.ownHull(e);
    e.hp[i] = before - dmg;
    this.lastDamage = this.now;
    if (e.hp[i] > 0) return;
    e.hp[i] = 0;
    e.alive--;
    e.dirty = true;
    { const L = this.deaths.get(e); if (L) L.push(i); else this.deaths.set(e, [i]); }
    this.recBlockDeath(e.id, i, 0);
    if (e.kind === SHIP && i === e.hub) e.hubDead = true;
    if (e.types[i] === BT.LANCE) {
      // Heavy-laser blocks cook off. Queue the blast and set it off in resolveCookoffs(), so a
      // chain reaction through the rest of the gun doesn't recurse.
      const lx = (i % e.w) + 0.5 - e.w / 2, ly = ((i / e.w) | 0) + 0.5 - e.h / 2;
      this.cookoffs.push(e.x + lx * e.c - ly * e.s, e.y + lx * e.s + ly * e.c);
    } else if ((e.types[i] === BT.FLAK || e.types[i] === BT.SHIELD || e.types[i] === BT.RIFT || e.types[i] === BT.HORROR) && e.kind === SHIP) this.flakPops.push(e, i);
  }

  /** Damage done to enemy ship e by side `by` (who destroyed what, and the balance data). */
  tally(e, by, d) {
    this.hitBy[e.id * MAX_TEAMS + by] += d;
    const w = this.dmgW, src = this.dmgSrc;
    if (this.hasSummon) { // how hard it's been hit lately (angels: angelGrace) and how hard its attacker hits (dragons and witches: creatureBoon)
      const a = e.ang || (e.ang = new Float64Array(ANG_N));
      a[ANG_H] = this.hurtOf(e) + d; a[ANG_HT] = this.now;
      if (src >= 0 && src < this.shipCount && w !== BT.ANGEL && w !== BT.DRAGON && w !== BT.WITCH) { // a creature's own blows don't count for the ship that summoned it
        const o = this.byId[src], b = o.ang || (o.ang = new Float64Array(ANG_N));
        b[ANG_D] = this.dealtOf(o) + d; b[ANG_DT] = this.now;
      }
    }
    this.hitW[e.id * W_TYPES + w] += d;
    this.wStat[(by * W_TYPES + w) * 3] += d;
    if (src >= 0 && src < this.shipCount) this.dealt[src] += d;
  }

  /** Fighter j takes d. The damage it really loses is tallied for whoever is firing (balance data). */
  hurtFighter(j, d) {
    const Fi = this.Fi, h = Fi.hp[j];
    if (h > 0 && this.dmgBy >= 0) this.wStat[(this.dmgBy * W_TYPES + this.dmgW) * 3 + 1] += d < h ? d : h;
    Fi.hp[j] = h - d;
  }

  /** Destroy the rest of a unit outright (it blew up): its own ship's shield doesn't stop that. */
  killCells(e, cells) {
    this.dmgBy = -1; // a unit blowing itself up
    const s = e.shield, w = e.ang !== null ? e.ang[ANG_W] : 0;
    e.shield = 0;
    if (w) e.ang[ANG_W] = 0;
    for (const c of cells) if (e.hp[c] > 0) this.damageCell(e, c, 1e9);
    e.shield = Math.min(s, e.shieldMax);
    if (w) e.ang[ANG_W] = w;
  }

  /** One of e's generators has just been marked popped: the pool and refill drop to the working ones' values. */
  shieldLost(e) {
    let k = 0;
    for (const o of e.gens) if (!o.popped) k++;
    e.shieldMax = shieldCap(k) * e.hpK; e.shieldRegen = shieldRegen(k) * e.hpK;
  }

  /** A shield generator lost a block: the whole unit explodes and its share of the shield is gone. */
  popShield(e, i) {
    if (!e.gens) return;
    let g = null;
    for (const o of e.gens) if (!o.popped && o.cells.includes(i)) { g = o; break; }
    if (!g) return;
    g.popped = true;
    this.shieldLost(e);
    if (e.shield > e.shieldMax) e.shield = e.shieldMax;
    this.recShield(e, true);
    this.killCells(e, g.cells);
    const x = e.x + g.lx * e.c - g.ly * e.s, y = e.y + g.lx * e.s + g.ly * e.c;
    this.recExplosion(x, y, 7); // 7: shield generator exploding
    this.blast(x, y, SHIELD.radius, SHIELD.damage, -1, true);
  }

  /**
   * Detonate destroyed heavy-laser blocks. The blast ignores the friendly-fire setting: it
   * wrecks its own ship and any ally alongside. It can kill the next heavy-laser blocks, which
   * go off in turn, so a hit gun often takes the whole unit (and the middle of the ship) with it.
   */
  resolveCookoffs() {
    this.resolvePops();
    const C = COOKOFF;
    for (let k = 0; k < this.cookoffs.length && k < 4000; k += 2) {
      const x = this.cookoffs[k], y = this.cookoffs[k + 1];
      this.recExplosion(x, y, 3);
      this.blast(x, y, C.radius, C.damage, -1, true);
    }
    this.cookoffs.length = 0;
    this.resolvePops(); // generators and flak cannons the cook-offs just set off
  }

  /**
   * Flak cannons that have lost FLAK_POP.after blocks blow up whole, with a small blast (owner, 15 Nov
   * 2026); shield generators that lost any block explode (popShield). A blast can set off the next one,
   * which joins the queue and goes off in the same pass.
   */
  resolvePops() {
    const F = this.flakPops;
    for (let k = 0; k < F.length; k += 2) {
      const e = F[k], i = F[k + 1];
      if (e.dead) continue;
      if (e.types[i] === BT.SHIELD) { this.popShield(e, i); continue; }
      if (e.types[i] === BT.RIFT) { this.popRift(e, i); continue; }
      if (e.types[i] === BT.HORROR) { this.popPod(e, i); continue; }
      let w = null;
      for (const o of e.weapons) if (o.type === BT.FLAK && !o.popped && o.cells.includes(i)) { w = o; break; }
      if (!w) continue;
      let lost = 0;
      for (const c of w.cells) if (e.hp[c] <= 0) lost++;
      if (lost < FLAK_POP.after) continue;
      w.popped = true;
      this.killCells(e, w.cells);
      const x = e.x + w.lx * e.c - w.ly * e.s, y = e.y + w.lx * e.s + w.ly * e.c;
      this.recExplosion(x, y, 3);
      this.blast(x, y, FLAK_POP.radius, FLAK_POP.damage, -1, true);
    }
    F.length = 0;
  }

  /**
   * Missile blast: hits every ship and wreck within the radius, block by block, with damage
   * falling off as peak * (1 - d / radius)^2. Lethal at the centre, a wide ring of weakened
   * blocks around it, so overlapping blasts are what really tear ships apart.
   */
  blast(x, y, radius, peak, team, anyone = false, cook = anyone, by = anyone ? -1 : team) {
    // cook: plasma blocks take the cook-off scale; by: whose damage it counts as (rift blasts hurt everyone but count as their side's)
    this.dmgBy = by;
    const R = radius, hit = [];
    this.grid.queryBox(x - R, y - R, x + R, y + R, (e) => { if (!e.dead && !e.retired) hit.push(e); });
    for (const e of hit) {
      if (!anyone && !this.canDamage(e, team)) continue;
      const dx = x - e.x, dy = y - e.y;
      if (dx * dx + dy * dy > (R + e.radius) ** 2) continue;
      const gx = dx * e.c + dy * e.s + e.w * 0.5, gy = -dx * e.s + dy * e.c + e.h * 0.5;
      const r = Math.ceil(R);
      for (let j = Math.max(0, Math.floor(gy) - r); j <= Math.min(e.h - 1, Math.floor(gy) + r); j++)
        for (let i = Math.max(0, Math.floor(gx) - r); i <= Math.min(e.w - 1, Math.floor(gx) + r); i++) {
          const c = j * e.w + i;
          if (!e.types[c] || e.hp[c] <= 0) continue;
          const d = Math.hypot(i + 0.5 - gx, j + 0.5 - gy);
          if (d >= R) continue;
          const f = 1 - d / R;
          let dmg = peak * f * f;
          if (cook && e.types[c] === BT.LANCE) dmg *= LANCE_COOK_SCALE; // cook-offs chain through plasma blocks however tough
          // At most the block's hit points: the same for the block, but a shield only soaks what the
          // blast would really have done (15 Nov 2026: a missile drained ~6,000, more than a generator
          // holds, and a generator going off emptied every other generator on its ship).
          if (dmg > 1) this.damageCell(e, c, Math.min(dmg, e.hp[c]));
        }
    }
    // Fighters caught in the blast.
    if (this.fobjs.length) {
      const Fi = this.Fi;
      this.fgrid.queryBox(x - R, y - R, x + R, y + R, (o) => {
        const j = o.i;
        if (Fi.hp[j] <= 0 || (!anyone && !this.fighterFoe(j, team)) || (this.voidDmg && Fi.hor[j] === 1)) return; // horrors are immune to interdimensional blasts
        const d = Math.hypot(Fi.x[j] - x, Fi.y[j] - y);
        if (d < R) { const f = 1 - d / R; this.hurtFighter(j, peak * f * f); }
      });
    }
  }

  /**
   * Heavy laser aiming: try a few blocks on each target in range and pick the line that crosses
   * the most enemy ships (none if a friendly ship comes first), so one shot cuts through a whole
   * row of ships. Hull circles, not blocks: it's only choosing a direction. Sets _ax/_ay; false keeps
   * the default aim.
   */
  lanceAim(e, w, wx, wy, W, ax0, ay0) {
    const r2 = W.range * W.range, cand = this._lanceCand || (this._lanceCand = []);
    cand.length = 0;
    cand.push(ax0, ay0);
    for (let j = 0; j < e.targets.length && cand.length < 24; j++) {
      const o = e.targets[j];
      for (let tries = 0; tries < 2; tries++) {
        const [x, y] = this.aimPoint(o);
        if ((x - wx) ** 2 + (y - wy) ** 2 <= r2 && this.bears(e, w, wx, wy, x, y)) cand.push(x, y);
      }
    }
    // Every candidate line starts at this gun and most point the same way, so the ships anywhere near them are
    // gathered from the grid ONCE (the box round all the lines) and each line is then counted against that short
    // list: the same ships as walking the grid for every line (lanceCount says how), without visiting them up to
    // twelve times over. In a 12,000-ship battle those walks were an eighth of all the compute (14 Dec 2026).
    const g = this.grid, pad = LANCE_PAD, range = W.range;
    let ux0 = Infinity, ux1 = -Infinity, uy0 = Infinity, uy1 = -Infinity;
    for (let k = 0; k < cand.length; k += 2) {
      const dx = cand[k] - wx, dy = cand[k + 1] - wy, d = Math.hypot(dx, dy) || 1;
      const x1 = wx + (dx / d) * range, y1 = wy + (dy / d) * range;
      if (x1 < ux0) ux0 = x1; if (x1 > ux1) ux1 = x1; if (y1 < uy0) uy0 = y1; if (y1 > uy1) uy1 = y1;
    }
    if (wx < ux0) ux0 = wx; if (wx > ux1) ux1 = wx; if (wy < uy0) uy0 = wy; if (wy > uy1) uy1 = wy;
    const list = this._lanceList || (this._lanceList = []);
    let ln = 0;
    if (g.ents) {
      const q = ++g.qid, n = g.n, mark = g.mark, ents = g.ents, items = g.items;
      const gx0 = g.cx(ux0 - pad), gx1 = g.cx(ux1 + pad), gy0 = g.cx(uy0 - pad), gy1 = g.cx(uy1 + pad);
      for (let cy = gy0; cy <= gy1; cy++)
        for (let cx = gx0; cx <= gx1; cx++) {
          const c = cy * n + cx, s = g.start[c], m = g.count[c];
          for (let k = 0; k < m; k++) {
            const i = items[s + k];
            if (mark[i] === q) continue;
            mark[i] = q;
            const o = ents[i];
            if (o.dead || o.retired || o === e || o.kind !== SHIP) continue;
            list[ln++] = i;
          }
        }
    }
    list.length = ln;
    let best = -1, bestN = 0;
    for (let k = 0; k < cand.length; k += 2) {
      const n = this.lanceCount(e, wx, wy, cand[k], cand[k + 1], range, list);
      if (n > bestN) { bestN = n; best = k; }
    }
    if (best < 0) return false;
    this._ax = cand[best]; this._ay = cand[best + 1];
    return true;
  }

  /** One ship against a beam line (see lanceCount): an enemy the line cuts adds its place along it to ts, a friend in the way counts in _lAl / _lfT. */
  lanceShip(e, o, x0, y0, x1, y1, sdx, sdy, len2, range, ts) {
    const t = ((o.x - x0) * sdx + (o.y - y0) * sdy) / len2;
    if (t < 0 || t > 1) return;
    // Enemies count through the middle half of the hull (a graze doesn't cut anything in
    // half); allies anywhere near the line count, with room for them to move into it while
    // the bolt flies.
    const d2 = (x0 + sdx * t - o.x) ** 2 + (y0 + sdy * t - o.y) ** 2;
    if (this.fr[(e.team << 4) | o.team]) {
      if (o.fixed || (o.still && o.vx * o.vx + o.vy * o.vy < 1)) {
        // A friend that can't move (a defence, or a ship with no thrusters left that has
        // come to a stop; one still drifting on its old momentum counts as moving) will never
        // drift into the line, so only a bolt that really runs through its blocks counts
        // (owner, Nov 2026: plasma defences in rows hardly fired). The bolt still hurts it.
        const tb = this.raycast(o, x0, y0, x1, y1, 1);
        if (tb >= 0) { this._lAl++; if (tb < this._lfT) this._lfT = tb; }
        return;
      }
      // Moving friends: where it is now, or where it will be when the bolt gets there (owner,
      // Nov 2026: bolts grazed friends flying into the line; friendly ships hit −85%).
      const ra = o.radius + LANCE_ALLY_MARGIN;
      let near = d2 <= ra * ra;
      if (!near) {
        const ft = (t * range) / LANCE_SPEED, qx = o.x + o.vx * ft, qy = o.y + o.vy * ft;
        const tq = ((qx - x0) * sdx + (qy - y0) * sdy) / len2;
        near = (x0 + sdx * tq - qx) ** 2 + (y0 + sdy * tq - qy) ** 2 <= ra * ra;
      }
      if (near) { this._lAl++; if (t < this._lfT) this._lfT = t; }
    } else if (d2 <= o.radius * o.radius * 0.25) ts.push(t);
  }

  /**
   * Enemy ships whose hull circle the beam line crosses before the first friendly ship. The ships looked at are the
   * ones filed in the grid cells of the line's box (+ LANCE_PAD). `list` (lanceAim): places in grid.ents of ships
   * already gathered from a bigger box; the ones filed in this line's box are picked out by the cells each was filed
   * in (grid.ex0…), so the answer is the same as walking the box.
   */
  lanceCount(e, x0, y0, ax, ay, range, list = null) {
    const dx = ax - x0, dy = ay - y0, d = Math.hypot(dx, dy) || 1;
    const x1 = x0 + (dx / d) * range, y1 = y0 + (dy / d) * range;
    const g = this.grid, n = g.n, pad = LANCE_PAD; // pad: friends flying in from just off the line
    const gx0 = g.cx(Math.min(x0, x1) - pad), gx1 = g.cx(Math.max(x0, x1) + pad), gy0 = g.cx(Math.min(y0, y1) - pad), gy1 = g.cx(Math.max(y0, y1) + pad);
    const sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy;
    const ts = this._lanceTs || (this._lanceTs = []);
    ts.length = 0;
    this._lfT = 2; this._lAl = 0;
    if (list) {
      const ents = g.ents, ex0 = g.ex0, ex1 = g.ex1, ey0 = g.ey0, ey1 = g.ey1;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        if (ex1[i] < gx0 || ex0[i] > gx1 || ey1[i] < gy0 || ey0[i] > gy1) continue; // not filed in this line's box
        this.lanceShip(e, ents[i], x0, y0, x1, y1, sdx, sdy, len2, range, ts);
      }
    } else {
      const q = ++g.qid;
      for (let cy = gy0; cy <= gy1; cy++)
        for (let cx = gx0; cx <= gx1; cx++) {
          const c = cy * n + cx, s = g.start[c], m = g.count[c];
          for (let k = 0; k < m; k++) {
            const o = g.ents[g.items[s + k]];
            if (o._q === q) continue;
            o._q = q;
            if (o.dead || o.retired || o === e || o.kind !== SHIP) continue;
            this.lanceShip(e, o, x0, y0, x1, y1, sdx, sdy, len2, range, ts);
          }
        }
    }
    const friendT = this._lfT, allies = this._lAl;
    let first = 2;
    for (const t of ts) if (t < first) first = t;
    // The bolt carves through allies too: never a line with a friend first, and each ally on
    // the line counts against it twice as much as an enemy counts for it.
    return friendT < first ? 0 : Math.max(0, ts.length - 2 * allies);
  }

  /**
   * Plasma cannon: launch a bolt (see plasmaStep). Holds fire (returns false) if a friendly ship
   * is the first thing in line, since the bolt would carve straight through it.
   */
  firePlasma(e, w, x0, y0, ax, ay, tg, W) {
    const d = Math.hypot(ax - x0, ay - y0) || 1;
    const t = Math.min(d / W.speed, W.maxLead);
    const ang = Math.atan2(ay + tg.vy * t - y0, ax + tg.vx * t - x0), ux = Math.cos(ang), uy = Math.sin(ang);
    // Checked along the real (led) direction: hold if a friend is first in line, or the line has
    // more allies than it's worth (lanceCount), so it rarely opens up on its own side.
    if (this.ownHullInWay(e, w, x0, y0, ang, W.range)) return false; // a giant doesn't shoot through itself
    if (this.sweep(x0, y0, x0 + ux * W.range, y0 + uy * W.range, e.id) && this.hitE.kind === SHIP && this.fr[(e.team << 4) | this.hitE.team]) return false;
    if (!this.lanceCount(e, x0, y0, x0 + ux, y0 + uy, W.range)) return false;
    const rec = this.shotStart(K_PLASMA, e.team, x0, y0, ang);
    this.addProjectile(K_PLASMA, BT.LANCE, x0, y0, ux * W.speed, uy * W.speed,
      Math.round(W.life / DT), e.id, e.team, -1, W.damage * e.dmgK, 0, rec); // target: the last hull it burst into
    return true;
  }

  /**
   * Move plasma bolt i along x0,y0 → x1,y1 this tick, burning every live block on the way, in
   * order, on every ship and wreck except the gun ship itself: friendly fire included (owner:
   * something that powerful carves through friend and foe alike). Each hull it bursts into gets a
   * flash. Returns true when the budget is spent (the bolt ends there with a blast).
   */
  plasmaStep(i, x0, y0, x1, y1) {
    this.dmgBy = this.P.team[i];
    const P = this.P, owner = P.owner[i], hits = this._plasmaHits || (this._plasmaHits = []);
    hits.length = 0;
    const g = this.grid, q = ++g.qid, n = g.n, pad = 1;
    const gx0 = g.cx(Math.min(x0, x1) - pad), gx1 = g.cx(Math.max(x0, x1) + pad), gy0 = g.cx(Math.min(y0, y1) - pad), gy1 = g.cx(Math.max(y0, y1) + pad);
    const sdx = x1 - x0, sdy = y1 - y0, len2 = sdx * sdx + sdy * sdy || 1;
    for (let cy = gy0; cy <= gy1; cy++)
      for (let cx = gx0; cx <= gx1; cx++) {
        const c = cy * n + cx, st = g.start[c], m = g.count[c];
        for (let k = 0; k < m; k++) {
          const o = g.ents[g.items[st + k]];
          if (o._q === q) continue;
          o._q = q;
          if (o.dead || o.retired || o.id === owner) continue;
          let t = ((o.x - x0) * sdx + (o.y - y0) * sdy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const rr = o.radius + pad;
          if ((x0 + sdx * t - o.x) ** 2 + (y0 + sdy * t - o.y) ** 2 > rr * rr) continue;
          this.raycastAll(o, x0, y0, x1, y1, hits);
        }
      }
    if (!hits.length) return false;
    hits.sort((a, b) => a.t - b.t);
    let budget = P.dmg[i], last = null;
    for (const h of hits) {
      const o = h.e, hp = o.hp[h.cell];
      if (hp <= 0) continue;
      if (o !== last && o.id !== P.target[i]) { // bursting into a new hull: a flash
        this.recExplosion(x0 + sdx * h.t, y0 + sdy * h.t, 4); // 4: plasma bursting into a hull
        P.target[i] = o.id; last = o;
      }
      if (o.shield > 0 || (o.ang !== null && o.ang[ANG_W] > 0)) budget = this.shieldAbsorb(o, budget); // a shield soaks the bolt before it reaches the hull
      const dmg = Math.min(hp, budget);
      if (dmg > 0) this.damageCell(o, h.cell, dmg);
      budget -= dmg;
      if (budget <= 0) {
        P.dmg[i] = 0;
        this._ax = x0 + sdx * h.t; this._ay = y0 + sdy * h.t; this.hitT = h.t;
        return true;
      }
    }
    P.dmg[i] = budget;
    return false;
  }

  /** Like raycast(), but records every live block along the segment, not just the first. */
  raycastAll(e, x0, y0, x1, y1, out) {
    const c = e.c, s = e.s, w = e.w, h = e.h;
    let dx = x0 - e.x, dy = y0 - e.y;
    const gx0 = dx * c + dy * s + w * 0.5, gy0 = -dx * s + dy * c + h * 0.5;
    dx = x1 - e.x; dy = y1 - e.y;
    const ddx = dx * c + dy * s + w * 0.5 - gx0, ddy = -dx * s + dy * c + h * 0.5 - gy0;
    let t0 = 0, t1 = 1;
    for (const [p0, dd, lim] of [[gx0, ddx, w], [gy0, ddy, h]]) {
      if (dd === 0) { if (p0 < 0 || p0 > lim) return; continue; }
      const ra = -p0 / dd, rb = (lim - p0) / dd;
      t0 = Math.max(t0, Math.min(ra, rb)); t1 = Math.min(t1, Math.max(ra, rb));
    }
    if (t0 > t1) return;
    let ix = Math.min(w - 1, Math.max(0, Math.floor(gx0 + ddx * t0))), iy = Math.min(h - 1, Math.max(0, Math.floor(gy0 + ddy * t0)));
    const stx = ddx > 0 ? 1 : -1, sty = ddy > 0 ? 1 : -1;
    const tdx = ddx !== 0 ? Math.abs(1 / ddx) : Infinity, tdy = ddy !== 0 ? Math.abs(1 / ddy) : Infinity;
    let tmx = ddx > 0 ? (ix + 1 - gx0) / ddx : ddx < 0 ? (ix - gx0) / ddx : Infinity;
    let tmy = ddy > 0 ? (iy + 1 - gy0) / ddy : ddy < 0 ? (iy - gy0) / ddy : Infinity;
    let t = t0;
    for (let guard = w + h + 2; guard > 0; guard--) {
      const i = iy * w + ix;
      if (e.types[i] && e.hp[i] > 0) out.push({ t, e, cell: i });
      if (tmx < tmy) { t = tmx; if (t > t1) return; ix += stx; tmx += tdx; if (ix < 0 || ix >= w) return; }
      else { t = tmy; if (t > t1) return; iy += sty; tmy += tdy; if (iy < 0 || iy >= h) return; }
    }
  }

  /**
   * Cannon explosion (owner, 20 Nov 2026): spend `budget` damage on e's live blocks nearest the
   * impact first, out to `radius` blocks: each block takes what it has left until the budget runs
   * out (500 kills 2 heavy armour or 11 frame). A shield soaks it like any other hit.
   */
  budgetBlast(e, x, y, radius, budget) {
    const dx = x - e.x, dy = y - e.y;
    const gx = dx * e.c + dy * e.s + e.w * 0.5, gy = -dx * e.s + dy * e.c + e.h * 0.5;
    const r = Math.ceil(radius), cells = this._bb || (this._bb = []);
    cells.length = 0;
    for (let j = Math.max(0, Math.floor(gy) - r); j <= Math.min(e.h - 1, Math.floor(gy) + r); j++)
      for (let i = Math.max(0, Math.floor(gx) - r); i <= Math.min(e.w - 1, Math.floor(gx) + r); i++) {
        const c = j * e.w + i;
        if (!e.types[c] || e.hp[c] <= 0) continue;
        const d2 = (i + 0.5 - gx) ** 2 + (j + 0.5 - gy) ** 2;
        if (d2 <= radius * radius) cells.push(Math.floor(d2 * 1000) * 1e7 + c); // distance (0.001 steps), then cell, packed for a numeric sort
      }
    cells.sort((a, b) => a - b);
    // Never past an intact block (owner, 11 Dec 2026: "no weapon in the game should do that as it could kill valuable blocks behind
    // armour"): a block with a live block between it and the impact waits, and gets its turn only once that block is gone.
    let list = cells, wait = this._bbw || (this._bbw = []);
    for (let pass = 0; pass < 4 && budget > 0 && list.length; pass++) {
      wait.length = 0;
      let done = false;
      for (let k = 0; k < list.length && budget > 0; k++) {
        const c = list[k] % 1e7;
        if (e.hp[c] <= 0) continue;
        const d = Math.sqrt(Math.floor(list[k] / 1e7) / 1000);
        if (d > 1 && this.flakHidden(e, gx, gy, c % e.w, (c / e.w) | 0, d)) { wait.push(list[k]); continue; }
        const hit = Math.min(budget, e.hp[c]);
        this.damageCell(e, c, hit);
        budget -= hit; done = true;
      }
      if (!done) break;
      const t = list === cells ? (this._bbx || (this._bbx = [])) : list;
      t.length = 0; for (const v of wait) t.push(v);
      list = t;
    }
  }

  splash(e, x, y, radius, dmg) {
    const dx = x - e.x, dy = y - e.y;
    const gx = dx * e.c + dy * e.s + e.w * 0.5, gy = -dx * e.s + dy * e.c + e.h * 0.5;
    const r = Math.ceil(radius);
    for (let j = Math.max(0, Math.floor(gy) - r); j <= Math.min(e.h - 1, Math.floor(gy) + r); j++)
      for (let i = Math.max(0, Math.floor(gx) - r); i <= Math.min(e.w - 1, Math.floor(gx) + r); i++) {
        const d = Math.hypot(i + 0.5 - gx, j + 0.5 - gy);
        if (d <= radius && e.types[j * e.w + i]) this.damageCell(e, j * e.w + i, Math.min(dmg * (1 - (0.6 * d) / radius), e.hp[j * e.w + i])); // capped as in blast()
      }
  }

  // ---------------------------------------------------------------- break-up
  resolveDamage() {
    // 27 Dec 2026 (owner: "the server is 3 hours behind working out these battles"; "please?" spent 39% of a late tick here): a hull
    // that lost blocks used to be gone over whole, several times (a flood from the hub, a look for loose pieces, refit's count),
    // every tick it was hit: 200 giants of 170,000-400,000 blocks each. Now the blocks lost are listed as they go (damageCell,
    // this.deaths) and, while none of them can have cut anything off (stillWhole), only they are looked at. Same battle shot for shot.
    const n = this.ents.length, DM = this.deaths;
    for (let k = 0; k < n; k++) {
      const e = this.ents[k];
      if (!e.dirty || e.dead) continue;
      e.dirty = false;
      const D = DM.get(e);
      if (e.kind === CHUNK) {
        DM.delete(e);
        if (e.alive <= 0) e.dead = true;
        else if (FAST_REFIT && D !== undefined && this.stillWhole(e, D)) { this.shrinkBox(e, D); this.dropTiles(e, D); }
        else { this.splitChunk(e); this.fitChunkBox(e); }
        continue;
      }
      const whole = FAST_REFIT && D !== undefined && !e.hubDead && e.alive > 0 && e.mv !== null && e.mv[MV_OK] === 1 && this.stillWhole(e, D);
      if (e.pods) this.checkPods(e, whole);
      if (e.hubDead || e.alive <= 0) { DM.delete(e); if (e.flag) this.teleport(e); else this.destroyShip(e); continue; }
      if (whole) { DM.delete(e); this.refit(e, D); }
      else {
        // Anything no longer connected to the hub breaks off as a debris chunk.
        // (A piece that did break off: the blocks makeChunk takes with it are listed too, so refit still looks only at what went.)
        const quick = FAST_REFIT && D !== undefined && e.mv !== null && e.mv[MV_OK] === 1;
        const LT = quick ? new Array(D.length) : null;
        if (quick) { for (let i = 0; i < D.length; i++) LT[i] = e.types[D[i]]; this._goneFor = e; this._gone = { c: D, t: LT }; }
        const parts = quick ? this.looseParts(e, D) : null; // the pieces that came loose, found from the blocks lost (null: couldn't, flood)
        if (parts) for (let i = 0; i < parts.length; i++) this.makeChunk(e, this.flood(e, parts[i], true));
        else {
          const seen = this.flood(e, e.hub);
          for (let i = 0; i < e.types.length; i++)
            if (e.types[i] && e.hp[i] > 0 && this.stamp[i] !== seen) this.makeChunk(e, this.flood(e, i, true));
        }
        this._goneFor = null; this._gone = null;
        DM.delete(e); // (a pod bursting just now lost it more: D has those too, it is the same list)
        if (quick) this.refit(e, D, LT); else this.refit(e);
        e.mv[MV_OK] = 1; // every live block hangs on the hub: what stillWhole starts from
      }
      if (e.flag && !armedShip(e)) this.teleport(e); // disarmed counts as lost too: he leaves
    }
    if (DM.size) for (const e of DM.keys()) if (e.dead) DM.delete(e);
  }

  /** Tests only (LSB_REFIT_CHECK=1): what a quick refit kept from last time, against a count of every block. Throws on any difference. */
  checkRefit(e, gunCost, plating, ti, tracked) {
    let g = 0, p = 0, live = 0, x0 = e.w, x1 = -1, y0 = e.h, y1 = -1;
    const T = e.tiles ? new Uint8Array(e.tiles.length) : null;
    for (let i = 0, x = 0, y = 0; i < e.types.length; i++, x === e.w - 1 ? (x = 0, y++) : x++) {
      const t = e.types[i];
      if (!t || e.hp[i] <= 0) continue;
      live++;
      if (T) T[((y / TILE) | 0) * e.tw + ((x / TILE) | 0)] = 1;
      if (isThruster(t)) { /* neither */ }
      else if (t >= BT.LASER && t !== BT.SHIELD && t !== BT.RIFT && t !== BT.CARGO && t !== BT.CLONE) g += BLOCKS[t].cost;
      else if (t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME) p++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const bad = (what) => { throw new Error(`quick refit differs (${what}) on ship ${e.id} at tick ${this.now}`); };
    if (g !== gunCost) bad(`gun credits ${gunCost} for ${g}`);
    if (p !== plating) bad(`plating ${plating} for ${p}`);
    if (live !== e.alive) bad(`live blocks ${e.alive} for ${live}`);
    if (x1 >= 0 && (e.bhw !== (x1 - x0 + 1) / 2 || e.bhh !== (y1 - y0 + 1) / 2 || e.bcx !== (x0 + x1 + 1) / 2 - e.w / 2 || e.bcy !== (y0 + y1 + 1) / 2 - e.h / 2)) bad('box');
    if (T) for (let i = 0; i < T.length; i++) if (T[i] !== e.tiles[i]) bad('tiles');
    if (tracked) {
      const f = thrustNow(thrustTrack(e.types, e.w, e.h, e.hp), e.types, e.hp);
      for (const k in f) if (!Object.is(f[k], ti[k])) bad(`thrust ${k}: ${ti[k]} for ${f[k]}`);
    }
    if (this.flood(e, e.hub) && e.alive !== (() => { let n = 0; const st = this.stamp, g2 = this.stampGen; for (let i = 0; i < e.types.length; i++) if (st[i] === g2) n++; return n; })()) bad('a piece hangs loose');
  }

  /**
   * Can the blocks e has just lost (D, in the order they went) have cut anything off? Each is taken out in turn: nothing comes loose
   * if the live blocks next to it (up, right, down, left) still hold together through the ring of eight round it. True = every live
   * block is still joined to the rest (what a flood would find, without flooding 400,000 blocks); false = can't tell here, flood.
   * Only for a hull that was in one piece before (a ship after its first flood, MV_OK; a wreck always is).
   */
  stillWhole(e, D) {
    const st = this.stamp, w = e.w, h = e.h, types = e.types, hp = e.hp, gen = ++this.stampGen, nD = D.length;
    for (let k = 0; k < nD; k++) st[D[k]] = gen; // still there until its turn below
    for (let k = 0; k < nD; k++) {
      const i = D[k], x = i % w, y = (i / w) | 0;
      st[i] = 0;
      const up = y > 0, dn = y < h - 1, lf = x > 0, rt = x < w - 1;
      let j;
      const N = up && types[j = i - w] !== 0 && (hp[j] > 0 || st[j] === gen), S = dn && types[j = i + w] !== 0 && (hp[j] > 0 || st[j] === gen);
      const W = lf && types[j = i - 1] !== 0 && (hp[j] > 0 || st[j] === gen), E = rt && types[j = i + 1] !== 0 && (hp[j] > 0 || st[j] === gen);
      const c4 = (N ? 1 : 0) + (E ? 1 : 0) + (S ? 1 : 0) + (W ? 1 : 0);
      if (c4 <= 1) continue;
      let links = 0;
      if (N && E && types[j = i - w + 1] !== 0 && (hp[j] > 0 || st[j] === gen)) links++;
      if (E && S && types[j = i + w + 1] !== 0 && (hp[j] > 0 || st[j] === gen)) links++;
      if (S && W && types[j = i + w - 1] !== 0 && (hp[j] > 0 || st[j] === gen)) links++;
      if (W && N && types[j = i - w - 1] !== 0 && (hp[j] > 0 || st[j] === gen)) links++;
      if (links < c4 - 1) return false;
    }
    return true;
  }

  /**
   * The pieces of e that the blocks lost (D) cut off from its hub, without flooding the whole hull (27 Dec 2026): a piece that came
   * loose has a live block next to one of the lost ones, so from each of those a search heads for the hub (nearest-first). Reaching
   * the hub, or a block already known to hang on it, clears everything the search touched; running out of blocks means it found a
   * whole loose piece. Returns each piece's first block (lowest index, in order: what the flood-and-look-through-every-block made
   * its pieces from, so the wrecks are the same ones in the same order), or null when a search grows past LOOSE_CAP / LOOSE_WORK.
   * Only for a hull in one piece before these losses (MV_OK).
   */
  looseParts(e, D) {
    const st = this.stamp, w = e.w, h = e.h, types = e.types, hp = e.hp, hub = e.hub, hx = hub % w, hy = (hub / w) | 0;
    const H = this._heap || (this._heap = new Int32Array(LOOSE_CAP * 4 + 16)), V = this._vis || (this._vis = new Int32Array(LOOSE_CAP + 8));
    const gHub = ++this.stampGen, gLoose = ++this.stampGen, out = [];
    st[hub] = gHub;
    let work = 0;
    for (let k = 0; k < D.length; k++) {
      const d = D[k], dx = d % w, dy = (d / w) | 0;
      for (let side = 0; side < 4; side++) {
        const nb = side === 0 ? (dy > 0 ? d - w : -1) : side === 1 ? (dx < w - 1 ? d + 1 : -1) : side === 2 ? (dy < h - 1 ? d + w : -1) : dx > 0 ? d - 1 : -1;
        if (nb < 0 || !types[nb] || hp[nb] <= 0 || st[nb] === gHub || st[nb] === gLoose) continue;
        const g = ++this.stampGen;
        let hn = 0, vn = 0, found = false, min = nb;
        st[nb] = g;
        H[hn++] = ((Math.abs((nb % w) - hx) + Math.abs(((nb / w) | 0) - hy)) << 20) | nb;
        while (hn > 0 && !found) {
          // pop the block nearest the hub (a binary heap of distance << 20 | block)
          const top = H[0], last = H[--hn];
          if (hn > 0) {
            let i = 0;
            for (;;) {
              let c = 2 * i + 1;
              if (c >= hn) break;
              if (c + 1 < hn && H[c + 1] < H[c]) c++;
              if (H[c] >= last) break;
              H[i] = H[c]; i = c;
            }
            H[i] = last;
          }
          const c = top & 0xfffff, cx = c % w, cy = (c / w) | 0;
          V[vn++] = c;
          if (c < min) min = c;
          if (vn > LOOSE_CAP || ++work > LOOSE_WORK) return null;
          for (let q = 0; q < 4; q++) {
            const j = q === 0 ? (cy > 0 ? c - w : -1) : q === 1 ? (cx < w - 1 ? c + 1 : -1) : q === 2 ? (cy < h - 1 ? c + w : -1) : cx > 0 ? c - 1 : -1;
            if (j < 0 || !types[j] || hp[j] <= 0 || st[j] === g) continue;
            if (st[j] === gHub) { found = true; break; }
            st[j] = g;
            let i = hn++;
            const key = ((Math.abs((j % w) - hx) + Math.abs(((j / w) | 0) - hy)) << 20) | j;
            while (i > 0) { const pa = (i - 1) >> 1; if (H[pa] <= key) break; H[i] = H[pa]; i = pa; }
            H[i] = key;
          }
        }
        if (found) { for (let i = 0; i < vn; i++) st[V[i]] = gHub; for (let i = 0; i < hn; i++) st[H[i] & 0xfffff] = gHub; }
        else { for (let i = 0; i < vn; i++) st[V[i]] = gLoose; out.push(min); }
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** e lost the blocks D and nothing else: its box round the live blocks, as setBox would get it from a count of them all. */
  shrinkBox(e, D) {
    const w = e.w, types = e.types, hp = e.hp;
    let x0 = e.bcx + w / 2 - e.bhw, x1 = x0 + 2 * e.bhw - 1, y0 = e.bcy + e.h / 2 - e.bhh, y1 = y0 + 2 * e.bhh - 1;
    let edge = false;
    for (let k = 0; k < D.length && !edge; k++) { const x = D[k] % w, y = (D[k] / w) | 0; edge = x === x0 || x === x1 || y === y0 || y === y1; }
    if (!edge) return;
    const row = (y) => { for (let x = x0, i = y * w + x0; x <= x1; x++, i++) if (types[i] && hp[i] > 0) return true; return false; };
    const col = (x) => { for (let y = y0, i = y0 * w + x; y <= y1; y++, i += w) if (types[i] && hp[i] > 0) return true; return false; };
    while (y0 <= y1 && !row(y0)) y0++;
    while (y1 >= y0 && !row(y1)) y1--;
    while (x0 <= x1 && !col(x0)) x0++;
    while (x1 >= x0 && !col(x1)) x1--;
    if (x0 <= x1 && y0 <= y1) this.setBox(e, x0, x1, y0, y1);
  }

  /** Big hulls: e lost the blocks D and nothing else; the tile map as buildTiles would leave it. */
  dropTiles(e, D) {
    const T = e.tiles;
    if (!T) return;
    const w = e.w, h = e.h, tw = e.tw, types = e.types, hp = e.hp;
    for (let k = 0; k < D.length; k++) {
      const tx = ((D[k] % w) / TILE) | 0, ty = (((D[k] / w) | 0) / TILE) | 0, ti = ty * tw + tx;
      if (!T[ti]) continue;
      let any = false;
      for (let y = ty * TILE, y1 = Math.min(h, y + TILE); y < y1 && !any; y++)
        for (let x = tx * TILE, x1 = Math.min(w, x + TILE), i = y * w + x; x < x1; x++, i++) if (types[i] && hp[i] > 0) { any = true; break; }
      if (!any) T[ti] = 0;
    }
    e.tdirty = true;
  }

  /** BFS over live 4-connected blocks. Returns the stamp, or the cell list if wantList. */
  flood(e, start, wantList = false) {
    const gen = ++this.stampGen, st = this.stamp, q = this.queue, w = e.w, h = e.h;
    let head = 0, tail = 0;
    q[tail++] = start; st[start] = gen;
    while (head < tail) {
      const i = q[head++], x = i % w, y = (i / w) | 0;
      if (x > 0) { const j = i - 1; if (st[j] !== gen && e.types[j] && e.hp[j] > 0) { st[j] = gen; q[tail++] = j; } }
      if (x < w - 1) { const j = i + 1; if (st[j] !== gen && e.types[j] && e.hp[j] > 0) { st[j] = gen; q[tail++] = j; } }
      if (y > 0) { const j = i - w; if (st[j] !== gen && e.types[j] && e.hp[j] > 0) { st[j] = gen; q[tail++] = j; } }
      if (y < h - 1) { const j = i + w; if (st[j] !== gen && e.types[j] && e.hp[j] > 0) { st[j] = gen; q[tail++] = j; } }
    }
    return wantList ? Array.from(q.subarray(0, tail)) : gen;
  }

  /**
   * A wreck shot through falls apart (owner, 21 Nov 2026: "some debris acted like it was together
   * when no blocks connected it"; only ships were checked for loose pieces). The biggest connected
   * piece stays this wreck; every other piece drifts off as a wreck of its own.
   */
  splitChunk(e) {
    const n = e.types.length;
    let first = -1;
    for (let i = 0; i < n; i++) if (e.types[i] && e.hp[i] > 0) { first = i; break; }
    if (first < 0) return;
    const pieces = [this.flood(e, first, true)];
    let have = pieces[0].length;
    if (have === e.alive) return; // still one piece (the usual case)
    const seen = new Uint8Array(n);
    for (const i of pieces[0]) seen[i] = 1;
    for (let i = first + 1; i < n && have < e.alive; i++)
      if (e.types[i] && e.hp[i] > 0 && !seen[i]) {
        const cells = this.flood(e, i, true);
        for (const j of cells) seen[j] = 1;
        pieces.push(cells); have += cells.length;
      }
    let keep = 0;
    for (let k = 1; k < pieces.length; k++) if (pieces[k].length > pieces[keep].length) keep = k;
    for (let k = 0; k < pieces.length; k++) if (k !== keep) this.makeChunk(e, pieces[k], 0.5);
  }

  destroyShip(e) {
    e.dead = true;
    if (e.ward) e.ward.escortCount--;
    e.t1 = this.now;
    this.teamAlive[e.team]--;
    for (let i = 0; i < e.types.length; i++)
      if (e.types[i] && e.hp[i] > 0) this.makeChunk(e, this.flood(e, i, true), 1.8);
  }

  /**
   * 3.0 (owner, 7 Dec 2026: "if an admirals ships is destroyed in a battle there will be a teleport animation and
   * the ship disappears, so players can see the admiral lived"): instead of breaking up, an admiral's ship that has
   * lost its hub or every weapon vanishes whole, leaving no wreck. The replay lists it in meta.teleports
   * [[ship, tick]] (the viewer draws the effect and no death fireball) and records explosion size 13 there.
   */
  /**
   * 3.0 piracy (7 Dec 2026): a merchant ship with no guns (never had any, or lost them) runs from the pirates; once it is
   * MERCHANT_ESCAPE blocks further from every armed enemy than when it first ran (at least MERCHANT_ESCAPE_MIN), it jumps
   * away with what's left of its cargo (drawn like an admiral teleporting out) and counts as surviving. Fast merchants
   * get away; slow ones are hunted down. Battles without merchant ships never call this.
   */
  escapeMerchants() {
    for (const e of this.ents) {
      if (e.kind !== SHIP || !e.cargo || e.dead || e.weapons.length) continue;
      let near = Infinity, inReach = false;
      for (const t of this.foes[e.team]) for (const o of this.armed[t]) {
        if (o.dead || !o.weapons.length) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y) - o.radius - e.radius;
        if (d < near) near = d;
        if (d < Math.max(o.reach, 300) + 50) inReach = true;
      }
      // No armed enemy left (pirates destroyed or disarmed; owner, 19 Dec 2026): nothing to run from, so it stays (it used to
      // read as infinitely far away and jump out at once).
      if (near === Infinity) continue;
      if (e.escFrom < 0) { e.escFrom = Math.max(MERCHANT_ESCAPE_MIN, Math.min(near, 2000)); continue; }
      // Out of every pirate gun's reach for MERCHANT_SAFE seconds, or far beyond where it started: it gets away.
      if (inReach) e.escT = 0; else if (e.escT >= 0) e.escT += MERCHANT_ESCAPE_EVERY * DT; // the clock starts once a pirate has had it in reach
      if (near - e.escFrom < MERCHANT_ESCAPE && e.escT < MERCHANT_SAFE) continue;
      for (let i = 0; i < e.types.length; i++) if (e.hp[i] > 0) { if (e.types[i] === BT.CARGO) e.cargoLeft++; else if (e.types[i] === BT.CLONE) e.vatsLeft++; }
      e.escaped = true;
      this.teleport(e);
    }
  }

  teleport(e) {
    e.dead = true;
    if (e.ward) e.ward.escortCount--;
    e.t1 = this.now;
    this.teamAlive[e.team]--;
    if (e.mv !== null && e.mv[MV_COW] === 1) this.ownHull(e);
    for (let i = 0; i < e.types.length; i++) if (e.types[i] && e.hp[i] > 0) { e.hp[i] = 0; e.types[i] = 0; }
    e.alive = 0;
    this.teleports.push([e.id, this.now]);
    this.recExplosion(e.x, e.y, 13);
  }

  makeChunk(p, cells, violence = 1) {
    const pw = p.w;
    let minI = 1e9, maxI = -1, minJ = 1e9, maxJ = -1;
    for (const idx of cells) {
      const i = idx % pw, j = (idx / pw) | 0;
      if (i < minI) minI = i; if (i > maxI) maxI = i; if (j < minJ) minJ = j; if (j > maxJ) maxJ = j;
    }
    const cw = maxI - minI + 1, ch = maxJ - minJ + 1;
    const lcx = (minI + maxI + 1) / 2 - pw / 2, lcy = (minJ + maxJ + 1) / 2 - p.h / 2;
    if (p.mv !== null && p.mv[MV_COW] === 1) this.ownHull(p);
    const e = this.makeEntity(CHUNK, p.team, cw, ch, new Uint8Array(cw * ch));
    e.parent = p.id;
    // Replays describe every wreck in the grid of the ship it first broke off (the viewer looks its
    // blocks up there), so a piece of a wreck is recorded against that ship too.
    const sub = p.kind === CHUNK, org = sub ? p.org : p.id, oi = sub ? p.oi : 0, oj = sub ? p.oj : 0, ow = sub ? p.ow : pw;
    e.org = org; e.oi = oi + minI; e.oj = oj + minJ; e.ow = ow;
    let mass = 0;
    const G = this._goneFor === p ? this._gone : null;
    for (const idx of cells) {
      const ci = (((idx / pw) | 0) - minJ) * cw + ((idx % pw) - minI);
      if (G) { G.c.push(idx); G.t.push(p.types[idx]); }
      mass += BLOCKS[p.types[idx]].mass;
      e.types[ci] = p.types[idx];
      e.hp[ci] = p.hp[idx];
      e.alive++;
      p.types[idx] = 0; p.hp[idx] = 0; p.alive--;
      if (sub) p.mass -= BLOCKS[e.types[ci]].mass;
      this.recBlockDeath(p.id, idx, 1);
    }
    e.mass = Math.max(1, mass);
    this.buildTiles(e);
    e.x = p.x + lcx * p.c - lcy * p.s;
    e.y = p.y + lcx * p.s + lcy * p.c;
    e.a = p.a; e.c = p.c; e.s = p.s;
    const ox = e.x - p.x, oy = e.y - p.y, od = Math.hypot(ox, oy) || 1;
    const kick = (1 + this.rng() * 4) * violence / Math.sqrt(Math.max(1, cells.length / 6));
    e.vx = p.vx + (ox / od) * kick + (this.rng() - 0.5) * violence;
    e.vy = p.vy + (oy / od) * kick + (this.rng() - 0.5) * violence;
    e.va = ((this.rng() - 0.5) * 1.6 * violence) / Math.sqrt(cells.length);
    // Ships near where it broke off learn of it now, not at their next neighbour refresh.
    this.newChunks.push(e);
    const top = sub ? (this.byId[org] || p) : p;
    if (top.nbr) { if (top.kind === SHIP && !top.dead) top.nbr.push(e); for (const o of top.nbr) if (o.kind === SHIP && o.nbr && !o.dead) o.nbr.push(e); }
    const R = this.R;
    if (sub) p.mass = Math.max(1, p.mass);
    R.chParent.push(org); R.chT0.push(this.now);
    R.chX.push(e.x); R.chY.push(e.y); R.chA.push(e.a); R.chVx.push(e.vx); R.chVy.push(e.vy); R.chVa.push(e.va);
    R.chMinI.push(oi + minI); R.chMinJ.push(oj + minJ); R.chW.push(cw); R.chH.push(ch);
    R.chC0.push(R.chCells.n); R.chN.push(cells.length);
    for (const idx of cells) R.chCells.push(sub ? (oj + ((idx / pw) | 0)) * ow + oi + (idx % pw) : idx);
  }

  // ---------------------------------------------------------------- recording
  initRecorder() {
    const C = (T) => new Col(T);
    this.R = {
      bdT: C(Uint16Array), bdEnt: C(Uint32Array), bdCell: C(Uint32Array), bdCause: C(Uint8Array),
      // Shells and missiles fly straight: launch + angle + flight time (in 0.01 s) is enough.
      shotT0: C(Uint16Array), shotFlight: C(Uint16Array), shotX: C(Int16Array), shotY: C(Int16Array),
      shotAng: C(Uint16Array), shotSpd: C(Uint8Array), shotHit: C(Uint8Array), shotTeam: C(Uint8Array), shotKind: C(Uint8Array),
      lasT: C(Uint16Array), lasX: C(Int16Array), lasY: C(Int16Array), lasAng: C(Uint16Array), lasLen: C(Uint16Array), lasKind: C(Uint8Array),
      lasTeam: C(Uint8Array), lasHit: C(Uint8Array),
      lasSrc: C(Uint32Array), lasDst: C(Uint32Array), lasSX: C(Int16Array), lasSY: C(Int16Array), lasDX: C(Int16Array), lasDY: C(Int16Array),
      expT: C(Uint16Array), expX: C(Int16Array), expY: C(Int16Array), expS: C(Uint8Array),
      chParent: C(Uint32Array), chT0: C(Uint16Array), chX: C(Float32Array), chY: C(Float32Array), chA: C(Float32Array),
      chVx: C(Float32Array), chVy: C(Float32Array), chVa: C(Float32Array),
      chMinI: C(Uint16Array), chMinJ: C(Uint16Array), chW: C(Uint16Array), chH: C(Uint16Array),
      chC0: C(Uint32Array), chN: C(Uint32Array), chCells: C(Uint32Array),
      // Debris pushed by ships: from tick svT the piece is at svX/svY drifting at svVx/svVy.
      // Positions in 1/EV_Q block, velocities in 1/VEL_Q block per second.
      svT: C(Uint16Array), svEnt: C(Uint32Array), svX: C(Int16Array), svY: C(Int16Array), svVx: C(Int16Array), svVy: C(Int16Array),
      // Guided missiles (shot kind 3) and fighters (shot kind 4): points on their path, gmT in 0.01 s (ticks × 10), for shot gmRec.
      gmRec: C(Uint32Array), gmT: C(Uint32Array), gmX: C(Int16Array), gmY: C(Int16Array),
      // Shields: from tick shT ship shEnt's shield pool is shV / 255 of its size then (shield generators).
      shT: C(Uint16Array), shEnt: C(Uint32Array), shV: C(Uint8Array),
      // Angels' white shields (11 Dec 2026): from tick wsT ship wsEnt's white shield is wsV / 255 of ANGEL.shield.
      wsT: C(Uint16Array), wsEnt: C(Uint32Array), wsV: C(Uint8Array),
      // Dragons' fury and witches' curses (12 Dec 2026): from tick fxT ship fxEnt deals fxK 1: × SUPPORT.dragon.mult, 2: × SUPPORT.witch.mult.
      fxT: C(Uint16Array), fxEnt: C(Uint32Array), fxK: C(Uint8Array),
      // Rifts (rift engine, 22 Nov 2026): opened at tick rfT0 at rfX/rfY by ship rfSrc's engine (centre rfLX/rfLY in
      // the ship's frame, 1/EV_Q block) for side rfTeam; rfN projectiles, swirl from src/shared/rift.js with rfSeed;
      // at rfT1 released (rfEnd 0, they become shots of kind 8), collapsed (1, the engine was lost) or the battle ended (2).
      rfT0: C(Uint16Array), rfT1: C(Uint16Array), rfX: C(Int16Array), rfY: C(Int16Array), rfN: C(Uint16Array), rfSeed: C(Uint16Array),
      rfTeam: C(Uint8Array), rfEnd: C(Uint8Array), rfSrc: C(Uint32Array), rfLX: C(Int16Array), rfLY: C(Int16Array),
      // Swirling rift projectiles that flew into an enemy ship: rift record rkRift's projectile rkK, at tick rkT.
      rkRift: C(Uint32Array), rkK: C(Uint16Array), rkT: C(Uint16Array),
      // Rift drift points (third round only, never live: rift record rpRift at tick rpT at rpX/rpY, 1/EV_Q block).
      // Rifts stay where they open since the fourth round, so these stay empty; the viewer still reads them.
      rpRift: C(Uint32Array), rpT: C(Uint16Array), rpX: C(Int16Array), rpY: C(Int16Array),
    };
  }

  /** Record a ship's shield level when it has moved enough since the last record (or `force`). */
  recShield(e, force = false) {
    const q = e.shieldMax > 0 ? Math.round((255 * e.shield) / e.shieldMax) : 0;
    if (q === e.shQ) return;
    const edge = q === 0 || q === 255 || e.shQ <= 0;
    if (!force && !edge && (Math.abs(q - e.shQ) < 4 || this.now - e.shT < 3)) return;
    const R = this.R;
    R.shT.push(this.now); R.shEnt.push(e.id); R.shV.push(q);
    e.shQ = q; e.shT = this.now;
  }

  recBlockDeath(ent, cell, cause) {
    const R = this.R;
    R.bdT.push(this.now); R.bdEnt.push(ent); R.bdCell.push(cell); R.bdCause.push(cause);
  }

  /**
   * The replay has reached REPLAY_MAX: it ends here. Called at the end of a tick; the battle goes on exactly as it would have (what
   * it reads back from the recording, shots and pushed debris, is still written) and toReplay hands over only what was recorded up to
   * now, as a replay of this.repCut ticks marked meta.cut (the viewer says the recording stops there and how long the battle went on).
   */
  cutReplay() {
    const R = this.R, S = this.shipCount, Fi = this.Fi;
    for (let i = 0; i < Fi.n; i++) this.fighterPoint(i, this.now); // where each fighter is as it ends
    this.repCut = this.tick + 1; // (this tick is done: step() counts it next)
    this.cutN = {};
    for (const k in R) this.cutN[k] = R[k].n;
    this.cutTrack = new Int32Array(S);
    for (let k = 0; k < S; k++) this.cutTrack[k] = this.byId[k].track.length;
    this.cutChunks = this.byId.length - S;
    for (const k of CUT_COLS) R[k].push = NOPUSH;
  }

  recordTracks() {
    if (this.repCut >= 0) return;
    for (const e of this.ents)
      if (e.kind === SHIP && !e.dead)
        e.track.push(Math.round(e.x * POS_Q), Math.round(e.y * POS_Q), Math.round(e.a * ANG_Q));
  }

  /** Columnar replay: { meta, cols } ready for packReplay(). */
  toReplay() {
    // Shots still flying when the battle ends never got a flight time (it is written when a shot
    // ends), so the viewer drew none of them: every plasma bolt fired in a battle's last 30 s
    // was invisible. Give them the rest of their life; the replay stops at the battle's end.
    const P = this.P;
    for (let i = 0; i < P.n; i++) if (this.R.shotFlight.a[P.rec[i]] === 0) {
      if (P.kind[i] === K_MISSILE && WEAPON[P.wtype[i]].guided) { this.guidedPoint(i, P.x[i], P.y[i], this.now); this.shotEnd(P.rec[i], this.now, 1); continue; }
      this.shotEnd(P.rec[i], this.now + P.life[i], 0);
    }
    for (const r of this.rifts) this.endRift(r, 2); // still swirling when the battle ended
    this.rifts.length = 0;
    const Fi = this.Fi; // fighters still flying at the end
    for (let i = 0; i < Fi.n; i++) { this.fighterPoint(i, this.now); this.shotEnd(Fi.rec[i], this.now, 1); }
    const S = this.shipCount;
    const team = new Uint8Array(S), design = new Uint16Array(S), t1 = new Uint16Array(S);
    const tStart = new Uint32Array(S), tCount = new Uint32Array(S);
    const x0 = new Int32Array(S), y0 = new Int32Array(S), a0 = new Int16Array(S);
    let total = 0;
    const CT = this.cutTrack; // (a replay cut short, cutReplay: each ship's track as far as it was then)
    for (let k = 0; k < S; k++) total += (CT ? CT[k] : this.byId[k].track.length) / 3 - 1;
    // Stored as three separate streams (x, y, angle): similar values together compress better.
    const deltas = new Int16Array(total * 3);
    const dX = deltas.subarray(0, total), dY = deltas.subarray(total, 2 * total), dA = deltas.subarray(2 * total);
    let o = 0;
    const clamp16 = (v) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);
    for (let k = 0; k < S; k++) {
      const e = this.byId[k], tr = e.track, n = (CT ? CT[k] : tr.length) / 3;
      team[k] = e.team; design[k] = e.design; t1[k] = e.t1;
      tStart[k] = o; tCount[k] = n;
      x0[k] = tr[0]; y0[k] = tr[1]; a0[k] = tr[2] & 4095;
      // Second-order deltas (change in velocity): ~0 for smooth motion, compresses very well.
      let pdx = 0, pdy = 0, pda = 0;
      for (let s = 1; s < n; s++) {
        const dx = tr[s * 3] - tr[s * 3 - 3], dy = tr[s * 3 + 1] - tr[s * 3 - 2];
        const da = (((tr[s * 3 + 2] - tr[s * 3 - 1]) + 2048) & 4095) - 2048;
        dX[o] = clamp16(dx - pdx); dY[o] = clamp16(dy - pdy); dA[o] = da - pda;
        o++;
        pdx = dx; pdy = dy; pda = da;
      }
    }
    const cols = {
      shipTeam: team, shipDesign: design, shipT1: t1, shipTrackStart: tStart, shipTrackCount: tCount,
      shipX0: x0, shipY0: y0, shipA0: a0, trackDelta: deltas,
    };
    for (const [k, c] of Object.entries(this.R)) {
      cols[k] = this.cutN ? c.a.slice(0, this.cutN[k]) : c.done();
    }
    // Beam entity ids fit in 16 bits in almost every battle: store them that way (0xffff = none).
    if (this.byId.length < 0xffff)
      for (const k of ['lasSrc', 'lasDst']) cols[k] = Uint16Array.from(cols[k], (v) => (v === NONE ? 0xffff : v));
    const meta = {
      version: 1, friendlyFire: this.friendlyFire, trackTotal: total, evQ: this.evQ, dt: DT, trackEvery: TRACK_EVERY, shoveEvery: SHOVE_EVERY, velQ: VEL_Q, missileEvery: MISSILE_EVERY, posQ: POS_Q, angQ: ANG_Q,
      ticks: this.repCut >= 0 ? this.repCut : this.tick, shipCount: S, chunkCount: this.repCut >= 0 ? this.cutChunks : this.byId.length - S,
      ...(this.repCut >= 0 ? { cut: { ticks: this.tick } } : {}), // recorded as far as `ticks`; the battle went on to cut.ticks
      autoFlightMs: 1, earlyShots: 1, shotSpeed: [WEAPON[BT.CANNON].speed, WEAPON[BT.MISSILE].speed, WEAPON[BT.LANCE].speed, WEAPON[BT.GUIDED].speed, FIGHTER.speed, WEAPON[BT.FLAK].speed, WEAPON[BT.FLAK].fragSpeed, WEAPON[BT.AUTO].speed, RIFT_W.speed, HORROR.speed, ANGEL.speed, DRAGON.speed, DRAGON.fire, WITCH.speed, WITCH.hex], fighterSpeed: FIGHTER.speed, rift: { radius: RIFT_W.radius, orbit: RIFT_W.orbit, swirl: RIFT_W.swirl },
      designs: this.designs.map((d) => ({ name: d.name, cls: d.cls, stance: d.stance, w: d.w, h: d.h, hub: d.hub, cells: Array.from(d.cells) })),
      survivors: [...this.teamAlive], teams: this.nT,
      ...(this.teleports.length ? { teleports: this.teleports } : {}),
      // 8 Dec 2026: horrors (shot kind 9, paths like fighters'), their side and hit radius
      ...(this.wSpawned ? { witch: { spawned: this.wSpawned, left: this.wN, r: WITCH.r } } : {}),
      ...(this.dSpawned ? { dragon: { spawned: this.dSpawned, left: this.dN, r: DRAGON.r } } : {}),
      ...(this.aSpawned ? { angel: { spawned: this.aSpawned, left: this.aN, r: ANGEL.r, shield: ANGEL.shield } } : {}),
      ...(this.hT >= 0 ? { horror: { team: this.hT, spawned: this.hSpawned, left: this.hN, r: HORROR.r } } : {}),
    };
    return { meta, cols };
  }
}
