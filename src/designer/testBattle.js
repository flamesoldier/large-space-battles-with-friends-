// Quick test battles for the ship designer: N copies of your design against an opponent fleet
// worth the same number of credits, resolved with the real battle sim.

import { makeDesign, CLASS_MIX } from '../shared/designs.js';
import { designCost } from '../shared/shipStats.js';
import { mulberry32 } from '../shared/rng.js';
import { layoutDefences, defenceReach, fleetSpots } from '../world/battleSetup.js';
import { armedShip } from '../sim/battle.js';

// How many copies to field by default, so a test is a proper fleet fight but stays quick.
export const DEFAULT_COPIES = { corvette: 30, frigate: 20, destroyer: 12, cruiser: 6, battleship: 3, titan: 1, dreadnought: 1, leviathan: 1, colossus: 1, worldbreaker: 1 };
// The enemy fleet stops growing here, so a giant design's test stays quick in the browser.
const MAX_ENEMY_SHIPS = 2500;

/**
 * Build a Battle scenario. `opponent` is null for a generated mixed fleet, or a design to
 * field as many copies of as the budget buys (at least one), or a list of those sharing the budget equally.
 * `fixed`: your copies are defences. They stand in the same staggered rows as at a real world
 * (they can't move, so scattered at random they'd sit inside each other), fronts toward the
 * enemy, and the enemy starts clear of the rows.
 * `extras`: more of your designs on your side (owner, Nov 2026: test a new design with the rest of
 * your fleet), as [{ design, count, fixed }]; `fixed` ones are defences and join the rows. The
 * enemy is worth your whole side. Your designs are designs[0] (this one) and designs[1..extras].
 * Returns { designs, ships, budget, enemyCost, enemyCount, mineDesigns, enemyGroups }.
 */
export function makeTestScenario(design, copies, opponent = null, seed = 1, fixed = false, extras = []) {
  const r = mulberry32(seed * 977 + 5);
  extras = extras.filter((x) => x.count > 0);
  const budget = designCost(design) * copies + extras.reduce((t, x) => t + designCost(x.design) * x.count, 0);
  const designs = [design, ...extras.map((x) => x.design)];
  const enemy = []; // design indexes for team 1
  let spent = 0;
  // Several enemies (owner, 19 Dec 2026: "the ability to have multiple different enemies too"): `opponent` may be
  // a list; each entry (a design, or null for a mixed fleet) gets an equal share of the budget. One entry (or a
  // plain design / null) is exactly the old single-enemy test, same random draws.
  const opps = Array.isArray(opponent) ? (opponent.length ? opponent : [null]) : [opponent];
  const share = budget / opps.length;
  const enemyGroups = []; // [{ name, from, to }]: design indexes of each enemy entry, for the result table

  for (const opp of opps) {
    const from = designs.length;
    if (opp) {
      designs.push(opp);
      const oi = designs.length - 1;
      const room = MAX_ENEMY_SHIPS - enemy.length;
      if (room <= 0) { enemyGroups.push({ name: opp.name || 'Enemy', from, to: designs.length }); continue; }
      const n = Math.min(room, Math.max(1, Math.round(share / Math.max(1, designCost(opp)))));
      for (let k = 0; k < n; k++) enemy.push(oi);
      spent += n * designCost(opp);
      enemyGroups.push({ name: opp.name || 'Enemy', from, to: designs.length });
    } else {
      // A mixed fleet in the usual class proportions, filled until its money runs out.
      const pool = CLASS_MIX.map(([cls, p], k) => {
        const d = makeDesign(cls, seed * 100 + k * 7 + 3);
        designs.push(d);
        return { index: designs.length - 1, cost: designCost(d), p };
      });
      let got = 0;
      const start = enemy.length;
      for (let guard = 0; guard < 20000 && enemy.length < MAX_ENEMY_SHIPS; guard++) {
        const fits = pool.filter((o) => got + o.cost <= share * 1.02);
        if (!fits.length) break;
        // Weight by cost too, so a big budget buys some big ships instead of a swarm of corvettes.
        const wsum = fits.reduce((s, o) => s + o.p * Math.sqrt(o.cost), 0);
        let roll = r() * wsum, pick = fits[0];
        for (const o of fits) { roll -= o.p * Math.sqrt(o.cost); if (roll <= 0) { pick = o; break; } }
        enemy.push(pick.index); got += pick.cost;
      }
      if (enemy.length === start && enemy.length < MAX_ENEMY_SHIPS) { enemy.push(pool[0].index); got = pool[0].cost; }
      spent += got;
      enemyGroups.push({ name: 'Mixed fleet', from, to: designs.length });
    }
  }

  const ships = [];
  let clear = [0, 0]; // how far the defence rows reach toward each side (behind for yours, in front for the enemy)
  const place = (team, list) => {
    const dir = team === 0 ? 1 : -1;
    // Start positions picked in the designer, spread out like a real battle (fleetSpots). Your side
    // faces right, so its top wing is −y; the enemy faces left, so theirs is +y.
    const spots = fleetSpots(list.map((di) => designs[di]), r, team === 0 ? -1 : 1);
    list.forEach((di, i) => {
      const { depth, across } = spots[i];
      ships.push({ design: di, team, x: -dir * (Math.max(220, clear[team] + 60) + depth), y: across, a: team === 0 ? 0 : Math.PI });
    });
  };
  // Your side: defences stand at the origin in rows facing right (angle 0), the enemy coming in
  // from the right; ships start behind them (or on their own, with no defences, as before).
  const rows = [], flying = [];
  for (let k = 0; k < copies; k++) (fixed ? rows : flying).push(0);
  extras.forEach((x, j) => { for (let k = 0; k < x.count; k++) (x.fixed ? rows : flying).push(j + 1); });
  if (rows.length) {
    const mine = rows.map((di) => ({ design: di, team: 0, fixed: true }));
    layoutDefences(mine, designs, [0], 2);
    clear = [defenceReach(mine, designs, Math.PI), defenceReach(mine, designs, 0)]; // your side starts behind (−x), the enemy in front
    for (const sh of mine) ships.push(sh);
  }
  place(0, flying);
  place(1, enemy);
  return { designs, ships, budget, enemyCost: spent, enemyCount: enemy.length, mineDesigns: 1 + extras.length, enemyGroups };
}

/** Summarise a finished Battle for the designer (credits lost per side, winner). */
export function summarise(battle, scen) {
  const lost = [0, 0], start = [0, 0];
  for (let k = 0; k < scen.ships.length; k++) {
    const s = scen.ships[k], e = battle.byId[k], c = designCost(scen.designs[s.design]);
    start[s.team] += c;
    // A ship that lost its hub is out of the fight (not one that only lost its guns: 26 Dec 2026, FIGHT_ON).
    if (e.dead || e.hubDead || !armedShip(e)) lost[s.team] += c;
  }
  const alive = battle.teamAlive;
  const winner = alive[0] && !alive[1] ? 0 : alive[1] && !alive[0] ? 1 : lost[1] / start[1] > lost[0] / start[0] ? 0 : lost[0] / start[0] > lost[1] / start[1] ? 1 : -1;
  return { winner, alive: [...alive], startCount: [...battle.teamStart], lost, start, seconds: battle.tick * 0.1 };
}

/**
 * Battle simulator (owner, 22 Nov 2026): any ships against any ships, several designs a side.
 * `sides` = [[{ design, count }], [{ design, count }]] (side 1 is team 0 on the left, side 2 team 1
 * on the right). Ships start spread out exactly like the test battle's flying ships (fleetSpots).
 * Returns { designs, ships, rows } where rows[team] lists the design indexes of that side's rows.
 */
export function makeVersusScenario(sides, seed = 1) {
  const r = mulberry32(seed * 977 + 5);
  const designs = [], ships = [], rows = [[], []];
  // Defences (fixed, side 2 only) stand in rows round the origin facing side 1, which comes in
  // from the left; side 2's ships start behind them and side 1 clear of them, as in a real battle.
  const lists = sides.map((list, team) => {
    const fly = [], fixed = [];
    for (const x of list) {
      if (!(x.count > 0)) continue;
      designs.push(x.design);
      const di = designs.length - 1;
      rows[team].push(di);
      for (let k = 0; k < x.count; k++) (x.fixed && team === 1 ? fixed : fly).push(di);
    }
    return { fly, fixed };
  });
  const defs = lists[1].fixed.map((di) => ({ design: di, team: 1, fixed: true }));
  let clear = [0, 0];
  if (defs.length) {
    layoutDefences(defs, designs, [Math.PI], 2);
    clear = [defenceReach(defs, designs, Math.PI), defenceReach(defs, designs, 0)];
  }
  lists.forEach(({ fly }, team) => {
    if (team === 1) for (const sh of defs) ships.push(sh);
    const dir = team === 0 ? 1 : -1;
    const spots = fleetSpots(fly.map((di) => designs[di]), r, team === 0 ? -1 : 1);
    fly.forEach((di, i) => {
      const { depth, across } = spots[i];
      ships.push({ design: di, team, x: -dir * (Math.max(220, clear[team] + 60) + depth), y: across, a: team === 0 ? 0 : Math.PI });
    });
  });
  return { designs, ships, rows };
}
