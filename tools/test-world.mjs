// Usage: node tools/test-world.mjs
// Checks the galaxy generator, routes, economy and fleet rules, and plays a short game with real
// battles resolved by the sim.
import assert from 'node:assert/strict';
import { generateGalaxy, HOME_LANES, HOME_HOPS } from '../src/world/galaxyGen.js';
import { planRoute, fleetPosition, laneMap, laneSpeed, travelSpeed } from '../src/world/routes.js';
import {
  createWorld as createWorld0, advanceTo, runWorld, buildShipyard, editShipyard, editShipyards, quoteEdit, quoteShipyard, sendFleet, previewFleet,
  colorChoices, claimPlayer, shipsAt, incomeOf, allied, YARD_MS, HOLD_MS, designOf, upgradeWorld,
  proposeAlliance, acceptAlliance, breakAlliance, proposalsFor, dueEvent, siegeAt, renameDesign, renamePlanet,
  buildDefense, setLayout, saveBlueprint, deleteBlueprint, planEvent, applyEvent, registerDesign, jobsAt, setAdmiralOrder, setAdmiralStance, admiralStance, renameAdmiral, setFlagship, setFlagshipDefault, setLevelDesign, topDesignLevel, defaultShip, grantAdmiral, admiralOf, admiralWaits, admiralShips, waitingFor, payBounties, payKillBounties, giveCredits, worthOf, fleetValue, stopFleet, setRally, rallyAll,
  checkWin, nextHop, isLocked, pinned, togetherDraw, setDesignOrders, dispatchAll, holdReason, addShips, setDestination, destinationAll, countShips, makeBot, fleetSpeed, retreatPlan, addLane, addLatePlayer, lateSpotProblem, MAX_SEATS,
  buyBuildings, renameSpecies, setSpeciesPortrait, homeChoices, mayChooseHome, chooseHome, worldIncome, warPlan, admiralNextMove,
  applyAdmiralBonuses, admiralBonus, admiralPower, BOON_SHARE,
} from '../src/world/world.js';
import { citizenRates } from '../src/world/citizens.js';
import { popOf, housingOf, playerSpecies, nativeSpecies, POP_STEP_MS } from '../src/world/citizens.js';
import { HOME_CITIZENS, DOME_CAPACITY, DOME_PRICE, VAT_PRICE, VAT_RATE, bountyRate, BOUNTY_MIN, BOUNTY_EVEN, BOUNTY_MAX, planetIncome, BUILDING_PAYBACK_HOURS, AUTO_DOME_HOURS } from '../src/shared/economy.js';
import { writeFileSync } from 'node:fs';
import { packReplay } from '../src/shared/replayFormat.js';
import { endReport, noteBattle, finalize } from '../src/world/stats.js';
import { leaderboardHTML, sortRows, LB_COLS } from '../src/galaxy/leaderboard.js';
import { AWARDS, honoursOf } from '../src/galaxy/awards.js';
import { endCardHTML } from '../src/galaxy/endCard.js';
import { readBattle, makeBattleScenario, battleOptions, shipColors, fleetSpots, battleLoad, scaleGroups, shipsIn, placeWhole } from '../src/world/battleSetup.js';
import { battleFor } from '../src/sim/fight.js';
import { ReplayModel } from '../src/viewer/model.js';
import { battleBalance } from '../src/world/balance.js';
import { mulberry32 } from '../src/shared/rng.js';
import { makeFlagship, flagshipBudget, levelFor, admiralBonusFor, BOONS, BOON_KEYS } from '../src/shared/flagship.js';
import { Battle } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeTestScenario } from '../src/designer/testBattle.js';
import { BLOCKS, BT } from '../src/shared/blocks.js';
import { designCost, encodeDesign, decodeDesign, analyzeDesign } from '../src/shared/shipStats.js';
import { STARTING_CREDITS, HOME_INCOME, SHIPYARD_CROWDING_VALUE, SHIPS_PER_BUILD, BOUNTY_SHARE, shipyardPrice, merchantYardPrice, defensePrice, EDIT_HOURS, DEFENSE_BUILD_HOURS } from '../src/shared/economy.js';
import { HOUR_MS, LOCK_HOURS, HYPERLANE_SPEEDUP, MAX_PLAYERS, PLANET_SPACING, CHOOSABLE_COLORS, NEUTRAL_COLOR, RECOLOR, recolor, PLAN_NOTICE_HOURS } from '../src/world/rules.js';

// The 1.0 tests below drive fleets by hand (sieges, captures, bounties and so on all still apply in
// 2.0), so they use a world with the fleet brain off. The 2.0 tests at the end use createAutoWorld.
// 3.0 citizens (income from citizens, species, dynamic bounty) are tested in their own section: the older tests run with
// the fixed 2.0 incomes a save from before 3.0 keeps (no world.citizens).
// 3.0 research (7 Dec 2026) has its own section at the end; every other test builds anything, as a save from before research does.
// The tests were written on 7-world-per-player maps (the default until 9 Dec 2026, now 15): keep them on those maps.
const createResearchWorld = (o) => createWorld0({ planetsPerPlayer: 7, ...o });
const noResearch = (w) => { delete w.research; return w; };
const createAutoWorld = (o) => noResearch(createResearchWorld(o));
const noCitizens = (w) => { delete w.citizens; delete w.species; delete w.popTick; for (const p of w.players) delete p.homeSet; return w; };
const createWorld = (o) => { const w = Object.assign(createAutoWorld(o), { auto: false }); delete w.admirals; return noCitizens(w); };
// 2.0 rules (the fleet brain without admirals) are still what a 2.0 save runs on: those tests use a world with no admirals.
const create2World = (o) => { const w = createAutoWorld(o); delete w.admirals; return noCitizens(w); };

let checks = 0;
const countShipsT = (o) => Object.values(o).reduce((a, n) => a + n, 0);
const ok = (c, m) => { assert.ok(c, m); checks++; };

// ---- galaxy generation, for every player count
for (let n = 2; n <= MAX_PLAYERS; n++)
  for (let seed = 1; seed <= 6; seed++) {
    const g = generateGalaxy({ players: n, seed });
    ok(g.spawns.length === n && new Set(g.spawns).size === n, `${n}p seed ${seed}: one spawn per player`);
    ok(g.planets.length >= n * 5, `${n}p: enough planets (${g.planets.length})`);
    for (const a of g.planets) for (const b of g.planets)
      if (a.id < b.id) ok(Math.hypot(a.x - b.x, a.y - b.y) >= PLANET_SPACING - 0.2, 'planets spaced out');
    // Lanes connect every world.
    const seen = new Set([0]), q = [0];
    while (q.length) { const u = q.pop(); for (const [a, b] of g.lanes) { const v = a === u ? b : b === u ? a : -1; if (v >= 0 && !seen.has(v)) { seen.add(v); q.push(v); } } }
    ok(seen.size === g.planets.length, `${n}p seed ${seed}: hyperlanes reach every world`);
    // 15 Dec 2026: even regions round a shared core. Every player has the same number of worlds in their region and
    // the same number of home lanes, and no two home worlds are nearer than HOME_HOPS hyperlanes.
    const sizes = g.spawns.map((_, k) => g.regions.filter((x) => x === k).length);
    ok(new Set(sizes).size === 1 && sizes[0] === 12 && g.regions.filter((x) => x === n).length === 3 * n, `${n}p seed ${seed}: 12 worlds a region, 3 a player in the core`);
    // Everyone has 2 lanes to each neighbour (one outside the ring of home worlds, one inside) and 2 into the core.
    const outT = g.spawns.map(() => ({}));
    for (const [a, b] of g.lanes) if (g.regions[a] !== g.regions[b]) for (const [x, y] of [[a, b], [b, a]]) if (g.regions[x] < n) outT[g.regions[x]][g.regions[y]] = (outT[g.regions[x]][g.regions[y]] || 0) + 1;
    for (let k = 0; k < n; k++) ok(outT[k][n] === 2 && (n === 2 ? outT[k][1 - k] === 2 : outT[k][(k + 1) % n] === 2 && outT[k][(k + n - 1) % n] === 2), `${n}p seed ${seed}: region ${k} has 2 lanes to each neighbour and 2 into the core`);
    const adjT = g.planets.map(() => []);
    for (const [a, b] of g.lanes) { adjT[a].push(b); adjT[b].push(a); }
    for (const id of g.spawns) {
      ok(adjT[id].length === HOME_LANES, `${n}p seed ${seed}: home world ${id} has ${HOME_LANES} lanes`);
      ok(adjT[id].every((v) => g.regions[v] === g.planets[id].home), 'home lanes stay in the region');
      const d = g.planets.map(() => Infinity), q = [id]; d[id] = 0;
      for (let i = 0; i < q.length; i++) for (const v of adjT[q[i]]) if (d[v] === Infinity) { d[v] = d[q[i]] + 1; q.push(v); }
      ok(g.spawns.every((o) => o === id || d[o] >= HOME_HOPS), `${n}p seed ${seed}: home world ${id} is ${HOME_HOPS}+ hyperlanes from every other`);
    }
    // Same seed, same map.
    ok(JSON.stringify(generateGalaxy({ players: n, seed })) === JSON.stringify(g), 'generation is deterministic');
    // Home worlds sit the same distance from the centre.
    const ds = g.spawns.map((id) => Math.hypot(g.planets[id].x, g.planets[id].y));
    ok(Math.max(...ds) - Math.min(...ds) < g.radius * 0.06, 'spawn points are fair');
  }

// ---- routes: lanes are 10× faster, and the planner never does worse than flying straight
{
  const g = generateGalaxy({ players: 4, seed: 3 });
  const [a, b] = g.lanes[0];
  const d = Math.hypot(g.planets[a].x - g.planets[b].x, g.planets[a].y - g.planets[b].y);
  const lane = planRoute(g.planets, g.lanes, a, b, 5, true), space = planRoute(g.planets, g.lanes, a, b, 5, false);
  ok(Math.abs(space.hours - d / 5) < 1e-9, 'normal space at fleet speed');
  ok(Math.abs(lane.hours - d / laneSpeed(5)) < 1e-9 && lane.legs[0].lane, 'hyperlane at lane speed');
  // 2.0: a typical destroyer is exactly 10× faster on a lane; twice the speed is only 40% faster there.
  const ref = travelSpeed(11.55); // 11 Dec 2026: map speeds are battle speeds (×1.5), so the reference destroyer is 11.55
  ok(Math.abs(laneSpeed(ref) / ref - HYPERLANE_SPEEDUP) < 1e-9, 'reference ship: lanes 10× faster');
  ok(Math.abs(laneSpeed(travelSpeed(1.5 * 7.7)) / laneSpeed(travelSpeed(7.7 * 1)) - Math.pow(1.5, Math.log2(1.4))) < 1e-9, 'lane speed still ∝ speed^0.485');
  ok(Math.abs(laneSpeed(2 * ref) / laneSpeed(ref) - 1.4) < 1e-9, 'twice as fast is 40% faster on a lane');
  ok(Math.abs(travelSpeed(2 * 11.55) / ref - 2) < 1e-9, 'normal space still at full speed');
  // The world passes a prebuilt lane Map: it must route exactly like the plain list.
  const m = laneMap(g.lanes);
  let usedLane = 0;
  for (let k = 0; k < 200; k++) {
    const x = (k * 11) % g.planets.length, y = (k * 17 + 3) % g.planets.length;
    if (x === y) continue;
    const a1 = planRoute(g.planets, g.lanes, x, y, 4, true), a2 = planRoute(g.planets, m, x, y, 4, true);
    ok(Math.abs(a1.hours - a2.hours) < 1e-9, 'lane Map and lane list route the same');
    if (a2.legs.some((l) => l.lane)) usedLane++;
  }
  ok(usedLane > 150, `most long trips use hyperlanes (${usedLane}/200)`);
  for (let k = 0; k < 200; k++) {
    const x = (k * 7) % g.planets.length, y = (k * 13 + 5) % g.planets.length;
    if (x === y) continue;
    const r1 = planRoute(g.planets, g.lanes, x, y, 4, true), r0 = planRoute(g.planets, g.lanes, x, y, 4, false);
    ok(r1.hours <= r0.hours + 1e-9, 'lanes never slower than flying straight');
    ok(r1.legs[0].from === x && r1.legs.at(-1).to === y, 'route is joined up');
    const f = { depart: 0, legs: r1.legs, to: y };
    const end = fleetPosition(g.planets, f, r1.hours * HOUR_MS + 1);
    ok(Math.hypot(end.x - g.planets[y].x, end.y - g.planets[y].y) < 1e-6, 'fleet ends at its target');
  }
}

// ---- economy
let lastBattle = null;
const resolve = (scen) => {
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed, maxTime: scen.maxTime, ...battleOptions(scen) });
  lastBattle = { b, scen };
  b.run();
  return readBattle(b, scen);
};
{
  const w = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed: 5 });
  ok(allied(w, 0, 1) && !allied(w, 0, 2) && !allied(w, 2, null), 'teams make allies');
  const home = w.players[0].home, P = w.planets[home];
  ok(P.owner === 0 && P.income === HOME_INCOME, 'player starts on their home world');
  ok(w.planets.filter((p) => p.owner === null).every((p) => p.garrison.length > 0), 'unclaimed worlds have militia');
  advanceTo(w, 2 * HOUR_MS);
  ok(Math.abs(w.players[0].credits - (STARTING_CREDITS + 2 * HOME_INCOME)) < 1e-6, 'income accrues per hour');

  const corv = { ...makeDesign('corvette', 9), name: 'Picket' }, dest = { ...makeDesign('destroyer', 4), name: 'Lance' };
  const q1 = quoteShipyard(w, home, dest);
  ok(q1.price === shipyardPrice(dest) && q1.mult === 1, 'first shipyard costs list price');
  const before = w.players[0].credits;
  const r1 = buildShipyard(w, 0, home, dest);
  ok(r1.ok, `build shipyard: ${r1.error}`);
  ok(Math.abs(w.players[0].credits - (before - q1.price)) < 1e-6, 'shipyard paid for');
  // 3.0 (owner, 7 Dec 2026): "there will be no shipyard tax": the next yard on a busy world costs its list price.
  const q2 = quoteShipyard(w, home, corv);
  ok(SHIPYARD_CROWDING_VALUE === Infinity && q2.mult === 1 && q2.price === shipyardPrice(corv) && q2.surcharge === 0, '3.0: no crowding tax on a world with a shipyard');
  const elsewhere = w.planets.find((p) => p.owner === null);
  ok(!buildShipyard(w, 0, elsewhere.id, corv).ok, 'can\'t build on a world you don\'t hold');
  ok(!buildShipyard(w, 0, w.players[1].home, corv).ok, 'or on an ally\'s');
  const broke = buildShipyard(w, 2, w.players[2].home, { ...makeDesign('titan', 2), name: 'Big' });
  ok(!broke.ok && /credits/.test(broke.error), 'can\'t buy what you can\'t afford');

  // Production (2.0): SHIPS_PER_BUILD ships every interval, also across a long gap.
  advanceTo(w, w.clock + YARD_MS * 2 + 1);
  const did = r1.yard.design;
  ok(shipsAt(P, 0)[did] === 2 * SHIPS_PER_BUILD, `shipyard built ${2 * SHIPS_PER_BUILD} ships in 2 intervals (${shipsAt(P, 0)[did]})`);

  // 3.0 Edit (owner, 7 Dec 2026, replaces selling): change a yard to any design, pay the difference if dearer,
  // nothing back if cheaper, as often as you like, 5 minutes during which it doesn't build.
  w.players[0].credits += 100000; // 3.0: cannons cost 300, so the generated corvette's yard is dearer than the starting purse
  const r2 = buildShipyard(w, 0, home, corv);
  ok(r2.ok, 'second yard');
  ok(r2.yard.next === r1.yard.next, '2.0: a new shipyard joins its world\'s build clock');
  const big = { ...makeDesign('cruiser', 6), name: 'Bigger' };
  const qUp = quoteEdit(w, r2.yard, big);
  ok(qUp.price === shipyardPrice(big) - shipyardPrice(corv) && qUp.price > 0, 'editing to a dearer design costs the difference');
  const cE = w.players[0].credits;
  const e1 = editShipyard(w, 0, home, r2.yard.id, big);
  ok(e1.ok && Math.abs(w.players[0].credits - (cE - qUp.price)) < 1e-6 && r2.yard.editAt === w.clock + EDIT_HOURS * HOUR_MS, 'an edit is paid up front and takes EDIT_HOURS');
  ok(!editShipyard(w, 0, home, r2.yard.id, corv).ok, 'one edit at a time');
  ok(!editShipyard(w, 1, home, r1.yard.id, corv).ok, 'can\'t edit another player\'s yard');
  const builtAtEdit = r2.yard.built;
  runWorld(w, r2.yard.editAt - 1, resolve);
  ok(r2.yard.built === builtAtEdit && w.designs[r2.yard.design].name === 'Picket', 'it builds nothing and keeps its old design until the edit is done');
  runWorld(w, e1.done, resolve);
  ok(w.designs[r2.yard.design].name === 'Bigger' && r2.yard.editAt === undefined && !w.jobs.length && r2.yard.next > w.clock, 'then it builds the new design on the world\'s clock');
  ok(r2.yard.next === r1.yard.next || r2.yard.next === w.clock + YARD_MS, 'joins the world\'s build moment');
  const cDown = w.players[0].credits;
  const e2 = editShipyard(w, 0, home, r2.yard.id, corv);
  ok(e2.ok && e2.price === 0 && w.players[0].credits === cDown, 'editing to a cheaper design is free and pays nothing back');
  runWorld(w, e2.done, resolve);
  ok(w.designs[r2.yard.design].name === 'Picket', 'and the yard builds it');
  ok(!editShipyard(w, 0, home, r2.yard.id, corv).ok, 'editing to the same design is refused');
  { // Edit all (14 Dec 2026): every shipyard of one design on a world, paid and logged as one (on a copy of the world)
    const w2 = structuredClone(w), P2 = w2.planets[home], from = (P2.yards[0].design = P2.yards[1].design), logs0 = w2.log.length;
    w2.players[0].credits += 100000;
    const c1 = w2.players[0].credits, ea = editShipyards(w2, 0, home, from, big);
    ok(ea.ok && ea.n === 2 && Math.abs(w2.players[0].credits - (c1 - 2 * qUp.price)) < 1e-6 && P2.yards.every((y) => y.editAt === ea.done), 'Edit all changes both Picket yards for twice one edit');
    ok(!editShipyards(w2, 0, home, from, big).ok, 'nothing left to Edit all while they change');
    runWorld(w2, ea.done, resolve);
    ok(P2.yards.every((y) => w2.designs[y.design].name === 'Bigger' && y.editAt === undefined) && !w2.jobs.length, 'then they all build the new design');
    ok(w2.log.slice(logs0).filter((e) => /shipyard/.test(e.text) && /Bigger/.test(e.text)).length === 2, 'one log line when started and one when done');
  }
  // The other yard kept building during those 5 hours: put its stack back to 10 for the fleet checks below.
  P.garrison.find((g) => g.owner === 0 && g.design === did).n = 10;

  // Renaming a design: owner only, shows everywhere, survives decoding.
  ok(!renameDesign(w, 1, did, 'Stolen').ok, 'can\'t rename someone else\'s design');
  ok(!renameDesign(w, 0, did, '   ').ok, 'empty names are refused');
  const rn = renameDesign(w, 0, did, '  Ironclad\u0007 ');
  ok(rn.ok && w.designs[did].name === 'Ironclad' && designOf(w, did).name === 'Ironclad', `rename works and is tidied (${rn.name})`);

  // Renaming a world: only the holder, tidied, no clashing names.
  const otherP = w.planets.find((Q) => Q.id !== home && Q.owner !== 0);
  ok(!renamePlanet(w, 1, home, 'Stolen').ok && !renamePlanet(w, 0, otherP.id, 'Mine Now').ok, 'can\'t rename a world you don\'t hold');
  ok(!renamePlanet(w, 0, home, ' \u0007 ').ok, 'empty world names are refused');
  ok(!renamePlanet(w, 0, home, otherP.name.toUpperCase()).ok, 'a world can\'t take another world\'s name');
  const rp = renamePlanet(w, 0, home, '  New   Haven\u0007 and a very long tail ');
  ok(rp.ok && P.name === 'New Haven and a very lon' && w.log.at(-1).text.includes('renamed the world'), `world rename works and is tidied (${rp.name})`);

  // Fleets: send destroyers to an ally's world (they join it), then attack a militia world.
  const ally = w.players[1].home;
  const f1 = sendFleet(w, 0, home, ally, { [did]: 3 });
  ok(f1.ok, `send to ally: ${f1.error}`);
  ok(shipsAt(P, 0)[did] === 7, 'ships leave the garrison');
  ok(!sendFleet(w, 0, home, ally, { [did]: 99 }).ok, 'can\'t send ships you don\'t have');
  runWorld(w, f1.fleet.arrive, resolve);
  ok(shipsAt(w.planets[ally], 0)[did] === 3 && w.planets[ally].owner === 1, 'ships station at an ally\'s world');

  // Pick the nearest militia world and throw a big stack at it.
  advanceTo(w, w.clock + YARD_MS * 40);
  const target = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - P.x, a.y - P.y) - Math.hypot(b.x - P.x, b.y - P.y))[0];
  const n = shipsAt(P, 0)[did];
  const pv = previewFleet(w, home, target.id, { [did]: n });
  ok(pv.ok && pv.hours > 0, 'route preview');
  const f2 = sendFleet(w, 0, home, target.id, { [did]: n });
  ok(f2.ok, `attack: ${f2.error}`);
  const income0 = incomeOf(w, 0);
  runWorld(w, f2.fleet.arrive + HOLD_MS + 1, resolve);
  const last = w.log.filter((e) => e.kind === 'battle').at(-1);
  ok(last && last.battle, 'a battle was fought and logged');
  console.log(`  battle: ${last.text}`);
  if (last.battle.won) {
    ok(target.owner === 0 && incomeOf(w, 0) === income0 + target.income, 'winner takes the world and its income');
    ok(target.yards.length === 0, 'no yards survive capture');
    ok(target.garrison.every((s) => s.owner === 0), 'survivors garrison the world');
  }

  // Capture destroys enemy shipyards: Cy builds a yard at home, Ann walks into an empty home world.
  const cyHome = w.planets[w.players[2].home];
  w.players[2].credits += 1e6;
  ok(buildShipyard(w, 2, cyHome.id, corv).ok, 'Cy builds');
  cyHome.garrison = []; // nobody home
  for (const y of cyHome.yards) y.next = Infinity; // and nothing coming off the line before Ann arrives
  const src = w.planets.find((p) => p.owner === 0 && shipsAt(p, 0)[did] > 0) || P;
  advanceTo(w, w.clock + YARD_MS * 4);
  const atk = sendFleet(w, 0, src.id, cyHome.id, { [did]: Math.max(1, shipsAt(src, 0)[did]) });
  ok(atk.ok, `attack Cy: ${atk.error}`);
  // Victory needs every world held by one alliance: hand Ann and Bo the rest of the galaxy first.
  for (const p of w.planets) if (p !== cyHome && p.owner === null) { p.owner = 1; p.garrison = p.garrison.filter((s) => s.owner !== null); }
  ok(w.winner === null, 'no winner while Cy still holds a world');
  runWorld(w, atk.fleet.arrive + HOLD_MS + 1, resolve);
  ok(cyHome.owner === 0 && cyHome.yards.length === 0, 'undefended enemy world taken, its shipyards destroyed');
  ok(w.players[2].eliminated, 'Cy, with nothing left, is out');
  ok(w.winner && w.winner.includes(0) && w.winner.includes(1), 'Ann and Bo (allies) win');

  // End-of-game stats (16 Nov 2026): frozen at the moment of victory, and rebuilt for old saves.
  {
    const F = w.final;
    ok(F && F.winners.includes(0) && F.standings.length === 3, 'victory freezes the final standings');
    ok(F.standings[0].winner && F.standings[2].id === 2 && F.standings[2].eliminated, 'winners first, the knocked-out player last');
    ok([0, 1].includes(F.throne) && F.standings.find((r) => r.id === F.throne).worlds === Math.max(...F.standings.filter((r) => r.winner).map((r) => r.worlds)), 'throne goes to the winner with the most worlds');
    const ann = F.standings.find((r) => r.id === 0);
    ok(ann.battles >= 1 && ann.taken >= 2 && ann.built >= 1 && ann.earned > 0, `Ann's stats add up (${JSON.stringify({ b: ann.battles, t: ann.taken, built: ann.built, e: ann.earned })})`);
    ok(F.battles >= 1 && F.biggest && F.biggest.ships > 0, 'biggest battle recorded');
    // Leaderboards (29 Nov 2026): kills come from the battles' own tally; every ship lost by Ann's enemies in a battle
    // with no third party is shared out as kills; the board ranks and sorts.
    {
      const fights = w.log.filter((e) => e.kind === 'battle' && e.battle?.players?.some((q) => q.kills !== undefined));
      const killsSum = fights.reduce((t, e) => t + e.battle.players.reduce((a, q) => a + (q.kills || 0), 0), 0);
      const deaths = fights.reduce((t, e) => t + e.battle.players.reduce((a, q) => a + (q.ships - q.survived), 0), 0);
      ok(fights.length >= 1 && ann.kills > 0 && Math.abs(killsSum - deaths) <= 1 + 0.02 * deaths, `kills add up to ships lost (${killsSum} kills, ${deaths} lost, Ann ${ann.kills})`);
      const R = endReport(w);
      const html = leaderboardHTML(R, 0, { key: 'kills', dir: -1 });
      ok(html.includes('Leaderboard') || html.includes('lb-table'), 'leaderboard renders');
      const byKills = sortRows(R.standings, 'kills', -1), up = sortRows(R.standings, 'kills', 1);
      ok(byKills.every((r, i) => i === 0 || byKills[i - 1].kills >= r.kills) && up.every((r, i) => i === 0 || up[i - 1].kills <= r.kills), 'sorting by kills works both ways');
      const inf = [{ rank: 1, killedValue: 5, lostValue: 0 }, { rank: 2, killedValue: 9, lostValue: 0 }, { rank: 3, killedValue: 1, lostValue: 4 }];
      ok(sortRows(inf, 'ratio', -1).map((r) => r.rank).join() === '1,2,3', 'K/D sorts with nothing lost as best, ties keep the standings order');
      ok(R.standings.every((r) => Number.isFinite(r.yards) && Number.isFinite(r.kills)), 'every row has shipyards and kills');
      // Honours (15 Dec 2026): version 3's counts, one list for both screens, and no way to see who hires pirates.
      const S0 = w.stats.p[0], hon = honoursOf(R.standings), keys = new Set(LB_COLS.map((c) => c.k));
      ok(S0.best?.value > 0 && fights.some((e) => e.battle.players.some((q) => q.id === 0 && q.destroyed === S0.best.value)), `the hardest blow is one battle's (${JSON.stringify(S0.best)})`);
      ok(AWARDS.every((a) => a.finalOnly || keys.has(a.k)), 'every honour has a leaderboard column to sort by');
      ok(hon.some((h) => h.a.k === 'best') && hon.every((h) => !/undefined|NaN/.test(h.a.c(h.r))), 'honours show real values');
      ok(hon.filter((h) => keys.has(h.a.k)).every((h) => sortRows(R.standings, h.a.k, -1)[0].id === h.r.id), 'a card names the player its column ranks first');
      const card = endCardHTML(R, 0), tied = endCardHTML(R, 2);
      ok(card.includes('Your honours') && card.includes('Devastator') && !/undefined|NaN/.test(card + tied), 'the end card shows the honours');
      const pir = { ...R, standings: R.standings.map((r) => ({ ...r, hired: r.id === 2 ? 9000 : 0 })) }; // who hired pirates: the final card only
      ok(endCardHTML(pir, 0).includes('Pirate king') && !leaderboardHTML(pir, 0).includes('Pirate king'), 'the final card unmasks the Pirate king, the leaderboards never do');
      const lw = { ...w, winner: null, final: null, money: { since: 0, p: { 2: { start: 0, in: {}, out: { pirates: 9000 } } } } };
      ok(endReport(lw).standings.every((r) => r.hired === undefined) && !endCardHTML(endReport(lw), 2).includes('Pirate king'), 'nothing about hiring pirates before the galaxy is won');
      ok(finalize({ ...lw, winner: [0, 1] }).standings.find((r) => r.id === 2).hired === 9000, 'the final standings know who hired them');
      const bare = { ...R, standings: R.standings.map(({ best, upset, held, admiral, citizens, species, trade, tolls, pirates, summons, pods, rifts, armed, purged, ...r }) => r) };
      ok(!/undefined|NaN/.test(endCardHTML(bare, 0) + leaderboardHTML(bare, 0)), 'a galaxy won before the new honours still shows its card');
      const fake = { stats: { p: {}, battles: 0, destroyed: 0 }, players: [{ id: 0 }, { id: 1 }], planets: [], relations: {} };
      const per = (id, side) => ({ id, side, ships: 2, survived: 1, value: 10, lost: 5, destroyed: 5, kills: 1 });
      const bt = { players: [per(0, 0), per(1, 1)], attackers: [0], defenders: [1], defender: 1, won: false, winner: null, value: [30, 10], camps: 2, seconds: 1 };
      noteBattle(fake, bt, 'X', 0);
      ok(fake.stats.p[1].held === 1 && fake.stats.p[1].upset.odds === 3 && !fake.stats.p[0].upset && fake.stats.p[1].wins === 1, 'an attack beaten off against 3 to 1 counts for the defender only');
      noteBattle(fake, { ...bt, horrors: { spawned: 4, left: 2, won: true } }, 'X', 0);
      ok(fake.stats.p[1].wins === 1 && fake.stats.p[1].held === 1 && fake.stats.horrors === 4, 'nobody wins a battle the horrors won');
      const tags = (html.split('<tbody>')[1].match(/<tr class=/g) || []).length;
      ok(tags === R.standings.length, `one table row per player (${tags})`);
    }
    const frozen = JSON.stringify(F);
    advanceTo(w, w.clock + HOUR_MS);
    ok(JSON.stringify(w.final) === frozen && w.stats.p[0].earned > ann.income_earned, 'play carries on after victory; the card stays as it was');
    const pre = JSON.parse(JSON.stringify(w)); // a save from just before the new honours: its counts come from the log
    delete pre.stats.feats; delete pre.stats.horrors; for (const x of Object.values(pre.stats.p)) { delete x.best; delete x.held; delete x.upset; }
    upgradeWorld(pre); upgradeWorld(pre);
    ok(JSON.stringify(pre.stats.p[0].best) === JSON.stringify(w.stats.p[0].best) && (pre.stats.p[0].held || 0) === (w.stats.p[0].held || 0) && pre.stats.p[0].battles === w.stats.p[0].battles, 'an older save fills the new battle honours from its log, once');
    const old = JSON.parse(JSON.stringify(w));
    delete old.stats; delete old.final;
    upgradeWorld(old);
    const o = old.final.standings.find((r) => r.id === 0);
    ok(old.stats.backfilled && o.battles === w.stats.p[0].battles && o.taken === w.stats.p[0].taken, 'an old save rebuilds battles and captures from the log');
    ok(Math.abs(o.income_earned - w.stats.p[0].earned) / w.stats.p[0].earned < 0.02, `income rebuilt from who held each world (${o.income_earned} vs ${Math.round(w.stats.p[0].earned)})`);
  }

  // The world survives a JSON round trip and keeps working.
  const w2 = JSON.parse(JSON.stringify(w));
  advanceTo(w2, w2.clock + HOUR_MS);
  ok(designOf(w2, did).w === dest.w, 'designs decode after a reload');
}

// ---- a beaten attack: survivors fall back, the defenders keep the world
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 8 });
  const home = w.players[0].home;
  w.players[0].credits = 1e7;
  const r = buildShipyard(w, 0, home, { ...makeDesign('frigate', 5), name: 'Scout' });
  advanceTo(w, w.clock + YARD_MS * 2 + 1);
  const P = w.planets[home];
  const target = w.planets.filter((p) => p.owner === null).sort((a, b) => b.garrison.reduce((s, g) => s + g.n, 0) - a.garrison.reduce((s, g) => s + g.n, 0))[0];
  const militia = target.garrison.reduce((s, g) => s + g.n, 0);
  const f = sendFleet(w, 0, home, target.id, { [r.yard.design]: 1 });
  ok(f.ok, 'lone scout sent');
  runWorld(w, f.fleet.arrive + HOLD_MS + 1, resolve);
  const e = w.log.filter((x) => x.kind === 'battle').at(-1);
  console.log(`  battle: ${e.text}`);
  ok(!e.battle.won && target.owner === null, '1 frigate does not beat the militia');
  ok(target.garrison.reduce((s, g) => s + g.n, 0) <= militia, 'defender losses are applied');
  const back = w.fleets.find((x) => x.retreat);
  if (back) { runWorld(w, back.arrive, resolve); ok(shipsAt(P, 0)[r.yard.design] >= 1, 'survivors make it home'); }
}

// ---- fleets stop at every world on their way: defenders there can block or ambush them
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 11, planetsPerPlayer: 8 });
  const home = w.players[0].home, P = w.planets[home];
  w.players[0].credits = 1e8;
  const yard = buildShipyard(w, 0, home, { ...makeDesign('cruiser', 5), name: 'Line' });
  advanceTo(w, w.clock + YARD_MS * 60 + 1);
  const did = yard.yard.design, ships = { [did]: 10 };
  // Avoiding hostile worlds: the planner never routes through one.
  let detours = 0, tried = 0;
  for (const T of w.planets) {
    if (T.id === home) continue;
    const safe = previewFleet(w, home, T.id, ships, { owner: 0, avoid: true });
    const fast = previewFleet(w, home, T.id, ships, { owner: 0, avoid: false });
    ok(safe.ok && safe.stops.length === 0, 'avoiding: no hostile stops');
    ok(safe.hours >= fast.hours - 1e-9, 'avoiding can only take longer');
    tried++; if (fast.stops.length) detours++;
  }
  ok(detours > 0, `some fast routes run through hostile worlds (${detours}/${tried})`);
  // Send a fleet the fast way through militia worlds: it must fight at the first one.
  const T = w.planets.filter((p) => p.id !== home).map((p) => ({ p, pv: previewFleet(w, home, p.id, ships, { owner: 0, avoid: false }) }))
    .filter((x) => x.pv.stops.length).sort((a, b) => a.pv.hours - b.pv.hours)[0];
  const firstStop = T.pv.stops[0];
  const f = sendFleet(w, 0, home, T.p.id, ships, { avoid: false });
  ok(f.ok && f.fleet.legs.length > 1 && f.fleet.next < f.fleet.arrive, 'fleet has stops on the way');
  // Each stop with a fight adds a 30-minute hold, so run until the fleet is done.
  for (let k = 0; k < 40 && w.fleets.some((x) => x.id === f.fleet.id); k++) runWorld(w, w.clock + HOLD_MS, resolve);
  const fights = w.log.filter((e) => e.battle?.passing);
  ok(fights.length >= 1 && fights[0].planet === firstStop, 'stopped and fought at the first hostile world on its route');
  ok(fights[0].t - f.fleet.depart >= HOLD_MS, 'the battle waited 30 minutes after the fleet arrived');
  if (fights[0].battle.won) ok(w.planets[firstStop].owner === 0, 'winning at a world on the way takes it');
  console.log(`  ${fights[0].text}`);
  // Older saves (fleets without stops) still load and fly straight on.
  const old = JSON.parse(JSON.stringify(w));
  old.fleets.push({ id: 9999, owner: 0, ships: { [did]: 1 }, from: home, to: T.p.id, legs: T.pv.legs.map(({ from, to, lane, hours }) => ({ from, to, lane, hours })), speed: T.pv.speed, depart: old.clock, arrive: old.clock + Math.round(T.pv.hours * HOUR_MS) });
  upgradeWorld(old);
  const of = old.fleets.find((x) => x.id === 9999);
  ok(of.leg === of.legs.length - 1 && of.next === of.arrive, 'old fleets fly straight to their target');
}

// ---- calling off a multi-world trip (owner, 11 Nov 2026): the fleet still reaches its next stop, then stops there
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 11, planetsPerPlayer: 8 });
  const home = w.players[0].home;
  w.players[0].credits = 1e8;
  const yard = buildShipyard(w, 0, home, { ...makeDesign('cruiser', 5), name: 'Line' });
  advanceTo(w, w.clock + YARD_MS * 10 + 1);
  const did = yard.yard.design;
  // Give A every world but B's home, emptied of militia, so the trip just flies through.
  for (const P of w.planets) if (P.owner === null) { P.owner = 0; P.garrison = []; }
  const far = w.planets.filter((p) => p.owner === 0 && p.id !== home)
    .map((p) => ({ p, pv: previewFleet(w, home, p.id, { [did]: 2 }, { owner: 0 }) }))
    .sort((a, b) => b.pv.legs.length - a.pv.legs.length)[0];
  ok(far.pv.legs.length >= 3, `a trip through several worlds (${far.pv.legs.length} legs)`);
  const r = sendFleet(w, 0, home, far.p.id, { [did]: 2 }), f = r.fleet;
  const firstStop = f.legs[0].to, firstAt = f.legs[0].at;
  ok(!stopFleet(w, 1, f.id).ok, 'only the owner can call off a trip');
  const s = stopFleet(w, 0, f.id);
  ok(s.ok && s.stop === firstStop && f.to === firstStop && f.legs.length === 1 && f.arrive === firstAt, 'called off: it now ends at its next stop, on time');
  ok(!stopFleet(w, 0, f.id).ok, 'nothing left to call off on the last leg');
  const before = shipsAt(w.planets[firstStop], 0)[did] || 0;
  runWorld(w, firstAt + 1, null);
  ok(!w.fleets.includes(f) && (shipsAt(w.planets[firstStop], 0)[did] || 0) === before + 2, 'it arrives at that stop and joins the garrison');
  ok(w.log.some((e) => /called off/.test(e.text)), 'logged');
  // Mid-route: a fleet already past its first stop stops at the one it is flying to now.
  const r2 = sendFleet(w, 0, home, far.p.id, { [did]: 2 }), g = r2.fleet;
  runWorld(w, g.legs[0].at + 1, null);
  ok(g.leg === 1, 'flew past its first stop');
  const s2 = stopFleet(w, 0, g.id);
  ok(s2.ok && s2.stop === g.legs[1].to && g.legs.length === 2, 'stops at the world it is flying to now');
  // Retreating fleets can't be stopped.
  g.retreat = true; ok(!stopFleet(w, 0, g.id).ok, 'retreating fleets keep going'); g.retreat = false;
}

// ---- rally points (owner, 12 Nov 2026): new ships from a world's shipyards fly on to a friendly world
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 12, planetsPerPlayer: 8 });
  const home = w.players[0].home, bHome = w.players[1].home;
  w.players[0].credits = 1e8;
  const yard = buildShipyard(w, 0, home, { ...makeDesign('cruiser', 5), name: 'Line' });
  const did = yard.yard.design;
  for (const P of w.planets) if (P.owner === null) { P.owner = 0; P.garrison = []; }
  const mineOthers = w.planets.filter((p) => p.owner === 0 && p.id !== home);
  const T = mineOthers[0], T2 = mineOthers[1];
  ok(!setRally(w, 1, home, T.id).ok, 'only the owner sets a world\'s rally point');
  ok(!setRally(w, 0, home, home).ok, 'not to the world itself');
  ok(!setRally(w, 0, home, bHome).ok, 'not to an enemy world');
  ok(setRally(w, 0, T.id, T2.id).ok && T.rally?.to === T2.id, 'any world of yours can have one, shipyard or not');
  setRally(w, 0, T.id, null);
  ok(setRally(w, 0, home, T.id).ok && w.planets[home].rally.to === T.id, 'rally point set');
  const before = shipsAt(w.planets[home], 0)[did] || 0, fleets0 = w.fleets.length;
  runWorld(w, yard.yard.next + 1, null);
  const rf = w.fleets.filter((f) => f.rally);
  ok(rf.length === 1 && rf[0].ships[did] === SHIPS_PER_BUILD && rf[0].to === T.id && rf[0].from === home, 'the new ship leaves at once for the rally point');
  ok((shipsAt(w.planets[home], 0)[did] || 0) === before, 'ships already at the world stay');
  ok(rf[0].legs.every((l) => l.to === T.id || allied(w, w.planets[l.to].owner, 0)), 'the route only passes friendly worlds');
  const atT = shipsAt(T, 0)[did] || 0;
  runWorld(w, rf[0].arrive + 1, null);
  ok((shipsAt(T, 0)[did] || 0) >= atT + 1, 'it arrives and joins the garrison there');
  // A few build cycles at once (a long jump): one fleet with all of them.
  const n0 = w.fleets.filter((f) => f.rally).length, b0 = yard.yard.built;
  advanceTo(w, w.clock + YARD_MS * 3);
  const jump = w.fleets.filter((f) => f.rally).slice(n0);
  ok(jump.length === 1 && jump[0].ships[did] === yard.yard.built - b0, 'several ships built at once leave together');
  // Rally all my shipyard worlds here / stop.
  const y2 = buildShipyard(w, 0, T2.id, { ...makeDesign('destroyer', 6), name: 'Escort' });
  const ra = rallyAll(w, 0, mineOthers[2].id, true);
  ok(ra.ok && ra.n === 2 && w.planets[home].rally.to === mineOthers[2].id && T2.rally.to === mineOthers[2].id && !T.rally, 'rally all: every world with a shipyard points here');
  const rn = rallyAll(w, 0, mineOthers[2].id, false);
  ok(rn.n === 2 && !w.planets[home].rally && !T2.rally, 'stop rallying here clears them');
  ok(!rallyAll(w, 0, bHome, true).ok, 'rally all to an enemy world is refused');
  // Under attack: new ships stay home to defend.
  setRally(w, 0, home, T.id);
  w.sieges.push({ id: 999999, planet: home, startsAt: w.clock + YARD_MS * 10, leader: 1 });
  const k0 = w.fleets.filter((f) => f.rally).length;
  advanceTo(w, yard.yard.next + 1);
  ok(w.fleets.filter((f) => f.rally).length === k0, 'while its world is under siege, new ships stay to defend it');
  w.sieges = w.sieges.filter((sg) => sg.id !== 999999);
  // The rally point stops being friendly: cancelled at the next build, ships stay.
  T.owner = 1;
  const stay = shipsAt(w.planets[home], 0)[did] || 0;
  advanceTo(w, yard.yard.next + 1);
  ok(!w.planets[home].rally && (shipsAt(w.planets[home], 0)[did] || 0) === stay + SHIPS_PER_BUILD, 'a rally point that fell to an enemy is cancelled and the ship stays');
  ok(w.log.some((e) => /rally point at .* is cancelled/.test(e.text)), 'and that is logged');
  // An ally's world is fine.
  w.relations['0|1'] = 'ally';
  ok(setRally(w, 0, home, T.id).ok, 'an ally\'s world can be a rally point');
  // The page's own clock (online) never launches rally fleets.
  const k1 = w.fleets.length;
  advanceTo(w, yard.yard.next + 1, { rally: false });
  ok(w.fleets.length === k1, 'advanceTo(..., { rally: false }) leaves new ships home');
}

// ---- allies: guests defend, allies attack together, reinforcements join during the hold
{
  const w = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed: 21 });
  const [ann, bo, cy] = w.players;
  const dd = { ...makeDesign('destroyer', 8), name: 'Wall' };
  const ids = [ann, bo, cy].map((p) => { p.credits = 1e8; return buildShipyard(w, p.id, p.home, { ...dd, name: `Wall ${p.name}` }).yard.design; });
  for (const P of w.planets) for (const y of P.yards) y.next = Infinity; // ship counts set by hand below
  const boHome = w.planets[bo.home], cyHome = w.planets[cy.home];
  // A staging world next to each target, so fleets land within minutes of each other.
  const near = (T) => w.planets.filter((p) => p.id !== T.id && p.home < 0).sort((p, q) => Math.hypot(p.x - T.x, p.y - T.y) - Math.hypot(q.x - T.x, q.y - T.y))[0];
  const straight = { lanes: false, avoid: true };

  // 1. Ann stations ships at her ally Bo's world. Cy attacks; Bo rushes reinforcements in during the hold.
  boHome.garrison = [{ owner: bo.id, design: ids[1], n: 4 }, { owner: ann.id, design: ids[0], n: 10 }];
  const stage = near(boHome);
  stage.owner = cy.id; stage.garrison = [{ owner: cy.id, design: ids[2], n: 16 }];
  const relief = near(stage) === boHome ? w.planets.find((p) => p.home < 0 && p.id !== stage.id) : near(stage);
  const atk = sendFleet(w, cy.id, stage.id, bo.home, { [ids[2]]: 16 }, straight);
  ok(atk.ok, 'Cy attacks Bo');
  runWorld(w, atk.fleet.arrive, resolve);
  ok(w.sieges.length === 1 && w.sieges[0].planet === bo.home, 'arriving starts a siege, not a battle');
  ok(!w.log.some((e) => e.battle && e.planet === bo.home), 'no battle yet');
  const siege = w.sieges[0];
  // Bo's reinforcements, launched so they land 10 minutes before the battle.
  relief.owner = bo.id; relief.garrison = [{ owner: bo.id, design: ids[1], n: 6 }];
  const rp = previewFleet(w, relief.id, bo.home, { [ids[1]]: 6 }, { owner: bo.id, ...straight });
  const launchAt = siege.startsAt - 10 * 60000 - Math.round(rp.hours * HOUR_MS);
  if (launchAt < w.clock) w.clock = launchAt; // (rewinding is only safe in a test: nothing else is due)
  else runWorld(w, launchAt, resolve);
  const rf = sendFleet(w, bo.id, relief.id, bo.home, { [ids[1]]: 6 }, straight);
  ok(rf.ok && rf.fleet.arrive < siege.startsAt, 'Bo\'s reinforcements will land inside the hold');
  runWorld(w, siege.startsAt + 1, resolve);
  const b1 = w.log.filter((e) => e.battle && e.planet === bo.home).at(-1);
  ok(b1, 'the battle happens after the hold');
  ok(b1.t - atk.fleet.arrive === HOLD_MS, 'it starts exactly 30 minutes after the attackers arrived');
  ok(b1.battle.defenders.includes(ann.id) && b1.battle.defenders.includes(bo.id), 'Ann\'s stationed ships fought beside Bo');
  ok(b1.battle.ships[1] === 4 + 10 + 6, `the reinforcements were in the battle (${b1.battle.ships[1]} defenders: 4 + 10 guests + 6 arrived)`);
  ok((shipsAt(boHome, ann.id)[ids[0]] || 0) <= 10, 'Ann\'s losses come off her stationed ships');
  console.log(`  ally defence: ${b1.text}`);

  // 2. Ann and Bo attack Cy together: Bo's fleet lands during Ann's hold and joins her siege.
  cyHome.garrison = [{ owner: cy.id, design: ids[2], n: 8 }];
  const st2 = near(cyHome);
  st2.owner = ann.id; st2.garrison = [{ owner: ann.id, design: ids[0], n: 8 }, { owner: bo.id, design: ids[1], n: 8 }];
  const a2 = sendFleet(w, ann.id, st2.id, cy.home, { [ids[0]]: 8 }, straight);
  runWorld(w, w.clock + 10 * 60000, resolve);
  const b2 = sendFleet(w, bo.id, st2.id, cy.home, { [ids[1]]: 8 }, straight);
  ok(a2.ok && b2.ok, 'Ann attacks, Bo follows ten minutes later');
  runWorld(w, b2.fleet.arrive, resolve);
  const sg = w.sieges.find((s) => s.planet === cy.home);
  ok(sg && sg.leader === ann.id && sg.fleets.length === 2, 'Bo\'s fleet joined Ann\'s siege instead of starting its own');
  runWorld(w, sg.startsAt + 1, resolve);
  const b3 = w.log.filter((e) => e.battle && e.planet === cy.home).at(-1);
  ok(b3.battle.attackers.includes(ann.id) && b3.battle.attackers.includes(bo.id) && b3.battle.ships[0] === 16, 'Ann and Bo fought on the same side');
  if (b3.battle.won) ok(allied(w, cyHome.owner, ann.id) && cyHome.garrison.every((s) => s.owner === ann.id || s.owner === bo.id), 'the allies hold the world together');
  console.log(`  joint attack: ${b3.text}`);
}

// ---- owner's rules: an ally of both sides sits out; the world goes to whoever started the siege
{
  // A and C are allies; B is allied with both A and C. Cy... here: A attacks D, B is D's ally too.
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], seed: 33 });
  const [A, B, C, D] = w.players.map((p) => p.id);
  for (const [x, y] of [[A, C], [B, A], [B, D]]) { proposeAlliance(w, x, y); acceptAlliance(w, y, x); }
  ok(allied(w, A, C) && allied(w, B, A) && allied(w, B, D) && !allied(w, A, D) && !allied(w, C, D), 'A+C, B+A, B+D; A and D enemies');
  const dd = { ...makeDesign('destroyer', 8), name: 'Wall' };
  const ids = w.players.map((p) => { p.credits = 1e8; return buildShipyard(w, p.id, p.home, { ...dd, name: `Wall ${p.name}` }).yard.design; });
  for (const P of w.planets) for (const y of P.yards) y.next = Infinity;
  const T = w.planets[w.players[D].home];
  const stage = w.planets.filter((p) => p.home < 0).sort((p, q) => Math.hypot(p.x - T.x, p.y - T.y) - Math.hypot(q.x - T.x, q.y - T.y))[0];
  // D's world: D's own ships plus B's guests (B is D's ally... and A's).
  T.garrison = [{ owner: D, design: ids[D], n: 6 }, { owner: B, design: ids[B], n: 5 }];
  // A leads with a single destroyer; ally C brings the real fleet ten minutes later; B also sends ships.
  stage.owner = A; stage.garrison = [{ owner: A, design: ids[A], n: 1 }, { owner: C, design: ids[C], n: 20 }, { owner: B, design: ids[B], n: 3 }];
  const straight = { lanes: false };
  const fa = sendFleet(w, A, stage.id, T.id, { [ids[A]]: 1 }, straight);
  runWorld(w, w.clock + 10 * 60000, resolve);
  const fc = sendFleet(w, C, stage.id, T.id, { [ids[C]]: 20 }, straight);
  const fb = sendFleet(w, B, stage.id, T.id, { [ids[B]]: 3 }, straight);
  ok(fa.ok && fc.ok && fb.ok, 'A, C and B send fleets');
  runWorld(w, fc.fleet.arrive, resolve);
  const sg = w.sieges.find((x) => x.planet === T.id);
  ok(sg.leader === A && sg.fleets.length === 2, 'A leads the siege; C joins it');
  ok(shipsAt(T, B)[ids[B]] === 5 + 3, 'B, allied with D, lands as a guest at D\'s world instead of attacking');
  runWorld(w, sg.startsAt + 1, resolve);
  const bt = w.log.filter((e) => e.battle && e.planet === T.id).at(-1);
  // Free-for-all (Nov 2026): B is allied with A and D but at war with C, so B fights C (only C),
  // on the owner's side of the summary.
  ok(bt.battle.defenders.includes(B) && !bt.battle.attackers.includes(B), 'B (at war with C) fought, on D\'s side');
  ok(bt.battle.ships[1] === 6 + 8, `D's 6 and B's 8 ships were on the world's side (${bt.battle.ships[1]})`);
  ok(bt.battle.players.length === 4, 'four sides: A, C, B and D');
  if (bt.battle.won) {
    const aLived = bt.battle.players.find((q) => q.id === A).survived > 0;
    ok(T.owner === (aLived ? A : C), `the world goes to A if A's ship survived, else C (owner ${T.owner})`);
  }
  console.log(`  ${bt.text}`);
}

// ---- a neutral guest (allied with the defender and an attacker, not the leader) leaves unharmed when the world falls
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], seed: 34 });
  const [A, B, C, D] = w.players.map((p) => p.id);
  for (const [x, y] of [[A, C], [B, C], [B, D]]) { proposeAlliance(w, x, y); acceptAlliance(w, y, x); }
  ok(!allied(w, A, B) && allied(w, B, C) && allied(w, B, D), 'B is allied with C (attacker) and D (defender), not A (leader)');
  const dd = { ...makeDesign('destroyer', 8), name: 'Wall' };
  const ids = w.players.map((p) => { p.credits = 1e8; return buildShipyard(w, p.id, p.home, { ...dd, name: `Wall ${p.name}` }).yard.design; });
  for (const P of w.planets) for (const y of P.yards) y.next = Infinity;
  const T = w.planets[w.players[D].home];
  T.garrison = [{ owner: D, design: ids[D], n: 3 }, { owner: B, design: ids[B], n: 4 }];
  const stage = w.planets.filter((p) => p.home < 0).sort((p, q) => Math.hypot(p.x - T.x, p.y - T.y) - Math.hypot(q.x - T.x, q.y - T.y))[0];
  stage.owner = A; stage.garrison = [{ owner: A, design: ids[A], n: 4 }, { owner: C, design: ids[C], n: 20 }];
  const fa = sendFleet(w, A, stage.id, T.id, { [ids[A]]: 4 }, { lanes: false });
  const fc = sendFleet(w, C, stage.id, T.id, { [ids[C]]: 20 }, { lanes: false });
  ok(fa.ok && fc.ok, 'A attacks with C');
  runWorld(w, fc.fleet.arrive + HOLD_MS + 1, resolve);
  const bt = w.log.filter((e) => e.battle && e.planet === T.id).at(-1);
  // Free-for-all: B is at war with A, so B's guests fight A (and only A), on D's side.
  ok(bt.battle.ships[1] === 3 + 4 && bt.battle.defenders.includes(B), 'B\'s guests fought A, on D\'s side');
  if (bt.battle.won) {
    const aLived = bt.battle.players.find((q) => q.id === A).survived > 0;
    ok(T.owner === (aLived ? A : C), 'A takes the world if A survived, else C');
    if (T.owner === A) ok(!shipsAt(T, B)[ids[B]], 'B\'s survivors leave (B is at war with the new owner)');
    else ok(!w.fleets.some((f) => f.owner === B && !f.retreat) , 'B (allied with C) is not driven off by C');
  }
  console.log(`  neutral guest: ${bt.text}`);
}

// ---- diplomacy: alliances form and break during the game
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 4 });
  ok(!allied(w, 0, 1), 'no teams: everyone starts as enemies');
  ok(proposeAlliance(w, 0, 1).ok && proposalsFor(w, 1).length === 1 && !allied(w, 0, 1), 'a proposal waits for an answer');
  ok(acceptAlliance(w, 1, 0).ok && allied(w, 0, 1) && allied(w, 1, 0), 'accepting makes them allies');
  ok(!allied(w, 0, 2) && !allied(w, 1, 2), 'alliances are per pair');
  ok(proposeAlliance(w, 1, 2).ok && proposeAlliance(w, 2, 1).allied, 'proposing back counts as accepting');
  ok(allied(w, 1, 2) && !allied(w, 0, 2), 'not transitive: A and C are still enemies');
  // A stations ships at B's world, then B breaks the alliance: they go home.
  const d = Object.keys(w.designs)[0];
  w.planets[w.players[1].home].garrison.push({ owner: 0, design: d, n: 3 });
  ok(breakAlliance(w, 1, 0).ok && !allied(w, 0, 1), 'either side can break an alliance');
  ok(!shipsAt(w.planets[w.players[1].home], 0)[d], 'guests leave the new enemy\'s world');
  ok(w.fleets.some((f) => f.owner === 0 && f.retreat), 'and fly home');
  ok(!breakAlliance(w, 1, 0).ok, 'can\'t break what isn\'t there');
  // Everyone allied with everyone left = victory.
  proposeAlliance(w, 0, 1); acceptAlliance(w, 1, 0);
  proposeAlliance(w, 0, 2); acceptAlliance(w, 2, 0);
  ok(w.winner === null, 'nobody wins while everyone is still in, even all allied');
  // A siege dissolves if the two sides make peace during the hold.
  const w2 = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 5 });
  w2.players[0].credits = 1e8;
  const y = buildShipyard(w2, 0, w2.players[0].home, { ...makeDesign('frigate', 3), name: 'F' });
  advanceTo(w2, w2.clock + YARD_MS * 4 + 1);
  w2.planets[w2.players[1].home].garrison = [{ owner: 1, design: y.yard.design, n: 1 }];
  const f = sendFleet(w2, 0, w2.players[0].home, w2.players[1].home, { [y.yard.design]: 4 }, { avoid: true });
  runWorld(w2, f.fleet.arrive, resolve);
  ok(w2.sieges.length === 1, 'siege started');
  proposeAlliance(w2, 1, 0); acceptAlliance(w2, 0, 1);
  runWorld(w2, w2.clock + HOLD_MS + 1, resolve);
  ok(!w2.log.some((e) => e.battle), 'peace during the hold: no battle');
  ok(shipsAt(w2.planets[w2.players[1].home], 0)[y.yard.design] === 4, 'the fleet stays as a guest of its new ally');
  ok(w2.winner === null, 'nobody wins while nobody has been knocked out');
}

// ---- victory = one alliance holds every world (owner, 16 Nov 2026)
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], seed: 11 });
  const d = Object.keys(w.designs)[0];
  for (const p of w.planets) { p.owner = p.id % 2; p.garrison = []; }
  w.fleets.push({ id: 999, owner: 2, ships: { [d]: 5 }, from: 0, to: 1, depart: w.clock, arrive: w.clock + 1e12, legs: [], wait: 0 });
  w.planets[3].garrison.push({ owner: 3, design: d, n: 2 }); // D: a guest on a world it doesn't hold
  checkWin(w);
  ok(w.winner === null, 'two enemies hold every world between them: no winner');
  ok(proposeAlliance(w, 0, 1).ok && proposeAlliance(w, 1, 0).allied, 'A and B ally');
  ok(w.winner && w.winner.length === 2 && w.winner.includes(0) && w.winner.includes(1), 'their alliance holds every world: they win, though C still has a fleet');
  ok(!w.players[2].eliminated, 'C, with a fleet left, is not knocked out but has lost');
  ok(w.final && w.final.winners.length === 2, 'standings frozen at the win');

  const w2 = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 12 });
  for (const p of w2.planets) { p.owner = 0; p.garrison = []; }
  w2.planets[5].owner = null; // one militia world left
  w2.planets[0].garrison.push({ owner: 1, design: Object.keys(w2.designs)[0], n: 3 }); // B: ships, no worlds
  proposeAlliance(w2, 0, 1); acceptAlliance(w2, 1, 0);
  ok(w2.winner === null, 'a militia world left: no winner');
  w2.planets[5].owner = 0;
  checkWin(w2);
  ok(w2.winner && w2.winner.includes(0) && w2.winner.includes(1) && !w2.winner.includes(2), 'every world held: A wins, and B, an ally still in the game with no worlds, shares it');

  // Worlds held by horrors don't count (owner, 1 Jan 2027)
  const mk = () => { const g = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 13 }); for (const p of g.planets) { p.owner = 0; p.garrison = []; } for (const k of [4, 5]) { g.planets[k].owner = null; g.planets[k].horrors = 7; } return g; };
  const h1 = mk(); checkWin(h1); ok(h1.winner && h1.winner.length === 1 && h1.winner[0] === 0, 'only horror worlds left: A wins');
  const h2 = mk(); delete h2.planets[5].horrors; checkWin(h2); ok(h2.winner === null, 'a horror world cleared but not taken is a militia world again: no winner');
  const h3 = mk(); h3.planets[6].owner = 1; checkWin(h3); ok(h3.winner === null, 'an enemy still holds a world: no winner');
  const h4 = mk(); for (const p of h4.planets) { p.owner = null; p.horrors = 3; p.garrison = []; } for (const pl of [0, 1]) h4.fleets.push({ id: 990 + pl, owner: pl, ships: { [d]: 5 }, from: 0, to: 1, depart: h4.clock, arrive: h4.clock + 1e12, legs: [], wait: 0 });
  checkWin(h4); ok(h4.winner === null && !h4.players[0].eliminated, 'horrors on every world: nobody wins');
}

// ---- fixed defences: a ship with no engines can't leave
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 2 });
  const d = makeDesign('battleship', 3);
  for (let i = 0; i < d.cells.length; i++) if (d.cells[i] === BT.THRUSTER) d.cells[i] = BT.ARMOR;
  w.players[0].credits = 1e7;
  const r = buildShipyard(w, 0, w.players[0].home, { ...d, name: 'Fort' });
  ok(r.ok, `fort yard ${r.error}`);
  advanceTo(w, w.clock + YARD_MS + 1);
  const speed = w.designs[r.yard.design].speed;
  console.log(`  engine-less battleship speed: ${speed.toFixed(2)}`);
  if (speed < 0.5) ok(!sendFleet(w, 0, w.players[0].home, w.players[1].home, { [r.yard.design]: 1 }).ok, 'immobile ships stay home');
}

// ---- a battle too big to work out is fought smaller, the same on both sides, and read back at its real numbers (27 Dec 2026)
{
  const d = makeDesign('destroyer', 4), small = makeDesign('corvette', 5);
  const groups = [{ side: 0, owner: 0, design: 'x', n: 300 }, { side: 0, owner: 0, design: 's', n: 7 }, { side: 0, owner: 0, design: 'x', n: 1, flag: true }, { side: 1, owner: 1, design: 'x', n: 100 }];
  const of = (id) => (id === 's' ? small : d);
  const whole = makeBattleScenario(groups, of, 7), load = battleLoad(groups, of);
  ok(whole.scale === undefined && whole.groups.every((g) => g.m === undefined) && whole.ships.length === 408, 'with no size limit a battle is fought whole, its scenario as before');
  ok(JSON.stringify(makeBattleScenario(groups, of, 7, { teams: 2, campOf: [1, 0], camps: 2, maxLoad: load })) === JSON.stringify(makeBattleScenario(groups, of, 7, { teams: 2, campOf: [1, 0], camps: 2 })), 'a battle at the limit is fought whole');
  { // 28 Dec 2026: past the limit every ship fights, by sections of its hull (src/sim/fleet.js)
    const B = Object.assign(makeBattleScenario(groups, of, 7, { teams: 2, campOf: [1, 0], camps: 2, maxLoad: load / 4 }), { maxTime: 900 });
    ok(B.whole && !B.ships.length && B.scale === undefined && shipsIn(B) === 408 && JSON.stringify(B).length > 0, 'a battle past the limit is fought whole, its scenario only a list of groups');
    const P = placeWhole(B); let clash = 0;
    for (let i = 0; i < P.n; i++) for (let j = 0; j < i; j++) { const d = B.designs[P.design[i]], e = B.designs[P.design[j]]; if (Math.abs(P.x[i] - P.x[j]) < (d.w + e.w) / 2 && Math.abs(P.y[i] - P.y[j]) < (d.h + e.h) / 2) clash++; }
    ok(clash === 0 && [...P.x].every(Number.isFinite), 'every ship starts with room of its own');
    const b1 = battleFor(B).run(), b2 = battleFor(B).run(), r1 = readBattle(b1, B), r2 = readBattle(b2, B);
    ok(JSON.stringify(r1) === JSON.stringify(r2), 'the same battle twice is the same battle');
    ok(r1.whole === 1 && r1.groups.every((g) => Number.isInteger(g.survived) && g.survived >= 0 && g.survived <= g.n && Math.abs(g.killedBy.reduce((a, v) => a + v, 0) + g.unclaimed - (g.n - g.survived)) < 0.02), 'every lost ship is somebody\'s kill or nobody\'s');
    const bal = battleBalance(b1, B), rep = b1.toReplay(), n = rep.cols.shipTrackCount.length;
    ok(bal.groups.length === groups.length && rep.meta.whole === 1 && n === 408 && rep.cols.sdT.every((t, i, a) => !i || t >= a[i - 1]) && rep.cols.lasT.every((t, i, a) => !i || t >= a[i - 1]) && rep.cols.expT.every((t, i, a) => !i || t >= a[i - 1]), 'its balance data and replay are there, in time order');
    const m = new ReplayModel(packReplay(rep.meta, rep.cols)); const seen = m.whole.visible(m.ticks - 1, () => true, 3, false);
    ok(seen.length > 0 && seen.every((e) => e.lx.length === e.death.length), 'the viewer opens it and finds its ships and wrecks');
  }
  const scen = makeBattleScenario(groups, of, 7, { teams: 2, campOf: [1, 0], camps: 2, maxLoad: load / 4, shrink: true });
  const m = scen.groups.map((g) => g.m);
  console.log(`  a battle of ${groups.map((g) => g.n).join(' + ')} ships at a quarter of its size: ${m.join(' + ')} fight (scale ${scen.scale.toFixed(2)})`);
  ok(Math.abs(scen.scale - 4) < 1e-9 && m[0] === 74 && m[3] === 25 && m[2] === 1 && m[1] === 2, 'every group at a quarter, the admiral\'s own ship still there and paid for by one of the others');
  ok(scen.ships.length === m.reduce((a, b) => a + b, 0) && scen.groups.every((g, i) => g.n === groups[i].n && g.start === m.slice(0, i).reduce((a, b) => a + b, 0)), 'the groups keep their real numbers and know which ships are theirs');
  { // laid out as the smaller fleets they are: the same as a battle of that many ships
    const smallGroups = groups.map((g, i) => ({ ...g, n: m[i] })), sm = makeBattleScenario(smallGroups, of, 7, { teams: 2, campOf: [1, 0], camps: 2 });
    ok(sm.ships.length === scen.ships.length && sm.ships.every((sh, i) => sh.x === scen.ships[i].x && sh.y === scen.ships[i].y && sh.team === scen.ships[i].team), 'the ships that fight start as a fleet of that size would');
  }
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed, ...battleOptions(scen) });
  b.run();
  const r = readBattle(b, scen), bw = new Battle({ designs: whole.designs, ships: whole.ships, seed: whole.seed });
  bw.run();
  const rw = readBattle(bw, whole);
  console.log(`  fought whole: survivors ${rw.groups.map((g) => g.survived).join(' / ')}; at a quarter: ${r.groups.map((g) => g.survived).join(' / ')}`);
  ok(r.scale === 4 && r.attackerWon === rw.attackerWon && r.groups.every((g) => g.survived >= 0 && g.survived <= g.n && Number.isInteger(g.survived)), 'the result is in real ships and the same side wins');
  ok(r.groups.every((g) => Math.abs(g.killedBy.reduce((a, x) => a + x, 0) + g.unclaimed - (g.n - g.survived)) < 0.02), 'every lost ship is still somebody\'s kill');
  ok(Math.abs(r.groups[0].survived - rw.groups[0].survived) / 300 < 0.25 && Math.abs(r.groups[3].survived - rw.groups[3].survived) / 100 < 0.25, 'and about as many come home as in the whole battle');
  { // 28 Dec 2026: designs that round to none send one, defences first, paid for by the side's other ships: its value stays right
    const big = makeDesign('battleship', 3), ofB = (id) => (id === 'b' ? big : of(id)), val = (x) => { let v = 0; for (const c of x.cells) if (c) v += BLOCKS[c].cost; return v; };
    const g3 = [{ side: 0, owner: 0, design: 'x', n: 400 }, { side: 1, owner: 1, design: 'x', n: 300 }, { side: 1, owner: 1, design: 'b', n: 1, fixed: true }, { side: 1, owner: 1, design: 'b', n: 1 }, { side: 1, owner: 1, design: 's', n: 2 }];
    const s3 = scaleGroups(g3, ofB, battleLoad(g3, ofB) / 8), worth = (t) => g3.reduce((a, g, i) => a + (g.side === t ? [g.n * val(ofB(g.design)) / s3.scale, s3.m[i] * val(ofB(g.design))][0] : 0), 0), sent = (t) => g3.reduce((a, g, i) => a + (g.side === t ? s3.m[i] * val(ofB(g.design)) : 0), 0);
    console.log(`  rounded up and paid for, 1/8: ${g3.map((g) => g.n).join(' / ')} → ${s3.m.join(' / ')}`);
    ok(s3.m[2] === 1 && s3.m[3] === 1 && s3.m[4] === 1 && s3.m[1] < 37 && s3.m[1] >= 19, 'the lone defence, giant and small ships are there, fewer of the others');
    ok([0, 1].every((t) => Math.abs(sent(t) - worth(t)) <= val(d) * 0.51 + 1), 'each side is worth its share to within half a ship');
    const g4 = [{ side: 0, owner: 0, design: 'x', n: 4000 }, { side: 1, owner: 1, design: 's', n: 60 }, { side: 1, owner: 1, design: 'b', n: 1, fixed: true }], s4 = scaleGroups(g4, ofB, battleLoad(g4, ofB) / 40);
    ok(s4.m[2] === 0 && s4.m[1] >= 1, 'one its side can\'t pay for is still left out');
  }
  // a group too small to send a ship shares its side's fate
  const g2 = [{ side: 0, owner: 0, design: 'x', n: 200 }, { side: 0, owner: 0, design: 'b', n: 1 }, { side: 1, owner: 1, design: 'x', n: 40 }], huge = makeDesign('battleship', 3), ofH = (id) => (id === 'b' ? huge : of(id));
  const s2 = makeBattleScenario(g2, ofH, 3, { teams: 2, campOf: [1, 0], camps: 2, maxLoad: battleLoad(g2, ofH) / 60, shrink: true });
  const b2 = new Battle({ designs: s2.designs, ships: s2.ships, seed: s2.seed, ...battleOptions(s2) });
  b2.run();
  const r2 = readBattle(b2, s2);
  ok(s2.groups[1].m === 0 && r2.groups[1].survived === (r2.groups[0].survived * 2 >= 200 ? 1 : 0), 'a lone giant its side could not pay for comes home if most of its side did');
  ok(shipColors({ groups: s2.groups.map((g) => ({ ...g, color: '#fff' })) }).every(([start, n]) => n > 0 && start + n <= s2.ships.length), 'replay colours go by the ships that fought');
}

// ---- a routed defender loses (bug: 300 vs 100 ended by rout was recorded as a defender win)
{
  const d = makeDesign('destroyer', 4);
  const scen = makeBattleScenario([{ side: 0, owner: 0, design: 'x', n: 300 }, { side: 1, owner: 1, design: 'x', n: 100 }], () => d, 7);
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed });
  b.run();
  const r = readBattle(b, scen);
  console.log(`  300 vs 100: ended by ${b.endReason} after ${r.seconds} s, survivors ${r.groups.map((g) => g.survived).join(' vs ')}`);
  ok(r.attackerWon, 'the big fleet wins against 100');
  if (b.endReason === 'rout') ok(r.routed[1] === 1 && r.groups[1].survived > 0, 'rout: defenders broke with ships still armed');
  const b2 = new Battle({ designs: scen.designs, ships: scen.ships.map((s) => ({ ...s, team: 1 - s.team })), seed: scen.seed });
  b2.run();
  ok(!readBattle(b2, { ...scen, groups: scen.groups.map((g) => ({ ...g, side: 1 - g.side, team: 1 - g.team })) }).attackerWon, 'a routed attacker loses');
}

// ---- free-for-all (owner, Nov 2026): ten players with a messy mixture of alliances at one world
{
  const names = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ivy', 'Jo'];
  const w = createWorld({ players: names.map((name) => ({ name })), seed: 77 });
  const ids = w.players.map((p) => p.id), [A, , , , , , , , , J] = ids;
  // Messy alliances (not transitive), plus Jo, who is allied with everyone and should sit it out.
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [0, 8], [8, 4], [2, 6]];
  for (const [x, y] of pairs) { proposeAlliance(w, x, y); acceptAlliance(w, y, x); }
  for (const x of ids) if (x !== J) { proposeAlliance(w, x, J); acceptAlliance(w, J, x); }
  ok(allied(w, 0, 1) && allied(w, 1, 2) && !allied(w, 0, 2), 'messy: Ann+Bo, Bo+Cy, but Ann and Cy at war');
  const des = ids.map((k) => { w.players[k].credits = 1e8; return buildShipyard(w, k, w.players[k].home, { ...makeDesign('destroyer', 10), name: `Ship ${names[k]}` }).yard.design; });
  for (const P of w.planets) for (const y of P.yards) y.next = Infinity;
  // The target: Ann's home, held by Ann; everyone else comes from one staging world at the same time.
  const T = w.planets[w.players[A].home];
  T.garrison = [{ owner: A, design: des[A], n: 12 }];
  const stage = w.planets.filter((p) => p.home < 0).sort((p, q) => Math.hypot(p.x - T.x, p.y - T.y) - Math.hypot(q.x - T.x, q.y - T.y))[0];
  stage.owner = J; stage.garrison = ids.filter((k) => k !== A).map((k) => ({ owner: k, design: des[k], n: 10 }));
  const sent = ids.filter((k) => k !== A).map((k) => sendFleet(w, k, stage.id, T.id, { [des[k]]: 10 }, { lanes: false }));
  ok(sent.every((r) => r.ok), 'nine fleets launched at Ann\'s world');
  // Players allied with Ann land in her garrison; everyone else joins ONE siege.
  runWorld(w, Math.max(...sent.map((r) => r.fleet.arrive)), resolve);
  const sieges = siegeAt(w, T.id);
  ok(sieges.length === 1, `one siege at the world (${sieges.length})`);
  const sg = sieges[0];
  const garrisoned = ids.filter((k) => k !== A && allied(w, k, A));
  ok(garrisoned.every((k) => shipsAt(T, k)[des[k]] === 10), 'Ann\'s allies landed in her garrison');
  ok(sg.fleets.length === ids.filter((k) => !allied(w, k, A)).length, 'every fleet at war with Ann is in the siege');
  runWorld(w, sg.startsAt + 1, resolve);
  const bt = w.log.filter((e) => e.battle && e.planet === T.id).at(-1)?.battle;
  ok(bt, 'one battle was fought');
  const fought = bt.players.map((q) => q.id);
  ok(!fought.includes(J), 'Jo (allied with everyone) sat it out');
  ok(fought.length === 9, `nine sides fought (${fought.length})`);
  // Allies never hurt each other: check every hit in the battle was between enemies.
  const { b: BB, scen } = lastBattle;
  ok(BB.nT === 9, 'nine sides in the engine');
  const owners = scen.owners;
  for (let a = 0; a < owners.length; a++) for (let c = 0; c < owners.length; c++)
    if (a !== c) ok(!BB.fr[(a << 4) | c] === (owners[a] !== owners[c] && !allied(w, owners[a], owners[c])), 'engine friends = allies');
  // Who holds the world follows the owner's rule.
  const holds = (q) => q.survived > 0 && !q.routed;
  const defends = (o) => o === A || allied(w, o, A);
  // (an owner's ally only holds the world against its own enemies: owner, 28 Nov 2026)
  const atk = bt.players.filter((q) => holds(q) && !defends(q.id));
  const kept = bt.players.some((q) => holds(q) && defends(q.id) && (!atk.length || atk.some((z) => !allied(w, q.id, z.id))));
  let expect = A;
  if (!kept) {
    const cands = bt.players.filter((q) => holds(q) && !defends(q.id));
    expect = cands.some((q) => q.id === sg.leader) ? sg.leader : cands.sort((p, q) => q.survived - p.survived || p.id - q.id)[0]?.id ?? A;
  }
  ok(T.owner === expect, `the world went by the rule (owner ${names[T.owner]}, expected ${names[expect]})`);
  ok(!w.fleets.some((f) => f.wait === sg.id), 'nobody is left waiting in the finished siege');
  ok(!w.sieges.some((x) => x.planet === T.id) || w.sieges.find((x) => x.planet === T.id).id !== sg.id, 'the siege is over');
  // Jo's ships: untouched, either at the world (allied with the holder) or on their way.
  const joAt = shipsAt(T, J)[des[J]] || 0, joFly = w.fleets.filter((f) => f.owner === J).reduce((a, f) => a + countShipsT(f.ships), 0);
  ok(joAt + joFly === 10, `all 10 of Jo's ships are safe (${joAt} at the world, ${joFly} flying)`);
  console.log(`  free-for-all: ${w.log.filter((e) => e.battle && e.planet === T.id).at(-1).text}`);
  console.log(`  sides: ${bt.players.map((q) => `${names[q.id]} ${q.survived}/${q.ships}${q.routed ? ' (ran)' : ''}`).join(', ')}`);
  if (process.env.SAVE_REPLAY) {
    const rep = BB.toReplay(); rep.meta.colors = shipColors(scen);
    writeFileSync(process.env.SAVE_REPLAY, packReplay(rep.meta, rep.cols));
    writeFileSync(process.env.SAVE_REPLAY + '.json', JSON.stringify({ teams: owners.map((o) => names[o]) }));
  }
}

// ---- defences: built outright at a fifth of the price, no thrusters, never move, lost with the world
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 12 });
  const A = 0, B = 1, aHome = w.planets[w.players[A].home], bHome = w.planets[w.players[B].home];
  const noThrust = (d) => ({ ...d, cells: d.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t)) });
  const ship = { ...makeDesign('cruiser', 21), name: 'Bastion' }, fort = { ...noThrust(ship), name: 'Bastion fort' };
  ok(defensePrice(fort) === Math.round(designCost(fort) / 5), 'a defence costs a fifth of its blocks');
  const c0 = w.players[A].credits = 1e6;
  ok(!buildDefense(w, A, aHome.id, ship, 1).ok, 'a design with thrusters can\'t be a defence');
  ok(!buildDefense(w, A, bHome.id, fort, 1).ok, 'only on your own worlds');
  ok(!buildDefense(w, A, aHome.id, fort, 0).ok && !buildDefense(w, A, aHome.id, fort, 2.5).ok, 'whole numbers only');
  const r = buildDefense(w, A, aHome.id, fort, 12);
  if (DEFENSE_BUILD_HOURS > 0) {
    ok(r.ok && !shipsAt(aHome, A)[r.design] && jobsAt(w, aHome.id, 'defence').length === 1, `12 defences ordered, not there yet (${r.error})`);
    ok(r.done === w.clock + DEFENSE_BUILD_HOURS * HOUR_MS, 'they take DEFENSE_BUILD_HOURS');
    runWorld(w, r.done - 1, resolve);
    ok(!shipsAt(aHome, A)[r.design], 'still building just before the time is up');
    runWorld(w, r.done, resolve);
    ok(shipsAt(aHome, A)[r.design] === 12 && !w.jobs.length && /12 Bastion fort defences are ready/.test(w.log.at(-1).text), 'finished on time, into the garrison, logged');
  } else { // 14 Dec 2026: built at once
    ok(r.ok && shipsAt(aHome, A)[r.design] === 12 && !jobsAt(w, aHome.id, 'defence').length && /built 12 Bastion fort defences/.test(w.log.at(-1).text), `12 defences built at once, into the garrison, logged (${r.error})`);
  }
  ok(Math.abs(w.players[A].credits - (c0 - 12 * defensePrice(fort))) < 1e-6, 'paid up front, at a fifth of the price');
  ok(w.designs[r.design].fixed && w.designs[r.design].speed === 0 && w.designs[r.design].cost === defensePrice(fort), 'stored as a defence, valued at what it cost');
  const r3 = buildDefense(w, A, aHome.id, fort, 3);
  runWorld(w, r3.done, resolve);
  ok(r3.design === r.design && shipsAt(aHome, A)[r.design] === 15, 'more of the same defence stack up');
  const near = w.planets.find((p) => p.owner === null);
  const sent = sendFleet(w, A, aHome.id, near.id, { [r.design]: 1 });
  ok(!sent.ok && /defence/.test(sent.error), 'defences can\'t be sent anywhere');
  w.designs[r.design].cost = 1; upgradeWorld(w);
  ok(w.designs[r.design].cost === defensePrice(fort), 'upgradeWorld keeps defence prices at a fifth');

  // An attack on a world held only by defences: they fight from fixed spots round the world.
  w.players[B].credits = 1e7;
  const atkYard = buildShipyard(w, B, bHome.id, { ...makeDesign('destroyer', 22), name: 'Raider' });
  bHome.garrison = []; aHome.garrison = aHome.garrison.filter((g) => g.design === r.design);
  const atkId = atkYard.yard.design;
  bHome.garrison.push({ owner: B, design: atkId, n: 60 });
  const f = sendFleet(w, B, bHome.id, aHome.id, { [atkId]: 60 }, { avoid: true, lanes: false });
  ok(f.ok, `B attacks A's defences (${f.error})`);
  runWorld(w, f.fleet.arrive, resolve);
  const sg = siegeAt(w, aHome.id)[0];
  ok(sg, 'defences alone stop a fleet and start a siege');
  const plan = planEvent(w, { kind: 'siege', siege: sg });
  const fixedShips = plan.battle.ships.filter((x) => x.fixed);
  ok(fixedShips.length === 15, 'all 15 defences are in the battle as fixed');
  ok(plan.battle.ships.filter((x) => !x.fixed).every((x) => Math.hypot(x.x, x.y) > Math.max(...fixedShips.map((d) => Math.hypot(d.x, d.y)))), 'fleets start outside the ring of defences');
  const before = fixedShips.map((x) => [x.x, x.y]);
  runWorld(w, sg.startsAt + 1, resolve);
  const fx = lastBattle.b.byId.filter((e) => e.fixed);
  ok(fx.every((e, k) => Math.hypot(e.x - before[k][0], e.y - before[k][1]) < 1e-9), 'defences never moved in the battle');
  const e = w.log.filter((x) => x.battle).at(-1);
  console.log(`  defences: ${e.text}`);
  const left = shipsAt(aHome, A)[r.design] || 0;
  if (aHome.owner === A) ok(left === e.battle.players.find((q) => q.id === A).survived, 'destroyed defences are gone, survivors stay');
  else {
    ok(left === 0 && !w.fleets.some((x) => x.owner === A), 'world lost: its defences are destroyed, none fly home');
    const survivors = e.battle.players.find((q) => q.id === A).survived;
    ok(!survivors || /defences? destroyed/.test(e.text), 'the log says any surviving defences were destroyed');
  }
}

// ---- arranged defences (owner, 20 Nov 2026): players place and turn each defence; battles use it
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 12 });
  const A = 0, B = 1, aHome = w.planets[w.players[A].home], bHome = w.planets[w.players[B].home];
  const noThrust = (d) => ({ ...d, cells: d.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t)) });
  const fort = { ...noThrust(makeDesign('cruiser', 21)), name: 'Wall' };
  w.players[A].credits = 1e7;
  const r = buildDefense(w, A, aHome.id, fort, 6);
  runWorld(w, r.done, resolve);
  const D = w.designs[r.design].data, wd = decodeDesign(D);
  // Three walls side by side, touching, turned to face up; a fourth spot left empty for refills.
  const spots = [0, 1, 2, 3].map((k) => ({ d: r.design, x: -200 + k * wd.h, y: 50, a: -Math.PI / 2 }));
  ok(setLayout(w, A, aHome.id, spots).ok, 'touching defences can be arranged');
  ok(w.layouts[aHome.id].spots.length === 4 && w.layouts[aHome.id].owner === A, 'stored for the world');
  ok(!setLayout(w, A, aHome.id, [spots[0], { ...spots[1], x: spots[0].x + 2 }]).ok, 'overlapping defences are refused');
  ok(!setLayout(w, A, aHome.id, [{ ...spots[0], x: 5000 }]).ok, 'too far from the world is refused');
  ok(setLayout(w, A, aHome.id, [{ ...spots[0], x: -2500 }]).ok, 'room for fortresses well over 1,000 blocks out');
  setLayout(w, A, aHome.id, spots);
  ok(!setLayout(w, B, aHome.id, spots).ok, 'only the world\'s owner can arrange it');
  ok(!setLayout(w, A, aHome.id, [{ ...spots[0], d: 'nope' }]).ok, 'only your own defence designs');
  ok(w.layouts[aHome.id].spots.length === 4, 'refused layouts change nothing');
  // Blueprints: saved per player, loadable at any of their worlds.
  ok(saveBlueprint(w, A, 'Wall line', spots).ok && w.blueprints[A].length === 1, 'an arrangement is saved as a blueprint');
  ok(saveBlueprint(w, A, 'wall LINE', spots.slice(0, 2)).replaced && w.blueprints[A].length === 1 && w.blueprints[A][0].spots.length === 2, 'saving under the same name replaces it');
  ok(!saveBlueprint(w, B, 'Theft', spots).ok, 'only with your own defence designs');
  ok(!saveBlueprint(w, A, '  ', spots).ok, 'a blueprint needs a name');
  ok(deleteBlueprint(w, A, w.blueprints[A][0].id).ok && !w.blueprints[A], 'blueprints can be deleted');
  w.players[B].credits = 1e7;
  const atk = buildShipyard(w, B, bHome.id, { ...makeDesign('destroyer', 22), name: 'Raider' }).yard.design;
  bHome.garrison = [{ owner: B, design: atk, n: 30 }]; aHome.garrison = aHome.garrison.filter((g) => g.design === r.design);
  const f = sendFleet(w, B, bHome.id, aHome.id, { [atk]: 30 }, { avoid: true, lanes: false });
  runWorld(w, f.fleet.arrive, resolve);
  const sg = siegeAt(w, aHome.id)[0];
  const plan = planEvent(w, { kind: 'siege', siege: sg });
  const fx = plan.battle.ships.filter((x) => x.fixed);
  const at = (sp) => fx.filter((x) => Math.abs(x.x - sp.x) < 0.11 && Math.abs(x.y - sp.y) < 0.11 && Math.abs(x.a - w.layouts[aHome.id].spots[0].a) < 0.01).length;
  ok(fx.length === 6 && spots.every((sp) => at(sp) === 1), 'the first 4 of 6 walls stand exactly where they were put, turned as set');
  const extra = fx.filter((x) => !spots.some((sp) => Math.abs(x.x - sp.x) < 0.11 && Math.abs(x.y - sp.y) < 0.11));
  ok(extra.length === 2 && extra.every((x) => x.x < -200 - wd.w), 'the 2 extra walls stand in rows beyond the arranged ones, toward the attacker (left)');
  ok(plan.battle.ships.filter((x) => !x.fixed).every((x) => x.x < Math.min(...fx.map((d) => d.x)) - 20), 'attackers start clear of every defence');
  // Refill: with 2 walls left, the first 2 spots are used; the others stay empty for new ones.
  aHome.garrison.find((g) => g.design === r.design).n = 2;
  const fx2 = planEvent(w, { kind: 'siege', siege: sg }).battle.ships.filter((x) => x.fixed);
  ok(fx2.length === 2 && at.call(null, spots[0]) >= 0 && fx2.every((x, k) => Math.abs(x.x - spots[k].x) < 0.11), 'survivors take the first spots; empty ones wait to be refilled');
  ok(setLayout(w, A, aHome.id, []).ok && !w.layouts[aHome.id], 'an empty layout goes back to automatic rows');
  setLayout(w, A, aHome.id, spots);
  w.players[A].credits = 0;
  // A world that changes hands drops its owner's arrangement.
  aHome.garrison = [];
  runWorld(w, sg.startsAt + 1, resolve);
  ok(aHome.owner === B && !w.layouts[aHome.id], 'the arrangement goes with the world');
}

// ---- a world that falls takes its surviving defences with it (its side routed with defences standing)
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 13 });
  const P = w.planets[w.players[0].home], bHome = w.planets[w.players[1].home];
  w.players[0].credits = 1e6; w.players[1].credits = 1e7;
  const fort = { ...makeDesign('frigate', 3), name: 'Picket fort' };
  fort.cells = fort.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t));
  const r = buildDefense(w, 0, P.id, fort, 4);
  runWorld(w, r.done, resolve);
  P.garrison = P.garrison.filter((g) => g.design === r.design);
  const y = buildShipyard(w, 1, bHome.id, { ...makeDesign('destroyer', 8), name: 'Hammer' });
  bHome.garrison = [{ owner: 1, design: y.yard.design, n: 5 }];
  const f = sendFleet(w, 1, bHome.id, P.id, { [y.yard.design]: 5 }, { avoid: true, lanes: false });
  runWorld(w, f.fleet.arrive, resolve);
  const sg = siegeAt(w, P.id)[0];
  const plan = planEvent(w, { kind: 'siege', siege: sg });
  // Everyone survives, but A's side broke and ran: B takes the world.
  const teamA = plan.battle.owners.indexOf(0);
  const result = { routed: plan.battle.owners.map((o, t) => (t === teamA ? 1 : 0)), groups: plan.battle.groups.map((g) => ({ ...g, survived: g.n })), seconds: 60 };
  w.clock = sg.startsAt;
  applyEvent(w, { kind: 'siege', siege: sg }, plan, result);
  ok(P.owner === 1, 'B takes the world when A routs');
  ok(!(shipsAt(P, 0)[r.design] > 0) && !w.fleets.some((x) => x.owner === 0), 'A\'s surviving defences are destroyed, not sent home');
  ok(/4 defences destroyed/.test(w.log.filter((e) => e.battle).at(-1).text), 'the log counts the destroyed defences');
}

// ---- an ally of the owner only holds the world against attackers it is at war with (owner, 28 Nov 2026,
// Fenudis II: Cupcake routed, his ally Tiffinator had come to fight Rowans saviour and wasn't at war with
// flamesoldier, yet Tiffinator's survivors kept the world for Cupcake against flamesoldier's 442 ships)
for (const tiffVsFlame of [false, true]) {
  const w = createWorld({ players: [{ name: 'Cu' }, { name: 'Ti' }, { name: 'Fl' }, { name: 'Ro' }], seed: 21 });
  const [Cu, Ti, Fl, Ro] = [0, 1, 2, 3], rel = (a, b, r) => { w.relations[a < b ? `${a}|${b}` : `${b}|${a}`] = r; };
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) rel(a, b, 'war');
  rel(Cu, Ti, 'ally'); rel(Fl, Ro, 'ally'); if (!tiffVsFlame) rel(Ti, Fl, 'ally');
  const P = w.planets[w.players[Cu].home];
  for (const p of w.players) p.credits = 1e7;
  const ds = [Cu, Ti, Fl, Ro].map((o) => buildShipyard(w, o, w.players[o].home, { ...makeDesign('destroyer', 8 + o), name: `D${o}` }).yard.design);
  P.garrison = [{ owner: Cu, design: ds[Cu], n: 10 }, { owner: Ti, design: ds[Ti], n: 6 }];
  const H = w.planets[w.players[Fl].home]; H.garrison = [{ owner: Fl, design: ds[Fl], n: 8 }, { owner: Ro, design: ds[Ro], n: 8 }];
  const send = (o) => sendFleet(w, o, H.id, P.id, { [ds[o]]: 8 }, { avoid: true, lanes: false }).fleet; // from the same world: they arrive together
  const fr = send(Ro), ff = send(Fl);
  runWorld(w, Math.max(fr.arrive, ff.arrive), resolve);
  const sg = siegeAt(w, P.id)[0];
  ok(sg, 'Rowans and flamesoldier besiege Cupcake');
  const plan = planEvent(w, { kind: 'siege', siege: sg }), owners = plan.battle.owners;
  ok(owners.includes(Ti) && owners.includes(Fl) && owners.includes(Ro), 'Tiffinator, flamesoldier and Rowans all fight');
  // Cupcake routs with ships left, Rowans is wiped out, Tiffinator and flamesoldier keep everything.
  const result = { routed: owners.map((o) => (o === Cu ? 1 : 0)), groups: plan.battle.groups.map((g) => ({ ...g, survived: g.owner === Ro ? 0 : g.owner === Cu ? 2 : g.n })), seconds: 60 };
  w.clock = sg.startsAt;
  const tiCount = () => w.planets.reduce((t, Q) => t + Q.garrison.filter((g) => g.owner === Ti).reduce((u, g) => u + g.n, 0), 0) + w.fleets.filter((f) => f.owner === Ti).reduce((t, f) => t + countShips(f.ships), 0), ti0 = tiCount();
  applyEvent(w, { kind: 'siege', siege: sg }, plan, result);
  if (tiffVsFlame) ok(P.owner === Cu, 'an ally at war with the attacker still holding the field keeps the world for the owner');
  else ok(P.owner === Fl, `an ally not at war with flamesoldier doesn't keep the world from him (owner now ${P.owner})`);
  if (!tiffVsFlame) {
    ok(tiCount() === ti0, `Tiffinator's ships aren't lost (${tiCount()} of ${ti0})`);
    ok(/Fl won the battle/.test(w.log.filter((e) => e.battle).at(-1).text), 'the log says flamesoldier won');
  }
}

// ---- unfinished jobs are lost with the world: no payout for a yard being sold, no defences
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 14 });
  const P = w.planets[w.players[0].home], bHome = w.planets[w.players[1].home];
  w.players[0].credits = 1e6; w.players[1].credits = 1e7;
  const fort = { ...makeDesign('frigate', 3), name: 'Picket fort' };
  fort.cells = fort.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t));
  const y = buildShipyard(w, 1, bHome.id, { ...makeDesign('destroyer', 8), name: 'Hammer' });
  bHome.garrison = [{ owner: 1, design: y.yard.design, n: 30 }];
  const f = sendFleet(w, 1, bHome.id, P.id, { [y.yard.design]: 30 }, { avoid: true, lanes: false });
  runWorld(w, f.fleet.arrive, resolve);
  P.garrison = [];
  const yd = buildShipyard(w, 0, P.id, { ...makeDesign('corvette', 2), name: 'Gnat' });
  const sg = siegeAt(w, P.id)[0];
  ok(sg && yd.ok, 'siege on an empty world');
  if (DEFENSE_BUILD_HOURS > 0) { // the defence-job part only matters while defences take time (instant since 14 Dec 2026)
  // Under attack: started with 10 minutes to go (2.0: 5-minute jobs), defences are ready in time.
  const early = buildDefense(w, 0, P.id, fort, 1);
  ok(early.ok && early.done === w.clock + DEFENSE_BUILD_HOURS * HOUR_MS, 'a defence order is ready DEFENSE_BUILD_HOURS later');
  runWorld(w, sg.startsAt - 10 * 60000, resolve);
  const inTime = buildDefense(w, 0, P.id, fort, 2);
  ok(inTime.ok && inTime.done < sg.startsAt, 'defences ordered 10 minutes before the battle are ready for it');
  // With 2 minutes to go: A tries to sell up and throw up more defences. Neither is done in time.
  runWorld(w, sg.startsAt - 2 * 60000, resolve);
  const sold = editShipyard(w, 0, P.id, yd.yard.id, { ...makeDesign('frigate', 3), name: 'Swap' }), def = buildDefense(w, 0, P.id, fort, 20);
  ok(sold.ok && def.ok && sold.done > sg.startsAt && def.done > sg.startsAt, 'both take longer than the siege');
  const credits = w.players[0].credits;
  runWorld(w, sg.startsAt + 1, resolve);
  ok(P.owner === 1, 'B takes the world');
  ok(!jobsAt(w, P.id).length && !(shipsAt(P, 0)[def.design] > 0), 'the jobs are cancelled');
  const capLog = w.log.filter((e) => e.capture).at(-1).text;
  ok(/20 unfinished defences lost/.test(capLog), `the log says the unfinished defences were lost (${capLog})`);
  const c1 = w.players[0].credits, t1 = w.clock, inc1 = incomeOf(w, 0);
  runWorld(w, def.done + HOUR_MS, resolve);
  ok(Math.abs(w.players[0].credits - c1 - (inc1 * (w.clock - t1)) / HOUR_MS) < 1e-3 && credits > 0, 'no payout after the world fell');
  ok(!(shipsAt(P, 0)[def.design] > 0) && !(shipsAt(P, 1)[def.design] > 0), 'and no defences appear later');
  }
  // Old saves have no jobs list.
  delete w.jobs; upgradeWorld(w);
  ok(Array.isArray(w.jobs) && !w.jobs.length, 'upgradeWorld adds an empty jobs list');
}

// ---- a fleet only passing a siege world stops only if someone there is its enemy; old saves merge sieges
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 9 });
  const fake = { id: 900, planet: 3, leader: 0, fleets: [], startsAt: 5000, against: null };
  w.sieges.push({ ...fake }, { ...fake, id: 901, leader: 1, startsAt: 4000 });
  upgradeWorld(w);
  ok(w.sieges.filter((x) => x.planet === 3).length === 1 && w.sieges[0].id === 901, 'old saves: two sieges at one world merge into the earliest');
}

// ---- start positions (owner, Nov 2026): picked per design, Auto = as before
{
  const base = makeDesign('destroyer', 5);
  const old = encodeDesign(base);
  ok(!('place' in old), 'a design on Auto encodes exactly as before (no place field)');
  ok(decodeDesign(old).place === 'auto', 'designs saved before start positions load as Auto');
  ok(decodeDesign({ ...old, place: 'sideways' }).place === 'auto', 'an unknown start position loads as Auto');
  ok(decodeDesign(encodeDesign({ ...base, place: 'top' })).place === 'top', 'a start position survives saving');
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 4 });
  const id1 = registerDesign(w, 0, decodeDesign(old)), id2 = registerDesign(w, 0, { ...decodeDesign(old), place: 'back' });
  ok(id1 !== id2 && registerDesign(w, 0, { ...decodeDesign(old), place: 'back' }) === id2, 'the same ship with another start position is its own design');
  ok(designOf(w, id2).place === 'back', 'world designs keep their start position');
  // Placement: side 0 attacks from the left facing right (its top wing is −y); side 1 holds the world
  // facing left (top wing +y); side 1's defences face left too.
  const places = ['auto', 'front', 'middle', 'back', 'top', 'bottom'], ds = {};
  const noThr = base.cells.map((c) => (c === BT.THRUSTER ? BT.ARMOR : c));
  for (const p of places) { ds[`s${p}`] = { ...base, place: p }; ds[`f${p}`] = { ...base, cells: noThr, place: p }; }
  const groups = [];
  for (const side of [0, 1]) for (const p of places) groups.push({ side, design: `s${p}`, n: 10 });
  for (const p of places) groups.push({ side: 1, design: `f${p}`, n: 6, fixed: true });
  const sc = makeBattleScenario(groups, (id) => ds[id], 3);
  const avg = (side, d, f) => { const g = sc.groups.find((x) => x.side === side && x.design === d); const s = sc.ships.slice(g.start, g.start + g.n); return s.reduce((t, x) => t + f(x), 0) / s.length; };
  const toEnemy = (side) => (side === 0 ? (s) => s.x : (s) => -s.x), topY = (side) => (side === 0 ? (s) => -s.y : (s) => s.y);
  for (const side of [0, 1]) {
    const f = (p) => avg(side, `s${p}`, toEnemy(side)), t = (p) => avg(side, `s${p}`, topY(side));
    ok(f('front') > f('auto') + 40 && f('auto') > f('back') + 60, `side ${side}: Front ships start nearest the enemy, Back ones furthest`);
    ok(t('top') > 150 && t('bottom') < -150 && Math.abs(t('auto')) < t('top') * 0.2, `side ${side}: flank ships start out on their own wing`); // Auto: relative, fleets take more room since START_GAP 50
  }
  const fx = (p) => avg(1, `f${p}`, (s) => -s.x), fy = (p) => avg(1, `f${p}`, (s) => s.y);
  ok(fx('front') > fx('back') + 20, 'Front defences stand in front of Back ones');
  ok(fy('top') > 120 && fy('bottom') < -120, 'flank defences stand in their own block out on that wing');
  const all = sc.ships;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
    if (all[i].fixed && all[j].fixed) ok(Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y) > 8, 'defences never start inside each other');
}

// ---- rout goes by value, not ship count (owner, Nov 2026): a cheap swarm dying fast mustn't make the big ships run
{
  const small = { ...makeDesign('corvette', 4), stance: 'line' }, big = { ...makeDesign('battleship', 5), stance: 'line' };
  const scen = makeTestScenario(small, 80, null, 1, false, [{ design: big, count: 20, fixed: false }]);
  const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: 1, maxTime: 480 });
  let ranWith = -1;
  while (!b.done) {
    b.step();
    if (ranWith < 0 && b.routedTeams[0]) ranWith = b.armedWorth[0] / b.teamStartWorth[0];
  }
  ok(ranWith < 0 || ranWith < 0.2, `a side only runs once under 20% of its value is still armed (ran with ${(ranWith * 100).toFixed(0)}%)`);
  ok(b.teamStartWorth[0] > 0 && b.armedWorth.length === b.nT, 'the battle tracks each side\'s value');
}

// ---- fleets start spread out (owner, Nov 2026: no blob that spreads out once the battle starts)
{
  const mk = (cls, place, n, sd) => Array.from({ length: n }, () => ({ ...makeDesign(cls, sd), ...(place ? { place } : {}) }));
  const ds = [...mk('corvette', null, 80, 1), ...mk('destroyer', 'front', 40, 2), ...mk('battleship', null, 25, 3), ...mk('titan', 'back', 4, 4), ...mk('frigate', 'top', 20, 5)];
  const sp = fleetSpots(ds, mulberry32(3), 1);
  let worst = Infinity;
  for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
    const gap = Math.max(Math.abs(sp[i].depth - sp[j].depth) - (ds[i].w + ds[j].w) / 2, Math.abs(sp[i].across - sp[j].across) - (ds[i].h + ds[j].h) / 2);
    worst = Math.min(worst, gap);
  }
  ok(worst >= 20 - 1e-9, `every ship starts at least 20 blocks from the next (closest ${worst.toFixed(1)})`);
  const avg = (pl, f) => { const v = ds.map((d, i) => (d.place === pl ? f(sp[i]) : null)).filter((x) => x !== null); return v.reduce((a, b) => a + b, 0) / v.length; };
  ok(avg('front', (p) => p.depth) < avg(undefined, (p) => p.depth) && avg('back', (p) => p.depth) > avg(undefined, (p) => p.depth), 'Front ships still start in front, Back ships behind');
  ok(avg('top', (p) => p.across) > 150, 'Top flank ships still start out on their wing');
  const again = fleetSpots(ds, mulberry32(3), 1);
  ok(again.every((p, i) => p.depth === sp[i].depth && p.across === sp[i].across), 'the same battle starts the same way');
}

// ---- passing fleets take empty enemy worlds on the way (owner, 11 Nov 2026)
{
  const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 5 });
  const home = w.players[0].home;
  const did = registerDesign(w, 0, { ...makeDesign('destroyer', 4), name: 'Runner' });
  w.planets[home].garrison.push({ owner: 0, design: did, n: 3 });
  // Find a target whose fastest route stops at other worlds; hand those to B with nobody home,
  // and empty the target too.
  let pick = null;
  for (const T of w.planets) {
    if (T.id === home) continue;
    const pv = previewFleet(w, home, T.id, { [did]: 3 }, { owner: 0, lanes: true, avoid: false });
    if (pv.ok && pv.legs.length >= 3) { pick = { T, via: pv.legs.slice(0, -1).map((l) => l.to) }; break; }
  }
  ok(pick, 'found a route with stops on the way');
  for (const id of [...pick.via, pick.T.id]) { w.planets[id].owner = 1; w.planets[id].garrison = []; w.planets[id].yards = []; }
  const f = sendFleet(w, 0, home, pick.T.id, { [did]: 3 }, { lanes: true, avoid: false });
  ok(f.ok, `send through empty enemy worlds: ${f.error}`);
  runWorld(w, f.fleet.arrive + (pick.via.length + 1) * (HOLD_MS + 1), resolve);
  ok(pick.via.every((id) => w.planets[id].owner === 0), `every empty enemy world on the way taken (${pick.via.map((id) => w.planets[id].owner)})`);
  ok(w.planets[pick.T.id].owner === 0 && shipsAt(w.planets[pick.T.id], 0)[did] === 3, 'and the fleet still reached its target with every ship');
  ok(pick.via.every((id) => !countShipsT(shipsAt(w.planets[id], 0))), 'it left the worlds on the way empty and flew on');
}

// ---- bounties and credit gifts (owner, Nov 2026)
{
  const w = createWorld({ players: [{ name: 'P1' }, { name: 'P2' }, { name: 'P3' }, { name: 'P4' }], seed: 11 });
  proposeAlliance(w, 0, 1); acceptAlliance(w, 1, 0);
  ok(allied(w, 0, 1) && !allied(w, 0, 2) && !allied(w, 2, 3), 'bounty test: P1+P2 allied, P3 and P4 at war with everyone');
  const before = w.players.map((p) => p.credits);
  // The owner's example: P1 100k and P2 50k (allies) vs P3 200k vs P4 100k. P3 wins, losing
  // 100k; everyone else is wiped out.
  const per = [
    { id: 0, lost: 100000 }, { id: 1, lost: 50000 }, { id: 2, lost: 100000 }, { id: 3, lost: 100000 }, { id: null, lost: 0 },
  ];
  const b = payBounties(w, per);
  // (2.0: BOUNTY_SHARE 10%, was 20%; the owner's example was at 20%.)
  const B = (x) => Math.floor(x * BOUNTY_SHARE);
  ok(b[0] === B(200000) / 2 && b[1] === B(200000) / 2, `allies with no known value split ${B(200000)} evenly (${b[0]}, ${b[1]})`);
  ok(b[2] === B(250000) && b[3] === B(250000), `P3 and P4 each get ${BOUNTY_SHARE * 100}% of 250,000 (${b[2]}, ${b[3]})`);
  ok(w.players.every((p, i) => p.credits === before[i] + b[i]), 'bounties are paid into credits');
  // Owner, 25 Nov 2026: allies split by the value they brought in, not by survivors. P1 brought
  // 100k and P2 50k; P1 loses everything, P2 nothing: P1 still gets 2/3.
  const v = payBounties(w, [
    { id: 0, value: 100000, lost: 100000 }, { id: 1, value: 50000, lost: 0 }, { id: 2, value: 200000, lost: 60000 },
  ]);
  const pot = 60000 * BOUNTY_SHARE;
  ok(v[0] === Math.floor((pot * 2) / 3) && v[1] === Math.floor(pot / 3), `allies split by value brought in: 2/3 and 1/3 of ${pot} (${v[0]}, ${v[1]})`);
  ok(v[2] === B(100000), `P3 alone gets all of its share of the 100,000 its enemies lost (${v[2]})`);
  const one = payBounties(w, [{ id: 0, value: 0, lost: 0 }, { id: 1, value: 40000, lost: 0 }, { id: 2, value: 1, lost: 50000 }]);
  ok(one[0] === 0 && one[1] === B(50000), 'an ally that brought nothing gets nothing');
  // Militia losses pay too; militia is never paid.
  const m = payBounties(w, [{ id: 2, lost: 0 }, { id: null, lost: 30000 }]);
  ok(m[2] === B(30000) && !(null in m), `killing 30,000 cr of militia pays ${B(30000)}`);
  // Defences razed with the world count as lost.
  const r = payBounties(w, [{ id: 2, lost: 0 }, { id: 3, lost: 1000 }], new Map([[3, 9000]]));
  ok(r[2] === B(10000), 'defences razed after the battle count towards the bounty');
  // Owner, 29 Nov 2026: bounty by what each player destroyed ("tracked by how many ships are destroyed by each
  // player"). P1 + P2 allied vs P3: P1 destroyed 60k of P3, P2 20k, P3 30k of P1.
  const K = (rows) => new Map(rows.map(([k, vs]) => [k, new Map(vs)]));
  const kb = payKillBounties(w, [{ id: 0 }, { id: 1 }, { id: 2 }], K([[0, [[2, 60000]]], [1, [[2, 20000]]], [2, [[0, 30000]]]]));
  ok(kb[0] === B(60000) && kb[1] === B(20000) && kb[2] === B(30000), `each player gets ${BOUNTY_SHARE * 100}% of what they destroyed (${kb[0]}, ${kb[1]}, ${kb[2]})`);
  // Free-for-all: only who did the destroying is paid (the old rule paid everyone at war with the loser).
  const ffa = payKillBounties(w, [{ id: 0 }, { id: 2 }, { id: 3 }], K([[2, [[3, 10000]]]]));
  ok(ffa[2] === B(10000) && ffa[0] === 0 && ffa[3] === 0, `a free-for-all pays only the destroyer (${ffa[0]}, ${ffa[2]}, ${ffa[3]})`);
  const km = payKillBounties(w, [{ id: 2 }, { id: null }], K([[2, [[null, 30000]]], [null, [[2, 5000]]]]));
  ok(km[2] === B(30000) && !(null in km), 'destroying militia pays; militia is never paid');
  // Defences razed with the world go to the new owner's side by what each destroyed of that player;
  // losses nobody caused (cook-offs) to the victim's enemies the same way.
  const kr = payKillBounties(w, [{ id: 0 }, { id: 1 }, { id: 2 }], K([[0, [[2, 60000]]], [1, [[2, 20000]]]]), new Map([[2, 8000]]), new Map([[0, 1000]]), 0);
  ok(kr[0] === B(60000 + 6000) && kr[1] === B(20000 + 2000), `razed defences split 3:1 like the kills (${kr[0]}, ${kr[1]})`);
  ok(kr[2] === B(1000), `a loss nobody's guns caused goes to the enemy (${kr[2]})`);
  // An ally's kills on its ally never pay (the battle doesn't count friendly damage, and the payout checks too).
  const ka = payKillBounties(w, [{ id: 0 }, { id: 1 }], K([[0, [[1, 50000]]]]));
  ok(ka[0] === 0, 'nothing for destroying an ally');
  // A real battle: two allies against one. Every lost ship is shared out among its enemies (or unclaimed);
  // nobody is credited for their own or an ally's ships.
  {
    const ds = { a: makeDesign('destroyer', 3), b: makeDesign('cruiser', 4), c: makeDesign('destroyer', 8) };
    const groups = [{ team: 0, side: 1, owner: 0, design: 'c', n: 40 }, { team: 1, side: 0, owner: 1, design: 'a', n: 25 }, { team: 2, side: 0, owner: 2, design: 'b', n: 12 }];
    const sc = makeBattleScenario(groups, (id) => ds[id], 5, { teams: 3, campOf: [0, 1, 2], camps: 3 });
    sc.hostile = [[0, 1], [0, 2]];
    const bt = new Battle({ designs: sc.designs, ships: sc.ships, seed: 5, maxTime: 600, ...battleOptions(sc) });
    bt.run();
    const res = readBattle(bt, sc);
    let fine = true, lostN = 0, shared = 0;
    for (const g of res.groups) {
      const lost = g.n - g.survived, sum = g.killedBy.reduce((a, x) => a + x, 0) + g.unclaimed;
      lostN += lost; shared += g.killedBy.reduce((a, x) => a + x, 0);
      if (Math.abs(sum - lost) > 0.02 * Math.max(1, lost)) fine = false;
      if (g.killedBy[g.team] > 0) fine = false;
      if (g.team !== 0 && g.killedBy[3 - g.team] > 0) fine = false; // teams 1 and 2 are allies
    }
    ok(lostN > 10 && fine, `real battle: ${lostN} lost ships each shared out among their enemies (${shared.toFixed(1)} credited), none to themselves or allies`);
  }
  // A defence is worth its full block price.
  const dd = { ...makeDesign('frigate', 5), name: 'Wall' };
  for (let i = 0; i < dd.cells.length; i++) if (dd.cells[i] === BT.THRUSTER) dd.cells[i] = BT.ARMOR;
  const did = registerDesign(w, 2, dd, true);
  ok(worthOf(w, did) === designCost(dd) && w.designs[did].cost === defensePrice(dd), 'defences: worth = block price, cost = build price');
  ok(fleetValue(w, { [did]: 3 }) === 3 * designCost(dd), 'hull value counts defences at block price');
  delete w.designs[did].worth; upgradeWorld(w);
  ok(w.designs[did].worth === designCost(dd), 'old saves get each design\'s worth when loaded');
  // Gifts.
  const c0 = w.players[2].credits, c1 = w.players[0].credits;
  ok(giveCredits(w, 2, 0, 1234.9).ok && w.players[2].credits === c0 - 1234 && w.players[0].credits === c1 + 1234, 'gift moves whole credits');
  ok(!giveCredits(w, 2, 0, w.players[2].credits + 1).ok, 'cannot send more than you have');
  ok(!giveCredits(w, 2, 0, 0).ok && !giveCredits(w, 2, 0, -5).ok && !giveCredits(w, 2, 0, 'x').ok, 'gift must be at least 1');
  ok(!giveCredits(w, 2, 2, 10).ok && !giveCredits(w, 2, 9, 10).ok, 'no gifts to yourself or nobody');
  ok(w.log.some((e) => e.gift && e.gift.from === 2 && e.gift.amount === 1234), 'gifts are logged');
}

// ---- 2.0: the fleet brain (owner, 18 Nov 2026)
const lanePlanHours = (W, a, b, d) => { const A = W.planets[a], B = W.planets[b]; return Math.hypot(A.x - B.x, A.y - B.y) / laneSpeed(travelSpeed(W.designs[d].speed)); };
{
  const fake = (W) => (scen) => {
    // Stand-in battle: the side worth most wins and keeps what's left after the others' worth.
    const val = {};
    for (const g of scen.groups) val[g.team] = (val[g.team] || 0) + g.n * worthOf(W, g.design);
    const teams = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a] || a - b);
    const top = teams[0], rest = teams.slice(1).reduce((x, t) => x + val[t], 0), keep = Math.max(0, 1 - rest / val[top]);
    return { groups: scen.groups.map((g) => ({ ...g, survived: g.team === top ? Math.floor(g.n * keep) : 0 })), routed: [], seconds: 60 };
  };
  const lanes = (W) => laneMap(W.lanes);
  const w = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 21 });
  ok(w.auto, '2.0 worlds have the fleet brain on');
  const home = w.players[0].home, H = w.planets[home];
  w.players[0].credits = 1e7;
  const d1 = { ...makeDesign('destroyer', 3), name: 'One' }, d2 = { ...makeDesign('frigate', 4), name: 'Two' };
  const y1 = buildShipyard(w, 0, home, d1).yard, y2 = buildShipyard(w, 0, home, d2).yard;
  ok(y1.next === y2.next, 'both shipyards on a world build at the same moment');
  const nb = nextHop(w, home, 0);
  ok(nb && lanes(w).get(home).has(nb.hop) && w.planets[nb.target].owner === null, 'the nearest target along the lanes is a militia world');
  const t1 = y1.next;
  runWorld(w, t1, null);
  const out = w.fleets.filter((f) => f.owner === 0);
  ok(out.length === 1 && out[0].ships[y1.design] === SHIPS_PER_BUILD && out[0].ships[y2.design] === SHIPS_PER_BUILD, 'everything built there leaves at once, as one fleet');
  ok(out[0].legs.length === 1 && out[0].legs[0].lane && out[0].to === nb.hop && out[0].depart === t1, '…one hyperlane hop, to the nearest enemy');
  ok(!countShipsT(shipsAt(H, 0)), 'nothing is left sitting at home');
  // Destinations: any world; fleets head there along the lanes.
  const far = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(b.x - H.x, b.y - H.y) - Math.hypot(a.x - H.x, a.y - H.y))[0];
  ok(!setDestination(w, 1, home, far.id).ok && !setDestination(w, 0, home, home).ok, 'only the owner sets it, and not to the world itself');
  ok(setDestination(w, 0, home, far.id).ok && H.dest.to === far.id, 'destination set');
  const toFar = nextHop(w, home, 0, far.id);
  ok(toFar && lanes(w).get(home).has(toFar.hop) && toFar.target === far.id, 'the route to it goes along the lanes');
  runWorld(w, y1.next, null);
  const f2 = w.fleets.find((f) => f.owner === 0 && f.depart === w.clock);
  ok(f2 && f2.goal === far.id && f2.to === toFar.hop, 'the next fleet heads for the destination');
  ok(setDestination(w, 0, home, null).ok && !H.dest, 'cleared');
  const mine = w.planets.filter((p) => p.owner === 0).map((p) => p.id);
  ok(destinationAll(w, 0, far.id).n === mine.length && destinationAll(w, 0, far.id, false).n === mine.length, 'send every world\'s fleets here, and stop');
  // Pinned: an enemy fleet heading here keeps new ships at home; they leave once it's gone.
  w.fleets = []; w.sieges = [];
  const bHome = w.players[1].home;
  w.planets.find((p) => p.id === nb.hop).owner = 1;
  const bd = registerDesign(w, 1, { ...makeDesign('destroyer', 9), name: 'Raider' });
  const raid = { id: 990001, owner: 1, ships: { [bd]: 3 }, from: nb.hop, to: home, legs: [{ from: nb.hop, to: home, lane: true, hours: 50, at: w.clock + 50 * HOUR_MS }], leg: 0, next: w.clock + 50 * HOUR_MS, wait: null, speed: 1, retreat: false, depart: w.clock - 1, arrive: w.clock + 50 * HOUR_MS };
  w.fleets.push(raid);
  ok(pinned(w, H, 0) && !pinned(w, H, 1), 'an enemy fleet heading here pins the world (for its owner)');
  runWorld(w, y1.next, null);
  ok(countShipsT(shipsAt(H, 0)) === 2 * SHIPS_PER_BUILD && !w.fleets.some((f) => f.owner === 0), 'new ships stay to defend it');
  const others = w.fleets.filter((f) => f !== raid);
  ok(!others.length, 'and nothing else of ours moved');
  w.fleets = w.fleets.filter((f) => f !== raid);
  dispatchAll(w);
  ok(!countShipsT(shipsAt(H, 0)) && w.fleets.some((f) => f.owner === 0), 'threat gone: they leave');
  // Retreat targets and fighting are checked in the game below; tie-break: two fleets launching at
  // each other's worlds along one lane at the same moment, the one arriving later turns back.
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 22 });
    const [a, b] = t.lanes.find(([x, y]) => t.planets[x].home < 0 && t.planets[y].home < 0);
    for (const P of t.planets) { P.owner = P.id === b ? 1 : 0; P.garrison = []; }
    const fast = registerDesign(t, 0, { ...makeDesign('corvette', 3), name: 'Fast' }), slow = registerDesign(t, 1, { ...makeDesign('titan', 3), name: 'Slow' });
    ok(t.designs[fast].speed > t.designs[slow].speed, 'tie-break test: a fast fleet and a slow one');
    t.planets[a].garrison.push({ owner: 0, design: fast, n: 4 });
    t.planets[b].garrison.push({ owner: 1, design: slow, n: 4 });
    // Make each side's nearest target the other's world.
    for (const P of t.planets) if (P.id !== a && P.id !== b) P.owner = 0;
    t.planets[b].dest = { to: a, owner: 1 }; // B goes for A's world, along the same lane
    ok(nextHop(t, a, 0).hop === b && nextHop(t, b, 1, a).hop === a, 'each heads straight for the other along one lane');
    for (const first of [a, b]) {
      // Both leave at the same moment; whichever world is handled first, the result is the same.
      const tt = structuredClone(t), F = tt.planets[first], other = tt.planets[first === a ? b : a];
      const held = other.garrison; other.garrison = [];
      dispatchAll(tt);
      other.garrison = held;
      dispatchAll(tt);
      const fa = tt.fleets.filter((f) => f.owner === 0), fb = tt.fleets.filter((f) => f.owner === 1);
      ok(F && fa.length === 1 && fa[0].to === b && !fb.length && countShipsT(shipsAt(tt.planets[b], 1)) === 4, `the fast fleet goes, the slow one turns back to defend (${first === a ? 'A' : 'B'} handled first)`);
    }
  }
  // Orders are kept, and fleets that fought together split up again (owner, 18 Nov 2026).
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 23 });
    const W = t.players[0].home, P = t.planets[W];
    for (const Q of t.planets) if (Q.owner === null) Q.owner = 0;
    const nb = [...lanes(t).get(W)];
    const G = nb[0], D = nb[1] ?? nb[0];
    const mine = registerDesign(t, 0, { ...makeDesign('destroyer', 5), name: 'Mine' });
    const bd = registerDesign(t, 1, { ...makeDesign('destroyer', 9), name: 'Raider' });
    P.dest = { to: D, owner: 0 };
    // A fleet heading for G passes through W while an enemy fleet is on its way to W.
    const raid = { id: 990101, owner: 1, ships: { [bd]: 3 }, from: G, to: W, legs: [{ from: G, to: W, lane: true, hours: 50, at: t.clock + 50 * HOUR_MS }], leg: 0, next: t.clock + 50 * HOUR_MS, wait: null, speed: 1, retreat: false, depart: t.clock - 1, arrive: t.clock + 50 * HOUR_MS };
    t.fleets.push(raid);
    const f = { id: 990102, owner: 0, ships: { [mine]: 4 }, from: nb.at(-1), to: W, legs: [{ from: nb.at(-1), to: W, lane: true, hours: 1, at: t.clock }], leg: 0, next: t.clock, wait: null, speed: 1, retreat: false, depart: t.clock - HOUR_MS, arrive: t.clock, goal: G };
    t.fleets.push(f);
    addShips(P, 0, mine, 5); // ships built here (no orders of their own)
    runWorld(t, t.clock, null);
    const st = P.garrison.filter((x) => x.owner === 0);
    ok(st.length === 2 && st.some((x) => x.goal === G && x.n === 4) && st.some((x) => x.goal === undefined && x.n === 5), 'a fleet that stays to defend keeps its own orders, apart from the ships built there');
    // The threat goes: they leave as two fleets, each with its own orders.
    t.fleets = t.fleets.filter((x) => x !== raid);
    dispatchAll(t);
    const out = t.fleets.filter((x) => x.owner === 0);
    ok(out.length === (G === D ? 1 : 2), `then they split up by where they're going (${out.length} fleets)`);
    ok(out.some((x) => x.goal === G && x.ships[mine] >= 4) && out.some((x) => x.goal === D && x.ships[mine] >= 5), 'the passing fleet still heads for its own goal; the new ships take the world\'s destination');
  }
  // No arriving late to a siege; after a successful defence the defender moves first (owner).
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 24 });
    const [a, b] = t.lanes.find(([x, y]) => t.planets[x].home < 0 && t.planets[y].home < 0);
    for (const Q of t.planets) { Q.owner = Q.id === b ? 1 : 0; Q.garrison = []; }
    const fast = registerDesign(t, 0, { ...makeDesign('corvette', 3), name: 'Fast' }), def = registerDesign(t, 1, { ...makeDesign('destroyer', 4), name: 'Guard' });
    const hop = lanePlanHours(t, a, b, fast);
    // A siege at b by A, its battle sooner than a fresh fleet from a could get there.
    const lead = { id: 990201, owner: 0, ships: { [fast]: 2 }, from: a, to: b, legs: [{ from: a, to: b, lane: true, hours: hop, at: t.clock }], leg: 0, next: Infinity, wait: 990202, speed: 1, retreat: false, depart: t.clock - 1, arrive: t.clock };
    t.fleets.push(lead);
    t.sieges.push({ id: 990202, planet: b, leader: 0, fleets: [lead.id], startsAt: t.clock + Math.round(hop * HOUR_MS / 2), against: 1 });
    t.planets[b].garrison.push({ owner: 1, design: def, n: 10 });
    t.planets[a].garrison.push({ owner: 0, design: fast, n: 3 });
    t.planets[a].dest = { to: b, owner: 0 };
    dispatchAll(t);
    ok(countShipsT(shipsAt(t.planets[a], 0)) === 3 && holdReason(t, t.planets[a], 0, { [fast]: 3 }, b) === 'siege', 'a fleet that would arrive after the battle starts waits instead');
    const s0 = t.sieges[0];
    s0.startsAt = t.clock + Math.round(hop * HOUR_MS) + 60000;
    dispatchAll(t);
    ok(!countShipsT(shipsAt(t.planets[a], 0)) && t.fleets.some((x) => x.owner === 0 && x.from === a && x.to === b && x.wait == null), 'one that gets there in time sets off and joins');
    // Now B defends (stand-in battle: the bigger side wins) with A's next fleet waiting at a: B strikes first.
    t.fleets = t.fleets.filter((x) => x === lead); s0.startsAt = t.clock + Math.round(hop * HOUR_MS / 2);
    t.planets[a].garrison.push({ owner: 0, design: fast, n: 3 });
    delete t.planets[a].dest;
    t.planets[b].dest = { to: a, owner: 1 }; // B strikes back along the same lane
    runWorld(t, s0.startsAt, fake(t));
    ok(t.planets[b].owner === 1, 'B held its world');
    const counter = t.fleets.find((x) => x.owner === 1 && x.from === b && x.to === a);
    ok(counter && countShipsT(shipsAt(t.planets[a], 0)) === 3 && !t.fleets.some((x) => x.owner === 0 && x.from === a && !x.retreat), 'the successful defender strikes back first; A\'s waiting ships stay to meet it');
  }
  // Fleets already on their way turn back if they'd get there after the battle starts (owner).
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 25 });
    const [a, b] = t.lanes.find(([x, y]) => t.planets[x].home < 0 && t.planets[y].home < 0);
    for (const Q of t.planets) { Q.owner = Q.id === b ? 1 : 0; Q.garrison = []; }
    const sh = registerDesign(t, 0, { ...makeDesign('destroyer', 3), name: 'Ship' });
    const hop = lanePlanHours(t, a, b, sh);
    const mk = (id, leftAgo, n, H = hop) => { const at = t.clock - Math.round(leftAgo * HOUR_MS) + Math.round(H * HOUR_MS); return { id, owner: 0, ships: { [sh]: n }, from: a, to: b, legs: [{ from: a, to: b, lane: true, hours: H, at }], leg: 0, next: at, wait: null, speed: 1, retreat: false, depart: at - Math.round(H * HOUR_MS), arrive: at, goal: null }; };
    const first = mk(990301, hop, 2); // arriving now: starts the siege
    const soon = mk(990302, hop - 1, 3); // an hour out: in time for a 3-hour hold
    const slowH = Math.max(hop, 6); // 11 Dec 2026: ships are 1.5× faster on the map, so this lane's hop can be under the hold
    const late = mk(990303, 0.25 * slowH, 4, slowH); // just left on a long trip: would be far too late
    t.fleets.push(first, soon, late);
    ok(HOLD_MS === 3 * HOUR_MS, 'sieges hold for 3 hours');
    const before = fleetPosition(t.planets, late, t.clock);
    runWorld(t, t.clock, null);
    const s = t.sieges[0];
    ok(s && s.planet === b && first.wait === s.id, 'the first fleet starts a siege');
    ok(soon.to === b && soon.turned == null, 'a fleet that gets there in time carries on');
    ok(late.to === a && late.turned === b, 'one that would arrive after the battle starts turns back');
    const now = fleetPosition(t.planets, late, t.clock);
    ok(Math.hypot(now.x - before.x, now.y - before.y) < 1e-3, 'it turns round where it is');
    ok(Math.abs(late.next - t.clock - 0.25 * slowH * HOUR_MS) < 2, 'the way back takes as long as it had flown');
    runWorld(t, late.next, null);
    ok(!t.fleets.includes(late) && countShipsT(shipsAt(t.planets[a], 0)) === 4 && holdReason(t, t.planets[a], 0, { [sh]: 4 }) === 'siege', 'back home it waits for the battle to end');
  }
  // A fleet with no orders that would be late for a battle goes for another target only if that's
  // sooner than waiting for the battle and then going there (owner, 18 + 19 Nov 2026); one heading
  // for its own destination always waits.
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 26 });
    const lm = lanes(t);
    const a = t.planets.find((P) => P.home < 0 && (lm.get(P.id)?.size || 0) >= 2).id;
    const [b, c] = [...lm.get(a)].map((id) => ({ id, d: Math.hypot(t.planets[id].x - t.planets[a].x, t.planets[id].y - t.planets[a].y) })).sort((x, y) => x.d - y.d).map((x) => x.id);
    for (const Q of t.planets) { Q.owner = Q.id === b || Q.id === c ? 1 : 0; Q.garrison = []; }
    const sh = registerDesign(t, 0, { ...makeDesign('destroyer', 3), name: 'Ship' });
    const tripH = (id) => Math.hypot(t.planets[id].x - t.planets[a].x, t.planets[id].y - t.planets[a].y) / laneSpeed(travelSpeed(fleetSpeed(t, { [sh]: 5 })));
    ok(tripH(c) < 1.9 * tripH(b) && tripH(c) > tripH(b), `redirect test map: c is a bit further than b (${tripH(b).toFixed(2)} h, ${tripH(c).toFixed(2)} h)`);
    const siege = { id: 990401, planet: b, leader: 0, fleets: [], startsAt: t.clock + 60000, against: 1 };
    t.sieges.push(siege);
    ok(nextHop(t, a, 0).hop === b, 'redirect test: the nearest target is the besieged world');
    t.planets[a].garrison.push({ owner: 0, design: sh, n: 5 });
    dispatchAll(t);
    ok(!t.fleets.length && countShipsT(shipsAt(t.planets[a], 0)) === 5 && holdReason(t, t.planets[a], 0, { [sh]: 5 }) === 'siege', 'late by a little: it waits for the battle rather than going further');
    siege.startsAt = t.clock + Math.round(0.9 * tripH(b) * HOUR_MS);
    dispatchAll(t);
    ok(t.fleets.some((f) => f.owner === 0 && f.from === a && f.to === c) && !countShipsT(shipsAt(t.planets[a], 0)), 'late by a lot: it goes for the next nearest target, which it reaches sooner');
    siege.startsAt = t.clock + 60000;
    t.fleets = [];
    t.planets[a].garrison.push({ owner: 0, design: sh, n: 5, goal: b });
    dispatchAll(t);
    ok(!t.fleets.length && countShipsT(shipsAt(t.planets[a], 0)) === 5 && holdReason(t, t.planets[a], 0, { [sh]: 5 }, b) === 'siege', 'a fleet heading for its own destination waits for the battle there');
    t.planets[c].owner = 0;
    t.planets[a].garrison = [{ owner: 0, design: sh, n: 5 }];
    dispatchAll(t);
    ok(!t.fleets.length && holdReason(t, t.planets[a], 0, { [sh]: 5 }) === 'siege', 'with nothing else in reach it waits too');
  }
  // 2.0 retreats through normal space go at lane speed (owner, 5 Dec 2026; half until then, 10× slower before 19 Nov).
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 26 });
    const lm = lanes(t);
    const sh = registerDesign(t, 0, { ...makeDesign('destroyer', 3), name: 'Ship' });
    const a = t.planets[0].id, far = t.planets.find((P) => P.id !== a && !lm.get(a).has(P.id)).id;
    const r = retreatPlan(t, 0, a, far, { [sh]: 5 });
    const dist = Math.hypot(t.planets[far].x - t.planets[a].x, t.planets[far].y - t.planets[a].y);
    const lane = laneSpeed(travelSpeed(fleetSpeed(t, { [sh]: 5 })));
    ok(r.ok && r.legs.length === 1 && !r.legs[0].lane && Math.abs(r.hours - dist / lane) < 1e-9, 'a retreat through normal space takes the hyperlane time for that distance');
  }
  // Waiting for a battle, it first moves up to the friendly world next to it (owner, 19 Nov 2026).
  {
    const t = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 26 });
    const lm = lanes(t);
    let a = -1, m = -1, b = -1;
    for (const P of t.planets) for (const q of lm.get(P.id) || []) for (const r of lm.get(q) || [])
      if (a < 0 && r !== P.id && !lm.get(P.id).has(r)) { a = P.id; m = q; b = r; }
    for (const Q of t.planets) { Q.owner = Q.id === b ? 1 : 0; Q.garrison = []; }
    const sh = registerDesign(t, 0, { ...makeDesign('destroyer', 3), name: 'Ship' });
    t.sieges.push({ id: 990501, planet: b, leader: 1, fleets: [], startsAt: t.clock + 60000, against: 0 });
    t.planets[a].garrison.push({ owner: 0, design: sh, n: 5 });
    dispatchAll(t);
    const went = t.fleets.find((f) => f.owner === 0 && f.from === a);
    ok(went && went.to !== b && lm.get(went.to).has(b), 'two worlds from a battle it would miss, it moves up next to it');
    m = went.to;
    t.fleets = [];
    t.planets[a].garrison = [];
    t.planets[m].garrison = [{ owner: 0, design: sh, n: 5 }];
    dispatchAll(t);
    ok(!t.fleets.length && countShipsT(shipsAt(t.planets[m], 0)) === 5 && holdReason(t, t.planets[m], 0, { [sh]: 5 }) === 'siege', 'next to it, it waits for the battle');
  }
  // A whole game with stand-in battles: hyperlanes only, never a swap, the front moves both ways.
  {
    const g = create2World({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], seed: 5 });
    for (const pl of g.players) { pl.credits = 1e6; buildShipyard(g, pl.id, pl.home, { ...makeDesign('destroyer', 3 + pl.id), name: `D${pl.id}` }); }
    const lm = laneMap(g.lanes);
    let swaps = 0, offLane = 0, changes = 0, idle = 0, hops = 0;
    const owners0 = g.planets.map((p) => p.owner);
    let prev = owners0.slice();
    const res = fake(g);
    for (let t = 0; t <= 96 * HOUR_MS; t += HOUR_MS / 4) {
      runWorld(g, t, res);
      for (const f of g.fleets) {
        if (f.wait != null) continue;
        const L = f.legs[f.leg];
        if (!f.retreat && (!L.lane || !lm.get(L.from)?.has(L.to))) offLane++;
        if (!f.retreat) hops++;
        for (const e of g.fleets) if (e !== f && e.wait == null && !f.retreat && !e.retreat && e.owner !== f.owner && !allied(g, e.owner, f.owner)) {
          const M = e.legs[e.leg];
          if (M.from === L.to && M.to === L.from) swaps++;
        }
      }
      for (const P of g.planets) for (const x of P.garrison) {
        if (x.owner === null || g.designs[x.design].fixed || !allied(g, x.owner, P.owner)) continue;
        const goal = x.goal === undefined ? (P.dest?.to ?? null) : x.goal;
        if (!holdReason(g, P, x.owner, { [x.design]: x.n }, goal)) idle++;
      }
      g.planets.forEach((P, i) => { if (P.owner !== prev[i] && prev[i] !== null) changes++; });
      prev = g.planets.map((p) => p.owner);
    }
    ok(hops > 0 && !offLane, `fleets only move along hyperlanes (${hops} fleet-quarter-hours, ${offLane} off-lane)`);
    ok(!swaps, `no two enemy fleets ever fly past each other on a lane (${swaps})`);
    ok(!idle, `no ship sits at a world without a reason: pinned, waiting for a siege, or nothing to fight (${idle})`);
    ok(g.planets.filter((p) => p.owner === null).length < owners0.filter((o) => o === null).length / 2, 'militia worlds get taken');
    ok(changes >= 4, `player worlds change hands (${changes} times in 4 days)`);
  }

  // Turn-taking (owner, 19 Nov 2026): a world that beat off an attack can't be attacked from the same
  // world again until it attacks back (or one of them changes hands).
  {
    const g = create2World({ players: [1, 2, 3, 4].map((k) => ({ name: `Bot ${k}`, bot: true })), seed: 8 });
    const res = fake(g);
    let bad = 0, locksMade = 0, lifted = 0, prevLocks = [], tooOld = 0;
    for (let t = 0; t <= 72 * HOUR_MS; t += HOUR_MS / 12) {
      runWorld(g, t, res);
      for (const f of g.fleets) {
        const L = f.legs[f.leg];
        if (!L || f.retreat || f.wait != null || f.depart == null) continue;
        const P = g.planets[L.to];
        if (allied(g, f.owner, P.owner)) continue;
        if (g.locks.some((l) => l.from === L.from && l.to === L.to && l.by === f.owner && l.at < f.depart)) bad++;
      }
      const key = (l) => `${l.from}>${l.to}>${l.by}`;
      const now = new Set(g.locks.map(key)), was = new Set(prevLocks.map(key));
      for (const k of now) if (!was.has(k)) locksMade++;
      for (const l of prevLocks) if (!now.has(key(l)) && g.planets[l.from].owner === l.by && g.planets[l.to].owner === l.def) lifted++;
      prevLocks = g.locks.map((l) => ({ ...l }));
      for (const l of g.locks) if (g.clock - l.at > LOCK_HOURS * HOUR_MS) tooOld++;
    }
    ok(!tooOld, `no lock lasts longer than ${LOCK_HOURS} hours (${tooOld} seen)`);
    ok(locksMade > 5, `beaten-off attacks lock the lane (${locksMade} locks in 3 days)`);
    ok(!bad, `no fleet sets off along a locked lane (${bad})`);
    ok(lifted > 0, `a lock lifts when the defender strikes back (${lifted} times)`);
    // By hand: nextHop avoids a locked target, and capture clears the lock.
    const h = create2World({ players: [{ name: 'A' }, { name: 'B' }], seed: 21 });
    const a = h.players[0].home;
    const nb = nextHop(h, a, 0);
    h.planets[nb.target].owner = 1;
    const first = nextHop(h, a, 0);
    h.locks.push({ from: a, to: first.hop, by: 0, def: h.planets[first.hop].owner, at: 0 });
    const second = nextHop(h, a, 0);
    ok(!second || second.hop !== first.hop, 'a locked neighbour is not attacked');
    // Locks run out (owner, 2 Dec 2026: a world that never struck back stayed safe for good).
    h.locks = [];
    const t0 = h.clock, until = t0 + 2 * HOUR_MS;
    h.locks.push({ from: a, to: first.hop, by: 0, def: h.planets[first.hop].owner, at: t0, until });
    ok(dueEvent(h, until)?.kind === 'unlock' || dueEvent(h, until)?.at < until, 'the lock running out is an event');
    runWorld(h, until - 1, () => { throw new Error('no battle expected'); });
    ok(isLocked(h, a, first.hop, 0), 'the lock holds until its time is up');
    runWorld(h, until, () => { throw new Error('no battle expected'); });
    ok(!h.locks.length && !isLocked(h, a, first.hop, 0), 'then it is gone');
    const again = nextHop(h, a, 0);
    ok(again && again.hop === first.hop, 'and the world may attack its neighbour again');
    // A lock saved before this change gets its time from when it was made.
    h.locks.push({ from: a, to: first.hop, by: 0, def: h.planets[first.hop].owner, at: h.clock - HOUR_MS });
    upgradeWorld(h);
    ok(h.locks[0].until === h.locks[0].at + LOCK_HOURS * HOUR_MS, 'old saves: locks get a time limit from when they were made');
  }

  // Bots (owner, 18 Nov 2026): the server spends their credits; they expand, defend and refuse alliances.
  {
    const g = create2World({ players: [{ name: 'Ann' }, { name: 'Bot 1', bot: true }, { name: 'Bot 2', bot: true }, { name: 'Bot 3', bot: true }], seed: 8 });
    ok(g.players[1].bot && !g.players[0].bot && g.players[1].claimed, 'createWorld marks bot seats');
    // Double income for bots (owner, 22 Nov 2026).
    {
      const e = create2World({ players: [{ name: 'Ann' }, { name: 'Bot 1', bot: true }], seed: 8 });
      const c0 = e.players.map((p) => p.credits);
      advanceTo(e, HOUR_MS);
      const gain = e.players.map((p, i) => p.credits - c0[i]);
      ok(Math.abs(gain[1] - 2 * gain[0]) < 1e-6 && gain[0] === HOME_INCOME, `bots earn double: ${gain[0]} vs ${gain[1]} cr in an hour`);
      ok(incomeOf(e, 1) === 2 * incomeOf(e, 0), 'and their income shows doubled');
    }
    proposeAlliance(g, 0, 1);
    const res = fake(g);
    let defOrders = 0;
    const seenJobs = new Set();
    const worlds0 = [1, 2, 3].map((b) => g.planets.filter((P) => P.owner === b).length);
    for (let t = 0; t <= 72 * HOUR_MS; t += HOUR_MS / 4) {
      runWorld(g, t, res);
      for (const j of g.jobs) if (j.kind === 'defence' && g.players[j.owner].bot && !seenJobs.has(j.id)) { seenJobs.add(j.id); defOrders++; }
    }
    ok(!proposalsFor(g, 1).length && !allied(g, 0, 1), 'a bot turns down alliance proposals');
    ok(g.log.filter((e) => /shipyard/i.test(e.text) && /^Bot/.test(e.text)).length >= 6, 'bots buy shipyards');
    const worlds = [1, 2, 3].map((b) => g.planets.filter((P) => P.owner === b).length);
    ok(worlds.some((n, i) => n > worlds0[i]), `bots take worlds (${worlds0.join('/')} → ${worlds.join('/')})`);
    // Defences take 5 minutes, so a job can come and go between the 15-minute samples (13 Dec 2026: it did, after the
    // weapon prices changed the game's course): count what the bots recorded ordering too.
    defOrders += [1, 2, 3].reduce((a, b) => a + Object.keys(g.players[b].botDef || {}).length, 0);
    ok(defOrders > 0, `bots build defences when an enemy is coming (${defOrders} orders)`);
    ok(g.players.filter((p) => p.bot).every((p) => p.eliminated || p.credits >= 0), 'bots never go into debt');
    ok(g.players[0].credits > 0 && !g.log.some((e) => /^Ann (started|bought)/.test(e.text)), 'the person\'s credits are left alone');
    // makeBot: an open seat becomes "Bot N" and starts playing.
    const h = create2World({ players: [{ name: 'Ann' }, { name: 'Player 2', open: true }], seed: 3 });
    ok(makeBot(h, 1).ok && h.players[1].name === 'Bot 1' && h.players[1].bot && h.players[1].claimed, 'an open seat can be made a bot');
    ok(!makeBot(h, 1).ok, 'only once');
    runWorld(h, 2 * HOUR_MS, fake(h));
    ok(h.planets.some((P) => P.owner === 1 && P.yards.length), 'the new bot buys a shipyard');
  }
}

// Militia worth NEUTRAL_GARRISON_BASE + 12 h of income (owner, 22 Nov 2026: "enough for 1.5 attacks";
// a starting player's first siege brings ~20–30k).
{
  const { NEUTRAL_GARRISON_BASE, NEUTRAL_GARRISON_HOURS } = await import('../src/shared/economy.js');
  const m = createWorld({ players: [{ name: 'Ann' }, { name: 'Ben' }, { name: 'Cy' }, { name: 'Di' }], seed: 31 });
  const mil = m.planets.filter((P) => P.owner === null);
  ok(mil.length > 10, 'the galaxy has militia worlds');
  for (const P of mil) {
    const budget = NEUTRAL_GARRISON_BASE + P.income * NEUTRAL_GARRISON_HOURS;
    const worth = P.garrison.reduce((s, g) => s + g.n * m.designs[g.design].cost, 0);
    const cheapest = Math.min(...P.garrison.map((g) => m.designs[g.design].cost));
    ok(worth <= budget && worth > budget - cheapest * 3, `militia at ${P.name} is worth ${worth} of its ${budget} (base + ${NEUTRAL_GARRISON_HOURS} h of income)`);
  }
}

// Income = base + a share per hyperlane (owner, 22 Nov 2026: more lanes, harder to hold, worth more).
{
  const { planetIncome, PLANET_INCOME_BASE, PLANET_INCOME_PER_LANE } = await import('../src/shared/economy.js');
  for (const players of [2, 5, 8]) {
    const m = createWorld({ players: Array.from({ length: players }, (_, i) => ({ name: 'P' + i })), seed: 12 });
    const deg = new Map(m.planets.map((P) => [P.id, 0]));
    for (const [a, b] of m.lanes) { deg.set(a, deg.get(a) + 1); deg.set(b, deg.get(b) + 1); }
    const bad = m.planets.filter((P) => P.home < 0 && P.income !== planetIncome(deg.get(P.id)));
    ok(!bad.length, `${players} players: every world pays ${PLANET_INCOME_BASE} + ${PLANET_INCOME_PER_LANE} per hyperlane`);
    ok(m.planets.filter((P) => P.home >= 0).every((P) => P.income === HOME_INCOME), 'home worlds keep the home income');
  }
}

// ---- Enemies never start mixed together (owner, 26 Nov 2026): Ann at war with everyone, Bo allied with
// Cy and Di, Cy and Di allied only with Bo (so at war with each other). At Bo's world Cy's and Di's
// ships both defended it and started mixed with Bo's, then fought each other at point blank.
{
  const names = ['Ann', 'Bo', 'Cy', 'Di'];
  const closest = {};
  for (const holder of [0, 1, 2]) {
    const w = createWorld({ players: names.map((name) => ({ name })), seed: 91 });
    const [A, B, C, D] = w.players.map((p) => p.id);
    for (const [x, y] of [[B, C], [B, D]]) { proposeAlliance(w, x, y); acceptAlliance(w, y, x); }
    ok(allied(w, B, C) && allied(w, B, D) && !allied(w, C, D) && !allied(w, A, B), 'Bo+Cy, Bo+Di, Cy and Di at war, Ann alone');
    const des = [A, B, C, D].map((k) => { w.players[k].credits = 1e8; return buildShipyard(w, k, w.players[k].home, { ...makeDesign('destroyer', 30), name: `Ship ${names[k]}` }).yard.design; });
    for (const P of w.planets) for (const y of P.yards) y.next = Infinity;
    for (const P of w.planets) P.garrison = [];
    const T = w.planets[w.players[holder].home];
    const defenders = [A, B, C, D].filter((k) => k === holder || allied(w, k, holder));
    T.garrison = defenders.map((k) => ({ owner: k, design: des[k], n: 25 }));
    const stage = w.planets.filter((p) => p.home < 0).sort((p, q) => Math.hypot(p.x - T.x, p.y - T.y) - Math.hypot(q.x - T.x, q.y - T.y))[0];
    const atk = [A, B, C, D].filter((k) => !defenders.includes(k));
    stage.owner = atk[0]; stage.garrison = atk.map((k) => ({ owner: k, design: des[k], n: 25 }));
    for (const k of atk) ok(sendFleet(w, k, stage.id, T.id, { [des[k]]: 25 }, { lanes: false }).ok, 'attack launched');
    runWorld(w, Math.max(...w.fleets.map((f) => f.arrive)), resolve);
    const sg = siegeAt(w, T.id)[0];
    ok(sg, 'a siege at the world');
    const plan = planEvent(w, { kind: 'siege', siege: sg });
    const sc = plan.battle, own = sc.groups.flatMap((g) => Array.from({ length: g.n }, () => g.owner));
    let near = Infinity;
    for (let i = 0; i < sc.ships.length; i++) for (let j = i + 1; j < sc.ships.length; j++) {
      if (own[i] === own[j] || allied(w, own[i], own[j])) continue;
      near = Math.min(near, Math.hypot(sc.ships[i].x - sc.ships[j].x, sc.ships[i].y - sc.ships[j].y));
    }
    closest[names[holder]] = Math.round(near);
    ok(near > 150, `at ${names[holder]}'s world no two enemies start within 150 blocks (closest ${near.toFixed(0)})`);
  }
  // Every player has a spot of their own (owner, 26 Nov 2026), and start positions work in each: Front nearest
  // the other side, then Middle, then Back; Top / Bottom flank on the right wings (designer top, nose to the enemy).
  // Since 2 Dec 2026 the world's camp is on the right (angle 0), the biggest attacker on the left (angle π) and other
  // attackers round the world on its wings, each facing the world.
  const places = ['front', 'middle', 'back', 'top', 'bottom', 'auto'], base = makeDesign('destroyer', 4), pd = {};
  for (const p of places) pd[p] = { ...base, place: p === 'auto' ? undefined : p };
  for (const nC of [3, 4, 6]) {
    const groups = [];
    for (let t = 0; t < nC; t++) for (const p of places) groups.push({ team: t, side: t ? 0 : 1, owner: t, design: p, n: 8 });
    const sc = makeBattleScenario(groups, (id) => pd[id], 7, { teams: nC, campOf: [...Array(nC).keys()], camps: nC });
    for (let t = 0; t < nC; t++) {
      const first = sc.ships[sc.groups.find((g) => g.team === t).start], a = first.a, phi = a + Math.PI, st = {};
      for (const g of sc.groups.filter((g) => g.team === t)) {
        const sh = sc.ships.slice(g.start, g.start + g.n), mean = (f) => sh.reduce((q, x) => q + f(x), 0) / sh.length;
        st[g.design] = { out: mean((x) => x.x * Math.cos(phi) + x.y * Math.sin(phi)), top: mean((x) => x.x * Math.sin(a) - x.y * Math.cos(a)) };
      }
      ok(st.front.out < st.middle.out && st.middle.out < st.back.out, `${nC} camps, camp ${t}: Front, Middle, Back in order`);
      ok(st.top.top > st.auto.top + 30 && st.bottom.top < st.auto.top - 30, `${nC} camps, camp ${t}: flanks on the right wings`);
    }
  }
  console.log(`  enemies apart at the start (closest enemy pair, blocks): ${Object.entries(closest).map(([k, v]) => `${k}'s world ${v}`).join(', ')}`);
  // The biggest attacker and the world's side face each other as in a 1v1 (owner, 2 Dec 2026: at Lyradis
  // flamesoldier's fleet, there to help the defender, took a slot round the circle and BigDogSpaceBoiz came in
  // at an angle, not the way the defences were built to be attacked). Allies on their friend's side, two camps
  // at war on one side on opposite wings, players at war with both further out on the attackers' side.
  {
    const mid = (sc, t) => { const L = sc.ships.filter((s, i) => sc.groups.find((g) => i >= g.start && i < g.start + g.n).team === t && !s.fixed); return { x: L.reduce((q, s) => q + s.x, 0) / L.length, y: L.reduce((q, s) => q + s.y, 0) / L.length }; };
    const deg = (m) => Math.atan2(m.y, m.x) * 180 / Math.PI;
    const closestHulls = (sc, hostile) => {
      const own = sc.groups.flatMap((g) => Array(g.n).fill(g.team)), rad = sc.ships.map((s) => Math.hypot(sc.designs[s.design].w, sc.designs[s.design].h) / 2);
      let gap = Infinity;
      for (let i = 0; i < sc.ships.length; i++) for (let j = i + 1; j < sc.ships.length; j++)
        if (hostile(own[i], own[j])) gap = Math.min(gap, Math.hypot(sc.ships[i].x - sc.ships[j].x, sc.ships[i].y - sc.ships[j].y) - rad[i] - rad[j]);
      return gap;
    };
    // Lyradis: the holder, its ally (a guest camp) and one big attacker.
    const lyr = [{ team: 0, side: 1, owner: 0, design: 'auto', n: 40 }, { team: 1, side: 1, owner: 1, design: 'auto', n: 30 }, { team: 2, side: 0, owner: 2, design: 'auto', n: 300 }];
    const sL = makeBattleScenario(lyr, (id) => pd[id], 5, { teams: 3, campOf: [0, 1, 2], camps: 3, guestCamps: [1], campHostile: [[0, 2], [1, 2]] });
    ok(Math.abs(Math.abs(deg(mid(sL, 2))) - 180) < 5 && Math.abs(deg(mid(sL, 0))) < 5, `the attacker faces the holder head on with an ally there (attacker at ${deg(mid(sL, 2)).toFixed(0)}°, holder ${deg(mid(sL, 0)).toFixed(0)}°)`);
    ok(mid(sL, 1).x > 150, `the holder's ally starts on the holder's side (${mid(sL, 1).x.toFixed(0)}, ${mid(sL, 1).y.toFixed(0)})`);
    // Six camps: holder 0; its allies 1 and 2 at war with each other; attackers 3 (biggest), 4 (3's ally) and 5
    // (at war with everyone); and 6, another ally of 3's at war with 4.
    const g6 = [];
    const n6 = [40, 30, 30, 250, 60, 60, 60];
    n6.forEach((n, t) => g6.push({ team: t, side: t < 3 ? 1 : 0, owner: t, design: 'auto', n }));
    const allies6 = [[0, 1], [0, 2], [3, 4], [3, 6]], war = (a, b) => a !== b && !allies6.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    const h6 = []; for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) if (war(a, b)) h6.push([a, b]);
    const s6 = makeBattleScenario(g6, (id) => pd[id], 9, { teams: 7, campOf: [...Array(7).keys()], camps: 7, guestCamps: [1, 2], campHostile: h6 });
    const m6 = n6.map((_, t) => mid(s6, t));
    ok([0, 1, 2].every((t) => m6[t].x > 150) && [3, 4, 5, 6].every((t) => m6[t].x < -150), `6 allies/enemies: the world's side right, every attacker left (${m6.map((m) => m.x.toFixed(0)).join(' / ')})`);
    ok(Math.abs(m6[3].y) < 60 && Math.abs(m6[0].y) < 60, `the biggest attacker and the holder are in the middle of their sides (${m6[3].y.toFixed(0)}, ${m6[0].y.toFixed(0)})`);
    ok(Math.sign(m6[1].y) !== Math.sign(m6[2].y), `the holder's two allies at war with each other start on opposite wings (${m6[1].y.toFixed(0)}, ${m6[2].y.toFixed(0)})`);
    ok(Math.sign(m6[4].y) !== Math.sign(m6[6].y), `the big attacker's two allies at war with each other start on opposite wings (${m6[4].y.toFixed(0)}, ${m6[6].y.toFixed(0)})`);
    ok(Math.abs(m6[5].y) > Math.max(Math.abs(m6[4].y), Math.abs(m6[6].y)), `the player at war with everyone starts further out than the big attacker's allies (${m6[5].y.toFixed(0)})`);
    const g = closestHulls(s6, war);
    ok(g > 120, `6 allies/enemies: no two enemies start within 120 blocks (closest hulls ${g.toFixed(0)})`);
    // Big fleets don't start further out than small ones (owner, 29 Nov 2026: at Fenudis II flamesoldier's 481
    // ships started ~2,500 out): the big attacker and the world's camp start 220 out; the other attackers round the
    // world on its wings, turned to face the world, not far out.
    for (const nC of [3, 4, 6]) {
      const groups = [];
      for (let t = 0; t < nC; t++) groups.push({ team: t, side: t ? 0 : 1, owner: t, design: 'auto', n: t === 2 ? 450 : 30 });
      const sc = makeBattleScenario(groups, (id) => pd[id], 11, { teams: nC, campOf: [...Array(nC).keys()], camps: nC });
      const own = sc.groups.flatMap((g) => Array(g.n).fill(g.team)), front = Array(nC).fill(Infinity);
      sc.ships.forEach((s, i) => { front[own[i]] = Math.min(front[own[i]], Math.abs(s.x)); });
      ok(front[0] < 300 && front[2] < 300 && Math.max(...front) < 1500, `${nC} camps, one of 450 ships: the big one and the world's camp start ~220 out, none past 1,500 (${front.map((f) => f.toFixed(0)).join(' / ')})`);
      for (let t = 1; t < nC; t++) if (t !== 2) {
        const m = mid(sc, t), s0 = sc.ships[sc.groups.find((g) => g.team === t).start];
        const toWorld = Math.atan2(-m.y, -m.x), turn = Math.abs(Math.atan2(Math.sin(s0.a - toWorld), Math.cos(s0.a - toWorld)));
        ok(Math.abs(Math.atan2(m.y, -m.x)) < (85 * Math.PI) / 180 && turn < 0.35, `${nC} camps: attacker ${t} comes in from the attackers' side facing the world (${(Math.atan2(m.y, -m.x) * 180 / Math.PI).toFixed(0)}° off head on, facing ${(turn * 180 / Math.PI).toFixed(0)}° off the world)`);
      }
      ok(Math.abs(mid(sc, 2).y) < 60, `${nC} camps: the 450-ship attacker is in the middle of the attackers' side (${mid(sc, 2).y.toFixed(0)})`);
      const gap = closestHulls(sc, (a, b) => a !== b);
      ok(gap > 120, `${nC} camps, one of 450 ships: enemies still start apart (closest hulls ${gap.toFixed(0)})`);
    }
  }
  // The holder's defences start with its fleet (owner, 1 Dec 2026: at Yoraesca Prime a 455×577 defence was put
  // facing a 1-ship attacker, 3,500 blocks from its own fleet and next to another attacker's 150 Charge ships):
  // in 3+ camp battles they stand in rows just in front of the holder's fleet, facing the middle, clear of
  // every attacker. The old layout put the big one 1,000+ blocks from the holder's ships.
  {
    const wall = (w, h) => { const cells = new Uint8Array(w * h).fill(BT.HEAVY); return { name: `Wall ${w}x${h}`, w, h, cells, hub: (h >> 1) * w + (w >> 1), fixed: true }; };
    const ds = { big: wall(455, 577), small: wall(40, 30), d: makeDesign('destroyer', 4), c: makeDesign('corvette', 2) };
    for (const nC of [3, 4, 5]) {
      const groups = [{ team: 0, side: 1, owner: 0, design: 'd', n: 120 }, { team: 0, side: 1, owner: 0, design: 'big', n: 1, fixed: true }, { team: 0, side: 1, owner: 0, design: 'small', n: 4, fixed: true }];
      for (let t = 1; t < nC; t++) groups.push({ team: t, side: 0, owner: t, design: t === 1 ? 'c' : 'd', n: t === 1 ? 1 : t === 2 ? 150 : 400 });
      const sc = makeBattleScenario(groups, (id) => ds[id], 3, { teams: nC, campOf: [...Array(nC).keys()], camps: nC });
      const own = sc.groups.flatMap((g) => Array(g.n).fill(g.team));
      const half = (s) => Math.hypot(sc.designs[s.design].w, sc.designs[s.design].h) / 2;
      const fleet0 = sc.ships.filter((s, i) => own[i] === 0 && !s.fixed), fixedS = sc.ships.filter((s) => s.fixed);
      const back = Math.min(...fleet0.map((s) => s.x));
      let worst = 0, best = Infinity, facing = true, between = true, enemyGap = Infinity;
      const rows = Math.max(...fixedS.map((f) => f.x + sc.designs[f.design].w / 2)) - Math.min(...fixedS.map((f) => f.x - sc.designs[f.design].w / 2));
      for (const f of fixedS) {
        const gap = Math.min(...fleet0.map((s) => Math.hypot(s.x - f.x, s.y - f.y) - half(s))) - half(f);
        worst = Math.max(worst, gap); best = Math.min(best, gap);
        if (Math.abs(Math.cos(f.a) + 1) > 1e-6) facing = false; // camp 0 is at angle 0: facing the attackers is angle π
        if (f.x + sc.designs[f.design].w / 2 > back) between = false;
        // hull boxes (every ship and defence faces straight across, so boxes are w along x, h across)
        const box = (s) => { const d = sc.designs[s.design]; return Math.max(Math.abs(s.x - f.x) - (d.w + sc.designs[f.design].w) / 2, Math.abs(s.y - f.y) - (d.h + sc.designs[f.design].h) / 2); };
        sc.ships.forEach((s, i) => { if (own[i] !== 0) enemyGap = Math.min(enemyGap, box(s)); });
      }
      ok(best < 150 && worst < rows + 300, `${nC} camps: the defence rows start right by their own fleet (nearest ${best.toFixed(0)}, furthest ${worst.toFixed(0)} blocks hull to hull, rows ${rows.toFixed(0)} deep)`);
      ok(facing && between, `${nC} camps: the defences stand between the holder's fleet and the attackers, facing them`);
      ok(enemyGap > 40, `${nC} camps: no attacker starts on top of the defences (closest ${enemyGap.toFixed(0)} blocks, hull boxes)`);
    }
    // Arranged defences (owner, 1 Dec 2026: "the owners fleet should start right behind the arranged defences"):
    // they stand at the world where they were put, so the world's fleet starts just behind them, not out on
    // the circle; attackers still start well clear of it. The old layout started it 500+ blocks away.
    for (const nC of [3, 4, 6]) {
      const spots = [0, 1, 2, 3, 4, 5].map((k) => ({ d: 'small', x: -100, y: (k - 2.5) * 45, a: Math.PI }));
      const groups = [{ team: 0, side: 1, owner: 0, design: 'd', n: 120 }, { team: 0, side: 1, owner: 0, design: 'small', n: 6, fixed: true }];
      for (let t = 1; t < nC; t++) groups.push({ team: t, side: 0, owner: t, design: t === 1 ? 'c' : 'd', n: t === 1 ? 1 : t === 2 ? 150 : 400 });
      const sc = makeBattleScenario(groups, (id) => ds[id], 3, { teams: nC, campOf: [...Array(nC).keys()], camps: nC, layout: { owner: 0, spots } });
      const own = sc.groups.flatMap((g) => Array(g.n).fill(g.team));
      const half = (s) => Math.hypot(sc.designs[s.design].w, sc.designs[s.design].h) / 2;
      const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - half(a) - half(b);
      const fleet0 = sc.ships.filter((s, i) => own[i] === 0 && !s.fixed), fixedS = sc.ships.filter((s) => s.fixed);
      const onSpots = fixedS.every((f) => spots.some((p) => Math.abs(p.x - f.x) < 0.11 && Math.abs(p.y - f.y) < 0.11));
      const behind = Math.min(...fleet0.flatMap((s) => fixedS.map((f) => gap(s, f))));
      let enemy = Infinity; sc.ships.forEach((s, i) => { if (own[i] !== 0) for (const f of fleet0) enemy = Math.min(enemy, gap(s, f)); });
      ok(onSpots && behind > 0 && behind < 200, `${nC} camps: arranged defences stay put and the world's fleet starts right behind them (${behind.toFixed(0)} blocks)`);
      ok(enemy > 150, `${nC} camps: attackers start clear of the world's fleet (closest ${enemy.toFixed(0)})`);
    }
  }
}

// ---- 2.0 with allies (owner, 22 Nov 2026: "does that work with allies?"): two allies against two
// enemies, both sending every fleet at the same enemy home. Stand-in battles (the bigger side wins).
// Also checks no ship waits without a reason: dispatchAll goes round again while it sends anything
// (this game, seed 9, had 5 ships waiting 13 minutes at 55.75 h with a single round).
{
  const g = create2World({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }, { name: 'Di' }], seed: 9 });
  for (const pl of g.players) { pl.credits = 1e6; buildShipyard(g, pl.id, pl.home, { ...makeDesign('destroyer', 3 + pl.id), name: `D${pl.id}` }); }
  const target = g.players[2].home;
  for (const pid of [0, 1]) setDestination(g, pid, g.players[pid].home, target);
  const res = (scen) => {
    const val = {};
    for (const q of scen.groups) val[q.team] = (val[q.team] || 0) + q.n * worthOf(g, q.design);
    const teams = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a] || a - b);
    const top = teams[0], rest = teams.slice(1).reduce((x, t) => x + val[t], 0), keep = Math.max(0, 1 - rest / val[top]);
    return { groups: scen.groups.map((q) => ({ ...q, survived: q.team === top ? Math.floor(q.n * keep) : 0 })), routed: [], seconds: 60 };
  };
  let allyAttacks = 0, idle = 0, toAlly = 0, logSeen = 0, joint = 0, allyCaptures = 0;
  for (let t = 0; t <= 96 * HOUR_MS; t += HOUR_MS / 4) {
    runWorld(g, t, res);
    for (const sg of g.sieges) { const P = g.planets[sg.planet]; if (P.owner !== null && sg.leader !== P.owner && allied(g, sg.leader, P.owner)) allyAttacks++; }
    for (const f of g.fleets) { const P = g.planets[f.legs[f.leg]?.to]; if (P && !f.retreat && P.owner !== null && P.owner !== f.owner && allied(g, P.owner, f.owner)) toAlly++; }
    for (const P of g.planets) for (const x of P.garrison) {
      if (x.owner === null || g.designs[x.design].fixed || !allied(g, x.owner, P.owner)) continue;
      const goal = x.goal === undefined ? (P.owner === x.owner ? P.dest?.to ?? null : null) : x.goal;
      if (!holdReason(g, P, x.owner, { [x.design]: x.n }, goal)) idle++;
    }
    for (; logSeen < g.log.length; logSeen++) {
      const e = g.log[logSeen];
      if (e.capture && e.capture.from !== null && e.capture.by !== e.capture.from && allied(g, e.capture.by, e.capture.from)) allyCaptures++;
      const ps = (e.battle?.players || []).map((q) => q.id);
      if (ps.includes(0) && ps.includes(1)) joint++;
    }
  }
  ok(!allyAttacks && !allyCaptures, `allies never attack or take each other's worlds (${allyAttacks} sieges, ${allyCaptures} captures)`);
  ok(toAlly > 0, `fleets fly to and through allied worlds (${toAlly} fleet-quarter-hours)`);
  ok(joint > 0, `allies fight side by side (${joint} battles)`);
  ok(!idle, `with allies too, no ship sits at a world without a reason (${idle})`);
  // Owner, 25 Nov 2026: battle reports say how many of each player's ships fell back, never where (one phrase per player).
  const btxt = g.log.filter((e) => e.battle).map((e) => e.text);
  ok(!btxt.some((t) => /back to /.test(t)), 'battle reports never say where fleets fell back to');
}
// ---- 27 Nov 2026 (owner: a shared ally's world is neutral ground, "fighting in a natural ally's home is often not
// allowed"): Bo is allied with Cy and Di, who are at war with each other. Di's fleet flying in to Bo's world lands
// as a guest and fights nobody, so it must not keep Cy's ships waiting there or draw Cy's fleets in to "defend" it.
// An enemy of Bo flying in still does both.
{
  const g = create2World({ players: ['Ann', 'Bo', 'Cy', 'Di'], seed: 4 });
  const ally = (a, b) => { g.relations[a < b ? `${a}|${b}` : `${b}|${a}`] = 'ally'; };
  ally(1, 2); ally(1, 3);
  const H = g.planets[g.players[1].home];
  const nb = g.lanes.filter(([x, y]) => x === H.id || y === H.id).map(([x, y]) => (x === H.id ? y : x)).filter((id) => g.planets[id].home < 0);
  ok(nb.length >= 2, `Bo's home has two lane neighbours that aren't homes (${nb.length})`);
  const [nDi, nAnn] = nb.map((id) => g.planets[id]);
  nDi.owner = 3; nDi.garrison = []; nAnn.owner = 0; nAnn.garrison = [];
  const dCy = registerDesign(g, 2, { ...makeDesign('battleship', 21), name: 'CyD' }); // slower than Ann's, so her fleet sets off first
  const dDi = registerDesign(g, 3, { ...makeDesign('destroyer', 22), name: 'DiD' });
  const dAnn = registerDesign(g, 0, { ...makeDesign('destroyer', 23), name: 'AnnD' });
  ok(setDestination(g, 3, nDi.id, H.id).ok, "Di's world sends its fleets to Bo's world");
  addShips(nDi, 3, dDi, 5);
  dispatchAll(g);
  ok(g.fleets.some((f) => f.owner === 3 && f.legs[f.leg].to === H.id), "Di's fleet is flying to Bo's world");
  ok(!pinned(g, H, 2), "Di's fleet doesn't pin Cy's ships at Bo's world (it won't attack it)");
  ok(!pinned(g, H, 1), "nor Bo's own (they're allies)");
  addShips(H, 2, dCy, 4, null);
  ok(holdReason(g, H, 2, { [dCy]: 4 }) !== 'pinned', "Cy's guests at Bo's world aren't held there by Di's fleet");
  const hop = nextHop(g, H.id, 2, null);
  ok(!hop || hop.target !== H.id, "Bo's world isn't a world Cy must defend");
  // An enemy of Bo (and Cy) still counts.
  ok(setDestination(g, 0, nAnn.id, H.id).ok, "Ann's world sends its fleets to Bo's world");
  addShips(nAnn, 0, dAnn, 5);
  dispatchAll(g);
  ok(g.fleets.some((f) => f.owner === 0 && f.legs[f.leg].to === H.id), "Ann's fleet is flying to Bo's world");
  ok(pinned(g, H, 2) && pinned(g, H, 1), "Ann's fleet, which will attack it, pins Bo's and Cy's ships there");
}
// Several beaten fleets of one player: one phrase with the total, no destinations.
{
  const w = createWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 8 });
  const home = w.players[0].home, H = w.planets[home];
  const did = registerDesign(w, 0, { ...makeDesign('frigate', 5), name: 'Scout' });
  addShips(H, 0, did, 9);
  const T = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y))[0];
  const fs = [2, 3, 4].map((n) => sendFleet(w, 0, home, T.id, { [did]: n }));
  ok(fs.every((x) => x.ok), 'three fleets sent');
  // stand-in battle: militia holds, each attacking group keeps half
  const res = (scen) => ({ groups: scen.groups.map((q) => ({ ...q, survived: q.owner === null ? q.n : Math.floor(q.n / 2) })), routed: [], seconds: 60 });
  runWorld(w, Math.max(...fs.map((x) => x.fleet.arrive)) + HOLD_MS + 1, res);
  const e = w.log.filter((x) => x.battle).at(-1);
  ok(e && /4 of Ann's ships fell back\./.test(e.text) && !/back to/.test(e.text) && (e.text.match(/fell back/g) || []).length === 1, `one fall-back phrase with the total (${e?.text})`);
}

// ---- 24 Nov 2026: the admin joins two worlds of a running galaxy with a new hyperlane
{
  const g = create2World({ players: ['Ann', 'Ben', 'Cat', 'Dan'], seed: 11 });
  g.planets.forEach((P) => { P.owner = null; }); // seeking: every world a target
  const linked = (a, b) => g.lanes.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  // a pair of non-home worlds not yet joined that the rules allow
  let pair = null;
  for (const A of g.planets) for (const B of g.planets) {
    if (pair || A.id >= B.id || A.home >= 0 || B.home >= 0 || linked(A.id, B.id) || Math.hypot(A.x - B.x, A.y - B.y) > PLANET_SPACING * 3) continue;
    const h = JSON.stringify(g); const r = addLane(g, A.id, B.id);
    if (r.ok) pair = [A.id, B.id]; else ok(JSON.stringify(g) === h, 'a refused lane changes nothing');
  }
  ok(pair, 'found two worlds to join');
  const [a, b] = pair, A = g.planets[a];
  const deg = (id) => g.lanes.filter(([x, y]) => x === id || y === id).length;
  ok(linked(a, b) && A.income === 120 + 100 * deg(a), `joined, and income follows the lanes (${A.income})`);
  ok(g.log.at(-1).text.startsWith('New hyperlane:'), 'players are told');
  ok(nextHop(g, a, 0, b)?.hop === b, 'routes use the new lane at once (lane cache refreshed)');
  ok(!addLane(g, a, b).ok && !addLane(g, b, a).ok && !addLane(g, a, a).ok && !addLane(g, a, 999).ok, 'no duplicates, loops or made-up worlds');
  const [c, d] = g.lanes.find(([x, y]) => x !== a && y !== a && x !== b && y !== b);
  const mids = g.planets.filter((P) => P.id !== c && P.id !== d);
  let crossRefused = false;
  for (const P of mids) for (const Q of mids) if (P.id < Q.id && !linked(P.id, Q.id)) {
    const r = addLane(g, P.id, Q.id); if (!r.ok && /cross/.test(r.error)) crossRefused = true; if (crossRefused) break;
  }
  ok(crossRefused, 'a lane crossing another is refused');
  const re = upgradeWorld(JSON.parse(JSON.stringify(g)));
  ok(re.lanes.length === g.lanes.length, 'the save keeps the new lanes');
}

// ---- 25 Nov 2026 (owner: allies arriving at a world together; "the player with 70k of fleet has a
// 70% chance of taking the planet"): the world goes by lot, weighted by the value each arrived with.
{
  // The draw itself: 70k vs 30k over many sieges comes out about 70 / 30, and is the same when asked again.
  const g = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed: 4 });
  let ann = 0; const N = 4000;
  for (let id = 1; id <= N; id++) {
    const s = { id, leader: 1, together: [[0, 70000], [1, 30000]] };
    const d = togetherDraw(g, s, [0, 1]);
    if (d.winner === 0) ann++;
    ok(togetherDraw(g, s, [0, 1]).winner === d.winner, 'same siege, same draw');
  }
  ok(Math.abs(ann / N - 0.7) < 0.03, `70k vs 30k: the 70k player wins about 70% (${(ann / N * 100).toFixed(1)}%)`);
  ok(togetherDraw(g, { id: 9, leader: 0, together: [[0, 70000], [1, 30000]] }, [0]) === null, 'no draw if only one of them is still there');
  ok(togetherDraw(g, { id: 9, leader: 0 }, [0, 1]) === null, 'sieges from before this rule: no draw');

  // In a game: Ann's and Bo's fleets leave Ann's home together for an undefended militia world
  // (same design, same speed: same arrival). Played over many seeds, the world goes to each by lot.
  const play = (seed, nAnn, nBo, emptyWorld, gap = 0) => {
    const w = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed });
    const did = registerDesign(w, 0, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const bid = registerDesign(w, 1, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const home = w.players[0].home, H = w.planets[home];
    const T = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y))[0];
    if (emptyWorld) T.garrison = []; else T.garrison = [{ owner: null, design: did, n: 1 }];
    addShips(H, 0, did, nAnn); addShips(H, 1, bid, nBo);
    const fb = sendFleet(w, 1, home, T.id, { [bid]: nBo });
    if (gap) advanceTo(w, w.clock + gap);
    const fa = sendFleet(w, 0, home, T.id, { [did]: nAnn });
    ok(fa.ok && fb.ok, `both fleets sent (${fa.error || fb.error || ''})`);
    // stand-in battle: militia's one ship dies, everyone else survives
    const res = (scen) => ({ groups: scen.groups.map((q) => ({ ...q, survived: q.owner === null ? 0 : q.n })), routed: [], seconds: 60 });
    runWorld(w, Math.max(fa.fleet.arrive, fb.fleet.arrive) + HOLD_MS + 1, res);
    const e = w.log.filter((x) => x.capture && x.capture.from === null && x.planet === T.id).at(-1);
    return { owner: T.owner, text: e?.text || '' };
  };
  for (const empty of [true, false]) {
    let annWins = 0, texts = 0; const runs = 200;
    for (let seed = 1; seed <= runs; seed++) {
      const r = play(seed, 7, 3, empty);
      if (r.owner === 0) annWins++;
      if (/Ann and Bo arrived together, so the world went by lot, weighted by fleet value: Ann 70% .*Bo 30%/.test(r.text)) texts++;
    }
    ok(annWins / runs > 0.58 && annWins / runs < 0.82, `${empty ? 'empty world' : 'after a battle'}: Ann (70% of the value) takes it ${annWins} of ${runs} times`);
    ok(texts === runs, `${empty ? 'empty world' : 'after a battle'}: the log says it went by lot, with the odds (${texts} of ${runs})`);
  }
  // Not together: Bo got there first (an hour ahead), so Bo started the siege and keeps it as before.
  let boWins = 0;
  for (let seed = 1; seed <= 30; seed++) { const r = play(seed, 7, 3, true, HOUR_MS); if (r.owner === 1 && !/by lot/.test(r.text)) boWins++; }
  ok(boWins === 30, `an ally who arrives first still takes the world (${boWins} of 30)`);
  // 3 Dec 2026 (owner, Chungus #17): an ally in the draw who brings more ships later in the hold
  // gets them counted too. Ann 7 and Bo 1 arrive together; Bo's 9 more arrive 30 min later.
  {
    const w = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed: 3 });
    const did = registerDesign(w, 0, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const bid = registerDesign(w, 1, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const home = w.players[0].home, H = w.planets[home];
    const T = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y))[0];
    T.garrison = [];
    addShips(H, 0, did, 7); addShips(H, 1, bid, 10);
    const fa = sendFleet(w, 0, home, T.id, { [did]: 7 }), fb = sendFleet(w, 1, home, T.id, { [bid]: 1 });
    advanceTo(w, w.clock + 30 * 60000);
    const fc = sendFleet(w, 1, home, T.id, { [bid]: 9 });
    ok(fa.ok && fb.ok && fc.ok, 'three fleets sent');
    runWorld(w, fc.fleet.arrive - 1, () => { throw new Error('no battle yet'); });
    const s = w.sieges.find((x) => x.planet === T.id);
    const v = Object.fromEntries(s?.together || []), one = w.designs[did].worth;
    ok(Math.abs(v[0] - 7 * one) < 1 && Math.abs(v[1] - one) < 1, `before Bo's main fleet: Ann 7 ships, Bo 1 (${v[0]}, ${v[1]})`);
    runWorld(w, fc.fleet.arrive + 1, () => { throw new Error('no battle yet'); });
    const v2 = Object.fromEntries(s.together);
    ok(Math.abs(v2[1] - 10 * one) < 1 && Math.abs(v2[0] - 7 * one) < 1, `Bo's later fleet counts toward Bo's odds (${v2[0]}, ${v2[1]})`);
  }
  // Someone not in the draw (arrived after the first minute) stays out of it.
  {
    const w = createWorld({ players: [{ name: 'Ann', team: 'A' }, { name: 'Bo', team: 'A' }, { name: 'Cy' }], seed: 3 });
    const did = registerDesign(w, 0, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const bid = registerDesign(w, 1, { ...makeDesign('destroyer', 4), name: 'Runner' });
    const home = w.players[0].home, H = w.planets[home];
    const T = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y))[0];
    T.garrison = [];
    addShips(H, 0, did, 7); addShips(H, 1, bid, 10);
    sendFleet(w, 0, home, T.id, { [did]: 7 });
    advanceTo(w, w.clock + 30 * 60000);
    const fc = sendFleet(w, 1, home, T.id, { [bid]: 10 });
    runWorld(w, fc.fleet.arrive + 1, () => { throw new Error('no battle yet'); });
    const s = w.sieges.find((x) => x.planet === T.id);
    ok(s && s.together.length === 1 && s.together[0][0] === 0, 'an ally who arrives later is not in the draw');
  }
}

// ---- 18 Dec 2026 (owner): each admiral's ship has its own stance and start position.
{
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 6 });
  const H = w.planets[w.players[0].home], G = w.planets.find((p) => p.owner === null);
  const d = { ...makeDesign('destroyer', 4), name: 'Runner', stance: 'line' };
  w.players[0].credits = w.players[1].credits = 1e7; G.owner = 0; G.garrison = [];
  ok(buildShipyard(w, 0, H.id, d).ok && buildShipyard(w, 0, G.id, d).ok, 'two worlds with admirals');
  const A = admiralOf(w, H), B = admiralOf(w, G);
  ok(A.ship === B.ship && admiralStance(w, A).stance === 'line' && admiralStance(w, A).place === 'auto', 'same ready-made ship, Front line and Auto until changed');
  const battle = () => { const s = { id: 1, planet: H.id, start: w.clock, end: w.clock, leader: 1, fleets: [] }; B.at = H.id; addShips(H, 1, registerDesign(w, 1, d), 3); const b = planEvent(w, { kind: 'siege', siege: s }); return b.battle; };
  const before = battle();
  ok(before && before.groups.filter((g) => g.flag).length === 2 && before.groups.every((g) => !g.stance && !g.place), 'nothing in the battle changes until a player picks something');
  ok(setAdmiralStance(w, 0, A.id, { stance: 'standoff', place: 'back' }).ok, 'set for one admiral');
  const b2 = battle(), des = (id) => b2.designs[b2.ships[b2.groups.find((g) => g.flag === id).start].design];
  ok(des(A.id).stance === 'standoff' && des(A.id).place === 'back' && des(B.id).stance === 'line' && (des(B.id).place || 'auto') === 'auto', 'it fights that way; the other admiral with the same design keeps theirs');
  grantAdmiral(w, A, 200000);
  ok(A.level === 2 && A.stance === 'standoff' && admiralStance(w, A).place === 'back', 'kept on levelling up to a new ready-made ship');
  ok(setFlagship(w, 0, A.id, { ...d, stance: 'charge' }).ok && admiralStance(w, A).stance === 'charge' && admiralStance(w, A).place === 'auto', 'a redesign takes what the designer shows');
  ok(setAdmiralStance(w, 0, 'all', { stance: 'raid' }).n === 2 && [A, B].every((x) => admiralStance(w, x).stance === 'raid'), 'all at once');
  ok(!setAdmiralStance(w, 1, A.id, { stance: 'line' }).ok && !setAdmiralStance(w, 1, 'all', { stance: 'line' }).ok && !setAdmiralStance(w, 0, '__proto__', { stance: 'line' }).ok, 'only your own admirals');
  ok(!setAdmiralStance(w, 0, A.id, { stance: 'constructor' }).ok && !setAdmiralStance(w, 0, A.id, { place: 'left' }).ok && A.stance === 'raid', 'unknown ones refused');
  const re = upgradeWorld(JSON.parse(JSON.stringify(w)));
  ok(admiralStance(re, re.admirals[A.id]).stance === 'raid', 'the save keeps it');
}

// ---- 25 Nov 2026 (owner, a player's request): fleet stances. A design's stance and start position
// change for every ship of it in play at once, from the next battle.
{
  const w = createWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 6 });
  const home = w.players[0].home, H = w.planets[home];
  const did = registerDesign(w, 0, { ...makeDesign('destroyer', 4), name: 'Runner', stance: 'line' });
  const fort = { ...makeDesign('cruiser', 2), name: 'Wall' };
  fort.cells = fort.cells.map((c) => (c === BT.THRUSTER ? BT.ARMOR : c));
  const fid = registerDesign(w, 0, fort, true);
  addShips(H, 0, did, 6); addShips(H, 0, fid, 2, undefined);
  const T = w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y))[0];
  const f = sendFleet(w, 0, home, T.id, { [did]: 3 });
  ok(f.ok, 'fleet sent');
  ok(designOf(w, did).stance === 'line', 'starts as Front line');
  const r = setDesignOrders(w, 0, did, { stance: 'flank', place: 'top' });
  ok(r.ok && r.stance === 'flank' && r.place === 'top', `stance and start set (${r.error || ''})`);
  ok(designOf(w, did).stance === 'flank' && designOf(w, did).place === 'top', 'the decoded design has the new orders (cache cleared)');
  ok(w.designs[did].data.stance === 'flank' && w.designs[did].data.place === 'top', 'stored in the world');
  ok(setDesignOrders(w, 0, did, { place: 'auto' }).ok && !('place' in w.designs[did].data) && designOf(w, did).stance === 'flank', 'Auto stored as no place; stance kept');
  // The fleet already flying fights with the new orders: the battle reads the design when it starts.
  runWorld(w, f.fleet.arrive + 1, resolve);
  const sg = w.sieges.find((x) => x.planet === T.id);
  const plan = planEvent(w, { kind: 'siege', siege: sg });
  const scenD = plan.battle.designs.find((d) => d.name === 'Runner');
  ok(scenD && scenD.stance === 'flank', 'a fleet already in flight fights with the new stance');
  ok(!setDesignOrders(w, 1, did, { stance: 'raid' }).ok, "can't change another player's design");
  ok(!setDesignOrders(w, 0, did, { stance: 'dance' }).ok && !setDesignOrders(w, 0, did, { place: 'left' }).ok && !setDesignOrders(w, 0, did, { stance: 'constructor' }).ok, 'unknown stances and positions refused');
  ok(!setDesignOrders(w, 0, 'nope', { stance: 'raid' }).ok, 'unknown design refused');
  ok(!setDesignOrders(w, 0, fid, { stance: 'raid' }).ok, 'defences have no stance');
  ok(setDesignOrders(w, 0, fid, { place: 'back' }).ok && designOf(w, fid).place === 'back', 'a defence can change where it stands');
  ok(!w.log.some((e) => /stance/i.test(e.text)), 'nothing logged (orders are private)');
  const re = upgradeWorld(JSON.parse(JSON.stringify(w)));
  ok(designOf(re, did).stance === 'flank' && designOf(re, fid).place === 'back', 'the save keeps the new orders');
}

// ---- 26 Nov 2026 (owner: "a friend who wants to join late… create a new planet for him… doesn't have any
// hyperlanes… then i can use the add hyperlane ability when he is ready"): a late player in a 10-player game.
{
  const g = create2World({ players: Array.from({ length: 10 }, (_, k) => `P${k}`), seed: 7 });
  for (let k = 0; k < 10; k++) makeBot(g, k);
  const half = (scen) => ({ groups: scen.groups.map((q) => ({ ...q, survived: Math.floor(q.n / 2) })), routed: [], seconds: 60 });
  runWorld(g, 12 * HOUR_MS, half);
  // a free spot just outside the rim
  let spot = null;
  for (let a = 0; a < 64 && !spot; a++) for (const f of [1.05, 1.15, 1.25]) {
    const x = Math.cos(a / 64 * Math.PI * 2) * g.radius * f, y = Math.sin(a / 64 * Math.PI * 2) * g.radius * f;
    if (!lateSpotProblem(g, x, y)) { spot = { x, y }; break; }
  }
  ok(spot, 'found a free spot at the edge');
  const busy = g.planets.find((P) => P.home < 0);
  ok(!addLatePlayer(g, { x: busy.x + 10, y: busy.y, credits: 1000 }).ok, 'not on top of another world');
  ok(!addLatePlayer(g, { x: g.radius * 3, y: 0, credits: 1000 }).ok && !addLatePlayer(g, { ...spot, credits: -5 }).ok, 'not far off the map, credits checked');
  const r = addLatePlayer(g, { ...spot, credits: 100000 });
  ok(r.ok && r.player === 10 && g.players.length === 11, 'player 11 added');
  const L = g.planets[r.planet], me = g.players[10];
  ok(L.owner === 10 && L.home === 10 && me.home === L.id && me.credits === 100000 && me.claimed === false && me.name === 'Player 11', 'home world, credits, open seat');
  ok(!g.players.slice(0, 10).some((p) => p.color === me.color), 'a colour nobody has');
  ok(!g.lanes.some(([a, b]) => a === L.id || b === L.id), 'no hyperlanes');
  ok(Math.hypot(L.x, L.y) < g.radius, 'the map grows to show it');
  ok(g.log.at(-1).text.includes(L.name), 'everyone is told');
  const save = upgradeWorld(JSON.parse(JSON.stringify(g)));
  ok(!save.lanes.some(([a, b]) => a === L.id || b === L.id), 'loading the save gives it no lane by itself');
  const des = { ...makeDesign('destroyer', 5), name: 'Late destroyer' };
  ok(buildShipyard(g, 10, L.id, des).ok && buildShipyard(g, 10, L.id, des).ok, 'he can buy shipyards');
  // another player points every fleet at the unreachable world: they mustn't freeze
  const P0home = g.planets[g.players[0].home];
  ok(setDestination(g, 0, P0home.id, L.id).ok, 'a destination can be the late world');
  const t0 = g.clock;
  let left0 = 0, touched = 0;
  for (let h = 1; h <= 48; h++) {
    runWorld(g, t0 + h * HOUR_MS, half);
    left0 = Math.max(left0, g.fleets.filter((f) => f.owner === 0).length);
    touched += g.fleets.filter((f) => f.to === L.id || f.from === L.id || f.owner === 10).length + g.sieges.filter((s) => s.planet === L.id).length;
  }
  ok(touched === 0, 'two days: no fleet flies to or from it, no siege');
  ok(left0 > 0, "player 1's fleets still go out (the unreachable destination falls back to the nearest enemy)");
  const piled = countShips(shipsAt(L, 10));
  ok(piled >= 2 * SHIPS_PER_BUILD * 30, `his ships pile up at home (${piled})`);
  ok(!me.eliminated && g.winner === null, 'still in the game');
  // the admin links him in: his ships set off
  const near = g.planets.filter((P) => P.id !== L.id).sort((a, b) => Math.hypot(a.x - L.x, a.y - L.y) - Math.hypot(b.x - L.x, b.y - L.y));
  let linked = null;
  for (const P of near) if (addLane(g, L.id, P.id).ok) { linked = P; break; }
  ok(linked && L.income === HOME_INCOME, 'a hyperlane joins it (home income unchanged)');
  ok(g.fleets.some((f) => f.owner === 10), 'his ships set off at once');
  runWorld(g, g.clock + 24 * HOUR_MS, half);
  ok(g.log.some((e) => e.battle && (e.players || []).includes(10)), 'and fight');
  // up to one player per choosable colour
  while (g.players.length < MAX_SEATS) {
    let s2 = null;
    for (let a = 0; a < 256 && !s2; a++) for (const f of [1.05, 1.15, 1.25, 1.35]) { const x = Math.cos(a / 256 * Math.PI * 2) * g.radius * f, y = Math.sin(a / 256 * Math.PI * 2) * g.radius * f; if (!lateSpotProblem(g, x, y)) { s2 = { x, y }; break; } }
    ok(s2 && addLatePlayer(g, { ...s2, credits: 0 }).ok, `player ${g.players.length + 1} added`);
  }
  const late = g.players.filter((p) => p.claimed === false);
  ok(late.length && late.every((p) => p.color === NEUTRAL_COLOR), 'seats nobody has taken have no colour');
  {
    const botCol = g.players[3].color; g.players[3].bot = true; // a bot's colour can be picked: the bot moves to a spare one
    ok(colorChoices(g, late[0].id).length === MAX_SEATS && colorChoices(g, late[0].id).filter((c) => c.by !== null).length === MAX_SEATS - late.length - g.players.filter((p) => p.bot).length, 'every colour is listed, with who has it');
    ok(claimPlayer(g, late[0].id, 'Late 0', botCol).ok && late[0].color === botCol && g.players[3].color !== botCol && g.players[3].color !== NEUTRAL_COLOR, 'a bot gives its colour up');
    ok(/already has that colour/.test(claimPlayer(g, late[1].id, 'Late 1', botCol).error), 'a person does not');
    for (const p of late.slice(1)) claimPlayer(g, p.id, `Late ${p.id}`, colorChoices(g, p.id).find((c) => c.by === null).color);
    const old = { ...g, players: [...g.players.slice(0, -1).map((p) => ({ ...p })), { ...late.at(-1), claimed: false }] };
    ok(upgradeWorld(structuredClone(old)).players.at(-1).color === NEUTRAL_COLOR, 'an older save\'s empty seats lose their colour');
  }
  ok(new Set(g.players.map((p) => p.color)).size === MAX_SEATS && g.players.every((p) => p.color !== NEUTRAL_COLOR), 'everyone has their own colour');
  // owner, 26 Nov 2026: "put him in the middle of the map": ordinary world spacing leaves room near the centre of a fresh map
  {
    const m = create2World({ players: Array.from({ length: 10 }, (_, k) => `Q${k}`), seed: 7 });
    let mid = null;
    for (let r = 0; r < m.radius * 0.5 && !mid; r += 4) for (let a = 0; a < 72 && !mid; a++) { const x = Math.cos(a / 72 * Math.PI * 2) * r, y = Math.sin(a / 72 * Math.PI * 2) * r; if (!lateSpotProblem(m, x, y)) mid = { x, y }; }
    ok(mid && Math.hypot(mid.x, mid.y) < m.radius * 0.4, `a spot near the middle (${mid && (Math.hypot(mid.x, mid.y) / m.radius).toFixed(2)} × radius)`);
    const rr = addLatePlayer(m, { ...mid, credits: 1 });
    const near = m.planets.filter((P) => P.id !== rr.planet).sort((p, q) => Math.hypot(p.x - mid.x, p.y - mid.y) - Math.hypot(q.x - mid.x, q.y - mid.y));
    ok(rr.ok && near.slice(0, 6).filter((P) => addLane(m, rr.planet, P.id).ok).length >= 2, 'and it can be joined to its neighbours');
  }
  ok(!addLatePlayer(g, { x: 0, y: g.radius * 1.3, credits: 0 }).ok, `no more than ${MAX_SEATS}`);
}

// Player colours respread (owner, 26 Nov 2026: "the 2 purples and the 2 oranges are too similar").
{
  const g = create2World({ players: ['A', 'B', 'C', 'D', 'E'], seed: 3 });
  const old = Object.keys(RECOLOR);
  // A game made before: two purples, two oranges, one custom colour
  g.players[0].color = '#c59bff'; g.players[1].color = '#A17CFF'; g.players[2].color = '#ffb35c'; g.players[3].color = '#ff9f1a'; g.players[4].color = '#123456';
  g.final = { standings: g.players.map((p) => ({ id: p.id, color: p.color })) };
  upgradeWorld(g);
  ok(g.players.map((p) => p.color).join() === ['#e800e8', '#b77cff', '#b07840', '#ff9a1f', '#123456'].join(), 'old palette colours move to their new colour (with the owner\'s swaps); others are left alone');
  ok(g.final.standings[0].color === '#e800e8', 'the frozen victory standings too');
  const before = g.players.map((p) => p.color).join(); upgradeWorld(g);
  ok(g.players.map((p) => p.color).join() === before, 'only once');
  ok(old.length === 18 && CHOOSABLE_COLORS.every((c) => !old.includes(c)) && new Set(CHOOSABLE_COLORS).size === 18, '18 new colours, none from the old palette');
  ok(recolor('#FF9F1A') === '#ff9a1f' && recolor('#abcdef') === '#abcdef' && recolor(null) === null, 'recolor for old replays');
  // a player already on a new colour keeps it; nobody is moved onto a colour someone has
  const h = create2World({ players: ['A', 'B'], seed: 3 });
  h.players[0].color = '#b07840'; h.players[1].color = '#ffb35c';
  upgradeWorld(h);
  ok(h.players[1].color === '#ffb35c', 'no move onto a colour already taken');
  // the live game, already moved by the first remap (no colorFix): the four pairs trade places, once
  const L = create2World({ players: ['A', 'B', 'C', 'D', 'E'], seed: 3 });
  delete L.colorFix;
  L.players.forEach((p, k) => { p.color = ['#ff9a1f', '#b07840', '#309800', '#e800e8', '#5ce8ff'][k]; });
  upgradeWorld(L);
  ok(L.players.map((p) => p.color).join() === ['#b07840', '#ff9a1f', '#989000', '#b77cff', '#5ce8ff'].join(), 'oranges, greens and purples swapped in a game already on the new colours (then light green ↔ olive)');
  upgradeWorld(L);
  ok(L.players[0].color === '#b07840' && L.colorFix, 'only once');
  // second request: a game after the first swap (colorFix 1): olive ↔ light green, salmon ↔ red-orange, once
  const M2 = create2World({ players: ['A', 'B', 'C', 'D'], seed: 3 });
  M2.colorFix = 1;
  M2.players.forEach((p, k) => { p.color = ['#989000', '#f89890', '#8fe04a', '#5ce8ff'][k]; });
  upgradeWorld(M2); upgradeWorld(M2);
  ok(M2.players.map((p) => p.color).join() === ['#8fe04a', '#ff5a3a', '#989000', '#5ce8ff'].join() && M2.colorFix === 2, 'player 15 gets slot 3, player 11 gets slot 8 (a holder of the wanted colour swaps), once');
  const N = create2World({ players: ['A', 'B'], seed: 3 }); const nc = N.players.map((p) => p.color).join(); upgradeWorld(N);
  ok(N.players.map((p) => p.color).join() === nc, 'new games are not swapped');
}


// ---- 3.0: admirals (owner, 7 Dec 2026)
{
  // Stand-in battles (as in the 2.0 tests): the side worth most wins, keeps what's left after the others'
  // worth, and every lost ship is put down to the winner. `flagLost` makes every admiral's ship "destroyed".
  const fake3 = (W, { flagLost = false, lose = null } = {}) => (scen) => {
    const val = {};
    for (const g of scen.groups) val[g.team] = (val[g.team] || 0) + g.n * worthOf(W, g.design);
    let teams = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a] || a - b);
    if (lose !== null) { const t = scen.groups.find((g) => g.owner === lose)?.team; if (t !== undefined && teams[0] === t && teams.length > 1) teams = [teams[1], teams[0], ...teams.slice(2)]; }
    const top = teams[0], rest = teams.slice(1).reduce((x, t) => x + val[t], 0), keep = Math.max(0, 1 - rest / val[top]);
    return { groups: scen.groups.map((g) => {
      const survived = g.flag && flagLost ? 0 : g.team === top ? Math.max(g.flag ? 1 : 0, Math.floor(g.n * keep)) : 0;
      const kb = new Array(16).fill(0); if (g.n - survived) kb[g.team === top ? teams[1] : top] = g.n - survived;
      return { ...g, survived, killedBy: kb, unclaimed: 0, dealt: g.team === top ? g.n * 1000 : 0 };
    }), routed: [], seconds: 60 };
  };
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 31 });
  ok(w.admirals && !Object.keys(w.admirals).length, '3.0 worlds start with no admirals');
  const home = w.players[0].home, H = w.planets[home];
  w.players[0].credits = 1e7;
  const d1 = { ...makeDesign('frigate', 4), name: 'Picket' };
  const y1 = buildShipyard(w, 0, home, d1).yard;
  const A = admiralOf(w, H);
  ok(A && A.owner === 0 && A.planet === home && A.level === 1 && A.at === home && A.active, 'the first shipyard brings the world its admiral, at home');
  ok(worthOf(w, A.ship) <= 10000 && worthOf(w, A.ship) > 9000 && w.designs[A.ship].speed >= 10, `his ready-made ship is worth just under 10,000 (${worthOf(w, A.ship)}) and keeps up (speed ${w.designs[A.ship].speed.toFixed(1)})`);
  buildShipyard(w, 0, home, d1);
  ok(Object.keys(w.admirals).length === 1, 'a second shipyard there brings no second admiral');
  ok(admiralWaits(w, A) === 'home', 'with no ships yet he waits at home');
  runWorld(w, y1.next, fake3(w));
  const f1 = w.fleets.find((f) => f.adm === A.id);
  ok(f1 && countShips(f1.ships) === 2 * SHIPS_PER_BUILD && A.fleet === f1.id && A.at === null, 'at the first build he leaves with every ship built there, as one fleet');
  ok(!H.garrison.some((g) => g.adm === A.id && g.n > 0), 'nothing of his is left behind');
  runWorld(w, f1.next - 1, fake3(w));
  // Ships built while he's away wait for him.
  runWorld(w, y1.next, fake3(w));
  const waiting = waitingFor(w, A);
  ok(countShips(waiting) >= 2 * SHIPS_PER_BUILD && countShips(waiting) % (2 * SHIPS_PER_BUILD) === 0 && !w.fleets.some((f) => f.from === home && f.adm !== A.id), 'ships built while he is away wait at home');
  ok(H.garrison.every((g) => g.adm === A.id), 'they carry his name');
  // Orders.
  const mil = w.planets.find((p) => p.owner === null);
  ok(!setAdmiralOrder(w, 0, A.id, { kind: 'defend', to: mil.id }).ok, 'defend: only friendly worlds');
  ok(!setAdmiralOrder(w, 0, A.id, { kind: 'attack', to: home }).ok, 'attack: not your own world');
  ok(!setAdmiralOrder(w, 1, A.id, { kind: 'none' }).ok, 'only his player gives him orders');
  ok(!setAdmiralOrder(w, 0, A.id, { kind: 'player', to: 0 }).ok && !setAdmiralOrder(w, 0, A.id, { kind: 'teleport' }).ok, 'no orders to fight yourself, or made-up orders');
  ok(setAdmiralOrder(w, 0, A.id, { kind: 'player', to: 1 }).ok && A.order.kind === 'player', 'fight a player');
  const nh = nextHop(w, home, 0, null, null, 1);
  ok(nh && w.planets[nh.target].owner === 1, 'fighting a player, only that player\'s worlds are targets');
  ok(renameAdmiral(w, 0, A.id, '  Hornblower  ').ok && A.name === 'Hornblower' && !renameAdmiral(w, 1, A.id, 'X').ok && !renameAdmiral(w, 0, A.id, '   ').ok, 'rename: his player only, not empty');
  // Come home: after the battle he's in (or at the next world) he flies back through friendly worlds only,
  // collects the waiting ships and sets off again.
  setAdmiralOrder(w, 0, A.id, { kind: 'none' });
  ok(setAdmiralOrder(w, 0, A.id, { kind: 'home' }).ok && A.recall, 'Come home');
  const total = () => countShips(admiralShips(w, A)) + countShips(waitingFor(w, A));
  let homeLegsOk = true, back = false;
  for (let guard = 0; guard < 400 && !back; guard++) {
    runWorld(w, w.clock + 5 * 60000, fake3(w));
    const f = w.fleets.find((x) => x.adm === A.id);
    if (f?.retreat && A.recall && !f.legs.slice(0, -1).every((l) => allied(w, w.planets[l.to].owner, 0))) homeLegsOk = false;
    if (!A.recall) back = true;
  }
  ok(back && homeLegsOk, 'he comes home, through friendly worlds only');
  ok(countShips(waitingFor(w, A)) === 0 && total() > 0, `back home he collects the ships waiting there (${countShips(admiralShips(w, A))} with him)`);
  ok(!A.recall, 'the order is done once he is home');
  {
    // Nobody leaves a world once a siege has started there (owner, 18 Dec 2026: an admiral called home left one).
    const ws = structuredClone(w), As = ws.admirals[A.id], d = Object.keys(f1.ships)[0];
    const Q = ws.planets.find((p) => p.id !== home && p.owner === null);
    Q.owner = 0; Q.garrison = [{ owner: 0, design: d, n: 4, adm: As.id }];
    ws.fleets = ws.fleets.filter((f) => f.adm !== As.id);
    Object.assign(As, { at: Q.id, fleet: null, recall: true });
    // Nobody with an enemy there leaves once a siege starts (no enemy there: free to go, owner 18 Dec 2026).
    ws.fleets.push({ id: 88888, owner: 1, ships: { [d]: 1 }, from: Q.id, to: Q.id, legs: [], leg: 0, wait: 99999, next: Infinity, adm: null, goal: null });
    ws.sieges.push({ id: 99999, planet: Q.id, fleets: [88888], startsAt: ws.clock + HOLD_MS });
    ok((await import('../src/world/world.js')).hostile(ws, 0, 1), 'Ann and Bo are at war here');
    ok(admiralWaits(ws, As) === 'held' && holdReason(ws, Q, 0, { [d]: 4 }) === 'held', 'under siege: he and the ships there are held');
    dispatchAll(ws);
    ok(As.at === Q.id && !ws.fleets.some((f) => f.adm === As.id), 'called home during a siege, he stays for its battle');
    {
      // 19 Dec 2026 (owner: "when an admiral is disobeying orders and why for instance disobeying order to return home to fight at planet1"):
      // the page is told so (admiralReport).
      const { admiralReport } = await import('../src/world/world.js');
      As.order = { kind: 'attack', to: ws.planets.find((p) => p.owner === 1).id };
      let r = admiralReport(ws, As);
      ok(r.order.kind === 'home' && r.then?.kind === 'attack' && r.follows === 'cant' && r.reason === 'siege-first' && r.at === Q.id && r.doing === 'waiting', 'report: called home but held by the siege: no choice of his (never "not following orders"), the siege first, his standing order after');
      As.back = 'beaten'; // the game's own recall (a retreat stopped by this siege) is not the player's order
      r = admiralReport(ws, As);
      ok(r.order.kind === 'attack' && r.follows === 'cant' && r.reason === 'siege-first', 'report: a retreat stopped by a siege leaves his order as the player gave it');
      delete As.back; As.order = { kind: 'none' };
      ok(admiralReport(ws, As).order.kind === 'home' && admiralReport(structuredClone({ ...ws, admirals: { [As.id]: { ...As, recall: false } } }), { ...As, recall: false }).follows === 'free', 'report: no order, nothing to follow or disobey');
    }
    ok(!sendFleet(ws, 0, Q.id, home, { [d]: 1 }).ok, 'no ships can be sent out of a world under siege');
    ws.fleets = ws.fleets.filter((f) => f.id !== 88888); ws.sieges[ws.sieges.length - 1].fleets = [];
    ok(admiralWaits(ws, As) !== 'held', 'a siege with no enemy of his in it holds nothing');
    dispatchAll(ws);
    ok(As.at === null && ws.fleets.some((f) => f.adm === As.id), 'with no enemy there he goes home');
  }
  {
    // 18 Dec 2026 (owner's live game: a beaten fleet three times the besiegers flew home through its own world as the siege began):
    // a fleet flying on through a world of its own side lands there when a siege with its enemies in it is under way.
    const mk = (siege) => {
      const wp = structuredClone(w), Ap = wp.admirals[A.id], d = Object.keys(f1.ships)[0];
      const Q = wp.planets.find((p) => p.id !== home && p.owner === null);
      Q.owner = 0; Q.garrison = [];
      wp.fleets = wp.fleets.filter((f) => f.adm !== Ap.id);
      if (siege) {
        wp.fleets.push({ id: 88888, owner: 1, ships: { [d]: 1 }, from: Q.id, to: Q.id, legs: [], leg: 0, wait: 99999, next: Infinity, adm: null, goal: null });
        wp.sieges.push({ id: 99999, planet: Q.id, fleets: [88888], startsAt: wp.clock + HOLD_MS, leader: 1, against: 0, opened: wp.clock });
      }
      wp.fleets.push({ id: 88889, owner: 0, ships: { [d]: 5 }, from: home, to: home, legs: [{ from: home, to: Q.id, lane: true, hours: 1, at: wp.clock + 1000 }, { from: Q.id, to: home, lane: true, hours: 1, at: wp.clock + HOUR_MS }],
        leg: 0, next: wp.clock + 1000, wait: null, speed: 1, retreat: true, depart: wp.clock, arrive: wp.clock + HOUR_MS, adm: Ap.id });
      Object.assign(Ap, { at: null, fleet: 88889, recall: false, aim: home });
      const ev = dueEvent(wp, wp.clock + 2000), plan = planEvent(wp, ev);
      advanceTo(wp, ev.at);
      const entry = applyEvent(wp, ev, plan, null);
      return { wp, Ap, Q, plan, entry, ev };
    };
    const a = mk(true), b = mk(false);
    ok(a.ev.kind === 'fleet' && a.plan.kind === 'join' && a.Ap.at === a.Q.id && a.Ap.fleet === null && countShips(admiralShips(a.wp, a.Ap)) === 5, 'flying home through his own world under siege, he lands there with his ships');
    ok(admiralWaits(a.wp, a.Ap) === 'held' && a.Ap.recall && /stopped at/.test(a.entry?.text || ''), 'he is held for its battle, goes on home afterwards, and the log says so');
    ok(b.plan.kind === 'pass' && b.Ap.at === null && b.wp.fleets.some((f) => f.adm === b.Ap.id && f.leg === 1), 'with no siege there he flies on');
  }

  {
    // 23 Dec 2026 (owner's live game, Tararvex II: Goo and Lil Juana, at peace, beat Eni together; Juana got the world and Goo's
    // winning fleet was sent all the way home as beaten): the fleet flies to the nearest friendly world and decides afresh there.
    const W = await import('../src/world/world.js');
    const mk = (rel, { routed = false, left = 5 } = {}) => {
      const x = structuredClone(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }], seed: 31 }));
      x.players[0].credits = 1e7;
      buildShipyard(x, 0, x.players[0].home, { ...makeDesign('destroyer', 3), name: 'Line' });
      const Ax = admiralOf(x, x.planets[x.players[0].home]), d = Object.keys(x.designs).find((k) => x.designs[k].name === 'Line');
      const near = (id) => x.lanes.filter((l) => l[0] === id || l[1] === id).map((l) => (l[0] === id ? l[1] : l[0]));
      const Q = x.planets.find((p) => p.owner === null && near(p.id).filter((n) => x.planets[n].owner === null).length >= 2 && !near(p.id).includes(Ax.planet));
      const R = x.planets[near(Q.id).find((n) => x.planets[n].owner === null)];
      Q.owner = 1; Q.garrison = [{ owner: 1, design: d, n: 3 }]; R.owner = 0; R.garrison = [];
      (x.relations ||= {})['0|2'] = rel;
      const legs = [{ from: R.id, to: Q.id, lane: true, hours: 1, at: x.clock }];
      const fl = (id, owner, n, adm) => x.fleets.push({ id, owner, ships: { [d]: n }, from: R.id, to: Q.id, legs: structuredClone(legs), leg: 0, next: Infinity, wait: 99999, speed: 5, retreat: false, depart: x.clock, arrive: x.clock, goal: null, ...(adm ? { adm } : {}) });
      fl(88001, 2, 9); fl(88002, 0, 6, Ax.id);
      Object.assign(Ax, { at: null, fleet: 88002, back: 'beaten', aim: Q.id, order: { kind: 'player', to: 1 } });
      x.sieges.push({ id: 99999, planet: Q.id, leader: 2, fleets: [88001, 88002], startsAt: x.clock, against: 1, opened: x.clock, together: [[2, 1]] });
      const ev = { kind: 'siege', siege: x.sieges.at(-1), at: x.clock }, plan = planEvent(x, ev), B = plan.battle;
      const t0 = B.owners.indexOf(0);
      const result = { seconds: 60, routed: B.owners.map((o) => o === 1 || (o === 0 && routed)), groups: B.groups.map((g) => ({ ...g, survived: g.owner === 1 ? 0 : g.team === t0 && !g.flag ? left : g.n })) };
      const entry = applyEvent(x, ev, plan, result);
      return { x, Ax, Q, R, entry, f: x.fleets.find((k) => k.adm === Ax.id), rep: W.admiralReport(x, Ax) };
    };
    const a = mk('trade');
    ok(a.Q.owner === 2 && a.f && a.f.to === a.R.id && !a.f.retreat && a.f.won === 2 && countShips(a.f.ships) === 5, 'won, but the world went to another attacker: the fleet flies to the nearest friendly world, not as a retreat');
    ok(!a.Ax.recall && a.Ax.back === undefined && a.Ax.order.kind === 'player', 'the admiral isn\'t marked as beaten and keeps the order');
    ok(a.rep.reason === 'won-elsewhere' && a.rep.winner === 2 && a.rep.from === a.Q.id && a.rep.follows === 'cant', 'the status says the battle was won and who got the world');
    ok(/5 of Ann's ships won too and flew on/.test(a.entry.text) && !/fell back/.test(a.entry.text), 'and so does the battle report');
    advanceTo(a.x, a.f.next);
    const ev2 = { kind: 'fleet', fleet: a.f, at: a.f.next };
    applyEvent(a.x, ev2, planEvent(a.x, ev2), null);
    const on = a.x.fleets.find((k) => k.adm === a.Ax.id);
    ok(!a.Ax.recall && (a.Ax.at === a.R.id || (on && !on.retreat && on.won === undefined)), 'there the admiral decides afresh');
    const b = mk('trade', { routed: true }), c = mk('war');
    ok(b.f.retreat && b.f.to === b.Ax.planet && b.rep.reason === 'beaten' && c.f.retreat && c.f.to === c.Ax.planet, 'a fleet that broke, or is at war with whoever got the world, goes home as before');
    const e = mk('trade', { left: 0 });
    ok(e.f.retreat && e.f.to === e.Ax.planet && e.rep.reason === 'alone', 'with no ships left the admiral goes home for new ones');
    const g = mk('ally');
    ok(!g.f?.won && !(g.f && g.f.retreat), 'an ally of the new holder stays or goes on as before');
  }

  // Beaten: home with the survivors. Ships made unkillable-ish by forcing Ann to lose every battle.
  const w2 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 32 });
  const h2 = w2.players[0].home;
  w2.players[0].credits = 1e7;
  const yy = buildShipyard(w2, 0, h2, { ...makeDesign('destroyer', 3), name: 'Line' }).yard;
  buildShipyard(w2, 0, h2, { ...makeDesign('destroyer', 3), name: 'Line' });
  const A2 = admiralOf(w2, w2.planets[h2]);
  runWorld(w2, yy.next, fake3(w2));
  let sawRetreat = false;
  for (let k = 0; k < 400 && !sawRetreat; k++) {
    runWorld(w2, w2.clock + 5 * 60000, fake3(w2, { lose: 0 }));
    const f = w2.fleets.find((x) => x.adm === A2.id);
    if (f?.retreat) { sawRetreat = f.legs.at(-1).to === h2 && f.legs.slice(0, -1).every((l) => w2.planets[l.to].owner === 0); }
  }
  ok(sawRetreat, 'a beaten admiral falls back home (along friendly worlds)');
  ok(A2.active, 'and he is still in command');

  // His ship destroyed but his fleet wins: he carries on.
  const w3 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 33 });
  const h3 = w3.players[0].home;
  w3.players[0].credits = 1e7;
  for (let k = 0; k < 6; k++) buildShipyard(w3, 0, h3, { ...makeDesign('cruiser', 5), name: 'Heavy' });
  const A3 = admiralOf(w3, w3.planets[h3]);
  runWorld(w3, w3.planets[h3].yards[0].next, fake3(w3, { flagLost: true }));
  let won = false;
  for (let k = 0; k < 200 && !won; k++) {
    const n0 = w3.log.length;
    runWorld(w3, w3.clock + 5 * 60000, fake3(w3, { flagLost: true }));
    if (w3.log.slice(n0).some((e) => e.capture?.by === 0)) won = true;
  }
  ok(won && A3.active && (A3.at !== h3 || A3.fleet !== null) && !w3.fleets.some((f) => f.adm === A3.id && f.retreat), 'his ship lost but his fleet won: he carries on');

  // Home taken while he's there: his fleet is gone. Retaking it and building a shipyard brings him back.
  const w4 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 34 });
  const h4 = w4.players[0].home, H4 = w4.planets[h4];
  w4.players[0].credits = 1e7; w4.players[1].credits = 1e7;
  buildShipyard(w4, 0, h4, { ...makeDesign('frigate', 4), name: 'Picket' });
  const A4 = admiralOf(w4, H4);
  A4.total = 250000; A4.level = 2;
  const bd = registerDesign(w4, 1, { ...makeDesign('cruiser', 2), name: 'Raider' });
  const nbr = [...laneMap(w4.lanes).get(h4)][0];
  w4.planets[nbr].owner = 1; w4.planets[nbr].garrison = [{ owner: 1, design: bd, n: 60 }];
  setDestination; // (2.0 only)
  runWorld(w4, w4.clock + 1000, fake3(w4));
  // Bo's 60 cruisers sent at Ann's home by hand: in a 3.0 world they need an admiral, so use a 2.0-style fleet.
  w4.fleets.push({ id: 99999, owner: 1, ships: { [bd]: 60 }, from: nbr, to: h4, legs: [{ from: nbr, to: h4, lane: true, hours: 0.1, at: w4.clock + 360000 }], leg: 0, next: w4.clock + 360000, wait: null, speed: 5, retreat: false, depart: w4.clock, arrive: w4.clock + 360000 });
  w4.planets[nbr].garrison = [];
  runWorld(w4, w4.clock + 360000 + HOLD_MS + 1000, fake3(w4));
  ok(H4.owner === 1 && !A4.active && A4.at === null && w4.log.some((e) => e.admiral === A4.id && /is gone/.test(e.text)), `home taken while he was there: his fleet is gone (${H4.owner})`);
  ok(!w4.fleets.some((f) => f.adm === A4.id) && !w4.planets.some((p) => p.garrison.some((g) => g.adm === A4.id)), 'none of his ships are left anywhere');
  ok(!setAdmiralOrder(w4, 0, A4.id, { kind: 'none' }).ok, 'an admiral with no fleet takes no orders');
  // Bo builds there: Bo's own admiral. Then Ann takes it back and builds: Ann's old admiral returns.
  buildShipyard(w4, 1, h4, { ...makeDesign('frigate', 4), name: 'BoShip' });
  const B4 = admiralOf(w4, H4);
  ok(B4 && B4.owner === 1 && B4 !== A4, 'the new holder gets an admiral of their own');
  H4.owner = 0; H4.yards = []; H4.garrison = []; w4.players[0].eliminated = false; // (Ann lost her only world above)
  buildShipyard(w4, 0, h4, { ...makeDesign('frigate', 4), name: 'Picket' });
  ok(admiralOf(w4, H4) === A4 && A4.active && A4.level === 2 && A4.at === h4, 'retaken: the old admiral returns, level and all');

  // Levels: 200,000 for level 2, then 400,000 more (600,000 in all) for 3, then 800,000 more (1.4M) for 4.
  ok(levelFor(199999).level === 1 && levelFor(200000).level === 2 && levelFor(599999).level === 2 && levelFor(600000).level === 3 && levelFor(1400000).level === 4, 'levels: 200k, then 400k more, then 800k more');
  ok(flagshipBudget(1) === 10000 && flagshipBudget(2) === 20000 && flagshipBudget(3) === 40000, 'his ship can be worth 10k, 20k, 40k…');
  for (let L = 1; L <= 4; L++) { const d = makeFlagship(L); ok(designCost(d) <= flagshipBudget(L) && designCost(d) > flagshipBudget(L) * 0.75, `ready-made ship at level ${L}: ${designCost(d)} cr`); }
  // 13 Dec 2026: the ready-made ships of very high levels took minutes to make (level 10: 64 s, freezing the server) and from
  // level 7 were too slow for their fleets; past about level 11 the hull was bigger than any ship may be (no ship at all).
  {
    const t0 = Date.now();
    for (const L of [7, 9, 11, 14, 30]) {
      const d = makeFlagship(L), a = analyzeDesign(d);
      ok(a.ok && a.cost <= flagshipBudget(L) && a.cost > flagshipBudget(Math.min(L, 11)) * 0.4 && a.travelSpeed >= 19, `ready-made ship at level ${L}: valid, ${Math.round(a.cost).toLocaleString()} cr, ${d.w}×${d.h}, map speed ${a.travelSpeed.toFixed(1)}`);
    }
    ok(Date.now() - t0 < 20000, `levels 7 to 30 are made in ${((Date.now() - t0) / 1000).toFixed(1)} s (was minutes each)`);
    const w7 = JSON.parse(JSON.stringify(w4)), A7 = Object.values(w7.admirals).find((A) => A.active && !A.custom);
    A7.level = 8; upgradeWorld(w7);
    ok(worthOf(w7, A7.ship) > 320000 && w7.designs[A7.ship].flagship && w7.designs[A7.ship].speed >= 19, 'an older save\'s level-8 admiral gets today\'s ready-made ship when the game loads');
  }
  // Redesigning his ship.
  const tooBig = { ...makeDesign('dreadnought', 1), name: 'Too big' }; // ~37,000 cr, over level 2's 20,000
  ok(!setFlagship(w4, 0, A4.id, tooBig).ok, 'his ship can\'t be worth more than his level allows');
  const noThr = { ...makeDesign('destroyer', 2), name: 'Brick' }; noThr.cells = noThr.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t));
  ok(!setFlagship(w4, 0, A4.id, noThr).ok, 'it has to fly');
  const mine = { ...makeDesign('cruiser', 9), name: 'My flagship' };
  ok(!setFlagship(w4, 1, A4.id, mine).ok, 'only his player redesigns it');
  ok(setFlagship(w4, 0, A4.id, mine).ok && w4.designs[A4.ship].name === 'My flagship' && A4.custom, 'a player\'s own design');
  ok(setFlagship(w4, 0, A4.id, null).ok && !A4.custom && worthOf(w4, A4.ship) <= flagshipBudget(A4.level), 'and back to the ready-made one');
  // A default design for a level (owner, 15 Dec 2026): ready-made and default ships of that level change, hand-customised ones stay.
  {
    const wd = JSON.parse(JSON.stringify(w4)), Ad = wd.admirals[A4.id];
    ok(!setFlagshipDefault(wd, 0, Ad.id, true).ok, 'default design: only from a redesigned ship');
    const free = wd.planets.filter((p) => p.owner === null && !p.horror).slice(0, 3);
    const more = free.map((P, k) => { P.owner = 0; P.garrison = []; buildShipyard(wd, 0, P.id, { ...makeDesign('frigate', 4), name: 'Picket' }); return admiralOf(wd, P); });
    const [Bready, Bhand, Bnew] = more;
    for (const B of [Bready, Bhand]) grantAdmiral(wd, B, levelFor(0).need);
    const hand = { ...makeDesign('destroyer', 5), name: 'Hand made' };
    ok(Bready.level === 2 && Bhand.level === 2 && setFlagship(wd, 0, Bhand.id, hand).ok, 'two more level 2 admirals, one redesigned by hand');
    const handShip = Bhand.ship;
    setFlagship(wd, 0, Ad.id, mine);
    const r = setFlagshipDefault(wd, 0, Ad.id, true);
    ok(!setFlagshipDefault(wd, 1, Ad.id, true).ok && r.ok && defaultShip(wd, 0, 2) === Ad.ship && defaultShip(wd, 1, 2) === null, 'default design: set by his player only, for his level');
    ok(Bready.ship === Ad.ship && Bready.dflt && Bhand.ship === handShip && !Bhand.dflt && r.n === 1, 'level 2 admirals on the ready-made ship change to it, hand-made ships stay');
    const mine2 = { ...makeDesign('cruiser', 7), name: 'Better flagship' };
    setFlagship(wd, 0, Ad.id, mine2); setFlagshipDefault(wd, 0, Ad.id, true);
    ok(Bready.ship === Ad.ship && wd.designs[Bready.ship].name === 'Better flagship' && Bhand.ship === handShip, 'a new default replaces the old default everywhere, hand-made ships still stay');
    ok(Bnew.level === 1 && !Bnew.custom, 'a level 1 admiral is untouched');
    grantAdmiral(wd, Bnew, levelFor(0).need);
    ok(Bnew.level === 2 && Bnew.ship === Ad.ship && Bnew.dflt, 'reaching level 2, an admiral gets the default design');
    grantAdmiral(wd, Bready, levelFor(1).need + levelFor(levelFor(0).need).need);
    ok(Bready.level === 3 && !Bready.custom && !Bready.dflt, 'at level 3 (no default there) a default ship grows into the ready-made one');
    ok(setFlagshipDefault(wd, 0, Ad.id, false).ok && defaultShip(wd, 0, 2) === null && !wd.flagshipDefaults[0], 'and it can be turned off');
    // Admiral designs (25 Dec 2026): a default for any level up to 2 past the highest admiral, with nobody there yet.
    const top = topDesignLevel(wd, 0), small = { ...makeDesign('destroyer', 5), name: 'Planned' };
    ok(top === 5 && !setLevelDesign(wd, 0, 6, small).ok && !setLevelDesign(wd, 0, 0, small).ok && !setLevelDesign(wd, 0, '2', small).ok, 'level designs: from 1 to two past the highest admiral (3), nothing else');
    ok(!setLevelDesign(wd, 0, 1, tooBig).ok && !setLevelDesign(wd, 0, 2, noThr).ok, 'level designs: the level\'s value and thrusters still count');
    const l2 = setLevelDesign(wd, 0, 2, small);
    ok(l2.ok && l2.n === 2 && wd.designs[Bnew.ship].name === 'Planned' && Bhand.ship === handShip && wd.designs[Bnew.ship].flagship, 'level designs: admirals of that level change, a hand-made ship stays');
    ok(setLevelDesign(wd, 0, 4, small).ok && defaultShip(wd, 0, 4) === Bnew.ship && defaultShip(wd, 1, 4) === null, 'level designs: a level nobody has reached yet');
    grantAdmiral(wd, Bready, levelFor(1400000 - 1).need * 2);
    ok(Bready.level === 4 && Bready.ship === Bnew.ship && Bready.dflt, 'and an admiral reaching it takes the ship');
    ok(setLevelDesign(wd, 0, 2, null).ok && setLevelDesign(wd, 0, 4, null).ok && !wd.flagshipDefaults[0], 'level designs: turned off again');
  }

  // A whole game with bots: every admiral is either parked or flying, every fleet has one, no ship belongs to nobody.
  for (const [seed, np] of [[5, 4], [9, 6]]) {
    const g = createAutoWorld({ players: Array.from({ length: np }, (_, k) => ({ name: `Bot${k}` })), seed });
    for (const p of g.players) makeBot(g, p.id);
    const R = fake3(g);
    let bad = null;
    for (let h = 1; h <= 4 * 24 && !bad; h++) {
      runWorld(g, h * HOUR_MS, R);
      for (const P of g.planets) for (const s of P.garrison) if (s.adm && !g.admirals[s.adm]) bad = `stack of an unknown admiral at ${P.name}`;
      for (const f of g.fleets) if (!f.adm || g.admirals[f.adm]?.fleet !== f.id) bad = `fleet ${f.id} has no admiral`;
      for (const a of Object.values(g.admirals)) if (a.active && (a.at !== null) === g.fleets.some((f) => f.id === a.fleet)) bad = `admiral ${a.name} is both or neither parked and flying`;
      for (const P of g.planets) for (const s of P.garrison) if (s.n > 0 && s.owner !== null && !g.designs[s.design].fixed && !s.adm) bad = `ships with no admiral at ${P.name}`;
    }
    const adm = Object.values(g.admirals);
    ok(!bad, `bot game (seed ${seed}, ${np} players, 4 days): admirals and fleets stay consistent${bad ? `: ${bad}` : ''}`);
    ok(adm.length >= np * 3 && adm.some((a) => a.level >= 2) && g.log.filter((e) => e.capture).length > 10, `bot game: ${adm.length} admirals, ${g.log.filter((e) => e.capture).length} captures, levels up to ${Math.max(...adm.map((a) => a.level))}`);
  }

  // A real battle: an admiral's ship that would be destroyed teleports out, leaving no wreck.
  {
    const fl = makeFlagship(1), foe = { ...makeDesign('cruiser', 3), name: 'Hunter' };
    const scen = makeBattleScenario([
      { team: 0, side: 0, owner: 0, design: 'F', n: 1, flag: 'a1' }, { team: 1, side: 1, owner: 1, design: 'E', n: 40 },
    ], (id) => (id === 'F' ? fl : foe), 7);
    const b = new Battle({ designs: scen.designs, ships: scen.ships, seed: scen.seed, maxTime: 240, ...battleOptions(scen) });
    let cut = -1; // pieces already shot off when it goes
    const tp = b.teleport.bind(b);
    b.teleport = (e) => { if (e.flag) cut = b.ents.filter((c) => c.parent === e.id).length; tp(e); };
    b.run();
    const res = readBattle(b, scen), rep = b.toReplay();
    const fe = b.byId[scen.groups[0].start];
    ok(fe.dead && res.groups[0].survived === 0 && rep.meta.teleports?.length === 1 && rep.meta.teleports[0][0] === fe.id, `40 cruisers vs a flagship: it teleports out (at ${(rep.meta.teleports?.[0]?.[1] ?? 0) / 10} s)`);
    ok(cut === b.ents.filter((e) => e.parent === fe.id).length && fe.alive === 0, 'and leaves no wreck (only pieces already cut off its hull stay)');
    ok(res.groups.every((g) => g.dealt !== undefined), 'battle results say how much damage each group did');
  }
  // 2.0 saves (no admirals) keep 2.0 rules: covered by the 2.0 tests above, which run on worlds without admirals.
}

// ---- 3.0: citizens, species, dynamic bounty, choosing a starting world (owner, 7 Dec 2026)
{
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Bot 1', bot: true }], seed: 41 });
  const A = w.players[0], H = w.planets[A.home], CH = w.citizens[H.id];
  ok(A.credits === 20000, 'players start with 20,000 credits');
  ok(CH.p[playerSpecies(0)] === HOME_CITIZENS && housingOf(CH) >= HOME_CITIZENS && Object.keys(CH.p).length === 1, 'a home world starts with 1,000 of its player\'s own species and room for them');
  ok(incomeOf(w, 0) === HOME_CITIZENS * 2 && incomeOf(w, 0) === 2000, `home income is tax + royalty: ${incomeOf(w, 0)} cr/h`);
  ok(incomeOf(w, 2) === 4000, 'bots still earn double');
  const deg = (id) => w.lanes.filter(([a, b]) => a === id || b === id).length;
  const M = w.planets.filter((P) => P.home < 0);
  ok(M.every((P) => Object.keys(w.citizens[P.id].p).join() === nativeSpecies(P.id) && popOf(w.citizens[P.id]) === planetIncome(deg(P.id))), 'every other world starts with its own native species, as many as its old income (lanes still count)');
  ok(new Set(Object.values(w.species).map((x) => x.name.toLowerCase())).size === Object.keys(w.species).length, `every species has its own name (${w.species.p0.name}, ${w.species.p1.name}, ${w.species[nativeSpecies(M[0].id)].name}…)`);
  ok(M.every((P) => worldIncome(w, P) === planetIncome(deg(P.id))), 'a militia world pays its holder the same as before (tax only, no royalties)');

  // Income between counts is exact, and the result doesn't depend on how time is split up.
  const w1 = JSON.parse(JSON.stringify(w)), w2 = JSON.parse(JSON.stringify(w));
  advanceTo(w1, HOUR_MS);
  ok(Math.abs(w1.players[0].credits - (20000 + 2000)) < 1e-6, 'an hour pays 2,000 (the home world is full until its next dome)');
  advanceTo(w1, 30 * HOUR_MS);
  const r = mulberry32(5);
  let t = 0;
  while (t < 30 * HOUR_MS) { t = Math.min(30 * HOUR_MS, t + Math.floor(r() * 0.37 * HOUR_MS)); advanceTo(w2, t); }
  ok(JSON.stringify(w1.citizens) === JSON.stringify(w2.citizens) && Math.abs(w1.players[0].credits - w2.players[0].credits) < 1e-3, 'one 30-hour jump and hundreds of small steps give the same citizens and credits');
  ok(w1.citizens[H.id].d === CH.d + Math.floor(30 / AUTO_DOME_HOURS), `a dome goes up by itself every ${AUTO_DOME_HOURS} hours (${CH.d} → ${w1.citizens[H.id].d} in 30 h)`);
  const g1 = JSON.parse(JSON.stringify(w)); advanceTo(g1, AUTO_DOME_HOURS * HOUR_MS); const p6 = popOf(g1.citizens[H.id]); advanceTo(g1, (AUTO_DOME_HOURS + 1) * HOUR_MS);
  const grew = popOf(g1.citizens[H.id]) - p6, room6 = housingOf(g1.citizens[H.id]) - p6;
  ok(Math.abs(grew - room6 * 0.01) < 0.05, `1% of the empty housing fills each hour (${grew.toFixed(2)} of ${room6.toFixed(0)} empty)`);

  // Royalties: Bo holds a world of Ann's citizens: Bo gets the tax, Ann still gets the royalties.
  const w3 = JSON.parse(JSON.stringify(w)), B0 = incomeOf(w3, 1);
  w3.planets[A.home].owner = 1;
  ok(incomeOf(w3, 1) === B0 + HOME_CITIZENS && incomeOf(w3, 0) === HOME_CITIZENS, `a world of Ann's citizens held by Bo: Bo gets the tax, Ann keeps the royalties (${incomeOf(w3, 1) - B0}, ${incomeOf(w3, 0)})`);

  // Domes and cloning vats.
  const w4 = JSON.parse(JSON.stringify(w)), X = M[0];
  ok(!buyBuildings(w4, 0, X.id, 'dome').ok, 'can\'t build on a world you don\'t hold');
  w4.planets[X.id].owner = 0;
  const before = w4.players[0].credits, d0 = w4.citizens[X.id].d;
  ok(buyBuildings(w4, 0, X.id, 'dome', 3).ok && w4.citizens[X.id].d === d0 + 3 && w4.players[0].credits === before - 3 * DOME_PRICE, `3 housing domes for ${3 * DOME_PRICE} cr`);
  ok(buyBuildings(w4, 0, X.id, 'vat', 2).ok && w4.citizens[X.id].v === 2, `2 cloning vats for ${2 * VAT_PRICE} cr`);
  ok(!buyBuildings(w4, 0, X.id, 'vat', 0).ok && !buyBuildings(w4, 0, X.id, 'tower').ok, 'bad orders refused');
  w4.players[0].credits = 10;
  ok(!buyBuildings(w4, 0, X.id, 'dome').ok, 'too dear refused');
  const own0 = w4.citizens[X.id].p[playerSpecies(0)] || 0, nat0 = w4.citizens[X.id].p[nativeSpecies(X.id)];
  advanceTo(w4, 3 * HOUR_MS);
  const own1 = w4.citizens[X.id].p[playerSpecies(0)] || 0;
  ok(own0 === 0 && Math.abs(own1 - 2 * VAT_RATE * 3) < 0.5 && w4.citizens[X.id].p[nativeSpecies(X.id)] > nat0, `the vats made ${own1.toFixed(1)} of Ann's species in 3 h, and the natives grew too`);
  const shareOwn = own1 / popOf(w4.citizens[X.id]);
  w4.citizens[X.id].v = 0; advanceTo(w4, 20 * HOUR_MS);
  ok(Math.abs((w4.citizens[X.id].p[playerSpecies(0)] || 0) / popOf(w4.citizens[X.id]) - shareOwn) < 0.002, 'without vats new citizens come in the mix already there');
  // A world with nobody on it grows nobody (owner, 11 Dec 2026: "if there is no species on a planet citizens shouldn't spawn
  // (for example a purge should get rid of everything then the player builds a clone vat)"); a vat brings your species.
  {
    const e4 = JSON.parse(JSON.stringify(w)), Y = M[1], CY = e4.citizens[Y.id];
    e4.planets[Y.id].owner = 0; CY.p = {}; CY.v = 0;
    advanceTo(e4, 12 * HOUR_MS);
    ok(popOf(CY) === 0 && Object.keys(CY.p).length === 0, `an emptied world stays empty for 12 h (${popOf(CY)} citizens)`);
    e4.players[0].credits += VAT_PRICE;
    ok(buyBuildings(e4, 0, Y.id, 'vat', 1).ok, 'a cloning vat on the empty world');
    advanceTo(e4, 15 * HOUR_MS);
    const n = CY.p[playerSpecies(0)] || 0;
    ok(Object.keys(CY.p).length === 1 && n > 3 * VAT_RATE - 0.5, `only Ann's species came, from the vat and then by growth (${n.toFixed(1)} in 3 h)`);
  }
  // Payback: a dome filled with your own species earns its price in about BUILDING_PAYBACK_HOURS hours (and a vat too).
  const p5 = JSON.parse(JSON.stringify(w)), q5 = JSON.parse(JSON.stringify(w));
  q5.citizens[H.id].d += 1; // q5 has one more dome than p5 from the start (Ann's home)
  advanceTo(p5, BUILDING_PAYBACK_HOURS * HOUR_MS); advanceTo(q5, BUILDING_PAYBACK_HOURS * HOUR_MS);
  const gain = q5.players[0].credits - p5.players[0].credits;
  ok(Math.abs(gain - DOME_PRICE) / DOME_PRICE < 0.06, `a dome pays for itself in ${BUILDING_PAYBACK_HOURS} h (${gain.toFixed(0)} of ${DOME_PRICE} cr)`);
  const v5 = JSON.parse(JSON.stringify(w)), u5 = JSON.parse(JSON.stringify(w));
  for (const x of [v5, u5]) x.citizens[H.id].d += 10; // room for the vat's citizens
  v5.citizens[H.id].v = 1;
  advanceTo(v5, BUILDING_PAYBACK_HOURS * HOUR_MS); advanceTo(u5, BUILDING_PAYBACK_HOURS * HOUR_MS);
  const vg = v5.players[0].credits - u5.players[0].credits;
  ok(Math.abs(vg - VAT_PRICE) / VAT_PRICE < 0.08, `a cloning vat pays for itself in ${BUILDING_PAYBACK_HOURS} h with room to fill (${vg.toFixed(0)} of ${VAT_PRICE} cr)`);

  // A captured world loses its vats, keeps its domes and citizens (who still pay their own player).
  {
    const c = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 42 });
    delete c.admirals; c.auto = false;
    const BH = c.planets[c.players[1].home], AH = c.planets[c.players[0].home];
    buyBuildings(c, 1, BH.id, 'vat', 2);
    c.planets.filter((P) => P.owner === null).at(-1).owner = 1; // a second world, so Bo isn't knocked out
    const domes = c.citizens[BH.id].d;
    const cor = { ...makeDesign('corvette', 3), name: 'Raider' }, id = registerDesign(c, 0, cor);
    addShips(AH, 0, id, 400);
    const sent = sendFleet(c, 0, AH.id, BH.id, { [id]: 400 }, { lanes: true, avoid: false });
    const win = (scen) => ({ groups: scen.groups.map((g) => { const k = new Array(16).fill(0); if (g.owner !== 0) k[scen.groups.find((x) => x.owner === 0).team] = g.n; return { ...g, survived: g.owner === 0 ? g.n : 0, killedBy: k, unclaimed: 0, dealt: g.owner === 0 ? 1000 : 0 }; }), routed: [], seconds: 30 });
    runWorld(c, c.clock + 48 * HOUR_MS, win);
    const e = c.log.find((x) => x.capture && x.planet === BH.id);
    ok(sent.ok && BH.owner === 0 && c.citizens[BH.id].v === 0 && c.citizens[BH.id].d >= domes && (c.citizens[BH.id].p[playerSpecies(1)] || 0) > HOME_CITIZENS * 0.95, 'a world taken: its cloning vats are destroyed, its domes and Bo\'s citizens stay');
    ok(e && /2 cloning vats destroyed/.test(e.text), `the log says so: "${e?.text.slice(0, 90)}…"`);
    ok(incomeOf(c, 1) >= HOME_CITIZENS * 0.95, `Bo still gets royalties from his citizens there (${Math.round(incomeOf(c, 1))} cr/h)`);
    const bt = c.log.find((x) => x.battle && /Bounty/.test(x.text));
    ok(bt && /5–15% of what each destroyed, by worlds held/.test(bt.text), 'the battle log names the 3.0 bounty');
  }

  // Bounty by worlds held, killer compared with victim.
  ok(bountyRate(1, 1) === BOUNTY_EVEN && bountyRate(5, 10) === bountyRate(25, 50) && bountyRate(10, 5) === bountyRate(50, 25), `only the ratio matters (5 v 10 = 25 v 50 = ${bountyRate(5, 10)})`);
  ok(bountyRate(4, 1) === BOUNTY_MIN && bountyRate(40, 1) === BOUNTY_MIN && bountyRate(1, 4) === BOUNTY_MAX && bountyRate(1, 40) === BOUNTY_MAX, 'from 5% (4× as many worlds or more) to 15% (4× fewer or less)');
  {
    const b = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 43 });
    const free = b.planets.filter((P) => P.owner === null);
    for (const P of free.slice(0, 3)) P.owner = 1; // Bo holds 4, Ann 1
    const K = (pairs) => new Map(pairs.map(([o, list]) => [o, new Map(list)]));
    const kb = payKillBounties(b, [{ id: 0 }, { id: 1 }], K([[0, [[1, 10000]]], [1, [[0, 10000]]]]));
    ok(kb[0] === Math.floor(10000 * BOUNTY_MAX) && kb[1] === Math.floor(10000 * BOUNTY_MIN), `small Ann destroys 10k of big Bo: ${kb[0]} (top rate); Bo destroys 10k of Ann: ${kb[1]} (bottom rate)`);
    const km = payKillBounties(b, [{ id: 0 }, { id: null }], K([[0, [[null, 10000]]]]));
    const kn = payKillBounties(b, [{ id: 1 }, { id: null }], K([[1, [[null, 10000]]]]), new Map([[null, 2000]]), new Map([[null, 1000]]));
    ok(km[0] === Math.floor(10000 * BOUNTY_MAX) && kn[1] === Math.floor(13000 * BOUNTY_MAX), `militia always pays the top rate: Ann with 1 world ${km[0]}, Bo with 4 ${kn[1]} (razed and unclaimed too)`);
    const c2 = noCitizens(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 43 }));
    const old = payKillBounties(c2, [{ id: 0 }, { id: 1 }], K([[0, [[1, 10000]]]]));
    ok(old[0] === 1000, 'a save from before 3.0 keeps the flat 10%');
  }

  // Choosing a starting world.
  {
    const h = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'P2', open: true }, { name: 'Cy' }, { name: 'Bot 1', bot: true }], seed: 44 });
    const homes = h.players.map((p) => p.home);
    ok(mayChooseHome(h, 0) && !mayChooseHome(h, 3), 'people may pick another starting world, bots don\'t');
    const ch = homeChoices(h, 0);
    ok(ch[0] === homes[0] && ch.includes(homes[1]) && ch.includes(homes[2]) && !ch.includes(homes[3]), 'Ann may keep hers or take an open seat\'s or Cy\'s (not a bot\'s)');
    ok(!chooseHome(h, 0, homes[3]).ok && !chooseHome(h, 0, h.planets.find((P) => P.owner === null).id).ok, 'not a bot\'s world, not a militia world');
    ok(chooseHome(h, 0, homes[1]).ok, 'Ann moves to the open seat\'s world');
    ok(h.players[0].home === homes[1] && h.players[1].home === homes[0] && h.planets[homes[1]].owner === 0 && h.planets[homes[0]].owner === 1, 'the two seats swap worlds');
    ok(h.citizens[homes[1]].p[playerSpecies(0)] === HOME_CITIZENS && h.citizens[homes[0]].p[playerSpecies(1)] === HOME_CITIZENS, 'each player\'s own species goes with them');
    ok(!mayChooseHome(h, 0) && !chooseHome(h, 0, homes[2]).ok, 'Ann can\'t move again');
    ok(!homeChoices(h, 1).includes(homes[1]) && homeChoices(h, 2).length === 2, 'Ann\'s new world isn\'t on offer any more; P2\'s old one is');
    const des = { ...makeDesign('frigate', 2), name: 'F' };
    h.players[2].credits = 1e6;
    ok(buildShipyard(h, 2, homes[2], des).ok && !mayChooseHome(h, 2) && homeChoices(h, 1).length === 1, 'building a shipyard settles Cy, so his world is off the list');
    ok(chooseHome(h, 1, homes[0]).ok && !mayChooseHome(h, 1), 'keeping your own world settles you too');
  }

  // Species names and pictures.
  {
    const s2 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 45 });
    ok(renameSpecies(s2, 0, '  The   Glorbs ').ok && s2.species.p0.name === 'The Glorbs', 'rename a species (spaces tidied)');
    ok(!renameSpecies(s2, 1, 'the glorbs').ok && !renameSpecies(s2, 1, 'x'.repeat(31)).ok && !renameSpecies(s2, 1, '').ok, 'no duplicate, too long or empty names');
    ok(setSpeciesPortrait(s2, 0, 'abcdef012345.webp').ok && s2.species.p0.img === 'abcdef012345.webp' && setSpeciesPortrait(s2, 0, null).ok && !s2.species.p0.img, 'a portrait is set and removed');
    const late = addLatePlayer(s2, { x: s2.radius * 1.2, y: 0, credits: 5000 });
    if (late.ok) ok(s2.citizens[late.planet].p[playerSpecies(late.player)] === HOME_CITIZENS && s2.species[playerSpecies(late.player)], 'a late player gets a species and home citizens too');
  }

  // A save from before 3.0 keeps fixed incomes.
  {
    const o = noCitizens(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 46 }));
    upgradeWorld(o);
    const c0 = o.players[0].credits;
    advanceTo(o, HOUR_MS);
    ok(!o.citizens && Math.abs(o.players[0].credits - c0 - HOME_INCOME) < 1e-6, '2.0 saves keep fixed incomes (no citizens)');
  }
}


// ---- 3.0: diplomacy levels and trade (owner, 7 Dec 2026: "diplomacy options should be allied, trading, neutral and at
// war/enemies… merchant shipyard… 5 ships every 90 minutes… a route chosen by the player… every planet will have a list of
// resources some they need and some they produce… the owner of every planet the ships go through will get paid a toll…
// cargo hold block… cloning vats block… makes 10 citizens… at every world on the trade route… the amount is calculated as
// soon as the trip starts"). Asked first: only war fights, peace worlds are walls; agree up, drop alone, start at war; route
// worlds = own, allies', trading partners'; vats 10 per unit per trip, no housing limit.
{
  const T = await import('../src/world/world.js');
  const E = await import('../src/shared/economy.js');
  // Diplomacy levels.
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }], seed: 71 });
  ok(T.relationOf(w, 0, 1) === 'war' && T.hostile(w, 0, 1) && T.relationOf(w, 0, null) === 'war', 'everyone starts at war; militia is always at war');
  ok(!T.proposeAlliance(w, 0, 1, 'war').ok && !T.proposeAlliance(w, 0, 1, 'bogus').ok, 'war or nonsense can\'t be proposed');
  ok(T.proposeAlliance(w, 0, 1, 'trade').ok && T.relationOf(w, 0, 1) === 'war' && T.proposalLevel(T.proposalOf(w, 0, 1)) === 'trade', 'a trade proposal waits for the other player');
  ok(T.acceptAlliance(w, 1, 0).ok && T.relationOf(w, 0, 1) === 'trade' && !T.hostile(w, 0, 1) && T.atPeace(w, 0, 1) && !allied(w, 0, 1), 'accepted: trading, at peace, not allied');
  ok(!T.proposeAlliance(w, 0, 1, 'neutral').ok && !T.dropRelation(w, 0, 1, 'ally').ok, 'can\'t propose a lower level or drop to a higher one');
  ok(T.proposeAlliance(w, 1, 0, 'ally').ok && T.proposeAlliance(w, 0, 1, 'ally').agreed && allied(w, 0, 1), 'proposing back the same level accepts it');
  ok(T.dropRelation(w, 0, 1, 'neutral').ok && T.relationOf(w, 0, 1) === 'neutral' && T.atPeace(w, 0, 1), 'either side drops alone (ally to neutral)');
  ok(T.dropRelation(w, 1, 0, 'war').ok && T.hostile(w, 0, 1), 'and can declare war alone');
  const old = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 72 });
  old.proposals.push({ from: 0, to: 1, t: 0 }); // a proposal from before trade: an alliance
  ok(T.acceptAlliance(old, 1, 0).ok && allied(old, 0, 1), 'proposals from before the levels are alliances');
  ok(breakAlliance(old, 0, 1).ok && T.relationOf(old, 0, 1) === 'war', 'breaking an alliance still means war');

  // Peace: fleets never head for or through a peaceful player's world, and a fleet arriving after peace was made turns back.
  const pw = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 73 });
  const L = T.worldLanes(pw), home = pw.players[0].home;
  for (const v of L.get(home)) pw.planets[v].owner = 1; // Bo holds every world next to Ann's home
  ok(nextHop(pw, home, 0) !== null && pw.planets[nextHop(pw, home, 0).hop].owner === 1, 'at war: Ann goes for Bo\'s world next door');
  T.proposeAlliance(pw, 0, 1, 'neutral'); T.acceptAlliance(pw, 1, 0);
  ok(nextHop(pw, home, 0) === null, 'at peace: Bo\'s worlds are neither targets nor a way through');
  const nb = [...L.get(home)][0];
  const f = { id: 999, owner: 0, ships: {}, legs: [{ from: home, to: nb, lane: true, at: 0 }], leg: 0 };
  ok(planEvent(pw, { kind: 'fleet', fleet: f }).kind === 'peace', 'a fleet reaching a peaceful player\'s world turns back');

  // Resources.
  const tw = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }, { name: 'Di' }], seed: 74 });
  // 11 Dec 2026 (owner: "each planet makes one resource and wants 3, 1 common, 1 uncommon, 1 rare… 2 rare, 4 uncommon and 8
  // common… for every 14 planets 2 make rare, 4 make uncommon and 8 make common"; and the bug: "Exotic crystals, 3 make, 1 want").
  const tier = (k) => T.RESOURCE[k].tier;
  ok(T.RESOURCES.filter((R) => R.tier === 'rare').length === 2 && T.RESOURCES.filter((R) => R.tier === 'uncommon').length === 4 && T.RESOURCES.filter((R) => R.tier === 'common').length === 8, '2 rare, 4 uncommon and 8 common resources');
  ok(T.tradeOn(tw) && tw.planets.every((P) => tw.goods[P.id].m.length === 1 && T.RESOURCES.some((R) => R.key === tw.goods[P.id].m[0])), 'every world makes exactly one resource');
  ok(tw.planets.every((P) => tw.goods[P.id].w.length === 3 && ['common', 'uncommon', 'rare'].every((t) => tw.goods[P.id].w.filter((k) => tier(k) === t).length === 1)), 'every world wants one common, one uncommon and one rare resource');
  ok(tw.planets.every((P) => !tw.goods[P.id].w.some((k) => tw.goods[P.id].m.includes(k))), 'no world wants what it makes');
  ok(tw.planets.filter((P) => P.home >= 0).every((P) => tier(tw.goods[P.id].m[0]) === 'common'), 'home worlds make a common resource');
  for (const [np, sd] of [[2, 1], [4, 74], [6, 5], [14, 3]]) {
    const bw = np === 4 ? tw : createWorld0({ players: Array.from({ length: np }, (_, i) => ({ name: `P${i}` })), seed: sd }), N = bw.planets.length;
    const wt = (k) => bw.planets.filter((P) => bw.goods[P.id].w.includes(k)).length, mk = (k) => bw.planets.filter((P) => bw.goods[P.id].m.includes(k)).length;
    const counts = T.RESOURCES.map((R) => `${R.key} ${mk(R.key)}/${wt(R.key)}`).join(', ');
    ok(T.RESOURCES.every((R) => Math.abs(mk(R.key) - N / 14) <= 1), `${np} players (${N} worlds): each resource made by about 1 world in 14 (made/wanted: ${counts})`);
    for (const t of ['common', 'uncommon', 'rare']) {
      const L = T.RESOURCES.filter((R) => R.tier === t), w = L.map((R) => wt(R.key));
      ok(Math.max(...w) - Math.min(...w) <= 2 && Math.min(...w) >= Math.floor(N / L.length) - 1, `${np} players: every ${t} resource wanted by about as many worlds (${w.join(', ')})`);
    }
  }
  const same = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }, { name: 'Di' }], seed: 74 });
  ok(JSON.stringify(same.goods) === JSON.stringify(tw.goods), 'same seed, same resources');

  // Merchant designs and shipyards.
  const Wd = 13, Hd = 12, cells = new Uint8Array(Wd * Hd);
  for (let y = 0; y < 10; y++) for (let x = 1; x < 11; x++) cells[y * Wd + x] = BT.CARGO;
  for (let x = 0; x < Wd; x++) { cells[10 * Wd + x] = BT.FRAME; cells[11 * Wd + x] = BT.FRAME; }
  for (let y = 0; y < 10; y++) { cells[y * Wd] = BT.THRUSTER; cells[y * Wd + 11] = BT.FRAME; cells[y * Wd + 12] = BT.FRAME; }
  cells[10 * Wd + 12] = BT.HUB;
  const hauler = { name: 'Hauler', cls: 'cruiser', w: Wd, h: Hd, cells, hub: 10 * Wd + 12, stance: 'line' };
  const vatter = { ...hauler, name: 'Vatter', cells: cells.map((t) => (t === BT.CARGO ? BT.CLONE : t)) };
  const noCargo = { ...hauler, name: 'Empty', cells: cells.map((t) => (t === BT.CARGO ? BT.FRAME : t)) };
  const A = tw.players[0], ah = A.home;
  ok(!buildShipyard(tw, 0, ah, hauler).ok, 'a warship shipyard refuses cargo holds');
  ok(T.defenseProblem(hauler), 'defences can\'t carry cargo holds');
  ok(!T.merchantProblem(noCargo), 'a merchant ship needs no cargo hold or cloning vats (18 Dec 2026: a pirate trap)');
  ok(!T.buildMerchantYard(tw, 1, ah, hauler).ok, 'only on your own world');
  const c0 = A.credits, r1 = T.buildMerchantYard(tw, 0, ah, hauler);
  ok(r1.ok && Math.abs(c0 - A.credits - E.merchantYardPrice(hauler)) < 1e-6 && Math.abs(E.merchantYardPrice(hauler) - 3 * designCost(hauler)) < 1e-6 && tw.designs[r1.yard.design].merchant && tw.designs[r1.yard.design].cargo === 1, `a merchant shipyard costs ${E.MERCHANT_YARD_MULT}× its ship (${E.merchantYardPrice(hauler)} cr)`);
  A.credits += 100000;
  ok(T.buildMerchantYard(tw, 0, ah, vatter).ok && T.fleetOf(tw, tw.planets[ah]).ships === 2, 'more merchant shipyards on one world');

  // Routes.
  const TL = T.worldLanes(tw), n1 = [...TL.get(ah)][0], n2 = [...TL.get(n1)].find((v) => v !== ah);
  const far = tw.planets.find((P) => P.id !== ah && !TL.get(ah).has(P.id)).id;
  ok(!T.setRoute(tw, 0, ah, [ah, n1]).ok, 'militia worlds aren\'t on routes');
  tw.planets[n1].owner = 0; tw.planets[n2].owner = 1;
  ok(T.setRoute(tw, 0, ah, [ah, n1]).ok, 'a route to your own world next door');
  ok(!T.setRoute(tw, 0, ah, [ah, far]).ok && !T.setRoute(tw, 0, ah, [ah, n1, ah]).ok && !T.setRoute(tw, 1, ah, [ah, n1]).ok, 'no jumps without a hyperlane, no world twice, only from your own world');
  ok(!T.setRoute(tw, 0, ah, [ah, n1, n2]).ok, 'an enemy\'s world can\'t be on a route');
  T.proposeAlliance(tw, 0, 1, 'neutral'); T.acceptAlliance(tw, 1, 0);
  ok(!T.setRoute(tw, 0, ah, [ah, n1, n2]).ok, 'nor a neutral player\'s');
  T.proposeAlliance(tw, 0, 1, 'trade'); T.acceptAlliance(tw, 1, 0);
  ok(T.setRoute(tw, 0, ah, [ah, n1, n2]).ok, 'a trading partner\'s world can');
  { // no length limit (owner, 11 Dec 2026): a 14-world chain of Ann's worlds is a route
    const lw = structuredClone(tw), adj = T.worldLanes(lw), chain = [ah];
    const grow = () => { if (chain.length >= 14) return true; for (const b of adj.get(chain.at(-1)) || []) if (!chain.includes(b)) { chain.push(b); if (grow()) return true; chain.pop(); } return false; };
    grow();
    for (const id of chain) lw.planets[id].owner = 0;
    ok(chain.length === 14 && T.routeProblem(lw, 0, chain) === null, `a ${chain.length}-world route has no length limit`);
  }

  // A route with a match pays more: make n2 want what n1 makes.
  tw.goods[n1].m = ['he3']; tw.goods[n2].w = ['he3']; tw.goods[ah].w = []; tw.goods[ah].m = ['ice']; tw.goods[n1].w = []; tw.goods[n2].m = ['ore'];
  const q = T.quoteTrip(tw, 0, ah);
  const holds = E.MERCHANT_SHIPS * 1, profit = holds * (E.TRADE_BASE + E.RESOURCE_VALUE.rare), toll = Math.round(profit * E.TOLL_SHARE);
  ok(q.ok && q.matches.length === 1 && q.holds === holds && q.profit === profit && q.tolls.length === 1 && q.tolls[0][0] === 1 && q.tolls[0][1] === toll && q.net === profit, `quote: ${holds} holds × (${E.TRADE_BASE} + ${E.RESOURCE_VALUE.rare}) = ${profit}, all Ann's; ${toll} toll to Bo on top`);
  ok(q.clones === E.MERCHANT_SHIPS * E.CLONES_PER_VAT && q.hours > 0 && Number.isFinite(q.hours), 'the vats ship makes citizens; the trip has a length');
  const noMatch = T.quoteTrip(tw, 0, ah, [ah, n1]);
  ok(noMatch.profit === holds * E.TRADE_BASE && noMatch.tolls.length === 0, 'without a match each hold earns only the base');

  // Trips: leave every interval, come home at the timer, pay the owner, the tolls and the citizens.
  const a0 = A.credits, b0 = tw.players[1].credits;
  const popBefore = tw.citizens[n2].p[playerSpecies(0)] || 0, housing = housingOf(tw.citizens[n2]);
  const firstOff = tw.planets[ah].mnext;
  runWorld(tw, firstOff, () => { throw new Error('no battles here'); });
  ok(tw.trips.length === 1 && tw.trips[0].net === q.net && tw.trips[0].back === firstOff + Math.round(q.hours * HOUR_MS), 'the first merchants leave on time, their pay fixed when they leave');
  const back = tw.trips[0].back;
  runWorld(tw, back - 1, () => { throw new Error('no battles here'); });
  ok(!(A.trade?.trips), 'nothing is paid before they get home');
  const aMid = A.credits, bMid = tw.players[1].credits;
  runWorld(tw, back, () => { throw new Error('no battles here'); });
  ok(A.trade.trips === 1 && A.trade.earned === profit && Math.abs(A.credits - aMid - profit) < 1, 'home: Ann is paid the whole profit (17 Dec 2026: tolls come on top)');
  { // a trip that left under the old rule (pay less tolls) is paid in full after an upgrade
    const old = { trips: [{ profit: 800, net: 640, tolls: [[1, 160]] }] };
    upgradeWorld(structuredClone({ ...tw, trips: old.trips })).trips.forEach((T) => ok(T.net === 800, 'a trip already out when tolls changed pays in full'));
  }
  ok(tw.players[1].trade.tolls === toll && Math.abs(tw.players[1].credits - bMid - toll) < 1, 'Bo is paid the toll');
  ok(Math.abs((tw.citizens[n2].p[playerSpecies(0)] || 0) - popBefore - q.clones) < 1e-6 && tw.citizens[ah].p[playerSpecies(0)] > 0, 'the vats\' citizens appear at every world on the route');
  const many = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 75 }), mh = many.players[0].home, mn = [...T.worldLanes(many).get(mh)][0];
  many.planets[mn].owner = 0; many.players[0].credits += 100000; T.buildMerchantYard(many, 0, mh, vatter); T.setRoute(many, 0, mh, [mh, mn]);
  many.citizens[mn].d = 0; // no housing at all: vats' citizens still arrive (owner's choice)
  for (const k of Object.keys(many.citizens[mn].p)) many.citizens[mn].p[k] = 2000; // and a crowd that more domes won't house in 30 h
  runWorld(many, 30 * HOUR_MS, () => { throw new Error('no battles here'); });
  ok((many.citizens[mn].p[playerSpecies(0)] || 0) > 0 && popOf(many.citizens[mn]) > housingOf(many.citizens[mn]), 'cloning vats on merchant ships ignore housing');
  ok(many.players[0].trade.trips >= 10 && many.trips.length >= 1, `trips keep leaving every ${E.MERCHANT_INTERVAL_MIN} min (${many.players[0].trade.trips} home in 30 h)`);
  void a0; void b0; void housing;

  // A blocked route sails only as far as it can; a captured world loses its merchant shipyards and route.
  T.dropRelation(tw, 1, 0, 'neutral');
  const qb = T.quoteTrip(tw, 0, ah);
  ok(qb.ok && qb.blocked && qb.stops.length === 2, 'trade ended: merchants stop short of Bo\'s world');
  const loaded = JSON.parse(JSON.stringify(tw));
  ok(T.quoteTrip(loaded, 0, ah).net === qb.net, 'trade survives a save and load');
  T.tradeCapture(tw, tw.planets[ah]);
  ok(!tw.planets[ah].myards && !tw.routes[ah] && T.tradeDue(tw, Infinity)?.kind === 'trip', 'a captured world loses its merchant shipyards and route; trips out still come home');
  const o2 = noCitizens(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 76 }));
  delete o2.goods; delete o2.routes; delete o2.trips; upgradeWorld(o2);
  ok(!T.tradeOn(o2) && T.tradeDue(o2, Infinity) === null && !T.buildMerchantYard(o2, 0, o2.players[0].home, hauler).ok, 'saves from before trade have no trade');
}

// ---- 3.0: piracy (owner, 7 Dec 2026: "Pirate ships can be hired from any ship desgin(not defence or merchant or admiral) in
// the game and cost exactly the ship cost… they are not tied to any planet… send them to intercept when a merchant fleet is
// created… Pirate fleets are anonymous… If a pirate fleet defeats a merchant fleet they get every credit the fleet would of
// earned including toll money… For every clone vat… that amount of clone vats… for free… if they fail… income is reduced by the
// amount of cargo bays and clone vats destroyed… continue to intercept… till recalled or defeated… sent to upcoming battles…
// join the side requested… will not earn credits for ships they destroy. Destroying Pirate ships always gives max bounty 20%").
// Asked first: anonymous on screen only; no citizens for pirates (the route's simply aren't made); several pirate fleets at one
// departure fight each other too; anyone's designs.
{
  const T = await import('../src/world/world.js');
  const E = await import('../src/shared/economy.js');
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }], seed: 81 });
  const Wd = 13, Hd = 12, cells = new Uint8Array(Wd * Hd);
  for (let y = 0; y < 10; y++) for (let x = 1; x < 11; x++) cells[y * Wd + x] = BT.CARGO;
  for (let x = 0; x < Wd; x++) { cells[10 * Wd + x] = BT.FRAME; cells[11 * Wd + x] = BT.FRAME; }
  for (let y = 0; y < 10; y++) { cells[y * Wd] = BT.THRUSTER; cells[y * Wd + 11] = BT.FRAME; cells[y * Wd + 12] = BT.FRAME; }
  cells[10 * Wd + 12] = BT.HUB;
  const hauler = { name: 'Hauler', cls: 'cruiser', w: Wd, h: Hd, cells, hub: 10 * Wd + 12, stance: 'line' };
  const vatter = { ...hauler, name: 'Vatter', cells: cells.map((t) => (t === BT.CARGO ? BT.CLONE : t)) };
  const A = w.players[0], Bo = w.players[1], ah = A.home;
  A.credits += 300000; Bo.credits += 300000;
  ok(T.buildMerchantYard(w, 0, ah, hauler).ok && T.buildMerchantYard(w, 0, ah, vatter).ok, 'Ann has merchant shipyards');
  const n1 = [...T.worldLanes(w).get(ah)][0];
  w.planets[n1].owner = 0;
  ok(T.setRoute(w, 0, ah, [ah, n1]).ok, 'and a route');
  // Hiring: any ship design in play, at exactly its price; not defences, merchants or admirals' ships.
  const frig = registerDesign(w, 2, makeDesign('frigate', 5)); // Cy's design: anyone's designs can be hired
  const fort = registerDesign(w, 2, { ...makeDesign('cruiser', 6), name: 'Fort' }, true);
  const mDesign = w.planets[ah].myards[0].design;
  buildShipyard(w, 2, w.players[2].home, makeDesign('destroyer', 7)); // brings Cy an admiral with a flagship
  const flag = Object.keys(w.designs).find((id) => w.designs[id].flagship);
  ok(!T.hirePirates(w, 1, fort, 1).ok && !T.hirePirates(w, 1, mDesign, 1).ok && (!flag || !T.hirePirates(w, 1, flag, 1).ok), 'defences, merchant ships and admirals\' ships can\'t be hired');
  ok(T.hireableDesigns(w).includes(frig) && !T.hireableDesigns(w).includes(fort), 'any player\'s ship designs can');
  const b0 = Bo.credits, h1 = T.hirePirates(w, 1, frig, 12);
  ok(h1.ok && Math.abs(b0 - Bo.credits - 12 * worthOf(w, frig)) < 1e-6 && h1.fleet.ships[frig] === 12 && h1.fleet.owner === 1, 'pirates cost exactly the ship\'s price and join a new pirate fleet at once');
  ok(T.hirePirates(w, 1, frig, 3, h1.fleet.id).ok && h1.fleet.ships[frig] === 15 && T.pirateFleetsOf(w, 1).length === 1, 'more can be hired into the same fleet');
  ok(!T.hirePirates(w, 1, frig, 0).ok && !T.hirePirates(w, 0, frig, 1, h1.fleet.id).ok, 'no zero hires; nobody hires into someone else\'s fleet');
  // Orders.
  ok(!T.setPirateTarget(w, 0, h1.fleet.id, { kind: 'merchant', planet: ah }).ok, 'only the fleet\'s owner gives it orders');
  const own = T.hirePirates(w, 0, frig, 1).fleet;
  ok(!T.setPirateTarget(w, 0, own.id, { kind: 'merchant', planet: ah }).ok, 'nobody robs their own merchants');
  ok(!T.setPirateTarget(w, 1, h1.fleet.id, { kind: 'merchant', planet: n1 }).ok, 'only worlds with merchant shipyards');
  ok(T.setPirateTarget(w, 1, h1.fleet.id, { kind: 'merchant', planet: ah }).ok && T.merchantTargets(w, 1).includes(ah), 'Bo lies in wait for Ann\'s merchants');
  // The departure is a battle; unarmed merchants are hunted down; Bo takes the whole trip's pay and the vats.
  const q = T.quoteTrip(w, 0, ah);
  ok(q.ok && q.vats === E.MERCHANT_SHIPS && q.profit > 0, 'the trip is worth robbing');
  const firstOff = w.planets[ah].mnext;
  const bBefore = Bo.credits, aBefore = A.credits, tripsBefore = w.trips.length;
  const calm = JSON.parse(JSON.stringify(w)); // the same world with the pirates recalled: what Bo would have had anyway
  calm.pirates.fleets.forEach((F) => { F.target = null; });
  runWorld(calm, firstOff, () => { throw new Error('no battle without pirates'); });
  const bCalm = calm.players[1].credits, aCalm = calm.players[0].credits;
  let seen = null;
  runWorld(w, firstOff, (scen) => { seen = scen; return resolve(scen); });
  ok(seen && seen.teams === 2 && seen.owners[1] === T.PIRATE && seen.ambush, 'the merchants\' departure became a battle');
  ok(seen.ships.some((sh) => sh.cargo) && lastBattle.b.byId.filter((e) => e.cargo).length === 2 * E.MERCHANT_SHIPS, 'merchant ships are in it');
  const ent = w.log[w.log.length - 1];
  ok(ent.battle?.pirates && ent.battle.won && w.trips.length === tripsBefore, `pirates won: no trip sails (${ent.battle.seconds} s)`);
  console.log(`  pirate ambush: ${ent.text}`);
  ok(Math.abs(Bo.credits - bCalm - q.profit) < 1 && Bo.freeVats === q.vats && !Bo.vatLoot, `Bo took the whole pay, tolls included (+${q.profit}), and ${q.vats} free cloning vat${q.vats > 1 ? 's' : ''} (one for each unit robbed)`);
  ok(!/Bo/.test(ent.text) && !ent.battle.players.some((x) => x.id === 1) && ent.battle.players.some((x) => x.id === T.PIRATE) && T.playerName(w, T.PIRATE) === 'Pirates', 'anonymous: the log and record say Pirates, never Bo');
  ok(h1.fleet.target?.planet === ah && countShips(h1.fleet.ships) > 0 && h1.fleet.stats.loot === q.profit, 'the pirates keep waiting for the next merchants');
  // 20 Dec 2026 (owner): a pirate fleet rests 2 h 50 min after every battle: on one route it robs every second departure.
  {
    const F = h1.fleet, nextOff = w.planets[ah].mnext, M = T.MERCHANT_MS;
    ok(E.PIRATE_REST_MIN === 170 && F.rest === firstOff + T.PIRATE_REST_MS && T.restingAt(F, w.clock) && nextOff === firstOff + M && F.rest > nextOff && F.rest <= firstOff + 2 * M, `it rests ${E.PIRATE_REST_MIN} min: past the next departure, ready for the one after`);
    const wr = JSON.parse(JSON.stringify(w)), Fr = wr.pirates.fleets.find((x) => x.id === F.id);
    const amb = [];
    runWorld(wr, firstOff + 2 * M, (scen) => { if (scen.ambush) amb.push(wr.clock); return resolve(scen); });
    ok(amb.length === 1 && Fr.stats.battles === 2 && Fr.rest === firstOff + 2 * M + T.PIRATE_REST_MS, `so the next merchants get away and it robs the ones after (${amb.length} more raid in 3 h)`);
    const wq = JSON.parse(JSON.stringify(w)), Fq = wq.pirates.fleets.find((x) => x.id === F.id);
    wq.clock = F.rest;
    ok(T.ambushersAt(wq, wq.planets[ah]).length === 1, 'waiting at the route when the rest ends');
    wq.clock = F.rest - 1;
    ok(T.ambushersAt(wq, wq.planets[ah]).length === 0 && T.restingAt(Fq, wq.clock), 'but not a minute sooner: anything before then goes by without it');
    const ws = { ...wq, sieges: [{ id: 999, planet: n1, startsAt: F.rest - 60000, fleets: [] }] };
    ok(!T.setPirateTarget(ws, 1, Fq.id, { kind: 'battle', siege: 999, side: 0 }).ok, 'nor can it be sent to a battle that starts while it rests');
    ok(T.joinersOf(ws, ws.sieges[0]).length === 0, 'and never joins one');
  }
  ok(Math.abs(A.credits - aCalm) < 1e-6 && calm.trips.length === tripsBefore + 1, 'Ann got nothing from it (unrobbed, her merchants would have sailed)'); void bBefore; void aBefore;
  // Free vats: one for each vat unit robbed (owner, 11 Dec 2026: "they now transfer 1 to 1"; was one per 10, counted over
  // raids); the first ones Bo builds cost nothing.
  {
    const pz = {};
    ok(E.VATS_PER_FREE_VAT === 1 && T.lootVats(pz, 9) === 9 && pz.freeVats === 9 && !pz.vatLoot && T.lootVats(pz, 3) === 3 && pz.freeVats === 12, '9 vat units then 3: 12 free vats');
    ok(T.lootVats(pz, 0.5) === 0 && pz.vatLoot === 0.5 && T.lootVats(pz, 0.5) === 1 && pz.freeVats === 13 && !pz.vatLoot, 'half a unit twice (a damaged ship): one more');
  }
  T.lootVats(Bo, E.VATS_PER_FREE_VAT * 2 - q.vats);
  const bv = Bo.credits, r = buyBuildings(w, 1, Bo.home, 'vat', 3);
  ok(r.ok && r.free === 2 && Math.abs(bv - Bo.credits - E.VAT_PRICE) < 1e-6 && !Bo.freeVats && Bo.vatLoot === 0, '2 free vats from 20 robbed units, the next one paid for');
  { // 24 Dec 2026: the Pirates window says when nothing sails from the world a fleet waits at
    const x = JSON.parse(JSON.stringify(w)), stop = x.routes[ah].stops[1];
    ok(T.notSailing(x, ah) === null, 'merchants with a route sail');
    x.planets[stop].owner = null; ok(/blocked/.test(T.notSailing(x, ah)), 'a blocked route: nothing sails');
    delete x.routes[ah]; ok(/no trade route/.test(T.notSailing(x, ah)) && T.planAmbush(x, ah) === null, 'no route: nothing sails, nothing to rob');
  }
  // Merchants who hold out sail with what's left; beaten pirates go back with no orders; destroying them pays 20%.
  const w2 = JSON.parse(JSON.stringify(w)); // also: a save and load keeps pirates
  const F2 = w2.pirates.fleets.find((F) => F.owner === 1);
  ok(F2.rest > w2.clock, 'a save and load keeps the rest'); delete F2.rest; // (it just fought: rested here so the next departure is a battle, 20 Dec 2026)
  ok(F2 && F2.target?.kind === 'merchant', 'pirate fleets survive a save and load');
  const q2 = T.quoteTrip(w2, 0, ah), a2 = w2.players[0].credits;
  const fake = (scen) => ({ routed: [], seconds: 60, attackerWon: false, groups: scen.groups.map((g) => (g.merchant
    ? { ...g, survived: g.n, holdsLeft: (w2.designs[g.design].cargo || 0) * g.n * 0.5, vatsLeft: (w2.designs[g.design].clones || 0) * g.n * 0.5, killedBy: [0, 0], unclaimed: 0 }
    : { ...g, survived: 1, killedBy: [g.n - 1, 0], unclaimed: 0 })) });
  // pirates lose all but one and break and run
  runWorld(w2, w2.planets[ah].mnext, (scen) => { const R = fake(scen); R.routed = [0, 1]; return R; });
  const T2 = w2.trips[w2.trips.length - 1];
  ok(T2 && T2.holds === q2.holds / 2 && T2.vats === q2.vats / 2 && T2.net < q2.net && T2.clones === q2.clones / 2, 'merchants that held out sail with half their holds and vats: half the pay and citizens');
  ok(F2.target === null && countShips(F2.ships) === 1 && /Beaten/.test(F2.last.text), 'beaten pirates go back to the pirate screen with their survivors, no orders');
  const killed = Object.values(w2.log[w2.log.length - 1].battle.bounty)[0];
  { // 23 Dec 2026: "go back" ticked on Auto replenish: once rebuilt, the same trade route again; off unless ticked
    const AB = await import('../src/world/autoBuild.js');
    const noBattle = () => { throw new Error('no battle expected'); };
    const beat = (again) => { // Bo's fleet replenished at 15, then beaten down to `left` ships
      const x = JSON.parse(JSON.stringify(w)), F = x.pirates.fleets.find((q) => q.owner === 1);
      delete F.rest; x.players[1].credits = 0;
      ok(!AB.setAutoPirateAgain(x, 1, F.id, true).ok, 'nothing to tick before Auto replenish is on');
      ok(AB.setAutoPirate(x, 1, F.id).ok && !AB.autoPirateRule(x, F).again, 'going back is off to begin with');
      if (again) ok(!AB.setAutoPirateAgain(x, 0, F.id, true).ok && AB.setAutoPirateAgain(x, 1, F.id, true).ok, 'only its owner can tick it');
      runWorld(x, x.planets[ah].mnext, (scen) => { x.players[1].credits = 0; const R = fake(scen); for (const g of R.groups) if (!g.merchant) g.survived = 0; R.routed = [0, 1]; return R; });
      ok(!F.target && countShips(F.ships) === 0 && F.beaten.planet === ah, 'wiped out');
      return { x, F, R: AB.autoPirateRule(x, F), full: countShips(AB.autoPirateRule(x, F).ships) };
    };
    const next = (x) => runWorld(x, x.clock + 11 * 60000, noBattle), fill = 1e7;
    const a = beat(false); a.x.players[1].credits = fill; next(a.x);
    ok(countShips(a.F.ships) === a.full && !a.F.target && /No orders now/.test(a.F.last.text), 'not ticked: rebuilt, and waits for orders');
    const b = beat(true);
    ok(T.goingBack(b.x, b.F) && !/No orders/.test(b.F.last.text), 'ticked: it is going back');
    b.x.players[1].credits = worthOf(b.x, frig) * 2.5; next(b.x);
    ok(countShips(b.F.ships) > 0 && countShips(b.F.ships) < b.full && !b.F.target, 'half rebuilt: still waiting');
    const saved = JSON.parse(JSON.stringify(b.x));
    b.x.players[1].credits = fill; next(b.x);
    ok(countShips(b.F.ships) === b.full && b.F.target?.planet === ah && !b.F.beaten && T.restingAt(b.F, b.x.clock), 'at full strength: sent after the same merchants, resting first');
    ok(!b.x.log.some((e) => /full strength|sent after/.test(e.text)), 'and nothing about it in the log');
    let again = 0; runWorld(b.x, b.F.rest + 91 * 60000, (scen) => { if (scen.ambush) again++; return fake(scen); });
    ok(again === 1, 'and it attacks that route again after its rest');
    const c = JSON.parse(JSON.stringify(saved)), Fc = c.pirates.fleets.find((q) => q.id === b.F.id);
    ok(T.setPirateTarget(c, 1, Fc.id, null).ok, 'recalled while rebuilding'); c.players[1].credits = fill; next(c);
    ok(!Fc.target && countShips(Fc.ships) === b.full, 'then it is rebuilt but stays home');
    const d = JSON.parse(JSON.stringify(saved)), Fd = d.pirates.fleets.find((q) => q.id === b.F.id);
    d.planets[ah].owner = 2; T.tidyPirates(d);
    ok(!Fd.beaten && !T.goingBack(d, Fd) && /not going back/.test(Fd.last.text), 'the world has another holder: it doesn\'t go back');
  }
  ok(Math.abs(killed - Math.floor((15 - 1) * worthOf(w2, frig) * E.BOUNTY_MAX)) <= 1, `Ann gets ${Math.round(E.BOUNTY_MAX * 100)}% of the pirate ships she destroyed (${killed} cr)`);
  ok(w2.stats.p[0].pirates === 14 * worthOf(w2, frig) && w2.stats.p[0].bounty === killed && !w2.stats.p[1]?.pirates, 'Pirate hunter and Bounty count them; nothing is counted for whoever hired them');
  void a2;
  // Fast unarmed merchants run and get away from slow pirates (they jump out once out of every pirate gun's reach for a while),
  // but the pirates still hold the field, so they win (owner's rule): all the loot, no trip.
  {
    const fw = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 84 }), fh = fw.players[0].home;
    fw.players[0].credits += 300000; fw.players[1].credits += 300000;
    const wd = 18, hd = 16, c2 = new Uint8Array(wd * hd);
    for (let y = 0; y < hd; y++) for (let x = 0; x < wd; x++) c2[y * wd + x] = y === 0 || y === hd - 1 ? (x > 1 ? BT.ARMOR : 0) : x < 2 ? (y > 1 && y < hd - 2 ? BT.THRUSTER : 0) : x >= 3 && x < 13 && y >= 3 && y < 13 ? BT.CLONE : BT.FRAME;
    c2[8 * wd + 15] = BT.HUB;
    const runner = { name: 'Runner', cls: 'cruiser', w: wd, h: hd, cells: c2, hub: 8 * wd + 15, stance: 'line' };
    ok([1, 2, 3, 4, 5].every(() => T.buildMerchantYard(fw, 0, fh, runner).ok), 'Ann builds 5 merchant shipyards of fast unarmed vat ships');
    const fn = [...T.worldLanes(fw).get(fh)][0]; fw.planets[fn].owner = 0; T.setRoute(fw, 0, fh, [fh, fn]);
    const slow = registerDesign(fw, 1, makeDesign('battleship', 3));
    const sf = T.hirePirates(fw, 1, slow, 3).fleet; T.setPirateTarget(fw, 1, sf.id, { kind: 'merchant', planet: fh });
    const qf = T.quoteTrip(fw, 0, fh), trips0 = fw.trips.length, vt = (pl) => (pl.freeVats || 0) * E.VATS_PER_FREE_VAT + (pl.vatLoot || 0), bo0 = vt(fw.players[1]);
    runWorld(fw, fw.planets[fh].mnext, resolve);
    const ef = fw.log.filter((e) => e.battle?.pirates).pop();
    ok(lastBattle.b.teleports.length > 0 && lastBattle.b.byId.some((e) => e.escaped), `fast merchants got away from slow pirates (${lastBattle.b.teleports.length} jumped out, ${ef.battle.seconds} s)`);
    ok(ef.battle.won && fw.trips.length === trips0 && vt(fw.players[1]) - bo0 === qf.vats && /got away empty-handed/.test(ef.text), 'but the pirates held the field: all the vats to Bo, no trip even though ships escaped');
    ok(sf.target?.planet === fh, 'the pirates keep waiting for the next ones');
    console.log(`  merchants escape, pirates win: ${ef.text}`);
    // Pirates go for the armed merchants first (owner, 23 Dec 2026, Hesisvex IV: "how did the armed merchant live?"): a nearer unarmed
    // runner is no target while its side has a ship that can still shoot; with none left, the runners are what pirates hunt.
    const first = (escort) => {
      const bb = new Battle({ designs: [runner, makeDesign('battleship', 3)], teams: 2, maxTime: 60, ships: [{ design: 1, team: 1, x: 0, y: 0, a: 0 },
        { design: 0, team: 0, x: 400, y: 0, a: 0, cargo: true }, ...(escort ? [{ design: 1, team: 0, x: 0, y: 900, a: 0, cargo: true }] : [])] });
      for (let k = 0; k < 30; k++) bb.step();
      return bb.byId[0].targets[0]?.id;
    };
    ok(first(true) === 2 && first(false) === 1, 'pirates go for the armed merchant before a nearer unarmed one, and for the unarmed ones once no armed one is left');
  }
  // Several pirate fleets at one departure: a free-for-all.
  const w3 = JSON.parse(JSON.stringify(w));
  w3.pirates.fleets.forEach((F) => { delete F.rest; }); // (Bo's fleet just fought: rested here, 20 Dec 2026)
  w3.players[2].credits += 200000;
  const c3 = T.hirePirates(w3, 2, frig, 4).fleet;
  T.setPirateTarget(w3, 2, c3.id, { kind: 'merchant', planet: ah });
  const pl3 = T.planAmbush(w3, ah);
  ok(pl3.battle.teams === 3 && pl3.battle.hostile.some(([a, b]) => a === 1 && b === 2), 'two pirate fleets at one departure fight each other too');
  ok(T.setPirateTarget(w3, 2, c3.id, null).ok && !c3.target && T.planAmbush(w3, ah).battle.teams === 2, 'a recalled fleet stops waiting');
  ok(T.mergePirates(w3, 2, c3.id, T.hirePirates(w3, 2, frig, 1).fleet.id).ok && T.pirateFleetsOf(w3, 2).length === 1, 'fleets can be merged');
  // Merchant shipyards gone (world taken): the order is dropped.
  const w4 = JSON.parse(JSON.stringify(w));
  T.tradeCapture(w4, w4.planets[ah]); T.tidyPirates(w4);
  ok(w4.pirates.fleets.every((F) => !F.target), 'no merchants left to rob: back with no orders');

  // Joining an upcoming battle on a chosen side: their own side with that player's diplomacy, in that player's camp.
  const s5 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 82 });
  s5.players[0].credits += 200000; s5.players[1].credits += 200000;
  buildShipyard(s5, 0, s5.players[0].home, makeDesign('frigate', 9));
  let guard = 0;
  while (!s5.sieges.some((x) => x.startsAt > s5.clock) && guard++ < 400) runWorld(s5, s5.clock + 10 * 60000, resolve);
  const sg = s5.sieges.find((x) => x.startsAt > s5.clock);
  ok(sg, 'Ann attacks a world (an upcoming battle)');
  const bt = T.battleTargets(s5).find((x) => x.siege === sg.id);
  ok(bt && bt.sides.includes(0), 'it is listed with the players in it');
  // 20 Dec 2026: pirates fought for the militia for an hour, then the owner took it out ("pirates can no longer fight for militia").
  {
    const s6 = JSON.parse(JSON.stringify(s5));
    ok(s6.planets[sg.planet].owner === null && !T.battleTargets(s6).find((x) => x.siege === sg.id).sides.includes(null), 'the militia is not a side pirates can join');
    const F6 = T.hirePirates(s6, 1, registerDesign(s6, 1, makeDesign('destroyer', 10)), 6).fleet;
    ok(!T.setPirateTarget(s6, 1, F6.id, { kind: 'battle', siege: sg.id, side: null }).ok, 'an order to fight for the militia is refused');
    F6.target = { kind: 'battle', siege: sg.id, side: null }; // one given in the hour it was allowed
    ok(T.joinersOf(s6, sg).length === 0, 'such an order never brings them into the battle');
    upgradeWorld(s6);
    ok(F6.target === null && /no longer fight for the militia/.test(F6.last?.text), 'and is dropped when the game loads: back with no orders');
  }
  const pf = registerDesign(s5, 1, makeDesign('destroyer', 10));
  const P5 = T.hirePirates(s5, 1, pf, 6).fleet;
  ok(!T.setPirateTarget(s5, 1, P5.id, { kind: 'battle', siege: sg.id, side: 1 }).ok, 'only on the side of a player who is there');
  ok(T.setPirateTarget(s5, 1, P5.id, { kind: 'battle', siege: sg.id, side: 0 }).ok, 'Bo sends pirates to fight for Ann (his enemy) at her battle');
  const b5 = s5.players[1].credits;
  let sc5 = null;
  runWorld(s5, sg.startsAt, (scen) => { sc5 = scen; return resolve(scen); });
  ok(sc5 && sc5.pirates, 'the battle has a pirate side');
  const pt = +Object.keys(sc5.pirates)[0], annT = sc5.owners.indexOf(0);
  const mid = (t) => { const L = sc5.ships.filter((sh) => sh.team === t); return [L.reduce((a, sh) => a + sh.x, 0) / L.length, L.reduce((a, sh) => a + sh.y, 0) / L.length]; };
  const foeT = sc5.owners.findIndex((o, t) => t !== pt && t !== annT);
  const [px, py] = mid(pt), [ax, ay] = mid(annT), [fx, fy] = mid(foeT);
  ok(Math.hypot(px - ax, py - ay) < Math.hypot(px - fx, py - fy), 'pirates start with Ann\'s fleet');
  ok(sc5.owners[pt] === T.PIRATE && !sc5.hostile.some(([a, b]) => (a === pt && b === annT) || (a === annT && b === pt)) && sc5.hostile.some(([a, b]) => a === pt || b === pt), 'pirates start with Ann, at peace with her, at war with her enemies');
  ok(sc5.groups.filter((g) => g.pirate).every((g) => g.side === sc5.groups.find((h) => h.team === annT).side), 'and on her side');
  const e5 = s5.log.filter((e) => e.battle).pop();
  ok(P5.target === null && P5.last && countShips(P5.ships) <= 6, `afterwards the pirates go back with ${countShips(P5.ships)} of 6, no orders`);
  ok(!(e5.battle.bounty?.[1] > 0) && !(e5.battle.bounty?.[T.PIRATE] > 0), 'they earn no bounty for what they destroyed');
  console.log(`  pirates in a siege: ${e5.text}`); void b5;
  ok(!e5.battle.attackers.includes(T.PIRATE) && !e5.battle.defenders.includes(T.PIRATE) && e5.battle.players.some((x) => x.id === T.PIRATE), 'pirates never take or keep the world');
  // Saves from before piracy, and 2.0 saves: no pirates.
  const o5 = noCitizens(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 83 }));
  delete o5.goods; delete o5.routes; delete o5.trips;
  ok(!T.piratesOn(o5) && !T.hirePirates(o5, 0, Object.keys(o5.designs)[0] ?? 'x', 1).ok, 'galaxies without trade have no piracy');
}

// ---- 3.0: research (owner, 7 Dec 2026: "research that automatically research's a tech tree but if players want they can
// choose what to research next… start they have access to lasers, thrusters, defence blocks and rockets then they have to
// research point defence… economy… housing dome then… cloning vats then merchant shipyards then pirates… auto guns, guided
// missile, fighter bay then… plasma, flak, shield then finally doomsday… automatically… weapon side of the tree first…
// randomly… about 5 days… later items researching slower… not researched… greyed out… you can't build a design that already
// has a weapon that's not researched"). Asked first: cannons in the first weapon tier; militia and the admiral's ready-made ship
// exempt; bots and defences not; late players catch up.
{
  const T = await import('../src/world/world.js');
  const RS = await import('../src/world/research.js');
  const w = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy', bot: true }], seed: 91 });
  const A = w.players[0], ah = A.home, H = HOUR_MS;
  A.credits += 2e6; w.players[1].credits += 2e6;
  w.relations = { '0|1': 'neutral', '0|2': 'neutral', '1|2': 'neutral' }; // at peace, so all three last the 5 days (they still fight militia)
  ok(RS.RESEARCH_HOURS >= 120 && RS.RESEARCH_HOURS <= 142, `the whole tree takes about 5-6 days (${RS.RESEARCH_HOURS} h; horror pods added 8 Dec 2026, others cut to keep 128 h)`);
  ok(RS.TECH.pd.hours < RS.TECH.cannon.hours && RS.TECH.cannon.hours < RS.TECH.plasma.hours && RS.TECH.plasma.hours < RS.TECH.doomsday.hours && RS.TECH.dome.hours < RS.TECH.pirates.hours, 'later items take longer');
  ok(w.players.every((p) => w.research.p[p.id].cur === 'pd'), 'everyone starts on point defence');
  // What's open at the start: lasers, missiles, thrusters, armour; not point defence, cannons or anything later.
  const L = T.lockedBlocks(w, 0);
  ok([BT.PD, BT.CANNON, BT.AUTO, BT.GUIDED, BT.BAY, BT.LANCE, BT.FLAK, BT.SHIELD, BT.HORROR, BT.RIFT, BT.CARGO, BT.CLONE].every((b) => L.has(b)), 'later blocks locked at the start');
  ok([BT.LASER, BT.MISSILE, BT.THRUSTER, BT.MEGA, BT.ARMOR, BT.HEAVY, BT.FRAME, BT.HUB].every((b) => !L.has(b)), 'lasers, rockets, thrusters and armour are open');
  const laserShip = { ...makeDesign('destroyer', 31), name: 'Laser boat' };
  laserShip.cells = laserShip.cells.map((t) => (t === BT.CANNON || t === BT.PD ? BT.LASER : t === BT.LANCE ? BT.ARMOR : t));
  const cannonShip = { ...makeDesign('destroyer', 32), name: 'Cannon boat' };
  ok(cannonShip.cells.includes(BT.CANNON), 'the test ship has cannons');
  const r0 = buildShipyard(w, 0, ah, cannonShip);
  ok(!r0.ok && /Not researched yet/.test(r0.error), `a design with an unresearched weapon can't get a shipyard: ${r0.error}`);
  ok(buildShipyard(w, 0, ah, laserShip).ok, 'a laser ship can');
  const fort = { ...laserShip, name: 'Wall', cells: laserShip.cells.map((t) => (t === BT.THRUSTER || t === BT.MEGA ? BT.ARMOR : t === BT.LASER ? BT.PD : t)) };
  ok(!buildDefense(w, 0, ah, fort, 1).ok, 'defences follow research too');
  ok(!buyBuildings(w, 0, ah, 'dome', 1).ok && !buyBuildings(w, 0, ah, 'vat', 1).ok, 'no domes or vats before their research');
  // The ready-made admiral's ship has point defence and cannons, and is exempt; a redesign isn't.
  const adm = admiralOf(w, w.planets[ah]);
  ok(adm && RS.missingTechs(w, 0, designOf(w, adm.ship)).length > 0, 'the ready-made flagship carries weapons not yet researched (exempt)');
  ok(!setFlagship(w, 0, adm.id, cannonShip).ok, 'a redesigned flagship follows research');
  ok(setFlagship(w, 0, adm.id, null).ok, 'the ready-made one is always fine');
  // Militia: its designs carry cannons and point defence and still fight.
  ok(Object.values(w.designs).some((d) => d.owner === null && designOf(w, d.id).cells.some((t) => t === BT.CANNON || t === BT.PD)), 'militia ships keep their weapons');
  // Timing: point defence first (2.5 h since Government came in), then the automatic pick: a weapon of the first tier.
  const PD = RS.TECH.pd.hours, T1 = RS.TECH.cannon.hours, DOME = RS.TECH.dome.hours;
  runWorld(w, PD * H - 1000, resolve);
  ok(!RS.hasTech(w, 0, 'pd'), 'not done a second early');
  runWorld(w, PD * H, resolve);
  ok(RS.hasTech(w, 0, 'pd') && RS.TECH[w.research.p[0].cur].side === 'weapons' && RS.TECH[w.research.p[0].cur].tier === 1, `point defence done after ${PD} h; then ${w.research.p[0].cur}`);
  // The automatic order: weapons first, tier by tier, then economy; differs between players, same every time.
  const order = (pid) => { const d = {}, o = []; let k; while ((k = RS.autoPick(w, pid, d))) { o.push(k); d[k] = 1; } return o; };
  const o0 = order(0), o1 = order(1);
  ok(o0.length === RS.TECHS.length && o0.indexOf('doomsday') < o0.indexOf('dome'), 'automatic research does the weapons side first');
  ok(o0.indexOf('plasma') > Math.max(o0.indexOf('cannon'), o0.indexOf('auto'), o0.indexOf('guided'), o0.indexOf('bay')), 'a weapons step opens when every item before it is done');
  ok(JSON.stringify(order(0)) === JSON.stringify(o0), 'the same order every time');
  ok([0, 1, 2].map((p) => order(p).join()).some((x, i, a) => x !== a[0]), `in a random order per player (${o0.slice(1, 5).join(', ')} / ${o1.slice(1, 5).join(', ')})`);
  // Picking: Ann switches to housing domes; progress on the one she leaves is kept; Next queues.
  const was = w.research.p[0].cur;
  runWorld(w, 4 * H, resolve);
  ok(T.chooseResearch(w, 0, 'dome', true).ok && w.research.p[0].cur === 'dome', 'Ann switches to housing domes');
  ok(Math.abs(RS.techProgress(w, 0, was) - (4 - PD) * H) < 1, 'what she left keeps its progress');
  // 10 Dec 2026 (owner): any item can be picked; what it needs comes first. Picking cloning vats while on domes stays on domes.
  ok(T.chooseResearch(w, 0, 'vats', true).ok && w.research.p[0].cur === 'dome' && w.research.p[0].next === 'vats', 'picking cloning vats keeps her on housing domes (on the way), vats her pick');
  ok(T.chooseResearch(w, 0, 'plasma', false).ok && w.research.p[0].next === 'plasma', 'plasma can be queued before the first-tier weapons');
  ok(T.chooseResearch(w, 0, 'cannon', false).ok && w.research.p[0].next === 'cannon', 'cannons next');
  runWorld(w, 8 * H, resolve);
  ok(RS.hasTech(w, 0, 'dome') && w.research.p[0].cur === 'cannon', `domes done after ${DOME} h, then her pick`);
  ok(buyBuildings(w, 0, ah, 'dome', 1).ok, 'now she can buy domes');
  runWorld(w, 14 * H, resolve);
  ok(RS.hasTech(w, 0, 'cannon') && buildShipyard(w, 0, ah, cannonShip).ok, `after cannons (${T1} h) the cannon ship gets its shipyard`);
  ok(w.research.p[0].cur === was || RS.TECH[w.research.p[0].cur].tier === 1, 'and research goes back to the weapons');
  // Merchant shipyards and pirates need their research.
  const mer = { name: 'Hauler', cls: 'cruiser', w: 13, h: 12, cells: new Uint8Array(156), hub: 10 * 13 + 12, stance: 'line' };
  for (let y = 0; y < 10; y++) for (let x = 1; x < 11; x++) mer.cells[y * 13 + x] = BT.CARGO;
  for (let x = 0; x < 13; x++) { mer.cells[130 + x] = BT.FRAME; mer.cells[143 + x] = BT.FRAME; }
  for (let y = 0; y < 10; y++) { mer.cells[y * 13] = BT.THRUSTER; mer.cells[y * 13 + 11] = BT.FRAME; mer.cells[y * 13 + 12] = BT.FRAME; }
  mer.cells[142] = BT.HUB;
  ok(!T.buildMerchantYard(w, 0, ah, mer).ok, 'no merchant shipyard before its research');
  const hireId = registerDesign(w, 1, laserShip);
  ok(!T.hirePirates(w, 0, hireId, 1).ok, 'no pirates before their research');
  { // owner: "pirates can be hired from any design research doesn't matter for them"
    const pw = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 94 });
    pw.players[0].credits += 1e6;
    const r0 = pw.research.p[0];
    for (const k of ['pd', 'dome', 'vats', 'merchant', 'pirates']) r0.done[k] = 1;
    const cid = registerDesign(pw, 1, cannonShip);
    ok(!RS.hasTech(pw, 0, 'cannon') && T.hirePirates(pw, 0, cid, 1).ok, 'with Pirates researched, any design can be hired, unresearched weapons and all');
  }
  // 10 Dec 2026 (owner: "can select any research to research… if i want trade and the game just started i can just select that
  // research it will research previous researches until it researches trade").
  {
    const gw = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 95 });
    const r = gw.research.p[0];
    ok(r.cur === 'pd' && T.chooseResearch(gw, 0, 'merchant', true).ok && r.cur === 'pd' && r.next === 'merchant', 'at the start, picking merchant shipyards keeps point defence going (on the way) and remembers the pick');
    const v = RS.researchView(gw, 0);
    ok(['pd', 'dome', 'vats', 'merchant'].every((k) => v.techs.find((x) => x.key === k).path) && !v.techs.find((x) => x.key === 'cannon').path, 'the way there: point defence, domes, vats, merchant shipyards');
    ok(Math.abs(v.nextLeft - ['pd', 'dome', 'vats', 'merchant'].reduce((a, k) => a + RS.TECH[k].hours, 0) * H) < 1, `ready in ${v.nextLeft / H} h`);
    const order = [];
    for (let g = 0; g < 6 && !RS.hasTech(gw, 0, 'merchant'); g++) { runWorld(gw, RS.researchEnds(gw, 0) + 1, resolve); order.push(Object.entries(r.done).sort((a, b) => a[1] - b[1]).at(-1)[0]); }
    ok(order.join() === 'pd,dome,vats,merchant', `researched in order: ${order.join(', ')}`);
    ok(r.next === null && RS.TECH[r.cur].side === 'weapons', `then the pick is done and research picks for her again (${r.cur})`);
    // Research now on something deep in the weapons tree: switches at once to the first step (progress on the one left kept).
    const was = r.cur;
    runWorld(gw, gw.clock + H, resolve);
    ok(T.chooseResearch(gw, 0, 'doomsday', true).ok && r.next === 'doomsday' && RS.researchPath(gw, 0, 'doomsday').has(r.cur), `Doomsday: research goes on its way (${r.cur})`);
    ok(r.cur === was || RS.techProgress(gw, 0, was) > 0.9 * H, 'staying on a step that is on the way, or keeping its progress');
    let t = 0;
    while (!RS.hasTech(gw, 0, 'doomsday') && t++ < 20) runWorld(gw, RS.researchEnds(gw, 0) + 1, resolve);
    ok(RS.hasTech(gw, 0, 'doomsday') && ['dome', 'vats', 'merchant', 'pirates', 'gov'].every((k) => !RS.hasTech(gw, 0, k) || k === 'dome' || k === 'vats' || k === 'merchant'), 'Doomsday reached with nothing else from the economy side');
    // Next on a locked item: the current one finishes first, then the way there.
    const gw2 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 96 });
    const r2 = gw2.research.p[0];
    runWorld(gw2, RS.researchEnds(gw2, 0) + 1, resolve); // pd done; on a first-tier weapon
    const cur2 = r2.cur;
    ok(T.chooseResearch(gw2, 0, 'gov', false).ok && r2.cur === cur2 && r2.next === 'gov', 'Next on Government keeps the current item');
    runWorld(gw2, RS.researchEnds(gw2, 0) + 1, resolve);
    ok(RS.hasTech(gw2, 0, cur2) && r2.cur === 'dome' && r2.next === 'gov', `after it, domes on the way to Government`);
    ok(T.chooseResearch(gw2, 0, null).ok && r2.next === null, 'Don\'t pick it clears the pick');
    ok(!T.chooseResearch(gw2, 0, 'pd', true).ok && !T.chooseResearch(gw2, 0, 'warp', true).ok, 'done or unknown research refused');
  }
  // 10 Dec 2026 (owner: "there should be an option to enter the amount of shipyards wanted"; "merchant shipyards should be editable").
  {
    const yw = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 97 });
    for (const r of Object.values(yw.research.p)) for (const k of RS.TECHS.map((x) => x.key)) r.done[k] = 0;
    const home = yw.planets.find((p) => p.owner === 0).id, pl = yw.players[0];
    pl.credits = 1e7;
    const c0 = pl.credits, one = shipyardPrice(laserShip);
    const yb = buildShipyard(yw, 0, home, laserShip, 7);
    ok(yb.ok && yb.count === 7 && yw.planets[home].yards.length === 1 && yw.planets[home].yards[0].n === 7 && Math.abs(c0 - pl.credits - 7 * one) < 1e-6, `7 shipyards in one go: ${yb.price} cr = 7 × ${one}`);
    ok(yw.planets[home].yards[0].paid === yb.price && yw.planets[home].yards[0].list === one, 'they are one stack: each its list price, the total paid');
    ok(yw.log.filter((e) => /built 7 shipyards/.test(e.text)).length === 1, 'one log line');
    ok(!buildShipyard(yw, 0, home, laserShip, 0).ok && !buildShipyard(yw, 0, home, laserShip, 1000001).ok && !buildShipyard(yw, 0, home, laserShip, 2.5).ok, 'counts outside 1–1,000,000 or not whole refused');
    pl.credits = one * 2.5;
    ok(!buildShipyard(yw, 0, home, laserShip, 3).ok && yw.planets[home].yards[0].n === 7 && pl.credits === one * 2.5, 'all or nothing: 3 yards with money for 2.5 builds none');
    pl.credits = 1e7;
    const mer2 = { ...mer, name: 'Hauler 2' }, big = { ...mer, name: 'Big hauler', cells: mer.cells.map((t) => (t === BT.FRAME ? BT.ARMOR : t)) };
    const mb = T.buildMerchantYard(yw, 0, home, mer2, 4);
    ok(mb.ok && yw.planets[home].myards[0].n === 4 && mb.price === 4 * merchantYardPrice(mer2), `4 merchant shipyards: ${mb.price} cr`);
    const y0 = yw.planets[home].myards[0], c1 = pl.credits;
    const q = T.quoteMerchantEdit(yw, y0, big);
    const named = (nm) => yw.planets[home].myards.find((y) => yw.designs[y.design].name === nm);
    const me1 = T.editMerchantYard(yw, 0, home, y0.id, big);
    ok(me1.ok && me1.price === Math.max(0, merchantYardPrice(big) - merchantYardPrice(mer2)) && Math.abs(c1 - pl.credits - me1.price) < 1e-6 && y0.n === 3 && named('Big hauler')?.paid > 0 && yw.designs[named('Big hauler').design].merchant, `one of the stack of 4: a merchant shipyard changed to a dearer ship pays the difference (${q.price} cr)`);
    const c2 = pl.credits;
    ok(T.editMerchantYard(yw, 0, home, named('Big hauler').id, mer2).ok && pl.credits === c2 && yw.planets[home].myards.length === 1 && named('Hauler 2').n === 4 && Math.abs(named('Hauler 2').paid - mb.price - me1.price) < 1e-6, 'and back to the cheaper one for nothing');
    ok(!T.editMerchantYard(yw, 0, home, y0.id, mer2).ok, 'not to the ship it already makes');
    { const wid = registerDesign(yw, 0, laserShip), mid = registerDesign(yw, 0, laserShip, false, true); ok(!T.merchantProblem(laserShip) && wid !== mid && !yw.designs[wid].merchant && registerDesign(yw, 0, laserShip) === wid, 'a warship design can be a merchant (18 Dec 2026), as its own design entry'); }
    ok(!T.editMerchantYard(yw, 1, home, y0.id, big).ok && !T.editMerchantYard(yw, 0, home, 'm999999', big).ok, 'not someone else\'s or a missing one');
    ok(T.editMerchantYard(yw, 0, home, y0.id, big).ok && T.fleetOf(yw, yw.planets[home]).ships === 4 && T.fleetOf(yw, yw.planets[home]).holds === 3 * yw.designs[named('Hauler 2').design].cargo + yw.designs[named('Big hauler').design].cargo, 'the next departure sails the ships the yards make now');
    // Edit all (owner, 20 Dec 2026: merchant shipyards grouped and edited together like shipyards): 3 Hauler 2 and 1 Big hauler now.
    const MY = yw.planets[home].myards, hId = named('Hauler 2').design, bigId = named('Big hauler').design, c3 = pl.credits, lines = yw.log.length;
    ok(T.merchantYardsOf(yw.planets[home], hId)[0].n === 3 && T.quoteMerchantEditAll(yw, yw.planets[home], hId, big).n === 3, 'a group of 3 merchant shipyards of one ship');
    const ea = T.editMerchantYards(yw, 0, home, hId, big);
    ok(ea.ok && ea.n === 3 && Math.abs(ea.price - 3 * me1.price) < 1e-6 && Math.abs(c3 - pl.credits - ea.price) < 1e-6 && MY.every((y) => y.design === bigId) && yw.log.length === lines + 1, `Edit all changes all 3 at once, pays the difference for each (${ea.price} cr), one log line`);
    const c4 = pl.credits, eb = T.editMerchantYards(yw, 0, home, bigId, mer2);
    ok(eb.ok && eb.n === 4 && pl.credits === c4 && MY.every((y) => yw.designs[y.design].name === 'Hauler 2'), 'and all 4 back to the cheaper ship for nothing');
    ok(!T.editMerchantYards(yw, 0, home, MY[0].design, mer2).ok && !T.editMerchantYards(yw, 1, home, MY[0].design, big).ok && !T.editMerchantYards(yw, 0, home, 'x', big).ok, 'not to the ship they already make, not someone else\'s, not a missing design');
    pl.credits = 0;
    ok(!T.editMerchantYards(yw, 0, home, MY[0].design, big).ok && MY.every((y) => yw.designs[y.design].name === 'Hauler 2'), 'all or nothing: no money, nothing changes');
    pl.credits = 1e7;
  }
  // Save and load keeps it.
  const w2 = JSON.parse(JSON.stringify(w)); upgradeWorld(w2);
  ok(JSON.stringify(w2.research) === JSON.stringify(w.research), 'research survives save/load');
  // A whole game: everything done in about 5 days, weapons before economy for anyone who never picks.
  runWorld(w, (RS.RESEARCH_HOURS + 2) * H, resolve);
  console.log(`  research: after ${RS.RESEARCH_HOURS + 2} h ${w.players.map((p) => `${p.name} ${Object.keys(w.research.p[p.id].done).length}/${RS.TECHS.length}${p.eliminated ? ' (knocked out)' : ''}`).join(', ')}`);
  ok(!w.players[1].eliminated, 'Bo is still in');
  for (const p of w.players) ok(RS.TECHS.every((t) => RS.hasTech(w, p.id, t.key)) && w.research.p[p.id].cur === null, `${p.name}: everything researched after ${RS.RESEARCH_HOURS + 2} h`);
  const r1 = w.research.p[1].done;
  ok(r1.doomsday < r1.dome, 'Bo (who never picked) got the Doomsday engine before housing domes');
  ok(T.buildMerchantYard(w, 0, ah, mer).ok && T.hirePirates(w, 0, hireId, 1).ok, 'merchant shipyards and pirates once researched');
  // Bots research like anyone and only build what they have: every shipyard design of the bot was legal when built.
  const botYards = w.planets.flatMap((P) => P.yards.filter(() => P.owner === 2).map((y) => y.design));
  ok(botYards.length > 0, `the bot built ${botYards.length} shipyards`);
  const early = Object.values(w.designs).filter((d) => d.owner === 2 && !d.flagship);
  ok(early.some((d) => !designOf(w, d.id).cells.some((t) => t === BT.CANNON || t === BT.PD || t === BT.LANCE)), 'its early designs had no cannons, point defence or plasma');
  // A late player catches up with what automatic research would have done in the game's time.
  const late = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 92 });
  runWorld(late, 20 * H, () => { throw new Error('no battles'); });
  const spot = (() => { for (let a = 0; a < 6.28; a += 0.05) for (let r = late.radius * 0.3; r < late.radius * 1.35; r += 4) { const x = Math.cos(a) * r, y = Math.sin(a) * r; if (!lateSpotProblem(late, x, y)) return { x, y }; } return null; })();
  const lp = addLatePlayer(late, { ...spot, credits: 40000 });
  ok(lp.ok, 'a late player joins');
  const LR = late.research.p[lp.player];
  // 20 h = point defence 2.5 h + three first-tier weapons 5.5 h each (19 h), and 1 h into the last first-tier weapon.
  ok(LR.done.pd != null && Object.keys(LR.done).length === 4 && LR.cur && Math.abs(RS.techProgress(late, lp.player, LR.cur) - (20 - PD - 3 * T1) * H) < 1,
    `after 20 h a late player has 4 researched (${PD} + 3 × ${T1} h) and is ${20 - PD - 3 * T1} h into the 5th (${Object.keys(LR.done).join(', ')}, ${LR.cur})`);
  // Saves from before research: everything open.
  const old = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 93 });
  old.players[0].credits += 1e6;
  ok(!old.research && buildShipyard(old, 0, old.players[0].home, cannonShip).ok && RS.lockedBlocks(old, 0).size === 0, 'a galaxy from before research builds anything');
}


// ---- 3.0: governments (owner, 7 Dec 2026: "government types this would be a research after pirates. reduce other research
// times to compensate… a choice between 3 government types the first gives the player a boost to citizen production speed from
// 1% to 1.5%. the second type enables you to fight a species(not their own)… a mixed fleet rebellion equal to 72 hours worth of
// income… militia species the fleet is a militia fleet… player species the fleet belongs to that player… the citizen fleet
// never leaves. the 3rd government type can incite a rebellion of their own species on any world"). Asked first: 16 h, the
// rest cut evenly; battles after the usual hold; no limit; switching takes 24 h, the old one in force meanwhile.
{
  const T = await import('../src/world/world.js');
  const RS = await import('../src/world/research.js');
  const H = HOUR_MS;
  ok(RS.TECH.gov.hours === 16 && RS.TECH.gov.needs.includes('pirates'), 'Government: 16 h after Pirates');
  ok(RS.RESEARCH_HOURS === 128, `the tree still takes 5.3 days with horror pods (${RS.RESEARCH_HOURS} h)`);
  const w = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 95 });
  w.relations = { '0|1': 'neutral' };
  const A = w.players[0], B = w.players[1], ah = A.home, bh = B.home;
  ok(!T.chooseGovernment(w, 0, 'commonwealth').ok, 'no government before its research');
  for (const pid of [0, 1]) for (const t of RS.TECHS) w.research.p[pid].done[t.key] = 0;
  ok(!T.chooseGovernment(w, 0, 'monarchy').ok, 'no such government');
  ok(T.chooseGovernment(w, 0, 'commonwealth').ok && T.govOf(w, 0) === 'commonwealth', 'the first choice is at once');
  // Commonwealth growth: since 11 Dec 2026 no faster growth (its bonus is for admirals now): 1% on both.
  const CA = w.citizens[ah], CB = w.citizens[bh];
  CA.d += 10; CB.d += 10;
  const emptyA = housingOf(CA) - popOf(CA), emptyB = housingOf(CB) - popOf(CB), pa = popOf(CA), pb = popOf(CB);
  runWorld(w, w.clock + H, resolve);
  const ga = (popOf(CA) - pa) / emptyA, gb = (popOf(CB) - pb) / emptyB;
  ok(Math.abs(ga - 0.01) < 0.0005 && Math.abs(gb - 0.01) < 0.0005, `Commonwealth worlds grow ${(ga * 100).toFixed(2)}% an hour like others (${(gb * 100).toFixed(2)}%)`);
  // Since 11 Dec 2026 the choice is permanent (owner: "I want a government choice to be permanent"): no second pick, not even
  // the same one. A switch already under way in an older save still happens at its time, then stays.
  const t0 = w.clock;
  ok(!T.chooseGovernment(w, 0, 'purist').ok && !T.chooseGovernment(w, 0, 'commonwealth').ok && T.govOf(w, 0) === 'commonwealth' && !T.govSwitch(w, 0), 'the government is permanent');
  w.gov[0] = { cur: 'commonwealth', next: 'purist', at: w.clock + 24 * H }; // an older save, mid-switch
  ok(!T.chooseGovernment(w, 0, 'commonwealth').ok && T.govSwitch(w, 0)?.to === 'purist', 'a switch under way (older save) can\'t be called off');
  runWorld(w, w.clock + 24 * H - 1000, resolve);
  ok(T.govOf(w, 0) === 'commonwealth' && T.purgeProblem(w, 0, ah, 'x') !== null, 'a second before: still the Commonwealth, no purging');
  runWorld(w, w.clock + 1000, resolve);
  ok(T.govOf(w, 0) === 'purist' && !T.chooseGovernment(w, 0, 'liberation').ok, `the Purist Regime ${(w.clock - t0) / H} h later, for good`);

  // Purge natives from Ann's home (she has no ships there): militia rebels take the world without a fight and stay.
  const nat = nativeSpecies(w.planets.find((P) => P.owner === null).id);
  CA.p[nat] = 400;
  ok(/own species/.test(T.purgeProblem(w, 0, ah, playerSpecies(0))), 'can\'t purge your own species');
  ok(/hold/.test(T.purgeProblem(w, 0, bh, playerSpecies(1))), 'only on your own worlds');
  const q = T.rebellionQuote(w, ah, nat);
  ok(q.owner === null && q.value === 400 * 72, `400 natives make a militia fleet worth 72 h of their tax (${q.value} cr)`);
  const fleetV = T.fleetValue(w, q.ships);
  ok(fleetV <= q.value && fleetV > q.value * 0.8 && Object.keys(q.ships).length >= 2, `a mixed fleet: ${T.countShips(q.ships)} ships, ${fleetV} cr, ${Object.keys(q.ships).length} designs`);
  const r = T.purgeSpecies(w, 0, ah, nat);
  ok(r.ok && !(nat in CA.p) && siegeAt(w, ah).length === 1 && siegeAt(w, ah)[0].startsAt === w.clock + HOLD_MS, 'the natives are gone and a battle comes after the usual hold');
  ok(w.stats.p[0].purged === q.n, `the purge is counted (${w.stats.p[0].purged})`);
  ok(w.fleets.some((f) => f.rebel && f.owner === null), 'the rebels wait at the world as a militia fleet');
  runWorld(w, w.clock + HOLD_MS + 1000, resolve);
  const P = w.planets[ah];
  ok(P.owner === null && P.garrison.some((g) => g.owner === null) && !w.fleets.some((f) => f.rebel), `the militia rebels took ${P.name} and garrison it`);
  const held = JSON.stringify(P.garrison);
  runWorld(w, w.clock + 24 * H, resolve);
  ok(JSON.stringify(w.planets[ah].garrison) === held, 'and never leave');

  // Liberation Front, "Take up arms" (owner, 8 Dec 2026): never declares war; on your own or an ally's world the ships
  // guard it for good; on a world you're at war with they rise up as rebels.
  const w2 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 96 });
  w2.relations = { '0|1': 'neutral' };
  for (const pid of [0, 1]) for (const t of RS.TECHS) w2.research.p[pid].done[t.key] = 0;
  const a2 = w2.players[0].home, b2 = w2.players[1].home;
  ok(T.chooseGovernment(w2, 1, 'liberation').ok, 'Bo picks the Liberation Front');
  ok(/None of your species/.test(T.inciteProblem(w2, 1, a2)), 'only where his species lives');
  w2.citizens[a2].p[playerSpecies(1)] = 100;
  ok(/Purist/.test(T.purgeProblem(w2, 1, b2, playerSpecies(0))), 'he can\'t purge: that\'s the Purist Regime');
  ok(/at war with/.test(T.inciteProblem(w2, 1, a2) || '') && T.relationOf(w2, 0, 1) === 'neutral', 'not on a neutral player\'s world, and no war');
  // His own home: the ships join his garrison at once, no siege, and never leave.
  const before = T.countShips(T.shipsAt(w2.planets[b2], 1));
  const rOwn = T.inciteRebellion(w2, 1, b2);
  ok(w2.stats.p[1].armed > 0 && !w2.stats.p[0]?.armed, `citizens who took up arms are counted (${w2.stats.p[1].armed})`);
  const after = T.countShips(T.shipsAt(w2.planets[b2], 1));
  ok(rOwn.ok && rOwn.garrison > 0 && after === before + rOwn.garrison && !siegeAt(w2, b2).length && !(playerSpecies(1) in w2.citizens[b2].p),
    `his home's citizens took up arms: ${rOwn.garrison} ships guard it, no battle`);
  ok(w2.planets[b2].garrison.filter((g) => g.owner === 1 && g.adm === undefined).length > 0, 'with no admiral');
  // An ally's world: guest ships, no war, no siege.
  w2.relations = { '0|1': 'ally' };
  const rAlly = T.inciteRebellion(w2, 1, a2);
  ok(rAlly.ok && rAlly.garrison > 0 && T.relationOf(w2, 0, 1) === 'ally' && !siegeAt(w2, a2).length
    && T.countShips(T.shipsAt(w2.planets[a2], 1)) === rAlly.garrison, `on Ann's world (allied) his ${rAlly.garrison} ships guard it with her`);
  const gA = JSON.stringify(w2.planets[a2].garrison.filter((g) => g.owner === 1));
  runWorld(w2, w2.clock + 6 * H, resolve);
  ok(JSON.stringify(w2.planets[a2].garrison.filter((g) => g.owner === 1)) === gA, 'and stay there');
  w2.planets[a2].garrison = w2.planets[a2].garrison.filter((g) => g.owner !== 1);
  // At war: a rebellion on Ann's home (no new war: they're already at war).
  w2.relations = {};
  w2.citizens[a2].p[playerSpecies(1)] = 100;
  const r2 = T.inciteRebellion(w2, 1, a2);
  ok(r2.ok && r2.siege && !(playerSpecies(1) in w2.citizens[a2].p) && T.relationOf(w2, 0, 1) === 'war', 'at war, his 100 citizens rise up on Ann\'s home');
  const rf = w2.fleets.find((f) => f.rebel);
  ok(rf.owner === 1 && Math.abs(T.fleetValue(w2, rf.ships) - 100 * 2 * 72) <= 100 * 2 * 72 * 0.2, `a fleet of Bo's worth 72 h of tax + royalty (${T.fleetValue(w2, rf.ships)} of ${100 * 144} cr)`);
  { // Once every 12 hours a world (owner, 27 Dec 2026: a player kept a world tied up in sieges)
    const sp = playerSpecies(1);
    w2.citizens[a2].p[sp] = 50;
    ok(T.inciteWait(w2, 1, a2) === 12 * H && /less than 12 hours ago.*again in 12 h 0 min/.test(T.inciteProblem(w2, 1, a2) || ''), `more of his citizens there can't rise up yet: ${T.inciteProblem(w2, 1, a2)}`);
    ok(!T.inciteRebellion(w2, 1, a2).ok && w2.citizens[a2].p[sp] === 50, 'and nothing happens if he tries');
    ok(T.inciteWait(w2, 1, b2) === 0 && T.inciteWait(w2, 0, a2) === 0, 'his own world, and other players, are not held up');
    const w3 = structuredClone(w2);
    w3.clock += 12 * H - 60000;
    ok(/again in 1 min/.test(T.inciteProblem(w3, 1, a2) || ''), 'a minute short of 12 hours: still not');
    w3.clock += 60000;
    ok(T.inciteProblem(w3, 1, a2) === null && T.inciteRebellion(w3, 1, a2).siege !== undefined, '12 hours on they can rise up there again');
    w3.relations = { '0|1': 'ally' }; w3.citizens[a2].p[sp] = 10;
    ok(T.inciteWait(w3, 1, a2) === 0 && T.inciteProblem(w3, 1, a2) === null, 'allied since: joining the garrison is never held up');
    delete w2.citizens[a2].p[sp];
  }
  // Ann defends with real ships: a real battle; the rebels lose and are gone.
  const guard = registerDesign(w2, 0, { ...makeDesign('cruiser', 41), name: 'Home guard' });
  addShips(w2.planets[a2], 0, guard, 40);
  runWorld(w2, w2.clock + HOLD_MS + 1000, resolve);
  const e2 = w2.log.filter((e) => e.battle).at(-1);
  ok(e2 && w2.planets[a2].owner === 0 && !w2.fleets.some((f) => f.rebel) && !w2.planets[a2].garrison.some((g) => g.owner === 1), `Ann held: ${e2?.text.slice(0, 160)}`);
  // Rebels that win stay: Bo incites on a militia world (nobody else there but militia).
  const M = w2.planets.find((X) => X.owner === null && X.garrison.length);
  M.garrison = [{ owner: null, design: M.garrison[0].design, n: 1 }];
  w2.citizens[M.id].p[playerSpecies(1)] = 300;
  ok(T.inciteRebellion(w2, 1, M.id).siege, 'Bo\'s species take up arms on a militia world: a rebellion');
  runWorld(w2, w2.clock + HOLD_MS + 1000, resolve);
  ok(w2.planets[M.id].owner === 1 && w2.planets[M.id].garrison.some((g) => g.owner === 1 && g.adm === undefined), `Bo's rebels took ${M.name}`);
  const g2 = JSON.stringify(w2.planets[M.id].garrison.filter((g) => g.owner === 1));
  runWorld(w2, w2.clock + 12 * H, resolve);
  ok(JSON.stringify(w2.planets[M.id].garrison.filter((g) => g.owner === 1)) === g2, 'his rebel ships never leave');
  // A purge still declares war (owner, 8 Dec 2026), and rebel fleets are topped up with militia ships (owner: "if that
  // player has no designs worth less than that or does not equal right use militia designs too").
  const w4 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 97 });
  w4.relations = { '0|1': 'trade' };
  for (const pid of [0, 1]) for (const t of RS.TECHS) w4.research.p[pid].done[t.key] = 0;
  ok(T.chooseGovernment(w4, 0, 'purist').ok, 'Ann picks the Purist Regime');
  const a4 = w4.players[0].home;
  w4.citizens[a4].p[playerSpecies(1)] = 50;
  ok(T.purgeSpecies(w4, 0, a4, playerSpecies(1)).ok && T.relationOf(w4, 0, 1) === 'war', 'purging Bo\'s species (trading partners) declares war');
  // Sending a species away (owner, 22 Dec 2026): to another player's world, not at war, they accept, it all moves at once past the housing.
  {
    const w5 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 98 });
    w5.relations = { '0|1': 'neutral' };
    for (const pid of [0, 1]) for (const t of RS.TECHS) w5.research.p[pid].done[t.key] = 0;
    T.chooseGovernment(w5, 0, 'purist');
    const a5 = w5.players[0].home, b5 = w5.players[1].home, nat5 = nativeSpecies(w5.planets.find((P) => P.owner === null).id);
    const mil5 = w5.planets.find((P) => P.owner === null && w5.citizens[P.id]).id;
    w5.citizens[a5].p[nat5] = 5000;
    ok(/militia/.test(T.exileProblem(w5, 0, a5, nat5, mil5)) && /another player/.test(T.exileProblem(w5, 0, a5, nat5, a5)) && /own species/.test(T.exileProblem(w5, 0, a5, playerSpecies(0), b5)), 'not to militia, not to your own world, not your own species');
    ok(/Purist/.test(T.exileProblem(w5, 1, b5, playerSpecies(1), a5)), 'only the Purist Regime');
    const o = T.offerExile(w5, 0, a5, nat5, b5);
    ok(o.ok && T.exilesFor(w5, 1).length === 1 && w5.citizens[a5].p[nat5] === 5000, 'an offer waits for Bo; nobody moves yet');
    ok(!T.acceptExile(w5, 0, o.id).ok, 'Ann can\'t accept her own offer');
    const before = popOf(w5.citizens[b5]), r5 = T.acceptExile(w5, 1, o.id);
    ok(r5.ok && !(nat5 in w5.citizens[a5].p) && popOf(w5.citizens[b5]) === before + 5000 && popOf(w5.citizens[b5]) > housingOf(w5.citizens[b5]), `Bo accepts: all 5,000 arrive at once, past the housing (${popOf(w5.citizens[b5])} / ${housingOf(w5.citizens[b5])})`);
    ok(T.relationOf(w5, 0, 1) === 'neutral' && !w5.sieges.length, 'no war, no rebels');
    w5.citizens[a5].p[nat5] = 100;
    const o2 = T.offerExile(w5, 0, a5, nat5, b5);
    T.dropRelation(w5, 0, 1, 'war');
    ok(!T.acceptExile(w5, 1, o2.id).ok && w5.citizens[a5].p[nat5] === 100, 'once at war the offer is out of date');
    w5.relations = { '0|1': 'neutral' };
    const o3 = T.offerExile(w5, 0, a5, nat5, b5);
    runWorld(w5, w5.clock + 24 * H + 1000, resolve);
    ok(!T.exilesFor(w5, 1).length && !T.acceptExile(w5, 1, o3.id).ok, 'an unanswered offer lapses after 24 h');
    // Several offers at once, the first to accept gets them (owner, 22 Dec 2026).
    const w7 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }], seed: 99 });
    w7.relations = { '0|1': 'trade', '0|2': 'neutral' };
    for (const pid of [0, 1, 2]) for (const t of RS.TECHS) w7.research.p[pid].done[t.key] = 0;
    T.chooseGovernment(w7, 0, 'purist');
    const a7 = w7.players[0].home, b7 = w7.players[1].home, c7 = w7.players[2].home, nat7 = nativeSpecies(w7.planets.find((P) => P.owner === null).id);
    const b7b = w7.planets.find((P) => P.owner === null && w7.citizens[P.id]).id; w7.planets[b7b].owner = 1;
    w7.citizens[a7].p[nat7] = 300;
    const x1 = T.offerExile(w7, 0, a7, nat7, b7), x2 = T.offerExile(w7, 0, a7, nat7, b7b), x3 = T.offerExile(w7, 0, a7, nat7, c7);
    ok(x1.ok && x2.ok && x3.ok && T.exilesFor(w7, 1).length === 2 && T.exilesFor(w7, 2).length === 1, 'offers to two of Bo\'s worlds and Cy\'s at once');
    ok(!T.offerExile(w7, 0, a7, nat7, b7).ok, 'the same world twice is refused');
    ok(T.acceptExile(w7, 2, x3.id).ok && w7.citizens[c7].p[nat7] >= 300 && !T.exilesFor(w7, 1).length && !T.acceptExile(w7, 1, x1.id).ok, 'Cy accepts first and gets them; Bo\'s offers are gone');
    const w6 = JSON.parse(JSON.stringify(w5)); delete w6.exiles; upgradeWorld(w6);
    ok(Array.isArray(w6.exiles), 'older saves get an empty list');
  }
  const mil = Object.keys(w4.designs).filter((id) => w4.designs[id].owner === null);
  const big = registerDesign(w4, 1, { ...makeDesign('titan', 7), name: 'Too dear' });
  const budget = Math.floor(T.worthOf(w4, big) * 0.6);
  const f1 = T.rebelFleet(w4, 1, budget);
  ok(!f1[big] && Object.keys(f1).every((d) => mil.includes(d)) && T.fleetValue(w4, f1) > budget * 0.8, `every design of his is dearer than the money: all militia ships (${T.countShips(f1)}, ${T.fleetValue(w4, f1)} of ${budget} cr)`);
  const f2 = T.rebelFleet(w4, 1, Math.floor(T.worthOf(w4, big) * 2.6));
  ok(f2[big] === 2 && Object.keys(f2).some((d) => mil.includes(d)) && T.fleetValue(w4, f2) > T.worthOf(w4, big) * 2.6 * 0.9, `2 of his titans and the change in militia ships (${T.fleetValue(w4, f2)} cr)`);
  // Save and load.
  const w3 = JSON.parse(JSON.stringify(w2)); upgradeWorld(w3);
  ok(JSON.stringify(w3.gov) === JSON.stringify(w2.gov) && T.govOf(w3, 1) === 'liberation', 'governments survive save/load');
}

// ---- Interdimensional horrors hold worlds (owner, 8 Dec 2026: "to win a battle all horrors must be killed if horrors beat all sides
// horrors will control the planet with the amount of surviving horrors"; chose: they then sit there like militia).
{
  const w = createWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 101 });
  const A = w.players[0], P = w.planets[A.home];
  A.credits += 1e7;
  const near = (from) => w.planets.filter((p) => p.owner === null).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
  const M = near(P);
  M.garrison = []; M.horrors = 3; // a world horrors took
  const fr = registerDesign(w, 0, { ...makeDesign('frigate', 3), name: 'Scout' });
  const bs = registerDesign(w, 0, { ...makeDesign('battleship', 4), name: 'Hammer' });
  addShips(P, 0, fr, 2); addShips(P, 0, bs, 40);
  // Two frigates can't beat three horrors: the horrors keep the world (still nobody's), as many as are left.
  const f1 = sendFleet(w, 0, P.id, M.id, { [fr]: 2 });
  ok(f1.ok, `send scouts: ${f1.error}`);
  runWorld(w, f1.fleet.arrive + HOLD_MS + 1, resolve);
  const e1 = w.log.filter((e) => e.kind === 'battle').at(-1);
  ok(e1.battle.horrors && e1.battle.horrors.spawned === 3, `the horrors came out to fight (${JSON.stringify(e1.battle.horrors)})`);
  ok(M.owner === null && M.horrors > 0 && M.horrors === e1.battle.horrors.left, `they keep their world: ${M.horrors} left`);
  ok(/horrors/.test(e1.text), `logged: ${e1.text}`);
  // Forty battleships kill every one of them and take the world.
  const f2 = sendFleet(w, 0, P.id, M.id, { [bs]: 40 });
  ok(f2.ok, `send battleships: ${f2.error}`);
  runWorld(w, f2.fleet.arrive + HOLD_MS + 1, resolve);
  const e2 = w.log.filter((e) => e.kind === 'battle').at(-1);
  ok(e2.battle.horrors.left === 0 && M.owner === 0 && !M.horrors, `killing every horror takes the world (${e2.text})`);
  // Horrors let loose and still alive when the battle ends don't stop the fleet holding the field from taking the world (28 Dec
  // 2026); horrors that held the world do, like militia; and a defender still holding the field keeps it.
  {
    const run = (over, had) => {
      const c = JSON.parse(JSON.stringify(w)); upgradeWorld(c);
      const H = c.planets[c.players[1].home], from = c.planets[A.home];
      H.garrison = [{ owner: 1, design: registerDesign(c, 1, { ...makeDesign('frigate', 5), name: 'Picket' }), n: 1 }];
      if (had) { H.owner = null; H.garrison = []; H.horrors = 5; }
      addShips(from, 0, fr, 5);
      const f = sendFleet(c, 0, from.id, H.id, { [fr]: 5 });
      ok(f.ok, `send five frigates: ${f.error}`);
      let was = null;
      runWorld(c, f.fleet.arrive + HOLD_MS + 1, (...a) => { const r = resolve(...a); r.horrors = { spawned: 9, left: 7 }; for (const g of r.groups) { g.survived = over(g) ? g.n : 0; } r.routed = null; was = r; return r; });
      return { H, e: c.log.filter((x) => x.battle && x.planet === H.id).at(-1), was };
    };
    const a = run((g) => g.owner === 0, false);
    ok(a.H.owner === 0 && !a.H.horrors && a.e.battle.won && /7 left when the battle ended faded back/.test(a.e.text), `horrors left over: the winner still takes the world (${a.e.text})`);
    const b = run(() => true, false);
    ok(b.H.owner === 1 && !b.H.horrors && !b.e.battle.won, `a defender still there keeps it (${b.e.text})`);
    const d = run((g) => g.owner === 0, true);
    ok(d.H.owner === null && d.H.horrors === 7 && !d.e.battle.won, `horrors holding the world keep it while any are left (${d.e.text})`);
  }
  // Horrors loose at a player's world that beat every side there take it: Bo's home with horrors let loose and one frigate each.
  const B = w.planets[w.players[1].home];
  B.garrison = [{ owner: 1, design: registerDesign(w, 1, { ...makeDesign('frigate', 5), name: 'Picket' }), n: 1 }];
  B.horrors = 4; // as if pods had burst there
  addShips(P, 0, fr, 1);
  const f3 = sendFleet(w, 0, P.id, B.id, { [fr]: 1 });
  ok(f3.ok, `send a frigate at Bo: ${f3.error}`);
  runWorld(w, f3.fleet.arrive + HOLD_MS + 1, resolve);
  const e3 = w.log.filter((e) => e.kind === 'battle').at(-1);
  ok(e3.battle.horrors.won && B.owner === null && B.horrors === e3.battle.horrors.left && B.horrors > 0, `horrors that beat every side take the world (${e3.text})`);
  ok(B.garrison.every((g) => g.owner !== 0 && g.owner !== 1), 'nobody else is left there');
  // Saves and loads.
  const w2 = JSON.parse(JSON.stringify(w)); upgradeWorld(w2);
  ok(w2.planets[B.id].horrors === B.horrors, 'horror worlds survive save/load');
  console.log(`  horrors: kept their world with ${e1.battle.horrors.left} of 3; 40 battleships cleared it; took Bo's home with ${B.horrors}`);
  console.log(`  horror logs: ${e1.text}\n    ${e2.text}\n    ${e3.text}`);
}

// ---- 3.0: the war planner (owner, 8 Dec 2026): admirals look for fair fights, team up, take undefended worlds, help orders.
{
  // A star of hyperlanes round Ann's home H: four of Bo's worlds a (an admiral with V), b (one with 2V), c (nothing there) and
  // d (defences worth 10V). Ann has four admirals parked at H, each with about V: the owner's own example.
  const base = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 77 });
  const H0 = base.planets[base.players[0].home];
  const near = base.planets.filter((p) => p.owner === null).sort((x, y) => Math.hypot(x.x - H0.x, x.y - H0.y) - Math.hypot(y.x - H0.x, y.y - H0.y));
  const [ia, ib, ic, id, ...rest] = near.map((p) => p.id);
  const mineIds = rest.slice(0, 4).map((p) => p.id ?? p);
  base.lanes = [ia, ib, ic, id].map((x) => (x < H0.id ? [x, H0.id] : [H0.id, x])).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const plan = (setup) => {
    const w = JSON.parse(JSON.stringify(base)); // fresh lane cache
    const H = w.planets[H0.id];
    for (const P of w.planets) { P.garrison = []; P.yards = []; }
    for (const pl of w.players) pl.credits = 1e9;
    const fr = registerDesign(w, 0, { ...makeDesign('frigate', 3), name: 'Ann frigate' }), fb = registerDesign(w, 1, { ...makeDesign('frigate', 4), name: 'Bo frigate' });
    const each = (V, d) => Math.max(1, Math.round(V / worthOf(w, d)));
    const admiralAt = (pid, home, at, value, d) => {
      w.planets[home].owner = pid;
      const by = buildShipyard(w, pid, home, { ...makeDesign('frigate', 3 + pid), name: pid ? 'Bo frigate' : 'Ann frigate' });
      if (!by.ok) throw new Error(`test shipyard: ${by.error}`);
      for (const y of w.planets[home].yards) y.next = w.clock + 1000 * HOUR_MS; // no ships built during the test
      const A = admiralOf(w, w.planets[home], pid);
      A.at = at;
      if (value) w.planets[at].garrison.push({ owner: pid, design: d, n: each(value, d), adm: A.id });
      if (pid === 1) A.order = { kind: 'defend', to: at }; // Bo's admirals hold their worlds for these tests
      return A;
    };
    return setup(w, H, fr, fb, admiralAt, each);
  };
  const V = 200000;
  const r1 = plan((w, H, fr, fb, admiralAt, each) => {
    H.owner = 0;
    for (const x of [ia, ib, ic, id]) w.planets[x].owner = 1;
    admiralAt(1, ia, ia, V, fb);
    admiralAt(1, ib, ib, 2 * V, fb);
    w.planets[id].garrison.push({ owner: 1, design: registerDesign(w, 1, { ...makeDesign('cruiser', 5), name: 'Bo fort', cells: makeDesign('cruiser', 5).cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t)) }), n: 1 });
    w.designs[w.planets[id].garrison[0].design].fixed = true;
    w.planets[id].garrison[0].n = each(10 * V, w.planets[id].garrison[0].design);
    const As = mineIds.map((m) => admiralAt(0, m, H.id, V, fr));
    w.players[0].credits = 0; w.players[1].credits = 0;
    dispatchAll(w);
    return { w, As };
  });
  const aims = r1.As.map((A) => A.aim);
  const count = (x) => aims.filter((t) => t === x).length;
  ok(r1.As.every((A) => A.at === null && A.fleet !== null), 'no admiral sits still: all four set off');
  ok(count(ia) === 1, `one fights Bo's admiral with about the same (${count(ia)} went to a)`);
  ok(count(ib) === 2, `two gang up on Bo's admiral with twice as much (${count(ib)} went to b)`);
  ok(count(ic) === 1, `the fourth takes the world nobody defends (${count(ic)} went to c)`);
  ok(count(id) === 0, 'nobody throws himself at the fortress worth ten times as much');
  ok(r1.As.map((A) => A.why).sort().join() === 'engage,engage,join,take', `why: ${r1.As.map((A) => A.why).join(', ')}`);
  // An attack order draws help: Ann's first admiral is ordered at b (twice his size); the second, free, joins him there
  // rather than taking the even fight at a.
  const r2 = plan((w, H, fr, fb, admiralAt) => {
    H.owner = 0;
    for (const x of [ia, ib, ic, id]) w.planets[x].owner = 1;
    admiralAt(1, ia, ia, V, fb);
    admiralAt(1, ib, ib, 2 * V, fb);
    w.planets[ic].owner = 1; w.planets[ic].garrison.push({ owner: 1, design: fb, n: Math.round((5 * V) / worthOf(w, fb)) }); // c defended now
    const A1 = admiralAt(0, mineIds[0], H.id, V, fr), A2 = admiralAt(0, mineIds[1], H.id, V, fr);
    w.players[0].credits = 0; w.players[1].credits = 0;
    setAdmiralOrder(w, 0, A1.id, { kind: 'attack', to: ib });
    return { w, A1, A2 };
  });
  ok(r2.A1.aim === ib && r2.A2.aim === ib, `an ordered attack gets help: the free admiral went to ${r2.A2.aim === ib ? 'b with him' : r2.A2.aim}`);
  // A big admiral doesn't pile on: Bo heads for Ann's world e with V; Ann's admirals at H: one of 1.1 V goes to defend it, a
  // second one of 5 V goes to take c instead (with him it would be 6 : 1).
  const r3 = plan((w, H, fr, fb, admiralAt) => {
    H.owner = 0;
    for (const x of [ia, ib, ic, id]) w.planets[x].owner = 1;
    w.planets[ia].owner = 0; // Ann's world a, which Bo's admiral from b is about to attack
    const B = admiralAt(1, ib, ib, V, fb);
    const A1 = admiralAt(0, mineIds[0], H.id, 1.1 * V, fr), A2 = admiralAt(0, mineIds[1], H.id, 5 * V, fr);
    w.players[0].credits = 0; w.players[1].credits = 0;
    // Bo's admiral sets off for a along a lane of his own (b – a), ordered to attack it; he moves first.
    w.lanes.push(ia < ib ? [ia, ib] : [ib, ia]);
    B.order = { kind: 'attack', to: ia };
    dispatchAll(w);
    const f = { ok: B.fleet !== null && B.aim === ia };
    return { w, A1, A2, sent: f.ok };
  });
  ok(r3.sent, 'Bo is on his way to Ann\'s world a');
  ok(r3.A1.aim === ia && r3.A2.aim !== ia, `the admiral who makes it even defends a; the big one goes elsewhere (${r3.A2.aim === ic ? 'c' : r3.A2.aim}, ${r3.A2.why})`);
  // The map shows the same choice the server makes.
  const r4 = plan((w, H, fr, fb, admiralAt) => {
    H.owner = 0;
    for (const x of [ia, ib, ic, id]) w.planets[x].owner = 1;
    admiralAt(1, ib, ib, V, fb);
    const A = admiralAt(0, mineIds[0], H.id, V, fr);
    w.players[0].credits = 0; w.players[1].credits = 0;
    const shown = admiralNextMove(w, A);
    dispatchAll(w);
    return { shown, A };
  });
  // (13 Dec 2026: with Bo's worlds a, c and d standing empty he takes one of those first; b, with half of Bo's shipyards, comes after.)
  ok(r4.shown && r4.shown.target === r4.A.aim && r4.shown.why === 'take' && r4.A.aim !== ib, `the map's arrow shows where he goes (${r4.shown?.why})`);
  // Shipyard worlds are defended first (owner, 10 Dec 2026): Bo heads for Ann's world a with 5 V; her free admiral at H (V) can't
  // make that close, and Bo's world c next door stands empty. If a has a shipyard he goes to defend it; if not, he takes c as before.
  const r5 = (yard) => plan((w, H, fr, fb, admiralAt, each) => {
    H.owner = 0;
    for (const x of [ia, ib, ic, id]) w.planets[x].owner = 1;
    w.planets[ia].owner = 0;
    if (yard) admiralAt(0, ia, ia, 0.2 * V, fr); // her shipyard there, with its admiral and a few ships
    else w.planets[ia].garrison.push({ owner: 0, design: fr, n: each(0.2 * V, fr) });
    const B = admiralAt(1, ib, ib, 5 * V, fb);
    const A = admiralAt(0, mineIds[0], H.id, V, fr);
    w.players[0].credits = 0; w.players[1].credits = 0;
    w.lanes.push(ia < ib ? [ia, ib] : [ib, ia]);
    B.order = { kind: 'attack', to: ia };
    dispatchAll(w);
    return { sent: B.fleet !== null && B.aim === ia, A };
  });
  const y5 = r5(true), n5 = r5(false);
  ok(y5.sent && n5.sent, 'Bo is on his way to Ann\'s world a with five times her admiral');
  ok(y5.A.aim === ia && y5.A.why === 'defend', `her admiral defends her shipyard world rather than take an empty one (${y5.A.aim === ia ? 'a' : y5.A.aim === ic ? 'c' : y5.A.aim}, ${y5.A.why})`);
  ok(n5.A.aim !== ia && n5.A.why === 'take', `with no shipyard at a he takes the empty world instead (${n5.A.aim === ic ? 'c' : n5.A.aim}, ${n5.A.why})`);
  console.log(`  war planner: owner's example → ${r1.As.map((A) => `${A.aim === ia ? 'a' : A.aim === ib ? 'b' : A.aim === ic ? 'c' : A.aim === id ? 'd' : A.aim} (${A.why})`).join(', ')}`);
}

// ---- 3.0: admirals see an attack on a shipyard world coming (owner, 10 Dec 2026: "enemy fleets attacked worlds clearly heading
// towards a ship yard world this would of taken about a day pently of time for a fleet to return… Like if when a war starts all
// admirals from both sides wherever they are in galaxy decide where they will go to battle, any left overs can take planets").
// His practice game: 4 seats × 15 worlds, two out. Ann's admiral is 3 jumps from her shipyard world Y next to an empty world he
// could take; Bo's admiral (same size) is 5 jumps out, ordered to attack Y. Ann's admiral must head home and hold Y.
{
  const W = await import('../src/world/world.js');
  const run = (seed) => {
    const w = W.createWorld({ players: ['Ann', 'Bo', 'x', 'y'].map((name) => ({ name })), seed, planetsPerPlayer: 15 });
    delete w.research;
    for (const k of [2, 3]) { w.players[k].eliminated = true; w.players[k].credits = 0; }
    for (const P of w.planets) { if (P.owner === 2 || P.owner === 3) P.owner = null; P.garrison = []; P.yards = []; }
    const adj = W.worldLanes(w);
    const bfs = (a) => { const d = new Map([[a, 0]]), pr = new Map(), q = [a]; while (q.length) { const u = q.shift(); for (const v of adj.get(u) || []) if (!d.has(v)) { d.set(v, d.get(u) + 1); pr.set(v, u); q.push(v); } } return { d, pr }; };
    const path = (pr, a, b) => { const p = [b]; while (p[0] !== a) p.unshift(pr.get(p[0])); return p; };
    let Y, X, Z, pYX, pZY;
    for (const P of w.planets) {
      const { d, pr } = bfs(P.id), x = [...d].find(([, v]) => v === 3); if (!x) continue;
      const p = path(pr, P.id, x[0]), z = [...d].find(([k, v]) => v === 5 && !path(pr, P.id, k).some((t) => p.includes(t) && t !== P.id)); if (!z) continue;
      Y = P.id; X = x[0]; Z = z[0]; pYX = p; pZY = path(pr, P.id, Z).reverse(); break;
    }
    for (const id of pYX) w.planets[id].owner = 0;
    for (const id of pZY) if (id !== Y) w.planets[id].owner = 1;
    for (const pl of w.players) pl.credits = 1e9;
    const d = (pid) => ({ ...makeDesign('destroyer', 5), name: pid ? 'Bo d' : 'Ann d' });
    const adm = (pid, home, at, n) => {
      if (!W.buildShipyard(w, pid, home, d(pid)).ok) throw new Error('test shipyard');
      for (const y of w.planets[home].yards) y.next = w.clock + 1000 * HOUR_MS;
      const A = Object.values(w.admirals).find((B) => B.planet === home);
      A.at = at;
      if (n) w.planets[at].garrison.push({ owner: pid, design: w.planets[home].yards[0].design, n, adm: A.id });
      return A;
    };
    adm(0, Y, Y, 3).order = { kind: 'defend', to: Y }; // Y's own admiral with a few ships
    const A = adm(0, pYX[pYX.length - 2], X, 40), B = adm(1, Z, Z, 40);
    w.players[0].credits = 0; w.players[1].credits = 0;
    B.order = { kind: 'attack', to: Y };
    const end = w.clock + 36 * HOUR_MS, aims = [];
    W.dispatchAll(w);
    for (let g = 0; g < 5000 && w.clock < end; g++) {
      if (A.fleet && aims.at(-1) !== A.aim) aims.push(A.aim);
      const ev = W.dueEvent(w, end); if (!ev) break;
      W.advanceTo(w, ev.at);
      const plan = W.planEvent(w, ev);
      let res = null;
      if (plan.kind === 'battle') { // stand-in battle: the bigger side wins (Lanchester)
        const val = {};
        for (const gr of plan.battle.groups) val[gr.team] = (val[gr.team] || 0) + gr.n * W.worthOf(w, gr.design);
        const ts = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a]), top = ts[0], rest = ts.slice(1).reduce((x, t) => x + val[t], 0);
        const keep = Math.sqrt(Math.max(0, 1 - (rest / val[top]) ** 2));
        res = { attackerWon: false, routed: [], seconds: 60, groups: plan.battle.groups.map((gr) => ({ ...gr, survived: gr.team === top ? Math.floor(gr.n * keep) : 0 })) };
      }
      W.applyEvent(w, ev, plan, res);
    }
    return { held: w.planets[Y].owner === 0, first: aims[0] === Y };
  };
  const rs = [2, 3, 6, 7].map(run); // seeds where the live code lost Y
  ok(rs.every((r) => r.first), `her far-off admiral heads for the shipyard world Bo is marching on at once (${rs.filter((r) => r.first).length} of 4)`);
  ok(rs.every((r) => r.held), `and Y holds (${rs.filter((r) => r.held).length} of 4)`);
  console.log(`  admirals defend in time: ${rs.filter((r) => r.held).length} of 4 shipyard worlds held`);
}

// ---- 3.0: admirals gather before they fight, fight their way home, and don't count themselves late too soon (owner, 10 Dec 2026:
// "auto guns and f are just taking the same worlds over and over again probably because 1 fleet has 3.4 and one has 5.9 whereas the
// correct decision would be for auto guns 3.4 mil fleet to return home gather more ships it would become a 5.7 mil fleet and fight
// f's 5.9 mil fleet. point defences fleet also at some point lost their shipyard planet even though it has the biggest most
// undefeatable fleet").
{
  const W = await import('../src/world/world.js');
  const setup = (seed, len) => {
    const w = W.createWorld({ players: ['Ann', 'Bo', 'x', 'y'].map((name) => ({ name })), seed, planetsPerPlayer: 15 });
    delete w.research;
    for (const k of [2, 3]) { w.players[k].eliminated = true; w.players[k].credits = 0; }
    for (const P of w.planets) { P.owner = null; P.garrison = []; P.yards = []; }
    for (const pl of w.players) pl.credits = 1e9;
    const adj = W.worldLanes(w);
    // A chain of `len` worlds along the lanes, each next to the one before and to no other world of the chain.
    for (const S of w.planets) {
      const ch = [S.id];
      while (ch.length < len) {
        const nx = [...(adj.get(ch.at(-1)) || [])].find((v) => !ch.includes(v) && ![...(adj.get(v) || [])].some((u) => ch.includes(u) && u !== ch.at(-1)));
        if (nx == null) break; ch.push(nx);
      }
      if (ch.length === len) return { w, ch, adj };
    }
    throw new Error('no chain');
  };
  // (15 Dec 2026: thrusters push twice as hard; three in four swapped for armour keep these destroyers at their old speed, the
  // distances below were set for it)
  const des0 = makeDesign('destroyer', 5);
  const des = (pid) => ({ ...des0, cells: des0.cells.map((t, i) => (t === BT.THRUSTER && ((i / des0.w) | 0) % 4 ? BT.ARMOR : t)), name: pid ? 'Bo d' : 'Ann d' });
  const adm = (w, pid, home, at, n, wait = 0, keepYards = false) => {
    if (!W.buildShipyard(w, pid, home, des(pid)).ok) throw new Error('test shipyard');
    const P = w.planets[home], did = P.yards[0].design;
    const A = Object.values(w.admirals).find((B) => B.planet === home);
    if (!keepYards) P.yards = []; else for (const y of P.yards) y.next = w.clock + 1000 * HOUR_MS;
    A.at = at;
    if (n) w.planets[at].garrison.push({ owner: pid, design: did, n, adm: A.id });
    if (wait) P.garrison.push({ owner: pid, design: did, n: wait, adm: A.id });
    return A;
  };
  // (1) His example: Ann's admiral leads 34, 23 wait at home two jumps back; Bo's 59 sit next door; an empty world to take beside him.
  const r1 = [1, 2, 3, 4].map((seed) => {
    const { w, ch } = setup(seed, 4); // H - a - X - Bw; the worlds round them are empty militia worlds to take
    const [H, a, X, Bw] = ch;
    w.planets[H].owner = w.planets[a].owner = w.planets[X].owner = 0; w.planets[Bw].owner = 1;
    const A = adm(w, 0, H, X, 34, 23), B = adm(w, 1, Bw, Bw, 59);
    void B;
    return { mv: W.admiralNextMove(w, A), H };
  });
  // (where an empty world lies next to Bo's fleet he may instead go there expecting Bo to answer it: an even fight, also fine)
  ok(r1.every((r) => r.mv && r.mv.why !== 'take') && r1.filter((r) => r.mv?.target === r.H && r.mv.why === 'gather').length >= 2, `too weak for the enemy fleet next door, he goes home for the waiting ships rather than take a world (${r1.map((r) => r.mv?.why).join(', ')})`);
  // Waiting ships at least his fleet bring him home before taking worlds, even with no enemy near.
  const r2 = [1, 2, 3, 4].map((seed) => {
    const { w, ch } = setup(seed, 5); const [H, , , , X] = ch;
    for (const id of ch) w.planets[id].owner = 0;
    const A = adm(w, 0, H, X, 10, 30);
    return { mv: W.admiralNextMove(w, A), H };
  });
  ok(r2.every((r) => r.mv?.target === r.H && r.mv.why === 'gather'), `30 ships waiting for an admiral leading 10, four jumps out: he goes home (${r2.map((r) => r.mv?.why).join(', ')})`);
  // (2) Cut off: the world between him and home is Bo's now (empty). He fights his way back through it.
  const r3 = [1, 2, 3, 4].map((seed) => {
    const { w, ch } = setup(seed, 3); const [H, c, X] = ch;
    w.planets[H].owner = w.planets[X].owner = 0; w.planets[c].owner = 1;
    const A = adm(w, 0, H, X, 10, 30);
    return { mv: W.admiralNextMove(w, A), H, c };
  });
  ok(r3.every((r) => r.mv?.target === r.H && r.mv.hop === r.c), `home behind a world Bo took: he heads home through it (${r3.map((r) => `${r.mv?.why}→${r.mv?.target === r.H ? 'home' : 'elsewhere'}`).join(', ')})`);
  // (3) 13 Dec 2026 (the war council; before: a 24-hour threat window with 12 hours' slack): Bo's fleet parked next to Ann's
  // shipyard world Y is ordered to attack it; her other admiral is three jumps out, too far to be there for the battle if Bo
  // left now. Bo gives fair warning (he waits, preparing), and her admiral heads for Y at once.
  const r4 = [1, 2, 3, 4, 5, 6].map((seed) => {
    const { w, ch } = setup(seed, 6); const [Bw, Y, p1, p2, X, H2] = ch;
    for (const id of [Y, p1, p2, X, H2]) w.planets[id].owner = 0; w.planets[Bw].owner = 1;
    const G = adm(w, 0, Y, Y, 3, 0, true); G.order = { kind: 'defend', to: Y };
    const A = adm(w, 0, H2, X, 40), B = adm(w, 1, Bw, Bw, 60);
    if (!W.setAdmiralOrder(w, 1, B.id, { kind: 'attack', to: Y }).ok) throw new Error('test order');
    W.dispatchAll(w);
    return B.at === Bw && B.notice?.to === Y && W.admiralWaits(w, B) === 'prepare' && A.aim === Y && A.why === 'defend';
  });
  ok(r4.filter(Boolean).length >= 5, `Bo gives her shipyard world fair warning and her admiral three jumps out heads for it (${r4.filter(Boolean).length} of 6)`);
}

// ---- 3.0: the war council (owner, 13 Dec 2026: "I want admirals to work just as well as a person commanding them I want them to
// work together and fight smartly… protect their valuable shipyard planets and get good trades… and take planets… (secretly to the
// players) I want all players admirals to work together to get the most even battles and best wars. Even when one or both players
// command their admirals… a player that only logs in once a day… a good chance of winning wars. Players would not want to see their
// admirals doing nothing and would not want to lose ships or shipyard planets").
{
  const W = await import('../src/world/world.js');
  const { notePower, powerOf, rateOf, designPower, designRate, versusPower, POWER_STEP } = await import('../src/world/power.js');
  // --- what a battle teaches about how good each design is (ratings are per design: fleets are mixtures, and counter-designs appear)
  {
    const one = (o, d, value, lost, extra = {}) => ({ o, d, value, lost, ...extra });
    const fight = (w, a, b) => notePower(w, [{ parts: a }, { parts: b }]);
    const w = {};
    fight(w, [one(0, 'a', 100000, 40000)], [one(1, 'b', 100000, 100000)]);
    ok(designPower(w, 'a', 0) > 0 && Math.abs(designPower(w, 'a', 0) + designPower(w, 'b', 1)) < 1e-9, `the winner of an even-priced battle is rated up, the loser down by the same (${designRate(w, 'a', 0).toFixed(3)} / ${designRate(w, 'b', 1).toFixed(3)})`);
    ok(designPower(w, 'a', 0) > 0.07, `a design's first big battle teaches most of what it showed (${designPower(w, 'a', 0).toFixed(3)})`);
    for (let k = 0; k < 40; k++) fight(w, [one(0, 'a', 100000, 40000)], [one(1, 'b', 100000, 100000)]);
    const shown = designRate(w, 'a', 0) / designRate(w, 'b', 1) * Math.exp(versusPower(w, 'a', 1) - versusPower(w, 'b', 0));
    ok(Math.abs(shown - 1.25) < 0.03, `the same result again and again settles at what it shows: ${shown.toFixed(3)} (1.25)`);
    ok(powerOf(w, 0) > 0 && powerOf(w, 1) < 0 && rateOf(w, 0) > 1, 'each player\'s average follows their designs');
    ok(designPower(w, 'new', 0) > 0 && designPower(w, 'new', 0) < designPower(w, 'a', 0) && designPower(w, 'new', 7) === 0, 'a design never seen starts part-way to its owner\'s average; a new player\'s at par');
    const w2 = {};
    fight(w2, [one(0, 'a', 100000, 40000, { k: 1.25 })], [one(1, 'b', 100000, 100000)]);
    ok(Math.abs(designPower(w2, 'a', 0)) < 0.01, 'a win that the admiral\'s known bonus explains says nothing about the ships');
    const w3 = {}, w3b = {};
    fight(w3, [one(0, 'a', 1000, 400)], [one(1, 'b', 1000, 1000)]);
    fight(w3b, [one(0, 'a', 100000, 40000)], [one(1, 'b', 100000, 100000)]);
    ok(designPower(w3, 'a', 0) > 0 && designPower(w3, 'a', 0) < designPower(w3b, 'a', 0) / 10 + 0.02, 'a skirmish counts for little');
    const w4 = {};
    fight(w4, [one(0, 'a', 100000, 0)], [one(null, 'm', 100000, 100000)]);
    ok(designPower(w4, 'a', 0) <= POWER_STEP / 2 + 1e-9 && designPower(w4, 'm', null) === -designPower(w4, 'a', 0) && powerOf(w4, null) < 0, 'one battle can only say so much; militia designs have ratings of their own');
    ok(fight({}, [one(0, 'a', 5, 0)], [one(1, 'b', 5, 0)]) === 0, 'a battle nobody lost anything in says nothing');
    // Mixtures: Ann fields a good design and a poor one. Fleets of both fight Bo's; the two come apart.
    const w5 = {};
    for (let k = 0; k < 12; k++) {
      // (the good design deals three quarters of the damage and loses a fifth; the poor one loses everything)
      fight(w5, [one(0, 'good', 50000, 10000, { dealt: 75 }), one(0, 'poor', 50000, 50000, { dealt: 25 })], [one(1, 'b', 100000, 80000, { dealt: 100 })]);
    }
    ok(designPower(w5, 'good', 0) - designPower(w5, 'poor', 0) > 0.3, `two designs that always fight side by side are told apart by what each did (${designRate(w5, 'good', 0).toFixed(2)} vs ${designRate(w5, 'poor', 0).toFixed(2)})`);
    const mix = (g, p) => (g * designRate(w5, 'good', 0) + p * designRate(w5, 'poor', 0)) / (g + p);
    ok(mix(9, 1) > mix(1, 9) * 1.25, 'so a fleet that is mostly the good design counts for more than one that is mostly the poor one');
    // A counter-design: Bo brings in a new ship that beats Ann's proven one. Two battles are enough to know it.
    const w6 = {};
    for (let k = 0; k < 10; k++) fight(w6, [one(0, 'a', 100000, 50000)], [one(1, 'b', 100000, 100000)]);
    const before = designPower(w6, 'a', 0);
    for (let k = 0; k < 2; k++) fight(w6, [one(0, 'a', 100000, 100000)], [one(1, 'counter', 100000, 40000)]);
    const pred = Math.log(designRate(w6, 'counter', 1) / designRate(w6, 'a', 0)) + versusPower(w6, 'counter', 0) - versusPower(w6, 'a', 1), truth = 0.5 * Math.log(1 / 0.64);
    ok(Math.abs(pred - truth) < 0.1 && designPower(w6, 'counter', 1) > designPower(w6, 'b', 1) + 0.2, `a new counter-design is known after two battles (rated ${Math.exp(pred).toFixed(2)}× the ship it beat; the battles showed ${Math.exp(truth).toFixed(2)}×)`);
    ok(before - designPower(w6, 'a', 0) < 0.1, 'while the proven design it beat is not thrown about by them');
    // Match-ups: Ann's design beats Bo's, Bo's beats Cy's, Cy's beats Ann's. No single rating a design can say that; the
    // correction for each design against each opponent does.
    const w7 = {};
    const win = (x, ox, y, oy) => fight(w7, [one(ox, x, 100000, 40000)], [one(oy, y, 100000, 100000)]);
    for (let k = 0; k < 15; k++) { win('a', 0, 'b', 1); win('b', 1, 'c', 2); win('c', 2, 'a', 0); }
    const says = (x, ox, y, oy) => designPower(w7, x, ox) - designPower(w7, y, oy) + versusPower(w7, x, oy) - versusPower(w7, y, ox);
    ok(says('a', 0, 'b', 1) > 0.1 && says('b', 1, 'c', 2) > 0.1 && says('c', 2, 'a', 0) > 0.1 && versusPower(w7, 'a', 3) === 0, `three designs that beat each other in a circle: each match-up is known (${[says('a', 0, 'b', 1), says('b', 1, 'c', 2), says('c', 2, 'a', 0)].map((x) => Math.exp(x).toFixed(2)).join(', ')}; the battles showed 1.25)`);
  }
  // A chain of worlds along the lanes (each next to the one before and to no other world of the chain). Everything else is held by
  // two players at peace with Ann and Bo, so the chain is the whole war.
  const setup = (seed, len) => {
    const w = W.createWorld({ players: ['Ann', 'Bo', 'x', 'y'].map((name) => ({ name })), seed, planetsPerPlayer: 15 });
    delete w.research;
    for (const P of w.planets) { P.owner = 2; P.garrison = []; P.yards = []; }
    for (const pl of w.players) pl.credits = 1e9;
    for (const k of ['0|2', '1|2', '0|3', '1|3', '2|3']) w.relations[k] = 'neutral';
    const adj = W.worldLanes(w);
    for (const S of w.planets) {
      const ch = [S.id];
      while (ch.length < len) {
        const nx = [...(adj.get(ch.at(-1)) || [])].find((v) => !ch.includes(v) && ![...(adj.get(v) || [])].some((u) => ch.includes(u) && u !== ch.at(-1)));
        if (nx == null) break; ch.push(nx);
      }
      if (ch.length === len) return { w, ch };
    }
    throw new Error('no chain');
  };
  // (15 Dec 2026: thrusters push twice as hard; three in four swapped for armour keep these destroyers at their old speed, the
  // distances below were set for it)
  const des0 = makeDesign('destroyer', 5);
  const des = (pid) => ({ ...des0, cells: des0.cells.map((t, i) => (t === BT.THRUSTER && ((i / des0.w) | 0) % 4 ? BT.ARMOR : t)), name: pid ? 'Bo d' : 'Ann d' });
  // An admiral of `pid` raised at `home`, parked at `at` with n ships; yards: keep his home's shipyard (not building during the test).
  const adm = (w, pid, home, at, n, { yards = false, wait = 0 } = {}) => {
    w.planets[home].owner = pid; w.planets[at].owner = pid;
    if (!W.buildShipyard(w, pid, home, des(pid)).ok) throw new Error('test shipyard');
    const P = w.planets[home], did = P.yards[0].design;
    const A = Object.values(w.admirals).find((B) => B.planet === home && B.owner === pid);
    if (!yards) P.yards = []; else for (const y of P.yards) y.next = w.clock + 1000 * HOUR_MS;
    A.at = at;
    if (n) w.planets[at].garrison.push({ owner: pid, design: did, n, adm: A.id });
    if (wait) P.garrison.push({ owner: pid, design: did, n: wait, adm: A.id });
    return A;
  };
  const seeds = [1, 2, 3, 4];
  const all = (rs, f) => rs.filter(f).length;

  // --- Meet: Ann's admiral attacks Bo's empty outer world next to Bo's fleet, counting on it to come, and it does.
  const meet = (nB, power) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 5); const [Ha, a1, X, b1, Hb] = ch;
    const A = adm(w, 0, Ha, a1, 40), B = adm(w, 1, Hb, b1, nB);
    w.planets[X].owner = 1;
    if (power) w.power = { d: { [w.planets[b1].garrison.find((g) => g.owner === 1).design]: [Math.log(power), 5] } }; // (battles have shown Bo's design fights that well)
    W.dispatchAll(w);
    return { A, B, X, Ha };
  });
  const m1 = meet(40);
  ok(all(m1, (r) => r.A.aim === r.X && r.A.why === 'engage' && r.A.meet?.by.includes(r.B.id)) === 4, `an empty world next to an enemy fleet his size: he attacks it expecting that fleet to meet him (${m1.map((r) => r.A.why).join(', ')})`);
  ok(all(m1, (r) => r.B.aim === r.X && r.B.why === 'engage') === 4, `and the fleet he named comes to defend it (${m1.map((r) => r.B.why).join(', ')})`);
  const m2 = meet(8);
  ok(all(m2, (r) => r.A.aim === r.X && r.A.why === 'take' && !r.A.meet) === 4, 'a fleet a fifth his size wouldn\'t be thrown away on it: he simply takes the world');
  ok(all(m2, (r) => r.B.aim !== r.X) === 4, 'and that small fleet stays out of it');
  const m3 = meet(200);
  ok(all(m3, (r) => r.A.aim !== r.X) === 4, `next to a fleet five times his size he leaves the world alone (he heads ${m3.map((r) => (r.A.aim === r.Ha ? 'home' : r.A.aim ?? 'nowhere')).join(', ')})`);
  // True strength: Bo's 20 ships are worth Ann's 40 once battles have shown his fight twice as well.
  const m4 = meet(20, 2), m5 = meet(20);
  ok(all(m4, (r) => r.A.why === 'engage' && r.B.aim === r.X) === 4 && all(m5, (r) => r.A.why === 'take') === 4, 'half his credits in ships rated twice as good is an even fight; rated the same it would be no fight at all');

  // --- Outer worlds first, then fair warning, for the world with Bo's shipyards.
  const outer = seeds.map((seed) => {
    const { w, ch } = setup(seed, 4); const [bo, a1, Hb, far] = ch;
    const A = adm(w, 0, a1, a1, 40), B = adm(w, 1, Hb, far, 30, { yards: true });
    w.planets[bo].owner = 1;
    W.dispatchAll(w);
    return A.aim === bo && A.why === 'take' && !A.notice;
  });
  ok(all(outer, Boolean) === 4, 'Bo\'s empty outer world and his shipyard world both next door: the outer world first');
  const warn = (expired) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 5); const [a1, Hb, c1, c2, c3] = ch;
    const A = adm(w, 0, a1, a1, 40), B = adm(w, 1, Hb, c3, 30, { yards: true });
    for (const id of [c1, c2]) w.planets[id].owner = 1;
    if (expired) { A.notice = { to: Hb, at: w.clock - PLAN_NOTICE_HOURS * HOUR_MS }; B.order = { kind: 'defend', to: c3 }; }
    W.dispatchAll(w);
    return { A, B, Hb, waits: W.admiralWaits(w, A) };
  });
  const f1 = warn(false);
  ok(all(f1, (r) => r.A.at !== null && r.waits === 'prepare' && r.A.notice?.to === r.Hb) === 4, `only Bo's shipyard world left on the border, his fleet three jumps away: the attack waits (${f1.map((r) => r.waits).join(', ')})`);
  ok(all(f1, (r) => r.B.aim === r.Hb && ['defend', 'cover'].includes(r.B.why)) === 4, `and Bo's fleet heads home to defend it at once (${f1.map((r) => r.B.why).join(', ')})`);
  const f2 = warn(true);
  ok(all(f2, (r) => r.A.aim === r.Hb) === 4, `${PLAN_NOTICE_HOURS} hours after it was decided he sets off, whether its defenders came or not`);
  // (Owner, 21 Dec 2026: "The warning isn't needed at all if admirals can get to shipyards to defend them before enemy admirals get
  // to them to attack.") Bo's main fleet stands next door to his shipyard world, a second one five jumps off.
  const warn2 = (nFar) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 7); const [a1, Hb, c1, c2, c3, c4, c5] = ch;
    const A = adm(w, 0, a1, a1, 80), B = adm(w, 1, Hb, c1, 50, { yards: true }), B2 = adm(w, 1, c5, c5, nFar);
    for (const id of [c2, c3, c4]) w.planets[id].owner = 1;
    W.dispatchAll(w);
    return { A, B, B2, Hb, waits: W.admiralWaits(w, A) };
  });
  const f3 = warn2(10), f4 = warn2(50);
  ok(all(f3, (r) => r.A.at === null && r.A.aim === r.Hb) === 4, `most of Bo's fleet can be at his shipyard world for the battle as it is: no waiting out the warning for the small one far off (${f3.map((r) => `${r.waits}/${r.A.why}`).join(', ')})`);
  ok(all(f4, (r) => r.A.at !== null && r.waits === 'prepare') === 4, `half of it too far to be there: the attack still waits for it (${f4.map((r) => `${r.waits}/${r.A.why}`).join(', ')})`);

  // --- The leash, and the Defend order (he protects, he doesn't sit).
  const leash = (nB, order, { other = false, guards = 0, split = false } = {}) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 4); const [t, m1x, Ha, bB] = ch;
    w.planets[m1x].owner = 0; w.planets[t].owner = null; // an empty militia world two jumps from her home
    const A = adm(w, 0, Ha, Ha, 40, { yards: true }), B = adm(w, 1, bB, bB, nB);
    if (order) A.order = { kind: 'defend', to: Ha };
    if (other) adm(w, 0, m1x, m1x, 5).order = { kind: 'attack', to: t }; // her player ordered another admiral to attack the world two jumps away
    if (guards) w.planets[Ha].garrison.push({ owner: 0, design: Object.keys(W.admiralShips(w, A))[0], n: guards }); // ships that guard it without him
    if (split) adm(w, 1, bB, bB, nB).order = { kind: 'defend', to: bB }; // a second enemy fleet of the same size beside the first
    B.order = { kind: 'defend', to: bB }; // (Bo's fleet isn't attacking: it is only near)
    W.dispatchAll(w);
    return { A, t, waits: W.admiralWaits(w, A) };
  });
  const l1 = leash(100, false), l2 = leash(0, false);
  ok(all(l1, (r) => r.A.at !== null && r.waits === 'guard') === 4, `an enemy fleet that could take her shipyards before he got back sits next door: he doesn't go for the world two jumps away (${l1.map((r) => r.waits).join(', ')})`);
  ok(all(l2, (r) => r.A.aim === r.t) === 4, 'with no enemy fleet near he goes for it');
  const l3 = leash(0, true), l4 = leash(100, true);
  ok(all(l3, (r) => r.A.aim === r.t && r.A.order.kind === 'defend') === 4, 'ordered to defend his world with no enemy near, he still captures within reach: Defend isn\'t "sit still"');
  ok(all(l4, (r) => r.A.at !== null && r.waits === 'defend') === 4, 'and with an enemy fleet next door he stays to defend it');
  const l5 = leash(100, true, { other: true });
  ok(all(l5, (r) => r.A.at !== null && r.waits === 'defend') === 4, `his own Defend order comes before an attack his player ordered of another admiral (${l5.map((r) => r.waits).join(', ')})`);
  const l6 = leash(30, true, { guards: 100 }), l7 = leash(30, true, { guards: 100, split: true });
  ok(all(l6, (r) => r.A.at === null) === 4, `one enemy fleet under half of what guards the world doesn't hold him: he sets off (${l6.map((r) => r.waits).join(', ')})`);
  ok(all(l7, (r) => r.A.at !== null && r.waits === 'defend') === 4, `two such fleets together do: enemy fleets count together for a Defend order (${l7.map((r) => r.waits).join(', ')})`);

  // --- Combining (owner, 21 Dec 2026: "if it's faster than getting more ships combining with another fleet should be one of the
  // things they do"): two admirals ordered to attack a world neither could take alone. The one next door has ships waiting at a
  // home five lanes back; the other stands three lanes behind him, too far to be there for the same battle if he went now.
  const comb = (both) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 7); const [X, a1, a2, a3, a4, a5, a6] = ch;
    const A = adm(w, 0, a6, a1, 40, { wait: 20 }), B = adm(w, 0, a5, a4, 40);
    w.planets[a2].owner = w.planets[a3].owner = 0;
    w.planets[X].owner = 1; w.planets[X].garrison.push({ owner: 1, design: W.registerDesign(w, 1, des(1)), n: 90 });
    A.order = { kind: 'attack', to: X }; if (both) B.order = { kind: 'attack', to: X };
    const before = W.admiralWaits(w, A), say = W.admiralReport(w, A);
    W.dispatchAll(w);
    return { A, B, X, home: a6, before, say };
  });
  const c1 = comb(true), c2 = comb(false);
  ok(all(c1, (r) => r.before === 'rally' && r.A.at !== null && r.say.follows === 'preparing' && r.say.reason === 'rally') === 4, `too weak alone for the world he's ordered to attack, strong enough with the admiral behind him who has the same order: he waits for him next door instead of flying home for ships (${c1.map((r) => `${r.before}/${r.A.why}`).join(', ')})`);
  ok(all(c1, (r) => r.B.at === null && r.B.aim === r.X) === 4, 'and the other sets off for it, counting him');
  ok(all(c2, (r) => r.before !== 'rally' && r.A.at === null && r.A.aim === r.home && r.A.why === 'gather') === 4, `with nobody else ordered there he goes home for his ships as before (${c2.map((r) => `${r.before}/${r.A.why}`).join(', ')})`);

  // --- No fleet thrown away; a world he couldn't keep isn't taken.
  const weak = seeds.map((seed) => {
    const { w, ch } = setup(seed, 3); const [Ha, a1, X] = ch;
    const A = adm(w, 0, Ha, a1, 40);
    w.planets[X].owner = 1; w.planets[X].garrison.push({ owner: 1, design: W.registerDesign(w, 1, des(1)), n: 200 });
    W.dispatchAll(w);
    return A.aim !== X;
  });
  ok(all(weak, Boolean) === 4, 'the only enemy world in reach is held by five times his fleet: he doesn\'t attack it');
  const keep = seeds.map((seed) => {
    const { w, ch } = setup(seed, 6); const [a1, X, b1, b2, b3, b4] = ch;
    const A = adm(w, 0, a1, a1, 40), B = adm(w, 1, b4, b4, 200);
    for (const id of [X, b1, b2, b3]) w.planets[id].owner = 1;
    B.order = { kind: 'defend', to: b4 }; // (he stays where he is for this test)
    return { mv: W.admiralNextMove(w, A), X };
  });
  ok(all(keep, (r) => r.mv?.target !== r.X) === 4, 'an empty world its holder\'s far bigger fleet would be back at within hours isn\'t worth taking');

  // --- Orders: an attack order still thinks.
  const hold = (nGarrison) => seeds.map((seed) => {
    const { w, ch } = setup(seed, 3); const [Ha, a1, X] = ch;
    const A = adm(w, 0, Ha, a1, 40);
    w.planets[X].owner = 1; w.planets[X].garrison.push({ owner: 1, design: W.registerDesign(w, 1, des(1)), n: nGarrison });
    ok(W.setAdmiralOrder(w, 0, A.id, { kind: 'attack', to: X }).ok, 'attack order');
    return { A, X, held: W.attackOnHold(w, A) };
  });
  const h1 = hold(200), h2 = hold(40);
  ok(all(h1, (r) => r.held && r.A.aim !== r.X && r.A.order.kind === 'attack') === 4, 'ordered to attack a world held by five times his fleet: the order stands, but he doesn\'t throw his fleet at it');
  ok(all(h2, (r) => !r.held && r.A.aim === r.X) === 4, 'ordered to attack a world held by about his own strength: he goes');
  // 16 Dec 2026: his own order is counted at its target as if he had set off; his own plan took that for a friend on the way and
  // judged the attack at twice his strength, so he went for anything up to three times his fleet.
  const h3 = hold(90);
  ok(all(h3, (r) => r.held && r.A.aim !== r.X && r.A.order.kind === 'attack') === 4, 'ordered to attack a world held by over twice his fleet: he waits for the strength too (he never counts himself twice)');
  const home1 = seeds.map((seed) => {
    const { w, ch } = setup(seed, 4); const [bB, Y, a1, X] = ch;
    const G = adm(w, 0, Y, Y, 3, { yards: true }); G.order = { kind: 'defend', to: Y };
    const A = adm(w, 0, a1, a1, 40), B = adm(w, 1, bB, bB, 40);
    w.planets[X].owner = 1; w.planets[X].garrison.push({ owner: 1, design: W.registerDesign(w, 1, des(1)), n: 30 });
    A.order = { kind: 'attack', to: X };
    ok(W.setAdmiralOrder(w, 1, B.id, { kind: 'attack', to: Y }).ok, 'attack order');
    return A.aim === Y && A.why === 'defend' && A.order.kind === 'attack' && A.order.to === X;
  });
  ok(all(home1, Boolean) === 4, 'ordered to attack, but her shipyard world behind him is attacked and needs him: he defends it first, and keeps his order');
  // 28 Dec 2026 (Flamesolider: "his admiral is going half way across the galaxy instead of fighting closer to home"): ordered to
  // attack the world next door, he left for an ally's shipyard world 17 hours off. An ally's far world no longer calls him away
  // (nor is he sent there with no orders); his own player's world still does, however far.
  const far1 = (allys, on, order = true) => seeds.map((seed) => {
    W.PLAN_OPTIONS.nearFirst = on;
    const { w, ch } = setup(seed, 10); const [bB, Y, c1, c2, c3, c4, c5, c6, a1, X] = ch;
    const him = allys ? 2 : 0;
    if (allys) { w.players.push({ ...structuredClone(w.players[1]), id: 2, name: 'Cy' }); w.relations['0|2'] = 'ally'; w.relations['1|2'] = 'war'; }
    for (const id of [c1, c2, c3, c4, c5, c6]) w.planets[id].owner = 0;
    const G = adm(w, him, Y, Y, 3, { yards: true }); G.order = { kind: 'defend', to: Y };
    const A = adm(w, 0, a1, a1, 40), B = adm(w, 1, bB, bB, 40);
    w.planets[X].owner = 1; w.planets[X].garrison.push({ owner: 1, design: W.registerDesign(w, 1, des(1)), n: 30 });
    A.order = order ? { kind: 'attack', to: X } : { kind: 'none' };
    B.order = { kind: 'attack', to: Y };
    const mv = W.admiralNextMove(w, A);
    W.PLAN_OPTIONS.nearFirst = true;
    return mv?.target === Y ? 'far' : mv?.target === X ? 'near' : `${mv?.why ?? W.admiralWaits(w, A)}`;
  });
  const farOld = far1(true, false), farNew = far1(true, true), farOwn = far1(false, true), farFree = far1(true, true, false);
  const each = (l, k) => l.filter((x) => x === k).length;
  ok(each(farOld, 'far') >= 3 && each(farNew, 'near') === 4, `ordered to attack the world next door, an ally's far shipyard world under attack: he carries out his order (${farNew}; before: ${farOld})`);
  ok(each(farOwn, 'far') >= 3, `his own player's shipyard world: he still goes back for it from as far (${farOwn})`);
  ok(each(farFree, 'far') === 0, `with no orders he doesn't cross the map for an ally either (${farFree})`);
  console.log(`  war council: meets ${all(m1, (r) => r.B.aim === r.X)} of 4, fair warning ${all(f1, (r) => r.waits === 'prepare')} of 4, leash ${all(l1, (r) => r.waits === 'guard')} of 4, order held ${all(h1, (r) => r.held)} of 4`);
}

// ---- 3.0: admiral bonuses and strategic worlds (owner, 9 Dec 2026: "when admirals are created they should have 0% buffs to their
// fleet and planet but after that each level should give 5% ship damage 5 % health and 5% planet income… admirals only give their own
// fleet the buff if several admirals are in a fight together they each only give their own fleets their buff ships back at their home
// planet do not get the buff"; "some planets to give admirals created there buffs")
{
  const r3 = (x) => Math.round(x * 1000) / 1000;
  ok(admiralBonusFor(1).dmg === 0 && admiralBonusFor(1).hp === 0 && admiralBonusFor(1).income === 0, 'level 1: no bonus');
  ok(admiralBonusFor(2).dmg === 0.05 && admiralBonusFor(4).dmg === 0.15 && admiralBonusFor(4).hp === 0.15 && admiralBonusFor(4).income === 0.15, 'each level after the first: +5% damage, health and income (level 4: 15%)');
  ok(admiralBonusFor(4, 'forge').dmg === 0.25 && admiralBonusFor(4, 'forge').hp === 0.15 && admiralBonusFor(1, 'mint').income === BOONS.mint.add && admiralBonusFor(1, 'drydock').hp === BOONS.drydock.add, 'a strategic world adds its one bonus');
  // Strategic worlds: new galaxies only, on contested ground.
  for (const [np, seed] of [[2, 5], [4, 9], [6, 13], [10, 21]]) {
    const w = createAutoWorld({ players: Array.from({ length: np }, (_, k) => ({ name: `P${k}` })), seed });
    const adj = new Map(w.planets.map((p) => [p.id, []]));
    for (const [a, b] of w.lanes) { adj.get(a).push(b); adj.get(b).push(a); }
    const bs = w.planets.filter((p) => p.boon);
    const nonHome = w.planets.filter((p) => !(p.home >= 0)).length;
    ok(bs.length >= BOON_KEYS.length && bs.length === Math.max(BOON_KEYS.length, Math.round(nonHome * BOON_SHARE)), `${np} players: ${bs.length} strategic worlds of ${w.planets.length}`);
    ok(BOON_KEYS.every((k) => bs.some((p) => p.boon === k)), 'every kind is there');
    ok(bs.every((p) => !(p.home >= 0) && !adj.get(p.id).some((v) => w.planets[v].home >= 0)), 'never a spawn point or next to one');
    const again = createAutoWorld({ players: Array.from({ length: np }, (_, k) => ({ name: `P${k}` })), seed });
    ok(JSON.stringify(again.planets.map((p) => p.boon ?? null)) === JSON.stringify(w.planets.map((p) => p.boon ?? null)), 'the same seed makes the same strategic worlds');
    const plain = generateGalaxy({ players: np, seed, planetsPerPlayer: 7 });
    ok(plain.planets.length === w.planets.length && plain.planets.every((p, i) => p.x === w.planets[i].x && p.income === w.planets[i].income), 'the galaxy itself is unchanged');
  }
  // Which ships in a battle get the bonus.
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 31 });
  w.players[0].credits = 1e7; w.players[1].credits = 1e7;
  const home = w.players[0].home, H = w.planets[home], bh = w.players[1].home;
  const fr = { ...makeDesign('frigate', 4), name: 'Picket' };
  buildShipyard(w, 0, home, fr); buildShipyard(w, 1, bh, fr);
  const A = admiralOf(w, H), B = admiralOf(w, w.planets[bh]);
  A.total = levelFor(0).need * 7; A.level = levelFor(A.total).level; // 1.4M destroyed: level 4
  ok(A.level === 4 && B.level === 1, `Ann's admiral is level ${A.level}, Bo's level ${B.level}`);
  ok(admiralPower(w, A) > 1.149 && admiralPower(w, A) < 1.151 && admiralPower(w, B) === 1, 'the war planner counts his fleet 15% stronger');
  const g = (o) => ({ team: 0, side: 0, owner: 0, design: H.yards[0].design, n: 5, ...o });
  const C = { id: 'zz', owner: 0, planet: home, level: 3, active: true, at: null };
  w.admirals.zz = C;
  const groups = [g({ flag: A.id, adm: A.id, n: 1, design: A.ship }), g({ fleet: 7, adm: A.id }), g({ garrison: true, adm: A.id }), g({ garrison: true, adm: 'zz' }),
    g({ garrison: true, adm: A.id, fixed: true }), g({ garrison: true }), g({ owner: 1, team: 1, flag: B.id, adm: B.id, n: 1, design: B.ship }), g({ owner: 1, team: 1, adm: B.id })];
  applyAdmiralBonuses(w, groups);
  delete w.admirals.zz;
  ok(r3(groups[0].dmgK) === 1.15 && r3(groups[0].hpK) === 1.15 && r3(groups[1].dmgK) === 1.15 && r3(groups[2].hpK) === 1.15, 'his ship, his fleet and his ships with him: +15%');
  ok(groups[3].dmgK === undefined, "another admiral's ships whose admiral isn't in the battle (waiting at his home): nothing");
  ok(groups[4].dmgK === undefined && groups[5].dmgK === undefined, 'defences and ships with no admiral: nothing');
  ok(groups[6].dmgK === undefined && groups[7].dmgK === undefined, "a level-1 admiral's fleet: nothing");
  // In a real event: Ann's admiral leaves with his fleet; the battles his fleet fights carry the bonus.
  const seen = [];
  const stand = (scen) => {
    seen.push(scen.groups.map((x) => ({ owner: x.owner, adm: x.adm, flag: x.flag, dmgK: x.dmgK, hpK: x.hpK, fixed: x.fixed })));
    const val = {};
    for (const x of scen.groups) val[x.team] = (val[x.team] || 0) + x.n * worthOf(w, x.design);
    const top = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a])[0];
    return { groups: scen.groups.map((x) => ({ ...x, survived: x.team === top || x.flag ? x.n : 0, killedBy: new Array(16).fill(0), unclaimed: 0, dealt: 0 })), routed: [], seconds: 60 };
  };
  runWorld(w, w.clock + 30 * HOUR_MS, stand);
  const withA = seen.filter((gs) => gs.some((x) => x.flag === A.id));
  ok(withA.length > 0 && withA.every((gs) => gs.filter((x) => x.adm === A.id && !x.fixed).every((x) => r3(x.dmgK) === 1.15 && r3(x.hpK) === 1.15)), `in ${withA.length} battles with him every ship of his fleet had +15%`);
  ok(seen.every((gs) => gs.filter((x) => x.owner !== 0 || x.adm !== A.id).every((x) => x.dmgK === undefined)), 'nobody else did');
  ok(seen.every((gs) => gs.some((x) => x.flag === A.id) || gs.every((x) => x.adm !== A.id || x.dmgK === undefined)), 'his ships never had it in a battle without him');
  // Income: his home world's tax, +15% (whether he's home or not); none at level 1.
  const w2 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 41 });
  w2.players[0].credits = 1e7;
  const h2 = w2.planets[w2.players[0].home];
  const tax0 = worldIncome(w2, h2), rate0 = citizenRates(w2).get(0);
  buildShipyard(w2, 0, h2.id, fr);
  const A2 = admiralOf(w2, h2);
  ok(worldIncome(w2, h2) === tax0 && citizenRates(w2).get(0) === rate0, 'a level-1 admiral: income as before');
  A2.total = levelFor(0).need * 7; A2.level = 4;
  ok(Math.abs(worldIncome(w2, h2) - tax0 * 1.15) < 1e-6 && Math.abs(citizenRates(w2).get(0) - (rate0 + tax0 * 0.15)) < 1e-6, `level 4: his home world's tax ${tax0} → ${worldIncome(w2, h2).toFixed(1)} cr/h (royalties unchanged)`);
  const c0 = w2.players[0].credits;
  advanceTo(w2, w2.clock + 0.05 * HOUR_MS); // inside one population count: income is constant
  const c1 = w2.players[0].credits;
  ok(c1 > c0, 'credits come in');
  A2.active = false;
  ok(worldIncome(w2, h2) === tax0, 'an admiral who is gone gives nothing');
  A2.active = true; h2.boon = 'mint';
  ok(Math.abs(worldIncome(w2, h2) - tax0 * (1.15 + BOONS.mint.add)) < 1e-6, 'an Imperial mint adds its income bonus on top');
  // Saves from before: no boons, nothing breaks; the world copies through JSON.
  const w3 = JSON.parse(JSON.stringify(w2));
  upgradeWorld(w3);
  ok(Math.abs(worldIncome(w3, w3.planets[h2.id]) - worldIncome(w2, h2)) < 1e-9, 'save/load keeps it');
  console.log(`  admiral bonuses: level 4 = +15% (${withA.length} battles with his fleet tagged); home tax ${tax0} → ${(tax0 * 1.15).toFixed(0)} cr/h; strategic worlds ${BOON_KEYS.join(', ')}`);
}

// ---- 3.0: governments, second version (owner, 11 Dec 2026: "Commonwealth could get a bonus to admirals(fleet attack,defence and
// world income)depending on how many species are at that admirals world. Commonwealth would no longer get their old bonus. Purist
// would get 100% extra royalties. Liberation get whenever one of there species gets put on a planet by any means they get an extra
// 1. so double population rate"). Asked: "+5% per extra species", "his home world".
{
  const T = await import('../src/world/world.js');
  const E = await import('../src/shared/economy.js');
  const H = HOUR_MS, r3 = (x) => Math.round(x * 1000) / 1000;
  const setGov = (w, pid, key) => { w.gov ??= {}; w.gov[pid] = { cur: key, next: null, at: w.clock }; };
  // Commonwealth: +5% per species on his home world (16 Dec 2026: the first counts too).
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 51 });
  w.players[0].credits = 1e7;
  const ah = w.players[0].home, P = w.planets[ah];
  T.buildShipyard(w, 0, ah, { ...makeDesign('frigate', 4), name: 'Picket' });
  const A = T.admiralOf(w, P), C = w.citizens[ah];
  const tax0 = T.worldIncome(w, P);
  setGov(w, 0, 'commonwealth');
  ok(T.admiralBonus(w, A).dmg === 0.05 && Math.abs(T.worldIncome(w, P) - tax0 * 1.05) < 1e-6, 'Commonwealth, one species at home: +5%');
  C.p[playerSpecies(1)] = 40; C.p[nativeSpecies(ah)] = 25; C.p.n999 = 0.5;
  ok(T.speciesCount(w, ah) === 3, 'three species count (one with half a citizen does not)');
  const b = T.admiralBonus(w, A);
  ok(b.dmg === 0.15 && b.hp === 0.15 && b.income === 0.15, `three species: +15% damage, health and income (${b.dmg}, ${b.hp}, ${b.income})`);
  ok(Math.abs(T.worldIncome(w, P) / popOf(C) - 1.15) < 1e-9, 'his home world pays 15% more tax');
  ok(Math.abs(T.admiralPower(w, A) - 1.15) < 1e-9, 'the war planner counts his fleet 15% stronger');
  A.total = levelFor(0).need * 7; A.level = 4;
  ok(T.admiralBonus(w, A).dmg === 0.3, 'level 4 adds on top: +30%');
  const groups = [{ team: 0, owner: 0, flag: A.id, adm: A.id, n: 1, design: A.ship }, { team: 0, owner: 0, adm: A.id, n: 5, design: P.yards[0].design }];
  T.applyAdmiralBonuses(w, groups);
  ok(r3(groups[1].dmgK) === 1.3 && r3(groups[1].hpK) === 1.3, 'his fleet fights with it');
  setGov(w, 0, 'purist');
  ok(T.admiralBonus(w, A).dmg === 0.15, 'another government: levels only');
  setGov(w, 0, 'commonwealth');
  P.owner = 1;
  ok(T.commonwealthBonus(w, A).add === 0, 'his home world held by someone else: nothing');
  P.owner = 0;
  // Switching away: the bonus lasts until the switch, and income changes only at a population count.
  w.gov[0] = { cur: 'commonwealth', next: 'liberation', at: w.clock + 2 * H };
  runWorld(w, w.clock + 2 * H - 1000, () => { throw new Error('no battles'); });
  ok(T.admiralBonus(w, A).dmg === 0.3, 'a second before the switch: still +30%');
  runWorld(w, w.clock + 0.2 * H, () => { throw new Error('no battles'); });
  ok(T.admiralBonus(w, A).dmg === 0.15 && Math.abs(T.worldIncome(w, P) / popOf(C) - 1.15) < 1e-9, 'after it: +15% from levels only');

  // Commonwealth safe haven (owner, 16 Dec 2026): a lost world's people flee, a tenth of every species, to the nearest world still held.
  {
    const lose = (gov, others = true) => {
      const h = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 55 });
      const ann = h.planets[h.players[0].home], dist = (q) => Math.hypot(q.x - X.x, q.y - X.y);
      const X = h.planets.find((q) => q.owner === null && h.lanes.some(([a, b2]) => (a === q.id && b2 === h.players[1].home) || (b2 === q.id && a === h.players[1].home)));
      X.owner = 0; X.garrison = [];
      const Y = h.planets.filter((q) => q.id !== X.id && q.owner === null).sort((a, b2) => dist(a) - dist(b2))[0];
      if (others) { Y.owner = 0; Y.garrison = []; } else { ann.owner = 1; ann.garrison = []; }
      setGov(h, 0, gov);
      h.citizens[X.id].p = { [nativeSpecies(X.id)]: 400, [playerSpecies(1)]: 55, [playerSpecies(0)]: 3, n999: 0.4 };
      h.citizens[Y.id].d = 1; // too small for them
      const id = T.registerDesign(h, 1, { ...makeDesign('frigate', 4), name: 'Raider' });
      T.addShips(h.planets[h.players[1].home], 1, id, 3);
      const x0 = { ...h.citizens[X.id].p }, y0 = { ...h.citizens[Y.id].p }, sum = popOf(h.citizens[X.id]) + popOf(h.citizens[Y.id]);
      const go = T.sendFleet(h, 1, h.players[1].home, X.id, { [id]: 3 });
      ok(go.ok, `the raid sets off (${go.error})`);
      h.popTick = 1e9; // no births in between
      runWorld(h, go.fleet.arrive + HOLD_MS * 2, () => { throw new Error('no battles'); });
      ok(X.owner === 1, 'the world falls');
      return { h, X, Y, x0, y0, sum, x: h.citizens[X.id].p, y: h.citizens[Y.id].p, text: h.log.map((l) => l.text).join('\n') };
    };
    const r = lose('commonwealth'), nk = nativeSpecies(r.X.id);
    ok(r.x[nk] === 360 && r.y[nk] === 40 && r.y[playerSpecies(1)] === 6 && r.y[playerSpecies(0)] === 1 && !r.y.n999, 'a tenth of every species flees to the nearest world, at least one of each');
    ok(Math.abs(popOf(r.h.citizens[r.X.id]) + popOf(r.h.citizens[r.Y.id]) - r.sum) < 1e-6, 'nobody appears or vanishes');
    ok(popOf(r.h.citizens[r.Y.id]) > housingOf(r.h.citizens[r.Y.id]), 'even past its housing');
    ok(T.speciesCount(r.h, r.Y.id) === 4 && new RegExp(`47 citizens \\(3 species\\) fled to ${r.Y.name}`).test(r.text), 'one species there became four, and the log says so');
    for (const g of ['purist', 'liberation']) { const q = lose(g); ok(JSON.stringify(q.x) === JSON.stringify(q.x0) && JSON.stringify(q.y) === JSON.stringify(q.y0), `${g}: nobody flees`); }
    const last = lose('commonwealth', false);
    ok(JSON.stringify(last.x) === JSON.stringify(last.x0) && !/safe haven/.test(last.text), 'no world left to flee to: they stay');
  }

  // Purist Regime: royalties from its own species double, wherever they live; others' unchanged.
  const p = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 52 });
  const ph = p.players[0].home, bh = p.players[1].home;
  p.citizens[bh].p[playerSpecies(0)] = 100; p.citizens[ph].p[playerSpecies(1)] = 60;
  const ra = citizenRates(p).get(0), rb = citizenRates(p).get(1);
  setGov(p, 0, 'purist');
  const ra2 = citizenRates(p).get(0), rb2 = citizenRates(p).get(1);
  const own = popOf({ p: { a: p.citizens[ph].p[playerSpecies(0)] } }) + 100;
  ok(Math.abs(ra2 - ra - own * E.CITIZEN_ROYALTY) < 1e-6 && rb2 === rb, `Purist: Ann's royalties double (+${Math.round(own)} cr/h from ${Math.round(own)} of her species, Bo's 100 on his home world included); Bo's unchanged`);

  // Liberation Front: its species is born twice as fast, on any world, never past the housing.
  const L = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 53 });
  const lh = L.players[0].home, mh = L.players[1].home;
  const CA = L.citizens[lh], CB = L.citizens[mh];
  CA.d += 10; CB.d += 10;
  CB.p[playerSpecies(0)] = 500; // Ann's species on Bo's home world: 500 of 2,500
  const copy = JSON.parse(JSON.stringify(L));
  setGov(L, 0, 'liberation');
  const ea = housingOf(CA) - popOf(CA), pa = popOf(CA), annB = CB.p[playerSpecies(0)], boB = CB.p[playerSpecies(1)];
  runWorld(L, L.clock + H, () => { throw new Error('no battles'); });
  const ga = (popOf(CA) - pa) / ea;
  ok(Math.abs(ga - 0.02) < 0.0006, `Liberation: Ann's home fills ${(ga * 100).toFixed(2)}% of its empty housing an hour (others 1%)`);
  runWorld(copy, copy.clock + H, () => { throw new Error('no battles'); });
  const dAnn = CB.p[playerSpecies(0)] - annB, dAnnOld = copy.citizens[mh].p[playerSpecies(0)] - annB;
  const dBo = CB.p[playerSpecies(1)] - boB, dBoOld = copy.citizens[mh].p[playerSpecies(1)] - boB;
  ok(Math.abs(dAnn / dAnnOld - 2) < 0.03 && Math.abs(dBo / dBoOld - 1) < 0.01, `on Bo's world her species grows ${(dAnn / dAnnOld).toFixed(2)}× as fast, his ${(dBo / dBoOld).toFixed(2)}×`);
  // Never past the housing: a nearly full Liberation world.
  CA.p[playerSpecies(0)] = housingOf(CA) - 0.5; CA.v = 5;
  runWorld(L, L.clock + 3 * H, () => { throw new Error('no battles'); });
  ok(popOf(CA) <= housingOf(CA) + 1e-6, 'never past the housing');
  // Vats: 20 an hour instead of 10.
  CA.d += 50; const v0 = CA.p[playerSpecies(0)], room = housingOf(CA) - popOf(CA);
  CA.v = 2;
  const L2 = JSON.parse(JSON.stringify(L));
  L2.gov = {};
  runWorld(L, L.clock + 0.1 * H, () => { throw new Error('no battles'); });
  runWorld(L2, L2.clock + 0.1 * H, () => { throw new Error('no battles'); });
  const vNew = L.citizens[lh].p[playerSpecies(0)] - v0, vOld = L2.citizens[lh].p[playerSpecies(0)] - v0;
  ok(room > 50 && Math.abs(vNew / vOld - 2) < 0.02, `cloning vats make ${(vNew / vOld).toFixed(2)}× as many`);
  // Merchants' cloning vats: twice the clones.
  const n1 = L.lanes.find(([a, b2]) => a === lh || b2 === lh), nb = n1[0] === lh ? n1[1] : n1[0];
  L.planets[nb].owner = 0;
  const q = T.quoteTrip(L, 0, lh, [lh, nb], { holds: 0, vats: 3, ships: 1, speed: 10 });
  L.gov = {};
  const q0 = T.quoteTrip(L, 0, lh, [lh, nb], { holds: 0, vats: 3, ships: 1, speed: 10 });
  ok(q.ok && q.clones === 2 * q0.clones && q0.clones === 3 * E.CLONES_PER_VAT, `merchants' vats: ${q.clones} clones a stop instead of ${q0.clones}`);
  // A jump and small steps agree with a Liberation species in the mix.
  const J1 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 54 });
  J1.citizens[J1.players[1].home].p[playerSpecies(0)] = 300; J1.citizens[J1.players[1].home].d += 20;
  setGov(J1, 0, 'liberation'); setGov(J1, 1, 'purist');
  const J2 = JSON.parse(JSON.stringify(J1));
  runWorld(J1, J1.clock + 20 * H, () => { throw new Error('no battles'); });
  for (let k = 1; k <= 200; k++) runWorld(J2, J2.clock + 0.1 * H - (k % 3) * 1000, () => { throw new Error('no battles'); });
  runWorld(J2, J1.clock, () => { throw new Error('no battles'); });
  ok(JSON.stringify(J1.citizens) === JSON.stringify(J2.citizens) && Math.abs(J1.players[0].credits - J2.players[0].credits) < 1e-3 && Math.abs(J1.players[1].credits - J2.players[1].credits) < 1e-3, 'one 20-hour jump and 200 small steps give the same citizens and credits');
  console.log(`  governments v2: Commonwealth 3 species → +15%; Purist royalties ×${E.PURIST_ROYALTY_MULT}; Liberation growth ${(ga * 100).toFixed(2)}%, vats ×${(vNew / vOld).toFixed(2)}, merchant clones ×2`);
}

// ---- 3.0: government units (owner, 11 Dec 2026: "I want a government choice to be permanent and I'll give each of them an extra
// unit… Let's start with Commonwealth they get an angel"): only Commonwealth players can build the angel's summoning circle.
{
  const T = await import('../src/world/world.js');
  const RS = await import('../src/world/research.js');
  const { analyzeDesign } = await import('../src/shared/shipStats.js');
  let ang = null;
  for (let sd = 1; !ang && sd < 40; sd++) {
    const d = makeDesign('titan', sd);
    for (let y0 = 1; !ang && y0 + 21 <= d.h; y0++) for (let x0 = 1; !ang && x0 + 21 <= d.w; x0++) {
      const cells = d.cells.slice();
      let fine = true;
      for (let j = 0; j < 20 && fine; j++) for (let i = 0; i < 20; i++) { const c = (y0 + j) * d.w + x0 + i, t = cells[c]; if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; } cells[c] = BT.ANGEL; }
      if (fine && analyzeDesign({ ...d, cells }).ok) ang = { ...d, name: 'Seraph', cells };
    }
  }
  const w = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 61 });
  for (const pid of [0, 1]) { w.players[pid].credits = 1e8; for (const t of RS.TECHS) w.research.p[pid].done[t.key] = 0; }
  const ah = w.players[0].home, bh = w.players[1].home;
  ok(RS.lockedBlocks(w, 0).has(BT.ANGEL) && RS.lockName(BT.ANGEL) === 'gov:Commonwealth', 'no government yet: the summoning circle is greyed out');
  ok(!T.buildShipyard(w, 0, ah, ang).ok && /Commonwealth only/.test(T.buildShipyard(w, 0, ah, ang).error), 'and a ship with one can\'t be built');
  ok(T.chooseGovernment(w, 0, 'commonwealth').ok && T.chooseGovernment(w, 1, 'purist').ok, 'Ann the Commonwealth, Bo the Purist Regime');
  ok(!RS.lockedBlocks(w, 0).has(BT.ANGEL) && RS.lockedBlocks(w, 1).has(BT.ANGEL), 'open to Ann, not to Bo');
  { // the Summoner honour: every Dimension horror taken into a battle counts
    const sw = JSON.parse(JSON.stringify(w)), id = T.registerDesign(sw, 0, ang), H = sw.planets[ah], M = sw.planets.find((p) => p.owner === null && p.garrison.length);
    T.addShips(H, 0, id, 2);
    const go = T.sendFleet(sw, 0, ah, M.id, { [id]: 2 });
    ok(go.ok, `two summoning ships set off (${go.error})`);
    runWorld(sw, go.fleet.arrive + HOLD_MS * 2, resolve);
    const each = ang.cells.filter((c) => c === BT.ANGEL).length / 400;
    ok(each >= 1 && sw.stats.p[0].summons >= 2 * each && sw.stats.p[0].summons % (2 * each) === 0, `horrors summoned are counted (${sw.stats.p[0].summons}, ${each} a ship)`);
  }
  ok(T.buildShipyard(w, 0, ah, ang).ok, 'Ann builds a shipyard of angel titans');
  ok(!T.buildShipyard(w, 1, bh, { ...ang, name: 'Bo seraph' }).ok, 'Bo can\'t');
  ok(!T.buildDefense(w, 1, bh, { ...ang, cells: ang.cells.map((c) => (c === BT.THRUSTER || c === BT.MEGA ? BT.ARMOR : c)), name: 'Bo shrine' }, 1).ok, 'nor as a defence');
  const drg = { ...ang, name: 'Wyrm', cells: ang.cells.map((c) => (c === BT.ANGEL ? BT.DRAGON : c)) };
  ok(!T.buildShipyard(w, 0, ah, drg).ok && /Liberation Front only/.test(T.buildShipyard(w, 0, ah, drg).error) && RS.lockedBlocks(w, 0).has(BT.DRAGON) && RS.lockName(BT.DRAGON) === 'gov:Liberation Front', 'the dragon\'s gate is the Liberation Front\'s: not Ann\'s');
  const w2 = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 63 });
  for (const pid of [0, 1]) { w2.players[pid].credits = 1e8; for (const t of RS.TECHS) w2.research.p[pid].done[t.key] = 0; }
  ok(T.chooseGovernment(w2, 1, 'liberation').ok && T.buildShipyard(w2, 1, w2.players[1].home, drg).ok && !RS.lockedBlocks(w2, 1).has(BT.DRAGON), 'Bo with the Liberation Front builds dragon titans');
  const wch = { ...ang, name: 'Hexer', cells: ang.cells.map((c) => (c === BT.ANGEL ? BT.WITCH : c)) };
  ok(!T.buildShipyard(w2, 1, w2.players[1].home, wch).ok && RS.lockName(BT.WITCH) === 'gov:Purist Regime', "the witch's mirror is the Purist Regime's: not Bo's");
  ok(T.chooseGovernment(w2, 0, 'purist').ok && T.buildShipyard(w2, 0, w2.players[0].home, wch).ok && RS.lockedBlocks(w2, 0).has(BT.DRAGON), 'Ann with the Purist Regime builds witch titans, not dragons');
  const old = createWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 62 }); delete old.research;
  ok(!RS.lockedBlocks(old, 0).has(BT.ANGEL), 'a galaxy with no research (older saves) leaves it open, like everything else');
}

// ---- 12 Dec 2026: the Economy screen. Every credit in and out by kind (owner: "how much a player has made from every form of
// income and how much they have spent of different types of things"): start + money in − money out = credits now.
{
  const W = await import('../src/world/world.js');
  const S = await import('../src/world/stats.js');
  const RS = await import('../src/world/research.js');
  const w = createResearchWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Bot', bot: true }], seed: 81 });
  ok(w.money && w.money.since === 0 && w.players.every((pl) => S.moneyOf(w, pl.id).start === STARTING_CREDITS), 'a new galaxy counts money from the start, from the starting credits');
  for (const pl of w.players) for (const t of RS.TECHS) w.research.p[pl.id].done[t.key] = 0;
  w.players[0].credits = 1e6; S.moneyOf(w, 0).start = 1e6; // a richer Ann, as if she'd started so
  const off = (pid) => { const r = S.moneyReport(w, pid); return Math.abs(r.start + r.earned - r.spent - r.credits); };
  const ah = w.players[0].home, bh = w.players[1].home;
  const fr = { ...makeDesign('frigate', 7), name: 'Ann frigate' }, de = { ...makeDesign('destroyer', 7), name: 'Ann destroyer' };
  const fort = { ...fr, name: 'Ann fort', cells: fr.cells.map((c) => (c === BT.THRUSTER || c === BT.MEGA ? BT.ARMOR : c)) };
  const yd = W.buildShipyard(w, 0, ah, fr, 2);
  ok(yd.ok && W.editShipyard(w, 0, ah, w.planets[ah].yards[0].id, de).ok, 'Ann builds two shipyards and changes one');
  ok(W.buildDefense(w, 0, ah, fort, 3).ok && W.buyBuildings(w, 0, ah, 'dome', 4).ok && W.buyBuildings(w, 0, ah, 'vat', 1).ok, 'defences, biosphere domes and a cloning vat');
  ok(W.giveCredits(w, 0, 1, 1234).ok, 'a gift to Bo');
  ok(W.hirePirates(w, 0, w.planets[ah].yards[1].design, 2).ok, 'and two pirates');
  const Wd = 13, Hd = 12, cells = new Uint8Array(Wd * Hd);
  for (let y = 0; y < 10; y++) for (let x = 1; x < 11; x++) cells[y * Wd + x] = BT.CARGO;
  for (let x = 0; x < Wd; x++) { cells[10 * Wd + x] = BT.FRAME; cells[11 * Wd + x] = BT.FRAME; }
  for (let y = 0; y < 10; y++) { cells[y * Wd] = BT.THRUSTER; cells[y * Wd + 11] = BT.FRAME; cells[y * Wd + 12] = BT.FRAME; }
  cells[10 * Wd + 12] = BT.HUB;
  const hauler = { name: 'Hauler', cls: 'cruiser', w: Wd, h: Hd, cells, hub: 10 * Wd + 12, stance: 'line' };
  const n1 = [...W.worldLanes(w).get(ah)][0];
  w.planets[n1].owner = 0;
  ok(W.buildMerchantYard(w, 0, ah, hauler).ok && W.setRoute(w, 0, ah, [ah, n1]).ok, 'a merchant shipyard on a route');
  const R0 = S.moneyReport(w, 0), o0 = Object.fromEntries(R0.out);
  ok(['yards', 'yardEdits', 'defences', 'domes', 'vats', 'pirates', 'giftsOut', 'merchant'].every((k) => o0[k] > 0), `every kind of spending counted (${R0.out.map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')})`);
  ok(Math.abs(o0.domes - 4 * DOME_PRICE) < 1e-6 && Math.abs(o0.vats - VAT_PRICE) < 1e-6 && o0.giftsOut === 1234 && Object.fromEntries(S.moneyReport(w, 1).in).giftsIn === 1234, 'at their real prices; Bo counts the gift as money in');
  ok(w.players.every((pl) => off(pl.id) < 1e-6), 'start + in − out = credits now');
  // Two days: tax, royalties, trade, and the bot's battles (stand-in: the bigger side wins).
  W.runWorld(w, 48 * HOUR_MS, (B) => {
    const val = {};
    for (const gr of B.groups) val[gr.team] = (val[gr.team] || 0) + gr.n * W.worthOf(w, gr.design);
    const ts = Object.keys(val).map(Number).sort((a, b) => val[b] - val[a]), top = ts[0];
    return { attackerWon: false, routed: [], seconds: 60, groups: B.groups.map((gr) => ({ ...gr, survived: gr.team === top ? gr.n : 0 })) };
  });
  const R = S.moneyReport(w, 0), i0 = Object.fromEntries(R.in);
  ok(i0.tax > 0 && i0.royalty > 0 && i0.trade > 0, `two days later Ann has tax, royalties and trade (${R.in.filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')})`);
  const worst = Math.max(...w.players.map((pl) => off(pl.id) / Math.max(1, S.moneyReport(w, pl.id).earned)));
  ok(worst < 1e-9, `and still start + in − out = credits now, for everyone (bot included: ${S.moneyReport(w, 2).in.filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')})`);
  const steady = (pid) => ['tax', 'royalty', 'trade', 'tolls'].reduce((a, k) => a + (S.moneyOf(w, pid).in[k] || 0), 0);
  ok(w.players.every((pl) => Math.abs(steady(pl.id) - w.stats.p[pl.id].earned) <= 1e-9 * w.stats.p[pl.id].earned + 1e-6), 'tax, royalties, trade and tolls add up to the end screen\'s income earned');
  console.log(`  economy: Ann in ${R.in.filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}; bot in ${S.moneyReport(w, 2).in.filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}, out ${S.moneyReport(w, 2).out.filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}`);
  const { economyHTML } = await import('../src/galaxy/economy.js');
  const html = economyHTML(w, 0, { rate: { tax: 10, royalty: 5 }, gameStart: 0, show: ['loot'] });
  ok(/Money in/.test(html) && /Tax from your worlds/.test(html) && /Biosphere domes/.test(html) && /Gifts to other players/.test(html) && /Nothing yet from pirate loot/.test(html) && /You started with 1,000,000 cr/.test(html), 'the Economy screen lists every kind with money in it, and what has none yet');
  const old = createWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 82 });
  delete old.money; old.clock = 5 * HOUR_MS; old.players[0].credits = 777;
  W.upgradeWorld(old);
  ok(old.money.since === 5 * HOUR_MS && S.moneyOf(old, 0).start === 777, 'an older save counts from when it\'s loaded, from the credits it has then');
}

// ---- 3.0: species traits (owner, 12 Dec 2026: "when the game starts after choosing their name and planet a player should choose
// their species name and bonus, so far i think the choices warlords(+10% bounty income, so they make 100,000 from bounty they get
// 10,000 extra) or peaceful 10% tax and royalty income(if a player makes 1000cr/h with +100% royalties from the purist government
// included they now make 1100)").
{
  const T = await import('../src/world/world.js');
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }, { name: 'Cy' }], seed: 61 });
  ok(T.mayChooseTrait(w, 0) && T.traitOf(w, 0) === null, 'a new player has a trait to choose, and no bonus until then');
  ok(!T.chooseTrait(w, 0, 'nonsense').ok, 'no such trait refused');
  ok(T.chooseTrait(w, 0, 'warlords').ok && T.traitOf(w, 0) === 'warlords' && !T.mayChooseTrait(w, 0), 'Ann chooses Warlords');
  ok(!T.chooseTrait(w, 0, 'peaceful').ok && T.traitOf(w, 0) === 'warlords', 'once chosen it is for good');
  ok(T.chooseTrait(w, 1, 'peaceful').ok, 'Bo chooses Peaceful');
  // Warlords: the owner's example, 100,000 of bounty → 110,000. (Ann at war with Bo and Cy, all holding one world: the even rate.)
  const K = (rows) => new Map(rows.map(([k, vs]) => [k, new Map(vs)]));
  const kb = T.payKillBounties(w, [{ id: 0 }, { id: 1 }, { id: 2 }], K([[0, [[1, 100000 / BOUNTY_EVEN]]], [2, [[1, 100000 / BOUNTY_EVEN]]]]));
  ok(kb[0] === 110000 && kb[2] === 100000, `Warlords get 10% more bounty (${kb[0]} vs ${kb[2]})`);
  // Peaceful: Bo makes 1,000 cr/h with Purist royalties included → 1,100. Cy (no trait) for comparison.
  w.gov ??= {}; w.gov[1] = { cur: 'purist', next: null, at: 0 };
  const C = w.citizens, rate = () => citizenRates(w);
  for (const P of w.planets) if (C[P.id]) C[P.id].p = {};
  const bh = w.players[1].home, ch = w.players[2].home;
  C[bh].p[playerSpecies(1)] = 1000 / 3; // tax 1 + Purist royalty 2 = 3 cr/h each: 1,000 cr/h before the trait
  C[ch].p[playerSpecies(2)] = 1000 / 2;
  ok(Math.abs(rate().get(1) - 1100) < 1e-6 && Math.abs(rate().get(2) - 1000) < 1e-6, `Peaceful: 1,000 cr/h (Purist royalties included) becomes 1,100 (${rate().get(1).toFixed(3)}; Cy ${rate().get(2).toFixed(3)})`);
  // A save from before traits: everyone gets the choice, nobody a bonus; bots never choose.
  const old = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 62 });
  old.players[1].bot = true;
  T.upgradeWorld(old);
  ok(T.mayChooseTrait(old, 0) && !T.mayChooseTrait(old, 1) && T.traitIncomeMult(old, 0) === 1 && T.traitBountyMult(old, 0) === 1, 'older games: people choose when they next play, bots never, no bonus meanwhile');
  const pre = noCitizens(createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 63 }));
  ok(!T.mayChooseTrait(pre, 0) && !T.chooseTrait(pre, 0, 'warlords').ok, 'no species (a 2.0 save): nothing to choose');
  const saved = JSON.parse(JSON.stringify(w));
  ok(T.traitOf(saved, 0) === 'warlords' && T.traitOf(saved, 1) === 'peaceful', 'traits survive save/load');
}

// ---- fleet credits shown to players include the admiral's own ship (owner, 16 Dec 2026)
{
  const T = await import('../src/world/world.js'), { standings } = await import('../src/world/stats.js');
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Bo' }], seed: 64 });
  const home = w.planets.find((p) => p.owner === 0), to = w.planets.find((p) => p.owner === null && p.garrison.some((g) => g.n > 0));
  const did = registerDesign(w, 0, makeFlagship(1));
  w.admirals = { 900: { id: 900, owner: 0, planet: home.id, name: 'T', total: 0, level: 1, ship: did, at: null, fleet: 901, order: { kind: 'none' }, active: true } };
  const hull = to.garrison[0].design, f = { id: 901, adm: 900, owner: 0, ships: { [hull]: 3 } };
  w.fleets = [f];
  const s = { id: 902, planet: to.id, leader: 0, fleets: [901], startsAt: w.clock + 1 }; w.sieges = [s];
  const plain = 3 * worthOf(w, hull), flag = worthOf(w, did);
  ok(flag > 9000 && T.fleetWorth(w, f) === plain + flag && T.fleetCount(w, f) === 4, `3 ships and the admiral's: 4 ships, ${T.fleetWorth(w, f)} cr`);
  ok(T.siegeParties(w, s).find((q) => q.owner === 0).ships === 4, 'the battle box counts the attacking admiral\'s ship');
  const row = standings(w).find((r) => r.id === 0);
  ok(row.ships === 4 && row.fleetValue === Math.round(plain + flag), 'so does Force value');
  ok(T.fleetWorth(w, { ships: { [hull]: 3 } }) === plain, 'a fleet without an admiral: just its ships');
}

// ---- 18 Dec 2026 (owner: "admirals not going the way they should… going back and forth doing nothing or waiting for no reason"):
// whole galaxies with every order button in use (tools/admiral-audit.mjs), every admiral followed hop by hop.
{
  const { audit } = await import('./admiral-audit.mjs');
  const W3 = await import('../src/world/world.js');
  const o = { players: 6, worlds: 15, days: 6, yards: 3, login: 24, orders: 'all' };
  const run = () => { const t = { triple: 0, back: 0, passed: 0, stuck: 0, muster: 0 }; for (const seed of [3, 4, 5]) { const r = audit(seed, o); t.triple += r.triple; t.back += r.backForth.length; t.passed += r.passed.filter((x) => x.how === 'besieged').length; t.stuck += r.stuck.length; t.muster += r.spells.filter((x) => x.why === 'muster' && x.hours >= 12 && !x.home && x.waiting >= 0.3).length; /* (away from home, with ships built there the whole time: 21 Dec 2026, a 20 h build-up AT home counted before) */ } return t; };
  const on = run();
  W3.PLAN_OPTIONS.noTurn = false;
  const off = run();
  W3.PLAN_OPTIONS.noTurn = true;
  ok(on.passed === 0 && on.stuck === 0, 'no fleet flies on through its own world under siege; no admiral with somewhere to go stays put');
  ok(on.triple * 4 <= off.triple && on.back * 2 <= off.back, `no turning straight back: X → Y → X ${on.back} times (${off.back} without the rule), X → Y → X → Y ${on.triple} (${off.triple})`);
  ok(on.muster === 0, 'ordered to fight a player and too weak, no admiral waits half a day away from the ships built at home');
  console.log(`  admiral audit: back and forth ${on.back} (was ${off.back}), three in a row ${on.triple} (was ${off.triple})`);
  // The admirals' journal for the balance data: told of every move in the world it was asked to watch, and of no other world's.
  const { playGame } = await import('./sim-war.mjs');
  const recs = [], seen = new Set();
  let states = null, copyRecs = 0;
  playGame(3, { ...o, days: 4, pre: (w) => { if (!seen.size) { W3.traceAdmirals(w, (r) => recs.push(r)); const c = structuredClone(w); c.clock += 1; W3.dispatchAll(c); copyRecs = recs.length; } seen.add(w); if (w.clock > 3 * 24 * HOUR_MS && !states) states = W3.admiralStates(w); } });
  const go = recs.filter((r) => r.what === 'go');
  ok(seen.size === 1 && copyRecs === 0 && go.length > 50 && go.every((r) => r.kind === 'admiral' && r.a && Number.isInteger(r.from) && Number.isInteger(r.hop) && r.n >= 0 && r.val > 0), `the journal has every admiral's set-off (${go.length}); a copy of the world writes nothing`);
  ok(go.some((r) => Array.isArray(r.odds) && r.odds.length === 3 && r.odds[0] > 0) && go.some((r) => r.why === 'gather') && go.some((r) => r.order), 'with why, the odds he counted on and his player\'s order');
  ok(recs.some((r) => r.what === 'home') && recs.some((r) => r.what === 'order' && r.order) && JSON.stringify(recs).length / recs.length < 220, `and being sent home and orders given (${recs.length} lines, ${Math.round(JSON.stringify(recs).length / recs.length)} bytes each)`);
  ok(Array.isArray(states) && states.every((x) => x.a && Number.isInteger(x.at) && typeof x.why === 'string' && x.n > 0), `each hour: who is parked with ships, and why (${states?.length} then)`);
  // 19 Dec 2026: what every admiral is doing about its order (admiralReport): always an answer, with a reason the page has a sentence for.
  const REASONS = { yes: ['on-way', 'battle', 'through', 'coming-home', 'to-post', 'at-post', 'in-reach'], preparing: ['gather', 'build-up', 'warning', 'late', 'no-ships'], cant: ['siege-first', 'in-flight', 'won-elsewhere', 'beaten', 'alone', 'unwelcome', 'pinned', 'nothing'], no: ['shipyards', 'too-strong', 'enemy-coming', 'guard', 'intercept', 'other'] };
  const tally = {}; let reports = 0, wrong = 0, lastH = -1, early = 0, muster = 0;
  const look = (w) => {
    const h = Math.floor(w.clock / HOUR_MS); if (h === lastH) return; lastH = h;
    for (const A of Object.values(w.admirals)) {
      if (!A.active) continue;
      const r = W3.admiralReport(w, A); reports++;
      if (!r || (r.follows === 'free') !== (r.order.kind === 'none') || (r.follows !== 'free' && !REASONS[r.follows]?.includes(r.reason)) || !Number.isInteger(r.at)) { wrong++; continue; }
      if (r.follows !== 'free') tally[`${r.order.kind} ${r.follows} ${r.reason}`] = (tally[`${r.order.kind} ${r.follows} ${r.reason}`] || 0) + 1;
      if (r.reason === 'in-flight' && A.orderAt > w.fleets.find((f) => f.id === A.fleet)?.depart) early++;
      if (r.reason === 'build-up' && W3.admiralWaits(w, A) === 'muster') muster++;
    }
  };
  playGame(4, { ...o, players: 8, days: 6, pre: look, hook: look });
  const has = (k) => tally[k] > 0, other = Object.entries(tally).filter(([k]) => k.endsWith(' other')).reduce((a, [, n]) => a + n, 0);
  ok(reports > 2000 && wrong === 0, `every admiral has a report every hour, with a reason of its kind (${reports} reports)`);
  ok(has('attack yes on-way') && has('attack preparing gather') && has('attack no too-strong') && has('player preparing build-up') && has('home cant siege-first') && has('home yes coming-home') && has('defend yes in-reach') && has('attack cant beaten') && has('attack no shipyards'), 'following, getting ready, held and not following all turn up, each for its own reason');
  // Owner, 19 Dec 2026: "not following orders" is the admiral choosing something else; in a siege (or in flight, or beaten) it has no choice.
  ok(!Object.keys(tally).some((k) => / no (siege-first|in-flight|beaten|alone|unwelcome|pinned|nothing)$/.test(k)) && !Object.keys(tally).some((k) => k.startsWith('home no ')), `"not following orders" is only ever his own choice: never for a siege, a flight already begun or a lost battle, and never under Come home (${Object.keys(tally).filter((k) => k.includes(' no ')).join(', ')})`);
  ok(early > 0 && muster > 0 && other * 100 < reports, `an order given in flight starts at the next stop (${early}); building up is following the order (${muster}); hardly ever no better reason than "something else first" (${other})`);
  const page = (await import('node:fs')).readFileSync(new URL('../src/galaxy/app.js', import.meta.url), 'utf8');
  const table = page.slice(page.indexOf('function admiralStatus('), page.indexOf('const admiralStatusRow'));
  const missing = Object.values(REASONS).flat().filter((c) => !new RegExp(`(^|[\\s{,])'?${c}'?: `, 'm').test(table));
  ok(table.length > 500 && missing.length === 0, `the page has a sentence for every reason${missing.length ? ` (missing: ${missing})` : ''}`);
  ok(!/even (fight|battle|match)|fair fight|evenly matched/i.test(table), 'and none of them says admirals look for even fights');
}

// ---- Auto build (owner, 22 Dec 2026: "auto build anything when the player has enough money merchant shipyard, shipyards,
// defences, vats and for domes … build when a planet gets full or … how much spare space they want each planet to have").
// He chose: domes first, everything else takes turns (credits saved for whoever's turn it is), targets, one setting for all
// worlds with a per-world change.
{
  const AB = await import('../src/world/autoBuild.js');
  const w = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Ben' }], seed: 5 });
  const H = w.planets.find((P) => P.owner === 0), C = w.citizens[H.id], pl = w.players[0];
  const ship = makeDesign('frigate', 3), fort = { ...ship, name: 'Fort', cells: ship.cells.map((t) => (t === BT.THRUSTER ? BT.ARMOR : t)) };
  const yardCr = shipyardPrice(ship), fortCr = defensePrice(fort);
  const run = (h) => runWorld(w, w.clock + h * HOUR_MS, () => { throw new Error('no battles here'); });
  const check = () => { w.autobNext = w.clock; run(0.001); }; // a check right now (a few seconds of income, a credit or two)
  const forts = () => H.garrison.reduce((s, g) => s + (w.designs[g.design].fixed ? g.n : 0), 0);
  ok(AB.autoBuildDue(w) === Infinity && dueEvent(w, w.clock + 99 * HOUR_MS)?.kind !== 'autob', 'nobody uses auto build: no checks at all');
  ok(!AB.addAutoRule(w, 0, w.planets.find((P) => P.owner !== 0).id, 'yard', ship, 1).ok && !AB.addAutoRule(w, 0, H.id, 'def', ship, 1).ok && !AB.addAutoRule(w, 0, H.id, 'yard', ship, 'lots').ok, 'only on your own worlds, defences without thrusters, a target is a number');
  // Take turns: a shipyard and a defence, one each, the credits saved for whoever's turn it is.
  pl.credits = yardCr + fortCr * 3 + 500;
  ok(AB.setAutoBuild(w, 0, { keep: 500 }).ok && AB.addAutoRule(w, 0, H.id, 'yard', ship, 2).ok && AB.addAutoRule(w, 0, H.id, 'def', fort, null).ok, 'a shipyard auto-build (target 2) and a defence one (no limit)');
  ok(AB.autoBuildDue(w) === w.clock, 'a change is checked at once');
  let plan = AB.autoPlan(w, 0);
  ok(plan.rules.length === 2 && plan.rules[0].n === 1 && plan.rules[1].n === 1 && plan.next?.key === AB.autoOf(w, 0).rules[0].id && plan.next.price === yardCr, 'each buys one, then the credits are saved for the shipyard whose turn it is (the cheap defence does not jump the queue)');
  check();
  ok(H.yards.length === 1 && forts() === 1 && Math.abs(pl.credits - (fortCr * 2 + 500)) < 5, `one shipyard and one defence bought, ${Math.round(pl.credits)} cr left`);
  ok(w.log.filter((e) => /auto build/.test(e.text)).length === 1 && /Ann's auto build: a .* shipyard at .*, a Fort defence at /.test(w.log.at(-1).text), `one line in the log for the check: ${w.log.at(-1).text}`);
  { // 25 Dec 2026: no more 100 a check: the credits are the limit (and orders this big don't overflow the stack)
    const big = JSON.parse(JSON.stringify(w)), B = big.players[0], H2 = big.planets[H.id]; big.autob[0].rules = []; B.credits = yardCr * 150000;
    AB.addAutoRule(big, 0, H.id, 'yard', ship, null); big.autob[0].keep = 0; const had = H2.yards.reduce((a, y) => a + (y.n || 1), 0);
    AB.runAutoBuild(big);
    const got = H2.yards.reduce((a, y) => a + (y.n || 1), 0) - had;
    ok(got === 150000 && B.credits < yardCr && H2.yards.length === 1, `150,000 shipyards in one auto build check (${got}), kept as one stack`);
  }
  pl.credits = 500 + yardCr - 10; check();
  ok(H.yards.length === 1 && forts() === 1, 'ten credits short of the shipyard above the amount kept back: nothing is bought, not even the cheap defence');
  pl.credits = 500 + yardCr + fortCr * 4; check();
  ok(H.yards[0].n === 2 && forts() === 5, 'the shipyard reaches its target of 2 and is passed over: the defences take every turn');
  // A target is kept: defences destroyed are built again.
  const R = AB.autoOf(w, 0).rules;
  ok(AB.setAutoRule(w, 0, R[1].id, { max: 5 }).ok, 'the defence target set to 5');
  pl.credits = 1e6; check();
  ok(forts() === 5 && H.yards[0].n === 2 && AB.autoPlan(w, 0).info[R[1].id].done, 'at their targets nothing more is bought, however rich');
  H.garrison.find((g) => w.designs[g.design].fixed).n -= 3; check();
  ok(forts() === 5, 'three defences lost are built again');
  ok(AB.removeAutoRule(w, 0, R[1].id).ok && AB.removeAutoRule(w, 0, R[0].id).ok && AB.autoBuildDue(w) === Infinity, 'stopping the last auto-build stops the checks');
  { // On all worlds (28 Dec 2026): so many of a design on every world held, the emptiest first, new worlds too; a world's own auto-build wins
    const x = JSON.parse(JSON.stringify(w)), X = x.players[0], free = x.planets.filter((P) => P.owner === null).slice(0, 4), cnt = (P) => P.yards.reduce((a, y) => a + (y.n || 1), 0);
    const chk = () => { x.autobNext = x.clock; AB.runAutoBuild(x); };
    for (const P of x.planets) if (P.owner === 0) P.yards = [];
    for (const P of free.slice(0, 3)) { P.owner = 0; P.garrison = []; P.yards = []; }
    x.autob[0].keep = 0; X.credits = yardCr * 2.5;
    const r = AB.addAutoRule(x, 0, null, 'yard', ship, 2), all4 = [x.planets[H.id], ...free.slice(0, 3)];
    ok(r.ok && r.rule.planet === null && AB.addAutoRule(x, 0, null, 'yard', ship, 2).changed, 'an auto-build on all worlds, once a design');
    chk();
    ok(all4.reduce((a, P) => a + cnt(P), 0) === 2 && all4.every((P) => cnt(P) <= 1) && AB.autoPlan(x, 0).next?.price === yardCr, 'credits for two: one each on two worlds, then saving for a third');
    X.credits = 1e9; chk();
    ok(all4.every((P) => cnt(P) === 2) && AB.autoPlan(x, 0).info[r.rule.id].done && /6 .* shipyards across 4 worlds/.test(x.log.at(-1).text), `every world has two: ${x.log.at(-1).text}`);
    free[3].owner = 0; free[3].garrison = []; free[3].yards = []; chk();
    ok(cnt(free[3]) === 2, 'a world taken later gets its two');
    ok(AB.addAutoRule(x, 0, free[0].id, 'yard', ship, 5).ok && AB.setAutoRule(x, 0, r.rule.id, { max: 3 }).ok, 'one world with its own target of 5, the rest now 3'); chk();
    ok(cnt(free[0]) === 5 && [x.planets[H.id], free[1], free[2], free[3]].every((P) => cnt(P) === 3), 'each world has what it should');
    free[1].owner = 1; free[1].yards = []; chk();
    ok(!free[1].yards.length, 'nothing is built on a world lost');
    ok(AB.addAutoRule(x, 0, null, 'def', fort, 1).ok, 'defences too'); chk();
    ok([x.planets[H.id], free[0], free[2], free[3]].every((P) => P.garrison.some((g) => x.designs[g.design].fixed)), 'a defence on every world');
    AB.setAutoRule(x, 0, r.rule.id, { max: null }); X.credits = yardCr * 200000; const t0 = Date.now(); AB.autoPlan(x, 0);
    ok(Date.now() - t0 < 1500, `no limit and very rich: still quick (${Date.now() - t0} ms)`);
  }
  // Domes: keep spare places empty; "when full" (0) only once nothing is left.
  const room = () => housingOf(C) - popOf(C);
  pl.credits = 1e6;
  const r0 = room(), d0 = C.d, want = Math.ceil((800 - r0) / DOME_CAPACITY);
  ok(AB.setAutoBuild(w, 0, { keep: 0, dome: { on: true, spare: 800 } }).ok, 'domes on for all worlds: keep 800 places empty');
  check();
  ok(C.d === d0 + want && room() >= 800 && room() < 800 + DOME_CAPACITY, `${want} domes bring ${H.name} from ${Math.round(r0)} to ${Math.round(room())} empty places`);
  ok(w.log.filter((e) => /auto build/.test(e.text)).length === 3, 'domes are not news for the log (as when built by hand)');
  ok(AB.setAutoWorld(w, 0, H.id, { dome: { on: true, spare: 0 } }).ok && AB.autoDomeAt(AB.autoOf(w, 0), H.id).spare === 0, 'this world gets its own setting: only when full');
  run(1);
  const d1 = C.d;
  for (const k of Object.keys(C.p)) C.p[k] = 0;
  C.p[playerSpecies(0)] = housingOf(C); // full
  check();
  ok(C.d === d1 + 1, 'a full world gets one dome');
  ok(AB.setAutoWorld(w, 0, H.id, { dome: null }).ok && !AB.autoOf(w, 0).w[H.id], 'and follows the all-worlds setting again');
  // Vats: up to a target a world, to the world with the fewest, never without empty housing; domes come first.
  ok(AB.setAutoBuild(w, 0, { dome: { on: false, spare: 0 }, vat: { on: true, max: 3 } }).ok, 'vats on: up to 3 a world');
  pl.credits = VAT_PRICE * 2 + 10; pl.freeVats = 1; check();
  ok(C.v === 3 && !pl.freeVats && pl.credits < 100, 'three vats: the one robbed from merchants is free, two paid for');
  pl.credits = 1e6; run(0.5);
  ok(C.v === 3, 'at the target no more vats');
  ok(AB.setAutoBuild(w, 0, { vat: { on: true, max: null } }).ok, 'no limit');
  for (const k of Object.keys(C.p)) C.p[k] = 0;
  C.p[playerSpecies(0)] = housingOf(C);
  plan = AB.autoPlan(w, 0);
  ok(!plan.vats.length && /No empty housing/.test(plan.vatWhy), 'no vats for a full world');
  ok(AB.setAutoBuild(w, 0, { dome: { on: true, spare: 1000 }, vat: { on: true, max: 4 } }).ok, 'domes and vats together');
  pl.credits = DOME_PRICE * 3; plan = AB.autoPlan(w, 0);
  ok(plan.domes[0]?.n === 3 && !plan.vats.length && plan.next?.key === 'dome', 'domes first: while a world is short of domes the credits are saved for them');
  // Ben is untouched, a lost world's settings do nothing, and old saves still load.
  ok(w.players[1].credits > 0 && !w.autob[1], 'the other player never set anything');
  H.owner = 1; pl.credits = 1e6; const dd = C.d; run(0.5);
  ok(C.d === dd && AB.autoPlan(w, 0).domes.length === 0, 'nothing is built on a world you lost');
  // Pirate fleets kept at strength (owner, 22 Dec 2026: "add replenish priate fleet to auto build"): the ships a fleet loses are
  // hired again, one a turn, the design furthest under its number first; never in the log (nobody is shown who hires pirates).
  {
    const WW = await import('../src/world/world.js');
    const w2 = createAutoWorld({ players: [{ name: 'Ann' }, { name: 'Ben' }], seed: 5 }), p2 = w2.players[0], H2 = w2.planets.find((P) => P.owner === 0);
    const check2 = () => { w2.autobNext = w2.clock; runWorld(w2, w2.clock + 3600, () => { throw new Error('no battles here'); }); };
    p2.credits = 1e7;
    const dA = WW.buildShipyard(w2, 0, H2.id, ship, 1).yard.design, dB = WW.buildShipyard(w2, 0, H2.id, { ...makeDesign('destroyer', 4), name: 'Big' }, 1).yard.design;
    const cA = WW.pirateCost(w2, dA), cB = WW.pirateCost(w2, dB);
    const F = WW.hirePirates(w2, 0, dA, 6).fleet;
    ok(WW.hirePirates(w2, 0, dB, 2, F.id).ok && WW.pirateFleetsOf(w2, 0).length === 1, 'a pirate fleet of 6 small and 2 big ships');
    ok(!AB.setAutoPirate(w2, 0, 'x0').ok && !AB.setAutoPirate(w2, 1, F.id).ok, 'only your own pirate fleets can be replenished');
    const pr = AB.setAutoPirate(w2, 0, F.id), R2 = pr.rule;
    ok(pr.ok && R2.ships[dA] === 6 && R2.ships[dB] === 2 && !AB.setAutoRule(w2, 0, R2.id, { max: 3 }).ok, 'replenishing on: kept at the ships it has now');
    const cr0 = p2.credits; check2();
    ok(Math.abs(p2.credits - cr0) < 5 && AB.autoPlan(w2, 0).info[R2.id].done, 'at full strength nothing is hired');
    F.ships = { [dA]: 2 }; // a battle: 4 small and both big ships lost
    p2.credits = cA + cB + 5; check2();
    ok(F.ships[dA] === 3 && F.ships[dB] === 1, `one ship a turn, the design furthest under its number first: ${F.ships[dA]} small, ${F.ships[dB]} big`);
    p2.credits = 1e7; check2();
    ok(F.ships[dA] === 6 && F.ships[dB] === 2 && WW.countShips(F.ships) === 8, 'back to full strength and no further');
    ok(!w2.log.some((e) => /pirate/i.test(e.text)) && /8|pirate ship/.test(w2.autob[0].last.text), 'hiring pirates is never in the log; the player\'s own window says what was hired');
    ok(WW.hirePirates(w2, 0, dA, 2, F.id).ok && R2.ships[dA] === 8, 'two more hired by hand: full strength is now 8 small');
    F.ships = {}; check2();
    ok(F.ships[dA] === 8 && F.ships[dB] === 2, 'a fleet wiped out is hired again whole');
    const F2 = WW.hirePirates(w2, 0, dA, 3).fleet;
    ok(AB.setAutoPirate(w2, 0, F2.id).ok && WW.mergePirates(w2, 0, F2.id, F.id).ok && w2.autob[0].rules.filter((r) => r.kind === 'pir').length === 1 && R2.ships[dA] === 11, 'merged into it: one auto-build left, full strength 11 small');
    F.ships = { [dA]: 4 };
    ok(AB.setAutoPirate(w2, 0, F.id).changed && R2.ships[dA] === 4 && R2.ships[dB] === undefined, 'set again: the fleet as it is now is the new full strength');
    F.ships = {};
    ok(!AB.setAutoPirate(w2, 0, F.id).ok && R2.ships[dA] === 4, 'an empty fleet has nothing to set it to');
    ok(AB.removeAutoRule(w2, 0, R2.id).ok && WW.disbandPirates(w2, 0, F.id).ok, 'stopped, and the empty fleet disbanded');
    const F3 = WW.hirePirates(w2, 0, dA, 1).fleet;
    AB.setAutoPirate(w2, 0, F3.id); F3.ships = {};
    ok(WW.disbandPirates(w2, 0, F3.id).ok && !w2.autob[0].rules.some((r) => r.kind === 'pir'), 'a disbanded fleet takes its auto-build with it');
  }
  const old = createAutoWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 6 });
  upgradeWorld(old);
  ok(old.autob === undefined && AB.autoOf(old, 0).rules.length === 0 && AB.autoPlan(old, 0).next === null, 'a save from before auto build has it off for everyone');
}

// ---- 25 Dec 2026: vassals (owner: "an option that's like conquering but so the other players can still have fun")
{
  const T = await import('../src/world/world.js');
  const mk = (n = 5, seed = 41) => createWorld({ players: Array.from({ length: n }, (_, i) => ({ name: 'ABCDEF'[i] })), seed });
  const rel = (w, a, b) => T.relationOf(w, a, b), set = (w, a, b, r) => { w.relations[a < b ? `${a}|${b}` : `${b}|${a}`] = r; };
  const [A, B, C, D, E] = [0, 1, 2, 3, 4];
  const w = mk();
  set(w, B, C, 'ally'); set(w, B, D, 'trade'); set(w, A, E, 'ally'); // B: allied with C, trades with D. A: allied with E, at war with C and D
  const dz = Object.keys(w.designs)[0];
  w.planets[w.players[E].home].garrison.push({ owner: A, design: dz, n: 3 }); // A's guests on E's world
  T.proposeAlliance(w, C, A);
  ok(T.askVassal(w, B, A).ok && !T.askVassal(w, B, A).ok && T.vassalAsksFor(w, A).length === 1 && T.lordOf(w, A) === null && rel(w, A, B) === 'war', 'B asks A: nothing changes until A accepts');
  ok(!T.acceptVassal(w, B, A).ok && !T.acceptVassal(w, C, B).ok, 'only the player asked can accept');
  ok(T.vassalPreview(w, A, B).map((x) => `${x.id}${x.was}>${x.now}`).join() === '1war>ally,2war>ally,3war>trade,4ally>war', 'the preview says what will change');
  ok(T.acceptVassal(w, A, B).ok && T.lordOf(w, A) === B && T.vassalsOf(w, B).join() === '0', 'A accepts');
  ok(rel(w, A, B) === 'ally' && rel(w, A, C) === 'ally' && rel(w, A, D) === 'trade' && rel(w, A, E) === 'war', 'A has B\'s relations, without C, D or E agreeing');
  ok(!shipsAt(w.planets[w.players[E].home], A)[dz] && w.fleets.some((f) => f.owner === A && f.retreat), 'A\'s ships on a former ally\'s world go home');
  ok(!proposalsFor(w, A).length && !w.proposals.length && !w.vassalAsks.length, 'old proposals and offers are over');
  for (const x of [B, C, D, E]) ok(!proposeAlliance(w, A, x).ok && !T.dropRelation(w, A, x, 'war').ok && !proposeAlliance(w, x, A).ok && !T.dropRelation(w, x, A, 'neutral').ok && (x === B || !T.dropRelation(w, x, A, 'war').ok), `nobody can change relations between A and ${x} directly`);
  { // The lord declares war on a vassal: that one is free, the lord's other vassals are at war with them too.
    const g = structuredClone(w); T.askVassal(g, B, D); T.acceptVassal(g, D, B);
    ok(T.dropRelation(g, B, A, 'war').ok && T.lordOf(g, A) === null && T.lordOf(g, D) === B && rel(g, A, B) === 'war' && rel(g, A, D) === 'war' && rel(g, A, C) === 'ally' && proposeAlliance(g, A, E).ok, 'war on a vassal frees them, their other relations stay');
  }
  { // Offering yourself: the lord accepts, or the two offers cross.
    const g = mk(3);
    ok(T.askVassal(g, A, B, true).ok && !T.askVassal(g, A, B).ok && T.vassalAsksFor(g, B)[0].serve && T.lordOf(g, A) === null && !T.acceptVassal(g, A, B).ok, 'A offers to be B\'s vassal: B has to accept');
    ok(T.acceptVassal(g, B, A).ok && T.lordOf(g, A) === B && T.lordOf(g, B) === null && !g.vassalAsks.length, 'B accepts: A is the vassal');
    const h = mk(3); T.askVassal(h, A, B); ok(T.askVassal(h, B, A, true).agreed && T.lordOf(h, B) === A, 'asked, and offering the same: agreed');
    const k = mk(3); T.askVassal(k, A, B, true); ok(!T.askVassal(k, B, A, true).agreed && T.lordOf(k, A) === null && T.lordOf(k, B) === null && T.declineVassal(k, A, B).ok, 'both offering to serve is no agreement');
  }
  ok(T.dropRelation(w, B, C, 'war').ok && rel(w, A, C) === 'war', 'the lord declares war: so does the vassal');
  ok(proposeAlliance(w, E, B).ok && acceptAlliance(w, B, E).ok && rel(w, A, E) === 'ally' && w.log.at(-1).players.includes(A), 'the lord makes an alliance: the vassal has it too, and hears of it');
  // Credits to the lord's enemies.
  w.players[A].credits = 1000;
  ok(!T.giveCredits(w, A, C, 10).ok && T.giveCredits(w, A, D, 10).ok && T.giveCredits(w, A, B, 10).ok, 'no credits to the lord\'s enemies; anyone else is fine');
  // Two vassals of one lord; two lords' vassals; who can't be asked.
  T.askVassal(w, B, D); ok(T.acceptVassal(w, D, B).ok && rel(w, A, D) === 'ally' && rel(w, D, C) === 'war', 'fellow vassals are allies');
  ok(!T.askVassal(w, A, C).ok && !T.askVassal(w, C, A).ok, 'a vassal can\'t have vassals, and nobody serves two lords');
  // A lord becoming a vassal brings their vassals along.
  T.askVassal(w, C, B);
  ok(T.acceptVassal(w, B, C).ok && T.vassalsOf(w, C).join() === '0,1,3' && !T.vassalsOf(w, B).length && rel(w, A, C) === 'ally' && rel(w, A, D) === 'ally' && rel(w, A, E) === rel(w, C, E), 'B serves C: B\'s vassals now serve C');
  // The lord is knocked out: everyone is free and keeps what they had.
  for (const P of w.planets) if (P.owner === C) { P.owner = E; P.garrison = P.garrison.filter((g) => g.owner !== C); }
  w.fleets = w.fleets.filter((f) => f.owner !== C);
  checkWin(w);
  ok(w.players[C].eliminated && !Object.keys(w.vassals).length && rel(w, A, B) === 'ally' && T.dropRelation(w, A, B, 'war').ok, 'with the lord knocked out the vassals are free to choose again');
  const bw = mk(3); bw.players[1].bot = true; ok(!T.askVassal(bw, 0, 1).ok, 'bots can\'t be asked');

  // Worlds a vassal takes go to the lord: with nobody there, after a battle, and their own lost world too.
  for (const how of ['empty', 'battle', 'own']) {
    const g = mk(3, 5), P = g.planets[g.players[C].home];
    if (how === 'own') g.planets.find((q) => q.owner === null).owner = A; // so A isn't out
    g.players[A].credits = 1e8;
    const from = how === 'own' ? g.planets.find((q) => q.owner === A && q.id !== g.players[A].home) : g.planets[g.players[A].home], to = how === 'own' ? g.planets[g.players[A].home] : P;
    if (how === 'own') { to.owner = C; to.garrison = []; from.garrison = []; }
    const y = buildShipyard(g, A, from.id, { ...makeDesign('frigate', 3), name: 'F' });
    advanceTo(g, g.clock + YARD_MS * 4 + 1);
    to.garrison = how === 'battle' ? [{ owner: C, design: y.yard.design, n: 1 }] : [];
    T.askVassal(g, B, A); T.acceptVassal(g, A, B);
    const f = sendFleet(g, A, from.id, to.id, { [y.yard.design]: 12 }, { avoid: true });
    ok(f.ok, `${how}: the vassal attacks`);
    const lordHad = g.planets.filter((q) => q.owner === B).length;
    runWorld(g, f.fleet.arrive + HOLD_MS + 1000, resolve);
    const e = g.log.findLast((x) => x.capture);
    ok(to.owner === B && g.planets.filter((q) => q.owner === B).length === lordHad + 1 && shipsAt(to, A)[y.yard.design] > 0 && (how !== 'battle' || e.battle), `${how}: the world is the lord's, the vassal's ships are guests there`);
    ok(/belongs to their lord, B\./.test(e.text) && e.capture.by === B && e.capture.via === A && e.players.includes(B) && g.stats.p[A].taken === 1 && !g.stats.p[B]?.taken, `${how}: the log says so; the vassal is credited with taking it (${e.text})`);
  }
  // The lord's win is the vassal's too.
  { const g = mk(3); T.askVassal(g, B, A); T.acceptVassal(g, A, B); for (const P of g.planets) if (P.owner !== A) { P.owner = B; P.garrison = []; } checkWin(g); ok(g.winner?.join() === '0,1', 'the vassal shares the lord\'s win'); }

  // Pirates: not against the lord or the lord's allies.
  {
    const g = createAutoWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], seed: 5 });
    set(g, B, C, 'ally'); g.players[A].credits = 1e7;
    const d = registerDesign(g, A, makeDesign('frigate', 5)), hm = (p) => g.planets[g.players[p].home];
    for (const p of [B, C, D]) hm(p).myards = [{ id: `m${p}`, design: d, list: 1, paid: 1, built: g.clock }];
    const F = T.hirePirates(g, A, d, 3).fleet, F2 = T.hirePirates(g, A, d, 3).fleet, F3 = T.hirePirates(g, A, d, 3).fleet, F4 = T.hirePirates(g, A, d, 3).fleet;
    T.setPirateTarget(g, A, F.id, { kind: 'merchant', planet: hm(C).id }); T.setPirateTarget(g, A, F2.id, { kind: 'merchant', planet: hm(D).id });
    F4.beaten = { planet: hm(B).id, owner: B };
    // D attacks C's world: A's pirates were to fight for D.
    const fl = { id: 9001, owner: D, from: hm(D).id, to: hm(C).id, path: [hm(D).id, hm(C).id], ships: { [d]: 2 }, wait: 9000, arrive: g.clock, depart: g.clock, next: Infinity, speed: 1 };
    g.fleets.push(fl); hm(C).garrison.push({ owner: C, design: d, n: 1 });
    g.sieges.push({ id: 9000, planet: hm(C).id, leader: D, fleets: [9001], startsAt: g.clock + HOLD_MS, against: C, opened: g.clock, together: [] });
    ok(T.setPirateTarget(g, A, F3.id, { kind: 'battle', siege: 9000, side: D }).ok, 'before: pirates may fight for anyone');
    T.askVassal(g, B, A); ok(T.acceptVassal(g, A, B).ok, 'A becomes B\'s vassal');
    ok(F.target === null && /Called off/.test(F.last.text) && F2.target && F3.target === null && !F4.beaten, 'pirates sent against the lord\'s side are called off, the others go on');
    ok(!T.setPirateTarget(g, A, F.id, { kind: 'merchant', planet: hm(B).id }).ok && !T.setPirateTarget(g, A, F.id, { kind: 'merchant', planet: hm(C).id }).ok && T.merchantTargets(g, A).join() === String(hm(D).id), 'no more robbing the lord or the lord\'s allies');
    ok(!T.setPirateTarget(g, A, F3.id, { kind: 'battle', siege: 9000, side: D }).ok && T.battleTargets(g, A)[0].sides.join() === String(C) && T.setPirateTarget(g, A, F3.id, { kind: 'battle', siege: 9000, side: C }).ok, 'nor fighting against them in a battle; fighting for them is fine');
    F3.target = { kind: 'battle', siege: 9000, side: D };
    ok(!T.joinersOf(g, g.sieges[0]).length, 'and they never turn up for one');
    ok(T.merchantTargets(g, B).includes(hm(C).id), 'everyone else\'s pirates are as before');
    ok(T.dropRelation(g, B, C, 'war').ok && T.setPirateTarget(g, A, F.id, { kind: 'merchant', planet: hm(C).id }).ok && proposeAlliance(g, B, C).ok && acceptAlliance(g, C, B).ok && F.target === null, 'a new ally of the lord is off limits at once');
    const old = createAutoWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: 6 }); delete old.vassals; delete old.vassalAsks;
    ok(T.lordOf(old, 0) === null && upgradeWorld(old) !== null && old.vassals && old.vassalAsks.length === 0 && T.askVassal(old, 0, 1).ok, 'a saved game from before vassals opens and can use them');
  }
  // Purges declare war: a vassal can't, and a purge of a vassal's species is war with the lord as well.
  {
    const RS = await import('../src/world/research.js');
    const g = createResearchWorld({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 95 });
    g.relations = { '0|1': 'neutral', '0|2': 'neutral', '1|2': 'neutral' };
    for (const p of [0, 1, 2]) { for (const t of RS.TECHS) g.research.p[p].done[t.key] = 0; T.chooseGovernment(g, p, 'purist'); for (const q of [0, 1, 2]) g.citizens[g.players[p].home].p[playerSpecies(q)] = 1000; }
    T.askVassal(g, B, A); T.acceptVassal(g, A, B);
    const why = (p, s) => T.purgeProblem(g, p, g.players[p].home, playerSpecies(s));
    ok(/only your lord/.test(why(A, B)) && !why(B, A) && /only your lord/.test(why(A, C)) && !why(C, A), 'who can purge whom');
    ok(T.purgeSpecies(g, C, g.players[C].home, playerSpecies(A)).ok && rel(g, C, B) === 'war' && rel(g, C, A) === 'war', 'purging a vassal\'s species is war with their lord');
    ok(T.purgeSpecies(g, B, g.players[B].home, playerSpecies(A)).ok && T.lordOf(g, A) === null && rel(g, A, B) === 'war', 'a lord purging their vassal\'s species declares war on them and frees them');
  }
}

console.log(`world: ${checks} checks passed`);
