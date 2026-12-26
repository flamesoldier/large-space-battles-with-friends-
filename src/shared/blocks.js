import { hash01 } from './rng.js';
// Block catalogue shared by the ship designer, the battle sim and the replay viewer.
// 1 block = 1 world unit. Ship local +x is "forward" (the nose).

export const BT = {
  EMPTY: 0,
  HUB: 1, // the ship's core. Destroy it and the whole ship breaks apart.
  ARMOR: 2,
  HEAVY: 3, // heavy armour
  FRAME: 4, // light internal structure
  THRUSTER: 5,
  LASER: 6, // long-range beam: always hits, slow, burns through a block or two
  CANNON: 7, // slow straight-flying shells with a bright trail: the main damage dealer
  MISSILE: 8, // huge, slow, long-range missiles that can be shot down
  PD: 9, // point defence: short-range rapid laser, kills missiles, also hits close ships
  LANCE: 10, // plasma cannon (was the heavy laser): a 10x10 multi-block gun, slow, long range, its bolt carves through ships
  GUIDED: 11, // guided missile launcher (owner, Nov 2026): the heavy missile, but it steers after its target
  BAY: 12, // fighter bay (owner, Nov 2026): a 6x6 unit that launches a fighter every 30 s
  FLAK: 13, // flak cannon (owner, 14 Nov 2026): a 10x10 unit, long range, shells burst beside lightly armoured ships in a spray of shrapnel
  SHIELD: 14, // shield generator (owner, 15 Nov 2026): a 10x10 unit that gives its ship a regenerating shield pool
  AUTO: 15, // auto gun (owner, 20 Nov 2026): a 2x2 unit, short range, fires fast inaccurate bullets every 0.2 s
  MEGA: 17, // mega thruster (owner, 22 Nov 2026: big ships couldn't fit enough thrusters); a 2x2 unit since 15 Dec 2026. The viewer draws it as shader type 5 (thruster) with var 8+
  GIGA: 24, // gigathruster (owner, 15 Dec 2026): a 3x3 unit, 10x a mega thruster's thrust and price. The viewer draws it as shader type 5 with var 24+
  TERA: 25, // terathruster (owner, 15 Dec 2026): a 4x4 unit, 10x a gigathruster's thrust and price. The viewer draws it as shader type 5 with var 40+
  CARGO: 18, // cargo hold (owner, 7 Dec 2026, trade): a 10x10 unit only merchant ships can carry; more holds, more credits a trip
  CLONE: 19, // cloning vats (owner, 7 Dec 2026, trade): a 10x10 merchant unit; makes citizens of its owner's species at every world on the route
  HORROR: 20, // Interdimensional horror pod (owner, 8 Dec 2026): a 10x10 unit with no attack; when it's destroyed (or its ship is) it bursts in a spray of interdimensional projectiles that hurt everyone and lets out a horror (HORROR) that attacks every fleet. The viewer draws it as shader type 14 with var 8000+
  ANGEL: 21, // Angel's summoning circle (owner, 11 Dec 2026): the Commonwealth's own unit, a 20x20 block that summons an angel (ANGEL) once at the start of a battle. The viewer draws it as shader type 14 with var 9000+
  DRAGON: 22, // Dragon's summoning gate (owner, 11 Dec 2026): the Liberation Front's own unit, a 20x20 block that summons a red dragon (DRAGON) once at the start of a battle. The viewer draws it as shader type 14 with var 10000+
  WITCH: 23, // Witch's summoning mirror (owner, 11 Dec 2026): the Purist Regime's own unit, a 20x20 block that summons an interdimensional witch (WITCH) once at the start of a battle. The viewer draws it as shader type 14 with var 11000+
  RIFT: 16, // Doomsday Interdimensional Rift Engine (owner, 22 Nov 2026): a 100x100 superweapon that opens a rift among the enemy. The viewer's shape code holds 4 type bits, so it draws this one as shader type 0 (empty cells are never drawn)
};

// Multi-block weapons: footprint in blocks, and the fraction of those blocks that must
// survive for the gun to keep firing.
export const MULTIBLOCK = {
  [BT.LANCE]: { size: 10, minIntact: 0.5 },
  [BT.BAY]: { size: 6, minIntact: 0.5 },
  [BT.SHIELD]: { size: 10, minIntact: 1 }, // shield generator: the whole unit goes up when any block dies
  [BT.AUTO]: { size: 2, minIntact: 0.5 }, // auto gun: keeps firing while 2 of its 4 blocks survive
  [BT.RIFT]: { size: 100, minIntact: 0.5 }, // rift engine: blows up long before half of it is gone (RIFT_POP)
  [BT.HORROR]: { size: 10, minIntact: 1 }, // horror pod: not a gun; it bursts once HORROR_POD.after of its blocks are gone
  [BT.ANGEL]: { size: 20, minIntact: 1 }, // angel's summoning circle: not a gun; it summons her once when the battle starts
  [BT.DRAGON]: { size: 20, minIntact: 1 }, // dragon's summoning gate: not a gun; it summons the dragon once when the battle starts
  [BT.WITCH]: { size: 20, minIntact: 1 }, // witch's summoning mirror: not a gun; it summons the witch once when the battle starts
  [BT.CARGO]: { size: 10, minIntact: 1 }, // merchant only (trade): never in battle
  [BT.CLONE]: { size: 10, minIntact: 1 }, // merchant only (trade): never in battle
  [BT.MEGA]: { size: 2, minIntact: 0 }, // mega thruster (15 Dec 2026): not a gun; each of its blocks pushes while it lives
  [BT.GIGA]: { size: 3, minIntact: 0 }, // gigathruster (15 Dec 2026): likewise
  [BT.TERA]: { size: 4, minIntact: 0 }, // terathruster (15 Dec 2026): likewise
  [BT.FLAK]: { size: 10, minIntact: 0.5 }, // flak cannon: same footprint as the plasma cannon // fighter bay (owner: big, it takes up space inside ships): keeps launching while 18 of its 36 blocks survive
};

// cost: credits per block, paid once when the design is bought (via its shipyard).
// Structure is cheap and weapons and engines are expensive, so a good design spends most of its
// blocks on armour and frame and a fair share of its credits on the few guns that do the work.
// These are the only place prices live; the designer, shipyards and fleets all read them.
/**
 * Rough damage one flak burst does among small ships (measured 21 Nov 2026: ~320 a burst at 40 a
 * block, radius 16, against a swarm of small boats), for firepower figures: the designer's damage/s
 * and the way ships turn to bring their guns to bear.
 */
export const flakBurstValue = (W) => W.damage * W.radius * 0.58; // 0.58 since 6 Dec 2026 (radius 35: measured ~770 a burst vs 506 at radius 20, same 0.79 ratio as before); 0.67 since 28 Nov 2026 (30 a block, bursts 4-16 off the hull): ~400

export const BLOCKS = {
  [BT.HUB]: { name: 'Hub', hp: 60, mass: 4, cost: 40 }, // fragile on purpose (owner): a hit hub and the ship falls apart
  [BT.ARMOR]: { name: 'Armour', hp: 110, mass: 4 / 3, cost: 3 }, // weight follows price, 4/9 a credit for all three armours (owner, 17 Dec 2026; was 2): health per credit stays 135 : 110 : 90 (frame : armour : heavy) with the thrusters to carry it counted, at any speed
  [BT.HEAVY]: { name: 'Heavy armour', hp: 270, mass: 4, cost: 9 }, // owner, 6 Dec 2026 (3.0): 9 cr and 270 hp before the doubling (was 7 / 240): it made armour not worth it
  [BT.FRAME]: { name: 'Frame', hp: 45, mass: 4 / 9, cost: 1 }, // was 1 (see Armour)
  // Owner, 15 Dec 2026: "we make it so thrusters don't work through each other but they cost twice as much but are twice as effective
  // make mega thruster a 4 block square each square has twice the health of a thruster make a gigathruster 9 block square with 5 times
  // the thrust and cost of mega thruster and twice the health mega thruster". Thruster thrust 10 → 20, cost 20 → 40. Same day, second
  // round ("lets up the scaling of thrusters then. mega thruster 10 times the cost and thrust of new thruster giga thruster now 10 times
  // more thrust and cost than mega thruster each block of the 9 has 3 times the health of the mega thruster terathruster 10 times the
  // thrust and cost of gigathruster 4*4 block each block has 3 times the health of giga thruster. this way even big ships can have decent
  // thrust truly massive ships can still struggle that's ok"): each size up is 10x the thrust and price of the one below; weight goes
  // up 10x too (my default, as the mega's did: "then 10x the weight too", 22 Nov), so thrust per weight is the same for all four.
  // Units: mega 2x2 200 thrust / 400 cr / 15 mass; giga 3x3 2,000 / 4,000 / 150; tera 4x4 20,000 / 40,000 / 1,500. Numbers here are per block.
  // hp (owner, 21 Dec 2026: "make all thrusters blocks the same health as weapon blocks that should be fair i don't want tera thrusters
  // tanking plasma shots and i want thrusters to live longer"): every size 300 a block, a gun's (was 60 / 120 / 360 / 1080).
  [BT.THRUSTER]: { name: 'Thruster', hp: 300, mass: 1.5, thrust: 20, cost: 40 },
  [BT.MEGA]: { name: 'Mega thruster', hp: 300, mass: 15 / 4, thrust: 200 / 4, cost: 400 / 4 },
  [BT.GIGA]: { name: 'Gigathruster', hp: 300, mass: 150 / 9, thrust: 2000 / 9, cost: 4000 / 9 },
  [BT.TERA]: { name: 'Terathruster', hp: 300, mass: 1500 / 16, thrust: 20000 / 16, cost: 40000 / 16 },
  [BT.LASER]: { name: 'Laser', hp: 300, mass: 2, cost: 120 }, // 2.0 (owner, 18 Nov 2026): 120 (1.0: 80); // was 45: lasers out-fought everything at equal cost (tools/balance.mjs)
  [BT.CANNON]: { name: 'Cannon', hp: 300, mass: 3, cost: 300 }, // owner, 6 Dec 2026 (3.0): 300 with a shot every 3 s; 2.0 (owner, 18 Nov 2026): 120 (1.0: 50); // hp 300 (owner, 12 Nov 2026: every weapon except plasma and bays; laser was 130, cannon 150, missile/guided 200, PD 80); was 60: slow shells lose a lot to wrecks and overkill
  [BT.MISSILE]: { name: 'Missile launcher', hp: 300, mass: 5, cost: 75 }, // was 120, then 90 (spread-out fleets take fewer ships per blast)
  [BT.PD]: { name: 'Anti-missile point defence', hp: 300, mass: 1.5, cost: 135 }, // owner, 13 Dec 2026 (weapon roles): 90 → 135 (he asked for double if it stayed cost effective vs missiles and fighters: at 180 it lost to missile boats); // 2.0 (owner, 18 Nov 2026): 90 (1.0: 60); // renamed (owner, Nov 2026): a friend didn't know it shoots missiles down; cost was 30 (makes missiles better)
  [BT.GUIDED]: { name: 'Guided missile launcher', hp: 300, mass: 5, cost: 135 }, // owner, Nov 2026: the missile launcher's stats, steering missiles, dearer
  [BT.BAY]: { name: 'Fighter bay', hp: 45, mass: 3, cost: 6.25 }, // hp 150 → 45 (owner, 22 Nov 2026: frame's, it belongs inside ships) // owner, Nov 2026: 225 cr a 6x6 unit (asked for 200-250)
  [BT.LANCE]: { name: 'Plasma cannon', hp: 750, mass: 4, cost: 15 },
  [BT.AUTO]: { name: 'Auto gun', hp: 300, mass: 2, cost: 125 }, // owner, 20 Nov 2026: 500 cr a 2x2 unit (first 250), 300 hp a block
  [BT.SHIELD]: { name: 'Shield generator', hp: 45, mass: 4, cost: 15 }, // owner, 15 Nov 2026: plasma's price, extremely weak blocks
  [BT.RIFT]: { name: 'Doomsday Interdimensional Rift Engine', hp: 20, mass: 1, cost: 30 }, // owner, 6 Dec 2026: 300,000 cr a unit (was 150,000); owner, 22 Nov 2026: 150,000 cr a 100x100 unit, fragile and explosive (RIFT_POP)
  [BT.HORROR]: { name: 'Interdimensional horror pod', hp: 200, mass: 4, cost: 15 }, // owner, 8 Dec 2026: "another 1500 cost weapon that has no attack"; flak's size, price and hit points
  [BT.ANGEL]: { name: "Dimension Aurora Horror's summoning circle", hp: 45, mass: 4, cost: 20 }, // 8,000 cr (owner, 14 Dec 2026, measured value: tools/horror-value.mjs and refight --horrors); was "20×20, 5,000 cr" (11 Dec) (Commonwealth only)
  [BT.DRAGON]: { name: "Dimension Inferno Horror's summoning gate", hp: 45, mass: 4, cost: 28.75 }, // 11,500 cr (owner, 14 Dec 2026, measured value); was "20×20, 7,500 cr" (11 Dec) (Liberation Front only)
  [BT.WITCH]: { name: "Dimension Umbra Horror's summoning mirror", hp: 45, mass: 4, cost: 16.25 }, // 6,500 cr (owner, 14 Dec 2026, measured value); was "same price as the angel" (5,000 cr, 11 Dec) (Purist Regime only)
  // hp 200 → 45 for all three (owner, 11 Dec 2026, second round: "they should all be called horrors… to inspire good ship design
  // killing the weapon blocks should also kill the creature make their weapon blocks weak to inspire putting them in a strong ship"):
  // frame's 45 (135 a block in battle), and the creature dies once SUMMON_BREAK of its unit's 400 blocks are gone
  [BT.CARGO]: { name: 'Cargo hold', hp: 45, mass: 2, cost: 20 }, // trade (owner, 7 Dec 2026): 2,000 cr a 10x10 unit (9 Dec 2026: kept, so a one-hold hauler costs about a pirate destroyer)
  [BT.CLONE]: { name: 'Cloning vats', hp: 45, mass: 2, cost: 25 }, // 11 Dec 2026: 2,500 cr a unit (was 500), 5 citizens a world a trip (owner: "clone vats for trade 5 times more expensive 5 times more effective"); trade (owner, 7 Dec 2026); 9 Dec 2026: 500 cr a 10x10 unit (was 5,000): 1 citizen a world a trip, so a vat ship's merchant shipyard pays back in ~30 h on a 5-world route, like a vat building
  [BT.FLAK]: { name: 'Flak cannon', hp: 200, mass: 4, cost: 15 }, // owner, 14 Nov 2026: plasma's size and price, 1,500 a 10x10 unit; it doesn't explode when destroyed, so 200 hp (owner, 15 Nov: plasma's 750 makes up for its chain explosion) // hp was 120 (owner, Nov 2026: plasma ships lost their guns at once); 1,500 a 10x10 unit (was 3,500): an anti-capital weapon, see CLAUDE.md
};
// Version 3.0 (owner, 6 Dec 2026: "To survive the new combat system change all ship blocks to double the health thats
// everything but not rockets or fighters"): the hp above are the version 2 numbers (heavy armour's new 270 included),
// every block's hit points are multiplied by this. Missiles and fighters keep theirs (they live in WEAPON, not here).
// ×3 since 6 Dec 2026 (owner: "lets do health times 3", after replays of real battles at ×2 and ×3); live 6 Dec 2026.
export const BLOCK_HP_MULT = 3;

// Battle speed (owner, 6 Dec 2026, version 3.0, with the dance: "you may need to increase ship speed"). A design's speed
// from thrust and mass is worked out as in version 2 (2.5 to 22) and multiplied by this, and so are how fast it turns and how
// quickly it changes speed. Missiles fly at twice the fastest ship (owner's rule): see WEAPON missile speed.
// 11 Dec 2026 (owner: "currently 22 is max speed for ships but they go 33 in battle can we make them that much faster on the
// galaxy map too making it equal everywhere and more simple"): the galaxy map's speed (`travel`) is the battle speed too
// (3.75 to 33), and rules.js LANE_REF_SPEED grew by the same 1.5, so every fleet and merchant trip is 1.5× as fast.
export const BATTLE_SPEED_MULT = 1.5;
/** Speed in battle and on the galaxy map, turn rate and agility of a hull. The sim's refit and the designer share it. */
export function mobility(thrust, mass, w) {
  const travel = Math.max(2.5, Math.min(22, (30 * thrust) / mass));
  const M = BATTLE_SPEED_MULT;
  return { travel: travel * M, maxSpeed: travel * M, turn: Math.max(0.05, Math.min(2.5, (1.6 * travel) / w)) * M, agility: Math.max(0.25, Math.min(2, travel / 8)) * M };
}
for (const b of Object.values(BLOCKS)) b.hp *= BLOCK_HP_MULT;
// Thrusters must be on the outside (owner, 8 Dec 2026: "Thrusters are currently bugged they work even inside a ship, they
// should be stackable with other thrusters but they have to be on the outside of a ship"; asked which way: "Out of any side").
// Since 15 Dec 2026 (owner: "we make it so thrusters don't work through each other") a thruster works when a straight line left,
// right, up or down from it reaches the edge of the ship's grid through only empty cells (or destroyed blocks): other thrusters
// block it. A mega thruster's or gigathruster's block may see out through the rest of its own unit (units of one kind never touch,
// so a run of them next to it is its own unit). Four passes over the grid, so the cost is a few times one pass.
let OUT = new Uint8Array(0);
/**
 * Which ways each thruster can push out of the hull (`OUT`, bits per cell: EX_BACK exhaust out the back (−x, pushes the ship
 * forward), EX_FRONT out the nose (+x, pushes it back), EX_TOP out the top (−y in the designer, pushes it toward +y), EX_BOTTOM
 * out the bottom (+y, pushes it toward −y)). A direction counts when the straight line that way reaches the edge of the grid
 * through empty cells and destroyed blocks (a unit thruster's block: also its own unit). Four passes over the grid. Returns the
 * scratch array (valid until the next call).
 */
export const EX_BACK = 1, EX_FRONT = 2, EX_TOP = 4, EX_BOTTOM = 8;
function exposure(cells, w, h, hp, out = null) {
  const n = w * h;
  if (!out) { if (OUT.length < n) OUT = new Uint8Array(n); out = OUT; }
  out.fill(0, 0, n);
  for (let y = 0; y < h; y++) { exWalk(out, cells, hp, y * w, 1, w, EX_BACK); exWalk(out, cells, hp, y * w + w - 1, -1, w, EX_FRONT); }
  for (let x = 0; x < w; x++) { exWalk(out, cells, hp, x, w, h, EX_TOP); exWalk(out, cells, hp, (h - 1) * w + x, -w, h, EX_BOTTOM); }
  return out;
}
/**
 * One line of exposure(): in from the edge at cell i, `count` cells `stride` apart. ok = nothing in the way yet; u = only one run of
 * unit-thruster blocks of kind k in the way (its own unit, for the next blocks of that run). Once something is in the way and it
 * isn't a unit thruster's own run, nothing further in can see out: it stops there (26 Dec 2026).
 */
function exWalk(out, cells, hp, i, stride, count, bit) {
  let ok = 1, u = 0, k = 0;
  for (let m = 0; m < count && (ok || u); m++, i += stride) {
    const t = cells[i], live = t && !(hp && hp[i] <= 0);
    if (ok || (u && t === k)) out[i] |= bit;
    if (!live) { if (!ok && t !== k) u = 0; continue; } // a destroyed block of its own unit is a gap, not a wall (15 Dec 2026 fix)
    if (t === BT.MEGA || t === BT.GIGA || t === BT.TERA) { if (ok) { u = 1; k = t; } else if (t !== k) u = 0; }
    else u = 0;
    ok = 0;
  }
}
/** Total thrust of the working thrusters. `alive(i)` absent = every block counts; `mark` (optional Uint8Array) gets 1 per working thruster. */
export function outerThrust(cells, w, h, hp = null, mark = null) {
  const out = exposure(cells, w, h, hp), n = w * h;
  let thrust = 0;
  for (let i = 0; i < n; i++) {
    const t = cells[i];
    if (!isThruster(t) || (hp && hp[i] <= 0)) continue;
    if (out[i]) { thrust += BLOCKS[t].thrust; if (mark) mark[i] = 1; }
  }
  return thrust;
}

// Thruster placement decides how a ship moves (owner, 9 Dec 2026: "what do you think about thruster positioning affecting how
// ships move?… There is a difference between turning and moving sideways"; then "please make this"). Still no rigid-body
// physics (owner's choice of the cheap version): each ship gets a speed and an acceleration for each of the four directions and a
// turn rate each way, worked out when its blocks change, not every tick.
// - A thruster pushes its full thrust in every direction it has a clear line out of the hull (OUT bits): thrusters out the back
//   push it forward (and set its galaxy map speed), out the nose push it back (braking and backing off), out the top or bottom
//   push it sideways.
// - Turning comes from where the push is applied: thrust times its distance from the ship's centre of mass (side thrusters at the
//   nose and tail, back thrusters spread wide), divided by how hard the ship is to turn (its moment of inertia), times
//   MOVE.turnK (measured so generated ships, whose thrusters are all at the back, turn about as before). Every push also swivels
//   by MOVE.gimbal (half its thrust sideways, with the lever along it), so a block of engines in the middle of the stern still
//   turns a ship, just slowly (a 30×15 test hull: 14°/s, was 35; the same 14 thrusters in the corners 28°/s).
// - The hub's jets give every direction at least what a ship with no thrusters had (2.5 on the map), and every ship at least its
//   old no-thruster turn rate. Inertial dampers: slowing down along a direction never takes longer than MOVE.damp of its forward
//   engines' acceleration would, so ships without nose thrusters still stop and come out of a skid, just more slowly.
// Soft turn cap (owner, 15 Dec 2026: "getting ships to max turn rate seems very easy could we make this harder to do and maybe even
// increase max turn rate"): the raw rate (turnK × torque ÷ I) goes through turnCap × tanh(raw ÷ turnCap) instead of a hard 2.5. Slow
// ships are unchanged (tanh is straight near 0); each extra thruster helps less near the top; 90% of the new top needs ~2× the turning
// thrust that reached the old cap. turnCap 3.5 = 301°/s in battle (was 2.5 = 215°/s). tools/turn-rate.mjs measures it.
// Swing (owner, 17 Dec 2026: Leigh's Admiral Cube, 39°/s, "seem very agile still… it seems like they turn quickly too"; then, shown a
// first version: "Make it even harder to reach a full turn they still seem agile so a 300/s needs to very clearly out manuavuer something
// that's about 10 times slower turn rate at 39/s"): a hull no longer starts and stops turning at once. It gets up to its turn rate, and
// comes off it, over swingOf(rate) radians of turning, at a steady angular acceleration of rate² ÷ (2 × that angle). The angle is
// MOVE.swing for a ship at the top turn rate and grows as the rate falls (× √(top ÷ rate), at most MOVE.swingMax), so a slow turner is
// slower to turn AND slower to get going: quarter turn 300°/s 0.5 s (0.3 before), 180°/s 0.9 s, 39°/s 6.3 s (2.3), 18°/s 14 s (5).
// MOVE.swing 0 = off (the old instant turning). turnTime() is the same sum for the designer.
export const MOVE = { turnK: 9, damp: 0.5, gimbal: 0.5, turnCap: 3.5, swing: 0.52, swingMax: 1.57 };
/** The angle (radians) a hull turns through while it gets up to turn rate `rate` (battle radians a second); 0 when swing is off. */
export function swingOf(rate) {
  if (!(MOVE.swing > 0)) return 0;
  const th = MOVE.swing * Math.sqrt((MOVE.turnCap * BATTLE_SPEED_MULT) / Math.max(rate, 1e-6));
  return th < MOVE.swingMax ? th : MOVE.swingMax;
}
/** Seconds to turn through `angle` radians from rest to rest at turn rate `rate` (battle radians a second). */
export function turnTime(rate, angle) {
  const th = swingOf(rate);
  return angle >= 2 * th ? (angle + 2 * th) / rate : (2 * Math.sqrt(2 * th * angle)) / rate;
}
/**
 * Thrust by direction for a hull (live blocks only when `hp` is given): { all, fwd, back, up, down (thrust pushing toward −x … ),
 * tp, tn (torque available to turn toward +y / −y), mass, I (moment of inertia about the centre of mass, in blocks), cx, cy }.
 * `mark` (optional Uint8Array): the OUT bits of each working thruster (0 for one with no way out).
 */
const MASS = new Float64Array(256);
export function thrustInfo(cells, w, h, hp = null, mark = null) {
  const n = w * h;
  let M = 0, mx = 0, my = 0, mr = 0, thr = false;
  for (const t in BLOCKS) MASS[t] = BLOCKS[t].mass; // (a flat table: this runs over every block of a giant each time it loses some)
  for (let j = 0, i = 0; j < h; j++) {
    const y = j + 0.5, yy = y * y;
    for (let c = 0; c < w; c++, i++) {
      const t = cells[i];
      if (!t || (hp && hp[i] <= 0)) continue;
      const m = MASS[t], x = c + 0.5;
      M += m; mx += m * x; my += m * y; mr += m * (x * x + yy);
      if (!thr && isThruster(t)) thr = true;
    }
  }
  const mass = Math.max(1, M), cx = M > 0 ? mx / M : w / 2, cy = M > 0 ? my / M : h / 2;
  const I = Math.max(1, mr - M * (cx * cx + cy * cy) + M / 6); // + each block's own (a unit square: m/6)
  const info = { all: 0, fwd: 0, back: 0, up: 0, down: 0, tp: 0, tn: 0, mass, I, cx, cy };
  if (!thr) return info;
  return thrusterPush(info, cells, w, hp, exposure(cells, w, h, hp), mark, null, n);
}
/** thrustInfo's second half: what each working thruster adds (out: exposure's bits; list: the cells to look at, in order, or null for all n). */
function thrusterPush(info, cells, w, hp, out, mark, list, n) {
  const cx = info.cx, cy = info.cy, m = list ? list.length : n;
  for (let k = 0; k < m; k++) {
    const i = list ? list[k] : k, t = cells[i];
    if (!isThruster(t) || (hp && hp[i] <= 0)) continue;
    const e = out[i];
    if (mark) mark[i] = e;
    if (!e) continue;
    const T = BLOCKS[t].thrust, rx = (i % w) + 0.5 - cx, ry = ((i / w) | 0) + 0.5 - cy;
    info.all += T;
    // Torque each way it can give (positive turns +x toward +y): its best push for each.
    let p = 0, q = 0;
    const tq = (v) => { if (v > p) p = v; if (-v > q) q = -v; };
    // Each push also swivels a little (MOVE.gimbal of its thrust sideways), turning the ship with the lever along its push
    // (a tail engine swivelling turns a long ship, like a rocket), either way.
    const G = MOVE.gimbal * T, gx = G * Math.abs(rx), gy = G * Math.abs(ry);
    if (e & EX_BACK) { info.fwd += T; tq(-ry * T + gx); tq(-ry * T - gx); }
    if (e & EX_FRONT) { info.back += T; tq(ry * T + gx); tq(ry * T - gx); }
    if (e & EX_TOP) { info.down += T; tq(rx * T + gy); tq(rx * T - gy); }
    if (e & EX_BOTTOM) { info.up += T; tq(-rx * T + gy); tq(-rx * T - gy); }
    info.tp += p; info.tn += q;
  }
  return info;
}

// A big hull losing blocks all battle (27 Dec 2026; owner: "the server is 3 hours behind working out these battles"). thrustInfo goes
// over every block of the hull, twice, each time one is lost: 6 ms for a 400,000-block ship, and "please?" had 200 of them hit every
// tick. Here the hull is gone over once (thrustTrack) and after that only the blocks it lost are looked at (thrustLost), which needs
// sums that come out the same whatever order blocks are taken off in. Sums of the masses as they are don't (4/9 isn't a whole number
// of anything a computer adds exactly), so every mass is counted in whole MASS_Q-ths (36ths: every mass is some of those) and blocks
// stand at half-block places counted in halves: whole numbers all through, exact up to 2^53. What comes out (thrustNow) differs from
// thrustInfo's in about the 15th digit; a tracked hull uses only this, so however it was reached the answer is the same.
const MASSQ = new Float64Array(256);
let MASS_Q = 0, massSig = NaN;
function massTable() {
  let sig = 0;
  for (const t in BLOCKS) sig += BLOCKS[t].mass * (Number(t) + 1);
  if (sig === massSig) return MASS_Q;
  massSig = sig; MASS_Q = 0;
  for (let q = 1; q <= 3600 && !MASS_Q; q++) {
    let ok = true;
    for (const t in BLOCKS) { const v = BLOCKS[t].mass * q; if (!(v >= 0) || Math.abs(v - Math.round(v)) > 1e-9 * q) { ok = false; break; } }
    if (ok) MASS_Q = q;
  }
  MASSQ.fill(0);
  if (MASS_Q) for (const t in BLOCKS) MASSQ[t] = Math.round(BLOCKS[t].mass * MASS_Q);
  return MASS_Q;
}
let LINE = new Int32Array(0), LMARK = new Uint8Array(0);
/**
 * Start tracking a hull: { w, h, s0..s3 (the sums), thr (live thruster blocks), ex (exposure's bits, kept), ok }. ok false = it can't be
 * tracked exactly (a mass that isn't a whole number of small parts, or sums past 2^53): use thrustInfo for it.
 */
export function thrustTrack(cells, w, h, hp) {
  const Q = massTable(), st = { w, h, s0: 0, s1: 0, s2: 0, s3: 0, thr: 0, ex: null, ok: Q > 0 };
  if (!st.ok) return st;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, thr = 0;
  for (let j = 0, i = 0; j < h; j++) {
    const Y = 2 * j + 1, YY = Y * Y;
    for (let c = 0; c < w; c++, i++) {
      const t = cells[i];
      if (!t || hp[i] <= 0) continue;
      const q = MASSQ[t], X = 2 * c + 1;
      s0 += q; s1 += q * X; s2 += q * Y; s3 += q * (X * X + YY);
      if (isThruster(t)) thr++;
    }
  }
  if (!(s3 < 9007199254740992)) { st.ok = false; return st; } // (every part is 0 or more, so a sum that ever passed 2^53 is still past it)
  st.s0 = s0; st.s1 = s1; st.s2 = s2; st.s3 = s3; st.thr = thr;
  if (thr) st.ex = exposure(cells, w, h, hp, new Uint8Array(w * h));
  return st;
}
/** The tracked hull lost the blocks at `lost` (types: what each was, or null = still in cells): sums and exposure brought up to date. */
export function thrustLost(st, cells, hp, lost, types = null) {
  const w = st.w, h = st.h, n = lost.length;
  let s0 = st.s0, s1 = st.s1, s2 = st.s2, s3 = st.s3, thr = st.thr;
  for (let k = 0; k < n; k++) {
    const i = lost[k], t = types ? types[k] : cells[i], q = MASSQ[t], X = 2 * (i % w) + 1, Y = 2 * ((i / w) | 0) + 1;
    s0 -= q; s1 -= q * X; s2 -= q * Y; s3 -= q * (X * X + Y * Y);
    if (isThruster(t)) thr--;
  }
  st.s0 = s0; st.s1 = s1; st.s2 = s2; st.s3 = s3; st.thr = thr;
  if (thr <= 0 || !st.ex) return;
  // Exposure: a block gone changes only its own row and its own column.
  const out = st.ex;
  if (2 * n >= w + h) { exposure(cells, w, h, hp, out); return; }
  if (LMARK.length < w + h) { LMARK = new Uint8Array(w + h); LINE = new Int32Array(w + h); }
  let m = 0;
  for (let k = 0; k < n; k++) {
    const i = lost[k], x = i % w, y = (i / w) | 0;
    if (!LMARK[y]) { LMARK[y] = 1; LINE[m++] = y; }
    if (!LMARK[h + x]) { LMARK[h + x] = 1; LINE[m++] = h + x; }
  }
  for (let k = 0; k < m; k++) {
    const l = LINE[k];
    LMARK[l] = 0;
    if (l < h) {
      const r = l * w;
      for (let x = 0; x < w; x++) out[r + x] &= ~(EX_BACK | EX_FRONT);
      exWalk(out, cells, hp, r, 1, w, EX_BACK); exWalk(out, cells, hp, r + w - 1, -1, w, EX_FRONT);
    } else {
      const x = l - h;
      for (let y = 0, i = x; y < h; y++, i += w) out[i] &= ~(EX_TOP | EX_BOTTOM);
      exWalk(out, cells, hp, x, w, h, EX_TOP); exWalk(out, cells, hp, (h - 1) * w + x, -w, h, EX_BOTTOM);
    }
  }
}
/** thrustInfo for a tracked hull as it stands. list: its thruster cells in order (every cell that was ever a thruster), or null. */
export function thrustNow(st, cells, hp, list = null) {
  const Q = MASS_Q, w = st.w, h = st.h, M = st.s0 / Q, mass = Math.max(1, M);
  const cx = st.s0 > 0 ? st.s1 / (2 * st.s0) : w / 2, cy = st.s0 > 0 ? st.s2 / (2 * st.s0) : h / 2;
  const I = Math.max(1, st.s3 / (4 * Q) - M * (cx * cx + cy * cy) + M / 6); // + each block's own (a unit square: m/6)
  const info = { all: 0, fwd: 0, back: 0, up: 0, down: 0, tp: 0, tn: 0, mass, I, cx, cy };
  if (st.thr <= 0) return info;
  return thrusterPush(info, cells, w, hp, st.ex, null, list, w * h);
}
/**
 * Speeds, accelerations and turn rates from thrustInfo (battle units; `travel` is the galaxy map's speed, from the thrust pushing
 * forward). w = grid width (length), for the hub's own turn rate.
 */
export function moveStats(info, w) {
  const m = info.mass, S = BATTLE_SPEED_MULT;
  const tr = (T) => Math.max(2.5, Math.min(22, (30 * T) / m));
  const ag = (v) => Math.max(0.25, Math.min(2, v / 8)) * S;
  const hubTurn = Math.max(0.05, Math.min(2.5, (1.6 * 2.5) / w));
  const C = MOVE.turnCap, tn = (q) => Math.max(hubTurn, C * Math.tanh((MOVE.turnK * q) / info.I / C)) * S;
  const f = tr(info.fwd), b = tr(info.back), u = tr(info.up), d = tr(info.down);
  const turnP = tn(info.tp), turnN = tn(info.tn);
  return {
    travel: f * S, maxSpeed: f * S, backSpeed: b * S, upSpeed: u * S, downSpeed: d * S,
    agility: ag(f), backAg: ag(b), upAg: ag(u), downAg: ag(d), turnP, turnN, turn: Math.min(turnP, turnN),
  };
}

// A destroyed heavy-laser block explodes: blast damage peak * (1 - d / radius)^2 to every block
// in range, on any ship, own and allied included (friendly fire setting ignored). Neighbouring
// heavy-laser blocks it kills explode in turn, so one gun can chain-react.
// Against other plasma blocks the blast scales with their hit points (as if they had `refHp`), so
// tougher plasma blocks (owner, Nov 2026) still chain-react through the whole unit once one goes.
export const COOKOFF = { radius: 16, damage: 300, refHp: 120 };
// Flak cannon (owner, 15 Nov 2026): once `after` of its 100 blocks are destroyed the whole 10x10 unit
// goes up at once, but the blast barely touches the rest of the ship (radius and peak damage below).
// The owner suggested 1 block; measured, that stripped big ships of their flak within a minute, see CLAUDE.md.
export const FLAK_POP = { after: 25, radius: 8, damage: 30 };
// Rift engine (owner, 22 Nov 2026: "fragile and explosive"): once `after` of its 10,000 blocks are destroyed
// the whole engine detonates in a huge green blast from its centre that hurts anyone, its own ship included.
export const RIFT_POP = { after: 50, radius: 70, damage: 900 };
// Interdimensional horror pod (owner, 8 Dec 2026: "a weapon that's good when outnumbered… has no attack but when it's destroyed
// or the ship hub is destroyed it releases an interdimensional horror creature in an explosion of interdimensional projectiles the
// projectiles damage both friendly and non friendly ships and the creature is hostile to all fleets, naturally it's immune to all
// interdimensional damage"). Once `after` of its 100 blocks are destroyed, or its ship's hub is, or it is cut off from the hub, it
// bursts: `count` green projectiles fly out every way from its centre at a rift projectile's speed (±15%) for up to `life` s and explode (`damage`
// peak, falling off over `splash` blocks, like a rift projectile) on the first ship or wreck they meet, hurting every side, its own
// ship's wreckage too. Then one horror (HORROR) comes through where it was. The numbers are my first guesses (owner's answers: the
// horror is a big fighter-like creature worth about 5,000 cr).
export const HORROR_POD = { after: 25, count: 160, damage: 150, splash: 8, life: 5 }; // they fly at the rift projectiles' speed (WEAPON[BT.RIFT].speed), so the replay draws them as rift shots. count: 120, 240 (19 Dec 2026), 160 (23 Dec 2026, after Pyrorvex III)
// The horror (owner's answers, 8 Dec 2026: "Big fighter-like creature", "About 5,000 cr (cruiser size)"; second round the same day:
// green, "slowly fly round shooting green projectiles", "similar to your design but chunkier and slower", speed "About 20"). Not
// made of blocks: one pool of hit points like a fighter, in the fighters' list, on a side of its own at war with every fleet (and
// never with other horrors). It hunts the nearest armed ship of any side and circles `orbit` blocks off its hull, firing a green
// bolt every `cooldown` s that flies at `bolt` blocks/s to `range` and spends `damage` on the blocks nearest where it hits (out to
// `splash`, like a cannon shell), or at an enemy fighter in reach. Every weapon that can hit a fighter can hit it (hit radius `r`);
// a plasma bolt passing through takes `plasma` off it (it kills a fighter outright). Rift and pod projectiles and rift detonations
// never hurt it. `rift`: how many come through every time a Doomsday rift releases its projectiles. `worth`: its value for routs
// and the galaxy (credits).
// A horror bursts when it dies (owner, 8 Dec 2026, fourth round: "when they die they could explode in projectiles too"): the
// same interdimensional projectiles as a pod's burst (they hurt every side and wrecks, never horrors), fewer of them. My first guess.
export const HORROR_DEATH = { count: 80, damage: 150, life: 5 };
// The horror's three mouths (owner, 13 Dec 2026: "the horror itself being a blob with multiple mouths i thought it would make sense to fire
// like that from the 3 angles… so they can still fire at one ship the same but when surrounded they have even more dps"): each big mouth
// on its rim fires its own bolts, only at things in its third of the circle round it. The mass turns slowly by itself, so the mouths
// sweep round; this is the angle of mouth s at tick t, shared by the sim and the viewer (fid = the horror's launch record).
export const HORROR_MOUTHS = 3, HORROR_MOUTH_R = 3.6;
export function horrorMouthAngle(fid, t, s) {
  return hash01(fid, 1) * 6.283 + t * 0.004 + 0.5 + (s * 2 * Math.PI) / HORROR_MOUTHS;
}
export const HORROR = { hp: 22000, speed: 20, turn: 1.5, r: 7, orbit: 60, range: 120, bolt: 50, damage: 1800, splash: 4, cooldown: 1, plasma: 2500, worth: 5000, rift: 5 };
// The angel (owner, 11 Dec 2026: "I want a government choice to be permanent and I'll give each of them an extra unit. Each
// one will be a weapon that summons a creature from another dimension once at the start of a battle. Let's start with
// Commonwealth they get an angel creature glowing white/gold with angel wings and a sword that she attacks with she can give
// ships a shield that glows white instead of blue it has no recharge and the same hitpoints as a single shield generator, her
// ability to give a shield to a ship recharges though"). Owner's answers (AskUserQuestion): her block (BT.ANGEL) 20×20 for
// 5,000 cr; "Double a horror" (hp, and her sword does twice a horror's bolts a second); a new shield "Every 60 seconds";
// to "The ship taking most damage". Each summoning circle on a ship summons one angel where it is when the battle starts
// (only then; since the second round she is torn back when SUMMON_BREAK of its blocks are gone, see below). Like a horror she lives in the
// fighters' list (one pool of hit points, hit by everything that hits fighters, a plasma bolt takes `plasma`), but on her
// ship's side. She hunts the nearest armed enemy ship and circles `orbit` blocks off its hull, swinging her sword every
// `cooldown` s at a block within `range`: `damage` spent on the blocks nearest it (out to `splash`), or at an enemy fighter
// or horror in reach. Every `grace` s (the first `graceFirst` s after she arrives) she gives the friendly ship within `aura`
// that took the most damage over about the last `hurtWin` s (not one still holding half a white shield or more) a white shield of
// `shield`, one shield generator's pool, that never refills; a new one tops it up again. A white shield takes hits before
// the ship's own shield. Speed, turning, reach and orbit are my guesses; `worth` is her value (balance data).
export const ANGEL = { hp: 44000, speed: 28, turn: 2.2, r: 7, orbit: 10, range: 24, damage: 1000, splash: 5, cooldown: 1, plasma: 2500, worth: 10000, grace: 30, graceFirst: 5, aura: 800, hurtWin: 5, shield: 0, combo: 3, windup: 0.3, gap: 0.4, hover: 0.3, swing: 2.5, fan: 0.22, face: 0.3, wait: 0.6 }; // shield: set below (shieldCap(1))
// Second round (owner, 14 Dec 2026: "feel free to change the mechanics of how she moves and attacks to fit"): she no longer strikes
// in passing once a second. In reach she hangs in the air (`hover` of her speed), swings round to face her mark (`swing` × her turn
// rate, up to `wait` s for being within `face` rad), and after `windup` s strikes `combo` times `gap` s apart: a cut `fan` rad to one
// side, a backhand cut to the other, a thrust straight down the middle. Then she flies on. `cooldown` is still seconds a strike: the
// rest after a combo makes the whole cycle combo × cooldown (3 s). Hanging at the hull she lands far more of her strokes than she
// did flying past (measured, 48 battles: 2,327 strikes → 4,009), so `damage` went 1,800 → 1,000 a stroke: what she does to enemy ships
// in a battle is what it was (84k → 84k), which is what the owner settled (12 Dec 2026: support first).
// The red dragon (owner, 11 Dec 2026: "Next would be the liberation front. They get a red dragon from another dimension. It would
// shoot a cone of fireballs at close range and has more health and damage than the angel"). Owner's answers (AskUserQuestion): its
// gate (BT.DRAGON) 20×20 for 7,500 cr; "1.5× the angel" (66,000 hit points, ~5,400 damage a second); fireballs burn "Enemies only"
// (friendly hulls stop them unhurt, like any gun); range 80 (point defence's). Summoned like the angel (one per gate at the start, on
// its ship's side, until killed). It hunts the nearest armed enemy ship and circles `orbit` blocks off its hull; every `cooldown` s,
// when a block of that ship is within `range`, it breathes `count` fireballs spread over a cone `cone` rad either side of its aim,
// flying at `fire` blocks/s; each stops on the first ship, wreck or enemy fighter it meets and, if that's an enemy, spends `damage`
// on the blocks nearest where it hits (out to `splash`, like a cannon shell). With no ship in reach it breathes at an enemy fighter
// or horror in reach. Speed, turning, orbit and the cone are my guesses; `worth` is its value (balance data).
// Second round (owner, 14 Dec 2026: "improve the animations and looks and death of this creature you can change how it attacks to
// suit also it should probably be a bit bigger"): its body is `r` 10 across (was 7), and a breath is no longer `count` fireballs all
// in one tick from its middle. Every `cooldown` s (the whole cycle, ±15% on the rest between breaths) it swings round to face its
// mark, slowing to `hover` of its speed and turning `swing` times as fast, draws breath for `windup` s, then breathes `count`
// fireballs one every `gap` s from its jaws (`mouth` blocks ahead of its middle, the neck turning up to `neck` rad from the way it
// flies), swept from one side of the cone to the other (the other way next breath). Same damage a second: 12 × 675 / 3 s.
// It faces its mark first (owner, 14 Dec 2026: "can it turn to face a ship a bit more before it fires as the neck looks like it
// unnaturally overextends"): the first fireball waits until it points within `face` rad of the spot (up to `wait` s more; the time
// it waited comes off the rest after the breath), and the neck now turns only `neck` 0.7 rad (was 1.2).
export const DRAGON = { hp: 66000, speed: 26, turn: 2, r: 10, orbit: 35, range: 80, cooldown: 3, count: 12, cone: 0.35, fire: 90, damage: 675, splash: 4, plasma: 2500, worth: 15000, windup: 0.4, gap: 0.1, hover: 0.35, swing: 2.5, mouth: 9, neck: 0.7, face: 0.25, wait: 1.2 };
// The interdimensional witch (owner, 11 Dec 2026: "the purist unit will be a purple woman with claws sort of like a beautiful
// interdimensional witch she has less hitpoints but is fast occasionally she will stop and fire 5 quick missiles in succession same
// price as the angel but higher dps and speed"). Her mirror (BT.WITCH) is 20×20 for 5,000 cr like the angel's circle; summoned the same
// way (one per mirror at the start, on its ship's side, until killed). She hunts the nearest armed enemy ship, circles `orbit` off its
// hull and rakes it with her claws (`damage` every `cooldown` s on the blocks nearest where they land, out to `splash`, when a block is
// within `range`). Every `salvo` s (±15%), when a block of an enemy ship is within `reach`, she stops (slowing to `still` of her speed,
// facing it) and fires `count` hex missiles `gap` s apart, flying straight at `hex` blocks/s, each spending `hexDamage` on the blocks
// nearest where it hits (out to `hexSplash`); like the dragon's fireballs they stop on the first ship, wreck or enemy fighter and burn
// only enemies, and point defence can't shoot them. Numbers are mine: 30,000 hit points (the angel 44,000), speed 40 (28), about 3,125
// a second from her claws + 11,000 every 8 s from her missiles ≈ 4,500 a second (the angel 3,600). `worth` is her value (balance data).
// Second round (owner, 11 Dec 2026: "she should attack with her claws rapidly in melee range doing high damage to a single block with
// each strike"): all of `damage` on the one block a strike reaches first (no splash), from up close (`range` 16 from her middle, about
// 9 past her body, circling `orbit` 6 off the hull). Third round (owner, same day: "i don't want her to a have a ranged attack anymore
// just a quick 5 melee strike whilst standing still"): no hex missiles any more; when the hull of the ship she's after is within reach
// she stops (`still` of her speed), winds up for `windup` s, strikes `burst` times `gap` s apart, then crawls on for `rest` s (±15%)
// before the next burst. 1,800 a strike (an armour or heavy armour block each): 9,000 a burst, about 3,750 a second at most (the angel 3,600).
// hex / hexDamage / hexSplash stay only for replays and projectiles from before (nothing fires them now).
// Sixth round (owner, 13 Dec 2026: "improve her animations and looks and death animation… if you need you can change the mechanics of
// how she attacks or moves to suit your new better animations"): she no longer stops wherever she happens to be (up to 15 blocks off,
// facing the ship's middle, so her drawn arms had to stretch). During the wind-up she leaps at the nearest stretch of the hull (`leap`
// blocks/s) until her middle is `cling` off it (just outside her body, r + 1.5), holds on there for the burst (carried along with the
// ship, facing the hull, creeping in at `creep` blocks/s after blocks she tears away), then lets go along the hull. Damage, burst,
// timings, hit points and speed are unchanged. What she holds on with (owner, 13 Dec 2026: "it looks like she is breaking physics, could
// she hold on to the ship with something maybe two long bony appendages"): two bony appendages hook into hull blocks within `hook`
// of her middle, one to her left and one to her right (Battle.witchGrip; for looks only, it changes nothing in the battle).
export const WITCH = { hp: 30000, speed: 40, turn: 3, r: 6, orbit: 6, range: 16, damage: 900, splash: 0, burst: 5, gap: 0.2, windup: 0.3, rest: 1.2, still: 0.05, leap: 60, cling: 8, creep: 10, hook: 11.8, plasma: 2500, worth: 10000, hex: 110, hexDamage: 2200, hexSplash: 5 };
// Support units (owner, 12 Dec 2026: "the angel is perfect and a support unit… make the dragon one give an effect to a allied ship
// increasing its damage by 30% for the rest of the battle with the same cooldown as the angel ability and the witch ability would be
// to decrease the damage of an enemy ship by 30% same cooldown no ship can have more than one creature buff it's just not targeted if
// it already has one"). Answers (AskUserQuestion): they keep their attacks; the target is the hardest hitter (dragon: the friendly ship
// within `aura` that dealt the most damage to enemy ships over about the last `dealWin` s; witch: the enemy ship that did); "All three
// count but the angel doesn't top up a ship it will pick a new one" (a ship holds one of white shield / fury / curse; a white shield
// used up frees it again). `mult` × that ship's damage for the rest of the battle (its guns and its fighters; not the creature its
// own summoning unit brings). Every `grace` s, the first `graceFirst` s in, like the angel's white shield.
export const SUPPORT = {
  dragon: { mult: 1.3, grace: 30, graceFirst: 5, aura: 800 },
  witch: { mult: 0.7, grace: 30, graceFirst: 5, aura: 800 },
  dealWin: 10,
};
// Shield generator (owner, 15 Nov 2026). Each working 10x10 generator adds `capacity` to its ship's shield
// pool and refills it at `regen` per second, all the time. While the pool holds, every hit on the ship
// (any weapon, its own cook-offs included) drains the pool instead of the blocks; what a hit can't be
// absorbed goes through. Flak shrapnel drains it at WEAPON[BT.FLAK].shieldMult. If any block of a
// generator dies the whole unit explodes (a blast of `radius` / peak `damage` from its centre, hurting
// anyone, own ship included: less than a plasma cook-off, but enough to set off a generator close by).
export const SHIELD = { capacity: 13125, capExp: 0.65, regen: 262.5, regenExp: 0.6, restart: 0.25, radius: 20, damage: 200 };
// capacity 7,500 → 13,125 and regen 150 → 262.5 (owner, 6 Dec 2026, version 3.0: "shields + 75% both recharge and total",
// with block health ×3; a 50% bonus with ×2 came first). NB at 135 hp a generator's blast no longer sets off another one.
// restart (owner, 21 Nov 2026: "it looks a little weird with the shield continually popping on and off"): a shield
// knocked down to 0 stays off, refilling out of sight, until it has `restart` (25%) of its full pool, then comes
// back with that much.
// Shield pool and refill of a ship with n working generators (owner, 21 Nov 2026: "start with a bigger shield
// amount and recharge and each additional shield adds less"). Both grow as a power of n, so every extra
// generator still adds something but less than the one before, and neither ever stops growing:
//   pool   = capacity × n^capExp:  7,500 / 11,800 / 15,300 / 33,500 (10) / 149,900 (100) / 235,000 (200)
//   refill = regen × n^regenExp:     150 /    227 /    290 /    597 (10) /   2,377 (100) /   3,603 (200) a second
// Measured against the old rule (5,000 each in full; refill 100, then each 80% of the last, max 500/s): one
// generator on a battleship now clearly pays, and ships carrying 60-200 generators (colossus, Aegis) can be
// beaten by an equal-value fleet again instead of losing nothing. See CLAUDE.md.
export function shieldCap(n) { return n > 0 ? Math.round(SHIELD.capacity * n ** SHIELD.capExp) : 0; }
export function shieldRegen(n) { return n > 0 ? Math.round(SHIELD.regen * n ** SHIELD.regenExp) : 0; }
// A summoned creature (angel, dragon, witch horror) is torn back where it came from once this many of its 20×20 unit's 400 blocks are
// destroyed or broken off, or its ship is destroyed (owner, 11 Dec 2026: "killing the weapon blocks should also kill the creature").
// At 135 hit points a block: about 10 cannon shells, a plasma bolt or two, or a dozen laser shots once the unit is reached.
export const SUMMON_BREAK = 40;
ANGEL.shield = shieldCap(1); // an angel's white shield: the same as one shield generator's pool (owner, 11 Dec 2026)

// Weapon behaviour. Ranges/speeds in world units (blocks) and seconds.
export const WEAPON = {
  // Instant beam, never misses what it's aimed at, slow to recharge. Like a small heavy laser,
  // the beam carries a damage budget and burns through block after block until it's spent
  // (about three armour blocks, or a heavy armour block and the one behind it).
  [BT.LASER]: { kind: 'laser', range: 340, damage: 1000, cooldown: 35, fighterHit: 1 }, // owner, 13 Dec 2026 (weapon roles): one huge slow shot that weakens the enemy fleet at once, dps still poor (was 400 every 15 s); range kept at 340 ("in the last version lasers dominated the meta because cannons couldn't even get a shot off"); same damage to every block type (owner: no per-block damage) 
  // Slow shell that flies dead straight (aimed with lead at firing), small blast on impact.
  // life: owner (Nov 2026) doesn't want misses to vanish mid-battle, so a shell flies on for 30 s
  // (1,350 blocks, well past the fight) and can still hit something far behind its target.
  // Cannon (owner, 20 Nov 2026: "more like a cannon and less like a machine gun"): one big explosive
  // shell every 10 s (was 100 damage every 2 s). On impact the explosion spends `damage` on the hit
  // ship's blocks nearest the impact first (`budget`, out to `splash` blocks), so one shell kills
  // 2 heavy armour (240 hp) or 11 frame (45 hp). Same damage per second as before.
  // Owner, 25 Nov 2026: cannons miss a lot (their weakness, kept) so to make up for it every 7 s
  // (was 10) and range 360 (was 340); after test battles he chose 9 s (7 and 8 s swung it too far).
  [BT.CANNON]: { kind: 'shell', range: 360, damage: 500, cooldown: 3, speed: 45, life: 30, splash: 8, budget: true, spread: 0.05, maxLead: 8 }, // maxLead 8 = range ÷ speed (22 Dec 2026, with the true intercept in battle.js: shells at a ship flying away were led up to ~700 blocks ahead)
  // Auto gun (owner, 20 Nov 2026): a 2x2 unit spraying fast, fairly inaccurate bullets at close
  // range, 55 damage each to the block it hits, every 0.2 s out to 200 (owner, 20 Nov 2026, third
  // round; was 0.1 s and 150).
  // Bullets fly `life` s (not 30 like
  // cannon shells: at 3+ shots a second a long life would fill battles with spent bullets).
  [BT.AUTO]: { kind: 'shell', auto: true, range: 200, damage: 55, cooldown: 0.2, speed: 225, life: 10, spread: 0.07 }, // each bullet damages only the block it hits; speed 225 (owner, 24 Nov 2026: was 150; tried 300–2,000, "the sweet spot is actually between them")
  // Heavy missile: unguided, crawls across the map in a straight line, flies over friendly
  // ships, devastating blast. Has hit points, so point defence can shoot it down on the way in.
  // Blast damage falls off with distance: peak * (1 - d / splash)^2, applied to every ship
  // (and wreck) in the radius. One missile cratres a hull; a volley tears it apart.
  // All launchers on a ship fire together as a rippling volley at the same target.
  [BT.MISSILE]: { kind: 'missile', range: 700, damage: 150, cooldown: 30, speed: 44 * BATTLE_SPEED_MULT, life: 90, splash: 9, hp: 90, spread: 0.02, maxLead: 3 }, // speed 44 × BATTLE_SPEED_MULT (owner, 6 Dec 2026, with the dance: "missiles stay double" the fastest ship); owner, 6 Dec 2026: speed 44 (2x the fastest ship), hp 150 -> 90 so point defence still shoots plenty down; speed 34.5 -> 69 -> 46 (owner, 6 Dec 2026: "still seem slow make them faster", then "maybe they are to fast now": 46 is the slowest that beats Craven Cubes); 23 -> 34.5 (owner, 6 Dec 2026, 3.0: +50%); life was 45: misses fly on; speed was 20 (owner, Nov 2026: +15%, too slow); hp 100 -> 150 when point defence went to range 80, a burst every 0.8 s (Nov 2026)
  // Guided missile (owner, Nov 2026): exactly the heavy missile, but in flight it turns toward its
  // target (leading it, up to `turn` rad/s), and picks the nearest enemy within `seek` if that dies.
  [BT.GUIDED]: { kind: 'missile', guided: true, range: 700, damage: 150, cooldown: 30, speed: 44 * BATTLE_SPEED_MULT, life: 90, splash: 9, hp: 90, spread: 0.02, maxLead: 3, turn: 0.6, seek: 300 }, // seek 150 → 300 (owner, 25 Nov 2026: missiles whose target died flew on unguided)
  // Point defence: shoots the nearest enemy missile in range, otherwise any enemy ship that close.
  // Owner, Nov 2026: range 80 against everything (was 30: it must outrange fighters), 15 damage a
  // burst every 0.2 s, to ships, fighters and missiles alike (was 32 / 25 to missiles).
  [BT.PD]: { kind: 'pd', range: 80, damage: 45, missileDamage: 45, fighterDamage: 45, cooldown: 0.2 }, // owner, 6 Dec 2026 (3.0): 30 -> 45 to everything (fighter bays overused); owner, 13 Nov 2026: 25 -> 30 to everything (fighters too strong); owner, 12 Nov 2026: 15 -> 25 to everything (weapon buff). fighterDamage: owner, Nov 2026: 15 like everything else (40 was tried: too good); 40 bursts, 8 s, a fighter // damage was 6, then 24, then 32; missileDamage was 10, then 25
  // Heavy laser: a 10x10 gun that fires wherever its unit can see past the rest of the ship. The beam carries a damage budget and
  // burns through block after block (and ship after ship) until the budget is spent.
  // It holds fire if a friendly ship is the first thing in the line of fire.
  // width: the beam burns a channel this many blocks wide (odd). The owner wants 1: a thin cut
  // slices off bigger pieces of ship than a wide one that vaporises them.
  // Plasma cannon (owner, Nov 2026: was the heavy laser, an instant beam): same range, rate and
  // damage budget (5,000; was 25,000 until 11 Nov 2026, owner: a colossus defence fell in ~20 s; reload 20 → 17 s the same day, owner: a bit weak; 17 → 15 s on 12 Nov 2026, 15 → 10 s on 13 Nov 2026),  but a big glowing bolt that flies at `speed` and carves through every
  // block in its path, ship after ship, friend or foe, until the budget is spent. Aimed with lead
  // (capped at maxLead s) along the line through the most enemy ships. Kind stays 'lance' inside.
  [BT.LANCE]: { kind: 'lance', range: 650, damage: 5000, cooldown: 5, /* owner, 13 Dec 2026 (weapon roles): every 5 s (was 10) */ width: 1, speed: 60, life: 30, maxLead: 6 },
  // Fighter bay (owner, Nov 2026): every `cooldown` s, for as long as the battle goes on (any
  // range), it launches one fighter along an open line out of the ship (the same line-of-fire
  // rule as guns: a bay on the hull edge launches straight out, one deep inside needs a straight
  // empty tunnel). `range` is only where a carrier likes to stand (stances), not a launch limit.
  // Fighters aren't made of blocks: like missiles they are separate objects with their own hit
  // points. They live until killed (no cap), circle an enemy ship at `orbit` blocks off its hull
  // shooting at it, and shoot enemy fighters in reach first; never missiles. Every weapon can kill
  // them: 2 cannon shells or 5 point-defence bursts (owner). Point defence prefers them to ships
  // (after missiles); any other gun with no enemy ship to shoot turns on them.
  // damage 0: the bay itself does no damage (the fighters do).
  // Fighter rework (Nov 2026, owner's four roles: look cool; soak a little fire and do small,
  // reliable damage at the start; hunt down long-range ships late in the battle; be countered by
  // point defence): each bay launches in `waves` of fighters, `squadronGap` s apart, that fly
  // ahead of the fleet; after that one fighter every `cooldown` s. They go for the nearest enemy
  // ship at any range, so late in a battle, with the front line gone, they find the artillery
  // left behind (a "go for the ship furthest back" rule was tried and did worse: it sent fighters
  // through the whole enemy fleet). They are fast (40) and lasers mostly miss them (`fighterHit`
  // on the laser); point defence still prefers them to ships. Owner: they shine in long fights.
  // Launches in waves (owner, 13 Nov 2026: fighter-heavy fleets too strong): 3 as the battle opens,
  // then 1 every minute (`cooldown`). Was 3, then 1 every 30 s. Later entries in `waves` set the
  // size of the next waves (after them every wave is 1).
  [BT.BAY]: { kind: 'bay', range: 600, damage: 0, cooldown: 60, waves: [3], squadronGap: 0.4,
    fighter: { hp: 600, speed: 40, turn: 3, range: 60, damage: 45, cooldown: 1, orbit: 14 } }, // owner, Nov 2026 (rework): hp 600, damage 45, speed 40 (was 30)
  // Flak cannon (owner, 14 Nov 2026: big ships needed an answer to swarms of small ships; reworked 21
  // Nov 2026: "fire once every 2-3 seconds and at random space between heavy concentrations of enemy
  // ships with no primary projectile… take out large quantities of weak back line ships"). A 10x10 gun
  // with long range. Every second (`cooldown` ±20%; owner, 21 Nov 2026, was 2-3 s) a burst goes off at once, no shell, anywhere within
  // `range` it can bear on: in open space between lightly armoured enemy ships packed close together
  // (see fireFlak), within `scatter` of the spot picked. The burst does `damage` to every enemy block
  // within `radius` that it can see: the first block on each line from it, no drop-off (see flakBurst).
  // Old replays still have flak shells (shot kind 5) and shrapnel shots (kind 6).
  [BT.FLAK]: { kind: 'flak', range: 900, damage: 30, fighterDamage: 40, radius: 35, fragSpeed: 90, scatter: 4, cooldown: 1, fuse: 6, speed: 75, life: 14, maxLead: 4, spread: 0,
    vs: { [4]: 1, [2]: 1, [3]: 1 }, shieldMult: 0 }, // shieldMult 0 (owner, 13 Dec 2026: "the mass of flak projectiles is so small that shielded ships are immune to flak damage"): a shield that's up blocks flak completely and loses nothing to it; was 0.01 // owner, 6 Dec 2026 (3.0): radius 20 -> 35 (ships and fighters), shields take 1% (was 10%); damage 40 → 30 (28 Nov 2026) when bursts moved 4-16 blocks off the hull: further out a burst sees more of the hull, so the same damage per burst needed less per block; fighters keep 40. Shields take 10% (owner, 21 Nov 2026: was 30%); damage share against frame (4), armour (2), heavy armour (3); owner, 15 Nov 2026
  // Doomsday Interdimensional Rift Engine (owner, 22 Nov 2026, inspired by guided missiles that swirled in
  // circles in the Elenris Minor replay): needs no line of sight and has no range limit. It charges for
  // `charge` s, then opens a rift in an empty space in the middle of the enemy's ships; over `swirl` s
  // `count` (owner asked for 500 instead of 200, "if more missiles are used up hitting enemy ships"; at 500 ~94% were used up on ships and debris before release, so 1,000) green projectiles appear in it one after another and swirl round it, faster and faster, then
  // all are released at once and fly straight out in every direction at about `speed`. While swirling they
  // already explode on any enemy ship they fly into (owner, 22 Nov 2026); once released, on the first enemy
  // ship or wreck they meet (`damage` peak, falling off over `splash` blocks, like a
  // missile) and flying over friendly ships. Point defence can't shoot them down. Then it charges again.
  // If the engine is destroyed while its rift is open, the rift collapses. `radius`: the swirl reaches about
  // this far from its eye (each loop has a radius of 0.28-0.5 × this and passes back near the eye); `orbit`: how fast they fly round at first (blocks/s). `cooldown` is the whole cycle, for
  // figures only (designer damage/s). Numbers are first guesses: the owner wants the look first.
  [BT.RIFT]: { kind: 'rift', range: 0, stand: 900, charge: 30, swirl: 30, cooldown: 60, count: 2000, damage: 150, splash: 8, speed: 50, life: 10, radius: 120, orbit: 56 }, // stand: the range Artillery and Skirmisher keep back by for it (owner, 3 Dec 2026: it has no range, so ships with one sat back as if they had none); owner, 28 Nov 2026 ("not big enough"): swirl twice the size (radius 60 → 120, orbit speed 28 → 56 so loops turn as fast), count 1,000 → 2,000
};

// Firing arcs: every weapon can fire in any direction where its shot wouldn't pass through its
// own ship (see arcs.js). The heavy laser looks out from the centre of its 10x10 unit.

/** Thruster or mega thruster: anything that pushes the ship (and that a defence can't have). */
export const isThruster = (t) => t === BT.THRUSTER || t === BT.MEGA || t === BT.GIGA || t === BT.TERA;
/** Every thruster block, smallest first (15 Dec 2026). */
export const THRUSTERS = [BT.THRUSTER, BT.MEGA, BT.GIGA, BT.TERA];
/** Merchant-only blocks (trade, owner 7 Dec 2026): cargo holds and cloning vats. Warships and defences can't carry them. */
export const isMerchantBlock = (t) => t === BT.CARGO || t === BT.CLONE;
export const isWeapon = (t) => (t >= BT.LASER && t <= BT.FLAK) || t === BT.AUTO || t === BT.RIFT;

// Hull classes come from block count (the ship designer shows which one a design falls in).
// Ships can be absurdly big: a 350,000-block worldbreaker duel resolves in about 2 s.
export const HULL_CLASSES = [
  { id: 'corvette', name: 'Corvette', maxBlocks: 40 },
  { id: 'frigate', name: 'Frigate', maxBlocks: 85 },
  { id: 'destroyer', name: 'Destroyer', maxBlocks: 200 },
  { id: 'cruiser', name: 'Cruiser', maxBlocks: 500 },
  { id: 'battleship', name: 'Battleship', maxBlocks: 1200 },
  { id: 'titan', name: 'Titan', maxBlocks: 3000 },
  { id: 'dreadnought', name: 'Dreadnought', maxBlocks: 10000 },
  { id: 'leviathan', name: 'Leviathan', maxBlocks: 30000 },
  { id: 'colossus', name: 'Colossus', maxBlocks: 120000 },
  { id: 'worldbreaker', name: 'Worldbreaker', maxBlocks: 400000 },
];
export const MAX_BLOCKS = HULL_CLASSES[HULL_CLASSES.length - 1].maxBlocks;
// Largest grid a design may use (width along the nose axis x height). A full-size ship is about
// 3 MB of memory per copy in a battle (types + hit points per cell), so this is where it stops.
export const MAX_W = 1024, MAX_H = 640;
