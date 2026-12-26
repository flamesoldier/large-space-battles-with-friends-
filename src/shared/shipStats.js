// Ship analysis shared by the ship designer, the server and (later) shipyards and fleets:
// price, mobility, firepower, weapon arcs and design validation.
//
// Mobility mirrors Battle.refit() in src/sim/battle.js exactly, and arcs use the same
// lineOfFire() as Battle.facing(), so
// what the designer shows is what the ship does in battle. tools/test-designer.mjs checks that
// the two agree; if you change the formulas in battle.js, change them here too.

import { bayRoute } from './bayRoute.js';
import { turnTime, BT, BLOCKS, WEAPON, MULTIBLOCK, isMerchantBlock, HULL_CLASSES, MAX_BLOCKS, MAX_W, MAX_H, COOKOFF, RIFT_POP, HORROR_POD, ANGEL, DRAGON, WITCH, SUPPORT, SUMMON_BREAK, SHIELD, shieldRegen as shieldRegenOf, shieldCap, isWeapon, isThruster, outerThrust, thrustInfo, moveStats, flakBurstValue, BATTLE_SPEED_MULT } from './blocks.js';
import { lineOfFire, openDegrees } from './arcs.js';

// Escort and Brawler were taken out (owner, Nov 2026). A design saved with either loads as Front
// line (decodeDesign, the editor), so ships already in play fight as Front line too. The sim
// still knows both stances (STANCES in battle.js).
export const STANCE_INFO = {
  standoff: { label: 'Artillery', hint: 'Moves up to 60% of its longest weapon\'s range (a Doomsday Rift Engine counts as 900), then holds there, turned so its guns face the enemy. If enemies get very close it backs away slowly, still facing them. A ship whose weapons are all short-ranged (so that distance is under 250) would be standing in the thick of the fight anyway: it fights on the move like Front line.' },
  skirmish: { label: 'Skirmisher', hint: 'Keeps at 60% of its longest weapon\'s range like Artillery (a Doomsday Rift Engine counts as 900), but when enemies close in it turns and runs to open the range again (kiting). Its guns only fire while they still face the enemy, so put some guns on the back or sides.' },
  line: { label: 'Front line', hint: 'Fights on the move: picks an enemy well ahead, flies past it at about a quarter of its main gun range with its guns on it, carries on through the enemy fleet, then comes about in a wide arc and goes through again. Defences and giant hulls it fights the old way: up to 45% of its main gun range, then holding there.' },
  flank: { label: 'Flanker', hint: 'Flankers out toward the ends of your line sweep round the enemy\'s wing and fall on their back row from behind; the ones in the middle go straight through the enemy line. Then each circles the big ship it picked, close in at full speed. Point defence shreds hulls up close.' },
  raid: { label: 'Raider', hint: 'Attack runs: closes up into a column with your other close-in ships, flies right through the whole enemy formation at full speed skimming a big ship, out the far side, turns wide and comes back through.' },
  charge: { label: 'Charge', hint: 'Dives in and dogfights: it goes for enemy Charge ships, Flankers and Raiders near it first and gets on their tail; with none about it makes point-blank passes on ships deep in the enemy formation. For small, fast, cheap ships.' },
};

// Where a ship or defence starts a battle within its own side (owner, Nov 2026: more strategy).
// Picked per design in the designer, saved as `place`; 'auto' (and every design saved before this)
// starts exactly where it always did. "Top" is the top of the design as drawn in the designer, with
// the fleet facing the enemy (its nose, the right-hand side in the designer). Used by
// src/world/battleSetup.js (startSpot, layoutDefences).
export const PLACE_INFO = {
  auto: { label: 'Auto', hint: 'The game decides: spread through the fleet as usual.', defHint: 'The game decides: biggest defences in the back rows, smaller ones in front.' },
  front: { label: 'Front', hint: 'Starts at the very front of the fleet, closest to the enemy.', defHint: 'Stands in the front rows, closest to the enemy.' },
  middle: { label: 'Middle', hint: 'Starts in the middle of the fleet.', defHint: 'Stands in the middle rows.' },
  back: { label: 'Back', hint: 'Starts behind the rest of the fleet, furthest from the enemy.', defHint: 'Stands in the back rows, by the world, furthest from the enemy.' },
  top: { label: 'Top flank', hint: 'Starts out on the fleet\'s top wing (the top side as you see the ship here, nose toward the enemy).', defHint: 'Stands in its own block of rows out on the top wing (the top side as you see it here, front toward the enemy).' },
  bottom: { label: 'Bottom flank', hint: 'Starts out on the fleet\'s bottom wing (the bottom side as you see the ship here, nose toward the enemy).', defHint: 'Stands in its own block of rows out on the bottom wing (the bottom side as you see it here, front toward the enemy).' },
};
export const placeOf = (p) => (PLACE_INFO[p] ? p : 'auto');

export const hullClassFor =(blocks) => HULL_CLASSES.find((c) => blocks <= c.maxBlocks) || null;

export function countBlocks(d) {
  let n = 0;
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) n++;
  return n;
}

export function designCost(d) {
  let c = 0;
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) c += BLOCKS[d.cells[i]].cost;
  return Math.round(c); // whole credits (15 Dec 2026: gigathruster blocks cost 4000/9 each, so sums came out as 3999.9999…)
}

/**
 * A weapon's line of fire for an undamaged ship, exactly as Battle.facing() works it out:
 * { omni, buried, m0, m1, arcDeg }. m0/m1 is the open-direction mask from arcs.js.
 */
export function weaponFacing(cells, w, h, cell, group = null) {
  const out = lineOfFire(cells, null, w, h, cell, { m0: 0, m1: 0, buried: false }, group);
  return { omni: false, buried: out.buried, m0: out.m0, m1: out.m1, arcDeg: openDegrees(out.m0, out.m1) };
}

/** Connected groups of multi-block weapon cells (the sim treats each group as one gun). */
export function multiblockGroups(cells, w, h) {
  const seen = new Uint8Array(cells.length), groups = [];
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    if (!MULTIBLOCK[t] || seen[i]) continue;
    const g = [i];
    seen[i] = 1;
    for (let k = 0; k < g.length; k++) {
      const c = g[k], x = c % w;
      for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w])
        if (n >= 0 && n < cells.length && !seen[n] && cells[n] === t) { seen[n] = 1; g.push(n); }
    }
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (const c of g) { const x = c % w, y = (c / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const size = MULTIBLOCK[t].size;
    const ok = g.length === size * size && x1 - x0 + 1 === size && y1 - y0 + 1 === size;
    groups.push({ type: t, cells: g, x0, y0, x1, y1, ok });
  }
  return groups;
}

/** Cells 4-connected to the hub (the sim's break-up flood fill uses the same rule). */
export function connectedToHub(cells, w, h, hub) {
  const on = new Uint8Array(cells.length);
  if (hub < 0 || !cells[hub]) return on;
  const q = [hub];
  on[hub] = 1;
  for (let k = 0; k < q.length; k++) {
    const c = q[k], x = c % w;
    for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w])
      if (n >= 0 && n < cells.length && cells[n] && !on[n]) { on[n] = 1; q.push(n); }
  }
  return on;
}

/**
 * Everything the designer shows about a design, plus whether it can be saved.
 * `d` is a saved-format design: { name, w, h, cells, hub, stance }. Analyse the cropped design
 * (see cropDesign) because turn rate depends on the grid width.
 */
export function analyzeDesign(d) {
  const { w, h, cells } = d;
  const errors = [], warnings = [];
  let blocks = 0, cost = 0, mass = 0, thrust = 0, hp = 0, hubs = 0, thrusters = 0;
  const byType = {};
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    if (!t) continue;
    const B = BLOCKS[t];
    blocks++; cost += B.cost; mass += B.mass; hp += B.hp;
    if (isThruster(t)) thrusters++;
    if (t === BT.HUB) hubs++;
    byType[t] = (byType[t] || 0) + 1;
  }

  // Mobility, exactly as Battle.refit() computes it: only thrusters on the outside push, each the ways it is open to (3.0, 9 Dec
  // 2026: thruster placement decides how a ship moves; thrustInfo / moveStats in blocks.js). thrOut = each thruster's way-out bits.
  const thrOut = new Uint8Array(cells.length);
  const ti = thrustInfo(cells, w, h, null, thrOut);
  thrust = ti.all;
  let thrIn = 0;
  for (let i = 0; i < cells.length; i++) if (isThruster(cells[i]) && !thrOut[i]) thrIn++;
  mass = Math.max(1, mass);
  const mob = moveStats(ti, w);
  const { travel: travelSpeed, maxSpeed, turn } = mob; // maxSpeed and turn are in battle; travelSpeed is the galaxy map's

  // Weapons: single-block guns, then one gun per heavy-laser unit.
  const weapons = [];
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    if (!isWeapon(t) || MULTIBLOCK[t]) continue;
    weapons.push({ type: t, cell: i, x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5, ...weaponFacing(cells, w, h, i) });
  }
  const groups = multiblockGroups(cells, w, h);
  const gens = groups.filter((g) => g.type === BT.SHIELD); // shield generators aren't guns
  for (const g of groups) {
    if (!isWeapon(g.type)) continue; // unit thrusters (15 Dec 2026), shields, horror pods, angels' circles, dragons' gates, cargo holds and cloning vats aren't guns
    let sx = 0, sy = 0;
    for (const c of g.cells) { sx += (c % w) + 0.5; sy += ((c / w) | 0) + 0.5; }
    if (g.type === BT.RIFT) { // needs no line of sight: works from deep inside the ship
      weapons.push({ type: g.type, cell: g.cells[0], x: sx / g.cells.length, y: sy / g.cells.length, omni: true, buried: false, m0: 0, m1: 0, arcDeg: 360, group: g });
      continue;
    }
    const wf = weaponFacing(cells, w, h, g.cells[0], g.cells);
    // A fighter bay with no straight line out can still launch along a path with corners (bayRoute).
    if (g.type === BT.BAY && wf.buried) { wf.route = bayRoute(cells, null, w, h, g.cells); if (wf.route) wf.buried = false; }
    weapons.push({ type: g.type, cell: g.cells[0], x: sx / g.cells.length, y: sy / g.cells.length, ...wf, group: g });
  }

  const fire = {};
  let dps = 0, alpha = 0;
  for (const wp of weapons) {
    const W = WEAPON[wp.type], f = (fire[wp.type] ||= { count: 0, buried: 0, dps: 0, alpha: 0, range: W.range });
    f.count++;
    if (wp.buried) { f.buried++; continue; }
    const shot = W.kind === 'flak' ? flakBurstValue(W) : W.kind === 'rift' ? W.count * W.damage : W.damage; // flak: a whole burst; rift: every projectile
    f.dps += shot / W.cooldown; f.alpha += shot;
    dps += shot / W.cooldown; alpha += shot; // point defence counts too: it's a real anti-ship gun now (32 every 0.2 s)
  }
  const ranges = weapons.filter((x) => x.type !== BT.PD && x.type !== BT.RIFT && !x.buried).map((x) => WEAPON[x.type].range);

  // ---- validation
  const cls = hullClassFor(blocks);
  if (hubs === 0) errors.push('The ship needs a hub.');
  else if (hubs > 1) errors.push('A ship can only have one hub.');
  else if (cells[d.hub] !== BT.HUB) errors.push('Hub position is out of date.');
  if (blocks > MAX_BLOCKS) errors.push(`Too many blocks: ${blocks} (titan limit is ${MAX_BLOCKS}).`);
  if (w > MAX_W || h > MAX_H) errors.push(`Too big: ${w}×${h} (limit ${MAX_W}×${MAX_H}).`);
  const linked = connectedToHub(cells, w, h, hubs === 1 ? d.hub : -1);
  const loose = [];
  if (hubs === 1) for (let i = 0; i < cells.length; i++) if (cells[i] && !linked[i]) loose.push(i);
  if (loose.length) errors.push(`${loose.length} block${loose.length > 1 ? 's are' : ' is'} not connected to the hub.`);
  const badGroups = groups.filter((g) => !g.ok);
  if (badGroups.some((g) => g.type === BT.LANCE)) errors.push('Plasma cannons must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.FLAK)) errors.push('Flak cannons must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.SHIELD)) errors.push('Shield generators must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.AUTO)) errors.push('Auto guns must be whole 2×2 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.MEGA)) errors.push('Mega thrusters must be whole 2×2 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.GIGA)) errors.push('Gigathrusters must be whole 3×3 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.TERA)) errors.push('Terathrusters must be whole 4×4 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.RIFT)) errors.push('Rift engines must be whole 100×100 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.HORROR)) errors.push('Horror pods must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.ANGEL)) errors.push("Dimension Aurora Horror's summoning circles must be whole 20×20 units, not touching each other.");
  if (badGroups.some((g) => g.type === BT.DRAGON)) errors.push("Dimension Inferno Horror's summoning gates must be whole 20×20 units, not touching each other.");
  if (badGroups.some((g) => g.type === BT.WITCH)) errors.push("Dimension Umbra Horror's summoning mirrors must be whole 20×20 units, not touching each other.");
  if (badGroups.some((g) => g.type === BT.CARGO)) errors.push('Cargo holds must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.CLONE)) errors.push('Cloning vats must be whole 10×10 units, not touching each other.');
  if (badGroups.some((g) => g.type === BT.BAY)) errors.push(`Fighter bays must be whole ${MULTIBLOCK[BT.BAY].size}×${MULTIBLOCK[BT.BAY].size} units, not touching each other.`);

  const hasPod = groups.some((g) => g.type === BT.HORROR && g.ok); // a horror pod counts as a weapon (owner, 13 Dec 2026)
  const hasSummon = groups.some((g) => (g.type === BT.ANGEL || g.type === BT.DRAGON || g.type === BT.WITCH) && g.ok); // so does a summoning unit (owner, 26 Dec 2026)
  if (!weapons.some((x) => x.type !== BT.PD) && hasSummon) warnings.push(`Only horrors for weapons: the ship hangs back about ${Math.round(0.6 * WEAPON[BT.RIFT].stand)} blocks from the enemy while they fight (on Front line, Artillery or Skirmisher; Charge, Flanker and Raider still fly in).`);
  else if (!weapons.length && !hasPod) warnings.push('No weapons: the ship can only draw fire in battle. It flies in close and stays until it is destroyed.');
  else if (!weapons.length) warnings.push('Only horror pods: the ship stays in the battle until it is destroyed, but it never shoots.');
  else if (!weapons.some((x) => x.type !== BT.PD)) warnings.push(`Only point defence: it can only hit ships within ${WEAPON[BT.PD].range}.`);
  else if (!weapons.some((x) => x.type !== BT.PD && x.type !== BT.BAY)) warnings.push('Only fighter bays (and point defence): the ship fights through its fighters alone.');
  const sealed = weapons.filter((x) => x.buried && x.type === BT.BAY);
  if (sealed.length) warnings.push(`${sealed.length} fighter bay${sealed.length > 1 ? 's are' : ' is'} sealed in: fighters need a way out, so give ${sealed.length > 1 ? 'each' : 'it'} a side on the hull edge or a tunnel of empty cells to space (it can turn corners).`);
  const buried = weapons.filter((x) => x.buried && x.type !== BT.BAY);
  if (buried.length) warnings.push(`${buried.length} weapon${buried.length > 1 ? 's are' : ' is'} buried: every shot would hit your own hull, so ${buried.length > 1 ? 'they' : 'it'} can't fire until the armour around ${buried.length > 1 ? 'them' : 'it'} is shot away.`);
  const narrow = weapons.filter((x) => !x.omni && !x.buried && x.arcDeg < 45 && x.type !== BT.BAY);
  if (narrow.length) warnings.push(`${narrow.length} weapon${narrow.length > 1 ? 's have' : ' has'} a firing arc under 45°. Guns that stick out of the hull can cover more.`);
  if (thrIn) warnings.push(`${thrIn} thruster block${thrIn > 1 ? 's are' : ' is'} buried and won't push: a thruster needs a straight line out of the ship (up, down, left or right) through empty space only. Other blocks, other thrusters included, block it (a mega, giga or terathruster can push through the rest of its own unit).`);
  if (!thrust && blocks > 1) warnings.push(thrusters ? 'No working thrusters: the ship crawls on hub jets (2.5 speed).' : 'No thrusters: the ship crawls on hub jets (2.5 speed).');
  if (groups.some((g) => g.type === BT.RIFT && g.ok)) warnings.push(`EXPLOSIVE: rift engine blocks have only ${BLOCKS[BT.RIFT].hp} hp, and once ${RIFT_POP.after} of them are destroyed the whole engine detonates (${RIFT_POP.damage} damage within ${RIFT_POP.radius} blocks of its centre, your own ship included). It needs no line of sight, so bury it deep inside heavy armour.`);
  const pods = groups.filter((g) => g.type === BT.HORROR && g.ok).length;
  if (pods) warnings.push(`HORROR POD${pods > 1 ? 'S' : ''}: no attack. When ${pods > 1 ? 'a pod is' : 'the pod is'} destroyed (or the hub is) it bursts in ${HORROR_POD.count} interdimensional projectiles that hurt every ship nearby, yours included, and lets out a horror that attacks every fleet.`);
  const angels = groups.filter((g) => g.type === BT.ANGEL && g.ok).length;
  if (angels) warnings.push(`AURORA HORROR${angels > 1 ? 'S' : ''}: ${angels > 1 ? `each circle summons a Dimension Aurora Horror` : 'the circle summons a Dimension Aurora Horror'} once, when the battle starts (no attack of its own). She hangs in the air at an enemy ship and strikes three times with a sword of light, and every ${ANGEL.grace} s gives the friendly ship near her that's being hit hardest a white shield (support: a ship holds one creature's gift at a time). FRAGILE: she dies once ${SUMMON_BREAK} of its blocks are shot away, so protect it deep inside the hull.`);
  const dragons = groups.filter((g) => g.type === BT.DRAGON && g.ok).length;
  if (dragons) warnings.push(`INFERNO HORROR${dragons > 1 ? 'S' : ''}: ${dragons > 1 ? 'each gate summons a Dimension Inferno Horror' : 'the gate summons a Dimension Inferno Horror'} once, when the battle starts (no attack of its own). It sweeps streams of fireballs across enemies within ${DRAGON.range} blocks, and every ${SUPPORT.dragon.grace} s gives the friendly ship near it that hits hardest +${Math.round((SUPPORT.dragon.mult - 1) * 100)}% damage for the rest of the battle (support: a ship holds one creature's gift at a time). FRAGILE: it dies once ${SUMMON_BREAK} of its blocks are shot away, so protect it deep inside the hull.`);
  const witches = groups.filter((g) => g.type === BT.WITCH && g.ok).length;
  if (witches) warnings.push(`UMBRA HORROR${witches > 1 ? 'S' : ''}: ${witches > 1 ? 'each mirror summons a Dimension Umbra Horror' : 'the mirror summons a Dimension Umbra Horror'} once, when the battle starts (no attack of its own). She leaps onto an enemy ship's hull, holds on with two long bony appendages hooked into it (carried along with the ship) and tears at it with a quick burst of ${WITCH.burst} claw strikes, then crawls on. Every ${SUPPORT.witch.grace} s she curses the enemy ship near her that hits hardest: −${Math.round((1 - SUPPORT.witch.mult) * 100)}% damage for the rest of the battle (support: a ship holds one creature's gift at a time). FRAGILE: she dies once ${SUMMON_BREAK} of its blocks are shot away, so protect it deep inside the hull.`);
  if (groups.some((g) => g.type === BT.LANCE)) warnings.push(`FRIENDLY FIRE: plasma bolts carve through your own ships too. Plasma cannon blocks also explode when destroyed and chain-react, wrecking everything within about ${COOKOFF.radius} blocks of the gun, your own ship included. Armour it well.`);

  // Shield generators: each whole one adds to the shield pool. One that dies explodes, and that sets
  // off any other generator within reach of the blast (where it would kill a 45 hp block).
  const okGens = gens.filter((g) => g.ok);
  const shield = shieldCap(okGens.length), shieldRegen = shieldRegenOf(okGens.length);
  const kill = SHIELD.radius * (1 - Math.sqrt(BLOCKS[BT.SHIELD].hp / SHIELD.damage)); // ~10.5 blocks from the centre
  let close = 0;
  for (let a = 0; a < okGens.length; a++)
    for (let b = a + 1; b < okGens.length; b++) {
      const A = okGens[a], B = okGens[b];
      const dx = Math.max(0, Math.abs((A.x0 + A.x1) / 2 - (B.x0 + B.x1) / 2) - 4.5), dy = Math.max(0, Math.abs((A.y0 + A.y1) / 2 - (B.y0 + B.y1) / 2) - 4.5);
      if (Math.hypot(dx, dy) < kill) close++;
    }
  if (close) warnings.push(`Shield generators too close together: if one explodes it sets off the other${close > 1 ? 's' : ''} next to it. Keep them at least ${Math.ceil(kill - 4)} blocks apart.`);
  if (okGens.length && !warnings.some((x) => x.startsWith('Shield'))) warnings.push(`Shield generator blocks have only ${BLOCKS[BT.SHIELD].hp} hp, and if one dies the whole generator explodes (${SHIELD.damage} damage within ${SHIELD.radius} blocks, your own ship included). Bury them deep inside armour.`);

  return {
    shield, shieldRegen, gens, pods, angels, dragons, witches, // horror pods (8 Dec 2026)
    unitGroups: groups.filter((g) => !isWeapon(g.type)), // every unit that isn't a gun (guns carry their group in `weapons`), so the designer draws them all: never list types here (15 Dec 2026: twice new units were missed and showed as plain blocks)
    cargo: groups.filter((g) => g.type === BT.CARGO && g.ok).length, clones: groups.filter((g) => g.type === BT.CLONE && g.ok).length, // trade: whole merchant units
    blocks, cost: Math.round(cost), mass, hp, thrust, thrOut, thrIn, maxSpeed, travelSpeed, turn, turnDeg: (turn * 180) / Math.PI, quarterTurn: turnTime(turn, Math.PI / 2), move: mob, thrustBy: ti,
    hullClass: cls, byType, weapons, fire, dps, alpha,
    minRange: ranges.length ? ranges.reduce((a, b) => Math.min(a, b)) : 0, maxRange: ranges.length ? ranges.reduce((a, b) => Math.max(a, b)) : 0, // not Math.min(...): a giant ship can have more guns than a call takes arguments
    armed: weapons.length > 0 || hasPod || hasSummon, // counts as armed in battle (armedShip)
    loose, badGroups, errors, warnings, ok: errors.length === 0,
  };
}

/** Why a design can't be a merchant ship (trade, 7 Dec 2026), or null: thrusters on the outside. Cargo holds and cloning vats are optional (18 Dec 2026, owner: an armed merchant fleet with no cargo is a trap for pirates). */
export function merchantProblem(design) {
  const a = analyzeDesign(design);
  if (!a.ok) return a.errors[0];
  if (!design.cells.some(isThruster)) return 'A merchant ship needs thrusters to travel.';
  if (!outerThrust(design.cells, design.w, design.h)) return 'A merchant ship needs thrusters on the outside of its hull to travel.';
  return null;
}

/**
 * Crop an editor grid to the blocks actually placed and return a saved-format design.
 * `grid` is { w, h, cells, hub, name, stance, place } at editor size.
 */
export function cropDesign(grid) {
  const { w, h, cells } = grid;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, hub = -1;
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue;
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (cells[i] === BT.HUB && hub < 0) hub = i;
  }
  if (x1 < 0) return { name: grid.name, cls: 'corvette', w: 1, h: 1, cells: new Uint8Array(1), hub: 0, stance: grid.stance, place: placeOf(grid.place), x0: 0, y0: 0 };
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = cells[(y + y0) * w + x + x0];
  const hubC = hub < 0 ? -1 : (((hub / w) | 0) - y0) * cw + (hub % w) - x0;
  const cls = hullClassFor(countBlocks({ cells: out }));
  return { name: grid.name, cls: cls ? cls.id : 'titan', w: cw, h: ch, cells: out, hub: hubC, stance: grid.stance, place: placeOf(grid.place), x0, y0 };
}

// ---------------------------------------------------------------- save / load (JSON)
const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Design -> plain JSON object (cells as base64). Round-trips with decodeDesign. */
export function encodeDesign(d) {
  // `place` only when it isn't Auto, so designs saved before start positions encode exactly as before.
  const place = placeOf(d.place);
  return { format: 'lsb-design', version: 1, name: d.name, cls: d.cls, stance: d.stance, ...(place !== 'auto' ? { place } : {}), w: d.w, h: d.h, hub: d.hub, cells: toB64(d.cells) };
}

/** JSON object (cells as base64 or a plain array) -> design with a Uint8Array. Throws if malformed. */
export function decodeDesign(o) {
  if (!o || typeof o !== 'object') throw new Error('Not a ship design.');
  const w = o.w | 0, h = o.h | 0;
  if (w < 1 || h < 1 || w > MAX_W || h > MAX_H) throw new Error('Design size is out of range.');
  const cells = typeof o.cells === 'string' ? fromB64(o.cells) : Uint8Array.from(o.cells || []);
  if (cells.length !== w * h) throw new Error('Design cells don\'t match its size.');
  for (const t of cells) if (t && !BLOCKS[t]) throw new Error(`Unknown block type ${t}.`);
  return { name: String(o.name || 'Unnamed').slice(0, 40), cls: o.cls, stance: STANCE_INFO[o.stance] ? o.stance : 'line', place: placeOf(o.place), w, h, cells, hub: o.hub | 0 };
}
