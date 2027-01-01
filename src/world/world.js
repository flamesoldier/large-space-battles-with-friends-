// The persistent world: galaxy, players, credits, shipyards, garrisons and fleets.
//
// The state is one plain JSON-serialisable object, and every rule is a function of it plus a
// game clock (ms), with no DOM and no wall clock, so the same code can run on the server. For now
// the galaxy page runs it in the browser as a hot-seat game.
//
// Time moves in two ways:
//  - advanceTo(world, t) accrues income and shipyard production up to t. Both are linear in time,
//    so a long gap (the server was idle, the page was closed) costs the same as a short one.
//  - Everything else is a discrete event: a fleet reaching the next world on its route, or a
//    siege's hold running out. runWorld() (or the page's async version) takes them in order with
//    dueEvent(), planEvent() and applyEvent(), then carries on.
//
// Battles are not run in here: planEvent() returns a Battle scenario, the caller runs the sim
// (src/sim/battle.js) however it likes (Node worker, browser with a progress bar) and passes
// readBattle()'s result to applyEvent().

import { analyzeDesign, decodeDesign, encodeDesign, designCost, multiblockGroups, STANCE_INFO, PLACE_INFO } from '../shared/shipStats.js';
import { BT, BLOCKS, isThruster, thrustInfo, moveStats, isMerchantBlock, HORROR, MULTIBLOCK } from '../shared/blocks.js';
import { makeDesign } from '../shared/designs.js';
import { mulberry32, hash32 } from '../shared/rng.js';
import {
  SHIPYARD_INTERVAL_MIN, SHIPS_PER_BUILD, shipyardPrice, crowdingSurcharge, MAX_SHIPYARD_ORDER, SHIPYARD_SELL_REFUND, EDIT_HOURS,
  defensePrice, DEFENSE_PRICE_SHARE, MAX_DEFENSE_ORDER, BOUNTY_SHARE, BOUNTY_MIN, BOUNTY_MAX, STARTING_CREDITS, NEUTRAL_GARRISON_HOURS, NEUTRAL_GARRISON_BASE, SELL_HOURS, SELL_GAP_HOURS, DEFENSE_BUILD_HOURS,
  BOT_INCOME_MULT, planetIncome, HOME_INCOME, bountyRate, DOME_PRICE, VAT_PRICE, MAX_BUILDING_ORDER,
  CITIZEN_TAX, CITIZEN_ROYALTY, REBEL_HOURS, REBEL_AGAIN_HOURS, EXILE_OFFER_HOURS,
} from '../shared/economy.js';
import {
  setupCitizens, addLateCitizens, citizenRates, citizenRateParts, census, nextCensusAt, worldTax, playerSpecies, popOf, POP_STEP_MS, refugeesFlee,
} from './citizens.js';
import { makeFlagship, flagshipBudget, levelFor, BOONS, BOON_KEYS } from '../shared/flagship.js';
import { admiralBonus, speciesCount, commonwealthBonus } from './admiralBonus.js';
import { designRate, versusPower, notePower } from './power.js';
export { powerOf, rateOf, designPower, designRate, versusPower } from './power.js';
import { generateGalaxy, linkHomesInward, segmentsCross, pointSegDist, nameGen } from './galaxyGen.js';
import { planRoute, travelSpeed, laneMap, laneSpeed } from './routes.js';
import { makeBattleScenario } from './battleSetup.js';
import { cleanLayout, shapeOf } from './defenceLayout.js';
import { botsDue, runBots } from './bots.js';
import { autoBuildDue, runAutoBuild } from './autoBuild.js';
import { yardN, countYards, stackYards, splitYard } from './yards.js';
export * from './yards.js'; // stacks of shipyards (25 Dec 2026)
export * from './autoBuild.js'; // auto build (22 Dec 2026)
import { setupTrade, tradeDue, merchantsLeave, tripReturns, tradeCapture } from './trade.js';
import { PIRATE, piratesOn, planAmbush, ambushEnds, addSiegePirates, siegePiratesEnd, tidyPirates } from './pirates.js';
export * from './trade.js'; // trade rules live in trade.js; everything is reachable from here like the rest
export * from './pirates.js'; // piracy (7 Dec 2026)
import { govOf, GOV } from './government.js';
export * from './government.js'; // governments (7 Dec 2026)
import { lordOf, headOf, vassalsOf, vassalAsk } from './vassals.js';
export * from './vassals.js'; // vassals (25 Dec 2026)
import { setupResearch, addLateResearch, researchDue, finishResearch, researchProblem, needTech } from './research.js';
export * from './research.js'; // research tree (7 Dec 2026)
import { traitBountyMult } from './traits.js';
export * from './traits.js'; // species traits (12 Dec 2026)
import { backfillStats, backfillFeats, noteCount, finalize, noteIncome, noteBuilt, noteCapture, noteBattle, playerStats, setupMoney, moneyOf, noteEarn, noteSpend } from './stats.js';
import { HOUR_MS, MIN_FLEET_SPEED, NEUTRAL_COLOR, PLAYER_COLORS, CHOOSABLE_COLORS, RECOLOR, COLOR_SWAP, COLOR_SWAP2, MIN_PLAYERS, MAX_PLAYERS, BATTLE_MAX_TIME, BATTLE_LOAD_MAX, BATTLE_HOLD_MIN, LOCK_HOURS, PLAN_FAIR, PLAN_NOTICE_HOURS, SPACE_VS_LANE, PLANET_SPACING, ARRIVE_TOGETHER_MIN } from './rules.js';

export const YARD_MS = SHIPYARD_INTERVAL_MIN * 60 * 1000;
export const HOLD_MS = BATTLE_HOLD_MIN * 60 * 1000;

/**
 * 2.0: all the shipyards on a world build at the same moment, on the world's own clock. The next
 * build moment of world P: the next one of the yards already building there, else a full interval
 * from now (so each world's clock starts when its first shipyard does, which spreads builds out).
 */
export function nextBuildAt(world, P, except = null) {
  let t = Infinity;
  for (const y of P.yards) if (y !== except && !yardIdle(y) && y.next > world.clock && y.next < t) t = y.next;
  return t < Infinity ? t : world.clock + YARD_MS;
}
/** A shipyard that isn't building: being sold (2.0 saves) or being changed to another design (3.0 Edit). */
export const yardIdle = (y) => y.sellAt != null || y.editAt != null;
const LOG_KEEP = 400;

// ---------------------------------------------------------------- creation

/**
 * players: [{ name, color?, team?, open? }] (2–18). team: '' for nobody, or any label: players with
 * the same label start the game allied (they can station ships on each other's worlds and defend
 * them together). Alliances can change later through diplomacy. open: an empty seat whose player
 * picks their own name and colour when they first log in (claimPlayer).
 */
export function createWorld({ players, seed = 1, planetsPerPlayer, clock = 0 }) {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`A game needs ${MIN_PLAYERS}–${MAX_PLAYERS} players.`);
  const g = generateGalaxy({ players: players.length, seed, planetsPerPlayer });
  const world = {
    format: 'lsb-world', version: 3, seed, clock, nextId: 1, winner: null,
    colorFix: 2, // player colours are the 26 Nov 2026 palette (upgradeWorld's one-off swap is not for this world)
    mapGen: 2, // 15 Dec 2026: even regions round a shared core (galaxyGen.js); its home worlds keep exactly the lanes they were made with
    auto: true, // 2.0: fleets launch and move by themselves (see "the fleet brain"); 1.0 saves have no flag
    admirals: {}, // 3.0: every world's ships fly with its admiral (see "admirals"); 2.0 saves have none
    radius: g.radius,
    players: players.map((p, k) => ({
      id: k, name: String(p.name || `Player ${k + 1}`).slice(0, 24),
      color: p.open ? NEUTRAL_COLOR : p.color || CHOOSABLE_COLORS[k % CHOOSABLE_COLORS.length], // no colour until its player picks one
      team: String(p.team || '').slice(0, 12), credits: STARTING_CREDITS, home: g.spawns[k], eliminated: false,
      claimed: !p.open, ...(p.bot ? { bot: true } : { homeSet: false }), // 3.0: a person may still pick another starting world (chooseHome)
    })),
    planets: g.planets.map((p) => ({
      id: p.id, name: p.name, x: p.x, y: p.y, size: p.size, income: p.income,
      home: p.home, owner: p.home >= 0 ? p.home : null, yards: [], garrison: [],
    })),
    lanes: g.lanes,
    designs: {},
    fleets: [],
    sieges: [],
    locks: [],
    relations: {},
    proposals: [],
    vassals: {},
    vassalAsks: [],
    exiles: [],
    jobs: [],
    log: [],
    stats: { since: clock, feats: 1, p: {}, battles: 0, destroyed: 0, horrors: 0, biggest: null, longest: null },
  };
  // Starting teams only decide who begins allied; diplomacy can change it later.
  for (const a of world.players) for (const b of world.players) if (a.id < b.id && a.team && a.team === b.team) world.relations[`${a.id}|${b.id}`] = 'ally';
  addMilitia(world);
  setupTrade(world); // 3.0: resources, merchant shipyards and trade routes (trade.js); older saves have no world.goods
  setupBoons(world); // 3.0: strategic worlds whose admirals get a bonus (P.boon); older saves have none
  setupCitizens(world); // 3.0: income from citizens (citizens.js); 2.0 saves have no world.citizens and keep fixed incomes
  setupResearch(world); // 3.0: the research tree (research.js); older saves have no world.research and everything is open
  setupMoney(world); // 12 Dec 2026: every credit in and out by kind, for the Economy screen (stats.js)
  log(world, 'start', `A new galaxy: ${world.planets.length} worlds, ${world.lanes.length} hyperlanes, ${players.length} players.`);
  return world;
}

/** Unclaimed worlds get a militia garrison worth NEUTRAL_GARRISON_BASE + NEUTRAL_GARRISON_HOURS of their income. */
function addMilitia(world) {
  if (NEUTRAL_GARRISON_HOURS <= 0 && NEUTRAL_GARRISON_BASE <= 0) return;
  const r = mulberry32(world.seed * 13 + 5);
  const kinds = ['corvette', 'frigate', 'destroyer'].map((cls, k) => {
    const d = { ...makeDesign(cls, world.seed * 17 + k * 101 + 3), name: `Militia ${cls}` };
    return { id: registerDesign(world, null, d), cost: designCost(d) };
  });
  for (const p of world.planets) {
    if (p.owner !== null) continue;
    const budget = NEUTRAL_GARRISON_BASE + p.income * NEUTRAL_GARRISON_HOURS;
    let spent = 0;
    for (let guard = 0; guard < 200; guard++) {
      const fits = kinds.filter((k) => spent + k.cost <= budget);
      if (!fits.length) break;
      const k = fits[(r() * fits.length) | 0];
      addShips(p, null, k.id, 1); spent += k.cost;
    }
    if (!p.garrison.length) addShips(p, null, kinds[0].id, 1);
  }
}

// ---------------------------------------------------------------- small helpers

const newId = (world) => world.nextId++;
export const newBattleId = (world) => `b${newId(world)}`;

export function log(world, kind, text, extra = {}) {
  world.log.push({ id: newId(world), t: world.clock, kind, text, ...extra });
  if (world.log.length <= LOG_KEEP) return;
  // Trim the oldest routine entries first: battles and captures are the combat log, keep them longest.
  const combat = (e) => e.battle || e.capture;
  let extraN = world.log.length - LOG_KEEP;
  world.log = world.log.filter((e) => (extraN > 0 && !combat(e) ? (extraN--, false) : true));
  if (world.log.length > LOG_KEEP * 2) world.log.splice(0, world.log.length - LOG_KEEP * 2);
}

// The key of two players in world.relations ("a|b", lower id first). Asked millions of times a game day by the
// admirals' planning, so the strings are made once (14 Dec 2026: building them was a sixth of the planning time).
const REL_KEYS = [];
function relKey(a, b) {
  if (a > b) { const t = a; a = b; b = t; }
  if (a >= 0 && b < 64 && (a | 0) === a && (b | 0) === b) return REL_KEYS[a * 64 + b] || (REL_KEYS[a * 64 + b] = `${a}|${b}`);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
/** Same player, or allied right now (see diplomacy below). Militia (null) has no allies. */
export function allied(world, a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (a === b) return true;
  return world.relations?.[relKey(a, b)] === 'ally';
}

// Diplomacy levels (owner, 7 Dec 2026, with trade): Allied, Trading, Neutral, At war. Only players at war fight
// (militia is at war with everyone); Trading and Neutral are peace, and Trading also opens each other's worlds to
// merchant routes. world.relations["a|b"] = 'ally' | 'trade' | 'neutral'; no entry = at war (as before).
export const RELATIONS = ['war', 'neutral', 'trade', 'ally'];
export const RELATION_NAME = { war: 'At war', neutral: 'Neutral', trade: 'Trading', ally: 'Allied' };
/** 'ally' | 'trade' | 'neutral' | 'war' between two players ('ally' for the same player; militia is 'war' with everyone). */
export function relationOf(world, a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return 'war';
  if (a === b) return 'ally';
  const r = world.relations?.[relKey(a, b)];
  return r === 'ally' || r === 'trade' || r === 'neutral' ? r : 'war';
}
/** At peace: neither allied nor at war (Trading or Neutral). Peaceful players never fight or fly through each other's worlds. */
export const atPeace = (world, a, b) => { const r = relationOf(world, a, b); return r === 'trade' || r === 'neutral'; };

export const playerName = (world, id) => (id === null || id === undefined ? 'Militia' : id === PIRATE ? 'Pirates' : world.players[id]?.name ?? '?');

/** Credits per hour from every world a player holds. */
/** A player's income multiplier: bots earn BOT_INCOME_MULT times as much (owner, 22 Nov 2026). */
const incomeMult = (world, pid) => (world.players[pid]?.bot ? BOT_INCOME_MULT : 1);
/** A player's income per hour: 3.0 tax from their worlds' citizens plus royalties from their species; 2.0 fixed incomes. */
export const incomeOf = (world, pid) => (world.citizens ? citizenRates(world, (o) => incomeMult(world, o)).get(pid) || 0
  : world.planets.reduce((s, p) => s + (p.owner === pid ? p.income : 0), 0) * incomeMult(world, pid));
/** What one world pays its holder an hour (3.0: its citizens' tax, without royalties or the bot multiplier). */
export const worldIncome = (world, P) => (world.citizens ? worldTax(world, P) : P.income);

export function addShips(planet, owner, design, n, goal = undefined, adm = undefined) {
  if (n <= 0) return;
  // 2.0: ships waiting at a world keep their fleet's orders (`goal`: a world id, or null = the
  // nearest enemy); ships with no `goal` were built here and take the world's destination.
  // 3.0: `adm` = the admiral these ships fly with (the admiral of the world that built them).
  const s = planet.garrison.find((g) => g.owner === owner && g.design === design && g.goal === goal && g.adm === adm);
  if (s) s.n += n;
  else { const st = { owner, design, n }; if (goal !== undefined) st.goal = goal; if (adm !== undefined) st.adm = adm; planet.garrison.push(st); }
}

function tidyGarrison(planet) { planet.garrison = planet.garrison.filter((s) => s.n > 0); }

/** Ships a player has at a world: { designId: n }. */
export function shipsAt(planet, owner) {
  const out = {};
  for (const s of planet.garrison) if (s.owner === owner && s.n > 0) out[s.design] = (out[s.design] || 0) + s.n;
  return out;
}

// ---------------------------------------------------------------- designs

const decoded = new WeakMap(); // world → Map(designId → decoded design)

/** The design behind a world design id, decoded (cached). */
export function designOf(world, id) {
  let m = decoded.get(world);
  if (!m) decoded.set(world, (m = new Map()));
  let d = m.get(id);
  if (!d) { d = decodeDesign(world.designs[id].data); m.set(id, d); }
  return d;
}

/**
 * Store a design for a player (or null for militia) and return its id. The same ship saved
 * twice by the same player gets the same id. Throws if the design isn't valid.
 */
export function registerDesign(world, owner, design, fixed = false, merchant = false) { // merchant (18 Dec 2026): a merchant design is its own entry, even with a warship's exact cells (merchants may carry no cargo)
  const data = encodeDesign(design);
  for (const [id, e] of Object.entries(world.designs))
    if (e.owner === owner && !!e.fixed === fixed && !!e.merchant === merchant && e.data.cells === data.cells && e.data.w === data.w && e.data.stance === data.stance && (e.data.place || 'auto') === (data.place || 'auto') && e.name === data.name) return id;
  const a = analyzeDesign(design);
  if (!a.ok) throw new Error(`“${design.name}” can't be built: ${a.errors[0]}`);
  const id = `d${newId(world)}`;
  world.designs[id] = fixed
    ? { id, owner, name: data.name, cls: a.hullClass?.id ?? design.cls, cost: defensePrice(design), worth: a.cost, speed: 0, blocks: a.blocks, data, fixed: true }
    : { id, owner, name: data.name, cls: a.hullClass?.id ?? design.cls, cost: a.cost, worth: a.cost, speed: a.travelSpeed, blocks: a.blocks, data };
  return id;
}

/** Is this world design a defence (never moves, can't leave its world)? */
export const isDefense = (world, id) => !!world.designs[id]?.fixed;

// ---------------------------------------------------------------- shipyards

/** List value of every shipyard already on a world (what crowding is measured on). */
export const yardListValue = (planet) => planet.yards.reduce((s, y) => s + y.list * yardN(y), 0);

/** What a shipyard for this design would cost on this world right now: { list, surcharge, mult, price, existing }. */
export function quoteShipyard(world, planetId, design) {
  const p = world.planets[planetId], existing = yardListValue(p);
  const list = shipyardPrice(design), surcharge = crowdingSurcharge(list, existing), price = list + surcharge;
  return { list, surcharge, mult: list ? price / list : 1, price, existing };
}

/**
 * Buy `count` shipyards for `design` (a decoded design) on one of your worlds (owner, 10 Dec 2026: "an option to enter the
 * amount of shipyards wanted"; 1 to MAX_SHIPYARD_ORDER, all or none). Each is priced as if bought one after another (the
 * 2.0 crowding surcharge; nothing extra in 3.0). Returns { ok, error?, yard (the first), yards, count, price }.
 */
export function buildShipyard(world, pid, planetId, design, count = 1) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || !pl) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (p.owner !== pid) return { ok: false, error: `You don't hold ${p.name}.` };
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_SHIPYARD_ORDER) return { ok: false, error: `Build 1 to ${MAX_SHIPYARD_ORDER.toLocaleString()} shipyards at a time.` };
  if (design.cells?.some(isMerchantBlock)) return { ok: false, error: 'Cargo holds and cloning vats are for merchant ships: build a merchant shipyard for this design.' };
  const rp = researchProblem(world, pid, design); // 3.0 research: no unresearched weapons
  if (rp) return { ok: false, error: rp };
  let id;
  try { id = registerDesign(world, pid, design); } catch (e) { return { ok: false, error: e.message }; }
  const list = shipyardPrice(design); // (once: it counts every block)
  let existing = yardListValue(p), price = 0;
  if (pl.credits + 1e-6 < list * n) return { ok: false, error: `${n > 1 ? `${n.toLocaleString()} shipyards need` : 'Needs'} ${Math.round(list * n).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  for (let k = 0; k < n; k++) {
    price += list + crowdingSurcharge(list, existing); existing += list;
  }
  if (pl.credits + 1e-6 < price) return { ok: false, error: `${n > 1 ? `${n} shipyards need` : 'Needs'} ${Math.round(price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= price;
  noteSpend(world, pid, 'yards', price);
  const next = nextBuildAt(world, p);
  p.yards.push({ id: `y${newId(world)}`, design: id, list, paid: price, built: 0, since: world.clock, next, ...(n > 1 ? { n } : {}) });
  stackYards(p.yards); // joins the ones of this design already here (yards.js)
  const yard = p.yards.find((y) => y.design === id && y.next === next && y.list === list && !yardIdle(y));
  settleHome(world, pid); // 3.0: building anything settles a player on their starting world
  log(world, 'yard', `${pl.name} built ${n > 1 ? `${n} shipyards` : 'a shipyard'} for ${world.designs[id].name} at ${p.name} (${price.toLocaleString()} cr).`, { planet: p.id, players: [pid] });
  if (world.admirals) ensureAdmiral(world, p, pid); // 3.0: the first shipyard brings the world its admiral
  return { ok: true, yard, count: n, price };
}

// Jobs (owner, Nov 2026): selling a shipyard and building defences take SELL_HOURS /
// DEFENSE_BUILD_HOURS (2.0: 5 minutes, so defences can be built when an attack is coming). Each is an entry in
// world.jobs, { id, kind: 'sell' | 'defence', planet, owner, done, ... }, finished by a 'job'
// event (dueEvent) at `done`. If the world changes hands first, capture() cancels them: the
// shipyard is destroyed with the rest and the defences under construction are lost.
const SELL_MS = SELL_HOURS * HOUR_MS, DEFENSE_BUILD_MS = DEFENSE_BUILD_HOURS * HOUR_MS, SELL_GAP_MS = SELL_GAP_HOURS * HOUR_MS;

// One sale every SELL_GAP_HOURS per player (owner, 25 Nov 2026). `pl.sellReady` = game time the next
// sale may start (absent: now). Each sale job keeps the value before it (`prevReady`), so a sale called
// off or lost with its world gives the turn back.
/** Game time when this player may start selling another shipyard (<= world.clock: now). */
export const nextSaleAt = (world, pid) => world.players[pid]?.sellReady ?? -Infinity;
function giveSaleBack(world, job) {
  const pl = world.players[job.owner];
  if (pl && pl.sellReady === job.started + SELL_GAP_MS) {
    if (job.prevReady == null) delete pl.sellReady; else pl.sellReady = job.prevReady;
  }
}

/** Jobs under way at a world (all, or one kind). */
export const jobsAt = (world, planetId, kind) => (world.jobs || []).filter((j) => j.planet === planetId && (!kind || j.kind === kind));

// Version 3.0 (owner, 7 Dec 2026: "the sell button will be changed to edit button this can change a
// shipyard to any design and you pay the difference if it costs more if it costs less players do not
// get money there is no limit to how many times you can do this and it takes 5 minutes"): selling is
// gone. Edit switches a shipyard to another design: the difference in shipyard price (at today's prices)
// is paid up front if the new one is dearer, nothing comes back if it's cheaper, and the yard stops
// building for EDIT_HOURS, then builds the new design on the world's build clock. Any number of times.
const EDIT_MS = EDIT_HOURS * HOUR_MS;

/** What changing a shipyard to `design` costs now: { price (≥ 0), from (list price of its design now), to }. */
export function quoteEdit(world, yard, design) {
  let from = yard.list;
  try { from = shipyardPrice(designOf(world, yard.design)); } catch { /* keep the stored list price */ }
  const to = shipyardPrice(design);
  return { price: Math.max(0, to - from), from, to };
}

/** Change a shipyard on one of your worlds to build `design` (a decoded design). Returns { ok, error?, price, done }. */
export function editShipyard(world, pid, planetId, yardId, design) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || !pl || p.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  let y = p.yards.find((x) => x.id === yardId);
  if (!y) return { ok: false, error: 'No such shipyard.' };
  if (y.editAt != null) return { ok: false, error: 'That shipyard is already being changed.' };
  if (y.sellAt != null) return { ok: false, error: 'That shipyard is being sold.' };
  if (design.cells?.some(isMerchantBlock)) return { ok: false, error: 'Cargo holds and cloning vats are for merchant ships.' };
  const rp = researchProblem(world, pid, design); // 3.0 research
  if (rp) return { ok: false, error: rp };
  let id;
  try { id = registerDesign(world, pid, design); } catch (e) { return { ok: false, error: e.message }; }
  if (id === y.design) return { ok: false, error: 'That shipyard already builds this design.' };
  const q = quoteEdit(world, y, design);
  if (pl.credits + 1e-6 < q.price) return { ok: false, error: `Needs ${Math.round(q.price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= q.price;
  noteSpend(world, pid, 'yardEdits', q.price);
  if (yardN(y) > 1) y = splitYard(p.yards, y, `y${newId(world)}`); // one of a stack: only that one changes
  y.editAt = world.clock + EDIT_MS;
  world.jobs.push({ id: newId(world), kind: 'edit', planet: p.id, owner: pid, yard: y.id, design: id, list: q.to, price: q.price, done: y.editAt });
  log(world, 'yard', `${pl.name} is changing the ${world.designs[y.design].name} shipyard at ${p.name} to ${world.designs[id].name}${q.price ? ` (${q.price.toLocaleString()} cr)` : ''}: ready in ${fmtHours(EDIT_HOURS)}.`, { planet: p.id, players: [pid] });
  return { ok: true, price: q.price, done: y.editAt };
}

/** The shipyards on world P that "Edit all" changes: those building `designId` right now (not being changed or sold). */
export function editableYards(P, designId) { return P.yards.filter((y) => y.design === designId && y.editAt == null && y.sellAt == null); }

/** What changing every editable `fromId` shipyard on P to `design` costs: { price, from, to, n } (from/to each). */
export function quoteEditAll(world, P, fromId, design) {
  const Y = editableYards(P, fromId);
  if (!Y.length) return { price: 0, from: 0, to: shipyardPrice(design), n: 0 };
  const q = quoteEdit(world, Y[0], design); // every yard of one design quotes the same
  const n = countYards(Y);
  return { ...q, price: q.price * n, n };
}

/**
 * Change every shipyard on one of your worlds that builds design `fromId` to `design` at once (owner, 14 Dec 2026:
 * "sometimes I've built like 80 of one shipyard ... collapse and edit all at once"). All or nothing: one payment, one
 * log line now and one when they're done. Returns { ok, error?, price, n, done }.
 */
export function editShipyards(world, pid, planetId, fromId, design) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || !pl || p.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  const Y = editableYards(p, fromId);
  if (!Y.length) return { ok: false, error: 'No shipyards of that design to change here.' };
  if (design.cells?.some(isMerchantBlock)) return { ok: false, error: 'Cargo holds and cloning vats are for merchant ships.' };
  const rp = researchProblem(world, pid, design);
  if (rp) return { ok: false, error: rp };
  let id;
  try { id = registerDesign(world, pid, design); } catch (e) { return { ok: false, error: e.message }; }
  if (id === fromId) return { ok: false, error: 'Those shipyards already build this design.' };
  const n = countYards(Y), q = quoteEdit(world, Y[0], design), price = q.price * n;
  if (pl.credits + 1e-6 < price) return { ok: false, error: `Needs ${Math.round(price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= price;
  noteSpend(world, pid, 'yardEdits', price);
  const done = world.clock + EDIT_MS;
  Y.forEach((y, k) => {
    y.editAt = done;
    // The first job logs for the whole group when they finish (n), the rest stay quiet.
    world.jobs.push({ id: newId(world), kind: 'edit', planet: p.id, owner: pid, yard: y.id, design: id, list: q.to, price: q.price * yardN(y), done, ...(k ? { quiet: 1 } : { n }) });
  });
  const many = n > 1 ? `${n.toLocaleString()} ${world.designs[fromId].name} shipyards` : `the ${world.designs[fromId].name} shipyard`;
  log(world, 'yard', `${pl.name} is changing ${many} at ${p.name} to ${world.designs[id].name}${price ? ` (${price.toLocaleString()} cr)` : ''}: ready in ${fmtHours(EDIT_HOURS)}.`, { planet: p.id, players: [pid] });
  return { ok: true, price, n, done };
}

/** Stop selling a shipyard (2.0 saves only: sales started before 3.0): it starts building again. */
export function cancelSale(world, pid, planetId, yardId) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || p.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  const y = p.yards.find((x) => x.id === yardId);
  if (!y || y.sellAt == null) return { ok: false, error: 'That shipyard isn\'t being sold.' };
  for (const j of world.jobs) if (j.kind === 'sell' && j.yard === yardId) giveSaleBack(world, j);
  world.jobs = world.jobs.filter((j) => !(j.kind === 'sell' && j.yard === yardId));
  delete y.sellAt;
  y.next = nextBuildAt(world, p, y); // joins the world's build clock again (alone: a full interval)
  stackYards(p.yards);
  log(world, 'yard', `${pl.name} kept the ${world.designs[y.design].name} shipyard at ${p.name} (sale called off).`, { planet: p.id, players: [pid] });
  return { ok: true };
}

/** A job's time is up: pay out the sale, or put the finished defences in the garrison. */
function finishJob(world, job) {
  world.jobs = world.jobs.filter((j) => j !== job);
  const p = world.planets[job.planet], pl = world.players[job.owner];
  if (!p || !pl || p.owner !== job.owner) return null; // the world changed hands: capture() should have removed it
  if (job.kind === 'edit') {
    const y = p.yards.find((x) => x.id === job.yard);
    if (!y) return null;
    const old = world.designs[y.design].name;
    y.design = job.design; y.list = job.list; y.paid += job.price;
    delete y.editAt;
    y.next = nextBuildAt(world, p, y); // joins the world's build clock (alone: a full interval)
    const now = y.design;
    stackYards(p.yards); // and the ones of its new design already here
    if (!job.quiet) log(world, 'yard', `${pl.name}'s ${job.n > 1 ? `${job.n} shipyards` : 'shipyard'} at ${p.name} now ${job.n > 1 ? 'build' : 'builds'} ${world.designs[now].name} (was ${old}).`, { planet: p.id, players: [job.owner] });
  } else if (job.kind === 'sell') { // 2.0 saves: a sale started before 3.0
    const k = p.yards.findIndex((y) => y.id === job.yard);
    if (k < 0) return null;
    const [y] = p.yards.splice(k, 1);
    pl.credits += job.refund;
    noteEarn(world, job.owner, 'sales', job.refund);
    log(world, 'yard', `${pl.name} sold the ${world.designs[y.design].name} shipyard at ${p.name} for ${job.refund.toLocaleString()} cr.`, { planet: p.id, players: [job.owner] });
  } else {
    addShips(p, job.owner, job.design, job.count);
    noteBuilt(world, job.owner, job.count, true);
    const name = world.designs[job.design].name;
    log(world, 'yard', `${job.count === 1 ? `A ${name} defence is` : `${job.count.toLocaleString()} ${name} defences are`} ready at ${p.name} (${pl.name}).`, { planet: p.id, players: [job.owner] });
  }
  return lastLog(world);
}

export const sellValue = (yard) => Math.round(yard.paid * SHIPYARD_SELL_REFUND);

// ---------------------------------------------------------------- defences

/** Why a design can't be a defence, or null if it can (it has to have no thrusters). */
export function defenseProblem(design) {
  if (design.cells.some(isMerchantBlock)) return 'Defences can\'t carry cargo holds or cloning vats: those are for merchant ships.';
  const n = design.cells.reduce((s, t) => s + (isThruster(t) ? 1 : 0), 0);
  return n ? `Defences can't have thrusters: remove its ${n} thruster${n > 1 ? 's' : ''} in the designer.` : null;
}

/**
 * Order `count` defences of `design` (a decoded design, no thrusters) on one of your worlds. They
 * cost defensePrice() each, paid now, and join the garrison DEFENSE_BUILD_HOURS later (lost if
 * the world falls first); they never move, and a defence that's destroyed is gone.
 * Returns { ok, error?, design?, count?, price?, done? }.
 */
export function buildDefense(world, pid, planetId, design, count = 1) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || !pl) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (p.owner !== pid) return { ok: false, error: `You don't hold ${p.name}.` };
  if (!Number.isInteger(count) || count < 1 || count > MAX_DEFENSE_ORDER) return { ok: false, error: `Build between 1 and ${MAX_DEFENSE_ORDER.toLocaleString()} at a time.` };
  const why = defenseProblem(design) || researchProblem(world, pid, design); // 3.0 research: defences follow it too (owner)
  if (why) return { ok: false, error: why };
  const each = defensePrice(design), price = each * count;
  if (pl.credits + 1e-6 < price) return { ok: false, error: `Needs ${price.toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  let id;
  try { id = registerDesign(world, pid, design, true); } catch (e) { return { ok: false, error: e.message }; }
  pl.credits -= price;
  noteSpend(world, pid, 'defences', price);
  const done = world.clock + DEFENSE_BUILD_MS;
  if (DEFENSE_BUILD_MS <= 0) { // built at once (14 Dec 2026): straight into the garrison, no job
    addShips(p, pid, id, count);
    noteBuilt(world, pid, count, true);
    settleHome(world, pid);
    log(world, 'yard', `${pl.name} built ${count === 1 ? 'a' : count.toLocaleString()} ${world.designs[id].name} defence${count > 1 ? 's' : ''} at ${p.name} (${price.toLocaleString()} cr).`, { planet: p.id, players: [pid] });
    return { ok: true, design: id, count, price, done };
  }
  world.jobs.push({ id: newId(world), kind: 'defence', planet: p.id, owner: pid, design: id, count, price, done });
  settleHome(world, pid);
  log(world, 'yard', `${pl.name} started building ${count === 1 ? 'a' : count.toLocaleString()} ${world.designs[id].name} defence${count > 1 ? 's' : ''} at ${p.name} (${price.toLocaleString()} cr, ready in ${fmtHours(DEFENSE_BUILD_HOURS)}).`, { planet: p.id, players: [pid] });
  return { ok: true, design: id, count, price, done };
}

/**
 * Arrange your defences at a world you hold (owner, 20 Nov 2026): spots [{ d, x, y, a }] (see
 * defenceLayout.js). Only your own defence designs; within LAYOUT_RADIUS of the world; touching
 * but not overlapping. An empty list goes back to the automatic rows. Spots may outnumber the
 * defences there now: the empty ones are refilled by defences of that design built later.
 */
export function setLayout(world, pid, planetId, spots) {
  const P = world.planets[planetId];
  if (!P) return { ok: false, error: 'No such world.' };
  if (P.owner !== pid) return { ok: false, error: `You don't hold ${P.name}.` };
  const r = cleanLayout(spots, ownDefenceShape(world, pid));
  if (!r.ok) return r;
  // Kept at the top level, not on the planet, so it isn't re-sent to every player each time something
  // at the world changes (server/worldSync.mjs sends each top-level entry only when it changes).
  world.layouts ||= {};
  if (r.spots.length) world.layouts[P.id] = { owner: pid, spots: r.spots };
  else delete world.layouts[P.id];
  return { ok: true, spots: r.spots.length };
}

/** The arrangement of defences at a world, if its current owner made one. */
export function layoutAt(world, planetId) {
  const L = world.layouts?.[planetId], P = world.planets[planetId];
  return L && P && L.owner === P.owner ? L : null;
}

/** The defence designs of a player's that can be arranged (shape lookup for cleanLayout). */
function ownDefenceShape(world, pid) {
  return (d) => {
    const D = Object.hasOwn(world.designs, d) ? world.designs[d] : null;
    return D && D.fixed && D.owner === pid ? shapeOf(designOf(world, d)) : null;
  };
}

export const MAX_BLUEPRINTS = 20;
/**
 * Defence blueprints (owner, 20 Nov 2026: "a way to save designs to quickly remake them at other
 * worlds"): a named arrangement kept per player in world.blueprints[pid] = [{ id, name, spots }],
 * loaded into the arranger at any of their worlds. Spots whose defence isn't there show as empty
 * spots, which "Build missing" orders and new defences fill.
 */
export function saveBlueprint(world, pid, name, spots) {
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) return { ok: false, error: 'Give the blueprint a name.' };
  const r = cleanLayout(spots, ownDefenceShape(world, pid));
  if (!r.ok) return r;
  if (!r.spots.length) return { ok: false, error: 'There are no defences to save.' };
  world.blueprints ||= {};
  const list = (world.blueprints[pid] ||= []);
  const same = list.find((b) => b.name.toLowerCase() === clean.toLowerCase());
  if (same) { same.spots = r.spots; same.name = clean; return { ok: true, id: same.id, replaced: true }; }
  if (list.length >= MAX_BLUEPRINTS) return { ok: false, error: `You can keep up to ${MAX_BLUEPRINTS} blueprints. Delete one first.` };
  const id = newId(world);
  list.push({ id, name: clean, spots: r.spots });
  return { ok: true, id };
}

export function deleteBlueprint(world, pid, id) {
  const list = world.blueprints?.[pid];
  const k = list ? list.findIndex((b) => b.id === id) : -1;
  if (k < 0) return { ok: false, error: 'No such blueprint.' };
  list.splice(k, 1);
  if (!list.length) delete world.blueprints[pid];
  return { ok: true };
}

/**
 * Rename a world you hold (owner, 14 Nov 2026). 1–24 characters, no control characters, and not
 * the same as another world's name (ignoring case), so the map and the log stay readable.
 * Log entries written before keep the old name.
 */
export function renamePlanet(world, pid, planetId, name) {
  const P = world.planets[planetId];
  if (!P) return { ok: false, error: 'No such world.' };
  if (P.owner !== pid) return { ok: false, error: 'You can only rename worlds you hold.' };
  const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!clean) return { ok: false, error: 'Give it a name.' };
  if (clean === P.name) return { ok: true, name: clean };
  if (world.planets.some((Q) => Q !== P && Q.name.toLowerCase() === clean.toLowerCase())) return { ok: false, error: `There's already a world called ${clean}.` };
  const old = P.name;
  P.name = clean;
  log(world, 'yard', `${world.players[pid].name} renamed the world ${old} to ${clean}.`, { planet: P.id, players: [pid] });
  return { ok: true, name: clean };
}

/**
 * Rename one of your ship designs (owner, Nov 2026: a friend left a shipyard as "My frigate").
 * The new name shows everywhere the design does: its shipyards, garrisons, fleets and battles.
 */
export function renameDesign(world, pid, designId, name) {
  const d = world.designs[designId];
  if (!d || !Object.hasOwn(world.designs, designId)) return { ok: false, error: 'No such ship design.' };
  if (d.owner !== pid) return { ok: false, error: 'You can only rename your own designs.' };
  const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
  if (!clean) return { ok: false, error: 'Give it a name.' };
  if (clean === d.name) return { ok: true, name: clean };
  const old = d.name;
  d.name = clean;
  if (d.data) d.data.name = clean;
  decoded.get(world)?.delete(designId); // cached decoded copy carries the old name
  log(world, 'yard', `${world.players[pid].name} renamed the ${old} design to ${clean}.`, { players: [pid] });
  return { ok: true, name: clean };
}

/**
 * Fleet stances (owner, 25 Nov 2026, a player's request): change a design's stance and start
 * position for every ship of it in play at once (shipyards, garrisons, fleets, sieges). Battles read
 * the design when they start, so the change counts from the next battle; one already being fought
 * keeps the old orders. Defences have no stance (they never move), only a start position.
 * No log entry (orders are private, like arranging defences).
 */
export function setDesignOrders(world, pid, designId, { stance, place } = {}) {
  const d = world.designs[designId];
  if (!d || !Object.hasOwn(world.designs, designId) || !d.data) return { ok: false, error: 'No such ship design.' };
  if (d.owner !== pid) return { ok: false, error: 'You can only change your own designs.' };
  if (stance !== undefined && (typeof stance !== 'string' || !Object.hasOwn(STANCE_INFO, stance))) return { ok: false, error: 'No such stance.' };
  if (place !== undefined && (typeof place !== 'string' || !Object.hasOwn(PLACE_INFO, place))) return { ok: false, error: 'No such start position.' };
  if (stance !== undefined && d.fixed) return { ok: false, error: 'Defences never move, so they have no stance. You can change where they stand.' };
  if (stance !== undefined) d.data.stance = stance;
  if (place !== undefined) { if (place === 'auto') delete d.data.place; else d.data.place = place; }
  decoded.get(world)?.delete(designId); // battles decode the design afresh with the new orders
  const now = designOf(world, designId);
  return { ok: true, stance: now.stance, place: now.place || 'auto' };
}

// ---------------------------------------------------------------- time and events

/**
 * Accrue income and shipyard production up to game time t (ms). Doesn't process events: the
 * caller makes sure nothing is due before t (runWorld does).
 */
export function advanceTo(world, t, { rally = true } = {}) {
  const dt = t - world.clock;
  if (dt <= 0) return 0;
  let fresh = null; // ships just built at worlds with a rally point: Map(planet → { design: n })
  if (world.citizens) accrueCitizens(world, t);
  for (const p of world.planets) {
    if (p.owner === null) continue;
    if (!world.citizens) {
      const earned = (p.income * incomeMult(world, p.owner) * dt) / HOUR_MS;
      world.players[p.owner].credits += earned;
      noteIncome(world, p.owner, earned);
      noteEarn(world, p.owner, 'tax', earned);
    }
    let adm, admKnown = false; // 3.0: new ships fly with the world's admiral (looked up only when a shipyard has built: this runs every frame on the page)
    for (const y of p.yards) {
      if (y.next > t || yardIdle(y)) continue; // a shipyard being sold or changed has stopped building
      if (!admKnown) { admKnown = true; adm = world.admirals ? admiralOf(world, p)?.id : undefined; }
      const rounds = Math.floor((t - y.next) / YARD_MS) + 1, k = rounds * SHIPS_PER_BUILD * yardN(y);
      addShips(p, p.owner, y.design, k, undefined, adm);
      y.next += rounds * YARD_MS; y.built += k;
      noteBuilt(world, p.owner, k);
      if (rally && p.rally && !world.auto) {
        fresh ??= new Map();
        const m = fresh.get(p) || {};
        m[y.design] = (m[y.design] || 0) + k;
        fresh.set(p, m);
      }
    }
  }
  world.clock = t;
  return fresh ? sendToRally(world, fresh) : 0;
}

/**
 * 3.0: income from citizens up to t. Population is counted on a fixed grid (citizens.js census), so income is constant
 * between counts and the result doesn't depend on how time is split up (server ticks, the page's own clock).
 */
function accrueCitizens(world, t) {
  if (world.popTick === undefined) world.popTick = Math.floor(world.clock / POP_STEP_MS);
  let from = world.clock;
  for (let guard = 0; guard < 1e7; guard++) {
    const tc = nextCensusAt(world), until = Math.min(t, tc);
    if (until > from) {
      const h = (until - from) / HOUR_MS;
      for (const [pid, r] of citizenRateParts(world, (o) => incomeMult(world, o))) {
        const tax = r.tax * h, royalty = r.royalty * h, earned = tax + royalty;
        world.players[pid].credits += earned;
        noteIncome(world, pid, earned);
        noteEarn(world, pid, 'tax', tax); noteEarn(world, pid, 'royalty', royalty);
      }
      from = until;
    }
    if (tc > t) break;
    world.popTick++;
    census(world, world.popTick);
  }
}

// ---------------------------------------------------------------- rally points
// Owner, 12 Nov 2026 ("late game with so many ships being built it's hard to gather them"): a world
// can have a rally point, P.rally = { to, owner }, one of its owner's worlds or an ally's. Ships its
// shipyards build then leave for it at once, as one fleet per world (ships already there stay).
// They go round worlds the owner's side doesn't hold, like "Avoid worlds you don't hold", so new
// ships never wander into a fight on the way. While the world itself is under siege they stay to
// defend it. A rally point that stops being friendly (the world fell, an alliance ended) is cancelled
// the next time ships are built, and the ships stay home.

/** Is `to` a world `pid` may rally to? */
const rallyOk = (world, pid, to) => { const T = world.planets[to]; return !!T && T.owner !== null && allied(world, T.owner, pid); };

/** Set (or with to = null, clear) the rally point of one of your worlds. Returns { ok, error? }. */
export function setRally(world, pid, planetId, to) {
  const P = world.planets[planetId];
  if (!P || P.owner !== pid) return { ok: false, error: 'You can only set rally points on your own worlds.' };
  if (to === null) {
    if (!P.rally) return { ok: true };
    const old = world.planets[P.rally.to];
    delete P.rally;
    log(world, 'fleet', `${playerName(world, pid)}: new ships from ${P.name} stay there (rally point at ${old?.name ?? '?'} removed).`, { planet: P.id, players: [pid] });
    return { ok: true };
  }
  if (to === planetId) return { ok: false, error: 'Pick another world: new ships already stay here without a rally point.' };
  if (!rallyOk(world, pid, to)) return { ok: false, error: 'A rally point must be one of your worlds or an ally\'s.' };
  P.rally = { to, owner: pid };
  log(world, 'fleet', `${playerName(world, pid)}: new ships from ${P.name} will go to ${world.planets[to].name}.`, { planet: P.id, players: [pid] });
  return { ok: true };
}

/**
 * Point every one of your worlds that has a shipyard at `to` (or, with on = false, clear the rally
 * points that lead to `to`). Returns { ok, error?, n } (n = worlds changed).
 */
export function rallyAll(world, pid, to, on = true) {
  if (on && !rallyOk(world, pid, to)) return { ok: false, error: 'A rally point must be one of your worlds or an ally\'s.' };
  if (!world.planets[to]) return { ok: false, error: 'No such world.' };
  let n = 0;
  for (const P of world.planets) {
    if (P.owner !== pid || P.id === to) continue;
    if (on && P.yards.length && P.rally?.to !== to) { P.rally = { to, owner: pid }; n++; }
    if (!on && P.rally?.to === to) { delete P.rally; n++; }
  }
  if (n) log(world, 'fleet', on ? `${playerName(world, pid)}: new ships from ${n} world${n > 1 ? 's' : ''} will go to ${world.planets[to].name}.`
    : `${playerName(world, pid)} stopped rallying ${n} world${n > 1 ? 's' : ''} to ${world.planets[to].name}.`, { planet: to, players: [pid] });
  return { ok: true, n };
}

/** Send freshly built ships on to their worlds' rally points. Returns how many fleets left. */
function sendToRally(world, fresh) {
  let sent = 0;
  for (const [P, ships] of fresh) {
    const r = P.rally;
    if (!r) continue;
    if (r.owner !== P.owner) { delete P.rally; continue; } // the world changed hands
    const T = world.planets[r.to];
    if (!rallyOk(world, P.owner, r.to)) {
      delete P.rally;
      log(world, 'fleet', `${playerName(world, P.owner)}'s rally point at ${T?.name ?? '?'} is cancelled: it isn't their world or an ally's any more. New ships stay at ${P.name}.`, { planet: P.id, players: [P.owner] });
      continue;
    }
    if (world.sieges.some((sg) => sg.planet === P.id)) continue; // under attack: stay and defend
    const have = shipsAt(P, P.owner);
    const go = {};
    for (const [d, n] of Object.entries(ships)) { const k = Math.min(n, have[d] || 0); if (k > 0) go[d] = k; }
    if (!Object.keys(go).length) continue;
    const plan = previewFleet(world, P.id, r.to, go, { owner: P.owner, lanes: true, avoid: true });
    if (!plan.ok) continue; // e.g. a design too slow to leave: those ships stay
    for (const [d, n] of Object.entries(go)) P.garrison.find((s) => s.owner === P.owner && s.design === d).n -= n;
    tidyGarrison(P);
    const f = launch(world, P.owner, P.id, r.to, go, plan, false);
    f.rally = true;
    log(world, 'fleet', `${countShips(go)} new ship${countShips(go) > 1 ? 's' : ''} left ${P.name} for the rally point at ${T.name}, arriving in ${fmtHours(plan.hours)}.`, { planet: r.to, players: [P.owner] });
    sent++;
  }
  return sent;
}

/**
 * The next thing due at or before t, or null:
 *  { kind: 'job', job, at }      a shipyard sale or a defence order is finished
 *  { kind: 'fleet', fleet, at }  a fleet reaches the next world on its route
 *  { kind: 'siege', siege, at }  a siege's hold is over: the battle starts
 * At the same moment jobs go first (defences finished on time fight), then fleets, so a fleet
 * arriving exactly on time still joins the fight.
 */
export function dueEvent(world, t) {
  let ev = null;
  for (const j of world.jobs || []) {
    if (j.done > t) continue;
    if (!ev || j.done < ev.at || (j.done === ev.at && j.id < ev.job.id)) ev = { kind: 'job', job: j, at: j.done };
  }
  // 2.0: a world's build moment is an event, so the new ships leave at once (after jobs, before fleets).
  if (world.auto) for (const P of world.planets) {
    if (P.owner === null) continue;
    for (const y of P.yards) {
      if (yardIdle(y) || y.next > t) continue;
      if (!ev || y.next < ev.at || (y.next === ev.at && ev.kind === 'build' && P.id < ev.planet)) ev = { kind: 'build', planet: P.id, at: y.next };
    }
  }
  for (const f of world.fleets) {
    if (f.wait != null || f.next > t) continue;
    if (!ev || f.next < ev.at || (f.next === ev.at && (ev.kind === 'siege' || (ev.kind === 'fleet' && f.id < ev.fleet.id)))) ev = { kind: 'fleet', fleet: f, at: f.next };
  }
  for (const s of world.sieges) {
    if (s.startsAt > t) continue;
    if (!ev || s.startsAt < ev.at || (s.startsAt === ev.at && ev.kind === 'siege' && s.id < ev.siege.id)) ev = { kind: 'siege', siege: s, at: s.startsAt };
  }
  // A turn-taking lock running out (2 Dec 2026): ships it held set off at once (dispatch after every event).
  if (world.auto) {
    const ut = nextUnlock(world);
    if (ut <= t && (!ev || ut < ev.at)) ev = { kind: 'unlock', at: ut };
  }
  // 3.0 research finishing (research.js).
  const re = researchDue(world, t);
  if (re && (!ev || re.at < ev.at)) ev = re;
  // 3.0 trade: merchants setting off and trips coming home (trade.js).
  const te = tradeDue(world, t);
  if (te && (!ev || te.at < ev.at)) ev = te;
  // Bot players take a turn every BOT_EVERY_MIN (bots.js), after anything else due at that moment.
  const bt = botsDue(world);
  if (bt <= t && (!ev || bt < ev.at)) ev = { kind: 'bots', at: bt };
  // Auto build checks (autoBuild.js, 22 Dec 2026), after anything else due at that moment.
  const ab = autoBuildDue(world);
  if (ab <= t && (!ev || ab < ev.at)) ev = { kind: 'autob', at: ab };
  return ev;
}

/** Synchronous driver (server, tests): advance to t, resolving every event on the way. */
export function runWorld(world, t, resolveBattle) {
  for (let guard = 0; guard < 100000; guard++) {
    const ev = dueEvent(world, t);
    if (!ev) break;
    advanceTo(world, ev.at);
    const plan = planEvent(world, ev);
    applyEvent(world, ev, plan, plan.kind === 'battle' ? resolveBattle(plan.battle, plan) : null);
  }
  advanceTo(world, t);
}

// ---------------------------------------------------------------- fleets

const laneCache = new WeakMap();
const lanesOf = (world) => { let m = laneCache.get(world); if (!m) laneCache.set(world, (m = laneMap(world.lanes))); return m; };
/** Lane adjacency of this world: Map(planet id → Set of ids). */
export const worldLanes = (world) => lanesOf(world);

/**
 * Owner, 24 Nov 2026 ("two outside planets don't connect… I would like them to connect in my live game"):
 * the admin can join two worlds of a running galaxy with a new hyperlane. Refused if they're the same
 * world, already joined, or the lane would cross another lane or pass right by a third world (the same
 * rules as map generation, so the map stays readable). Worlds other than homes earn by their lanes, so
 * both get the new lane's income and map size (`planetIncome`, as generated maps do). Militia
 * garrisons are left as they are. Returns { ok, error? }.
 */
export function addLane(world, a, b) {
  const A = world.planets[a], B = world.planets[b];
  if (!Number.isInteger(a) || !Number.isInteger(b) || !A || !B) return { ok: false, error: 'No such world.' };
  if (a === b) return { ok: false, error: 'Pick two different worlds.' };
  if (world.lanes.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return { ok: false, error: `${A.name} and ${B.name} are already joined.` };
  const cross = world.lanes.find(([c, d]) => segmentsCross(A, B, world.planets[c], world.planets[d]));
  if (cross) return { ok: false, error: `That lane would cross the hyperlane ${world.planets[cross[0]].name} ↔ ${world.planets[cross[1]].name}.` };
  const near = world.planets.find((p) => p !== A && p !== B && pointSegDist(p, A, B) < PLANET_SPACING * 0.35);
  if (near) return { ok: false, error: `That lane would pass right by ${near.name}.` };
  world.lanes.push(a < b ? [a, b] : [b, a]);
  world.lanes.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  laneCache.delete(world); // routes and the fleet brain must see the new lane at once
  const deg = (id) => world.lanes.filter(([x, y]) => x === id || y === id).length;
  for (const P of [A, B]) if (!(P.home >= 0)) { P.income = planetIncome(deg(P.id)); P.size = Math.min(1, 0.5 + 0.1 * (deg(P.id) - 1)); }
  log(world, 'lane', `New hyperlane: ${A.name} ↔ ${B.name}.`, { planet: a });
  if (world.auto) dispatchAll(world); // ships waiting for a way to a target may have one now
  return { ok: true };
}

/** Slowest ship's battle speed in a { designId: n } set. */
export const fleetSpeed = (world, ships) => Math.min(...Object.keys(ships).filter((d) => ships[d] > 0).map((d) => world.designs[d].speed));

/** Worlds a player's fleet would have to fight its way past: anything not held by them or an ally. */
export function hostileWorlds(world, pid) {
  const out = new Set();
  for (const p of world.planets) if (!allied(world, p.owner, pid)) out.add(p.id);
  return out;
}

const routeOpts = (o) => (typeof o === 'boolean' ? { lanes: o, avoid: true, owner: undefined } : { lanes: o?.lanes ?? true, avoid: o?.avoid ?? true, owner: o?.owner });

/**
 * Route for a set of ships without sending them: { ok, error?, hours, legs, speed, stops }.
 * opts: { owner, lanes = true, avoid = true } — avoid: plan round worlds the owner's side doesn't hold (the fleet
 * stops at every world on its route, and has to fight any defenders it finds there).
 * stops: the worlds on the way (not the destination) that aren't yours or an ally's.
 */
export function previewFleet(world, from, to, ships, opts = {}) {
  const { lanes, avoid } = routeOpts(opts);
  let { owner } = routeOpts(opts);
  const ids = Object.keys(ships).filter((d) => ships[d] > 0);
  if (!ids.length) return { ok: false, error: 'Pick some ships to send.' };
  if (from === to) return { ok: false, error: 'They\'re already there.' };
  const fixed = ids.find((d) => world.designs[d].fixed);
  if (fixed !== undefined) return { ok: false, error: `${world.designs[fixed].name} is a defence: defences never leave their world.` };
  const slow = ids.filter((d) => world.designs[d].speed < MIN_FLEET_SPEED);
  if (slow.length) return { ok: false, error: `${world.designs[slow[0]].name} has no engines to speak of and can't leave its world.` };
  const speed = travelSpeed(fleetSpeed(world, ships));
  if (owner === undefined) owner = world.designs[ids[0]].owner;
  const hostile = hostileWorlds(world, owner);
  const r = planRoute(world.planets, lanesOf(world), from, to, speed, lanes, avoid ? hostile : null);
  const stops = r.legs.slice(0, -1).map((l) => l.to).filter((id) => hostile.has(id));
  return { ok: true, speed, ...r, stops };
}

/**
 * Send ships from a world's garrison. ships: { designId: n }; opts as previewFleet (a boolean is
 * read as `lanes`). Returns { ok, error?, fleet? }.
 */
export function sendFleet(world, pid, from, to, ships, opts = {}) {
  const pl = world.players[pid], P = world.planets[from];
  if (!pl || !P || !world.planets[to]) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (siegeHeld(world, P, pid)) return { ok: false, error: `A siege is under way at ${P.name}: your ships there can't leave until its battle is over.` };
  const have = shipsAt(P, pid);
  for (const [d, n] of Object.entries(ships)) {
    if (n < 0 || !Number.isInteger(n)) return { ok: false, error: 'Ship counts must be whole numbers.' };
    if (n > (have[d] || 0)) return { ok: false, error: `Only ${have[d] || 0} ${world.designs[d]?.name ?? 'ships'} at ${P.name}.` };
  }
  const clean = Object.fromEntries(Object.entries(ships).filter(([, n]) => n > 0));
  const plan = previewFleet(world, from, to, clean, { ...routeOpts(opts), owner: pid });
  if (!plan.ok) return plan;
  for (const [d, n] of Object.entries(clean)) P.garrison.find((s) => s.owner === pid && s.design === d).n -= n;
  tidyGarrison(P);
  const fleet = launch(world, pid, from, to, clean, plan, false);
  const T = world.planets[to];
  const via = plan.legs.length > 1 ? ` via ${plan.legs.length - 1} world${plan.legs.length > 2 ? 's' : ''}` : '';
  log(world, 'fleet', `${pl.name} sent ${countShips(clean)} ships from ${P.name} to ${T.name}${via}, arriving in ${fmtHours(plan.hours)}.`, { planet: to, players: [pid] });
  return { ok: true, fleet };
}

/**
 * Cut a fleet's route short (owner, 11 Nov 2026: fleets still can't be recalled, but a trip through
 * several worlds can be called off). It still finishes the leg it is on, so it arrives at its next
 * stop exactly as planned (and fights there if that world isn't its side's), then goes no further.
 * A fleet holding in a siege on the way stays in that siege and stops at that world afterwards.
 * Retreating fleets can't be stopped. Returns { ok, error?, stop }.
 */
export function stopFleet(world, pid, fleetId) {
  const f = world.fleets.find((x) => x.id === fleetId);
  if (!f || f.owner !== pid) return { ok: false, error: 'That isn\'t one of your fleets.' };
  if (f.retreat) return { ok: false, error: 'A retreating fleet can\'t change course.' };
  if (f.leg >= f.legs.length - 1) return { ok: false, error: 'It is already on its way to its last stop.' };
  const L = f.legs[f.leg], dest = world.planets[f.to], P = world.planets[L.to];
  f.legs = f.legs.slice(0, f.leg + 1);
  f.to = L.to;
  f.arrive = L.at;
  log(world, 'fleet', `${playerName(world, pid)} called off their fleet's trip to ${dest.name}: its ${countShips(f.ships)} ships will stop at ${P.name}.`, { planet: P.id, players: [pid] });
  return { ok: true, stop: P.id };
}

/**
 * Fleets move leg by leg: `leg` is the leg in flight and `next` the game time it ends. Each leg
 * records `at`, the time it ends, so the schedule never drifts.
 */
function launch(world, owner, from, to, ships, plan, retreat) {
  let h = 0;
  const legs = plan.legs.map((l, k) => { h += l.hours; return { ...l, at: world.clock + Math.round((k === plan.legs.length - 1 ? plan.hours : h) * HOUR_MS) }; });
  const fleet = { id: newId(world), owner, ships, from, to, legs, leg: 0, next: legs[0].at, wait: null, speed: plan.speed, retreat, depart: world.clock, arrive: legs[legs.length - 1].at };
  world.fleets.push(fleet);
  return fleet;
}

/** Bring a saved world up to date with the current rules (older saves had no per-leg stops). */
export function upgradeWorld(world) {
  for (const P of world.planets) { stackYards(P.yards); stackYards(P.myards); } // 25 Dec 2026: one record for all of a design (yards.js)
  // 17 Dec 2026: tolls no longer come out of a trip's pay (trade.js); trips already out when this went live pay in full too.
  for (const T of world.trips || []) if (T.profit > T.net) T.net = T.profit;
  // Colour swap (26 Nov 2026, owner): games already moved to the new colours by the first version of the remap
  // below trade four pairs of colours, once (world.colorFix). Worlds still on old colours have none of these, so
  // this changes nothing for them and the corrected RECOLOR below does the job. New games are made with the flag.
  if (!world.colorFix) {
    const sw = (c) => COLOR_SWAP[String(c || '').toLowerCase()];
    for (const pl of world.players) { const to = sw(pl.color); if (to) pl.color = to; }
    for (const r of world.final?.standings || []) { const to = sw(r.color); if (to) r.color = to; }
    world.colorFix = 1;
  }
  if ((world.colorFix || 0) < 2) {
    const sw = (c) => COLOR_SWAP2[String(c || '').toLowerCase()];
    for (const pl of world.players) { const to = sw(pl.color); if (to) pl.color = to; }
    for (const r of world.final?.standings || []) { const to = sw(r.color); if (to) r.color = to; }
    world.colorFix = 2;
  }
  // New player colours (26 Nov 2026): anyone on an old palette colour moves to the new one in the
  // same slot, unless another player already has it. Runs on every load; new colours aren't in the
  // old list, so it only ever changes a player once.
  for (const pl of world.players) {
    const to = RECOLOR[String(pl.color || '').toLowerCase()];
    if (to && !world.players.some((q) => q !== pl && String(q.color).toLowerCase() === to)) pl.color = to;
  }
  // Seats nobody has taken have no colour (15 Dec 2026); older saves gave them one, which kept it from being picked.
  for (const pl of world.players) if (pl.claimed === false) pl.color = NEUTRAL_COLOR;
  for (const r of world.final?.standings || []) { const to = RECOLOR[String(r.color || '').toLowerCase()]; if (to) r.color = to; }
  for (const f of world.fleets) {
    if (f.leg !== undefined) continue;
    let h = 0;
    f.legs = f.legs.map((l) => { h += l.hours; return { ...l, at: f.depart + Math.round(h * HOUR_MS) }; });
    f.legs[f.legs.length - 1].at = f.arrive;
    f.leg = f.legs.length - 1; // already under way: let it fly straight on as planned
    f.next = f.arrive;
  }
  for (const f of world.fleets) if (f.wait === undefined) f.wait = null;
  world.sieges ??= [];
  world.locks ??= [];
  // Locks run out after LOCK_HOURS (2 Dec 2026); older ones get theirs from when they were made.
  for (const l of world.locks) l.until ??= l.at + LOCK_HOURS * HOUR_MS;
  // One siege per world (Nov 2026, free-for-all battles): merge any extra sieges at a world into
  // the one that started first.
  world.sieges.sort((a, b) => a.startsAt - b.startsAt || a.id - b.id);
  for (const sg of [...world.sieges]) {
    const first = world.sieges.find((x) => x.planet === sg.planet);
    if (first === sg) continue;
    for (const id of sg.fleets) { const f = world.fleets.find((x) => x.id === id); if (f) f.wait = first.id; if (!first.fleets.includes(id)) first.fleets.push(id); }
    world.sieges.splice(world.sieges.indexOf(sg), 1);
  }
  world.proposals ??= [];
  world.vassals ??= {}; world.vassalAsks ??= []; // 25 Dec 2026: vassals
  world.exiles ??= []; // 22 Dec 2026: Purist Regime offers to send a species to another player's world
  world.jobs ??= []; // Nov 2026: selling shipyards and building defences take time
  // Nov 2026: every home world gets a hyperlane inward (some only had lanes along the rim).
  const newLanes = world.mapGen >= 2 ? [] : linkHomesInward(world.planets, world.lanes); // not on the 15 Dec 2026 maps: every home world there has the same number of lanes
  if (newLanes.length) {
    world.lanes.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (const [h, b] of newLanes) log(world, 'lane', `New hyperlane: ${world.planets[h].name} ↔ ${world.planets[b].name}.`, { planet: h });
  }
  if (!world.relations) {
    world.relations = {};
    for (const a of world.players) for (const b of world.players) if (a.id < b.id && a.team && a.team === b.team) world.relations[`${a.id}|${b.id}`] = 'ally';
  }
  // Block prices change in balance passes: keep each stored design's price in step with
  // blocks.js, so ship values in the panels and combat log match what a new shipyard for it
  // costs. Shipyards already bought keep what was paid for them.
  for (const d of Object.values(world.designs || {})) {
    try {
      const dd = decodeDesign(d.data);
      // 15 Dec 2026: mega thrusters became 2×2 units. A mega block that isn't part of a whole unit (the old one-block kind) becomes a
      // thruster, so the design stays valid.
      if (dd.cells.includes(BT.MEGA)) {
        let fixed = 0;
        for (const g of multiblockGroups(dd.cells, dd.w, dd.h)) if (g.type === BT.MEGA && !g.ok) for (const c of g.cells) { dd.cells[c] = BT.THRUSTER; fixed++; }
        if (fixed) d.data = encodeDesign(dd);
      }
      d.cost = d.fixed ? defensePrice(dd) : designCost(dd); d.worth = designCost(dd);
      // 8 Dec 2026: thrusters inside the hull no longer push, so the map speed follows the working ones; 9 Dec 2026: only the
      // ones pushing it forward (out the back) count for the map speed.
      if (!d.fixed && d.speed > 0) d.speed = moveStats(thrustInfo(dd.cells, dd.w, dd.h), dd.w).travel;
    } catch { /* keep the stored price */ }
    d.worth ??= d.cost;
  }
  // 13 Dec 2026: ready-made admirals' ships from level 7 up were too slow for their fleets (not enough thrusters fitted in
  // the back four columns of so big a hull); they get today's ready-made ship of their level (the same design if it is already).
  // 15 Dec 2026: thrusters stopped pushing through each other, so every level's ready-made ship was rebuilt: all of them get it.
  for (const A of Object.values(world.admirals || {}))
    if (!A.custom && world.players[A.owner]) { try { A.ship = readyShip(world, A.owner, A.level); } catch { /* keep his ship */ } }
  // Nov 2026: stats for the end-of-game screens. Games from before rebuild theirs from the log.
  if (!world.stats) backfillStats(world);
  backfillFeats(world); // 15 Dec 2026: the new honours' battle counts, from the battles still in the log
  for (const pl of world.players) playerStats(world, pl.id);
  // 12 Dec 2026: the Economy screen's money in and out; games from before count from now.
  if (!world.money) setupMoney(world);
  // 16 Nov 2026: victory became "one alliance holds every world"; a game already there ends on load.
  if (world.winner === null) checkPlayers(world);
  if (world.winner && !world.final) finalize(world);
  // 20 Dec 2026: pirates may no longer fight for the militia; orders given in the hour it was allowed are dropped.
  if (world.pirates) tidyPirates(world);
  world.version = 3;
  return world;
}


// ---------------------------------------------------------------- 2.0: the fleet brain
//
// Owner, 18 Nov 2026 (version 2.0: "the game plays itself between visits"). Players don't command
// fleets. In a world with `auto` set:
//  - Every ship that can fly leaves the world it's at, unless that world is PINNED for it: an enemy
//    fleet is heading there, or an enemy is besieging it. Pinned ships stay and defend. Nothing else
//    ever sits at a world (defences and militia don't move). dispatchAll() runs after every event.
//  - Fleets move ONE HYPERLANE HOP at a time and decide again at every world before leaving it
//    (owner: "every time, before a fleet leaves a planet, recalculate the nearest enemy").
//  - Where to: the fleet's goal if it has one (ships leaving a world from its garrison take that
//    world's destination, P.dest, set by its owner), else the NEAREST TARGET along the hyperlanes:
//    a world not held by the player or an ally (an enemy's or militia's), or a friendly world an
//    enemy fleet is heading to or besieging (go and defend it). The search only passes through
//    friendly worlds; an enemy world on the way is itself the nearest target. Reaching its goal
//    clears it, and the fleet seeks from there.
//  - Hostile worlds are fought as in 1.0 (siege, 90-minute hold, battle). Beaten fleets fall back
//    to a friendly neighbour along a lane, or through normal space if there is none, then seek again.
//  - Tie-break (owner: no 1.0 "swap"): two enemy fleets leaving at the same moment to fly at each
//    other's worlds along the same lane: the one that would arrive later turns back. (Pinning stops
//    every other swap: a world with an enemy fleet heading to it launches nothing.)
//  - Orders are kept (owner, 18 Nov 2026): ships waiting at a world (pinned, or waiting for a siege,
//    below) keep their fleet's goal in their garrison stack (`goal`), not the world's destination.
//    Ships fighting side by side split up again afterwards: one fleet per goal.
//  - No arriving late to a siege (owner): a fleet doesn't set off for a world with a siege under
//    way unless it gets there before the battle starts. (Else its stream of late fleets would keep
//    the defender pinned, and it could never strike back.) A fleet with no orders of its own (none
//    given, or it has reached its destination) goes for the nearest target it CAN reach in time
//    instead, and only waits if there is none (owner, 18 Nov 2026: "it should redirect unless it is
//    still completing its order to go to a specific planet"); a fleet heading for its destination waits.
//  - Fleets already on their way when a siege starts there turn back if they'd arrive after its
//    battle starts (turnBackLate), and wait at the world they came from.
//  - After a battle the world's holder moves first (dispatchAll's `first`): a successful defender
//    strikes back before the attacker's waiting fleets go again, and the tie-break never turns
//    those first movers back.

/** Designs at a world that can fly (not defences, real engines). */
const canFly = (world, d) => { const D = world.designs[d]; return !!D && !D.fixed && D.speed >= MIN_FLEET_SPEED; };

/**
 * Is an enemy of `who` heading to world P (its next stop) to attack it, or besieging it? A fleet only
 * attacks a world whose holder it isn't allied with: one allied with P's holder lands there as a guest
 * and nothing is fought, even if it's at war with `who` (owner, 27 Nov 2026: a shared ally's world is
 * neutral ground; before, two enemies who were both allied with its holder kept each other's ships
 * waiting there and drew each other's fleets in to "defend" it).
 */
export function pinned(world, P, who, ignore = null) {
  for (const f of world.fleets) {
    if (f.wait != null || ignore?.includes(f)) continue;
    const L = f.legs[f.leg];
    if (L && L.to === P.id && hostile(world, f.owner, who) && hostile(world, f.owner, P.owner) && countShips(f.ships)) return true;
  }
  return siegeAt(world, P.id).some((s) => siegeFleets(world, s).some((f) => hostile(world, f.owner, who) && countShips(f.ships)));
}

/** A friendly world (to `who`) that needs defending: an enemy fleet heading there or besieging it. */
const underThreat = (world, P, who) => allied(world, P.owner, who) && pinned(world, P, who);

// ---- Turn-taking (owner, 19 Nov 2026). When a player's world beats off an attack, the attackers'
// world can't attack it again until the defending world attacks back: "planet 1 attacks planet 2,
// planet 1 cannot attack again till planet 2 attacks planet 1". Planet 1 can still attack planet 3,
// planet 3 can still attack planet 2, and if either world changes hands the lock is gone (capture).
// Without it a neighbour launching every 90 minutes kept the defender pinned for good, so it never
// struck back. Not against militia (it never attacks, so a lock would never lift).
// Since 2 Dec 2026 a lock also runs out after LOCK_HOURS (owner: a world that never struck back stayed
// safe for good); the 'unlock' event drops it then, and fleets held by it set off at once.
// world.locks: [{ from, to, by, def, at, until }]: `by`'s fleets at world `from` may not attack world `to` (held by `def`) before `until`.

/** Record the lock after `f` (owner `by`) was beaten off at P. */
function addLock(world, f, P) {
  const from = f.legs[f.leg]?.from;
  if (from == null || from === P.id || P.owner === null || f.owner === null) return;
  world.locks ??= [];
  if (!world.locks.some((l) => l.from === from && l.to === P.id && l.by === f.owner)) world.locks.push({ from, to: P.id, by: f.owner, def: P.owner, at: world.clock, until: world.clock + LOCK_HOURS * HOUR_MS });
}

/** A fleet of `who` from world `from` attacks P: that's planet 2 striking back, so planet 1 may attack it again. */
function liftLocks(world, from, P, who) {
  if (world.locks?.length) world.locks = world.locks.filter((l) => !(l.from === P.id && l.to === from && l.def === who));
}

/** May `who`'s fleets at world `from` not attack world `to`? */
const lockOn = (world, l) => !(l.until <= world.clock);
export const isLocked = (world, from, to, who) => !!world.locks?.some((l) => l.from === from && l.to === to && l.by === who && lockOn(world, l));

/** The locks on `who`'s fleets: [{ from, to }]. */
export const locksOf = (world, who) => (world.locks || []).filter((l) => l.by === who && lockOn(world, l));

/** When the next turn-taking lock runs out (Infinity if none). */
export const nextUnlock = (world) => (world.locks || []).reduce((m, l) => Math.min(m, l.until ?? Infinity), Infinity);

/** Drop the locks that have run out. */
function dropExpiredLocks(world) {
  if (world.locks?.length) world.locks = world.locks.filter((l) => lockOn(world, l));
}

/**
 * Where a fleet of `who` at world `from` goes next: { hop, target } or null (nothing to do).
 * goal: a world to head for (any world), or null to seek the nearest target. Hyperlanes only.
 */
export function nextHop(world, from, who, goal = null, ships = null, foe = undefined) {
  const planets = world.planets, adj = lanesOf(world), n = planets.length;
  if (goal !== null && planets[goal] && atPeace(world, planets[goal].owner, who)) goal = null; // 3.0: never head for a peaceful player's world
  // Seeking with ships known (owner, 18 Nov 2026): skip any target with a siege whose battle starts
  // before these ships could get there, and go for the nearest one they can reach in time instead.
  // (A fleet heading for its own goal doesn't redirect: it waits, see lateForSiege.)
  const ls = goal === null && ships && countShips(ships) ? laneSpeed(travelSpeed(fleetSpeed(world, ships))) : 0;
  const tooLate = (id, dist) => { if (!ls) return false; const sg = siegeAt(world, id)[0]; return !!sg && world.clock + Math.round((dist / ls) * HOUR_MS) > sg.startsAt; };
  // But waiting can beat a long trip (owner, 19 Nov 2026: a fleet late for a battle next door flew off
  // to a front line across the galaxy, then turned back when the battle ended; "it should have
  // waited"). A target whose battle we'd miss still counts, as the time until that battle starts plus
  // the trip there (as a lane distance at these ships' speed). The nearest by that measure wins; if
  // it's one of those, the ships wait (null) and decide again when the battle is over.
  const waitDist = (id) => (Math.max(0, siegeAt(world, id)[0].startsAt - world.clock) / HOUR_MS) * ls;
  let lateBest = Infinity, lateT = -1;
  const d = (a, b) => Math.hypot(planets[a].x - planets[b].x, planets[a].y - planets[b].y);
  const best = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  best[from] = 0;
  // 3.0 "fight a player" orders (foe): only that player's worlds are targets.
  const isTarget = (id) => (goal !== null ? id === goal : foe !== undefined ? planets[id].owner === foe : hostile(world, planets[id].owner, who) || underThreat(world, planets[id], who));
  let found = -1, blocked = false;
  const locks = locksOf(world, who);
  const locked = locks.length ? new Set(locks.map((l) => l.from * 100000 + l.to)) : null;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && best[i] < Infinity && (u < 0 || best[i] < best[u] || (best[i] === best[u] && i < u))) u = i;
    if (u < 0 || best[u] >= lateBest) break; // waiting for a battle we'd miss is quicker than anything left
    done[u] = 1;
    // A world whose battle we'd miss is not a way through; as a target it counts as wait + trip.
    if (u !== from && tooLate(u, best[u])) { if (isTarget(u) && best[u] + waitDist(u) < lateBest) { lateBest = best[u] + waitDist(u); lateT = u; } continue; }
    if (u !== from && isTarget(u)) { found = u; break; }
    // Seeking only passes through friendly worlds (a hostile one is a target itself). A fleet with a
    // goal goes straight through, fighting whatever is on the way.
    // 3.0 "fight a player" orders go through anything on the way to that player's nearest world, like a goal.
    if (u !== from && goal === null && foe === undefined && !allied(world, planets[u].owner, who)) continue;
    if (u !== from && u !== goal && atPeace(world, planets[u].owner, who)) continue; // 3.0: never through a peaceful player's world
    for (const v of adj.get(u) || []) {
      if (done[v]) continue;
      // Turn-taking: no attack along a locked lane (it's fine to go there once the world is friendly).
      if (locked?.has(u * 100000 + v) && !allied(world, planets[v].owner, who)) { blocked = true; continue; }
      const c = best[u] + d(u, v);
      if (c < best[v] - 1e-9) { best[v] = c; prev[v] = u; }
    }
  }
  // A destination the locks cut off, or one no hyperlane reaches (a late player's world before the admin
  // links it, 26 Nov 2026): seek the nearest target instead (fleets never sit and wait).
  if (found < 0 && (goal !== null || foe !== undefined)) return nextHop(world, from, who, null, ships);
  // Waiting for a battle wins: move up along friendly worlds to the one next to it and wait there
  // (owner, 19 Nov 2026: fleets waited 2 or 3 worlds away; "they may as well keep moving towards the
  // fight then wait"). Already next to it: wait here (null).
  if (found < 0 && lateT >= 0) {
    let hop = lateT;
    while (prev[hop] !== from) hop = prev[hop];
    return hop === lateT ? null : { hop, target: lateT };
  }
  if (found < 0) return null;
  let hop = found;
  while (prev[hop] !== from) hop = prev[hop];
  return { hop, target: found };
}

/** One hyperlane leg from `from` to its neighbour `to` for these ships: a plan like previewFleet's. */
function lanePlan(world, from, to, ships) {
  const speed = travelSpeed(fleetSpeed(world, ships)), A = world.planets[from], B = world.planets[to];
  const hours = Math.hypot(A.x - B.x, A.y - B.y) / laneSpeed(speed);
  return { ok: true, speed, hours, legs: [{ from, to, lane: true, hours }], stops: [] };
}

/**
 * Tie-break before `who` leaves `from` for its neighbour `to`, taking `hours`: an enemy fleet that
 * left `to` for `from` this very moment along the same lane is pinning `from`. The one arriving
 * later turns back. Returns true if this fleet may go (the other one, if any, was turned back).
 */
function settleSwap(world, who, from, to, hours) {
  const rivals = world.fleets.filter((f) => f.wait == null && f.depart === world.clock && f.legs.length === 1 && f.leg === 0
    && f.from === to && f.legs[0].to === from && f.legs[0].lane && hostile(world, f.owner, who) && !f.retreat && f.won == null && f.turned == null);
  if (!rivals.length) return false;
  if (rivals.some((f) => f.first === world.clock)) return false; // they hold the world where a battle just ended: they go first
  const mine = world.clock + Math.round(hours * HOUR_MS);
  if (rivals.some((f) => f.next <= mine)) return false; // they get there first (ties: whoever left first keeps going)
  // We'd arrive first, so they turn back, but only if nothing else pins `from` (else we stay too,
  // and so do they).
  if (pinned(world, world.planets[from], who, rivals)) return false;
  const T = world.planets[to];
  for (const f of rivals) parkFleet(world, f, T);
  return true;
}

/** Put a fleet (new or existing) on one lane leg from P to hop. */
function setOff(world, f, who, P, hop, ships, goal, speedShips = ships) {
  const plan = lanePlan(world, P.id, hop, speedShips); // speedShips: with an admiral's flagship (3.0)
  if (!f) { f = launch(world, who, P.id, hop, ships, plan, false); f.goal = goal; return f; }
  const at = world.clock + Math.round(plan.hours * HOUR_MS);
  Object.assign(f, { from: P.id, to: hop, legs: [{ ...plan.legs[0], at }], leg: 0, next: at, wait: null, speed: plan.speed, retreat: false, depart: world.clock, arrive: at, goal, turned: null });
  return f;
}

/**
 * A siege has just started at s.planet (owner, 18 Nov 2026): every fleet already on its way there
 * that would only arrive after the battle starts turns back to the world it came from, then waits
 * there like any other fleet that would be late. Retreating fleets carry on. It turns round where it
 * is: the way back takes as long as it has flown so far.
 */
function turnBackLate(world, s) {
  const X = world.planets[s.planet];
  for (const f of world.fleets) {
    if (f.wait != null || f.retreat || f.won != null || f.legs.length !== f.leg + 1) continue; // (`won`: the world it left is someone else's, no way back: wonElsewhere)
    const L = f.legs[f.leg];
    if (L.to !== X.id || f.next <= s.startsAt) continue;
    const flown = Math.max(0, world.clock - (L.at - L.hours * HOUR_MS));
    const at = world.clock + Math.round(flown);
    // A leg from X back to where it came from, timed so the fleet is exactly where it is now.
    Object.assign(f, { from: X.id, to: L.from, legs: [{ from: X.id, to: L.from, lane: L.lane, hours: L.hours, at }], leg: 0, next: at, arrive: at, depart: world.clock, turned: X.id });
    if (f.adm && world.admirals?.[f.adm]) noteAdmiral(world, world.admirals[f.adm], 'turned', { from: X.id, back: L.from });
    log(world, 'fleet', `${countShips(f.ships)} of ${playerName(world, f.owner)}'s ships turned back to ${world.planets[L.from].name}: they would have reached ${X.name} after its battle started.`, { planet: L.from, players: [f.owner] });
  }
}

/** Would ships leaving now reach `hop` only after a battle there has started? (Then they wait.) */
function lateForSiege(world, P, hop, ships) {
  const sg = siegeAt(world, hop)[0];
  if (!sg) return false;
  return world.clock + Math.round(lanePlan(world, P.id, hop, ships).hours * HOUR_MS) > sg.startsAt;
}

/**
 * Why ships of `who` at world P (with this goal, null = the nearest enemy) aren't leaving now, or
 * null if they would go: 'nothing' (no target left), 'siege' (they'd reach the next world after its
 * battle has started), 'pinned' (an enemy fleet is heading here). Doesn't change anything.
 */
export function holdReason(world, P, who, ships, goal = null) {
  if (siegeHeld(world, P, who)) return 'held';
  const g = goal === P.id ? null : goal;
  const next = nextHop(world, P.id, who, g, ships);
  if (!next) return g === null && nextHop(world, P.id, who, null) ? 'siege' : 'nothing';
  if (lateForSiege(world, P, next.hop, ships)) return 'siege';
  if (pinned(world, P, who)) return 'pinned';
  return null;
}

/** Can ships of `who` leave P for `hop` now (not late for a siege there; not pinned, or the tie-break lets them)? */
function mayLeave(world, who, P, hop, ships) {
  if (siegeHeld(world, P, who)) return false; // 18 Dec 2026: nobody with an enemy there leaves once a siege has started
  if (lateForSiege(world, P, hop, ships)) return false;
  if (!pinned(world, P, who)) return true;
  return settleSwap(world, who, P.id, hop, lanePlan(world, P.id, hop, ships).hours);
}

/** A fleet reached a friendly world: carry on (deciding again where to), or stay if it's pinned. */
function moveOn(world, f, P) {
  if (world.admirals && f.adm) { parkFleet(world, f, P); return; } // 3.0: the admiral decides at dispatch
  if (f.goal === P.id) f.goal = null;
  const next = countShips(f.ships) ? nextHop(world, P.id, f.owner, f.goal ?? null, f.ships) : null;
  if (next && mayLeave(world, f.owner, P, next.hop, f.ships)) { setOff(world, f, f.owner, P, next.hop, f.ships, f.goal ?? null); return; }
  // Stays (pinned, waiting for a siege, or nothing to do): its ships wait here with their orders.
  dropFleet(world, f);
  for (const [d, n] of Object.entries(f.ships)) addShips(P, f.owner, d, n, f.goal ?? null);
}

/**
 * Send every ship that can fly and isn't held back on its way (runs after every event in an auto
 * world). One fleet per player and goal: ships built here take the world's destination, ships
 * waiting here keep their own. `first`: a world whose ships go before everyone else's (and can't
 * be turned back by the tie-break), used after a battle there.
 */
export function dispatchAll(world, first = null) {
  // Go round again while the last round sent anything (owner, 22 Nov 2026): a fleet leaving a world
  // later in the round can free ships at a world already passed (it no longer pins it, or the
  // tie-break turned it back), and those ships used to wait for the next event, sometimes minutes.
  // A round that sends nothing ends it; the cap is only a safety net.
  let sent = 0;
  for (let round = 0; round < DISPATCH_ROUNDS; round++) {
    const n = world.admirals ? admiralRound(world, first) : dispatchRound(world, first);
    sent += n;
    if (!n) break;
  }
  return sent;
}
const DISPATCH_ROUNDS = 8;

function dispatchRound(world, first) {
  let sent = 0;
  const order = first === null ? world.planets : [world.planets[first], ...world.planets.filter((P) => P.id !== first)];
  for (const P of order) {
    const flyers = P.garrison.filter((g) => g.n > 0 && g.owner !== null && canFly(world, g.design));
    if (!flyers.length) continue;
    // Group by player and where they're going.
    const groups = new Map();
    for (const g of flyers) {
      if (!allied(world, P.owner, g.owner)) continue; // guests on a world that turned hostile are sent home elsewhere
      let goal = g.goal === undefined ? (P.owner === g.owner && P.dest ? P.dest.to : null) : g.goal;
      if (goal === P.id) goal = null;
      const key = `${g.owner}|${goal}`;
      if (!groups.has(key)) groups.set(key, { owner: g.owner, goal, stacks: [] });
      groups.get(key).stacks.push(g);
    }
    let changed = false;
    for (const grp of groups.values()) {
      const ships = {};
      for (const g of grp.stacks) ships[g.design] = (ships[g.design] || 0) + g.n;
      const next = nextHop(world, P.id, grp.owner, grp.goal, ships);
      if (!next || !mayLeave(world, grp.owner, P, next.hop, ships)) continue;
      for (const g of grp.stacks) g.n = 0;
      changed = true;
      const f = setOff(world, null, grp.owner, P, next.hop, ships, grp.goal);
      if (P.id === first) f.first = world.clock;
      sent++;
    }
    if (changed) tidyGarrison(P);
  }
  return sent;
}

/** 2.0 retreat: a friendly lane neighbour (where it came from first), else the nearest friendly world through normal space. */
function autoRetreatTarget(world, fleet, here) {
  const near = [...(lanesOf(world).get(here.id) || [])].filter((id) => allied(world, world.planets[id].owner, fleet.owner));
  if (near.includes(fleet.from)) return fleet.from;
  const dist = (p) => Math.hypot(p.x - here.x, p.y - here.y);
  const pick = (ids) => ids.map((id) => world.planets[id]).sort((a, b) => dist(a) - dist(b) || a.id - b.id)[0]?.id ?? null;
  if (near.length) return pick(near);
  // Through normal space: not to a world no hyperlane reaches (a late player's home before the admin
  // links it), where the ships would be stuck, unless there's nowhere else.
  const lanes = lanesOf(world), friends = world.planets.filter((p) => p.id !== here.id && allied(world, p.owner, fleet.owner));
  const linked = friends.filter((p) => lanes.get(p.id)?.size);
  return pick((linked.length ? linked : friends).map((p) => p.id));
}

/** Route for a retreat to `back`: one lane leg to a neighbour, else a straight flight through normal space. */
export function retreatPlan(world, who, from, back, ships) {
  const ids = Object.keys(ships).filter((d) => ships[d] > 0);
  if (!ids.length || ids.some((d) => !canFly(world, d))) return { ok: false };
  if ((lanesOf(world).get(from) || new Set()).has(back)) return lanePlan(world, from, back, ships);
  const base = travelSpeed(fleetSpeed(world, ships));
  const speed = world.auto ? laneSpeed(base) * SPACE_VS_LANE : base; // 2.0: normal space at lane speed (SPACE_VS_LANE)
  return { ok: true, speed, ...planRoute(world.planets, lanesOf(world), from, back, speed, false), stops: [] };
}

/**
 * Set (to = null: clear) where new fleets from one of your worlds go (2.0, replaces rally points).
 * Any world but itself, friendly or not. Returns { ok, error? }.
 */
export function setDestination(world, pid, planetId, to) {
  const P = world.planets[planetId];
  if (!P || P.owner !== pid) return { ok: false, error: 'You can only set destinations for your own worlds.' };
  if (to === null || to === undefined) {
    if (!P.dest) return { ok: true };
    const old = world.planets[P.dest.to];
    delete P.dest;
    log(world, 'fleet', `${playerName(world, pid)}: fleets from ${P.name} now go for the nearest enemy (destination ${old?.name ?? '?'} removed).`, { planet: P.id, players: [pid] });
    return { ok: true };
  }
  if (!world.planets[to]) return { ok: false, error: 'No such world.' };
  if (to === planetId) return { ok: false, error: 'Pick another world.' };
  if (atPeace(world, world.planets[to].owner, pid)) return { ok: false, error: `You're at peace with ${playerName(world, world.planets[to].owner)}.` };
  P.dest = { to, owner: pid };
  log(world, 'fleet', `${playerName(world, pid)}: fleets from ${P.name} will head for ${world.planets[to].name}.`, { planet: P.id, players: [pid] });
  return { ok: true };
}

/** Point every one of your worlds at `to` (on), or clear those pointing at it (on = false). Returns { ok, n }. */
export function destinationAll(world, pid, to, on = true) {
  if (!world.planets[to]) return { ok: false, error: 'No such world.' };
  let n = 0;
  for (const P of world.planets) {
    if (P.owner !== pid || P.id === to) continue;
    if (on && P.dest?.to !== to) { P.dest = { to, owner: pid }; n++; }
    if (!on && P.dest?.to === to) { delete P.dest; n++; }
  }
  if (n) log(world, 'fleet', on ? `${playerName(world, pid)}: fleets from ${n} world${n > 1 ? 's' : ''} will head for ${world.planets[to].name}.`
    : `${playerName(world, pid)}: ${n} world${n > 1 ? 's' : ''} stopped sending fleets to ${world.planets[to].name}.`, { planet: to, players: [pid] });
  return { ok: true, n };
}

// ---------------------------------------------------------------- 3.0: admirals
//
// Owner, 7 Dec 2026 (version 3.0: "too many fleets late game and my players wanted special ships"):
//  - Each world gets an ADMIRAL when its holder builds the first shipyard there. He has a name (the
//    player can rename him) and commands a special ship, his flagship: free, a ready-made design worth
//    flagshipBudget(level) (10,000 cr at level 1), which the player can redesign at any time up to that.
//  - Ships built at a world fly with its admiral (garrison stacks and fleets carry `adm`) and can't
//    leave without him: one fleet per world. Ships built while he's away wait at home and defend it.
//  - The admiral is run by the computer: with no orders he goes for the nearest enemy (the 2.0 fleet
//    brain: one hyperlane hop at a time, pinned, turn-taking, no arriving late, the tie-break, all kept:
//    owner, 7 Dec 2026). Players can order him to attack a world, defend a world, fight a player, or come home.
//  - If his ship is destroyed in a battle it teleports out (he never dies). If his fleet wins anyway he
//    carries on as if it had survived. If his fleet is beaten (his ship alive or not) he retreats home
//    along friendly hyperlanes with whatever survived, gathers the ships built there meanwhile and leaves again.
//  - If his home world is taken and his fleet is then beaten (or he's at home when it falls), the whole
//    fleet is gone. The new holder gets an admiral of their own with their first shipyard there; if the
//    old holder takes it back, the old admiral returns (name, level and ship) with their first shipyard.
//  - He levels up as his fleet destroys ships: 200,000 cr for level 2, then 400,000 more for level 3, and
//    so on (levelFor), each level doubling his ship's value and, from level 2, adding 5% to his fleet's damage and health and his world's income (9 Dec 2026, see admiralBonus).
// world.admirals = { [id]: { id, owner, planet (home), name, total (cr destroyed), level, ship (design id),
//   custom (player's own design), dflt (custom ship is the player's default for the level), at (world he's parked at, or null), fleet (fleet id while flying),
//   order { kind: 'none' | 'attack' | 'defend' | 'player', to }, recall, active } }

export const ADMIRAL_ORDERS = ['none', 'attack', 'defend', 'player'];
const FIRST_NAMES = ['Aldric', 'Bram', 'Cassius', 'Dario', 'Edmund', 'Fenn', 'Gideon', 'Hale', 'Ivo', 'Jarek', 'Kasimir', 'Lio', 'Magnus', 'Nils', 'Osric', 'Pell',
  'Quentin', 'Roderick', 'Soren', 'Tobias', 'Ulric', 'Viktor', 'Wendell', 'Xander', 'Yusuf', 'Zeno', 'Arlo', 'Benedikt', 'Corin', 'Dmitri', 'Emeric', 'Falk'];
const LAST_NAMES = ['Ashdown', 'Blackwell', 'Corvane', 'Draymoor', 'Eskelund', 'Farrow', 'Graves', 'Halloran', 'Ironwood', 'Jessup', 'Kestrel',
  'Lockhart', 'Marlowe', 'Northcott', 'Okonkwo', 'Prowse', 'Quill', 'Redfern', 'Starling', 'Thorne', 'Underhill', 'Vance', 'Whitlock',
  'Yorke', 'Zellner', 'Achterberg', 'Brightwater', 'Castellan', 'Dunmore', 'Everhart', 'Falkner', 'Goss'];

// The admirals' journal (balance data; owner, 18 Dec 2026: "admirals not going the way they should… if you need different
// information in the balance data make that change too"). The server asks to be told of every admiral's move in the live world
// (traceAdmirals) and writes each as one line of its balance file; nothing is kept in the world, sent to players or noted for
// copies of the world (look-ahead, tools). What a line holds: src/world/balance.js.
const admiralTrace = new WeakMap();
export function traceAdmirals(world, fn) { if (fn) admiralTrace.set(world, fn); else admiralTrace.delete(world); }
function noteAdmiral(world, A, what, extra) {
  const fn = admiralTrace.get(world);
  if (fn) try { fn({ kind: 'admiral', v: 1, t: world.clock, what, a: A.id, o: A.owner, ...extra }); } catch { /* statistics never stop the game */ }
}

/**
 * For the hourly balance snapshot: every admiral parked with ships, where and why he isn't moving ('leaving' = he would go
 * now): [{ a, at, why, n (ships), v (credits he leads), home (credits of ships waiting for him at home), order, recall }].
 */
export function admiralStates(world) {
  const out = [];
  for (const A of Object.values(world.admirals || {})) {
    if (!A.active || A.at === null) continue;
    const ships = admiralShips(world, A), n = countShips(ships);
    if (!n) continue;
    const home = Math.round(fleetValue(world, waitingFor(world, A)));
    out.push({ a: A.id, o: A.owner, at: A.at, why: admiralWaits(world, A) ?? 'leaving', n, v: Math.round(fleetValue(world, ships)), ...(home ? { home } : {}), ...(A.order?.kind && A.order.kind !== 'none' ? { order: A.order.kind, to: A.order.to } : {}), ...(A.recall ? { recall: true } : {}) });
  }
  return out;
}

/** The admiral leading world P's ships for `owner` (its holder by default) right now, or null. */
export function admiralOf(world, P, owner = P.owner) {
  if (!world.admirals || owner === null || owner === undefined) return null;
  for (const A of Object.values(world.admirals)) if (A.planet === P.id && A.owner === owner && A.active) return A;
  return null;
}

/** Every admiral a player has (active ones first). */
export const admiralsOf = (world, pid) => Object.values(world.admirals || {}).filter((A) => A.owner === pid).sort((a, b) => b.active - a.active || a.planet - b.planet);

export { admiralBonus, speciesCount, commonwealthBonus };

/** How much stronger an admiral's bonuses make his fleet in a fight (Lanchester: strength ∝ damage × health, so value × √). */
export const admiralPower = (world, A) => { const b = admiralBonus(world, A); return Math.sqrt((1 + b.dmg) * (1 + b.hp)); };

/**
 * Strategic worlds (owner, 9 Dec 2026: "My friend wanted strategic planets to fight over… some planets to give admirals created
 * there buffs like extra percentage damage to ships or health or income"): about BOON_SHARE of the worlds that aren't spawn points
 * (at least one of each kind) get a boon (P.boon, a BOONS key) that the admiral raised there keeps for good. They go on contested
 * ground: never next to a spawn point, preferring worlds about as far (in hyperlanes) from two spawn points, and never next to
 * each other. New games only; own seeded draws, so nothing else about the galaxy changes.
 */
export const BOON_SHARE = 0.15;
function setupBoons(world) {
  const r = mulberry32(hash32(world.seed * 7919 + 77)), P = world.planets, n = P.length;
  const adj = Array.from({ length: n }, () => []);
  for (const [a, b] of world.lanes) { adj[a].push(b); adj[b].push(a); }
  const homes = P.filter((p) => p.home >= 0).map((p) => p.id);
  const hops = homes.map((h) => { // hyperlane hops from each spawn point
    const d = new Array(n).fill(Infinity); d[h] = 0; const q = [h];
    for (let k = 0; k < q.length; k++) for (const v of adj[q[k]]) if (d[v] === Infinity) { d[v] = d[q[k]] + 1; q.push(v); }
    return d;
  });
  const near = (id) => hops.map((d) => d[id]).sort((a, b) => a - b);
  let cands = P.filter((p) => !(p.home >= 0) && near(p.id)[0] >= 2);
  if (cands.length < BOON_KEYS.length) cands = P.filter((p) => !(p.home >= 0));
  const want = Math.min(cands.length, Math.max(BOON_KEYS.length, Math.round(P.filter((p) => !(p.home >= 0)).length * BOON_SHARE)));
  const scored = cands.map((p) => { const d = near(p.id); return { p, s: (d.length > 1 && d[1] < Infinity ? d[1] - d[0] : 3) + r() * 1.5 }; }).sort((a, b) => a.s - b.s || a.p.id - b.p.id);
  const kinds = BOON_KEYS.slice();
  for (let i = kinds.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  const chosen = new Set();
  for (const pass of [0, 1]) for (const { p } of scored) { // second pass: next to another boon allowed, if the map is small
    if (chosen.size >= want) break;
    if (chosen.has(p.id) || (pass === 0 && adj[p.id].some((v) => chosen.has(v)))) continue;
    chosen.add(p.id);
  }
  let k = 0;
  for (const id of [...chosen].sort((a, b) => a - b)) P[id].boon = kinds[k++ % kinds.length];
}

/**
 * Battle groups of admirals in the battle (their flagship's group is there) get his damage and health bonus (dmgK, hpK): his
 * ship, his fleet and his ships parked with him. Groups of an admiral who isn't in it (ships waiting at his home while he's
 * away) and defences get none. Changes `groups` in place.
 */
export function applyAdmiralBonuses(world, groups) {
  if (!world.admirals) return;
  const here = new Map();
  for (const g of groups) if (g.flag !== undefined && world.admirals[g.flag]) here.set(g.flag, admiralBonus(world, world.admirals[g.flag]));
  for (const g of groups) {
    const b = g.fixed || g.adm === undefined ? null : here.get(g.adm);
    if (b && (b.dmg > 0 || b.hp > 0)) { g.dmgK = 1 + b.dmg; g.hpK = 1 + b.hp; }
  }
}

/** The ready-made flagship of a level, stored as one of the player's designs. */
function readyShip(world, pid, level) {
  const id = registerDesign(world, pid, makeFlagship(level));
  world.designs[id].flagship = true;
  return id;
}

/** The ships an admiral flies with, plus his flagship (for speeds: a fleet goes at its slowest ship). */
const armada = (A, ships) => ({ ...ships, [A.ship]: (ships[A.ship] || 0) + 1 });

/** A new admiral's name, from the world's seed (same in the page and on the server). */
function admiralName(world) {
  const taken = new Set(Object.values(world.admirals).map((A) => A.name));
  const r = mulberry32(hash32(world.seed * 4049 + Object.keys(world.admirals).length * 131 + 7));
  for (let k = 0; k < 50; k++) {
    const n = `${FIRST_NAMES[(r() * FIRST_NAMES.length) | 0]} ${LAST_NAMES[(r() * LAST_NAMES.length) | 0]}`;
    if (!taken.has(n)) return n;
  }
  return `Admiral ${Object.keys(world.admirals).length + 1}`;
}

/** P's holder `pid` has just built their first shipyard there (or another): make sure P has their admiral. */
function ensureAdmiral(world, P, pid) {
  let A = Object.values(world.admirals).find((x) => x.planet === P.id && x.owner === pid) || null;
  if (A?.active) return A;
  if (!A) {
    const id = `a${newId(world)}`;
    const dflt = defaultShip(world, pid, 1);
    A = { id, owner: pid, planet: P.id, name: admiralName(world), total: 0, level: 1, ship: dflt ?? readyShip(world, pid, 1), custom: !!dflt, dflt: !!dflt,
      at: P.id, fleet: null, order: { kind: 'none' }, recall: false, active: true, since: world.clock };
    world.admirals[id] = A;
    log(world, 'admiral', `Admiral ${A.name} takes command of ${P.name}'s fleet (${playerName(world, pid)}).`, { planet: P.id, players: [pid], admiral: id });
  } else {
    Object.assign(A, { active: true, at: P.id, fleet: null, recall: false, order: { kind: 'none' } });
    log(world, 'admiral', `Admiral ${A.name} returns to lead ${P.name}'s fleet (${playerName(world, pid)}, level ${A.level}).`, { planet: P.id, players: [pid], admiral: A.id });
  }
  return A;
}

/** The admiral's fleet is gone (home lost and beaten): his ships are lost; he waits for his world to be taken back. */
function disband(world, A, why) {
  for (const Q of world.planets) if (Q.garrison.some((g) => g.adm === A.id)) { Q.garrison = Q.garrison.filter((g) => g.adm !== A.id); }
  world.fleets = world.fleets.filter((f) => f.adm !== A.id);
  noteAdmiral(world, A, 'gone', { why });
  delete A.came;
  Object.assign(A, { active: false, at: null, fleet: null, recall: false, order: { kind: 'none' }, aim: null });
  log(world, 'admiral', `Admiral ${A.name}'s fleet is gone: ${why}. ${playerName(world, A.owner)} gets the admiral back by retaking ${world.planets[A.planet].name} and building a shipyard there.`,
    { planet: A.planet, players: [A.owner], admiral: A.id });
}

/** Park an arriving fleet at friendly world P: its ships wait there (with their admiral, or with the fleet's goal in 2.0). */
function parkFleet(world, f, P) {
  dropFleet(world, f);
  const A = f.adm ? world.admirals?.[f.adm] : null;
  if (!A) { for (const [d, n] of Object.entries(f.ships)) addShips(P, f.owner, d, n, world.admirals ? undefined : f.goal ?? null); return; }
  for (const [d, n] of Object.entries(f.ships)) addShips(P, f.owner, d, n, undefined, A.id);
  A.at = P.id; A.fleet = null;
  if (P.id === A.planet) A.recall = false; // home: the ships built here join him, and he sets off again
}

/**
 * A route home for an admiral: along hyperlanes through friendly worlds only (owner: "he will retreat to
 * his planet via hyperlane travel"), else (no such way) straight through normal space at lane speed, like
 * any beaten 2.0 fleet. A plan like previewFleet's.
 */
function homePlan(world, who, from, to, ships) {
  const planets = world.planets, adj = lanesOf(world), n = planets.length;
  const best = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  best[from] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && best[i] < Infinity && (u < 0 || best[i] < best[u])) u = i;
    if (u < 0 || u === to) break;
    done[u] = 1;
    if (u !== from && !allied(world, planets[u].owner, who)) continue; // only through friendly worlds
    for (const v of adj.get(u) || []) {
      const c = best[u] + Math.hypot(planets[u].x - planets[v].x, planets[u].y - planets[v].y);
      if (c < best[v] - 1e-9) { best[v] = c; prev[v] = u; }
    }
  }
  if (best[to] === Infinity) return retreatPlan(world, who, from, to, ships);
  const hops = [];
  for (let v = to; v !== from; v = prev[v]) hops.unshift([prev[v], v]);
  const speed = travelSpeed(fleetSpeed(world, ships)), ls = laneSpeed(speed);
  const legs = hops.map(([a, b]) => ({ from: a, to: b, lane: true, hours: Math.hypot(planets[a].x - planets[b].x, planets[a].y - planets[b].y) / ls }));
  return { ok: true, speed, hours: legs.reduce((s, l) => s + l.hours, 0), legs, stops: [] };
}

/** Send an admiral and these ships home from P (a retreat, or the Come home order). Disbands him if home isn't his any more. Returns the fleet or null. */
function sendAdmiralHome(world, A, P, ships, why = 'the admiral\'s home world has fallen', back = 'beaten') {
  const H = world.planets[A.planet];
  A.back = back; // why he is going home, for the page (admiralReport): 'called' (Come home), 'beaten', 'alone' (no ships left), 'unwelcome' (the world he stood at is no longer friendly)
  if (H.owner !== A.owner) { disband(world, A, why); return null; }
  if (P.id === H.id) { for (const [d, n] of Object.entries(ships)) addShips(P, A.owner, d, n, undefined, A.id); A.at = P.id; A.fleet = null; return null; }
  const plan = homePlan(world, A.owner, P.id, H.id, armada(A, ships));
  if (!plan.ok) { disband(world, A, 'the admiral\'s ship can\'t fly'); return null; }
  const f = launch(world, A.owner, P.id, H.id, ships, plan, true);
  delete A.came;
  noteAdmiral(world, A, 'home', { from: P.id, n: countShips(ships), ...(A.recall ? { recall: true } : {}) });
  f.adm = A.id; A.at = null; A.fleet = f.id; A.aim = A.planet;
  return f;
}

/**
 * Where a parked admiral wants to go from P: { goal, foe } for nextHop, { home: true } to fly home, or null (stay).
 * Orders that can't be carried out any more are cleared (and logged).
 */
function admiralPlan(world, A, P, ships) {
  const home = world.planets[A.planet], homeOk = home.owner === A.owner, n = countShips(ships);
  if (A.recall) {
    if (P.id !== A.planet && homeOk) return { home: true };
    A.recall = false;
  }
  if (!n) return P.id === A.planet || !homeOk ? null : { home: true }; // alone: home for new ships
  const o = A.order || { kind: 'none' }, W = world.planets[o.to];
  const drop = (why) => { A.order = { kind: 'none' }; log(world, 'admiral', `Admiral ${A.name}'s orders are done: ${why}. Back to independent command: the nearest enemy next.`, { planet: A.planet, players: [A.owner], admiral: A.id }); };
  // 13 Dec 2026: Defend is no longer "sit there": he protects it (never further away than he can get back from before an
  // enemy fleet could attack it), fighting and capturing within that reach (warPlan's `guard`).
  if (o.kind === 'defend') { if (W && allied(world, W.owner, A.owner)) return { goal: null, guard: W.id }; drop(`${W?.name ?? 'that world'} isn't a friendly world any more`); }
  else if (o.kind === 'attack') { if (W && hostile(world, W.owner, A.owner)) return { goal: W.id }; drop(`${W?.name ?? 'the world the admiral was sent to'} ${W && atPeace(world, W.owner, A.owner) ? 'belongs to a player you\'re at peace with' : 'is in friendly hands'}`); }
  else if (o.kind === 'player') {
    const X = world.players[o.to];
    if (X && !X.eliminated && hostile(world, A.owner, X.id) && world.planets.some((Q) => Q.owner === X.id)) return { goal: null, foe: X.id };
    drop(`${X?.name ?? 'that player'} has no worlds to attack, or isn't an enemy`);
  }
  return { goal: null };
}

// ---------------------------------------------------------------- 3.0: the war planner (owner, 8 Dec 2026)
//
// Owner: "players who are time poor [should] log in once a day… for 1 or 2 minutes and… be at no disadvantage…
// even battles are more exciting… uncontrolled ai admiral fleets [must be] just as strong as controlled… the
// admiral ai's need to be very smart they need to look ahead and coordinate with enemy admirals to meet at
// certain planets favoring fair fights… look natural and… still take into account planets the player wants
// them to attack or defend… most wars will be between a player with a stronger fleet power and one with a
// weaker power (in credit value)". Asked (AskUserQuestion): fairness "Loose, anything up to 1.5 : 1"; the
// stronger side's extra power "Both" (more fights at once, and the big admirals take on the big targets);
// attack orders "Obey, AI picks timing"; waiting, his own words: "unfair attacks can happen i don't want fleets
// sitting still (player 1 has 4 fleets worth 1 million player 2 has 1 fleet worth 1 million and 1 fleet worth
// 2 million so 1 of player 1's fleets will fight 1, 2 will gang up on the second and the 4th one will attack
// and take a planet)".
//
// An admiral with no orders (or "fight a player") scores every target he can reach along friendly hyperlanes:
// enemy worlds to attack, and his or his allies' worlds an enemy is coming for. For each he adds up what will
// really be there when the battle starts: credits of ships and defences standing there, enemy and friendly
// admirals already on their way (their `aim`), and the enemy admirals parked next door who'd come to answer
// him (they use this same planner, so they come only as far as it stays fair). Then, best first:
//   fair fight   his side needs help (behind before he joins) and with him it's within 1.5 : 1 either way,
//   gang up      too weak alone, but free admirals of his side nearby could make it fair (the next one joins),
//   take a world nobody's fleet is there (defences, militia), and his side wins it,
//   pile on      it's already fair without him (left to the next admiral to find a fight of his own),
//   stomp / hopeless the least unfair of what's left (fleets never sit still: owner),
// less PLAN_HOUR per hour of travel, plus PLAN_KEEP for the target he's already heading for and PLAN_ORDERED for
// a world his player ordered another admiral to attack (so that attack gets the help to make it fair).
// The rules of 2.0 still decide whether he may leave (pinned, turn-taking locks, no arriving late, tie-break).
// A.aim = the world he's heading for (set when he sets off; it's how other admirals, friend and foe, see him).
//
// Second round (owner, 8 Dec 2026): "all this should be secret from the players… admirals should look/say/act like
// they are trying to win the game for the player but what players actually want is to enjoy the game which means
// close battles and interesting wars that's where we come in organizing the wars behind the scenes secretly";
// "admirals should take into account only what is currently on the galaxy map as most human players won't be online
// to buy defences for every battle and if they do that's ok its always better for the defender to win more, defender
// advantage is important… if the attacker loses everyone gets to keep playing… if the defender loses that player is
// eliminated. that said players of course still need to be able to take territory". So: the page and `why` only
// say what a commander trying to win would say (engage / join / take / support / press / gather); no guess at
// defences the holder could still buy (ships the world's own shipyards will build before the battle still count:
// they come whether anyone is online or not); attacks aim a little under even (PLAN_ATTACK), defences a little over.

const PLAN_ATTACK = 0.9; // attacking: the best match, attacker : defender (a little under even: defenders should win more; owner)
const PLAN_DEFEND = 1.15; // defending: the best match, defender : attacker
const PLAN_UP = PLAN_FAIR; // attacking: the most an attacker counts as an even fight, attacker : defender
const PLAN_HOUR = 0.08; // score lost per hour of travel
const PLAN_KEEP = 0.3; // keeps his course
const PLAN_ORDERED = 0.5; // helps an attack his player ordered
const PLAN_ANSWER = 0.5; // joins a friend who went in counting on help (a gang-up)
const PLAN_RALLY_HOURS = 24; // combining: the longest he waits for the others when there are no ships at home worth going for (with ships there: as long as home and back would take)
const PLAN_RALLY_STALE = 72; // a stretch of waiting that old is forgotten
const PLAN_GATHER = 0.25; // goes home for the ships waiting there when they'd add at least this share to his fleet
const PLAN_MOBILE = 0.25;
// Defend shipyard worlds first (owner, 10 Dec 2026: "my admirals were taking planets that had no enemies or shipyards whilst my
// shipyard planets got taken by the enemy I would like them to priorise fighting enemy fleets over taking planets"; chose "Defend
// shipyard worlds first"): his side's world with shipyards that an enemy fleet attacks never scores below this, so it beats taking
// an undefended world (2.0–2.3), uneven attacks and going home; an even fight against an enemy fleet elsewhere (3+) still comes first.
// 13 Dec 2026 (the war council): above everything, even an even fight elsewhere (was 2.45, below even fights: measured with an
// always-online player ordering raids on shipyard worlds, 16 galaxies × 12 days: 44 shipyard worlds lost at 2.45, 32 at 4.8;
// with nobody giving orders 10 either way).
const PLAN_DEFEND_YARDS = 4.8;
const PLAN_DEFEND_SOME = 2.45; // a world with only a small share of its holder's shipyards: the 10 Dec rule (before taking worlds, after even fights)
const PLAN_HOUR_DEFEND = 0.005; // defending in time: distance only breaks ties (nearest goes)
// Owner, 10 Dec 2026 (third round, his practice game's balance data: "auto guns and f are just taking the same worlds over and over
// again… 1 fleet has 3.4 and one has 5.9 whereas the correct decision would be for auto guns 3.4 mil fleet to return home gather more
// ships it would become a 5.7 mil fleet and fight f's 5.9 mil fleet. point defences fleet also at some point lost their shipyard
// planet even though it has the biggest most undefeatable fleet").
const PLAN_GATHER_FACE = 2.4; // going home to gather: when the ships waiting there are at least his fleet, or make him a match for
// an enemy fleet near that he isn't alone (above taking worlds 2.0–2.3, below defending shipyard worlds 2.45 and any even fight)
const PLAN_GATHER_BIG = 1; // waiting ships, as a share of his fleet, that always bring him home
const PLAN_NEAR_HOURS = 24; // "an enemy fleet near": within this many hours of his travel

// ---------------------------------------------------------------- 3.0: the war council (owner, 13 Dec 2026)
//
// Owner: "I want admirals to work just as well as a person commanding them I want them to work together and fight smartly. My
// players will want them to protect their valuable shipyard planets and get good trades with enemy players and take planets.
// players want to win and that's important but more than that secretly they want to have close battles and good wars because
// that's what makes the game fun. So (secretly to the players) I want all players admirals to work together to get the most even
// battles and best wars. Even when one or both players command their admirals to do things… I want a player that only logs in
// once a day to build shipyards to have a good chance of winning wars. Players would not want to see their admirals doing nothing
// and would not want to lose ships or shipyard planets… defenders should always have the advantage because if a defender wins
// both sides can keep playing… it still must be possible to take planets and make progress after all the game has to end".
//
// Measured first (tools/sim-war.mjs: players who log in once a day and keep their shipyards on one or two worlds, so one or two
// admirals each, as in the owner's own games): fleets walked past each other. 9 of 10 player worlds changed hands with no battle,
// there was under one player-vs-player battle a day in a 4-player galaxy, and home shipyard worlds fell while their fleets were
// away. The planner above weighed each admiral's targets one by one from what stood on the map; it never arranged for two fleets
// to meet. The council does. Every admiral, of every player, is run by this one code, so each can count on what the others will do:
//
//   true strength   every fleet's credits are multiplied by how well that player's ships have really fought (power.js): "even"
//                   means even in the fighting, not in the price, and a player with better designs needs fewer ships for a fight
//                   (the rest take worlds: good designs still win wars).
//   meet            an attacker counts the enemy admirals who can get to a world in time for its battle (along their own
//                   friendly lanes, before his arrival + the hold) as its defenders, and they do come: answering an attack on
//                   their side's world that they can make an even fight of comes before anything they'd start themselves.
//                   So an attack on an empty world next to an enemy fleet is how two fleets meet; the weaker one may also stay
//                   where it is and be met there. Fleets too strong to be met are left the world (progress for the stronger
//                   side); fleets too weak for anything in reach don't throw their ships away: they gather.
//   outer worlds first  a player's worlds with a big share of their shipyards (PLAN_CORE) are attacked only when no world of
//                   theirs with a smaller share is left on the attackers' border (or their player ordered it). Wars are fought
//                   over the outer worlds; losing costs income first, the fortress last, and that last stand is a real battle.
//   the leash       an admiral goes no further from his own shipyard world than he can get back from before any enemy fleet
//                   that could take it could reach it and wait out the hold (enemy fleets fighting their way there world by
//                   world included). Far from any enemy he roams freely; with one near he fights close to home. This replaces
//                   the 24-hour threat window and "stay and guard" (10 Dec): he no longer sits, and he is still always in time.
//   orders          an attack order is seen by the defenders the moment it is given (as if his fleet were already on its way),
//                   and he comes home for waiting ships first when he's too weak for what's there ("AI picks timing").
//
// Still secret (8 Dec 2026): players only ever see what a commander trying to win would say.

const PLAN_NAMED = 0.4; // he's one of the fleets the attackers expect to meet them there (the council's appointment)
const PLAN_MEET = 0.6; // answering an attack on his side's world that he can make an even fight of: before anything he'd start himself
const PLAN_REPEL = 2.6; // driving off a raid on his side's world that he outmatches (in time): before taking worlds
const PLAN_MARGIN_H = 0.25; // hours to spare when "in time" is worked out
// Nearest war first (28 Dec 2026, Flamesolider: "his admiral is going half way across the galaxy instead of fighting closer to
// home"): an attack, or an ally's world to help, further than this many hours of flight is left alone, or further than the nearest
// enemy + PLAN_FAR_MORE when every enemy is far off (nobody sits idle for want of a near one). Never his own player's worlds,
// the world he's ordered to attack or a Fight a player order.
const PLAN_FAR_HOURS = 8;
const PLAN_FAR_MORE = 4;
const PLAN_REACH_HOURS = 48; // how far ahead the council looks at fleets' reach
const PLAN_LEASH_SHARE = 0.5; // an enemy fleet at least this share of what guards his home (without him) is a danger to it
const PLAN_CORE = [0.1, 0.34]; // a world with under 10% of its holder's shipyards (by value) is an outer world, 34%+ a core world
const PLAN_DECIDED = 3; // a war is decided when one fleet outmatches everything the other player has this many times over: outer worlds first no longer holds
const PLAN_RETAKE_HOURS = 12; // a world its holder's stronger fleets would reach this soon after he took it isn't worth taking
const PLAN_ICPT = 2.7; // cutting off a matched enemy fleet on the move at his side's border: before taking worlds, after any even fight
const PLAN_HOUR_ICPT = 0.04; // score lost per hour of travel to cut a fleet off
const PLAN_ICPT_HOURS = 9; // he cuts a fleet off only if he's there within this long of it being free to move again
export const PLAN_OPTIONS = { leash: true, outerFirst: true, hopeless: false, meet: true, power: true, intercept: true, keepable: true, notice: true, ownHome: true, appoint: true, noTurn: true, stopNear: false, homeSeen: true, nearFirst: true }; // for measuring (tools/sim-war.mjs)

/** Credits an admiral leads right now: his ships plus his own ship. */
const admiralValue = (world, A) => fleetValue(world, admiralShips(world, A)) + worthOf(world, A.ship);

/** What a credit of this design counts for in a fight (power.js: learned from its battles); admirals' own ships at par; 1 while measuring without it. */
const rate = (world, d, o) => (PLAN_OPTIONS.power && !world.designs[d]?.flagship ? designRate(world, d, o) : 1);
/** True strength of a set of ships { design: n } of player o: each design's credits × what its battles have shown it's worth. */
function rated(world, ships, o) {
  let v = 0;
  for (const d in ships) if (ships[d] > 0) v += ships[d] * worthOf(world, d) * rate(world, d, o);
  return v;
}
/**
 * How much more (a multiplier) player x's ships count against player o's in particular than their ratings say (power.js keeps
 * that per design; here it's the average over everything each of the two has in play, x's against o less o's against x).
 */
const versus = (world, x, o) => (PLAN_OPTIONS.power && x !== null && o !== null && x !== undefined && o !== undefined && world.power?.x ? Math.exp(council(world).versus(x, o)) : 1);
export const versusOwners = (world, x, o) => Math.log(versus(world, x, o));

/**
 * Shortest hyperlane distances from world `from` (galaxy units). `through(u)`: may the search go on through world u? (Every
 * world reached is given its distance, passable or not.) `toll(u)`: extra distance for passing through u. Stops past `limit`.
 */
function laneSearch(world, from, through, toll = null, limit = Infinity) {
  const planets = world.planets, adj = lanesOf(world), best = new Float64Array(planets.length).fill(Infinity);
  best[from] = 0;
  const hd = [0], hu = [from]; // a binary heap of (distance, world)
  while (hd.length) {
    const du = hd[0], u = hu[0], ld = hd.pop(), lu = hu.pop(), m = hd.length;
    if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && hd[c + 1] < hd[c]) c++; if (hd[c] >= ld) break; hd[i] = hd[c]; hu[i] = hu[c]; i = c; } hd[i] = ld; hu[i] = lu; }
    if (du > best[u] || du > limit) continue;
    if (u !== from && !through(u)) continue;
    const U = planets[u], base = du + (toll && u !== from ? toll(u) : 0);
    for (const v of adj.get(u) || []) {
      const c = base + Math.hypot(U.x - planets[v].x, U.y - planets[v].y);
      if (!(c < best[v])) continue;
      best[v] = c;
      let i = hd.length; hd.push(c); hu.push(v);
      while (i > 0) { const p = (i - 1) >> 1; if (hd[p] <= c) break; hd[i] = hd[p]; hu[i] = hu[p]; i = p; }
      hd[i] = c; hu[i] = v;
    }
  }
  return best;
}

/**
 * The council's picture of the war, shared by every admiral deciding at this moment:
 *   units   every active admiral: { A, o, node (the world he's at, or where his leg ends), t0 (when he's free to move from
 *           there), parked, n (ships), v (true strength: credits × his bonuses × his player's rating), sp (lane speed), free }
 *   stand   Map(world → Map(owner → { v, mob })): what stands at each world (mob: the part that can fly)
 *   coming  Map(world → [{ o, v, eta, late }]): fleets on their way there (admirals by their aim; an attack order counts from the
 *           moment it's given; `late`: the latest it would get there, for an attack waiting out its fair warning)
 *   parked  [{ A, at, v }] admirals parked with ships
 *   tier    per world: 0 outer, 1 a fair share of its holder's shipyards, 2 core (PLAN_CORE)
 *   reach(u) hours from now for unit u to each world along his side's lanes; raid(u) the same fighting through anything
 */
const councilCache = new WeakMap();
function council(world) {
  let own = 7;
  for (const P of world.planets) own = (own * 31 + (P.owner ?? -1) + 2) | 0;
  let hit = councilCache.get(world);
  // (the same test as the key below, on numbers: asked for by every admiral's plan, the strings were most of its cost)
  const kClock = world.clock, kNext = world.nextId, kFleets = world.fleets.length, kSieges = world.sieges.length;
  if (hit && hit.kClock === kClock && hit.kOwn === own && hit.kNext === kNext && hit.kFleets === kFleets && hit.kSieges === kSieges) return hit;
  const era = `${world.clock}|${own}`, key = `${era}|${world.nextId}|${world.fleets.length}|${world.sieges.length}`;
  const maps = hit && hit.era === era ? hit.maps : new Map(); // reach maps stay good while no time passes and no world changes hands
  const planets = world.planets, units = [], stand = new Map(), coming = new Map(), parked = [], appointed = new Map();
  const comp = new Map(), has = (o, d, cr) => { if (o === null || o === undefined || world.designs[d]?.flagship) return; let m = comp.get(o); if (!m) comp.set(o, (m = new Map())); m.set(d, (m.get(d) || 0) + cr); }; // what each player has in play, by design (credits)
  const goingTo = (id, o, v, eta, late = eta, A = null, pass = false) => { let x = coming.get(id); if (!x) coming.set(id, (x = [])); x.push({ o, v, eta, late, A, pass }); }; // (A: the parked admiral whose order or warning this is, so his own plan doesn't count him twice)
  const add = (id, o, v, mob = 0) => { let x = stand.get(id); if (!x) stand.set(id, (x = new Map())); const y = x.get(o) || { v: 0, mob: 0 }; y.v += v; y.mob += mob; x.set(o, y); };
  for (const P of planets) {
    for (const g of P.garrison) if (g.n > 0) {
      const B = g.adm ? world.admirals?.[g.adm] : null, k = (B && B.active && B.at === P.id ? admiralPower(world, B) : 1) * rate(world, g.design, g.owner); // 3.0: his bonus counts where he is
      has(g.owner, g.design, g.n * worthOf(world, g.design));
      const v = g.n * worthOf(world, g.design) * k, fly = g.adm || (g.owner !== null && !world.designs[g.design]?.fixed && g.owner !== P.owner); add(P.id, g.owner, v, fly ? v : 0);
    }
    if (P.horrors > 0) add(P.id, null, P.horrors * HORROR.worth, P.horrors * HORROR.worth);
    for (const s of siegeAt(world, P.id)) for (const f of siegeFleets(world, s)) { const v = rated(world, f.ships, f.owner) * (f.adm && world.admirals?.[f.adm] ? admiralPower(world, world.admirals[f.adm]) : 1); add(P.id, f.owner, v, v); }
  }
  for (const A of Object.values(world.admirals || {})) {
    if (!A.active) continue;
    const k = admiralPower(world, A); // a levelled admiral's fleet counts for more (and a well-designed one: rated)
    if (A.at !== null) {
      const ships = admiralShips(world, A), n = countShips(ships), own1 = worthOf(world, A.ship) * k;
      add(A.at, A.owner, own1, own1);
      const u = { A, o: A.owner, node: A.at, t0: world.clock, parked: true, n, v: rated(world, ships, A.owner) * k + own1, sp: laneSpeed(travelSpeed(fleetSpeed(world, armada(A, ships)))) };
      u.free = n > 0 && !A.recall && A.order?.kind !== 'defend';
      u.call = u.free; // can answer a call to defend somewhere
      units.push(u);
      if (n) parked.push({ A, at: A.at, v: u.v });
      continue;
    }
    const f = world.fleets.find((x) => x.id === A.fleet), L = f?.legs[f.leg];
    if (!f || !L) continue;
    const n = countShips(f.ships), sp = laneSpeed(f.speed);
    const t0 = f.wait != null ? (world.sieges.find((x) => x.id === f.wait)?.startsAt ?? world.clock) : (f.next ?? world.clock);
    const u = { A, o: A.owner, node: L.to, t0, parked: false, retreat: !!f.retreat, n, v: (rated(world, f.ships, A.owner) + worthOf(world, A.ship)) * k, sp, free: false };
    u.call = n > 0 && !f.retreat && f.wait == null && allied(world, planets[L.to].owner, A.owner); // on his way to a world of his side: he decides again there
    units.push(u);
    // Going home (beaten or called, 18 Dec 2026): he lands there, and on the way he stops at a world of his side whose siege
    // is open when he gets there (`pass`: counted only for a battle that is; nobody leaves a world under siege). Before, a
    // fleet going home was nowhere in anyone's sums until it had landed.
    if (PLAN_OPTIONS.homeSeen && f.retreat && f.wait == null) for (let k = f.leg, last = f.legs.length - 1; k <= last; k++) if (k === last || allied(world, planets[f.legs[k].to].owner, A.owner)) goingTo(f.legs[k].to, A.owner, u.v, f.legs[k].at, undefined, null, k < last);
    if (f.retreat || f.wait != null || A.aim == null) continue;
    if (A.meet?.at === A.aim) { let x = appointed.get(A.aim); if (!x) appointed.set(A.aim, (x = new Set())); for (const id of A.meet.by) x.add(id); }
    // When he gets there: the end of this leg, then straight on from there at lane speed (an estimate).
    const N = planets[L.to], T = planets[A.aim];
    goingTo(A.aim, A.owner, u.v, (f.next ?? world.clock) + (Math.hypot(N.x - T.x, N.y - T.y) / Math.max(1e-6, sp)) * HOUR_MS);
  }
  for (const f of world.fleets) for (const d in f.ships) has(f.owner, d, f.ships[d] * worthOf(world, d));
  const vsMean = (a, b) => { const m = comp.get(a); if (!m) return 0; let t = 0, x = 0; for (const [d, cr] of m) { t += cr; x += cr * versusPower(world, d, b); } return t > 0 ? x / t : 0; };
  const vsMemo = new Map();
  // Fleets with no admiral (rebels, 2.0 fleets) heading for their next world.
  for (const f of world.fleets) if (!f.adm && !f.retreat && f.wait == null && countShips(f.ships)) { const L = f.legs[f.leg]; if (L) goingTo(L.to, f.owner, rated(world, f.ships, f.owner), f.next ?? world.clock); }
  // How much of its holder's shipyards each world has.
  const yardV = new Float64Array(planets.length), total = new Map(), tier = new Uint8Array(planets.length);
  for (const P of planets) if (P.owner !== null && P.yards.length) { for (const y of P.yards) yardV[P.id] += worthOf(world, y.design) * yardN(y); total.set(P.owner, (total.get(P.owner) || 0) + yardV[P.id]); }
  for (const P of planets) if (yardV[P.id] > 0) { const sh = yardV[P.id] / total.get(P.owner); tier[P.id] = sh >= PLAN_CORE[1] ? 2 : sh >= PLAN_CORE[0] ? 1 : 0; }
  const hours = (u, dist) => { const out = new Float64Array(dist.length), wait = Math.max(0, u.t0 - world.clock) / HOUR_MS; for (let i = 0; i < dist.length; i++) out[i] = wait + dist[i] / u.sp; return out; };
  const memo = (kind, u, make) => { const k = `${kind}|${u.A.id}|${u.node}|${u.t0}|${u.sp}`; let m = maps.get(k); if (!m) maps.set(k, (m = make())); return m; };
  const C = {
    key, era, kClock, kOwn: own, kNext, kFleets, kSieges, maps, units, stand, coming, parked, tier, yardV,
    // along his side's lanes (he stops at the first world that isn't his side's)
    reach: (u) => memo('r', u, () => hours(u, laneSearch(world, u.node, (x) => allied(world, planets[x].owner, u.o), null, PLAN_REACH_HOURS * u.sp))),
    // fighting his way through: every world in the way that isn't his side's costs its battle's hold; never through peace
    raid: (u) => memo('x', u, () => hours(u, laneSearch(world, u.node, (x) => !atPeace(world, planets[x].owner, u.o), (x) => (allied(world, planets[x].owner, u.o) ? 0 : (HOLD_MS / HOUR_MS) * u.sp), PLAN_REACH_HOURS * u.sp))),
    versus: (a, b) => { const k = `${a}|${b}`; let v = vsMemo.get(k); if (v === undefined) vsMemo.set(k, (v = vsMean(a, b) - vsMean(b, a))); return v; }, // log: a's ships against b's beyond their ratings
    appointed, // world → the admirals (ids) the fleets on their way there expect to meet them
    front: new Map(), // `${attacker}|${holder}` → the lowest tier among the holder's worlds on the attacker's side's border
    totals: new Map(),
    // everything a player has that fights (true strength): what stands at any world, and his fleets in flight
    total: (pid) => {
      let t = C.totals.get(pid);
      if (t !== undefined) return t;
      t = 0;
      for (const m of stand.values()) t += m.get(pid)?.v || 0;
      for (const u of units) if (u.o === pid && !u.parked) t += u.v;
      C.totals.set(pid, t);
      return t;
    },
  };
  // An attack order counts from the moment it's given: the defenders see it coming as if he had set off.
  // So does an attack on a shipyard world that is waiting out its fair warning (A.notice).
  for (const u of units) {
    const ord = u.A.order, to = ord?.kind === 'attack' && !u.A.recall ? ord.to : u.A.notice?.to;
    if (!u.parked || !u.n || to == null || u.node === to || !planets[to] || !hostile(world, planets[to].owner, u.o)) continue;
    const h = C.raid(u)[to];
    // (`late`: the latest he'd get there if he waits out the whole warning; he sets off as soon as the defenders could be there)
    if (h < Infinity) goingTo(to, u.o, u.v, world.clock + h * HOUR_MS, tier[to] > 0 && PLAN_OPTIONS.notice ? Math.max(world.clock, (u.A.notice?.to === to ? u.A.notice.at : world.clock) + PLAN_NOTICE_HOURS * HOUR_MS) + h * HOUR_MS : undefined, u.A);
  }
  councilCache.set(world, C);
  return C;
}

/** The lowest shipyard tier among `holder`'s worlds that border the side of player `o` (Infinity if none do). */
function frontTier(world, C, o, holder) {
  const k = `${o}|${holder}`;
  let t = C.front.get(k);
  if (t !== undefined) return t;
  t = Infinity;
  const adj = lanesOf(world);
  for (const X of world.planets) {
    if (X.owner !== holder || C.tier[X.id] >= t) continue;
    for (const v of adj.get(X.id) || []) if (allied(world, world.planets[v].owner, o)) { t = C.tier[X.id]; break; }
  }
  C.front.set(k, t);
  return t;
}

/**
 * Which of the fleets that could be at a world in time for its battle go there to defend it: `have` is the defenders' true
 * strength already there or on its way, `want` what would make it the best match (the attack × PLAN_DEFEND). Best fit, not
 * first come: the fleet that brings the defence nearest to `want` is taken, then the next, for as long as each one brings it
 * nearer (so a fleet five times the attack isn't sent when one its size can go). `list`: [{ u, h }] (h: hours for u to get
 * there). The attacker expecting them and each defender deciding whether he is one of them use this same rule, so what
 * the attacker counts on is what comes.
 */
function pickResponders(list, have, want) {
  const left = list.slice().sort((a, b) => a.h - b.h || (a.u.A.id < b.u.A.id ? -1 : 1)), out = [];
  let acc = have;
  const off = (x) => (x > 0 ? Math.abs(Math.log(x / want)) : Infinity);
  for (;;) {
    let bi = -1, bd = off(acc);
    for (let i = 0; i < left.length; i++) { const d = off(acc + (left[i].v ?? left[i].u.v)); if (d < bd - 1e-9) { bd = d; bi = i; } }
    if (bi < 0) break;
    acc += left[bi].v ?? left[bi].u.v; out.push(left[bi].u); left.splice(bi, 1);
  }
  return out;
}

/**
 * Fair warning (13 Dec 2026): an attack on a world with a real share of its holder's shipyards (tier 1+) is seen by its
 * defenders the moment it's decided (council: `coming`), and the attacker sets off only once every fleet of the holder's side
 * could be there for the battle, or PLAN_NOTICE_HOURS after it was decided, whichever is first. So nobody loses their shipyards
 * to a raid timed for when their fleet was away (a player who logs in once a day has the same chance as one who watches all
 * day); the last stand is a real battle. `arriveH`: hours from now until he'd get there. Returns true if he may set off now.
 */
function fairWarning(world, C, A, to, arriveH) {
  if (!PLAN_OPTIONS.notice || !(C.tier[to] > 0)) return true;
  const T = world.planets[to];
  if (T.owner === null || siegeAt(world, to)[0]) return true; // militia never has shipyards; a battle already on there needs no warning
  if (A.notice?.to === to && world.clock - A.notice.at >= PLAN_NOTICE_HOURS * HOUR_MS) return true;
  const battleH = arriveH + HOLD_MS / HOUR_MS - PLAN_MARGIN_H;
  // (Owner, 21 Dec 2026: "The warning isn't needed at all if admirals can get to shipyards to defend them before enemy admirals
  // get to them to attack." It was every last fleet of the holder's side; one small fleet far off kept the full twelve hours
  // running, the defenders massed through them and an ordered attack went home. Now: enough of them. Of the fleets that the
  // whole warning would bring, at least 1 / PLAN_FAIR by strength can be there for the battle as it is.)
  let inTime = 0, given = 0, late = false;
  for (const u of C.units) {
    if (!u.n || u.retreat || !allied(world, u.o, T.owner) || !hostile(world, u.o, A.owner)) continue;
    const h = u.node === to ? Math.max(0, u.t0 - world.clock) / HOUR_MS : C.reach(u)[to];
    if (h <= battleH) inTime += u.v;
    else if (h < Infinity) late = true; // he could still make it home, given the time
    if (h <= battleH + PLAN_NOTICE_HOURS) given += u.v;
  }
  return !late || inTime * PLAN_FAIR >= given;
}

/**
 * The war council (see above): where parked admiral A at P goes, with these ships (`all` includes his own ship). Returns
 * { hop, target, why } to set off, { stay: true, target, why } to stay where he is, or null if nothing is in reach at all.
 * why: 'engage' an even fight | 'join' friends who make it even | 'take' | 'support' | 'press' | 'defend' a shipyard world |
 * 'repel' a raid | 'gather' | 'cover' (back within reach of his shipyards) | 'guard' | 'muster' (neutral words: players never
 * see the council's aim, owner). `foe`: only that player's worlds are targets ("fight a player"); the route then goes through
 * anything, like that order always did.
 */
export function warPlan(world, A, P, all, foe = undefined, guard = undefined) {
  const o = A.owner, planets = world.planets, adj = lanesOf(world), n = planets.length;
  const speed = laneSpeed(travelSpeed(fleetSpeed(world, all)));
  if (!(speed > 0)) return null;
  const C = council(world), HOLD_H = HOLD_MS / HOUR_MS, tracing = admiralTrace.has(world);
  const V = rated(world, all, o) * admiralPower(world, A); // his ships + his own ship (armada), with his bonuses and what each design is really worth
  // An enemy's strength as he sees it: its rating, and how that player's ships have done against his player's in particular.
  const pvs = new Map(), pv = (x) => { let k = pvs.get(x); if (k === undefined) pvs.set(x, (k = versus(world, x, o))); return k; }, uv = (u) => u.v * pv(u.o);
  // Who'll be at world `id` for a battle at `by`: what stands there, and fleets on their way that get there in time (one that
  // would be late is turned back: 2.0 rule).
  // (`open`: when his own attack would open the siege there: enemy fleets flying home through it after that stop and fight.)
  const side = (id, by = Infinity, open = Infinity) => {
    let mine = 0, foeV = 0, foeMob = 0, eta = Infinity, late = Infinity, pass = null;
    for (const [x, y] of C.stand.get(id) || []) { if (allied(world, x, o)) mine += y.v; else if (hostile(world, x, o)) { foeV += y.v * pv(x); foeMob += y.mob * pv(x); if (y.mob > 0) eta = late = world.clock; } }
    for (const c of C.coming.get(id) || []) { if (c.eta > by || c.A === A) continue; // (his own attack order or fair warning is counted there as if he had set off: he is V, not a friend on the way as well. 16 Dec 2026)
      if (c.pass) { (pass ??= []).push(c); continue; }
      if (allied(world, c.o, o)) mine += c.v; else if (hostile(world, c.o, o)) { foeV += c.v * pv(c.o); foeMob += c.v * pv(c.o); eta = Math.min(eta, c.eta); late = Math.min(late, c.late ?? c.eta); } }
    // Fleets flying home through this world: they stop for its battle only if the siege is open when they get there.
    if (pass) for (const c of pass) { if (allied(world, c.o, o)) { if (c.eta >= eta) mine += c.v; } else if (hostile(world, c.o, o) && c.eta >= open) { foeV += c.v * pv(c.o); foeMob += c.v * pv(c.o); } }
    return { mine, foe: foeV, mob: foeMob, eta, late };
  };
  const ordered = new Set(Object.values(world.admirals).filter((B) => B.active && B.owner === o && B.order?.kind === 'attack').map((B) => B.order.to)); // (his own order too: he weighs it here when it has to wait)
  // Dijkstra along the lanes, through friendly worlds only (through anything for "fight a player"), as nextHop seeks.
  const locks = locksOf(world, o), locked = locks.length ? new Set(locks.map((l) => l.from * 100000 + l.to)) : null;
  const best = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  best[P.id] = 0;
  const d = (a, b) => Math.hypot(planets[a].x - planets[b].x, planets[a].y - planets[b].y);
  const cands = [];
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && best[i] < Infinity && (u < 0 || best[i] < best[u] || (best[i] === best[u] && i < u))) u = i;
    if (u < 0) break;
    done[u] = 1;
    const U = planets[u], hours = best[u] / speed, at = world.clock + Math.round(hours * HOUR_MS);
    const sg = u !== P.id ? siegeAt(world, u)[0] : null;
    if (sg && at > sg.startsAt) continue; // we'd miss its battle: neither a target nor a way through
    if (u !== P.id && atPeace(world, U.owner, o)) continue;
    if (u === P.id && foe === undefined && allied(world, U.owner, o)) {
      // Fight where he is: an enemy coming to the world he's parked at is a battle too; he's counted in what stands there, so
      // take him out (he's V).
      const s = side(u, Infinity);
      if (s.foe > 0) cands.push({ id: u, hours: 0, attack: false, stay: true, s: { ...s, mine: Math.max(0, s.mine - V) } });
    }
    if (u !== P.id) {
      const enemy = hostile(world, U.owner, o) || U.horrors > 0, s = side(u, sg ? sg.startsAt : enemy ? at + HOLD_MS : Infinity, sg ? -Infinity : enemy ? at : Infinity);
      if (enemy && (foe === undefined || U.owner === foe)) cands.push({ id: u, hours, attack: true, s });
      else if (foe === undefined && allied(world, U.owner, o) && s.foe > 0) cands.push({ id: u, hours, attack: false, s });
      if (enemy && foe === undefined) continue; // a hostile world is a target, not a way through
      if (!enemy && s.foe > 0 && foe === undefined && s.eta <= at + HOLD_MS) continue; // nor is a friendly world under attack: he'd be pinned there (2.0 rule), piling on
      if (!enemy && !allied(world, U.owner, o) && foe === undefined) continue;
    }
    for (const v of adj.get(u) || []) {
      if (done[v]) continue;
      if (locked?.has(u * 100000 + v) && !allied(world, planets[v].owner, o)) continue; // turn-taking
      const c = best[u] + d(u, v);
      if (c < best[v] - 1e-9) { best[v] = c; prev[v] = u; }
    }
  }
  // Cut off (his way back runs through worlds others took behind him): his side's shipyard worlds an enemy is coming for, and
  // home, by any lanes, each world in the way not his side's costing its battle (the hold) on top of the flight.
  let best2 = null, prev2 = null;
  if (foe === undefined) {
    const want = new Set();
    for (const X of planets) if (X.id !== P.id && !(best[X.id] < Infinity) && allied(world, X.owner, o) && X.yards.length && side(X.id).foe > 0) want.add(X.id);
    if (P.id !== A.planet && !(best[A.planet] < Infinity) && allied(world, planets[A.planet].owner, o)) want.add(A.planet);
    // (21 Dec 2026: and the world he is ordered to defend, when the friendly way there runs through a world an enemy is coming for.)
    if (guard !== undefined && guard !== P.id && !(best[guard] < Infinity) && allied(world, planets[guard].owner, o)) want.add(guard);
    if (want.size) {
      best2 = new Float64Array(n).fill(Infinity); prev2 = new Int32Array(n).fill(-1);
      const done2 = new Uint8Array(n), toll = HOLD_H * speed;
      best2[P.id] = 0;
      for (;;) {
        let u = -1;
        for (let i = 0; i < n; i++) if (!done2[i] && best2[i] < Infinity && (u < 0 || best2[i] < best2[u])) u = i;
        if (u < 0) break;
        done2[u] = 1;
        if (want.has(u)) { want.delete(u); const s = side(u); if (s.foe > 0) cands.push({ id: u, hours: best2[u] / speed, attack: false, cut: true, s }); if (!want.size) break; continue; }
        const U = planets[u], fight = u !== P.id && !allied(world, U.owner, o);
        if (u !== P.id && atPeace(world, U.owner, o)) continue;
        for (const v of adj.get(u) || []) {
          if (done2[v]) continue;
          const c = best2[u] + d(u, v) + (fight ? toll : 0);
          if (c < best2[v] - 1e-9) { best2[v] = c; prev2[v] = u; }
        }
      }
    }
  }
  // Cut off an enemy fleet that's his match and on the move at his side's border: go to a world of his side next to where
  // it is heading, so that its next step (or his) is a battle and not two fleets passing each other.
  if (foe === undefined && PLAN_OPTIONS.intercept) {
    for (const u of C.units) {
      if (u.A === A || !u.n || u.retreat || u.parked || !hostile(world, u.o, o) || V < uv(u) / PLAN_FAIR || V > uv(u) * PLAN_FAIR) continue;
      const free = Math.max(0, u.t0 - world.clock) / HOUR_MS;
      let bz = -1;
      for (const s of u.A.aim != null && u.A.aim !== u.node ? [u.A.aim, u.node] : [u.node]) for (const z of adj.get(s) || []) {
        if (!(best[z] < Infinity) || !allied(world, planets[z].owner, o) || (bz >= 0 && best[z] >= best[bz])) continue;
        bz = z;
      }
      if (bz < 0) continue;
      const hours = best[bz] / speed;
      if (hours > free + PLAN_ICPT_HOURS) continue; // he'd be long gone
      if (bz === P.id) { if (free <= PLAN_ICPT_HOURS) cands.push({ id: bz, hours: 0, attack: false, stay: true, icpt: u }); } else cands.push({ id: bz, hours, attack: false, icpt: u });
    }
  }
  const H = planets[A.planet], homeMine = H.owner === o, homeBest = best[A.planet] < Infinity ? best[A.planet] : best2 ? best2[A.planet] : Infinity;
  // The leash: how soon (hours from now) he must be able to be back at his shipyard world. An enemy fleet that could beat what
  // guards it without him counts, by the soonest it could get there fighting its way through, plus the hold its battle waits.
  // Ordered to defend a world (`guard`): the leash is to that world, and every enemy fleet counts (his player asked for it).
  const G = guard !== undefined ? planets[guard] : H;
  let leash = Infinity, backH = null;
  if (guard !== undefined ? allied(world, G.owner, o) : PLAN_OPTIONS.leash && homeMine && H.yards.length && C.tier[H.id] > 0) {
    let def = 0;
    for (const [x, y] of C.stand.get(G.id) || []) if (allied(world, x, o)) def += y.v;
    if (P.id === G.id) def = Math.max(0, def - V);
    // Ordered to defend (owner, 21 Dec 2026: "he is following orders but he is still attacking"): enemy fleets count together, by
    // when fleets worth that share of what guards it could all be there. One at a time, eight fleets worth 1.78M besieging a world
    // held by 2.5M counted for nothing (none alone was half of it) and the leash was no leash at all.
    if (guard !== undefined) {
      const hs = [];
      for (const u of C.units) {
        if (u.A === A || !u.n || u.retreat || !hostile(world, u.o, o)) continue;
        const h = C.raid(u)[G.id];
        if (h < Infinity) hs.push([h, uv(u)]);
      }
      hs.sort((x, y) => x[0] - y[0]);
      let sum = 0;
      for (const [h, v] of hs) { sum += v; if (sum >= PLAN_LEASH_SHARE * def) { leash = h; break; } }
    } else for (const u of C.units) {
      if (u.A === A || !u.n || u.retreat || !hostile(world, u.o, o) || uv(u) < PLAN_LEASH_SHARE * def) continue;
      // Only fleets that may come for it: it's on their border with no lesser world of his player's there to take first
      // (outer worlds first), or they've been sent for it (an order, or their aim).
      const sent = u.A.aim === G.id || (u.A.order?.kind === 'attack' && u.A.order.to === G.id) || u.A.notice?.to === G.id;
      if (guard === undefined && !sent && PLAN_OPTIONS.outerFirst && frontTier(world, C, u.o, G.owner) !== C.tier[G.id]) continue;
      const h = C.raid(u)[G.id];
      if (h < leash) leash = h;
    }
    if (leash < Infinity || guard !== undefined) {
      leash += HOLD_H - PLAN_MARGIN_H;
      // (21 Dec 2026) A siege already open at the world he's ordered to defend: its battle is the deadline, whatever the besiegers' size.
      if (guard !== undefined) { const sg = siegeAt(world, G.id).find((x) => hostile(world, x.leader, o)); if (sg) leash = Math.min(leash, (sg.startsAt - world.clock) / HOUR_MS - PLAN_MARGIN_H); }
      const dist = laneSearch(world, G.id, (x) => allied(world, planets[x].owner, o));
      backH = (id) => dist[id] / speed;
    }
  }
  const short = []; // attacks too strong for him and the friends who could be there in time (combining, 21 Dec 2026)
  const leashed = (c) => backH !== null && c.id !== G.id && c.hours + (c.attack ? HOLD_H : 0) + backH(c.id) > leash;
  let pick = null, stayC = null, dropped = 0, note = null, noteH = Infinity;
  // No turning straight back (owner, 18 Dec 2026: "admirals… going back and forth doing nothing"; measured with
  // tools/admiral-audit.mjs: once a day each, an admiral flew X → Y → X having done nothing at Y, one time in five X → Y → X → Y:
  // what looked best changed with where he stood, e.g. an enemy fleet that could answer him in time from X no longer could
  // from Y). Having just come from X (A.came: nothing fought, no ships collected since), he goes back through X only to defend
  // shipyards, to drive off a raid, for a battle already certain there (a siege, or an enemy on its last lane to a world of
  // his side), or when there is nothing else he may do; otherwise he carries on with the best of what lies ahead.
  const back = PLAN_OPTIONS.noTurn && A.came && A.came.to === P.id && A.came.n === countShips(all) ? A.came.from : null;
  const firstHop = (c) => { const pr = c.cut ? prev2 : prev; let h = c.id; while (pr[h] !== P.id && pr[h] >= 0) h = pr[h]; return h; };
  const turnOk = (c) => c.why === 'defend' || c.why === 'repel' || (!c.icpt && (!!siegeAt(world, c.id)[0] || (!c.attack && pinned(world, planets[c.id], o))));
  let pickBack = null;
  const offer = (c) => {
    if (back !== null && !turnOk(c) && firstHop(c) === back) { if (!pickBack || c.score > pickBack.score + 1e-9) pickBack = c; return; }
    if (!pick || c.score > pick.score + 1e-9) pick = c;
  };
  let farH = Infinity;
  if (PLAN_OPTIONS.nearFirst && foe === undefined) {
    let near = Infinity;
    for (const c of cands) if (!c.attack || planets[c.id].owner !== null) near = Math.min(near, c.hours);
    farH = Math.max(PLAN_FAR_HOURS, near + PLAN_FAR_MORE);
  }
  const tooFar = (c) => c.hours > farH && planets[c.id].owner !== o && !(A.order?.kind === 'attack' && A.order.to === c.id);
  const cores = [], openTier = new Map(); // holder → the lowest shipyard tier among their worlds he could go for now
  for (const c of cands) {
    if (c.icpt) {
      if (leashed(c)) { dropped++; continue; }
      const q = V / uv(c.icpt), score = PLAN_ICPT + 0.2 * Math.max(0, 1 - Math.abs(Math.log(q)) / Math.log(PLAN_FAIR)) - PLAN_HOUR_ICPT * c.hours + (c.id === A.aim ? PLAN_KEEP : 0);
      if (c.stay) { if (!stayC || score > stayC.score) stayC = { ...c, score, why: 'intercept' }; }
      else offer({ ...c, score, why: 'intercept' });
      continue;
    }
    if (tooFar(c)) { dropped++; continue; }
    const T = planets[c.id], sg0 = siegeAt(world, c.id)[0];
    const ideal = c.attack ? PLAN_ATTACK : PLAN_DEFEND, hi = c.attack ? PLAN_UP : PLAN_FAIR;
    const close = (q) => Math.max(0, 1 - Math.abs(Math.log(q / ideal)) / Math.log(PLAN_FAIR * hi));
    const inBand = (q) => q >= 1 / PLAN_FAIR && q <= hi;
    const arrive = world.clock + c.hours * HOUR_MS;
    // When its battle starts: the siege there, else (attacking) his arrival + the hold, else (defending) the soonest the enemy
    // on its way can get there + the hold.
    // (An attack waiting out its fair warning sets off once the defenders could be there: he is in time for it if he'd make
    // the latest it could start.)
    let battleAt = sg0 ? sg0.startsAt : c.attack ? arrive + HOLD_MS : Math.max(world.clock, c.s.eta) + HOLD_MS;
    if (!c.attack && !sg0 && c.s.late > c.s.eta) battleAt = Math.min(Math.max(battleAt, arrive + PLAN_MARGIN_H * HOUR_MS), Math.max(world.clock, c.s.late) + HOLD_MS);
    if (!c.attack && arrive > battleAt - PLAN_MARGIN_H * HOUR_MS) continue; // he'd get there after its battle started (and be turned back): no use going
    const isOrdered = ordered.has(c.id);
    if ((!isOrdered || guard !== undefined) && leashed(c)) { dropped++; continue; } // (21 Dec 2026: his own Defend order comes before the attacks his player ordered of other admirals)
    const { mine: mine0, foe: E0, mob } = c.s;
    let E = E0, mine = mine0, later = 0;
    // Look ahead: what the world's own shipyards will have built by the time the battle starts.
    let built = 0;
    for (const y of T.yards) if (!yardIdle(y) && y.next <= battleAt) built += (Math.floor((battleAt - y.next) / YARD_MS) + 1) * SHIPS_PER_BUILD * yardN(y) * worthOf(world, y.design) * rate(world, y.design, T.owner) * (c.attack ? pv(T.owner) : 1);
    if (c.attack) E += built; else mine += built;
    // Look ahead: the enemy admirals who can get there in time for the battle come to meet him (they use this same council):
    // the nearest first, as many as it takes, unless even all of them together would be thrown away (then none: an outer world
    // isn't worth a fleet). Shipyard worlds are defended whatever the odds.
    if (c.attack && T.owner !== null && PLAN_OPTIONS.meet) {
      const rs = [];
      for (const u of C.units) {
        if (!u.n || u.retreat || (u.parked && u.node === c.id) || (!u.parked && u.A.aim === c.id) || !hostile(world, u.o, o) || !allied(world, u.o, T.owner)) continue; // (those parked there or aiming for it are counted already)
        const h = C.reach(u)[c.id];
        if (!answers(u, T, h)) continue;
        if (u.call && world.clock + (h + PLAN_MARGIN_H) * HOUR_MS <= battleAt) rs.push({ u, h, v: uv(u) });
        else if (world.clock + h * HOUR_MS <= battleAt + PLAN_RETAKE_HOURS * HOUR_MS) later += uv(u); // too late for the battle, soon enough to take it straight back
      }
      if (rs.length) {
        const need = mine + V, all1 = rs.reduce((a, x) => a + x.v, 0);
        if (C.tier[c.id] > 0 || E + all1 >= need / PLAN_FAIR) for (const u of pickResponders(rs, E, need * PLAN_DEFEND)) { E += uv(u); (c.expect ??= []).push(u.A.id); }
      }
    } else if (c.attack && !PLAN_OPTIONS.meet) { // (the 8 Dec rule, for measuring: only admirals parked next door answer)
      let near = 0;
      for (const v of adj.get(c.id) || []) for (const x of C.parked) if (x.at === v && hostile(world, x.A.owner, o)) near += x.v * pv(x.A.owner);
      E += Math.min(near, Math.max(0, (mine + V) / PLAN_DEFEND - E));
    }
    const fleetThere = E > 0 && (E - E0 + mob) >= PLAN_MOBILE * E;
    let q0 = E > 0 ? mine / E : Infinity, q = E > 0 ? (mine + V) / E : Infinity;
    // Defending: is he one of the fleets the council sends (the best fit among those who could be there in time)?
    // Defending: the attackers on their way named the fleets they expect to meet them (A.meet, the council's appointment). If
    // he's one, he goes. If others are and can still make it, he leaves it to them. With no appointment (an ordered attack,
    // or nobody could be expected) he goes if he's needed, unless he'd be far too much and a fleet nearer its size can go.
    let chosen = true, named = false;
    if (!c.attack && E > 0 && PLAN_OPTIONS.meet) {
      const ap = C.appointed.get(c.id);
      const able = (u) => u.A !== A && u.n > 0 && !u.retreat && u.node !== c.id && allied(world, u.o, o) && (!u.parked || (u.free && !pinned(world, planets[u.node], u.o))) && world.clock + (C.reach(u)[c.id] + PLAN_MARGIN_H) * HOUR_MS <= battleAt;
      if (ap?.has(A.id)) { named = true; for (const u of C.units) if (ap.has(u.A.id) && able(u)) mine += u.v; } // (the others named with him come too)
      else if (c.stay) chosen = true;
      else if (PLAN_OPTIONS.appoint && ap && C.units.some((u) => ap.has(u.A.id) && able(u))) chosen = false;
      else if (q > hi && C.units.some((u) => u.parked && able(u) && (mine + u.v) / E >= 1 / PLAN_FAIR && (mine + u.v) / E <= hi)) chosen = false;
      if (named) { q = (mine + V) / E; if (q0 >= 1) q0 = 0.99; } // judged with everyone named beside him; he is needed
    }
    let score, why;
    if (E <= 0) { score = mine0 > 0 ? 1.3 : 2.2; why = mine0 > 0 ? 'support' : 'take'; } // (a friend is already taking it: no need for two)
    else if (!chosen) { score = 1.3; why = 'support'; } // a better-fitting fleet of his side answers this one
    else if (inBand(q) && q0 < 1) { score = 3 + close(q) + (c.attack ? 0 : PLAN_MEET) + (named ? PLAN_NAMED : 0); why = 'engage'; }
    else if (q < 1 / PLAN_FAIR) {
      // Free admirals of his side who could get there in time for the battle to make it even.
      let help = 0;
      for (const u of C.units) if (u.A !== A && u.free && u.node !== c.id && allied(world, u.o, o) && !pinned(world, planets[u.node], u.o) && world.clock + (C.reach(u)[c.id] + PLAN_MARGIN_H) * HOUR_MS <= battleAt) help += u.v;
      const qh = (mine + V + help) / E;
      if (qh < 1 / PLAN_FAIR && c.attack) short.push({ id: c.id, need: E / PLAN_FAIR, hours: c.hours, cut: !!c.cut }); // too strong for him and those in time: with more of his player's admirals? (rally, below)
      if (qh >= 1 / PLAN_FAIR) { score = 2.6 + 0.3 * close(Math.min(qh, hi)); why = 'join'; }
      else if (PLAN_OPTIONS.hopeless) { score = 1 + 0.5 * q * PLAN_FAIR; why = 'press'; }
      else score = -Infinity; // he'd throw his ships away: not worth it (unless it's his side's shipyards, below)
    } else if (!fleetThere && q >= 1.2) { score = 2 + 0.3 * Math.min(1, (hi * 2) / q); why = 'take'; }
    else if (inBand(q)) { score = 1.4; why = 'support'; }
    else if (!c.attack && q0 < 1) { score = PLAN_REPEL; why = 'repel'; } // a raid on his side's world that he outmatches: drive it off
    else { score = 1.2 - 0.1 * Math.min(1, q / 10); why = 'press'; }
    // A world he couldn't keep isn't worth taking: its holder's fleets that would be there soon after outmatch him (they'd take it
    // straight back and he'd have gone nowhere: the weaker side gathers and fights, it doesn't trade empty worlds).
    if (why === 'take' && c.attack && !isOrdered && PLAN_OPTIONS.keepable && later > 0 && mine + V < (E + later) / PLAN_FAIR) { dropped++; continue; }
    // His side's shipyards under attack, and not yet safe without him: defend them, whatever the odds. A world with a real
    // share of them comes before everything; one shipyard world among many (PLAN_CORE) before taking worlds, as on 10 Dec.
    if (!c.attack && fleetThere && T.yards.length && q0 < PLAN_DEFEND) {
      const floor = C.tier[c.id] > 0 || (PLAN_OPTIONS.ownHome && c.id === A.planet) ? PLAN_DEFEND_YARDS : chosen ? PLAN_DEFEND_SOME : 0; // (his own shipyard world always comes first)
      if (score < floor) { score = floor + 0.1 * close(Math.max(q, 1 / PLAN_FAIR)); why = 'defend'; }
    }
    if (score === -Infinity) { dropped++; continue; }
    if (why === 'engage' && mine0 > 0 && q0 < 1 / PLAN_FAIR) score += PLAN_ANSWER; // a friend went in too weak counting on help: answer him
    score -= (c.attack ? PLAN_HOUR : PLAN_HOUR_DEFEND) * c.hours; // any distance is worth it to defend in time (owner, 10 Dec 2026)
    if (c.id === A.aim) score += PLAN_KEEP;
    if (isOrdered) score += PLAN_ORDERED;
    if (tracing) c.odds = [Math.round(mine + V), Math.round(E), Math.round(((battleAt - world.clock) / HOUR_MS) * 10) / 10]; // the journal: his side with him, the enemy (true strength), hours to the battle
    if (PLAN_OPTIONS.debug) c.dbg = { E, E0, M: mine + V, V, built, t: world.clock, battleAt, there: C.units.filter((u) => u.node === c.id && hostile(world, u.o, o)).map((u) => u.A.id), exp: c.expect || [] };
    if (c.stay) { if (!stayC || score > stayC.score) stayC = { ...c, score, why }; continue; }
    // Outer worlds first (below): shipyard worlds wait until the outer worlds have been weighed.
    if (c.attack && T.owner !== null) {
      const battleOn = !!sg0 && mine0 > 0;
      if (C.tier[c.id] > 0 && !battleOn) { cores.push({ ...c, score, why, isOrdered }); continue; }
      if (mine0 <= 0 && C.tier[c.id] < (openTier.get(T.owner) ?? Infinity)) openTier.set(T.owner, C.tier[c.id]);
    }
    offer({ ...c, score, why });
  }
  // Outer worlds first: a world with a real share of its holder's shipyards isn't attacked while he could take a lesser world
  // of theirs that no friend is already dealing with (so with several admirals one takes the outer world and the next may go
  // on: owner, 8 Dec 2026, "1 of player 1's fleets will fight 1, 2 will gang up on the second and the 4th one will attack and
  // take a planet"). Not when his player ordered it; not when the war is decided (he alone outmatches everything they have
  // PLAN_DECIDED times over): then he ends it. And its defenders get fair warning (see fairWarning).
  cores.sort((a, b) => C.tier[a.id] - C.tier[b.id] || a.hours - b.hours);
  for (const c of cores) {
    const ow = planets[c.id].owner;
    if (PLAN_OPTIONS.outerFirst && !c.isOrdered && foe === undefined && C.tier[c.id] > (openTier.get(ow) ?? Infinity) && V < PLAN_DECIDED * C.total(ow)) { dropped++; continue; }
    if (c.s.mine <= 0 && C.tier[c.id] < (openTier.get(ow) ?? Infinity)) openTier.set(ow, C.tier[c.id]);
    if (!fairWarning(world, C, A, c.id, c.hours)) { dropped++; if (note === null || c.hours < noteH) { note = c.id; noteH = c.hours; } continue; }
    offer(c);
  }
  // Going home for the ships built there while he was away (what a watching player does with Come home): worth it when they'd
  // add a good share to his fleet and he has no fair fight or world to take; before taking worlds when they'd double his fleet
  // or make him a match for an enemy fleet near (owner, 10 Dec 2026, see PLAN_GATHER_FACE).
  const mayHome = P.id !== A.planet && homeMine && homeBest < Infinity && foe === undefined && !(side(A.planet).foe > 0); // home under attack: that's a defend target, judged like any other
  if (mayHome) {
    const wait = rated(world, waitingFor(world, A), o), share = wait / Math.max(1, V);
    let score = 1.8 + 0.4 * Math.min(1, share) - PLAN_HOUR * (homeBest / speed);
    if (share >= PLAN_GATHER) {
      // Too weak for an enemy fleet near, but a match for it with the ships waiting at home: gather first.
      const near = [];
      for (const x of C.parked) if (hostile(world, x.A.owner, o) && best[x.at] / speed <= PLAN_NEAR_HOURS) near.push(x.v * pv(x.A.owner));
      for (const [id, L] of C.coming) if (best[id] / speed <= PLAN_NEAR_HOURS) for (const c of L) if (hostile(world, c.o, o)) near.push(c.v * pv(c.o));
      if (share >= PLAN_GATHER_BIG || near.some((E) => V / E < 1 / PLAN_FAIR && (V + wait) / E >= 1 / PLAN_FAIR)) score = Math.max(score, PLAN_GATHER_FACE - PLAN_HOUR_DEFEND * (homeBest / speed));
    }
    const far = guard !== undefined && leashed({ id: A.planet, hours: homeBest / speed, attack: false }); // too far from the world he's ordered to defend
    const g = { id: A.planet, score, why: 'gather', hours: homeBest / speed, cut: !(best[A.planet] < Infinity) };
    if (share >= PLAN_GATHER && !far) {
      // (home lies back the way he came: only with nothing ahead, like anything else back there, unless the ships waiting would double his fleet)
      if (back !== null && share < PLAN_GATHER_BIG && firstHop(g) === back) { if (!pickBack || g.score > pickBack.score) pickBack = g; }
      else if (!pick || score > pick.score) pick = g;
    }
  }
  if (!pick && pickBack) pick = pickBack; // nothing ahead that he may do: back it is
  // Nothing he may do out here (everything in reach is too strong for him, or too far from his shipyards): home, to cover
  // them and gather strength.
  if (mayHome && !pick && !stayC && dropped && guard === undefined) pick = { id: A.planet, score: 0, why: backH !== null && backH(P.id) > leash ? 'cover' : 'gather', hours: homeBest / speed, cut: !(best[A.planet] < Infinity) };
  // Ordered to defend a world and with nothing he may do from here: back to it.
  // (21 Dec 2026: by the cut-off search too. A world of his side on the way with an enemy coming for it is no way through for
  // `best`, so with the post out of reach that way he sat where he was, "building up": 810 ships at Moroka III for half an hour
  // with Defend Pyrorvex III, the only way there running through Cororis Major.)
  const postBest = guard === undefined ? Infinity : best[G.id] < Infinity ? best[G.id] : best2 ? best2[G.id] : Infinity;
  if (guard !== undefined && !pick && !stayC && P.id !== G.id && postBest < Infinity) pick = { id: G.id, score: 0, why: 'cover', hours: postBest / speed, cut: !(best[G.id] < Infinity) };
  // Combining (owner, 21 Dec 2026, combineHours): an attack too strong for him, and enough of his player's admirals with the
  // same purpose (no order, or the same Fight a player order) to make it fair between them: where he would have gone home for
  // ships or sat building up, he moves up to the last friendly world on the way and waits for them, when that is the quicker.
  // Ordered to defend he stays by his post instead. The attack itself is still decided as ever, once they are near enough.
  const rally = () => {
    if (guard !== undefined || !short.length) return null;
    if (PLAN_OPTIONS.noTurn && A.why === 'gather' && A.aim === A.planet && A.came?.to === P.id) return null; // on his way home for ships: he finishes the trip (no turning back and forth)
    const same = foe !== undefined ? (B) => B.order?.kind === 'player' && B.order.to === foe : (B) => (B.order?.kind ?? 'none') === 'none';
    let r = null;
    for (const s of short) { const x = combineHours(world, C, A, V, s.id, s.need, s.hours, same); if (x?.me && (!r || x.t < r.t || (x.t === r.t && s.id < r.id))) r = { ...s, t: x.t }; }
    return r;
  };
  const rallyMove = (r) => {
    const pr = r.cut ? prev2 : prev;
    let hop = r.id;
    while (pr[hop] !== P.id) hop = pr[hop];
    if (back !== null && hop === back) return null; // (not straight back the way he came)
    return hop !== r.id && allied(world, planets[hop].owner, o) ? { hop, target: r.id, why: 'rally', within: r.t } : { stay: true, target: r.id, why: 'rally', within: r.t };
  };
  // Fighting where he is beats leaving when it scores higher (an enemy is on its way here).
  const noted = note === null ? {} : { notice: note }; // a shipyard world he means to attack once its defenders have had fair warning
  if (stayC && (!pick || stayC.score > pick.score + 1e-9)) return { stay: true, target: P.id, why: stayC.why === 'intercept' && note !== null ? 'prepare' : stayC.why, ...noted };
  if (!pick) {
    if (guard !== undefined && P.id === G.id) return { stay: true, target: P.id, why: 'defend', ...noted };
    if (!cands.length) return null; // nothing in reach at all: nextHop decides (2.0: wait for a battle, or nothing to do)
    if (note === null && !(backH !== null && P.id === H.id && leash < PLAN_REACH_HOURS)) {
      const r = rally();
      const m = r && rallied(world, A) + r.t <= (rated(world, waitingFor(world, A), o) >= PLAN_GATHER * V ? 2 * (homeBest / speed) + r.hours : PLAN_RALLY_HOURS) ? rallyMove(r) : null;
      if (m) return m;
    }
    // Targets in reach, but none he may go for: he holds where he is (at his shipyards with an enemy fleet near, preparing an
    // attack on a shipyard world, or building up until he's a match for something).
    return { stay: true, target: note ?? P.id, why: backH !== null && P.id === H.id && leash < PLAN_REACH_HOURS ? 'guard' : note !== null ? 'prepare' : 'muster', ...noted };
  }
  if (pick.why === 'gather') { const r = rally(), m = r && rallied(world, A) + r.t <= 2 * pick.hours + r.hours ? rallyMove(r) : null; if (m) return { ...m, ...noted }; } // combining is quicker than the ships at home
  let hop = pick.id;
  const pr = pick.cut ? prev2 : prev;
  while (pr[hop] !== P.id) hop = pr[hop];
  return { hop, target: pick.id, why: pick.why, hours: pick.hours, ...(pick.expect ? { expect: pick.expect } : {}), ...(pick.dbg ? { dbg: pick.dbg } : {}), ...(pick.odds ? { odds: pick.odds } : {}), ...noted };
}

/**
 * Combining (owner, 21 Dec 2026: "if it's faster than getting more ships combining with another fleet should be one of the
 * things they do", for anything they do, not only attack orders). The hours until enough of his player's admirals with the
 * same purpose (`same`) could be at `to` to bring `need` between them, the nearest first: { t, me } (me: he is one of those
 * it takes), or null when all of them together couldn't. Those flying home don't count (they aren't coming) unless `homeToo`:
 * with the same Attack order they turn round for it at their next stop.
 */
function combineHours(world, C, A, V, to, need, hours, same, homeToo = false) {
  const rs = [{ a: A, h: hours, v: V }];
  for (const u of C.units) {
    if (u.A === A || !u.n || u.retreat || u.o !== A.owner || u.A.recall || !same(u.A) || (!homeToo && !u.parked && u.A.aim === u.A.planet)) continue;
    const h = u.node === to ? 0 : C.raid(u)[to];
    if (h < Infinity) rs.push({ a: u.A, h, v: u.v });
  }
  rs.sort((x, y) => x.h - y.h || (x.a.id < y.a.id ? -1 : 1));
  let sum = 0, me = false;
  for (const x of rs) { sum += x.v; if (x.a === A) me = true; if (sum >= need) return { t: x.h, me }; }
  return null;
}
/** Combining: the hours he has already spent on this stretch of waiting for the others (A.rally: when it began; over once he goes for something else or is home). */
const rallied = (world, A) => { const h = A.rally ? (world.clock - A.rally.t) / HOUR_MS : 0; return h > PLAN_RALLY_STALE ? 0 : h; };

/**
 * An attack order's odds (13 Dec 2026): his true strength (V), what waits for him at home (wait) and what he'd meet at the
 * world he's ordered to attack: what stands there plus its side's fleets that could be there for the battle (E).
 */
function attackOdds(world, A, all, to) {
  const o = A.owner, T = world.planets[to], C = council(world), k = admiralPower(world, A), pv = (x) => versus(world, x, o);
  const V = rated(world, all, o) * k, wait = A.at === A.planet ? 0 : rated(world, waitingFor(world, A), o) * k;
  const me = C.units.find((x) => x.A === A), hours = me ? C.raid(me)[to] : Infinity;
  let E = 0;
  for (const [x, y] of C.stand.get(to) || []) if (hostile(world, x, o)) E += y.v * pv(x);
  for (const c of C.coming.get(to) || []) if (hostile(world, c.o, o) && allied(world, c.o, T.owner) && (!c.pass || (c.eta >= world.clock + hours * HOUR_MS && c.eta <= world.clock + hours * HOUR_MS + HOLD_MS))) E += c.v * pv(c.o);
  if (T.owner !== null && hours < Infinity) for (const u of C.units) {
    if (!u.call || u.node === to || (!u.parked && u.A.aim === to) || !hostile(world, u.o, o) || !allied(world, u.o, T.owner)) continue;
    if (answers(u, T, C.reach(u)[to]) && C.reach(u)[to] + PLAN_MARGIN_H <= hours + HOLD_MS / HOUR_MS) E += u.v * pv(u.o);
  }
  // friends who could be there for the battle too (they come to help an ordered attack: PLAN_ORDERED)
  let help = 0;
  if (hours < Infinity) for (const u of C.units) if (u.A !== A && u.free && u.node !== to && allied(world, u.o, o) && C.reach(u)[to] + PLAN_MARGIN_H <= hours + HOLD_MS / HOUR_MS) help += u.v;
  // (21 Dec 2026) and his side's fleets on their last lane there or already in the siege, when he'd be in the same battle: once
  // the first of a group had set off, the rest no longer counted him, found themselves too weak again and turned for home.
  if (hours < Infinity) for (const u of C.units) if (u.A !== A && !u.parked && u.n && !u.retreat && u.node === to && allied(world, u.o, o) && Math.abs(Math.max(0, u.t0 - world.clock) / HOUR_MS - hours) <= HOLD_MS / HOUR_MS - PLAN_MARGIN_H) help += u.v;
  return { V, wait, E, hours, help };
}

/** Would this fleet, `h` hours away, come to defend world T? (28 Dec 2026, nearest war first: an ally's world only from near; its own player's from anywhere.) */
const answers = (u, T, h) => !PLAN_OPTIONS.nearFirst || u.o === T.owner || h <= PLAN_FAR_HOURS;

/** Is his attack order waiting for strength (the world is held too strongly for him for now)? For the page. */
export function attackOnHold(world, A) {
  if (!A?.active || A.order?.kind !== 'attack' || !world.planets[A.order.to] || !hostile(world, world.planets[A.order.to].owner, A.owner)) return false;
  const ships = admiralShips(world, A);
  if (!countShips(ships)) return false;
  const x = attackOdds(world, A, armada(A, ships), A.order.to);
  return x.V + x.wait + x.help < x.E / PLAN_FAIR;
}

/**
 * Where a parked admiral goes next for `plan` (from admiralPlan), with these ships: { hop, target, why? }, { stay: true, … }
 * or null. Orders (13 Dec 2026: "even when one or both players command their admirals"): an admiral with an attack order
 * still defends his side's shipyards first when they're attacked and need him; comes home for waiting ships first when he's
 * too weak for what's there; acts on his own choice while the world is held too strongly even then (he doesn't throw his
 * fleet away: the order stands and he goes when he has the strength); and gives a shipyard world's defenders fair warning.
 */
function admiralRoute(world, A, P, ships, plan) {
  const all = armada(A, ships);
  const homeHop = () => { const hop = world.planets[A.planet].owner === A.owner ? homePlan(world, A.owner, P.id, A.planet, all).legs?.[0]?.to : null; return hop != null && lanesOf(world).get(P.id)?.has(hop) ? { hop, target: A.planet, why: 'gather' } : null; };
  // The way to an ordered world (21 Dec 2026): he flies the shortest way, fighting through whatever stands on it, unless the
  // first world on it that isn't his side's is one he'd lose at. Then he takes the way the odds were worked out for (attackOdds:
  // `raid`, where such a world costs its hold) when that is another way. (Measured on a live save: three fleets strong enough
  // for the ordered world flew at it through the fortress next door and were lost there.)
  const wayHop = (first) => {
    const pl = world.planets, mine = (x) => allied(world, pl[x].owner, A.owner);
    let cur = P.id, hop = first, wall = false;
    for (let i = 0; i < 8 && hop != null && hop !== plan.goal; i++) {
      if (!mine(hop)) { const y = attackOdds(world, A, all, hop); wall = y.V + y.help < y.E / PLAN_FAIR; break; }
      cur = hop; const st = nextHop(world, cur, A.owner, plan.goal, all); hop = st && !st.stay ? st.hop : null;
    }
    if (!wall) return first;
    const sp = laneSpeed(travelSpeed(fleetSpeed(world, all))), toll = (x) => (x === plan.goal || mine(x) ? 0 : (HOLD_MS / HOUR_MS) * sp);
    const dg = laneSearch(world, plan.goal, (x) => !atPeace(world, pl[x].owner, A.owner), toll);
    let best = first, bestD = Infinity;
    for (const v of lanesOf(world).get(P.id) || []) { if (atPeace(world, pl[v].owner, A.owner) && v !== plan.goal) continue; const d = Math.hypot(pl[v].x - P.x, pl[v].y - P.y) + toll(v) + dg[v]; if (d < bestD - 1e-9) { bestD = d; best = v; } }
    return best;
  };
  if (plan.goal === null) {
    const w = warPlan(world, A, P, all, plan.foe, plan.guard);
    // Fight a player (18 Dec 2026): too weak for anything of theirs, he waited where he stood for as long as it took, with the
    // ships built at home piling up there (measured: one ship for 41 hours with 285,000 cr waiting). Away from home with a
    // good share of his fleet waiting there, he goes and collects it, as with every other order.
    if (plan.foe !== undefined && w?.stay && w.why === 'muster' && P.id !== A.planet) {
      const k = admiralPower(world, A);
      if (rated(world, waitingFor(world, A), A.owner) * k >= PLAN_GATHER * rated(world, all, A.owner) * k) { const g = homeHop(); if (g) return g; }
    }
    if (w) return w;
    if (plan.guard !== undefined) return P.id === plan.guard ? { stay: true, target: P.id, why: 'defend' } : nextHop(world, P.id, A.owner, plan.guard, all);
  } else if (A.order?.kind === 'attack') {
    const own = warPlan(world, A, P, all);
    const x = attackOdds(world, A, all, plan.goal);
    const flight = () => laneSearch(world, plan.goal, (y) => !atPeace(world, world.planets[y].owner, A.owner))[P.id] / laneSpeed(travelSpeed(fleetSpeed(world, all)));
    // (28 Dec 2026, nearest war first: his own player's worlds always come before the order; an ally's only when it is no further
    // off than the world he was ordered to attack.)
    if (own?.why === 'defend' && (!PLAN_OPTIONS.nearFirst || own.stay || world.planets[own.target].owner === A.owner || own.hours <= flight())) return own;
    const weak = x.V + x.help < x.E / PLAN_FAIR;
    // (Once he has turned for home to gather he finishes the trip: the odds shift with where he stands, and he flew back and
    // forth between "gather" and "attack" having done neither. 18 Dec 2026, no turning straight back.)
    const homeward = PLAN_OPTIONS.noTurn && A.came?.to === P.id && A.came.n === countShips(all) && A.why === 'gather' && A.aim === A.planet;
    // Too weak alone, strong enough with his player's other admirals who have the same order (21 Dec 2026, combineHours): he
    // moves up to the last friendly world on the way and waits for them there, and they go in together, unless going home
    // for ships and coming back would be quicker. (Its defenders' fair warning starts now, not when the last one arrives.)
    if (weak) {
      const C = council(world), me = C.units.find((u) => u.A === A), homeH = me ? C.raid(me)[A.planet] ?? Infinity : Infinity;
      const r = x.hours < Infinity ? combineHours(world, C, A, x.V, plan.goal, x.E / PLAN_FAIR, x.hours, (B) => B.order?.kind === 'attack' && B.order.to === plan.goal, true) : null;
      // Every admiral with the order comes, the ones flying home for ships too (owner, 21 Dec 2026: Leigh "wanted to attack world forge
    // with 11 admirals which were strong enough to take it but none of them attacked"): for as long as home and back would take
    // when there are ships there worth going for, else a day at most.
      const within = r ? Math.max(r.t, x.hours) : Infinity, spent = rallied(world, A) + within;
      if (r && spent <= (x.wait >= PLAN_GATHER * x.V ? 2 * homeH + x.hours : PLAN_RALLY_HOURS)) {
        const step = nextHop(world, P.id, A.owner, plan.goal, all), warn = PLAN_OPTIONS.notice && C.tier[plan.goal] > 0 && world.planets[plan.goal].owner !== null ? { notice: plan.goal } : {}; // (kept all the while he waits: dropped, the warning would start again)
        const hop = step && !step.stay && step.hop != null ? wayHop(step.hop) : null;
        const up = hop != null && hop !== plan.goal && allied(world, world.planets[hop].owner, A.owner); // (the way he'd fly to attack it, as far as it runs through his side's worlds)
        return up ? { hop, target: plan.goal, why: 'rally', within, ...warn } : { stay: true, target: plan.goal, why: 'rally', within, ...warn };
      }
    }
    if (weak || homeward) {
      if (x.wait >= PLAN_GATHER * x.V) { const g = homeHop(); if (g) return g; }
      if (weak && own) return own;
    }
    // A shipyard world: its defenders get fair warning first (see fairWarning); he sets off when they could be there.
    if (x.hours < Infinity && !fairWarning(world, council(world), A, plan.goal, x.hours)) return { stay: true, target: plan.goal, why: 'prepare', notice: plan.goal };
    const step = nextHop(world, P.id, A.owner, plan.goal, all, plan.foe);
    if (step && !step.stay && step.hop != null && step.hop !== plan.goal) { const hop = wayHop(step.hop); if (hop !== step.hop) return { ...step, hop }; }
    return step;
  }
  return nextHop(world, P.id, A.owner, plan.goal, all, plan.foe);
}

/** An admiral's orders as admiralRoute's plan (without changing anything): { goal, foe, guard }. */
const orderPlan = (A) => { const o = A.order || {}; return { goal: o.kind === 'attack' ? o.to : null, foe: o.kind === 'player' ? o.to : undefined, guard: o.kind === 'defend' ? o.to : undefined }; };

/** For the map: where a parked admiral goes next right now ({ hop, target, why? }), or null if he stays. */
export function admiralNextMove(world, A) {
  if (!A?.active || A.at === null || admiralWaits(world, A)) return null;
  const P = world.planets[A.at], ships = admiralShips(world, A);
  if (A.recall || !countShips(ships)) return A.planet === P.id ? null : { hop: A.planet, target: A.planet, home: true };
  const next = admiralRoute(world, A, P, ships, orderPlan(A));
  return next?.stay ? null : next;
}

/** One round of 3.0 dispatch: every parked admiral with somewhere to go sets off. Returns how many left. */
function admiralRound(world, first) {
  let sent = 0;
  const list = Object.values(world.admirals).filter((A) => A.active);
  // Safety net: an admiral who is neither parked nor flying (his fleet went missing) goes home.
  for (const A of list) if (A.at === null && !world.fleets.some((f) => f.id === A.fleet && f.adm === A.id)) {
    const H = world.planets[A.planet];
    if (H.owner === A.owner) { A.at = H.id; A.fleet = null; } else disband(world, A, 'the admiral\'s home world has fallen');
  }
  const parked = list.filter((A) => A.active && A.at !== null);
  if (first !== null) parked.sort((a, b) => (b.at === first) - (a.at === first));
  for (const A of parked) {
    const P = world.planets[A.at];
    if (!allied(world, P.owner, A.owner)) { sendAdmiralHome(world, A, P, {}, undefined, 'unwelcome'); continue; } // shouldn't happen: capture sends him off
    if (siegeHeld(world, P, A.owner)) continue; // 18 Dec 2026: a siege here with his enemies in it holds him, going home too (a recall waits till it's over)
    const stacks = P.garrison.filter((g) => g.n > 0 && g.adm === A.id && g.owner === A.owner && canFly(world, g.design));
    const ships = {};
    for (const g of stacks) ships[g.design] = (ships[g.design] || 0) + g.n;
    const plan = admiralPlan(world, A, P, ships);
    if (!plan) continue;
    if (plan.home) {
      if (PLAN_OPTIONS.stopNear && pinned(world, P, A.owner)) continue; // (measuring only: an enemy on its last lane here holds him too)
      for (const g of stacks) g.n = 0;
      tidyGarrison(P);
      if (sendAdmiralHome(world, A, P, ships, undefined, A.recall ? A.back ?? 'called' : 'alone')) sent++; // (a recall the game set itself, stopped on his way home by a siege, keeps its first reason)
      continue;
    }
    const all = armada(A, ships);
    const next = admiralRoute(world, A, P, ships, plan);
    // Fair warning before an attack on a shipyard world: the clock starts the first time he means to (see fairWarning).
    if (next?.notice != null) { if (A.notice?.to !== next.notice) { A.notice = { to: next.notice, at: world.clock }; sent++; } } // (counts as a move: the defenders decide again at once)
    else if (A.notice) delete A.notice; // he no longer means to (or he's setting off for it now: his aim says so from here on)
    // Combining: one stretch of waiting for the others at a time (rallied), over once he goes for something else or is home.
    if (next?.why === 'rally') { if (!A.rally || rallied(world, A) === 0) A.rally = { t: world.clock }; }
    else if (A.rally && (P.id === A.planet || (next && !next.stay && next.why !== 'gather' && next.why !== 'cover'))) delete A.rally;
    if (!next || next.stay || !mayLeave(world, A.owner, P, next.hop, all)) continue;
    for (const g of stacks) g.n = 0;
    tidyGarrison(P);
    const f = setOff(world, null, A.owner, P, next.hop, ships, plan.goal, all);
    if (next.expect?.length) A.meet = { at: next.target, by: next.expect }; else delete A.meet; // the fleets he expects to meet him there (the council's appointment)
    if (PLAN_OPTIONS.debug) A.dbg = next.dbg;
    A.came = { from: P.id, to: next.hop, n: countShips(all) }; // (for "no turning straight back", warPlan)
    delete A.back;
    noteAdmiral(world, A, 'go', { from: P.id, hop: next.hop, target: next.target, why: next.why ?? null, n: countShips(ships), val: Math.round(fleetValue(world, all)), ...(A.order?.kind && A.order.kind !== 'none' ? { order: A.order.kind, to: A.order.to } : {}), ...(next.odds ? { odds: next.odds } : {}), ...(next.expect?.length ? { expect: next.expect } : {}) });
    f.adm = A.id; A.at = null; A.fleet = f.id; A.aim = next.target; A.why = next.why ?? null; // 3.0 war planner: where and why he.s heading, for everyone else.s plans and the panel
    if (P.id === first) f.first = world.clock;
    sent++;
  }
  return sent;
}

/** Why a parked admiral isn't leaving: 'home' (waiting for ships), 'defend' (ordered to), 'meet' (an enemy fleet is coming here and he'll fight it), 'guard' (an enemy fleet is too near his shipyards to leave them), 'muster' (everything in reach is too strong for him yet), 'pinned', 'siege', 'nothing', or null (he'd go). */
export function admiralWaits(world, A) {
  if (!A?.active || A.at === null) return null;
  const P = world.planets[A.at], ships = {};
  if (siegeHeld(world, P, A.owner)) return 'held';
  for (const g of P.garrison) if (g.n > 0 && g.adm === A.id && canFly(world, g.design)) ships[g.design] = (ships[g.design] || 0) + g.n;
  if (!countShips(ships) && P.id === A.planet && !A.recall) return 'home';
  if (A.recall || !countShips(ships)) return A.order?.kind === 'defend' && A.order.to === P.id ? 'defend' : null;
  const plan = orderPlan(A), goal = plan.goal;
  const all = armada(A, ships), next = admiralRoute(world, A, P, ships, plan);
  if (next?.stay) return ['guard', 'muster', 'intercept', 'prepare', 'defend', 'rally'].includes(next.why) && !(next.why === 'defend' && plan.guard === undefined) ? next.why : 'meet';
  if (!next) return goal === null && nextHop(world, P.id, A.owner, null) ? 'siege' : 'nothing';
  if (lateForSiege(world, P, next.hop, all)) return 'siege';
  if (pinned(world, P, A.owner)) return 'pinned';
  return null;
}

/**
 * For the page (owner, 19 Dec 2026: "players are confused when an admiral isn't doing what they are telling it to do… make it
 * more clear what a admiral is doing and why and when an admiral is disobeying orders and why"): his order, what he is doing
 * right now, and how the two stand:
 *   { order: { kind: 'none' | 'attack' | 'defend' | 'player' | 'home', to }, then (the standing order under a Come home),
 *     doing: 'siege' | 'falling-back' | 'flying' | 'waiting' | 'leaving', at (the world: of the siege / his next stop / where
 *     he stands), target + why (where he is heading and the planner's reason), wait (admiralWaits, when waiting), until,
 *     follows: 'free' (no order) | 'yes' | 'preparing' (the order stands and he is getting ready for it) | 'cant' (he has
 *     no choice: something holds him) | 'no' (he has chosen to do something else first), reason (a code the page turns into
 *     a sentence), enemyAhead }
 * Owner, 19 Dec 2026: "when i said not following orders i meant more as in a admiral choosing to do something that's not
 * requested… if they are in a siege they have no choice": so 'no' is only ever his own choice.
 * Changes nothing. Reasons: on-way, battle, through, coming-home, to-post, at-post, in-reach (yes); gather, build-up, warning,
 * late, no-ships (preparing); siege-first, in-flight, won-elsewhere (with `from` and `winner`), beaten, alone, unwelcome, pinned, nothing (cant); shipyards,
 * too-strong, enemy-coming, guard, intercept, other (no).
 */
export function admiralReport(world, A) {
  if (!A?.active) return null;
  const o = A.order || { kind: 'none' }, home = A.planet;
  const called = !!A.recall && (A.back ?? 'called') === 'called'; // the player's Come home (the game's own recall, after a siege stopped a retreat, isn't an order)
  const order = called ? { kind: 'home', to: home } : { kind: o.kind || 'none', to: o.to };
  const f = A.fleet !== null ? world.fleets.find((x) => x.id === A.fleet) : null;
  const base = { order, ...(called && o.kind && o.kind !== 'none' ? { then: { kind: o.kind, to: o.to } } : {}) };
  const out = (doing, [follows, reason], extra) => ({ ...base, doing, follows: order.kind === 'none' ? 'free' : follows, reason, ...extra });
  const isGoal = (id) => id != null && (order.kind === 'attack' || order.kind === 'defend' ? id === order.to : order.kind === 'player' ? world.planets[id]?.owner === order.to : order.kind === 'home' ? id === home : false);
  const back = () => (A.back && A.back !== 'called' ? A.back : countShips(admiralShips(world, A)) ? 'beaten' : 'alone');
  // How a move to `target` for the planner's reason `why` stands with the order.
  const move = (target, why) => {
    if (order.kind === 'home') return target === home ? ['yes', 'coming-home'] : ['cant', 'in-flight'];
    if (why === 'gather' && target === home && order.kind !== 'defend') return ['preparing', 'gather'];
    if (why === 'rally' && order.kind !== 'defend') return ['preparing', 'rally']; // moving up to wait for his player's other admirals (combining, 21 Dec 2026)
    if (order.kind === 'defend') return isGoal(target) || why === 'cover' ? ['yes', 'to-post'] : ['yes', 'in-reach']; // (Defend: he fights and captures within reach of it)
    if (isGoal(target)) return ['yes', 'on-way'];
    if (why === 'defend' || why === 'repel') return ['no', 'shipyards'];
    return ['no', order.kind === 'attack' ? 'too-strong' : 'other'];
  };
  if (f) {
    const L = f.legs[f.leg], S = world.planets[L.to];
    const early = order.kind !== 'none' && A.orderAt != null && A.orderAt > f.depart; // this flight began before the order was given
    if (f.wait != null) {
      const sg = world.sieges.find((x) => x.id === f.wait);
      let how = order.kind === 'home' ? ['cant', 'siege-first'] : isGoal(S.id) ? ['yes', 'battle'] : order.kind === 'defend' ? ['yes', 'in-reach'] : A.aim !== S.id && isGoal(A.aim) ? ['yes', 'through'] : order.kind === 'attack' ? ['no', 'too-strong'] : ['cant', 'siege-first'];
      if (early && !isGoal(S.id) && order.kind !== 'home') how = ['cant', 'siege-first']; // (he was on his way here before the order came)
      return out('siege', how, { at: S.id, target: S.id, until: sg?.startsAt ?? world.clock });
    }
    if (f.retreat) return out('falling-back', order.kind === 'home' ? ['yes', 'coming-home'] : ['cant', back()], { at: S.id, target: home, until: f.next });
    if (f.won != null && order.kind !== 'home') return out('flying', ['cant', 'won-elsewhere'], { at: S.id, target: f.to, from: f.from, winner: f.won, until: f.next });
    let how = move(A.aim ?? f.to, A.why);
    if (early && how[0] !== 'yes') how = ['cant', 'in-flight']; // set off before the order came, for something else: the order starts at his next stop
    return out('flying', how, { at: S.id, target: A.aim ?? f.to, why: A.why ?? null, until: f.next, ...(how[1] === 'in-flight' && !allied(world, S.owner, A.owner) ? { enemyAhead: true } : {}) });
  }
  if (A.at === null) return null;
  const P = world.planets[A.at], w = admiralWaits(world, A), here = { at: P.id, ...(w ? { wait: w } : {}) };
  if (w) {
    const post = order.kind === 'defend' && (order.to === P.id || w === 'defend');
    const how = w === 'held' ? (isGoal(P.id) && order.kind !== 'home' ? ['yes', 'battle'] : ['cant', 'siege-first'])
      : w === 'home' ? ['preparing', 'no-ships']
      : w === 'defend' ? ['yes', 'at-post']
      : w === 'pinned' ? (post ? ['yes', 'at-post'] : ['cant', 'pinned']) // (the rule: nobody leaves a world an enemy fleet is on its last lane to)
      : w === 'meet' ? (post ? ['yes', 'at-post'] : ['no', 'enemy-coming'])
      : w === 'guard' ? (post ? ['yes', 'at-post'] : ['no', 'guard'])
      : w === 'muster' ? (post ? ['yes', 'at-post'] : ['preparing', 'build-up'])
      : w === 'rally' ? ['preparing', 'rally']
      : w === 'intercept' ? (order.kind === 'defend' ? ['yes', 'in-reach'] : ['no', 'intercept'])
      : w === 'prepare' ? (order.kind === 'defend' ? ['yes', 'in-reach'] : ['preparing', 'warning'])
      : w === 'siege' ? ['preparing', 'late']
      : ['cant', 'nothing'];
    return out('waiting', order.kind === 'home' && w !== 'held' ? ['yes', 'coming-home'] : how, here);
  }
  const next = admiralNextMove(world, A);
  if (!next) return out('waiting', order.kind === 'home' ? ['yes', 'coming-home'] : ['yes', 'on-way'], here);
  if (next.home) return out('leaving', order.kind === 'home' ? ['yes', 'coming-home'] : ['cant', back()], { ...here, target: home, why: 'gather' });
  return out('leaving', move(next.target, next.why ?? null), { ...here, target: next.target, why: next.why ?? null });
}

/** Ships an admiral leads right now ({ design: n }, flagship not included): his fleet's, or those parked with him. */
export function admiralShips(world, A) {
  if (!A) return {};
  if (A.fleet !== null) return { ...(world.fleets.find((f) => f.id === A.fleet)?.ships || {}) };
  const out = {};
  if (A.at !== null) for (const g of world.planets[A.at].garrison) if (g.n > 0 && g.adm === A.id) out[g.design] = (out[g.design] || 0) + g.n;
  return out;
}

/** Ships built at an admiral's home waiting for him to come back ({ design: n }). */
export function waitingFor(world, A) {
  const out = {};
  if (!A || A.at === A.planet) return out;
  for (const g of world.planets[A.planet].garrison) if (g.n > 0 && g.adm === A.id) out[g.design] = (out[g.design] || 0) + g.n;
  return out;
}

const ownAdmiral = (world, pid, aid) => {
  const A = world.admirals?.[aid];
  if (!A || !Object.hasOwn(world.admirals, aid)) return { error: 'No such admiral.' };
  if (A.owner !== pid) return { error: 'That isn\'t your admiral.' };
  return { A };
};

/**
 * Give an admiral orders (owner, 7 Dec 2026: "players will be able to tell them to attack certain planets defend or
 * fight specific players"): { kind: 'none' } (the nearest enemy), { kind: 'attack', to: world }, { kind: 'defend', to:
 * friendly world }, { kind: 'player', to: player }, or { kind: 'home' } (come home now to collect the ships waiting
 * there, then carry on with his orders). Returns { ok, error? }.
 */
export function setAdmiralOrder(world, pid, aid, order = {}) {
  const { A, error } = ownAdmiral(world, pid, aid);
  if (error) return { ok: false, error };
  if (!A.active) return { ok: false, error: `Admiral ${A.name} has no fleet: retake ${world.planets[A.planet].name} and build a shipyard there.` };
  const kind = order?.kind, to = order?.to;
  const me = playerName(world, pid);
  let text;
  if (kind === 'home') {
    if (world.planets[A.planet].owner !== pid) return { ok: false, error: `${world.planets[A.planet].name} isn't yours any more.` };
    if (A.at === A.planet) return { ok: false, error: `Admiral ${A.name} is already at home.` };
    A.recall = true; A.back = 'called'; text = `${me} called Admiral ${A.name} home to ${world.planets[A.planet].name}.`;
  } else if (kind === 'none') {
    A.order = { kind: 'none' }; text = `${me}: Admiral ${A.name} goes for the nearest enemy.`;
  } else if (kind === 'attack' || kind === 'defend') {
    const W = Number.isInteger(to) ? world.planets[to] : null;
    if (!W) return { ok: false, error: 'No such world.' };
    const friendly = allied(world, W.owner, pid);
    if (kind === 'attack' && atPeace(world, W.owner, pid)) return { ok: false, error: `You're at peace with ${playerName(world, W.owner)}: declare war in Diplomacy first.` };
    if (kind === 'attack' && friendly) return { ok: false, error: `${W.name} is held by you or an ally: you can only attack enemy or militia worlds.` };
    if (kind === 'defend' && !friendly) return { ok: false, error: `${W.name} isn't yours or an ally's: pick Attack to take it.` };
    A.order = { kind, to: W.id }; text = `${me}: Admiral ${A.name} will ${kind} ${W.name}.`;
  } else if (kind === 'player') {
    const X = Number.isInteger(to) ? world.players[to] : null;
    if (!X || X.id === pid) return { ok: false, error: 'No such player.' };
    if (!hostile(world, pid, X.id)) return { ok: false, error: `You aren't at war with ${X.name}.` };
    A.order = { kind, to: X.id }; text = `${me}: Admiral ${A.name} will fight ${X.name}.`;
  } else return { ok: false, error: 'No such order.' };
  if (kind !== 'home') { A.recall = false; if (A.back === 'called') delete A.back; }
  A.orderAt = world.clock; // (for the page: a fleet that had already set off when the order came finishes its hop first, admiralReport)
  noteAdmiral(world, A, 'order', { order: kind, ...(to !== undefined ? { to } : {}), ...(A.at !== null ? { at: A.at } : {}) });
  log(world, 'admiral', text, { planet: A.planet, players: [pid], admiral: A.id });
  if (world.auto) dispatchAll(world);
  return { ok: true };
}

/** Rename one of your admirals (1–30 characters). */
export function renameAdmiral(world, pid, aid, name) {
  const { A, error } = ownAdmiral(world, pid, aid);
  if (error) return { ok: false, error };
  const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!clean) return { ok: false, error: 'Give the admiral a name.' };
  if (clean === A.name) return { ok: true, name: clean };
  const old = A.name;
  A.name = clean;
  log(world, 'admiral', `${playerName(world, pid)} renamed Admiral ${old} to ${clean}.`, { planet: A.planet, players: [pid], admiral: A.id });
  return { ok: true, name: clean };
}

/**
 * Redesign an admiral's ship (owner: "this can be redesigned at any point"): any valid ship that can fly, worth at most
 * flagshipBudget(level). `design` null = back to the ready-made one. Counts from his next battle. Returns { ok, error? }.
 */
export function setFlagship(world, pid, aid, design) {
  const { A, error } = ownAdmiral(world, pid, aid);
  if (error) return { ok: false, error };
  if (design === null) { A.ship = readyShip(world, pid, A.level); A.custom = false; A.dflt = false; return { ok: true }; }
  const f = flagshipDesign(world, pid, design, A.level, `Admiral ${A.name}'s ship`);
  if (f.error) return { ok: false, error: f.error };
  const { id, cost } = f;
  A.ship = id; A.custom = true; A.dflt = false;
  delete A.stance; delete A.place; // the new ship fights the way the designer showed (setAdmiralStance)
  log(world, 'admiral', `${playerName(world, pid)} gave Admiral ${A.name} a new ship: ${world.designs[id].name} (${cost.toLocaleString()} cr).`, { planet: A.planet, players: [pid], admiral: A.id });
  return { ok: true };
}

/** Check a design as an admiral's ship at `level` and store it as one of the player's: { id, cost } or { error }. `whose` starts the too-dear message. */
function flagshipDesign(world, pid, design, level, whose) {
  const a = analyzeDesign(design);
  if (!a.ok) return { error: `“${design.name}” can't be built: ${a.errors[0]}` };
  const rp = researchProblem(world, pid, design); // 3.0 research: a redesigned ship follows it (the ready-made one doesn't: owner)
  if (rp) return { error: rp };
  const cap = flagshipBudget(level);
  if (a.cost > cap) return { error: `${whose} can be worth up to ${cap.toLocaleString()} cr at level ${level}; this one is ${a.cost.toLocaleString()} cr.` };
  if (!(a.byType?.[BT.THRUSTER] || a.byType?.[BT.MEGA] || a.byType?.[BT.GIGA] || a.byType?.[BT.TERA]) || a.travelSpeed < MIN_FLEET_SPEED) return { error: 'The admiral\'s ship needs thrusters: it has to fly with the fleet.' };
  try { const id = registerDesign(world, pid, design); world.designs[id].flagship = true; return { id, cost: a.cost }; } catch (e) { return { error: e.message }; }
}

/**
 * A player's default design for an admiral's ship at one level (owner, 15 Dec 2026: "use this ship as the default design for level n:
 * all level n admiral ships using the default design are changed to the new ship and all new admirals becoming level n are changed as
 * well but level n ships already customised by the player stay as they are"). world.flagshipDefaults = { [pid]: { [level]: design id } },
 * at the top level of the world (egress). A.dflt: the admiral's ship is the player's default (not customised by hand), so it follows
 * the default like a ready-made ship does. Set from an admiral's redesigned ship; on = false stops it (ships stay until the next level).
 */
export function setFlagshipDefault(world, pid, aid, on) {
  const { A, error } = ownAdmiral(world, pid, aid);
  if (error) return { ok: false, error };
  world.flagshipDefaults ??= {};
  const mine = (world.flagshipDefaults[pid] ??= {});
  if (!on) {
    delete mine[A.level];
    if (!Object.keys(mine).length) delete world.flagshipDefaults[pid];
    return { ok: true };
  }
  if (!A.custom) return { ok: false, error: 'Redesign the admiral\'s ship first: the ready-made ship is already the default.' };
  mine[A.level] = A.ship;
  A.dflt = true;
  let n = 0; // every admiral of this level on the ready-made ship or the old default gets the new one; hand-customised ones stay
  for (const B of Object.values(world.admirals))
    if (B !== A && B.owner === pid && B.level === A.level && (!B.custom || B.dflt)) { B.ship = A.ship; B.custom = true; B.dflt = true; n++; }
  log(world, 'admiral', `${playerName(world, pid)} made ${world.designs[A.ship].name} the default ship for level ${A.level} admirals${n ? ` (${n} more admiral${n > 1 ? 's' : ''} changed to it)` : ''}.`, { planet: A.planet, players: [pid], admiral: A.id });
  return { ok: true, n };
}

/** Levels past a player's highest admiral that Admiral designs lets them design for (owner, 25 Dec 2026). */
export const LEVELS_AHEAD = 2;
/** The highest level Admiral designs shows a player: their highest admiral's (at least 1) + LEVELS_AHEAD. */
export function topDesignLevel(world, pid) {
  let top = 1;
  for (const A of Object.values(world.admirals || {})) if (A.owner === pid && A.level > top) top = A.level;
  return top + LEVELS_AHEAD;
}
/**
 * Set the player's default design for a level straight from the Admiral designs window (owner, 25 Dec 2026), with no admiral needed there
 * yet; null = no default. Same rules as setFlagshipDefault: that level's ready-made and default ships change, hand-made ones stay.
 */
export function setLevelDesign(world, pid, level, design) {
  const p = world.players[pid];
  if (!p || p.eliminated) return { ok: false, error: 'You are out of the game.' };
  if (!Number.isInteger(level) || level < 1 || level > topDesignLevel(world, pid)) return { ok: false, error: `You can design ships up to level ${topDesignLevel(world, pid)} for now.` };
  if (design === null) {
    const mine = world.flagshipDefaults?.[pid];
    if (mine) { delete mine[level]; if (!Object.keys(mine).length) delete world.flagshipDefaults[pid]; }
    return { ok: true, n: 0 };
  }
  const f = flagshipDesign(world, pid, design, level, 'An admiral\'s ship');
  if (f.error) return { ok: false, error: f.error };
  ((world.flagshipDefaults ??= {})[pid] ??= {})[level] = f.id;
  let n = 0;
  for (const A of Object.values(world.admirals || {}))
    if (A.owner === pid && A.level === level && (!A.custom || A.dflt)) { if (A.ship !== f.id) n++; A.ship = f.id; A.custom = true; A.dflt = true; }
  log(world, 'admiral', `${playerName(world, pid)} made ${world.designs[f.id].name} the default ship for level ${level} admirals${n ? ` (${n} admiral${n > 1 ? 's' : ''} changed to it)` : ''}.`, { players: [pid] });
  return { ok: true, n };
}

/**
 * An admiral's own stance and start position for their ship (owner, 18 Dec 2026). Kept on the admiral (A.stance, A.place; absent =
 * as the ship was designed), so it stays through level-ups and new default ships, and admirals sharing one design can differ.
 * A redesign by hand takes what the designer shows. `aid` 'all' = every admiral of the player in play. From their next battle.
 * No log entry (orders are private, like fleet stances).
 */
export function setAdmiralStance(world, pid, aid, { stance, place } = {}) {
  let list;
  if (aid === 'all') list = admiralsOf(world, pid).filter((A) => A.active);
  else { const { A, error } = ownAdmiral(world, pid, aid); if (error) return { ok: false, error }; list = [A]; }
  if (!list.length) return { ok: false, error: 'You have no admirals yet.' };
  if (stance !== undefined && (typeof stance !== 'string' || !Object.hasOwn(STANCE_INFO, stance))) return { ok: false, error: 'No such stance.' };
  if (place !== undefined && (typeof place !== 'string' || !Object.hasOwn(PLACE_INFO, place))) return { ok: false, error: 'No such start position.' };
  for (const A of list) { if (stance !== undefined) A.stance = stance; if (place !== undefined) A.place = place; }
  return { ok: true, n: list.length, ...admiralStance(world, list[0]) };
}

/** How an admiral's ship fights: { stance, place }, their own or else the design's. */
export function admiralStance(world, A) {
  const d = world.designs[A.ship]?.data || {};
  return { stance: A.stance ?? (STANCE_INFO[d.stance] ? d.stance : 'line'), place: A.place ?? (PLACE_INFO[d.place] ? d.place : 'auto') };
}

/** The player's default ship for a level, if they set one and it still fits that level's budget; else null. */
export function defaultShip(world, pid, level) {
  const id = world.flagshipDefaults?.[pid]?.[level];
  const d = id != null ? world.designs[id] : null;
  return d && d.owner === pid && worthOf(world, id) <= flagshipBudget(level) ? id : null;
}

/** Credit an admiral with what his fleet destroyed; level him up (a ready-made or default ship grows with him; a default for the level replaces any ship). */
export function grantAdmiral(world, A, cr) {
  if (!(cr > 0)) return;
  A.total += cr;
  const L = levelFor(A.total).level;
  if (L <= A.level) return;
  A.level = L;
  const dflt = defaultShip(world, A.owner, L);
  if (dflt) { A.ship = dflt; A.custom = true; A.dflt = true; } // the level's default replaces any ship (owner, 15 Dec 2026)
  else if (!A.custom || A.dflt) { A.ship = readyShip(world, A.owner, L); A.custom = false; A.dflt = false; } // a default ship grows like a ready-made one
  log(world, 'admiral', `Admiral ${A.name} reached level ${L}: the admiral's ship can now be worth ${flagshipBudget(L).toLocaleString()} cr${dflt ? `; the admiral now commands your level ${L} ship, ${world.designs[dflt].name}` : A.custom ? ' (redesign it to use it)' : ''}.`,
    { planet: A.planet, players: [A.owner], admiral: A.id });
}

/** For a battle group: the admiral's stance and start position, only where they differ from the design's. */
function ownStance(world, A) {
  if (A.stance === undefined && A.place === undefined) return {};
  const d = designOf(world, A.ship), s = admiralStance(world, A);
  return { ...(s.stance !== d.stance ? { stance: s.stance } : {}), ...(s.place !== (d.place || 'auto') ? { place: s.place } : {}) };
}

/** Admirals parked at world P (any owner). */
const parkedAt = (world, P) => (world.admirals ? Object.values(world.admirals).filter((A) => A.active && A.at === P.id) : []);


export const countShips = (ships) => Object.values(ships).reduce((s, n) => s + n, 0);
// A design's worth is its full block price, for defences too (owner, Nov 2026: a defence bought
// for 2,000 cr that fights like 10,000 cr of ships is worth 10,000). `cost` stays what it costs to
// buy (a defence's 1/5 price). Worth is what battle values, losses, world strength and bounties use.
export const worthOf = (world, id) => world.designs[id].worth ?? world.designs[id].cost;
export const fleetValue = (world, ships) => Object.entries(ships).reduce((s, [d, n]) => s + worthOf(world, d) * n, 0);

/** The admiral leading a fleet (his own ship flies and fights with it, but isn't in f.ships), or null. */
export const flagOf = (world, f) => (f.adm ? world.admirals?.[f.adm] ?? null : null);
/** Ships and credits of a whole fleet, the admiral's own ship included (16 Dec 2026): what players are shown. */
export const fleetCount = (world, f) => countShips(f.ships) + (flagOf(world, f) ? 1 : 0);
export const fleetWorth = (world, f) => { const A = flagOf(world, f); return fleetValue(world, f.ships) + (A ? worthOf(world, A.ship) : 0); };

export function fmtHours(h) {
  if (h < 1 / 60) return 'under a minute';
  if (h < 59.5 / 60) return `${Math.round(h * 60)} min`;
  if (h < 48) { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${m % 60} min`; } // (was "4 h 60 min" just under a whole hour)
  return `${(h / 24).toFixed(1)} days`;
}

// ---------------------------------------------------------------- arrivals and sieges
//
// A fleet stops at every world on its route. At its own or an ally's world it joins the garrison
// (its destination) or flies on. At any other world:
//  - if a siege is under way there, it joins it (its destination), or stops for it if anyone there
//    is its enemy (a world it is passing);
//  - else it starts a siege, even passing a world nobody defends (owner, 11 Nov 2026): after the
//    hold it takes the world and flies on.
// There is at most one siege per world. It holds for BATTLE_HOLD_MIN, so everyone can bring
// reinforcements (the owner's and allies' fleets join the garrison, and shipyards keep building).
//
// When the hold ends, everyone at the world fights ONE free-for-all battle (owner's rule, Nov
// 2026): each player is their own side and shoots only the players they are at war with, so any
// mixture of alliances works. Players with no enemy there sit it out, untouched. Who gets the
// world (owner's rule):
//  - the owner keeps it if the owner or an ally that fought still has armed ships (not routed) and is at war
//    with an attacker still holding the field (owner, 28 Nov 2026), or no attacker holds it;
//  - otherwise the player who started the siege takes it, if they still have armed ships there;
//  - otherwise the surviving attacker with the most ships left.
// The winner's allies stay on as guests; everyone else who fought against the winner falls back.
// Taking a world destroys its shipyards, even a world the fleet was only passing.
//
// Fleets that leave a siege are "released": they arrive again at that world, and whatever is true
// now (who owns it, who is allied with whom) decides what they do (garrison it, fly on, ...).

/**
 * Ships at P that would fight an attack by `attackers` (a player id or a list): the owner's own
 * and allied ships, minus any player allied with one of the attackers (they would sit it out).
 */
export function defendersAt(world, P, attackers) {
  const att = Array.isArray(attackers) ? attackers : [attackers];
  return P.garrison.filter((s) => s.n > 0 && !att.some((a) => allied(world, s.owner, a))
    && (P.owner === null ? s.owner === null : s.owner === P.owner || allied(world, s.owner, P.owner)));
}

/** Are two parties (player ids, null = militia) at war? */
/** At war (3.0 trade: only these fight; Trading and Neutral players are at peace). Militia is at war with everyone. */
export const hostile = (world, a, b) => a !== b && relationOf(world, a, b) === 'war';

export const siegeAt = (world, planetId) => world.sieges.filter((s) => s.planet === planetId);
/** A siege is under way at P and an enemy of `who` is there: `who` can't leave till its battle is over (owner, 18 Dec 2026; no enemy there: free to go). */
export const siegeHeld = (world, P, who) => world.sieges.some((s) => s.planet === P.id) && enemyHere(world, P, who);
/** Does a fleet flying on through friendly world P stop there? A siege with its enemies in it is under way (18 Dec 2026); with PLAN_OPTIONS.stopNear also when an enemy fleet is on its last lane there. */
const passStops = (world, f, P) => siegeHeld(world, P, f.owner) || (PLAN_OPTIONS.stopNear && !!world.auto && pinned(world, P, f.owner));
const siegeFleets = (world, s) => s.fleets.map((id) => world.fleets.find((f) => f.id === id)).filter(Boolean);

/** Is anyone at P (garrison or siege fleets) at war with `who`? */
function enemyHere(world, P, who) {
  if (P.horrors > 0) return true; // 8 Dec 2026: horrors holding a world are at war with everyone
  if (P.garrison.some((g) => g.n > 0 && hostile(world, g.owner, who))) return true;
  return siegeAt(world, P.id).some((s) => siegeFleets(world, s).some((f) => hostile(world, f.owner, who)));
}

/**
 * Everyone at a siege's world, by player (null = militia): { owner, fleets, stacks, ships, enemy }.
 * `enemy` is whether anyone else there is at war with them. Those with no enemy sit the battle out.
 * Order: the world's garrison first (owner, then guests), then siege fleets in arrival order.
 */
export function siegeParties(world, s) {
  const P = world.planets[s.planet], by = new Map();
  const party = (o) => { if (!by.has(o)) by.set(o, { owner: o, fleets: [], stacks: [], flags: [], ships: 0, enemy: false }); return by.get(o); };
  for (const g of P.garrison) if (g.n > 0) { const q = party(g.owner); q.stacks.push(g); q.ships += g.n; }
  if (P.horrors > 0) { const q = party(null); q.horrors = P.horrors; q.ships += P.horrors; } // 8 Dec 2026: horrors hold this world (they fight as the militia's side)
  for (const A of parkedAt(world, P)) { const q = party(A.owner); q.flags.push(A); q.ships += 1; } // 3.0: an admiral here fights with his ship
  for (const f of siegeFleets(world, s)) { const n = countShips(f.ships); if (!n) continue; const q = party(f.owner); q.fleets.push(f); q.ships += n + (flagOf(world, f) ? 1 : 0); }
  const list = [...by.values()];
  for (const a of list) a.enemy = list.some((b) => hostile(world, a.owner, b.owner));
  return list;
}

/**
 * Allies who arrived together (owner, 25 Nov 2026): if two or more of `cands` reached the world
 * within ARRIVE_TOGETHER_MIN of the siege opening, one of them is drawn, weighted by the credit
 * value of every ship each brought to the siege before its battle (later fleets of theirs count too). The draw is seeded by the world and siege, so asking again
 * gives the same answer (the page and the server agree). Returns { winner, odds: [[id, value]] } or null.
 */
export function togetherDraw(world, s, cands) {
  const odds = (s.together || []).filter(([o, v]) => v > 0 && cands.includes(o));
  if (odds.length < 2) return null;
  const total = odds.reduce((a, [, v]) => a + v, 0);
  let x = mulberry32(hash32(world.seed * 7919 + s.id))() * total;
  let winner = odds[odds.length - 1][0];
  for (const [o, v] of odds) { if (x < v) { winner = o; break; } x -= v; }
  return { winner, odds };
}

/** Log sentence for a draw: " Ann and Bo arrived together, so the world went by lot, weighted by fleet value: Ann 70% (70,000 cr), Bo 30% (30,000 cr)." */
function drawText(world, d) {
  const total = d.odds.reduce((a, [, v]) => a + v, 0), odds = [...d.odds].sort((a, b) => b[1] - a[1]);
  const parts = odds.map(([o, v]) => `${playerName(world, o)} ${Math.round((v / total) * 100)}% (${Math.round(v).toLocaleString()} cr)`);
  return ` ${listNames(world, odds.map(([o]) => o))} arrived together, so the world went by lot, weighted by fleet value: ${parts.join(', ')}.`;
}

/** Who takes a world: allies who arrived together draw lots; else the siege's leader if among `cands` (player ids), else the one with most ships (`ships(id)`). */
function pickWinner(world, s, cands, ships) {
  if (!cands.length) return null;
  const d = togetherDraw(world, s, cands);
  if (d) return d.winner;
  if (cands.includes(s.leader)) return s.leader;
  return [...cands].sort((a, b) => ships(b) - ships(a) || a - b)[0];
}

// ---------------------------------------------------------------- 3.0: rebellions (governments, government.js)
//
// A rebellion is a siege like any other: the rebels are a fleet (`rebel: true`) already waiting at the world, the battle
// comes after the usual hold (owner's choice) and anyone can still send ships. Rebels never leave: if their side takes the
// world they stay there as its garrison for good (no admiral ever takes them: they carry none); if not, they are gone.
// A player's species rebels as that player's ships, so starting one against another player declares war on them (my
// default: only players at war fight, so a rebellion between friends couldn't be fought otherwise).

/** What one citizen of species `key` pays an hour in all (tax to the holder + royalty to its player; natives only tax). */
const citizenWorth = (world, key) => CITIZEN_TAX + (rebelOwner(world, key) !== null ? CITIZEN_ROYALTY : 0);

/** Who a species' rebels fight for: its player, or militia (natives, or a player who is out of the game). */
export function rebelOwner(world, key) {
  const o = world.species?.[key]?.owner ?? null;
  return o === null || !world.players[o] || world.players[o].eliminated ? null : o;
}

/** The credit value of the fleet `n` citizens of species `key` make (owner: 72 hours of their income). */
export const rebelValue = (world, key, n) => Math.round(n * citizenWorth(world, key) * REBEL_HOURS);

/** Designs a rebel fleet may use: not defences, merchants or admirals' ships. */
const rebelOk = (world, id) => { const D = world.designs[id]; return !!D && !D.fixed && !D.merchant && !D.flagship && D.speed > 0; };

/** The player's own warships (those their shipyards build first, else any they have registered); [] for militia. */
function rebelDesigns(world, owner) {
  if (owner === null) return [];
  const yards = [...new Set(world.planets.filter((P) => P.owner === owner).flatMap((P) => P.yards.map((y) => y.design)))].filter((id) => rebelOk(world, id));
  if (yards.length) return yards;
  return Object.keys(world.designs).filter((id) => world.designs[id].owner === owner && rebelOk(world, id));
}
const militiaDesigns = (world) => Object.keys(world.designs).filter((id) => world.designs[id].owner === null && rebelOk(world, id));

/** `budget` cr spread over designs `ids`: an equal share each, then the rest in the cheapest that fits. Adds to `ships`; returns what's left. */
function spendOn(world, ids, budget, ships) {
  ids = ids.slice().sort((a, b) => worthOf(world, a) - worthOf(world, b));
  if (!ids.length || budget <= 0) return budget;
  let left = budget;
  const share = budget / ids.length;
  for (const id of ids) { const n = Math.floor(share / worthOf(world, id)); if (n > 0) { ships[id] = (ships[id] || 0) + n; left -= n * worthOf(world, id); } }
  for (const id of ids) { const c = worthOf(world, id), n = Math.floor(left / c); if (n > 0) { ships[id] = (ships[id] || 0) + n; left -= n * c; } }
  return left;
}

/**
 * A mixed fleet worth about `budget` (owner: "a mixed fleet"): the player's own designs first, an equal share of the money
 * each; what they can't use (every design dearer than its share, or money left over that doesn't divide evenly) buys
 * militia ships (owner, 8 Dec 2026). Natives' and militia rebels are militia ships only.
 */
export function rebelFleet(world, owner, budget) {
  const ships = {}, mil = militiaDesigns(world);
  const left = spendOn(world, rebelDesigns(world, owner), budget, ships);
  spendOn(world, mil, left, ships);
  if (!countShips(ships)) {
    const any = [...rebelDesigns(world, owner), ...mil].sort((a, b) => worthOf(world, a) - worthOf(world, b));
    if (any.length) ships[any[0]] = 1;
  }
  return ships;
}

/** What a rebellion of species `key` at world P would be: { owner, n, value, ships } (n = citizens of it there). */
export function rebellionQuote(world, planetId, key) {
  const n = Math.floor(world.citizens?.[planetId]?.p?.[key] || 0), owner = rebelOwner(world, key), value = rebelValue(world, key, n);
  return { owner, n, value, ships: n >= 1 ? rebelFleet(world, owner, value) : {} };
}

/** The rebels rise: their fleet waits at P for the battle (an existing siege there, or a new one). Returns the siege. */
function startRebellion(world, P, owner, ships, key, n) {
  const f = { id: newId(world), owner, ships, from: P.id, to: P.id, legs: [{ from: P.id, to: P.id, lane: true, hours: 0, at: world.clock }], leg: 0,
    next: Infinity, wait: null, speed: 1, retreat: false, depart: world.clock, arrive: world.clock, rebel: { species: key, n } };
  world.fleets.push(f);
  let s = siegeAt(world, P.id)[0];
  if (s) { s.fleets.push(f.id); f.wait = s.id; }
  else {
    s = { id: newId(world), planet: P.id, leader: owner, fleets: [f.id], startsAt: world.clock + HOLD_MS, against: P.owner, opened: world.clock, together: [] };
    world.sieges.push(s);
    f.wait = s.id; // (before turnBackLate, which turns back fleets still on their way here)
    if (world.auto) turnBackLate(world, s);
  }
  return s;
}

/** Make sure `a` and the rebels' player `b` are at war (rebels fight; only players at war fight). Returns a log phrase or ''. */
function rebelWar(world, a, b) {
  if (a === null || b === null || a === b || hostile(world, a, b)) return '';
  const r = dropRelation(world, a, lordOf(world, b) === a ? b : headOf(world, b), 'war'); // (a vassal's wars are their lord's: 25 Dec 2026)
  return r.ok && hostile(world, a, b) ? ` ${playerName(world, a)} and ${playerName(world, b)} are now at war.` : '';
}

function rebelLog(world, P, s, f, text) {
  const n = countShips(f.ships), v = fleetValue(world, f.ships);
  log(world, 'siege', `${text} ${n.toLocaleString()} rebel ship${n === 1 ? '' : 's'} (${Math.round(v).toLocaleString()} cr) fight${n === 1 ? 's' : ''} for ${playerName(world, f.owner)} at ${P.name}; the battle starts ${clockIn(world, s.startsAt)}: everyone can still send ships.`,
    { planet: P.id, players: [f.owner, P.owner].filter((x) => x !== null), siege: { by: f.owner, against: P.owner, startsAt: s.startsAt }, rebellion: { species: f.rebel.species, n: f.rebel.n } });
  return lastLog(world);
}

function govProblem(world, pid, key) {
  const pl = world.players[pid];
  if (!pl) return 'No such player.';
  if (pl.eliminated) return 'You are out of the game.';
  if (!world.citizens) return 'This galaxy has no citizens.';
  if (govOf(world, pid) !== key) return `Only the ${GOV[key].name} can do that (Government in the Research window).`;
  return null;
}

/** Why `pid` can't purge species `key` from world P now, or null (Purist Regime). */
export function purgeProblem(world, pid, planetId, key) {
  const e = govProblem(world, pid, 'purist');
  if (e) return e;
  const P = world.planets[planetId];
  if (!P || P.owner !== pid) return 'You can only purge a species from a world you hold.';
  if (key === playerSpecies(pid)) return 'You can\'t purge your own species.';
  if (!world.species?.[key]) return 'No such species.';
  if (!((world.citizens[planetId]?.p?.[key] || 0) >= 1)) return `There are no ${world.species[key].name} on ${P.name}.`;
  // Vassals (25 Dec 2026): a purge declares war, which a vassal can't do (their lord can, on them too: it frees them).
  const o = rebelOwner(world, key);
  if (o !== null && o !== pid && !hostile(world, pid, o)) {
    if (lordOf(world, pid) !== null) return `Purging them would declare war on ${playerName(world, o)}. You're a vassal: only your lord declares wars.`;
  }
  return null;
}

/** Purist Regime: drive species `key` off world P. Its citizens there rise up as a rebel fleet. Returns { ok, error?, siege? }. */
export function purgeSpecies(world, pid, planetId, key) {
  const e = purgeProblem(world, pid, planetId, key);
  if (e) return { ok: false, error: e };
  const P = world.planets[planetId], C = world.citizens[planetId], q = rebellionQuote(world, planetId, key);
  if (!countShips(q.ships)) return { ok: false, error: 'They have no ships to rise up with.' };
  delete C.p[key];
  noteCount(world, pid, 'purged', q.n);
  const war = rebelWar(world, pid, q.owner);
  const s = startRebellion(world, P, q.owner, q.ships, key, q.n);
  const f = world.fleets.find((x) => x.rebel && x.wait === s.id && x.rebel.species === key && x.depart === world.clock);
  rebelLog(world, P, s, f, `${playerName(world, pid)}'s Purist Regime drove ${q.n.toLocaleString()} ${world.species[key].name} off ${P.name}, and they rose up.${war}`);
  return { ok: true, siege: s.id };
}

// ---------------------------------------------------------------- Purist Regime: sending a species away
// Owner, 22 Dec 2026: "the purist regime need another option to get rid of citizens … send a type of species from a world to
// another world but the other player has to accept them they can exceed population they can't be sent to a milita world as
// there would be no way to accept them". His picks: the whole species on that world goes; to another player's world only (not
// the Purist's own), anyone not at war; they arrive at once when accepted, even past the housing. An offer lapses after
// EXILE_OFFER_HOURS; bots decline. Several offers of one species at once (owner, 22 Dec 2026: "you can make several offers at once only the
// first one to accept gets them"): one per destination world; the first accepted wins, the rest are cancelled.
// world.exiles = [{ id: 'src|species|dst', from, to, src, dst, species, t }].

const EXILE_MS = EXILE_OFFER_HOURS * HOUR_MS;
const exileLive = (world, x) => world.clock < x.t + EXILE_MS;
/** Offers to send a species that are still waiting: to player `pid` (`side` 'to') or from them ('from'). */
export const exilesFor = (world, pid, side = 'to') => (world.exiles || []).filter((x) => x[side] === pid && exileLive(world, x));
const tidyExiles = (world) => { if (world.exiles?.length) world.exiles = world.exiles.filter((x) => exileLive(world, x)); };

/** Why `pid` can't offer species `key` on world `src` to world `dst` now, or null. */
export function exileProblem(world, pid, src, key, dst) {
  const e = govProblem(world, pid, 'purist');
  if (e) return e;
  const P = world.planets[src], Q = world.planets[dst];
  if (!P || P.owner !== pid) return 'You can only send a species away from a world you hold.';
  if (key === playerSpecies(pid)) return 'You can\'t send your own species away.';
  if (!world.species?.[key]) return 'No such species.';
  if (!((world.citizens[src]?.p?.[key] || 0) >= 1)) return `There are no ${world.species[key].name} on ${P.name}.`;
  if (!Q || !world.citizens[dst]) return 'No such world.';
  if (Q.owner === null || Q.owner === undefined) return 'Nobody there could accept them: militia worlds can\'t take citizens.';
  if (Q.owner === pid) return 'Send them to another player\'s world.';
  if (world.players[Q.owner]?.eliminated) return 'That player is out of the game.';
  if (relationOf(world, pid, Q.owner) === 'war') return `You're at war with ${playerName(world, Q.owner)}.`;
  return null;
}

/** Offer the whole of species `key` on world `src` to the player holding world `dst` (other offers of them stay open). */
export function offerExile(world, pid, src, key, dst) {
  const e = exileProblem(world, pid, src, key, dst);
  if (e) return { ok: false, error: e };
  tidyExiles(world);
  const id = `${src}|${key}|${dst}`, to = world.planets[dst].owner;
  if (world.exiles.some((x) => x.id === id)) return { ok: false, error: `You've already offered them to ${world.planets[dst].name}.` };
  world.exiles.push({ id, from: pid, to, src, dst, species: key, t: world.clock });
  const n = Math.floor(world.citizens[src].p[key]);
  log(world, 'diplomacy', `${playerName(world, pid)} asks ${playerName(world, to)} to take ${n.toLocaleString()} ${world.species[key].name} from ${world.planets[src].name} to ${world.planets[dst].name}.`, { players: [pid, to] });
  return { ok: true, id, n };
}

/** Player `pid` accepts offer `id`: the species moves at once (past the housing if need be). Returns { ok, error?, n? }. */
export function acceptExile(world, pid, id) {
  tidyExiles(world);
  const x = world.exiles.find((o) => o.id === id && o.to === pid);
  if (!x) return { ok: false, error: 'That offer is gone (withdrawn or lapsed).' };
  world.exiles = world.exiles.filter((o) => o !== x);
  const Q = world.planets[x.dst];
  if (Q.owner !== pid) return { ok: false, error: `You no longer hold ${Q.name}.` };
  const e = exileProblem(world, x.from, x.src, x.species, x.dst);
  if (e) return { ok: false, error: 'That offer is out of date.' };
  const A = world.citizens[x.src].p, B = world.citizens[x.dst].p, n = A[x.species];
  delete A[x.species];
  // The first to accept gets them: every other offer of this species from this world is over.
  const rest = world.exiles.filter((o) => o.src === x.src && o.species === x.species);
  world.exiles = world.exiles.filter((o) => !rest.includes(o));
  B[x.species] = Math.round(((B[x.species] || 0) + n) * 1000) / 1000;
  log(world, 'diplomacy', `${Math.floor(n).toLocaleString()} ${world.species[x.species].name} left ${world.planets[x.src].name} (${playerName(world, x.from)}) for ${Q.name} (${playerName(world, pid)}).`, { players: [x.from, pid, ...new Set(rest.map((o) => o.to).filter((t) => t !== pid))] });
  return { ok: true, n };
}

/** Turn down (the receiver) or withdraw (the sender) offer `id`. */
export function declineExile(world, pid, id) {
  tidyExiles(world);
  const x = world.exiles.find((o) => o.id === id && (o.to === pid || o.from === pid));
  if (!x) return { ok: false, error: 'That offer is gone.' };
  world.exiles = world.exiles.filter((o) => o !== x);
  if (x.to === pid) log(world, 'diplomacy', `${playerName(world, pid)} won't take the ${world.species[x.species]?.name ?? '?'} from ${world.planets[x.src].name}.`, { players: [x.from, pid] });
  return { ok: true };
}

/**
 * Why `pid` can't take up arms at world P now, or null (Liberation Front). Owner, 8 Dec 2026: "take up arms … does not declare
 * war on the world owner, this enables the player to create garrison fleets at a friend's world or their own worlds". So:
 * your own worlds, your allies' (straight into the garrison), and worlds you're already at war with, militia's included (a
 * siege). Never a world of someone you're at peace but not allied with (trading or neutral): nothing could fight there.
 */
export function inciteProblem(world, pid, planetId) {
  const e = govProblem(world, pid, 'liberation');
  if (e) return e;
  const wait = inciteWait(world, pid, planetId);
  if (wait > 0) return `Your species rose up on ${world.planets[planetId].name} less than ${REBEL_AGAIN_HOURS} hours ago. They can take up arms there again in ${wait >= HOUR_MS ? `${Math.floor(wait / HOUR_MS)} h ` : ''}${Math.ceil((wait % HOUR_MS) / 60000)} min.`;
  const P = world.planets[planetId];
  if (!P) return 'No such world.';
  const key = playerSpecies(pid);
  if (!((world.citizens[planetId]?.p?.[key] || 0) >= 1)) return `None of your species (${world.species[key]?.name ?? 'yours'}) live on ${P.name}.`;
  if (P.owner !== pid && !allied(world, pid, P.owner) && !hostile(world, pid, P.owner))
    return `You can only take up arms on your own worlds, your allies' and worlds you're at war with (you're ${RELATION_NAME[relationOf(world, pid, P.owner)].toLowerCase()} with ${playerName(world, P.owner)}).`;
  return null;
}

/**
 * How long until `pid`'s species may rise up against world P's owner again, in ms (0 = now). Owner, 27 Dec 2026: "change
 * rebellions to only be able to be done once every 12 hours for liberation front one of my players is doing it constantly to keep
 * the planets tied up as his very long route continues to drop citizens on the world". My reading, the least it takes: per player
 * and per world, and only a rising against the owner (a siege); taking up arms on your own or an ally's world, which only adds to
 * the garrison, is as free as before. `world.rose` = { 'player|world': the clock when they last rose up there }.
 */
export function inciteWait(world, pid, planetId) {
  const P = world.planets[planetId], t = world.rose?.[`${pid}|${planetId}`];
  if (!P || t === undefined || P.owner === pid || allied(world, pid, P.owner)) return 0;
  return Math.max(0, t + REBEL_AGAIN_HOURS * HOUR_MS - world.clock);
}

/**
 * Liberation Front, "Take up arms": `pid`'s own species on world P become a fleet of theirs. On their own or an ally's world
 * the ships join the garrison at once and stay there for good (no admiral ever takes them); on a world they're at war with
 * they rise up as rebels (a siege, as before). Never declares war. Returns { ok, error?, siege?, garrison? }.
 */
export function inciteRebellion(world, pid, planetId) {
  const e = inciteProblem(world, pid, planetId);
  if (e) return { ok: false, error: e };
  const key = playerSpecies(pid), P = world.planets[planetId], q = rebellionQuote(world, planetId, key);
  if (!countShips(q.ships)) return { ok: false, error: 'They have no ships to rise up with.' };
  delete world.citizens[planetId].p[key];
  noteCount(world, pid, 'armed', q.n);
  const n = countShips(q.ships), v = fleetValue(world, q.ships), sp = world.species[key].name;
  if (P.owner === pid || allied(world, pid, P.owner)) {
    for (const [d, k] of Object.entries(q.ships)) addShips(P, pid, d, k);
    log(world, 'fleet', `${playerName(world, pid)}'s ${q.n.toLocaleString()} ${sp} on ${P.name} took up arms: ${n.toLocaleString()} ship${n === 1 ? '' : 's'} (${Math.round(v).toLocaleString()} cr) now guard it for good.`,
      { planet: P.id, players: [pid], rebellion: { species: key, n: q.n, garrison: true } });
    return { ok: true, garrison: n };
  }
  const s = startRebellion(world, P, pid, q.ships, key, q.n);
  const rose = world.rose || (world.rose = {}); // (inciteWait)
  for (const k of Object.keys(rose)) if (rose[k] + REBEL_AGAIN_HOURS * HOUR_MS <= world.clock) delete rose[k];
  rose[`${pid}|${planetId}`] = world.clock;
  const f = world.fleets.find((x) => x.rebel && x.wait === s.id && x.rebel.species === key && x.depart === world.clock);
  rebelLog(world, P, s, f, `${playerName(world, pid)}'s ${q.n.toLocaleString()} ${sp} on ${P.name} took up arms against ${playerName(world, P.owner)}.`);
  return { ok: true, siege: s.id };
}

/**
 * After a siege with rebels in it: rebels on the winning side garrison the world for good, the rest are gone. `won` =
 * the world changed hands to `winner`. Removes the rebel fleets; returns a log phrase or ''.
 */
function rebelsEnd(world, P, fleets, won, winner) {
  const parts = [];
  for (const f of fleets) {
    if (!f.rebel) continue;
    dropFleet(world, f);
    const n = countShips(f.ships);
    if (won && f.owner === winner && P.owner === headOf(world, winner)) { // (a vassal's rebels hold it for their lord)
      for (const [d, k] of Object.entries(f.ships)) addShips(P, f.owner, d, k);
      if (n) parts.push(`${n.toLocaleString()} rebel ship${n === 1 ? '' : 's'} stay${n === 1 ? 's' : ''} to hold ${P.name} for ${playerName(world, f.owner)} for good`);
    } else parts.push(n ? `The rebellion failed: its last ${n.toLocaleString()} ship${n === 1 ? '' : 's'} scattered` : 'The rebellion was crushed');
  }
  return parts.join('; ');
}

/**
 * What an event will do (doesn't change the world):
 *  fleet:  { kind: 'join' | 'pass' | 'hold' | 'siege' }   join a garrison / fly on / join a siege / start one
 *  siege:  { kind: 'release' }   nobody there is at war with anyone: everyone re-arrives
 *          { kind: 'capture', winner }   nobody defending, and the attackers are all allies: the winner takes it
 *          { kind: 'battle', battle }  a Battle scenario: one side per player who has an enemy there
 */
export function planEvent(world, ev, { lite = false } = {}) {
  if (ev.kind === 'job') return { kind: 'job' };
  if (ev.kind === 'build') return { kind: 'build' };
  if (ev.kind === 'bots') return { kind: 'bots' };
  if (ev.kind === 'autob') return { kind: 'autob' };
  if (ev.kind === 'unlock') return { kind: 'unlock' };
  if (ev.kind === 'research') return { kind: 'research' };
  if (ev.kind === 'merchant') return planAmbush(world, ev.planet) || { kind: 'merchant' }; // 3.0 piracy: pirates waiting make the departure a battle
  if (ev.kind === 'trip') return { kind: ev.kind };
  if (ev.kind === 'fleet') {
    const f = ev.fleet, L = f.legs[f.leg], final = f.leg >= f.legs.length - 1, P = world.planets[L.to];
    // 18 Dec 2026: a fleet flying on through a world of its own side lands there instead when a siege with its enemies in it is
    // under way (nobody with an enemy at a world under siege leaves: a beaten fleet three times the besiegers flew home through one).
    if (allied(world, f.owner, P.owner)) return { kind: final || passStops(world, f, P) ? 'join' : 'pass' };
    if (atPeace(world, f.owner, P.owner)) return { kind: 'peace' }; // 3.0: peace was made while it flew there: it turns for home
    if (f.adm && !countShips(f.ships)) return { kind: 'strand' }; // 3.0: an admiral alone reached a hostile world
    const s = siegeAt(world, P.id)[0];
    if (s) return final || enemyHere(world, P, f.owner) ? { kind: 'hold', siege: s.id } : { kind: 'pass' };
    // Any world on the route not held by the fleet's side is besieged and, if nobody defends it,
    // taken when the hold ends, then the fleet flies on (owner, 11 Nov 2026: it used to fly past
    // empty enemy worlds; "it's supposed to conquer each one on the way").
    return { kind: 'siege' };
  }
  const s = ev.siege, P = world.planets[s.planet];
  const parties = siegeParties(world, s), fighters = parties.filter((q) => q.enemy);
  if (!fighters.length) {
    // Nobody to fight. Fleets at war with the owner (who has no ships here) take the world.
    const cands = parties.filter((q) => q.fleets.length && hostile(world, q.owner, P.owner)).map((q) => q.owner);
    const winner = pickWinner(world, s, cands, (o) => parties.find((q) => q.owner === o).ships);
    // (cands only holds null for militia rebels: 3.0 governments; null then means the militia takes it)
    return !cands.length ? { kind: 'release' } : { kind: 'capture', winner };
  }
  // One battle side (team) per fighting player. Side 0/1 is only for the log's summary: the
  // owner's side (owner, its allies, militia) is 1, everyone else 0.
  const defends = (o) => (P.owner === null ? o === null : o === P.owner || allied(world, o, P.owner));
  const groups = [];
  fighters.forEach((q, team) => {
    const side = defends(q.owner) ? 1 : 0;
    const color = q.owner === null ? NEUTRAL_COLOR : world.players[q.owner]?.color || null;
    for (const g of q.stacks) groups.push({ team, side, owner: q.owner, design: g.design, n: g.n, garrison: true, color, ...(world.designs[g.design]?.fixed ? { fixed: true } : {}), ...(g.goal !== undefined ? { goal: g.goal } : {}), ...(g.adm !== undefined ? { adm: g.adm } : {}) });
    for (const f of q.fleets) for (const [design, n] of Object.entries(f.ships)) if (n > 0) groups.push({ team, side, owner: q.owner, design, n, fleet: f.id, color, ...(f.adm ? { adm: f.adm } : {}) });
    // 3.0: admirals' flagships, one ship each (`flag`: it teleports out instead of being destroyed).
    for (const A of [...(q.flags || []), ...q.fleets.filter((f) => f.adm).map((f) => world.admirals[f.adm])]) if (A) groups.push({ team, side, owner: q.owner, design: A.ship, n: 1, flag: A.id, adm: A.id, color, ...ownStance(world, A) });
  });
  // Starting positions (owner, 26 Nov 2026: "all players just spawn with their own fleets"): every
  // player starts in a spot of their own, so nobody ever starts mixed in with anyone else (two of the
  // owner's allies at war with each other used to start mixed together and tear into each other at
  // point blank). The world's holder (or, if the holder has no ships there, the first player defending
  // it) is camp 0; camps of the owner's allies are `guestCamps` and start on the world's side, every
  // attacker on the other side facing it (owner, 2 Dec 2026; makeBattleScenario lines them up).
  const owners = fighters.map((q) => q.owner);
  const campOf = new Array(fighters.length), guestCamps = [];
  let home = fighters.findIndex((q) => q.owner === P.owner);
  if (home < 0) home = fighters.findIndex((q) => defends(q.owner));
  let nCamps = 1;
  fighters.forEach((q, t) => {
    if (t === home) { campOf[t] = 0; return; }
    campOf[t] = nCamps;
    if (defends(q.owner)) guestCamps.push(nCamps);
    nCamps++;
  });
  // 3.0 piracy: pirate fleets sent to join this battle fight beside the player they chose, as sides of their own with
  // that player's diplomacy (eff = whose diplomacy each side fights with) and that player's camp.
  const eff = owners.slice();
  const pirates = piratesOn(world) ? addSiegePirates(world, s, fighters, groups, campOf, eff) : {};
  // 3.0 admiral bonuses (owner, 9 Dec 2026: "admirals only give their own fleet the buff if several admirals are in a fight together
  // they each only give their own fleets their buff ships back at their home planet do not get the buff"): the ships of an admiral's
  // own fleet (his ship, his fleet, his ships parked with him) fight with his damage and health bonus when he is in this battle.
  // His ships waiting at home while he is away (a garrison stack with his `adm` but no flagship here) and defences don't.
  applyAdmiralBonuses(world, groups);
  const anyPirates = Object.keys(pirates).length > 0;
  // The log's "N-way battle" still counts groups of mutual allies, not players.
  const sides = [];
  for (let t = 0; t < fighters.length; t++) {
    const m = sides.find((g) => g.every((u) => allied(world, owners[u], owners[t])));
    if (m) m.push(t); else sides.push([t]);
  }
  // lite (tools/sim-war.mjs): the groups without placing every ship, for stand-in battles of very large fleets
  const battle = lite ? { groups, seed: (world.seed * 1000003 + s.id * 131) >>> 0 } : makeBattleScenario(groups, (id) => designOf(world, id), (world.seed * 1000003 + s.id * 131) >>> 0,
    { teams: eff.length, campOf, camps: nCamps, guestCamps, layout: layoutAt(world, P.id), maxLoad: BATTLE_LOAD_MAX,
      // which camps are at war, so a battle of 3+ camps can line them up (see battleSetup.js)
      campHostile: owners.flatMap((a, i) => owners.map((b, j) => (i < j && hostile(world, a, b) ? [campOf[i], campOf[j]] : null)).filter(Boolean)) });
  const attackers = owners.filter((o) => !defends(o));
  Object.assign(battle, {
    maxTime: BATTLE_MAX_TIME, planet: P.id, attacker: s.leader, defender: P.owner, attackers, camps: Math.max(2, sides.length),
    owners: eff.map((o, t) => (pirates[t] ? PIRATE : o)), // pirates show as "Pirates", never who hired them
    // hostile pairs as a list of [a, b] team indexes (plain data, so it can go to a worker); pirates by their chosen player's diplomacy
    hostile: eff.flatMap((a, i) => eff.map((b, j) => (i < j && hostile(world, a, b) && !(pirates[i] && pirates[j] && a === b) ? [i, j] : null)).filter(Boolean)),
    ...(anyPirates ? { pirates } : {}),
    ...(P.horrors > 0 ? { horrors: P.horrors } : {}), // 8 Dec 2026: horrors holding the world come out to fight
    passing: fighters.filter((q) => !defends(q.owner)).every((q) => q.fleets.every((f) => f.leg < f.legs.length - 1)),
  });
  return { kind: 'battle', battle };
}

/** Apply an event. `result` is readBattle()'s output for a battle, else null. Returns the log entry written, if any. */
export function applyEvent(world, ev, plan, result) {
  let entry = null;
  if (ev.kind === 'job') entry = finishJob(world, ev.job);
  else if (ev.kind === 'build') entry = null; // advanceTo built the ships; dispatch sends them below
  else if (ev.kind === 'bots') { runBots(world); entry = null; }
  else if (ev.kind === 'autob') { runAutoBuild(world); entry = null; }
  else if (ev.kind === 'unlock') { dropExpiredLocks(world); entry = null; }
  else if (ev.kind === 'research') { finishResearch(world, ev.player); return null; }
  else if (ev.kind === 'merchant') { // 3.0 trade: nothing else changes; 3.0 piracy: unless pirates were waiting
    if (plan.kind !== 'battle') { merchantsLeave(world, ev.planet); return null; }
    entry = ambushEnds(world, ev.planet, plan, result);
    tidyPirates(world); checkPlayers(world);
    return entry;
  }
  else if (ev.kind === 'trip') { tripReturns(world, ev.trip); checkPlayers(world); return null; }
  else if (ev.kind === 'fleet') entry = fleetArrives(world, ev.fleet, plan);
  else entry = siegeEnds(world, ev.siege, plan, result);
  // 2.0 (owner): after a battle, whoever holds that world moves first (a successful defender gets
  // to strike back before the attacker's waiting fleets go again).
  if (world.auto) dispatchAll(world, ev.kind === 'siege' ? ev.siege.planet : null);
  if (world.pirates) tidyPirates(world);
  checkPlayers(world);
  return entry;
}

function lastLog(world) { return world.log[world.log.length - 1]; }

function fleetArrives(world, f, plan) {
  const L = f.legs[f.leg], P = world.planets[L.to], me = playerName(world, f.owner);
  if (plan.kind === 'pass') { f.leg++; f.next = f.legs[f.leg].at; return null; }
  if (plan.kind === 'strand') { dropFleet(world, f); sendAdmiralHome(world, world.admirals[f.adm], P, {}, undefined, 'alone'); return null; }
  if (plan.kind === 'peace') { // 3.0: its owner made peace with this world's holder while it was on the way
    if (f.adm && world.admirals?.[f.adm]) { dropFleet(world, f); sendAdmiralHome(world, world.admirals[f.adm], P, f.ships, `${me} is at peace with ${playerName(world, P.owner)}`, 'unwelcome'); return null; }
    const out = fallBack(world, f, P);
    log(world, 'fleet', `${countShips(f.ships)} of ${me}'s ships turned back at ${P.name}: ${me} is at peace with ${playerName(world, P.owner)}.`, { planet: P.id, players: [f.owner, P.owner] });
    return lastLog(world);
  }
  if (plan.kind === 'join' && world.auto) {
    // Stopped on its way home by a siege at a world of its side (planEvent): the admiral fights there, then goes on home.
    const A = f.adm ? world.admirals?.[f.adm] : null, stopped = f.leg < f.legs.length - 1;
    if (stopped && A && f.retreat && P.id !== A.planet && world.planets[A.planet].owner === A.owner) A.recall = true;
    moveOn(world, f, P);
    if (stopped && A) noteAdmiral(world, A, 'stop', { at: P.id, n: countShips(f.ships) });
    if (stopped) { log(world, 'fleet', `${me}'s fleet (${countShips(f.ships) + (A ? 1 : 0)} ships) stopped at ${P.name} on its way to ${world.planets[f.to].name}: ${P.name} is under attack, and nobody leaves a world under siege.`, { planet: P.id, players: [f.owner] }); return lastLog(world); }
    return null;
  }
  if (plan.kind === 'join') {
    dropFleet(world, f);
    for (const [d, n] of Object.entries(f.ships)) addShips(P, f.owner, d, n);
    log(world, 'arrive', `${countShips(f.ships)} of ${me}'s ships ${f.retreat ? 'fell back to' : 'arrived at'} ${P.name}.`, { planet: P.id, players: [f.owner] });
    return lastLog(world);
  }
  const held = P.owner === null ? 'militia-held ' : '';
  const owner = P.owner === null ? '' : ` (${playerName(world, P.owner)})`;
  const startsIn = fmtHours(BATTLE_HOLD_MIN / 60);
  if (world.auto && P.owner !== null && hostile(world, f.owner, P.owner)) liftLocks(world, L.from, P, f.owner);
  if (plan.kind === 'hold') {
    const s = world.sieges.find((x) => x.id === plan.siege);
    s.fleets.push(f.id);
    f.wait = s.id; f.next = Infinity;
    const joining = allied(world, f.owner, s.leader);
    // Arrived together with the siege's leader (same side): counts for the draw (togetherDraw).
    // Owner, 3 Dec 2026: who is in the draw is still decided by the first minute, but everything
    // each of them brings before the battle counts toward their odds (Chungus #17: Ophelia's 20k
    // scout came in the first minute and her 5.6M main force later, so the lot only counted 20k).
    if (s.together && (joining || f.owner === s.leader)) {
      const row = s.together.find(([o]) => o === f.owner), v = fleetValue(world, f.ships);
      if (row) row[1] += v;
      else if (world.clock - s.opened <= ARRIVE_TOGETHER_MIN * 60000) s.together.push([f.owner, v]);
    }
    // 2.0 (owner, 19 Nov 2026): fleets join attacks all the time, so that isn't logged. A new
    // enemy turning up at a siege still is.
    if (world.auto && joining) return null;
    const how = joining ? 'joined the attack on' : 'arrived at';
    log(world, 'siege', `${countShips(f.ships)} of ${me}'s ships ${how} ${P.name}${owner}, where a battle starts ${clockIn(world, s.startsAt)}.`,
      { planet: P.id, players: [f.owner, s.leader, P.owner].filter((x) => x !== null), siege: { by: s.leader, against: P.owner, startsAt: s.startsAt, join: true } });
    return lastLog(world);
  }
  // A new siege.
  const s = { id: newId(world), planet: P.id, leader: f.owner, fleets: [f.id], startsAt: world.clock + HOLD_MS, against: P.owner, opened: world.clock, together: [[f.owner, fleetValue(world, f.ships)]] };
  world.sieges.push(s);
  f.wait = s.id; f.next = Infinity;
  if (world.auto) turnBackLate(world, s);
  const why = f.leg < f.legs.length - 1 ? ` on its way to ${world.planets[f.to].name}` : '';
  log(world, 'siege', `${me}'s fleet (${countShips(f.ships)} ships) reached the ${held}world ${P.name}${owner}${why}. The battle starts in ${startsIn}: everyone can still send ships.`,
    { planet: P.id, players: [f.owner, P.owner].filter((x) => x !== null), siege: { by: f.owner, against: P.owner, startsAt: s.startsAt } });
  return lastLog(world);
}

const clockIn = (world, t) => (t <= world.clock ? 'now' : `in ${fmtHours((t - world.clock) / HOUR_MS)}`);

/** Let a waiting fleet go: it arrives at this world again right now, and its later legs shift by however long it waited. */
function release(world, f) {
  const L = f.legs[f.leg], delay = Math.max(0, world.clock - L.at);
  for (let k = f.leg + 1; k < f.legs.length; k++) f.legs[k].at += delay;
  f.arrive = f.legs[f.legs.length - 1].at;
  L.at = world.clock;
  f.wait = null; f.next = world.clock;
}

function dropFleet(world, f) { const k = world.fleets.indexOf(f); if (k >= 0) world.fleets.splice(k, 1); }

/** Send a beaten fleet back where it came from (or the nearest friendly world). Returns a phrase for the log. */
function fallBack(world, f, P) {
  dropFleet(world, f);
  const n = countShips(f.ships);
  // 3.0: a beaten admiral goes home with what's left (or, his home taken, his fleet is gone).
  const A = f.adm ? world.admirals?.[f.adm] : null;
  if (A) {
    const r = sendAdmiralHome(world, A, P, f.ships, `the fleet was beaten at ${P.name} after its home world ${world.planets[A.planet].name} had fallen`);
    return n ? { owner: f.owner, n, lost: !r && world.planets[A.planet].owner !== A.owner } : null;
  }
  if (!n) return null;
  const back = retreatTarget(world, f, P);
  const pv = back === null ? null : world.auto ? retreatPlan(world, f.owner, P.id, back, f.ships) : previewFleet(world, P.id, back, f.ships, { owner: f.owner, lanes: true, avoid: true });
  if (pv?.ok) { const r = launch(world, f.owner, P.id, back, f.ships, pv, true); if (world.auto) r.goal = f.goal ?? null; return { owner: f.owner, n, lost: false }; }
  return { owner: f.owner, n, lost: true };
}

/**
 * A fleet that still held the field when the world went to another attacker it isn't at war with (owner, 23 Dec 2026: "the
 * fleet isn't marked as beaten. It flies to the nearest friendly world and the admiral decides afresh from there"). Not a
 * retreat: no white flag, orders as they were. `won` on the fleet = who got the world, for the page (admiralReport).
 * Returns a phrase for the log, like fallBack.
 */
function wonElsewhere(world, f, P, winner) {
  const A = f.adm ? world.admirals?.[f.adm] : null, n = countShips(f.ships);
  if (!A || !world.auto) return fallBack(world, f, P);
  if (!n && world.planets[A.planet].owner === A.owner) { dropFleet(world, f); sendAdmiralHome(world, A, P, {}, undefined, 'alone'); return null; }
  const all = armada(A, f.ships), to = autoRetreatTarget(world, { from: -1, owner: f.owner }, P); // (from -1: the nearest, not the one it came from)
  const plan = to === null ? null : retreatPlan(world, f.owner, P.id, to, all);
  if (!plan?.ok) return fallBack(world, f, P);
  dropFleet(world, f);
  const g = launch(world, f.owner, P.id, to, f.ships, plan, false);
  g.adm = A.id; g.won = winner;
  Object.assign(A, { at: null, fleet: g.id, aim: to, why: null });
  delete A.back; delete A.came; delete A.meet;
  noteAdmiral(world, A, 'won', { from: P.id, to, n });
  return n ? { owner: f.owner, n, lost: false, won: true } : null;
}

/**
 * Owner, 25 Nov 2026 (a player spamming cheap fleets made battle reports a list of every fleet and
 * where it fell back to): one short phrase per player, no destinations. "12 of Cy's ships fell back;
 * 3 of Di's ships had nowhere to go and were lost".
 */
function fallBackText(world, outs) {
  const by = new Map();
  for (const o of outs) {
    const k = `${o.owner}|${o.lost}|${!!o.won}`;
    if (!by.has(k)) by.set(k, { owner: o.owner, lost: o.lost, won: !!o.won, n: 0 });
    by.get(k).n += o.n;
  }
  return [...by.values()].map((g) => `${g.n.toLocaleString()} of ${playerName(world, g.owner)}'s ships ${g.lost ? (g.n === 1 ? 'had nowhere to go and was lost' : 'had nowhere to go and were lost') : g.won ? 'won too and flew on' : 'fell back'}`).join('; ');
}

const listNames = (world, ids) => {
  const n = ids.map((id) => playerName(world, id));
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

/** Log sentence about a battle's horrors (8 Dec 2026), or ''. */
function horrorText(h, won, had) {
  if (!h || !(h.spawned > 0)) return '';
  const n = h.spawned, k = h.left, many = (x) => `${x} horror${x === 1 ? '' : 's'}`;
  if (won) return '';
  if (had > 0) return k > 0 ? `${many(n)} fought for the world; ${k} still hold${k === 1 ? 's' : ''} it.` : `All ${many(n)} holding the world were destroyed.`;
  return k > 0 ? `${many(n)} came through; the ${k} left when the battle ended faded back where they came from.` : `${many(n)} came through and ${n === 1 ? 'was' : 'were all'} destroyed.`;
}

const dimUnits = new WeakMap(); // decoded design → its count
/** Dimension horrors a ship of this design summons, and the horror pods and rift engines aboard (the Summoner, Mad scientist and Doomsayer honours). */
function dimensionUnits(world, id) {
  const D = designOf(world, id);
  let u = dimUnits.get(D);
  if (!u) {
    const n = { summons: 0, pods: 0, rifts: 0 }, of = (b) => 1 / MULTIBLOCK[b].size ** 2;
    for (const c of D.cells) {
      if (c === BT.ANGEL || c === BT.DRAGON || c === BT.WITCH) n.summons += of(c);
      else if (c === BT.HORROR) n.pods += of(c);
      else if (c === BT.RIFT) n.rifts += of(c);
    }
    dimUnits.set(D, (u = Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Math.round(v)]))));
  }
  return u;
}

function siegeEnds(world, s, plan, result) {
  const P = world.planets[s.planet];
  const parties = siegeParties(world, s), all = siegeFleets(world, s);
  world.sieges.splice(world.sieges.indexOf(s), 1);
  // Every admiral here has done something now: where he came from no longer matters ("no turning straight back", warPlan).
  if (world.admirals) { for (const A of parkedAt(world, P)) delete A.came; for (const f of all) if (f.adm && world.admirals[f.adm]) delete world.admirals[f.adm].came; }
  if (plan.kind === 'release' || plan.kind === 'capture') siegePiratesEnd(world, s, null, null); // pirates sent to it: no battle, back with no orders
  if (plan.kind === 'release') {
    const out = rebelsEnd(world, P, all, false, null);
    for (const f of all) release(world, f);
    if (out) log(world, 'siege', `The rebellion on ${P.name} came to nothing (peace was made). ${out}.`, { planet: P.id, players: [P.owner].filter((x) => x !== null) });
    return null;
  }
  if (plan.kind === 'capture') {
    const d = togetherDraw(world, s, parties.filter((q) => q.fleets.length && hostile(world, q.owner, P.owner)).map((q) => q.owner));
    const entry = capture(world, P, plan.winner, {}, null);
    if (d && d.winner === plan.winner) entry.text += drawText(world, d);
    const out = rebelsEnd(world, P, all, true, plan.winner);
    if (out) entry.text += ` ${out}.`;
    for (const f of all) release(world, f); // the winner and its allies garrison it or fly on
    return entry;
  }
  // A battle. Apply everyone's losses.
  const B = plan.battle, owners = B.owners;
  const lost = [0, 0], value = [0, 0], ships = [0, 0], survived = [0, 0];
  const per = owners.map((o, t) => ({ id: o, side: 0, ships: 0, survived: 0, lost: 0, value: 0, routed: !!result.routed?.[t] }));
  const byFleet = new Map();
  const fought = new Set();
  // Who destroyed whose ships, in credits (owner, 29 Nov 2026: bounty by ships destroyed): kills.get(killer)
  // .get(victim). Battles fought before the sim kept count have no killedBy: kills stays null.
  let kills = null;
  const unclaimed = new Map(), shipKills = new Map();
  for (const g of result.groups) {
    if (!g.killedBy || g.flag || g.pirate !== undefined) continue; // an admiral's ship teleports out: nobody destroyed it; pirate ships: siegePiratesEnd
    kills ??= new Map();
    const cost = worthOf(world, g.design), victim = per[g.team].id;
    g.killedBy.forEach((n, t) => {
      if (!(n > 0) || !per[t] || per[t].id === PIRATE) return; // pirates earn nothing for what they destroy (owner)
      const m = kills.get(per[t].id) || new Map();
      m.set(victim, (m.get(victim) || 0) + n * cost); kills.set(per[t].id, m);
      shipKills.set(per[t].id, (shipKills.get(per[t].id) || 0) + n);
    });
    if (g.unclaimed) unclaimed.set(victim, (unclaimed.get(victim) || 0) + g.unclaimed * cost);
  }
  for (const g of result.groups) {
    const cost = worthOf(world, g.design), q = per[g.team];
    // 3.0: an admiral's ship counts while it fights, but is never lost (it teleports out) and isn't a garrison or fleet ship.
    if (g.flag) { q.side = g.side; q.ships += 1; q.survived += g.survived; q.value += cost; ships[g.side] += 1; survived[g.side] += g.survived; value[g.side] += cost; continue; }
    q.side = g.side; q.ships += g.n; q.survived += g.survived; q.value += g.n * cost; q.lost += (g.n - g.survived) * cost;
    value[g.side] += g.n * cost; lost[g.side] += (g.n - g.survived) * cost; ships[g.side] += g.n; survived[g.side] += g.survived;
    if (g.fleet !== undefined) {
      fought.add(g.fleet);
      if (!byFleet.has(g.fleet)) byFleet.set(g.fleet, {});
      if (g.survived) { const m = byFleet.get(g.fleet); m[g.design] = (m[g.design] || 0) + g.survived; }
    } else {
      const st = P.garrison.find((x) => x.owner === g.owner && x.design === g.design && x.goal === g.goal);
      if (st) st.n = Math.max(0, st.n - (g.n - g.survived));
    }
  }
  tidyGarrison(P);
  for (const f of all) if (byFleet.has(f.id)) f.ships = byFleet.get(f.id);
  // 13 Dec 2026: what this battle shows about how good each side's ships really are in a fight (power.js), for the war
  // council. Two-sided battles only; the admirals' bonuses are known, so they're taken out of what it shows.
  if (!B.pirates && !result.horrors && !(P.horrors > 0) && (B.camps || 2) <= 2) {
    // One part per player and design on each side (the admirals' own ships aside: they never die).
    const two = [new Map(), new Map()];
    result.groups.forEach((g, i) => {
      if (g.flag || !(g.n > 0) || (g.side !== 0 && g.side !== 1)) return;
      const cost = worthOf(world, g.design), src = B.groups[i]?.design === g.design ? B.groups[i] : g, key = `${g.owner}|${g.design}`;
      const x = two[g.side].get(key) || { o: g.owner, d: g.design, value: 0, lost: 0, dealt: 0, kv: 0 };
      x.value += g.n * cost; x.lost += (g.n - g.survived) * cost; x.dealt += g.dealt || 0; x.kv += g.n * cost * Math.sqrt((src.dmgK || 1) * (src.hpK || 1));
      two[g.side].set(key, x);
    });
    const sides = two.map((m) => ({ parts: [...m.values()].map((x) => ({ ...x, k: x.kv / x.value })) }));
    if (sides[0].parts.length && sides[1].parts.length) notePower(world, sides);
  }
  // Who holds the field: armed survivors of a side that didn't rout.
  const holds = (q) => q.survived > 0 && !q.routed;
  const defends = (o) => (P.owner === null ? o === null : o === P.owner || allied(world, o, P.owner));
  // Owner, 28 Nov 2026 (Fenudis II: Cupcake's side routed, but his ally Tiffinator, there to fight Rowans saviour
  // and not at war with flamesoldier, still held the field, so Cupcake kept the world from flamesoldier's 442
  // ships): a defender only holds the world against attackers it is at war with. The owner keeps it if no
  // attacker holds the field, or if a defender still holding is at war with one still holding (e.g. time limit).
  // 3.0 piracy: pirates never hold or take a world; only the players there decide who keeps it.
  const holdDef = per.filter((q) => q.id !== PIRATE && holds(q) && defends(q.id)), holdAtk = per.filter((q) => q.id !== PIRATE && holds(q) && !defends(q.id));
  const kept = holdDef.length > 0 && (!holdAtk.length || holdDef.some((d) => holdAtk.some((a) => hostile(world, d.id, a.id))));
  // Interdimensional horrors (owner, 8 Dec 2026: "to win a battle all horrors must be killed if horrors beat all sides horrors will
  // control the planet with the amount of surviving horrors"). He meant (28 Dec 2026) "they should have to be killed to finish the battle":
  // the battle goes on while any live (battle.js), but once it is over (time limit, stalled) those left don't stop whoever holds the field
  // from taking the world. Only horrors that already held the world keep it while any are left, like militia. If no side holds the
  // field they take it themselves (it becomes a world nobody holds, guarded by them). Horrors already holding the world stay
  // with however many are left; horrors let loose at anyone else's world who don't win fade back where they came from.
  const H = result.horrors?.left || 0, hadH = P.horrors || 0;
  const horrorsWin = H > 0 && !holdDef.length && !holdAtk.length;
  const cands = kept || (H > 0 && hadH > 0) ? [] : holdAtk.map((q) => q.id);
  const winner = pickWinner(world, s, cands, (o) => per.find((q) => q.id === o).survived);
  const won = cands.length > 0; // (winner is null only for militia rebels taking the world: 3.0 governments)
  if (P.horrors !== undefined || H > 0) { if (horrorsWin || (hadH > 0 && H > 0)) P.horrors = H; else delete P.horrors; }
  const attackers = per.filter((q) => q.id !== PIRATE && !defends(q.id)).map((q) => q.id);
  const defenders = per.filter((q) => q.id !== PIRATE && defends(q.id) && q.id !== null).map((q) => q.id);
  const passing = B.passing;
  // Defences that survived the battle but are razed when the world falls still count as lost for
  // the bounty (they're destroyed all the same).
  const razed = new Map();
  if (won) for (const st of P.garrison) if (st.n > 0 && world.designs[st.design]?.fixed && !allied(world, st.owner, winner))
    razed.set(st.owner, (razed.get(st.owner) || 0) + st.n * worthOf(world, st.design));
  const bounty = kills ? payKillBounties(world, per, kills, razed, unclaimed, winner) : payBounties(world, per, razed);
  // 3.0 piracy: pirates sent to this battle go back with their survivors; whoever destroyed pirate ships gets BOUNTY_MAX for them.
  if (world.pirates) for (const [o, c] of Object.entries(siegePiratesEnd(world, s, plan, result, (t) => per[t]?.id))) bounty[o] = (bounty[o] || 0) + c;
  // What each player destroyed: credits (`destroyed`) and ships (`kills`, a ship several players hit shared by damage).
  if (kills) for (const q of per) {
    q.destroyed = Math.round([...(kills.get(q.id)?.values() || [])].reduce((a, v) => a + v, 0));
    q.kills = Math.round((shipKills.get(q.id) || 0) * 10) / 10;
  }
  const battle = {
    id: `b${newId(world)}`, attacker: won ? winner : s.leader, leader: s.leader, attackers, defender: P.owner, defenders, won,
    winner, passing, captured: won, seconds: result.seconds, ships, survived, value, lost, target: P.id, players: per,
    ...(result.scale > 1 ? { scale: result.scale } : {}), ...(result.whole ? { whole: 1 } : {}), // fought smaller (battleSetup.js scaleGroups, 27 Dec 2026): each ship in it stood for this many
    camps: B.camps || 2, bounty,
    ...(result.horrors ? { horrors: { ...result.horrors, won: horrorsWin } } : {}), // 8 Dec 2026
  };
  noteBattle(world, battle, P.name, world.clock);
  for (const g of result.groups) if (g.pirate === undefined && world.players[per[g.team]?.id]) // 15 Dec 2026: what they brought from other dimensions
    for (const [k, n] of Object.entries(dimensionUnits(world, g.design))) noteCount(world, per[g.team].id, k, n * g.n);
  const who = [...new Set(per.map((q) => q.id).filter((x) => x !== null && x !== PIRATE))];
  const ownerTxt = P.owner === null ? (hadH > 0 ? ' (horrors)' : ' (militia)') : ` (${playerName(world, P.owner)})`;
  // "N-way" counts groups of allies that fought each other, not players.
  const way = (B.camps || 2) > 2 ? ` in a ${B.camps}-way battle` : '';
  const sitOut = parties.filter((q) => !q.enemy && q.owner !== null).map((q) => q.owner);
  const sat = sitOut.length ? ` ${listNames(world, sitOut)} sat it out.` : '';
  const tails = [];
  let entry;
  if (won) {
    entry = capture(world, P, winner, {}, { battle });
    const foes = per.map((q) => q.id).filter((o) => o !== B.defender && o !== PIRATE && hostile(world, o, winner));
    const vs = foes.length && per.length > 2 ? `, also fighting ${listNames(world, foes)}` : '';
    entry.text = `${playerName(world, winner)} won the battle for ${P.name}${ownerTxt}${way}${vs}. ${entry.text.split('. ').slice(1).join('. ')}`.replace(/\s+$/, '');
    const d = togetherDraw(world, s, cands);
    if (d) entry.text += drawText(world, d);
  }
  // Fleets: the winner's side (or, if the owner held, the owner's side) garrisons or flies on;
  // everyone who fought against them falls back. Fleets that sat it out arrive again.
  const rebelTail = rebelsEnd(world, P, all, won, winner); // 3.0: rebels stay on the world they won, or are gone
  for (const f of all) {
    if (f.rebel) continue;
    if (!fought.has(f.id)) { release(world, f); continue; }
    const friend = horrorsWin ? false : won ? allied(world, f.owner, winner) : defends(f.owner); // horrors that win drive every fleet off
    if (friend && (countShips(f.ships) || f.adm)) release(world, f); // 3.0: an admiral whose ships all died but whose side won carries on
    else if (friend) dropFleet(world, f);
    else {
      if (!won && world.auto) addLock(world, f, P);
      // Still holding the field, at peace with whoever got the world: it won too, it just can't stay (23 Dec 2026).
      const alsoWon = won && !hostile(world, f.owner, winner) && per.some((q) => q.id === f.owner && holds(q));
      const t = alsoWon ? wonElsewhere(world, f, P, winner) : fallBack(world, f, P); if (t) tails.push(t);
    }
  }
  const back = (tails.length ? ` ${fallBackText(world, tails)}.` : '') + (rebelTail ? ` ${rebelTail}.` : '');
  const take = horrorsWin && !(hadH > 0 && P.owner === null); // horrors that already held this world simply keep it
  const hTxt = horrorText(result.horrors, take, hadH);
  if (take) {
    const old = P.owner;
    entry = capture(world, P, null, {}, { battle });
    const lostTxt = entry.text.split('. ').slice(1).join('. ').replace(/\s*\+[\d,]+ cr\/h\.?/, '').trim();
    entry.text = `Interdimensional horrors overran ${P.name}${ownerTxt}${way}: ${H} horror${H === 1 ? '' : 's'} now hold${H === 1 ? 's' : ''} it.${lostTxt ? ` ${lostTxt}` : ''}${back}${sat}`;
    if (old !== null) entry.players = [old];
  } else if (won) {
    entry.text += back;
    entry.text += sat;
  } else {
    const tail = back || (rebelTail ? '' : ' None of the attackers survived.');
    const by = listNames(world, attackers);
    log(world, 'battle', `${by} attacked ${P.name}${ownerTxt}${way} and ${attackers.length > 1 ? 'were' : 'was'} beaten off.${tail}${sat}`, { planet: P.id, players: who, battle });
    entry = lastLog(world);
  }
  // 3.0: each admiral who fought is credited with his share of what his player destroyed here, by the damage
  // his ships (flagship included) did out of all that player's ships' damage (owner: "he will level up once his
  // fleet destroys 200,000 credits worth of ships").
  if (world.admirals && kills) {
    const dealtT = new Map(), byAdm = new Map();
    for (const g of result.groups) {
      const d = g.dealt ?? g.n * worthOf(world, g.design); // results without damage counts: by value
      dealtT.set(g.team, (dealtT.get(g.team) || 0) + d);
      if (g.adm) { const k = `${g.team}|${g.adm}`; byAdm.set(k, (byAdm.get(k) || 0) + d); }
    }
    for (const [k, d] of byAdm) {
      const [t, aid] = k.split('|'), q = per[+t], A = world.admirals[aid], tot = dealtT.get(+t);
      if (A && q?.destroyed > 0 && tot > 0) grantAdmiral(world, A, (q.destroyed * d) / tot);
    }
  }
  if (hTxt) entry.text += ` ${hTxt}`;
  if (B.pirates) { // 3.0 piracy: say they were there, not who sent them
    const pf = [...new Set(Object.values(B.pirates).map((x) => x.side))];
    const pl = per.filter((q) => q.id === PIRATE), pn = pl.reduce((a, q) => a + q.ships, 0), pk = pl.reduce((a, q) => a + q.survived, 0);
    entry.text += ` Pirates (${pn} ship${pn === 1 ? '' : 's'}, ${pk} left) fought for ${listNames(world, pf)}.`;
  }
  const paid = Object.entries(bounty).filter(([, c]) => c > 0);
  if (paid.length) entry.text += ` Bounty (${kills && world.citizens ? `${Math.round(BOUNTY_MIN * 100)}–${Math.round(BOUNTY_MAX * 100)}% of what each destroyed, by worlds held` : `${Math.round(BOUNTY_SHARE * 100)}% of ${kills ? 'what each destroyed' : 'enemy losses'}`}): ${paid.map(([id, c]) => `${playerName(world, +id)} +${c.toLocaleString()} cr`).join(', ')}.`;
  return entry;
}

/**
 * Pay the battle bounty (owner, Nov 2026). Players who fought are put in groups of mutual allies;
 * each group gets BOUNTY_SHARE of everything lost by the players (and militia) at war with it.
 * Owner, 25 Nov 2026: a group's bounty is split by the value each player brought into the battle
 * (`q.value`: ships and defences at the start, survivors don't matter), so 100k + 50k allies get
 * 2/3 and 1/3; evenly if nobody's value is known. `extra` adds losses after the battle (defences
 * razed with the world). Militia is never paid. Returns { playerId: credits }.
 */
export function payBounties(world, per, extra = new Map()) {
  const lostBy = new Map(), sent = new Map();
  for (const q of per) {
    lostBy.set(q.id, (lostBy.get(q.id) || 0) + q.lost);
    sent.set(q.id, (sent.get(q.id) || 0) + (q.value || 0));
  }
  for (const [o, v] of extra) lostBy.set(o, (lostBy.get(o) || 0) + v);
  const players = [...lostBy.keys()].filter((o) => o !== null && world.players[o]);
  const groups = [];
  for (const o of players) {
    const g = groups.find((m) => m.every((u) => allied(world, u, o)));
    if (g) g.push(o); else groups.push([o]);
  }
  const out = {};
  for (const g of groups) {
    let enemyLoss = 0;
    for (const [o, v] of lostBy) if (!g.includes(o) && g.some((u) => hostile(world, u, o))) enemyLoss += v;
    const pot = enemyLoss * BOUNTY_SHARE;
    const total = g.reduce((a, o) => a + (sent.get(o) || 0), 0);
    for (const o of g) {
      const c = Math.floor((total > 0 ? (pot * (sent.get(o) || 0)) / total : pot / g.length) * traitBountyMult(world, o));
      out[o] = c; if (c > 0) { world.players[o].credits += c; noteEarn(world, o, 'bounty', c); }
    }
  }
  return out;
}

/**
 * Pay the battle bounty by what each player destroyed (owner, 29 Nov 2026: "tracked by how many ships are
 * destroyed by each player and distributed that way"). kills.get(killer).get(victim) = credits of the
 * victim's ships and defences the killer destroyed (each lost ship shared out by the damage each enemy did
 * to it, worked out by the battle). Every player gets BOUNTY_SHARE of what they destroyed of players and
 * militia at war with them; allies don't share. Losses nobody's guns caused (`unclaimed`: ships that blew
 * themselves up) and defences razed when the world falls (`razed`) are shared between the victim's enemies
 * who fought by what each destroyed of that victim (razed: the new owner's side first), else of anyone.
 * Militia is never paid. Returns { playerId: credits }.
 */
export function payKillBounties(world, per, kills, razed = new Map(), unclaimed = new Map(), winner = null) {
  const out = {};
  const fought = [...new Set(per.map((q) => q.id))].filter((o) => o !== null && world.players[o]);
  const owed = new Map(fought.map((o) => [o, 0]));
  // 3.0: the share depends on the killer's worlds compared with the victim's (bountyRate); militia always pays the top rate (16 Dec 2026).
  const worlds = (o) => world.planets.reduce((n, P) => n + (P.owner === o), 0);
  const rate = (o, v) => (!world.citizens ? BOUNTY_SHARE : v === null ? BOUNTY_MAX : bountyRate(worlds(o), worlds(v)));
  for (const o of fought) for (const [v, cr] of kills.get(o) || []) if (hostile(world, o, v)) owed.set(o, owed.get(o) + cr * rate(o, v));
  const shareOut = (victim, cr, prefer) => {
    let cands = fought.filter((o) => hostile(world, o, victim));
    if (prefer) { const p = cands.filter(prefer); if (p.length) cands = p; }
    if (!cands.length || !(cr > 0)) return;
    const on = (o) => kills.get(o)?.get(victim) || 0, any = (o) => [...(kills.get(o)?.values() || [])].reduce((a, v) => a + v, 0);
    const w = cands.some((o) => on(o) > 0) ? on : cands.some((o) => any(o) > 0) ? any : () => 1;
    const tot = cands.reduce((a, o) => a + w(o), 0);
    for (const o of cands) owed.set(o, owed.get(o) + ((cr * w(o)) / tot) * rate(o, victim));
  };
  for (const [v, cr] of unclaimed) shareOut(v, cr, null);
  for (const [v, cr] of razed) shareOut(v, cr, winner === null ? null : (o) => allied(world, o, winner));
  for (const o of fought) {
    const c = Math.floor(owed.get(o) * traitBountyMult(world, o)); // 3.0 Warlords: +10% (12 Dec 2026)
    out[o] = c; if (c > 0) { world.players[o].credits += c; noteEarn(world, o, 'bounty', c); }
  }
  return out;
}

/**
 * Take a world: every shipyard on it is destroyed, the income moves, the ships garrison it. `taker` = who won it (null: horrors);
 * a world a vassal takes is their lord's (25 Dec 2026), and the vassal's ships stay on it as an ally's.
 */
function capture(world, P, taker, ships, battleInfo) {
  const owner = taker === null ? null : headOf(world, taker);
  const old = P.owner, yards = countYards(P.yards);
  P.yards = [];
  delete P.rally; // the old owner's rally point goes with the world
  delete P.dest; // and so does its 2.0 destination
  if (world.layouts) delete world.layouts[P.id]; // and the old owner's arrangement of defences
  // Turn-taking locks to or from this world end with it (owner: conquering a world "refreshes" it).
  if (world.locks?.length) world.locks = world.locks.filter((l) => l.from !== P.id && l.to !== P.id);
  // Unfinished jobs here are lost with the world: shipyards being sold (destroyed above, no
  // payout) and defences still being built (already paid for).
  const lostJobs = (world.jobs || []).filter((j) => j.planet === P.id);
  const unbuilt = lostJobs.reduce((s, j) => s + (j.kind === 'defence' ? j.count : 0), 0);
  for (const j of lostJobs) if (j.kind === 'sell') giveSaleBack(world, j); // a sale lost with its world doesn't use up the turn
  if (lostJobs.length) world.jobs = world.jobs.filter((j) => j.planet !== P.id);
  // 3.0: cloning vats are destroyed like shipyards; housing domes and the citizens stay (their species still pays
  // its own player royalties, the new holder gets their tax).
  const C = world.citizens?.[P.id], vats = C?.v || 0;
  if (C) C.v = 0;
  const haven = refugeesFlee(world, P, old); // the Commonwealth's safe haven (16 Dec 2026): a tenth of every species leaves for their nearest world
  const myards = tradeCapture(world, P); // 3.0 trade: merchant shipyards are destroyed too, and the world's route ends
  P.owner = owner;
  noteCapture(world, taker, owner);
  // Defences can't leave: any not on the new owner's side are destroyed with the world.
  let razed = 0;
  P.garrison = P.garrison.filter((s) => {
    if (s.n <= 0 || !world.designs[s.design]?.fixed || allied(world, s.owner, owner)) return true;
    razed += s.n; return false;
  });
  // Anyone still here who isn't on the new owner's side leaves for home: defenders that were routed
  // (a few ships still armed when their side broke) flee, and players who sat the battle out
  // (allied with both sides) go unharmed. Militia that survive a rout scatter and are gone.
  const others = [...new Set([...P.garrison.filter((s) => s.n > 0 && !allied(world, s.owner, owner) && s.owner !== null).map((s) => s.owner),
    ...parkedAt(world, P).filter((A) => !allied(world, A.owner, owner)).map((A) => A.owner)])]; // 3.0: an admiral here alone leaves (or is gone) too
  P.garrison = P.garrison.filter((s) => s.n > 0 && (allied(world, s.owner, owner) || others.includes(s.owner)));
  const fled = others.map((o) => sendHome(world, P, o)).filter(Boolean);
  for (const [d, n] of Object.entries(ships)) addShips(P, taker, d, n);
  const me = playerName(world, taker), forLord = owner !== taker ? ` It now belongs to their lord, ${playerName(world, owner)}.` : '';
  const from = old === null ? '' : ` from ${playerName(world, old)}`;
  const how = battleInfo ? 'won the battle for' : 'took';
  const ruin = (yards ? ` ${yards} shipyard${yards > 1 ? 's' : ''} destroyed.` : '') + (razed ? ` ${razed} defence${razed > 1 ? 's' : ''} destroyed.` : '') + (unbuilt ? ` ${unbuilt} unfinished defence${unbuilt > 1 ? 's' : ''} lost.` : '') + (vats ? ` ${vats} cloning vat${vats > 1 ? 's' : ''} destroyed.` : '') + (myards ? ` ${myards} merchant shipyard${myards > 1 ? 's' : ''} destroyed.` : '');
  const tail = (fled.length ? ` ${fled.join('; ')}.` : '') + (haven ? ` ${haven.n.toLocaleString()} citizen${haven.n === 1 ? '' : 's'} (${haven.species} species) fled to ${haven.to.name}, a Commonwealth safe haven.` : '');
  log(world, battleInfo ? 'battle' : 'capture', `${me} ${how} ${P.name}${from}.${forLord}${ruin} +${Math.round(worldIncome(world, P)).toLocaleString()} cr/h.${tail}`, { planet: P.id, players: [...new Set([owner, taker, old])].filter((x, i) => i === 0 || x !== null), capture: { by: owner, from: old, yards, ...(owner !== taker ? { via: taker } : {}) }, ...(battleInfo || {}) });
  return world.log[world.log.length - 1];
}

/**
 * Send all of a player's ships at a world home (to the nearest world still friendly to them).
 * Ships that can't fly, or with nowhere to go, are lost. Returns a sentence for the log, or ''.
 */
function sendHome(world, P, guest) {
  const parts = [];
  if (world.admirals) {
    // 3.0: each admiral of theirs here goes home with his ships; if this was his home, his fleet is gone.
    const ids = new Set([...P.garrison.filter((s) => s.owner === guest && s.adm).map((s) => s.adm), ...parkedAt(world, P).filter((A) => A.owner === guest).map((A) => A.id)]);
    for (const aid of ids) {
      const A = world.admirals[aid], ships = {};
      let n = 0;
      for (const s of P.garrison) if (s.owner === guest && s.adm === aid && s.n > 0) { n += s.n; if (canFly(world, s.design)) ships[s.design] = (ships[s.design] || 0) + s.n; }
      P.garrison = P.garrison.filter((s) => !(s.owner === guest && s.adm === aid));
      if (!A) continue;
      const many = n === 1 ? 'ship' : 'ships';
      if (A.planet === P.id) {
        if (A.at === P.id) { disband(world, A, `${P.name}, the admiral's home world, fell while the fleet was there`); if (n) parts.push(`Admiral ${A.name}'s ${n} ${many} are gone`); }
        else if (n) parts.push(`${n} ${many} waiting for Admiral ${A.name} were lost`);
      } else if (A.at === P.id) {
        const f = sendAdmiralHome(world, A, P, ships, `the admiral's home world ${world.planets[A.planet].name} had fallen`);
        parts.push(f ? `Admiral ${A.name} falls back home${n ? ` with ${n} ${many}` : ''}` : `Admiral ${A.name}'s ${n} ${many} are gone`);
      } else if (n) parts.push(`${n} of ${world.players[guest].name}'s ${many} were lost`);
    }
  }
  const ships = shipsAt(P, guest);
  if (!countShips(ships)) return parts.join('; ');
  P.garrison = P.garrison.filter((s) => s.owner !== guest);
  const back = retreatTarget(world, { from: -1, owner: guest }, P);
  const mobile = Object.fromEntries(Object.entries(ships).filter(([d]) => world.designs[d].speed >= MIN_FLEET_SPEED));
  const pv = back === null || !countShips(mobile) ? null : world.auto ? retreatPlan(world, guest, P.id, back, mobile) : previewFleet(world, P.id, back, mobile, { owner: guest, lanes: true, avoid: true });
  if (pv?.ok) launch(world, guest, P.id, back, mobile, pv, true);
  const n = countShips(ships), one = n === 1;
  return [...parts, `${n} of ${world.players[guest].name}'s ships ${pv?.ok ? (one ? 'leaves' : 'leave') : one ? 'is stranded and lost at' : 'are stranded and lost at'} ${P.name}`].join('; ');
}

/** Where beaten attackers go: where they came from if it's still friendly, else the nearest friendly world. */
function retreatTarget(world, fleet, here) {
  if (world.auto) return autoRetreatTarget(world, fleet, here);
  const from = world.planets[fleet.from];
  if (from && from.id !== here.id && allied(world, from.owner, fleet.owner)) return from.id;
  let best = null, bd = Infinity;
  for (const p of world.planets) {
    if (p.id === here.id || !allied(world, p.owner, fleet.owner)) continue;
    const d = Math.hypot(p.x - here.x, p.y - here.y);
    if (d < bd) { bd = d; best = p.id; }
  }
  return best;
}

/** Knock out players with no worlds, ships or fleets left, and see if one side has won. */
/** Knock out players with nothing left and check for victory (also run after every event). */
export function checkWin(world) { checkPlayers(world); }

function checkPlayers(world) {
  for (const pl of world.players) {
    if (pl.eliminated) continue;
    const alive = world.planets.some((p) => p.owner === pl.id || p.garrison.some((s) => s.owner === pl.id && s.n > 0)) || world.fleets.some((f) => f.owner === pl.id);
    if (!alive) { pl.eliminated = true; log(world, 'out', `${pl.name} has been knocked out of the game.`, { players: [pl.id] }); vassalEnds(world, pl); }
  }
  if (world.winner !== null) return;
  // Victory (owner, 16 Nov 2026): one alliance holds every world in the galaxy (horror worlds aside). The players who hold
  // worlds must all be allied with each other; any other player still in who is allied with all of
  // them shares the win. Enemies left with only fleets or guest ships don't stop it.
  // Worlds held by horrors don't count (owner, 1 Jan 2027); militia worlds do. Somebody has to hold a world: horrors on every one is nobody's win.
  const count = world.planets.filter((p) => !((p.owner === null || p.owner === undefined) && p.horrors > 0));
  if (!count.length || count.some((p) => p.owner === null || p.owner === undefined)) return;
  const holders = [...new Set(count.map((p) => p.owner))];
  if (!holders.every((a) => holders.every((b) => allied(world, a, b)))) return;
  const left = world.players.filter((p) => holders.includes(p.id) || (!p.eliminated && holders.every((h) => allied(world, p.id, h))));
  {
    world.winner = left.map((p) => p.id);
    log(world, 'win', `${left.map((p) => p.name).join(' and ')} ${left.length > 1 ? 'have' : 'has'} won the galaxy.`, { players: world.winner });
    finalize(world);
  }
}

// ---------------------------------------------------------------- diplomacy
//
// Every pair of players is Allied, Trading, Neutral or At war (owner, 7 Dec 2026, with trade; before: allied or
// enemies), and it can change at any time. Starting teams only set who begins allied; everyone else starts at war.
// Moving up to a friendlier level needs both sides: one proposes, the other accepts (a proposal carries its level).
// Either side can drop to any lower level alone (declaring war included). When an alliance ends, each side's ships
// stationed on the other's worlds are sent home. Fleets waiting in a siege stay: sides are decided when the battle
// starts, and only players at war fight.

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const rank = (r) => RELATIONS.indexOf(r);
/** The level a proposal asks for (proposals from before 3.0 trade are alliances). */
export const proposalLevel = (p) => (p.level === 'trade' || p.level === 'neutral' ? p.level : 'ally');

function setRelation(world, a, b, level) {
  const k = pairKey(a, b);
  if (level === 'war') delete world.relations[k]; else world.relations[k] = level;
  world.proposals = world.proposals.filter((p) => !((p.from === a && p.to === b) || (p.from === b && p.to === a)));
}

/** Proposals waiting for player pid to answer. */
export const proposalsFor = (world, pid) => world.proposals.filter((p) => p.to === pid);
export const hasProposed = (world, from, to) => world.proposals.some((p) => p.from === from && p.to === to);
/** The proposal from → to, or null. */
export const proposalOf = (world, from, to) => world.proposals.find((p) => p.from === from && p.to === to) || null;

const LEVEL_WORD = { ally: 'an alliance', trade: 'a trade agreement', neutral: 'peace (neutral)' };
const LEVEL_NOW = { ally: 'are now allies', trade: 'now trade with each other', neutral: 'are now at peace (neutral)', war: 'are at war' };

/**
 * Propose a friendlier relation (default an alliance), or accept theirs if they already proposed the same.
 * Returns { ok, error?, allied?, level?, agreed? }.
 */
export function proposeAlliance(world, from, to, level = 'ally') {
  const A = world.players[from], B = world.players[to];
  if (!A || !B || from === to) return { ok: false, error: 'No such player.' };
  if (A.eliminated || B.eliminated) return { ok: false, error: 'That player is out of the game.' };
  if (!LEVEL_WORD[level]) return { ok: false, error: 'No such relation.' };
  const bound = vassalBound(world, from, to);
  if (bound) return { ok: false, error: bound };
  const now = relationOf(world, from, to);
  if (rank(level) <= rank(now)) return { ok: false, error: now === level ? `You're already ${RELATION_NAME[now].toLowerCase()} with ${B.name}.` : `You're already ${RELATION_NAME[now].toLowerCase()} with ${B.name}: drop down to it instead.` };
  const theirs = proposalOf(world, to, from);
  if (theirs && proposalLevel(theirs) === level) return acceptAlliance(world, from, to);
  const mine = proposalOf(world, from, to);
  if (mine && proposalLevel(mine) === level) return { ok: false, error: `You've already proposed ${LEVEL_WORD[level]} to ${B.name}.` };
  world.proposals = world.proposals.filter((p) => p !== mine);
  world.proposals.push({ from, to, t: world.clock, level });
  log(world, 'diplomacy', `${A.name} proposed ${LEVEL_WORD[level]} to ${B.name}.`, { players: [from, to], diplomacy: { kind: 'propose', from, to, level } });
  return { ok: true, allied: false, level, agreed: false };
}

/** Player `pid` accepts `from`'s proposal (whatever level it asks for). */
export function acceptAlliance(world, pid, from) {
  const p = proposalOf(world, from, pid);
  if (!p) return { ok: false, error: 'There is no proposal to accept.' };
  const level = proposalLevel(p);
  if (rank(level) <= rank(relationOf(world, pid, from))) { world.proposals = world.proposals.filter((x) => x !== p); return { ok: false, error: 'That proposal is out of date.' }; }
  const bound = vassalBound(world, pid, from);
  if (bound) return { ok: false, error: bound };
  setRelation(world, pid, from, level);
  const F = followLords(world, [pid, from]);
  log(world, 'diplomacy', `${world.players[pid].name} and ${world.players[from].name} ${LEVEL_NOW[level]}.${F.text}`, { players: [pid, from, ...F.vassals], diplomacy: { kind: level === 'ally' ? 'ally' : level, a: pid, b: from } });
  checkPlayers(world);
  return { ok: true, allied: level === 'ally', level, agreed: true };
}

/** Turn down (or withdraw) a proposal between two players. */
export function declineAlliance(world, pid, other) {
  const had = world.proposals.length;
  world.proposals = world.proposals.filter((p) => !((p.from === other && p.to === pid) || (p.from === pid && p.to === other)));
  if (world.proposals.length === had) return { ok: false, error: 'There is no proposal.' };
  log(world, 'diplomacy', `${world.players[pid].name} and ${world.players[other].name} won't change their relations for now.`, { players: [pid, other], diplomacy: { kind: 'decline', a: pid, b: other } });
  return { ok: true };
}

// ---------------------------------------------------------------- vassals
// Owner, 25 Dec 2026; the rules are at the top of vassals.js. Relations: a vassal's are always copies of their lord's
// (followLords writes them after anything changes the lord's), and nobody can change a relation with a vassal in it.

/** Why these two can't change their relations themselves (one is a vassal), or null. */
function vassalBound(world, pid, other) {
  const mine = lordOf(world, pid), theirs = lordOf(world, other);
  if (mine !== null) return `You're ${playerName(world, mine)}'s vassal: your diplomacy follows theirs.`;
  if (theirs === pid) return `${playerName(world, other)} is your vassal: you are allied unless you declare war on them.`;
  if (theirs !== null) return `${playerName(world, other)} is ${playerName(world, theirs)}'s vassal: make your agreement with ${playerName(world, theirs)}.`;
  return null;
}

/** Each of these two players' ships on the other's worlds go home (they are no longer allied). Returns log phrases. */
function guestsHome(world, a, b) {
  const out = [];
  for (const P of world.planets) for (const [guest, host] of [[a, b], [b, a]]) {
    if (P.owner !== host || allied(world, host, guest)) continue;
    const msg = sendHome(world, P, guest);
    if (msg) out.push(msg);
  }
  return out;
}

/** What a relation should be when a vassal is in it: allied within one lord's following, else as between the two lords. */
const boundRelation = (world, a, b) => (headOf(world, a) === headOf(world, b) ? 'ally' : relationOf(world, headOf(world, a), headOf(world, b)));

/**
 * Give every vassal their lord's relations; ships that lost an ally's welcome by it go home, and vassals' pirates sent against
 * the lord's side are called off. `between` = the players whose relation just changed (for the log line).
 * Returns { vassals: ids of between's vassals, text: a log sentence or '', sentHome: log phrases }.
 */
function followLords(world, between) {
  const none = { vassals: [], text: '', sentHome: [] };
  if (!world.vassals || !Object.keys(world.vassals).length) return none;
  const broken = [], n = world.players.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (lordOf(world, a) === null && lordOf(world, b) === null) continue;
    const want = boundRelation(world, a, b), was = relationOf(world, a, b);
    if (want === was) continue;
    setRelation(world, a, b, want);
    if (was === 'ally') broken.push([a, b]);
  }
  world.proposals = world.proposals.filter((p) => lordOf(world, p.from) === null && lordOf(world, p.to) === null);
  const sentHome = broken.flatMap(([a, b]) => guestsHome(world, a, b));
  if (world.pirates) tidyPirates(world);
  const vassals = between.flatMap((p) => vassalsOf(world, p));
  return { vassals, sentHome, text: vassals.length ? ` ${listNames(world, vassals)} (vassal${vassals.length > 1 ? 's' : ''}) follow${vassals.length > 1 ? '' : 's'}.` : '' };
}

/** Why `pid` can't become `lord`'s vassal (whoever asks), or null. */
export function vassalProblem(world, lord, pid) {
  const L = world.players[lord], V = world.players[pid];
  if (!L || !V || lord === pid) return 'No such player.';
  if (L.eliminated || V.eliminated) return 'That player is out of the game.';
  if (world.winner) return 'The galaxy has already been won.';
  if (lordOf(world, lord) !== null) return `${L.name} is ${playerName(world, lordOf(world, lord))}'s vassal, and a vassal can't have vassals.`;
  if (lordOf(world, pid) === lord) return `${V.name} is already ${L.name}'s vassal.`;
  if (lordOf(world, pid) !== null) return `${V.name} is already ${playerName(world, lordOf(world, pid))}'s vassal.`;
  if (V.bot || L.bot) return 'Bots never make agreements.';
  return null;
}

/**
 * `from` asks `to` to become their vassal, or (serve) offers to become `to`'s. Nothing changes until they accept, unless
 * `to` had already offered the same thing: then this accepts it. Returns { ok, error?, agreed? }.
 */
export function askVassal(world, from, to, serve = false) {
  const why = serve ? vassalProblem(world, to, from) : vassalProblem(world, from, to);
  if (why) return { ok: false, error: why };
  const theirs = vassalAsk(world, to, from);
  if (theirs && !!theirs.serve !== serve) return { ...acceptVassal(world, from, to), agreed: true };
  if (vassalAsk(world, from, to)) return { ok: false, error: `You already have an offer waiting for ${playerName(world, to)}. Withdraw it first.` };
  (world.vassalAsks ??= []).push({ from, to, t: world.clock, ...(serve ? { serve: true } : {}) });
  log(world, 'diplomacy', serve ? `${playerName(world, from)} offered to become ${playerName(world, to)}'s vassal.` : `${playerName(world, from)} asked ${playerName(world, to)} to become their vassal.`,
    { players: [from, to], diplomacy: { kind: 'vassalAsk', from, to, serve } });
  return { ok: true, agreed: false };
}

/** Turn down (or withdraw) a vassal offer between two players. */
export function declineVassal(world, pid, other) {
  const a = vassalAsk(world, other, pid) || vassalAsk(world, pid, other);
  if (!a) return { ok: false, error: 'There is no such offer.' };
  world.vassalAsks = world.vassalAsks.filter((x) => x !== a);
  log(world, 'diplomacy', `${playerName(world, pid)} ${a.to === pid ? 'turned down' : 'withdrew'} the vassal offer ${a.to === pid ? 'from' : 'to'} ${playerName(world, other)}.`,
    { players: [pid, other], diplomacy: { kind: 'vassalDecline', a: pid, b: other } });
  return { ok: true };
}

/** What becoming `lord`'s vassal would change for `pid`: [{ id, was, now }] for every other player still in (page). */
export function vassalPreview(world, pid, lord) {
  const mine = vassalsOf(world, pid);
  return world.players.filter((p) => p.id !== pid && !p.eliminated).map((p) => ({
    id: p.id, was: relationOf(world, pid, p.id),
    now: p.id === lord || mine.includes(p.id) || headOf(world, p.id) === lord ? 'ally' : relationOf(world, lord, p.id),
  }));
}

/** `me` accepts `other`'s vassal offer, whichever of them it makes the vassal. Any vassals of the new vassal become the lord's too. */
export function acceptVassal(world, me, other) {
  const ask = vassalAsk(world, other, me);
  if (!ask) return { ok: false, error: 'That offer is gone.' };
  const [pid, lord] = ask.serve ? [other, me] : [me, other];
  const why = vassalProblem(world, lord, pid);
  if (why) return { ok: false, error: why };
  const moved = vassalsOf(world, pid);
  world.vassals ??= {};
  for (const v of [pid, ...moved]) world.vassals[v] = { lord, t: world.clock };
  // Offers to them, and theirs to others, are over.
  world.vassalAsks = world.vassalAsks.filter((a) => a.to !== pid && a.from !== pid);
  const F = followLords(world, [lord]);
  const also = moved.length ? ` ${listNames(world, moved)}, who served ${playerName(world, pid)}, now serve${moved.length > 1 ? '' : 's'} ${playerName(world, lord)} too.` : '';
  log(world, 'diplomacy', `${playerName(world, pid)} became ${playerName(world, lord)}'s vassal. They are allies, and ${playerName(world, pid)}'s relations with everyone else are now the same as ${playerName(world, lord)}'s.${also}${F.sentHome.length ? ` ${F.sentHome.join('; ')}.` : ''}`,
    { players: [pid, lord, ...moved], diplomacy: { kind: 'vassal', a: pid, b: lord } });
  checkPlayers(world);
  return { ok: true };
}

/** A player is out of the game: their vassals are free (keeping the relations they have), and they are nobody's vassal. */
function vassalEnds(world, pl) {
  if (world.vassalAsks?.length) world.vassalAsks = world.vassalAsks.filter((a) => a.from !== pl.id && a.to !== pl.id);
  if (!world.vassals) return;
  const free = vassalsOf(world, pl.id);
  for (const v of free) delete world.vassals[v];
  delete world.vassals[pl.id];
  if (free.length) log(world, 'diplomacy', `With ${pl.name} gone, ${listNames(world, free)} ${free.length > 1 ? 'are vassals' : 'is a vassal'} no longer and can choose their own diplomacy again.`, { players: free, diplomacy: { kind: 'vassalFree', lord: pl.id } });
}

// ---------------------------------------------------------------- choosing a name (online)

/**
 * Does this seat's player still have to pick their name or colour? Nobody has a colour (NEUTRAL_COLOR) until they
 * choose one; a seat the admin named keeps its name and picks only the colour. (Older saves have no flag: they're done.)
 */
export const isOpenSeat = (world, pid) => { const p = world.players[pid]; return !!p && !p.bot && (p.claimed === false || p.color === NEUTRAL_COLOR); };

/** Who has this colour, other than pid? (a player, or undefined) */
const colorHolder = (world, pid, c) => world.players.find((p) => p.id !== pid && p.color.toLowerCase() === c);
/** Every colour in the game and who already picked it: [{ color, by: player id or null }]. A bot's colour counts as free: it gives way. */
export const colorChoices = (world, pid) => CHOOSABLE_COLORS.map((color) => { const q = colorHolder(world, pid, color); return { color, by: q && !q.bot ? q.id : null }; });
/** The first colour nobody has at all (for bots). */
const spareColor = (world, pid) => CHOOSABLE_COLORS.find((c) => !colorHolder(world, pid, c)) || NEUTRAL_COLOR;

/**
 * A player taking an open seat picks their name and colour, once. Names: 1–24 characters,
 * different from everyone else's. A seat the admin named keeps that name and picks only its colour.
 * Returns { ok, error? }.
 */
export function claimPlayer(world, pid, name, color) {
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (!isOpenSeat(world, pid)) return { ok: false, error: 'You already have a name and colour.' };
  const named = pl.claimed !== false;
  name = named ? pl.name : String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Pick a name.' };
  if (name.length > 24) return { ok: false, error: 'Names can be at most 24 characters.' };
  if (world.players.some((p) => p.id !== pid && p.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `Someone is already called ${name}.` };
  if (/^(militia|player \d+|bot \d+)$/i.test(name)) return { ok: false, error: 'Pick a name of your own.' };
  color = String(color ?? '').toLowerCase();
  const pick = colorChoices(world, pid).find((c) => c.color === color);
  if (!pick) return { ok: false, error: 'Pick one of the colours shown.' };
  if (pick.by !== null) return { ok: false, error: `${world.players[pick.by].name} already has that colour. Pick another.` };
  const bot = colorHolder(world, pid, color);
  const old = pl.name;
  pl.name = name; pl.color = color; pl.claimed = true;
  if (bot) bot.color = spareColor(world, bot.id); // people choose first: the bot takes a colour nobody has
  log(world, 'join', named ? `${name} has joined the galaxy.` : `${old} is now ${name}.`, { players: [pid] });
  return { ok: true };
}

/**
 * Hand a seat to a bot (admin; owner, 18 Nov 2026). An open seat nobody took becomes "Bot N"; a
 * named seat keeps its name. From now on bots.js spends its credits. Nobody can log in as it.
 */
export function makeBot(world, pid) {
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (pl.bot) return { ok: false, error: `${pl.name} is already a bot.` };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  const old = pl.name;
  if (pl.claimed === false) {
    let k = 1;
    while (world.players.some((p) => p.name.toLowerCase() === `bot ${k}`)) k++;
    pl.name = `Bot ${k}`; pl.claimed = true;
  }
  if (pl.color === NEUTRAL_COLOR) pl.color = spareColor(world, pid);
  pl.bot = true;
  world.botNext = Math.min(world.botNext ?? world.clock, world.clock);
  log(world, 'join', old === pl.name ? `${pl.name} is now played by a bot.` : `${old} is now ${pl.name}, played by a bot.`, { players: [pid] });
  return { ok: true };
}

// ---------------------------------------------------------------- 3.0: citizens, species, starting world

/**
 * Buy housing domes or cloning vats on one of your worlds (owner, 7 Dec 2026), `count` at once, paid at once and
 * built at once. kind: 'dome' | 'vat'. Returns { ok, error?, price }.
 */
export function buyBuildings(world, pid, planetId, kind, count = 1) {
  if (!world.citizens) return { ok: false, error: 'This galaxy has no citizens (it was started before version 3).' };
  const P = world.planets[planetId], C = world.citizens[planetId];
  if (!P || !C) return { ok: false, error: 'No such world.' };
  if (P.owner !== pid) return { ok: false, error: 'You can only build on your own worlds.' };
  if (kind !== 'dome' && kind !== 'vat') return { ok: false, error: 'Unknown building.' };
  const nt = needTech(world, pid, kind === 'dome' ? 'dome' : 'vats'); // 3.0 research
  if (nt) return { ok: false, error: nt };
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 1 || n > MAX_BUILDING_ORDER) return { ok: false, error: `Buy 1 to ${MAX_BUILDING_ORDER.toLocaleString()} at a time.` };
  const pl = world.players[pid];
  // 3.0 piracy: vats taken from merchants make that many of your next vats free.
  const free = kind === 'vat' ? Math.min(n, pl.freeVats || 0) : 0;
  const price = (n - free) * (kind === 'dome' ? DOME_PRICE : VAT_PRICE);
  if (pl.credits < price) return { ok: false, error: `That costs ${price.toLocaleString()} cr; you have ${Math.floor(pl.credits).toLocaleString()} cr.` };
  pl.credits -= price;
  noteSpend(world, pid, kind === 'dome' ? 'domes' : 'vats', price);
  if (free) pl.freeVats -= free;
  if (kind === 'dome') C.d += n; else C.v += n;
  settleHome(world, pid);
  return { ok: true, price, free };
}

/** Rename your species: 1–30 characters, not another species' name (any case). Returns { ok, error? }. */
export function renameSpecies(world, pid, name) {
  const S = world.species?.[playerSpecies(pid)];
  if (!S) return { ok: false, error: 'You have no species in this galaxy.' };
  name = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Pick a name.' };
  if (name.length > 30) return { ok: false, error: 'Species names can be at most 30 characters.' };
  if (Object.entries(world.species).some(([k, o]) => k !== playerSpecies(pid) && o.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `There are already ${name} in this galaxy.` };
  if (S.name === name) return { ok: true, name };
  const old = S.name;
  S.name = name;
  log(world, 'species', `${playerName(world, pid)}'s species, the ${old}, are now called the ${name}.`, { players: [pid] });
  return { ok: true, name };
}

/**
 * Set (or with img = null, remove) a player's species portrait. Only the server's upload endpoint (after checking the
 * picture) and the admin call this online; the hot-seat page passes a small data: URL. Returns { ok, error? }.
 */
export function setSpeciesPortrait(world, pid, img) {
  const S = world.species?.[playerSpecies(pid)];
  if (!S) return { ok: false, error: 'No such species.' };
  if (img === null) delete S.img; else S.img = String(img);
  return { ok: true };
}

/** Once a player has built anything their starting world is theirs for good. */
function settleHome(world, pid) { const pl = world.players[pid]; if (pl && pl.homeSet === false) pl.homeSet = true; }

/** Can this player still pick another starting world? */
export const mayChooseHome = (world, pid) => world.players[pid]?.homeSet === false && !world.players[pid].eliminated;

/** A starting world nobody has touched yet: its seat hasn't settled, no shipyards, jobs, sieges, players' ships or admirals. */
function untouchedHome(world, P) {
  if (!(P.home >= 0) || P.owner !== P.home) return false;
  if (P.yards.length || P.garrison.some((g) => g.owner !== null && g.n > 0) || (world.jobs || []).some((j) => j.planet === P.id)) return false;
  if (world.sieges.some((x) => x.planet === P.id) || world.fleets.some((f) => f.owner === P.owner)) return false;
  if (world.admirals && Object.values(world.admirals).some((A) => A.planet === P.id)) return false;
  return (world.citizens?.[P.id]?.v || 0) === 0;
}

/** The starting worlds a player may move to now (their own included first), as planet ids. */
export function homeChoices(world, pid) {
  const pl = world.players[pid];
  if (!mayChooseHome(world, pid) || !untouchedHome(world, world.planets[pl.home])) return [];
  const free = world.planets.filter((P) => P.id !== pl.home && untouchedHome(world, P) && world.players[P.owner]?.homeSet === false && !world.players[P.owner].bot);
  return [pl.home, ...free.map((P) => P.id)];
}

/**
 * Owner, 7 Dec 2026 ("when a player joins the game they can choose their own planet out of the starting planets"): a
 * player who hasn't built anything yet swaps starting worlds with a seat whose player hasn't either (an open seat, or a
 * named one that hasn't picked yet). Each world keeps its name and map place; the players, their citizens and their
 * species move. planetId = their own world just keeps it. Either way they can't move again. Returns { ok, error? }.
 */
export function chooseHome(world, pid, planetId) {
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (!mayChooseHome(world, pid)) return { ok: false, error: 'You have already settled on your starting world.' };
  const choices = homeChoices(world, pid);
  if (planetId === pl.home) { settleHome(world, pid); return { ok: true }; }
  if (!choices.includes(planetId)) return { ok: false, error: 'You can only move to a starting world nobody has settled on yet.' };
  const A = world.planets[pl.home], B = world.planets[planetId], other = B.owner, Q = world.players[other];
  const CA = world.citizens?.[A.id], CB = world.citizens?.[B.id];
  if (CA && CB) { [world.citizens[A.id], world.citizens[B.id]] = [CB, CA]; } // each player's citizens and domes go with them
  A.owner = other; A.home = other; B.owner = pid; B.home = pid;
  pl.home = B.id; Q.home = A.id;
  pl.homeSet = true;
  log(world, 'join', `${pl.name} chose ${B.name} as their home world.`, { players: [pid], planet: B.id });
  return { ok: true };
}

// ---------------------------------------------------------------- joining late (admin)

/** Most players a galaxy can have: one each of the colours players can pick. */
export const MAX_SEATS = CHOOSABLE_COLORS.length;
/** How far out (× the galaxy's radius) a late player's world may go. */
export const LATE_REACH = 1.4;

/**
 * Why a late player's home world can't go at (x, y), or null if it can. The spacing every ordinary world
 * was generated with (owner, 26 Nov 2026: "put him in the middle of the map… make the circle smaller";
 * home-world spacing, HOME_CLEARANCE, left no room in the middle of any test map): LATE_CLEARANCE from
 * every world, no hyperlane within LATE_LANE_GAP (the addLane rule, so lanes never look as if they run
 * through it), and inside LATE_REACH × the radius.
 */
export const LATE_CLEARANCE = PLANET_SPACING, LATE_LANE_GAP = PLANET_SPACING * 0.35;
export function lateSpotProblem(world, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'Click a spot on the map.';
  if (Math.hypot(x, y) > world.radius * LATE_REACH) return 'That is too far out: pick a spot nearer the galaxy.';
  const near = world.planets.find((p) => Math.hypot(p.x - x, p.y - y) < LATE_CLEARANCE);
  if (near) return `Too close to ${near.name}: worlds need room round them.`;
  const P = { x, y }, lane = world.lanes.find(([a, b]) => pointSegDist(P, world.planets[a], world.planets[b]) < LATE_LANE_GAP);
  if (lane) return `Too close to the hyperlane ${world.planets[lane[0]].name} ↔ ${world.planets[lane[1]].name}.`;
  return null;
}

/**
 * Owner, 26 Nov 2026 ("a friend who wants to join late… create a new planet for him… this planet doesn't
 * have any hyperlanes… then i can use the add hyperlane ability when he is ready"): the admin adds a player
 * to a running game. A new open seat ("Player N": they pick their name and colour on first login) with a
 * new home world at (x, y) and `credits` to start with. The world has NO hyperlanes: nobody can reach it
 * and its ships can't leave (they wait there) until the admin joins it with addLane. It is marked `late`,
 * so it never gets a lane by itself (linkHomesInward). Starts at war with everyone, like any player.
 * Returns { ok, error?, player, planet }.
 */
export function addLatePlayer(world, { x, y, credits } = {}) {
  if (world.winner !== null && world.winner !== undefined) return { ok: false, error: 'The galaxy has already been won.' };
  if (world.players.length >= MAX_SEATS) return { ok: false, error: `A galaxy can have at most ${MAX_SEATS} players.` };
  const c = Math.floor(Number(credits));
  if (!Number.isFinite(c) || c < 0 || c > 100_000_000) return { ok: false, error: 'Starting credits: a whole number from 0 to 100,000,000.' };
  x = Math.round(Number(x) * 10) / 10; y = Math.round(Number(y) * 10) / 10;
  const bad = lateSpotProblem(world, x, y);
  if (bad) return { ok: false, error: bad };
  const pid = world.players.length, planetId = world.planets.length;
  let n = pid + 1;
  while (world.players.some((p) => p.name.toLowerCase() === `player ${n}`)) n++;
  const name = nameGen(mulberry32(world.seed * 31 + 7 + planetId * 977), world.planets.map((p) => p.name))();
  world.planets.push({ id: planetId, name, x, y, size: 1, income: HOME_INCOME, home: pid, owner: pid, yards: [], garrison: [], late: true });
  world.players.push({ id: pid, name: `Player ${n}`, color: NEUTRAL_COLOR, team: '', credits: c, home: planetId, eliminated: false, claimed: false });
  addLateCitizens(world, pid, planetId); // 3.0: their own species on their new world
  addLateResearch(world, pid); // 3.0: research caught up to the game's age (owner)
  moneyOf(world, pid); // the Economy screen counts from their starting credits
  if (world.goods) world.goods[planetId] = { m: ['grain'], w: ['ore', 'copper', 'he3'] }; // 3.0 trade: something to make and want
  // Keep the whole galaxy on the map.
  world.radius = Math.max(world.radius, Math.round((Math.hypot(x, y) + PLANET_SPACING * 0.6) * 10) / 10);
  laneCache.delete(world);
  playerStats(world, pid);
  log(world, 'join', `A new player has joined the galaxy: Player ${n}, at ${name}. No hyperlane reaches it yet.`, { players: [pid], planet: planetId });
  return { ok: true, player: pid, planet: planetId };
}

/**
 * Send credits to another player (owner, Nov 2026), ally or enemy, straight away. Whole credits,
 * at least 1, at most what the sender has. Logged for both of them.
 */
export function giveCredits(world, from, to, amount) {
  const A = world.players[from], B = world.players[to];
  if (!A || !B || from === to) return { ok: false, error: 'No such player.' };
  if (A.eliminated || B.eliminated) return { ok: false, error: 'That player is out of the game.' };
  const n = Math.floor(Number(amount));
  if (!Number.isFinite(n) || n < 1) return { ok: false, error: 'Type how many credits to send.' };
  const lord = lordOf(world, from); // 25 Dec 2026: a vassal can't pay their lord's enemies
  if (lord !== null && hostile(world, lord, to)) return { ok: false, error: `You're ${playerName(world, lord)}'s vassal: you can't send credits to their enemies.` };
  if (n > Math.floor(A.credits)) return { ok: false, error: `You only have ${Math.floor(A.credits).toLocaleString()} credits.` };
  A.credits -= n; B.credits += n;
  noteSpend(world, from, 'giftsOut', n); noteEarn(world, to, 'giftsIn', n);
  log(world, 'gift', `${A.name} sent ${n.toLocaleString()} cr to ${B.name}.`, { players: [from, to], gift: { from, to, amount: n } });
  return { ok: true, amount: n };
}

/** End an alliance: the two players are at war from now on. */
export function breakAlliance(world, pid, other) {
  if (!allied(world, pid, other) || pid === other) return { ok: false, error: 'You aren\'t allied with them.' };
  return dropRelation(world, pid, other, 'war');
}

/**
 * Drop to a less friendly relation, alone (3.0 trade: any lower level, 'war' declares war). Ending an alliance sends
 * each side's ships on the other's worlds home. Returns { ok, error?, level? }.
 */
export function dropRelation(world, pid, other, level) {
  const A = world.players[pid], B = world.players[other];
  if (!A || !B || pid === other) return { ok: false, error: 'No such player.' };
  if (!RELATIONS.includes(level)) return { ok: false, error: 'No such relation.' };
  const freed = level === 'war' && lordOf(world, other) === pid; // a lord may declare war on their vassal, which frees them (owner, 25 Dec 2026)
  const bound = freed ? null : vassalBound(world, pid, other);
  if (bound) return { ok: false, error: bound };
  const now = relationOf(world, pid, other);
  if (rank(level) >= rank(now)) return { ok: false, error: `You're ${RELATION_NAME[now].toLowerCase()} with ${B.name}: you can only drop to a lower level alone. Propose a higher one instead.` };
  if (freed) delete world.vassals[other];
  setRelation(world, pid, other, level);
  const F = followLords(world, [pid, other]); // vassals of either go with them, before anyone looks for a friendly world to go home to
  const sentHome = [...(now === 'ally' ? guestsHome(world, pid, other) : []), ...F.sentHome];
  // Fleets waiting in a siege stay: who fights whom is worked out when the battle starts.
  const tail = sentHome.length ? ` ${sentHome.join('; ')}.` : '';
  const what = freed ? `declared war on their vassal ${B.name}, who is free now and can choose their own diplomacy again.` : level === 'war' ? (now === 'ally' ? `broke the alliance with ${B.name}. They are at war now.` : `declared war on ${B.name}.`)
    : `dropped relations with ${B.name} to ${RELATION_NAME[level]}.`;
  log(world, 'diplomacy', `${A.name} ${what}${F.text}${tail}`, { players: [pid, other, ...F.vassals], diplomacy: { kind: level === 'war' ? 'break' : 'drop', a: pid, b: other, level } });
  checkPlayers(world);
  return { ok: true, level };
}
