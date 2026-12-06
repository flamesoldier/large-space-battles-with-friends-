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

import { analyzeDesign, decodeDesign, encodeDesign, designCost, STANCE_INFO, PLACE_INFO } from '../shared/shipStats.js';
import { BT, isThruster } from '../shared/blocks.js';
import { makeDesign } from '../shared/designs.js';
import { mulberry32, hash32 } from '../shared/rng.js';
import {
  SHIPYARD_INTERVAL_MIN, SHIPS_PER_BUILD, shipyardPrice, crowdingSurcharge, SHIPYARD_SELL_REFUND,
  defensePrice, MAX_DEFENSE_ORDER, BOUNTY_SHARE, STARTING_CREDITS, NEUTRAL_GARRISON_HOURS, NEUTRAL_GARRISON_BASE, SELL_HOURS, SELL_GAP_HOURS, DEFENSE_BUILD_HOURS,
  BOT_INCOME_MULT, planetIncome, HOME_INCOME,
} from '../shared/economy.js';
import { generateGalaxy, linkHomesInward, segmentsCross, pointSegDist, nameGen } from './galaxyGen.js';
import { planRoute, travelSpeed, laneMap, laneSpeed } from './routes.js';
import { makeBattleScenario } from './battleSetup.js';
import { cleanLayout, shapeOf } from './defenceLayout.js';
import { botsDue, runBots } from './bots.js';
import { backfillStats, finalize, noteIncome, noteBuilt, noteCapture, noteBattle, playerStats } from './stats.js';
import { HOUR_MS, MIN_FLEET_SPEED, NEUTRAL_COLOR, PLAYER_COLORS, CHOOSABLE_COLORS, RECOLOR, COLOR_SWAP, COLOR_SWAP2, MIN_PLAYERS, MAX_PLAYERS, BATTLE_MAX_TIME, BATTLE_HOLD_MIN, LOCK_HOURS, SPACE_VS_LANE, PLANET_SPACING, ARRIVE_TOGETHER_MIN } from './rules.js';

export const YARD_MS = SHIPYARD_INTERVAL_MIN * 60 * 1000;
export const HOLD_MS = BATTLE_HOLD_MIN * 60 * 1000;

/**
 * 2.0: all the shipyards on a world build at the same moment, on the world's own clock. The next
 * build moment of world P: the next one of the yards already building there, else a full interval
 * from now (so each world's clock starts when its first shipyard does, which spreads builds out).
 */
export function nextBuildAt(world, P, except = null) {
  let t = Infinity;
  for (const y of P.yards) if (y !== except && y.sellAt == null && y.next > world.clock && y.next < t) t = y.next;
  return t < Infinity ? t : world.clock + YARD_MS;
}
const LOG_KEEP = 400;

// ---------------------------------------------------------------- creation

/**
 * players: [{ name, color?, team?, open? }] (2–10). team: '' for nobody, or any label: players with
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
    auto: true, // 2.0: fleets launch and move by themselves (see "the fleet brain"); 1.0 saves have no flag
    radius: g.radius,
    players: players.map((p, k) => ({
      id: k, name: String(p.name || `Player ${k + 1}`).slice(0, 24), color: p.color || PLAYER_COLORS[k % PLAYER_COLORS.length],
      team: String(p.team || '').slice(0, 12), credits: STARTING_CREDITS, home: g.spawns[k], eliminated: false,
      claimed: !p.open, ...(p.bot ? { bot: true } : {}),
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
    jobs: [],
    log: [],
    stats: { since: clock, p: {}, battles: 0, destroyed: 0, biggest: null, longest: null },
  };
  // Starting teams only decide who begins allied; diplomacy can change it later.
  for (const a of world.players) for (const b of world.players) if (a.id < b.id && a.team && a.team === b.team) world.relations[`${a.id}|${b.id}`] = 'ally';
  addMilitia(world);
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

export function log(world, kind, text, extra = {}) {
  world.log.push({ id: newId(world), t: world.clock, kind, text, ...extra });
  if (world.log.length <= LOG_KEEP) return;
  // Trim the oldest routine entries first: battles and captures are the combat log, keep them longest.
  const combat = (e) => e.battle || e.capture;
  let extraN = world.log.length - LOG_KEEP;
  world.log = world.log.filter((e) => (extraN > 0 && !combat(e) ? (extraN--, false) : true));
  if (world.log.length > LOG_KEEP * 2) world.log.splice(0, world.log.length - LOG_KEEP * 2);
}

/** Same player, or allied right now (see diplomacy below). Militia (null) has no allies. */
export function allied(world, a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (a === b) return true;
  return world.relations?.[a < b ? `${a}|${b}` : `${b}|${a}`] === 'ally';
}

export const playerName = (world, id) => (id === null || id === undefined ? 'Militia' : world.players[id]?.name ?? '?');

/** Credits per hour from every world a player holds. */
/** A player's income multiplier: bots earn BOT_INCOME_MULT times as much (owner, 22 Nov 2026). */
const incomeMult = (world, pid) => (world.players[pid]?.bot ? BOT_INCOME_MULT : 1);
export const incomeOf = (world, pid) => world.planets.reduce((s, p) => s + (p.owner === pid ? p.income : 0), 0) * incomeMult(world, pid);

export function addShips(planet, owner, design, n, goal = undefined) {
  if (n <= 0) return;
  // 2.0: ships waiting at a world keep their fleet's orders (`goal`: a world id, or null = the
  // nearest enemy); ships with no `goal` were built here and take the world's destination.
  const s = planet.garrison.find((g) => g.owner === owner && g.design === design && g.goal === goal);
  if (s) s.n += n; else planet.garrison.push(goal === undefined ? { owner, design, n } : { owner, design, n, goal });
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
export function registerDesign(world, owner, design, fixed = false) {
  const data = encodeDesign(design);
  for (const [id, e] of Object.entries(world.designs))
    if (e.owner === owner && !!e.fixed === fixed && e.data.cells === data.cells && e.data.w === data.w && e.data.stance === data.stance && (e.data.place || 'auto') === (data.place || 'auto') && e.name === data.name) return id;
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
export const yardListValue = (planet) => planet.yards.reduce((s, y) => s + y.list, 0);

/** What a shipyard for this design would cost on this world right now: { list, surcharge, mult, price, existing }. */
export function quoteShipyard(world, planetId, design) {
  const p = world.planets[planetId], existing = yardListValue(p);
  const list = shipyardPrice(design), surcharge = crowdingSurcharge(list, existing), price = list + surcharge;
  return { list, surcharge, mult: list ? price / list : 1, price, existing };
}

/** Buy a shipyard for `design` (a decoded design) on one of your worlds. Returns { ok, error?, yard? }. */
export function buildShipyard(world, pid, planetId, design) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || !pl) return { ok: false, error: 'No such world or player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  if (p.owner !== pid) return { ok: false, error: `You don't hold ${p.name}.` };
  let id;
  try { id = registerDesign(world, pid, design); } catch (e) { return { ok: false, error: e.message }; }
  const q = quoteShipyard(world, planetId, design);
  if (pl.credits + 1e-6 < q.price) return { ok: false, error: `Needs ${Math.round(q.price).toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  pl.credits -= q.price;
  const yard = { id: `y${newId(world)}`, design: id, list: q.list, paid: q.price, built: 0, since: world.clock, next: nextBuildAt(world, p) };
  p.yards.push(yard);
  log(world, 'yard', `${pl.name} built a shipyard for ${world.designs[id].name} at ${p.name} (${q.price.toLocaleString()} cr).`, { planet: p.id, players: [pid] });
  return { ok: true, yard };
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

/**
 * Start selling a shipyard: it stops building at once and, SELL_HOURS later, is removed and
 * SHIPYARD_SELL_REFUND of what was paid comes back (cancelSale stops it).
 */
export function sellShipyard(world, pid, planetId, yardId) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || p.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  const y = p.yards.find((x) => x.id === yardId);
  if (!y) return { ok: false, error: 'No such shipyard.' };
  if (y.sellAt != null) return { ok: false, error: 'That shipyard is already being sold.' };
  const ready = nextSaleAt(world, pid);
  if (ready > world.clock) return { ok: false, error: `You can sell one shipyard every ${SELL_GAP_HOURS} hours. Your next sale can start in ${fmtHours((ready - world.clock) / HOUR_MS)}.` };
  const refund = sellValue(y);
  y.sellAt = world.clock + SELL_MS;
  const job = { id: newId(world), kind: 'sell', planet: p.id, owner: pid, yard: y.id, refund, done: y.sellAt, started: world.clock };
  if (pl.sellReady != null) job.prevReady = pl.sellReady;
  pl.sellReady = world.clock + SELL_GAP_MS;
  world.jobs.push(job);
  log(world, 'yard', `${pl.name} started selling the ${world.designs[y.design].name} shipyard at ${p.name}: +${refund.toLocaleString()} cr in ${fmtHours(SELL_HOURS)}.`, { planet: p.id, players: [pid] });
  return { ok: true, refund, done: y.sellAt, job };
}

/** Stop selling a shipyard: it starts building again (its next ship a full interval from now). */
export function cancelSale(world, pid, planetId, yardId) {
  const p = world.planets[planetId], pl = world.players[pid];
  if (!p || p.owner !== pid) return { ok: false, error: 'You don\'t hold that world.' };
  const y = p.yards.find((x) => x.id === yardId);
  if (!y || y.sellAt == null) return { ok: false, error: 'That shipyard isn\'t being sold.' };
  for (const j of world.jobs) if (j.kind === 'sell' && j.yard === yardId) giveSaleBack(world, j);
  world.jobs = world.jobs.filter((j) => !(j.kind === 'sell' && j.yard === yardId));
  delete y.sellAt;
  y.next = nextBuildAt(world, p, y); // joins the world's build clock again (alone: a full interval)
  log(world, 'yard', `${pl.name} kept the ${world.designs[y.design].name} shipyard at ${p.name} (sale called off).`, { planet: p.id, players: [pid] });
  return { ok: true };
}

/** A job's time is up: pay out the sale, or put the finished defences in the garrison. */
function finishJob(world, job) {
  world.jobs = world.jobs.filter((j) => j !== job);
  const p = world.planets[job.planet], pl = world.players[job.owner];
  if (!p || !pl || p.owner !== job.owner) return null; // the world changed hands: capture() should have removed it
  if (job.kind === 'sell') {
    const k = p.yards.findIndex((y) => y.id === job.yard);
    if (k < 0) return null;
    const [y] = p.yards.splice(k, 1);
    pl.credits += job.refund;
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
  if (!Number.isInteger(count) || count < 1 || count > MAX_DEFENSE_ORDER) return { ok: false, error: `Build between 1 and ${MAX_DEFENSE_ORDER} at a time.` };
  const why = defenseProblem(design);
  if (why) return { ok: false, error: why };
  const each = defensePrice(design), price = each * count;
  if (pl.credits + 1e-6 < price) return { ok: false, error: `Needs ${price.toLocaleString()} credits; you have ${Math.floor(pl.credits).toLocaleString()}.` };
  let id;
  try { id = registerDesign(world, pid, design, true); } catch (e) { return { ok: false, error: e.message }; }
  pl.credits -= price;
  const done = world.clock + DEFENSE_BUILD_MS;
  world.jobs.push({ id: newId(world), kind: 'defence', planet: p.id, owner: pid, design: id, count, price, done });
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
  for (const p of world.planets) {
    if (p.owner === null) continue;
    const earned = (p.income * incomeMult(world, p.owner) * dt) / HOUR_MS;
    world.players[p.owner].credits += earned;
    noteIncome(world, p.owner, earned);
    for (const y of p.yards) {
      if (y.next > t || y.sellAt != null) continue; // a shipyard being sold has stopped building
      const k = (Math.floor((t - y.next) / YARD_MS) + 1) * SHIPS_PER_BUILD;
      addShips(p, p.owner, y.design, k);
      y.next += (k / SHIPS_PER_BUILD) * YARD_MS; y.built += k;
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
      if (y.sellAt != null || y.next > t) continue;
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
  // Bot players take a turn every BOT_EVERY_MIN (bots.js), after anything else due at that moment.
  const bt = botsDue(world);
  if (bt <= t && (!ev || bt < ev.at)) ev = { kind: 'bots', at: bt };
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
  world.jobs ??= []; // Nov 2026: selling shipyards and building defences take time
  // Nov 2026: every home world gets a hyperlane inward (some only had lanes along the rim).
  const newLanes = linkHomesInward(world.planets, world.lanes);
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
    try { const dd = decodeDesign(d.data); d.cost = d.fixed ? defensePrice(dd) : designCost(dd); d.worth = designCost(dd); } catch { /* keep the stored price */ }
    d.worth ??= d.cost;
  }
  // Nov 2026: stats for the end-of-game screens. Games from before rebuild theirs from the log.
  if (!world.stats) backfillStats(world);
  for (const pl of world.players) playerStats(world, pl.id);
  // 16 Nov 2026: victory became "one alliance holds every world"; a game already there ends on load.
  if (world.winner === null) checkPlayers(world);
  if (world.winner && !world.final) finalize(world);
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
    if (L && L.to === P.id && hostile(world, f.owner, who) && !allied(world, f.owner, P.owner) && countShips(f.ships)) return true;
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
export function nextHop(world, from, who, goal = null, ships = null) {
  const planets = world.planets, adj = lanesOf(world), n = planets.length;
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
  const isTarget = (id) => (goal !== null ? id === goal : !allied(world, planets[id].owner, who) || underThreat(world, planets[id], who));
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
    if (u !== from && goal === null && !allied(world, planets[u].owner, who)) continue;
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
  if (found < 0 && goal !== null) return nextHop(world, from, who, null, ships);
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
    && f.from === to && f.legs[0].to === from && f.legs[0].lane && hostile(world, f.owner, who) && !f.retreat && f.turned == null);
  if (!rivals.length) return false;
  if (rivals.some((f) => f.first === world.clock)) return false; // they hold the world where a battle just ended: they go first
  const mine = world.clock + Math.round(hours * HOUR_MS);
  if (rivals.some((f) => f.next <= mine)) return false; // they get there first (ties: whoever left first keeps going)
  // We'd arrive first, so they turn back, but only if nothing else pins `from` (else we stay too,
  // and so do they).
  if (pinned(world, world.planets[from], who, rivals)) return false;
  const T = world.planets[to];
  for (const f of rivals) { dropFleet(world, f); for (const [dd, k] of Object.entries(f.ships)) addShips(T, f.owner, dd, k); }
  return true;
}

/** Put a fleet (new or existing) on one lane leg from P to hop. */
function setOff(world, f, who, P, hop, ships, goal) {
  const plan = lanePlan(world, P.id, hop, ships);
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
    if (f.wait != null || f.retreat || f.legs.length !== f.leg + 1) continue;
    const L = f.legs[f.leg];
    if (L.to !== X.id || f.next <= s.startsAt) continue;
    const flown = Math.max(0, world.clock - (L.at - L.hours * HOUR_MS));
    const at = world.clock + Math.round(flown);
    // A leg from X back to where it came from, timed so the fleet is exactly where it is now.
    Object.assign(f, { from: X.id, to: L.from, legs: [{ from: X.id, to: L.from, lane: L.lane, hours: L.hours, at }], leg: 0, next: at, arrive: at, depart: world.clock, turned: X.id });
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
  const g = goal === P.id ? null : goal;
  const next = nextHop(world, P.id, who, g, ships);
  if (!next) return g === null && nextHop(world, P.id, who, null) ? 'siege' : 'nothing';
  if (lateForSiege(world, P, next.hop, ships)) return 'siege';
  if (pinned(world, P, who)) return 'pinned';
  return null;
}

/** Can ships of `who` leave P for `hop` now (not late for a siege there; not pinned, or the tie-break lets them)? */
function mayLeave(world, who, P, hop, ships) {
  if (lateForSiege(world, P, hop, ships)) return false;
  if (!pinned(world, P, who)) return true;
  return settleSwap(world, who, P.id, hop, lanePlan(world, P.id, hop, ships).hours);
}

/** A fleet reached a friendly world: carry on (deciding again where to), or stay if it's pinned. */
function moveOn(world, f, P) {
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
    const n = dispatchRound(world, first);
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

export const countShips = (ships) => Object.values(ships).reduce((s, n) => s + n, 0);
// A design's worth is its full block price, for defences too (owner, Nov 2026: a defence bought
// for 2,000 cr that fights like 10,000 cr of ships is worth 10,000). `cost` stays what it costs to
// buy (a defence's 1/5 price). Worth is what battle values, losses, world strength and bounties use.
export const worthOf = (world, id) => world.designs[id].worth ?? world.designs[id].cost;
export const fleetValue = (world, ships) => Object.entries(ships).reduce((s, [d, n]) => s + worthOf(world, d) * n, 0);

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
export const hostile = (world, a, b) => a !== b && !allied(world, a, b);

export const siegeAt = (world, planetId) => world.sieges.filter((s) => s.planet === planetId);
const siegeFleets = (world, s) => s.fleets.map((id) => world.fleets.find((f) => f.id === id)).filter(Boolean);

/** Is anyone at P (garrison or siege fleets) at war with `who`? */
function enemyHere(world, P, who) {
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
  const party = (o) => { if (!by.has(o)) by.set(o, { owner: o, fleets: [], stacks: [], ships: 0, enemy: false }); return by.get(o); };
  for (const g of P.garrison) if (g.n > 0) { const q = party(g.owner); q.stacks.push(g); q.ships += g.n; }
  for (const f of siegeFleets(world, s)) { const n = countShips(f.ships); if (!n) continue; const q = party(f.owner); q.fleets.push(f); q.ships += n; }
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

/**
 * What an event will do (doesn't change the world):
 *  fleet:  { kind: 'join' | 'pass' | 'hold' | 'siege' }   join a garrison / fly on / join a siege / start one
 *  siege:  { kind: 'release' }   nobody there is at war with anyone: everyone re-arrives
 *          { kind: 'capture', winner }   nobody defending, and the attackers are all allies: the winner takes it
 *          { kind: 'battle', battle }  a Battle scenario: one side per player who has an enemy there
 */
export function planEvent(world, ev) {
  if (ev.kind === 'job') return { kind: 'job' };
  if (ev.kind === 'build') return { kind: 'build' };
  if (ev.kind === 'bots') return { kind: 'bots' };
  if (ev.kind === 'unlock') return { kind: 'unlock' };
  if (ev.kind === 'fleet') {
    const f = ev.fleet, L = f.legs[f.leg], final = f.leg >= f.legs.length - 1, P = world.planets[L.to];
    if (allied(world, f.owner, P.owner)) return { kind: final ? 'join' : 'pass' };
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
    const cands = parties.filter((q) => q.fleets.length && !allied(world, q.owner, P.owner)).map((q) => q.owner);
    const winner = pickWinner(world, s, cands, (o) => parties.find((q) => q.owner === o).ships);
    return winner === null ? { kind: 'release' } : { kind: 'capture', winner };
  }
  // One battle side (team) per fighting player. Side 0/1 is only for the log's summary: the
  // owner's side (owner, its allies, militia) is 1, everyone else 0.
  const defends = (o) => (P.owner === null ? o === null : o === P.owner || allied(world, o, P.owner));
  const groups = [];
  fighters.forEach((q, team) => {
    const side = defends(q.owner) ? 1 : 0;
    const color = q.owner === null ? NEUTRAL_COLOR : world.players[q.owner]?.color || null;
    for (const g of q.stacks) groups.push({ team, side, owner: q.owner, design: g.design, n: g.n, garrison: true, color, ...(world.designs[g.design]?.fixed ? { fixed: true } : {}), ...(g.goal !== undefined ? { goal: g.goal } : {}) });
    for (const f of q.fleets) for (const [design, n] of Object.entries(f.ships)) if (n > 0) groups.push({ team, side, owner: q.owner, design, n, fleet: f.id, color });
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
  // The log's "N-way battle" still counts groups of mutual allies, not players.
  const sides = [];
  for (let t = 0; t < fighters.length; t++) {
    const m = sides.find((g) => g.every((u) => allied(world, owners[u], owners[t])));
    if (m) m.push(t); else sides.push([t]);
  }
  const battle = makeBattleScenario(groups, (id) => designOf(world, id), (world.seed * 1000003 + s.id * 131) >>> 0,
    { teams: fighters.length, campOf, camps: nCamps, guestCamps, layout: layoutAt(world, P.id),
      // which camps are at war, so a battle of 3+ camps can line them up (see battleSetup.js)
      campHostile: owners.flatMap((a, i) => owners.map((b, j) => (i < j && hostile(world, a, b) ? [campOf[i], campOf[j]] : null)).filter(Boolean)) });
  const attackers = owners.filter((o) => !defends(o));
  Object.assign(battle, {
    maxTime: BATTLE_MAX_TIME, planet: P.id, attacker: s.leader, defender: P.owner, attackers, owners, camps: Math.max(2, sides.length),
    // hostile pairs as a list of [a, b] team indexes (plain data, so it can go to a worker)
    hostile: owners.flatMap((a, i) => owners.map((b, j) => (i < j && hostile(world, a, b) ? [i, j] : null)).filter(Boolean)),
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
  else if (ev.kind === 'unlock') { dropExpiredLocks(world); entry = null; }
  else if (ev.kind === 'fleet') entry = fleetArrives(world, ev.fleet, plan);
  else entry = siegeEnds(world, ev.siege, plan, result);
  // 2.0 (owner): after a battle, whoever holds that world moves first (a successful defender gets
  // to strike back before the attacker's waiting fleets go again).
  if (world.auto) dispatchAll(world, ev.kind === 'siege' ? ev.siege.planet : null);
  checkPlayers(world);
  return entry;
}

function lastLog(world) { return world.log[world.log.length - 1]; }

function fleetArrives(world, f, plan) {
  const L = f.legs[f.leg], P = world.planets[L.to], me = playerName(world, f.owner);
  if (plan.kind === 'pass') { f.leg++; f.next = f.legs[f.leg].at; return null; }
  if (plan.kind === 'join' && world.auto) { moveOn(world, f, P); return null; }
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
  if (!n) return null;
  const back = retreatTarget(world, f, P);
  const pv = back === null ? null : world.auto ? retreatPlan(world, f.owner, P.id, back, f.ships) : previewFleet(world, P.id, back, f.ships, { owner: f.owner, lanes: true, avoid: true });
  if (pv?.ok) { const r = launch(world, f.owner, P.id, back, f.ships, pv, true); if (world.auto) r.goal = f.goal ?? null; return { owner: f.owner, n, lost: false }; }
  return { owner: f.owner, n, lost: true };
}

/**
 * Owner, 25 Nov 2026 (a player spamming cheap fleets made battle reports a list of every fleet and
 * where it fell back to): one short phrase per player, no destinations. "12 of Cy's ships fell back;
 * 3 of Di's ships had nowhere to go and were lost".
 */
function fallBackText(world, outs) {
  const by = new Map();
  for (const o of outs) {
    const k = `${o.owner}|${o.lost}`;
    if (!by.has(k)) by.set(k, { owner: o.owner, lost: o.lost, n: 0 });
    by.get(k).n += o.n;
  }
  return [...by.values()].map((g) => `${g.n.toLocaleString()} of ${playerName(world, g.owner)}'s ships ${g.lost ? (g.n === 1 ? 'had nowhere to go and was lost' : 'had nowhere to go and were lost') : 'fell back'}`).join('; ');
}

const listNames = (world, ids) => {
  const n = ids.map((id) => playerName(world, id));
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

function siegeEnds(world, s, plan, result) {
  const P = world.planets[s.planet];
  const parties = siegeParties(world, s), all = siegeFleets(world, s);
  world.sieges.splice(world.sieges.indexOf(s), 1);
  if (plan.kind === 'release') { for (const f of all) release(world, f); return null; }
  if (plan.kind === 'capture') {
    const d = togetherDraw(world, s, parties.filter((q) => q.fleets.length && !allied(world, q.owner, P.owner)).map((q) => q.owner));
    const entry = capture(world, P, plan.winner, {}, null);
    if (d && d.winner === plan.winner) entry.text += drawText(world, d);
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
    if (!g.killedBy) continue;
    kills ??= new Map();
    const cost = worthOf(world, g.design), victim = per[g.team].id;
    g.killedBy.forEach((n, t) => {
      if (!(n > 0) || !per[t]) return;
      const m = kills.get(per[t].id) || new Map();
      m.set(victim, (m.get(victim) || 0) + n * cost); kills.set(per[t].id, m);
      shipKills.set(per[t].id, (shipKills.get(per[t].id) || 0) + n);
    });
    if (g.unclaimed) unclaimed.set(victim, (unclaimed.get(victim) || 0) + g.unclaimed * cost);
  }
  for (const g of result.groups) {
    const cost = worthOf(world, g.design), q = per[g.team];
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
  // Who holds the field: armed survivors of a side that didn't rout.
  const holds = (q) => q.survived > 0 && !q.routed;
  const defends = (o) => (P.owner === null ? o === null : o === P.owner || allied(world, o, P.owner));
  // Owner, 28 Nov 2026 (Fenudis II: Cupcake's side routed, but his ally Tiffinator, there to fight Rowans saviour
  // and not at war with flamesoldier, still held the field, so Cupcake kept the world from flamesoldier's 442
  // ships): a defender only holds the world against attackers it is at war with. The owner keeps it if no
  // attacker holds the field, or if a defender still holding is at war with one still holding (e.g. time limit).
  const holdDef = per.filter((q) => holds(q) && defends(q.id)), holdAtk = per.filter((q) => holds(q) && !defends(q.id));
  const kept = holdDef.length > 0 && (!holdAtk.length || holdDef.some((d) => holdAtk.some((a) => !allied(world, d.id, a.id))));
  const cands = kept ? [] : holdAtk.map((q) => q.id);
  const winner = pickWinner(world, s, cands, (o) => per.find((q) => q.id === o).survived);
  const won = winner !== null;
  const attackers = per.filter((q) => !defends(q.id)).map((q) => q.id);
  const defenders = per.filter((q) => defends(q.id) && q.id !== null).map((q) => q.id);
  const passing = B.passing;
  // Defences that survived the battle but are razed when the world falls still count as lost for
  // the bounty (they're destroyed all the same).
  const razed = new Map();
  if (won) for (const st of P.garrison) if (st.n > 0 && world.designs[st.design]?.fixed && !allied(world, st.owner, winner))
    razed.set(st.owner, (razed.get(st.owner) || 0) + st.n * worthOf(world, st.design));
  const bounty = kills ? payKillBounties(world, per, kills, razed, unclaimed, winner) : payBounties(world, per, razed);
  // What each player destroyed: credits (`destroyed`) and ships (`kills`, a ship several players hit shared by damage).
  if (kills) for (const q of per) {
    q.destroyed = Math.round([...(kills.get(q.id)?.values() || [])].reduce((a, v) => a + v, 0));
    q.kills = Math.round((shipKills.get(q.id) || 0) * 10) / 10;
  }
  const battle = {
    id: `b${newId(world)}`, attacker: won ? winner : s.leader, leader: s.leader, attackers, defender: P.owner, defenders, won,
    winner, passing, captured: won, seconds: result.seconds, ships, survived, value, lost, target: P.id, players: per,
    camps: B.camps || 2, bounty,
  };
  noteBattle(world, battle, P.name, world.clock);
  const who = [...new Set(per.map((q) => q.id).filter((x) => x !== null))];
  const ownerTxt = P.owner === null ? ' (militia)' : ` (${playerName(world, P.owner)})`;
  // "N-way" counts groups of allies that fought each other, not players.
  const way = (B.camps || 2) > 2 ? ` in a ${B.camps}-way battle` : '';
  const sitOut = parties.filter((q) => !q.enemy && q.owner !== null).map((q) => q.owner);
  const sat = sitOut.length ? ` ${listNames(world, sitOut)} sat it out.` : '';
  const tails = [];
  let entry;
  if (won) {
    entry = capture(world, P, winner, {}, { battle });
    const foes = per.map((q) => q.id).filter((o) => o !== B.defender && hostile(world, o, winner));
    const vs = foes.length && per.length > 2 ? `, also fighting ${listNames(world, foes)}` : '';
    entry.text = `${playerName(world, winner)} won the battle for ${P.name}${ownerTxt}${way}${vs}. ${entry.text.split('. ').slice(1).join('. ')}`.replace(/\s+$/, '');
    const d = togetherDraw(world, s, cands);
    if (d) entry.text += drawText(world, d);
  }
  // Fleets: the winner's side (or, if the owner held, the owner's side) garrisons or flies on;
  // everyone who fought against them falls back. Fleets that sat it out arrive again.
  for (const f of all) {
    if (!fought.has(f.id)) { release(world, f); continue; }
    const friend = won ? allied(world, f.owner, winner) : defends(f.owner);
    if (friend && countShips(f.ships)) release(world, f);
    else if (friend) dropFleet(world, f);
    else {
      if (!won && world.auto) addLock(world, f, P);
      const t = fallBack(world, f, P); if (t) tails.push(t);
    }
  }
  const back = tails.length ? ` ${fallBackText(world, tails)}.` : '';
  if (won) {
    entry.text += back;
    entry.text += sat;
  } else {
    const tail = back || ' None of the attackers survived.';
    const by = listNames(world, attackers);
    log(world, 'battle', `${by} attacked ${P.name}${ownerTxt}${way} and ${attackers.length > 1 ? 'were' : 'was'} beaten off.${tail}${sat}`, { planet: P.id, players: who, battle });
    entry = lastLog(world);
  }
  const paid = Object.entries(bounty).filter(([, c]) => c > 0);
  if (paid.length) entry.text += ` Bounty (${Math.round(BOUNTY_SHARE * 100)}% of ${kills ? 'what each destroyed' : 'enemy losses'}): ${paid.map(([id, c]) => `${playerName(world, +id)} +${c.toLocaleString()} cr`).join(', ')}.`;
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
      const c = Math.floor(total > 0 ? (pot * (sent.get(o) || 0)) / total : pot / g.length);
      out[o] = c; if (c > 0) world.players[o].credits += c;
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
  for (const o of fought) for (const [v, cr] of kills.get(o) || []) if (hostile(world, o, v)) owed.set(o, owed.get(o) + cr);
  const shareOut = (victim, cr, prefer) => {
    let cands = fought.filter((o) => hostile(world, o, victim));
    if (prefer) { const p = cands.filter(prefer); if (p.length) cands = p; }
    if (!cands.length || !(cr > 0)) return;
    const on = (o) => kills.get(o)?.get(victim) || 0, any = (o) => [...(kills.get(o)?.values() || [])].reduce((a, v) => a + v, 0);
    const w = cands.some((o) => on(o) > 0) ? on : cands.some((o) => any(o) > 0) ? any : () => 1;
    const tot = cands.reduce((a, o) => a + w(o), 0);
    for (const o of cands) owed.set(o, owed.get(o) + (cr * w(o)) / tot);
  };
  for (const [v, cr] of unclaimed) shareOut(v, cr, null);
  for (const [v, cr] of razed) shareOut(v, cr, winner === null ? null : (o) => allied(world, o, winner));
  for (const o of fought) {
    const c = Math.floor(owed.get(o) * BOUNTY_SHARE);
    out[o] = c; if (c > 0) world.players[o].credits += c;
  }
  return out;
}

/** Take a world: every shipyard on it is destroyed, the income moves, the ships garrison it. */
function capture(world, P, owner, ships, battleInfo) {
  const old = P.owner, yards = P.yards.length;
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
  P.owner = owner;
  noteCapture(world, owner);
  // Defences can't leave: any not on the new owner's side are destroyed with the world.
  let razed = 0;
  P.garrison = P.garrison.filter((s) => {
    if (s.n <= 0 || !world.designs[s.design]?.fixed || allied(world, s.owner, owner)) return true;
    razed += s.n; return false;
  });
  // Anyone still here who isn't on the new owner's side leaves for home: defenders that were routed
  // (a few ships still armed when their side broke) flee, and players who sat the battle out
  // (allied with both sides) go unharmed. Militia that survive a rout scatter and are gone.
  const others = [...new Set(P.garrison.filter((s) => s.n > 0 && !allied(world, s.owner, owner) && s.owner !== null).map((s) => s.owner))];
  P.garrison = P.garrison.filter((s) => s.n > 0 && (allied(world, s.owner, owner) || others.includes(s.owner)));
  const fled = others.map((o) => sendHome(world, P, o)).filter(Boolean);
  for (const [d, n] of Object.entries(ships)) addShips(P, owner, d, n);
  const me = playerName(world, owner);
  const from = old === null ? '' : ` from ${playerName(world, old)}`;
  const how = battleInfo ? 'won the battle for' : 'took';
  const ruin = (yards ? ` ${yards} shipyard${yards > 1 ? 's' : ''} destroyed.` : '') + (razed ? ` ${razed} defence${razed > 1 ? 's' : ''} destroyed.` : '') + (unbuilt ? ` ${unbuilt} unfinished defence${unbuilt > 1 ? 's' : ''} lost.` : '');
  const tail = fled.length ? ` ${fled.join('; ')}.` : '';
  log(world, battleInfo ? 'battle' : 'capture', `${me} ${how} ${P.name}${from}.${ruin} +${P.income.toLocaleString()} cr/h.${tail}`, { planet: P.id, players: old === null ? [owner] : [owner, old], capture: { by: owner, from: old, yards }, ...(battleInfo || {}) });
  return world.log[world.log.length - 1];
}

/**
 * Send all of a player's ships at a world home (to the nearest world still friendly to them).
 * Ships that can't fly, or with nowhere to go, are lost. Returns a sentence for the log, or ''.
 */
function sendHome(world, P, guest) {
  const ships = shipsAt(P, guest);
  if (!countShips(ships)) return '';
  P.garrison = P.garrison.filter((s) => s.owner !== guest);
  const back = retreatTarget(world, { from: -1, owner: guest }, P);
  const mobile = Object.fromEntries(Object.entries(ships).filter(([d]) => world.designs[d].speed >= MIN_FLEET_SPEED));
  const pv = back === null || !countShips(mobile) ? null : world.auto ? retreatPlan(world, guest, P.id, back, mobile) : previewFleet(world, P.id, back, mobile, { owner: guest, lanes: true, avoid: true });
  if (pv?.ok) launch(world, guest, P.id, back, mobile, pv, true);
  const n = countShips(ships), one = n === 1;
  return `${n} of ${world.players[guest].name}'s ships ${pv?.ok ? (one ? 'leaves' : 'leave') : one ? 'is stranded and lost at' : 'are stranded and lost at'} ${P.name}`;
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
    if (!alive) { pl.eliminated = true; log(world, 'out', `${pl.name} has been knocked out of the game.`, { players: [pl.id] }); }
  }
  if (world.winner !== null) return;
  // Victory (owner, 16 Nov 2026): one alliance holds every world in the galaxy. The players who hold
  // worlds must all be allied with each other; any other player still in who is allied with all of
  // them shares the win. Enemies left with only fleets or guest ships don't stop it.
  if (!world.planets.length || world.planets.some((p) => p.owner === null || p.owner === undefined)) return;
  const holders = [...new Set(world.planets.map((p) => p.owner))];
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
// Every pair of players is either allied or enemies, and it can change at any time. Starting
// teams only set who begins allied. An alliance needs both sides: one proposes, the other accepts.
// Either side can end it alone. When an alliance ends, each side's ships stationed on the other's
// worlds are sent home. Fleets waiting in a siege stay: sides are decided when the battle starts.

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function setAllied(world, a, b, on) {
  const k = pairKey(a, b);
  if (on) world.relations[k] = 'ally'; else delete world.relations[k];
  world.proposals = world.proposals.filter((p) => !((p.from === a && p.to === b) || (p.from === b && p.to === a)));
}

/** Alliance proposals waiting for player pid to answer. */
export const proposalsFor = (world, pid) => world.proposals.filter((p) => p.to === pid);
export const hasProposed = (world, from, to) => world.proposals.some((p) => p.from === from && p.to === to);

/** Propose an alliance (or accept one, if they already proposed). Returns { ok, error?, allied? }. */
export function proposeAlliance(world, from, to) {
  const A = world.players[from], B = world.players[to];
  if (!A || !B || from === to) return { ok: false, error: 'No such player.' };
  if (A.eliminated || B.eliminated) return { ok: false, error: 'That player is out of the game.' };
  if (allied(world, from, to)) return { ok: false, error: `You're already allied with ${B.name}.` };
  if (hasProposed(world, to, from)) return acceptAlliance(world, from, to);
  if (hasProposed(world, from, to)) return { ok: false, error: `You've already proposed an alliance to ${B.name}.` };
  world.proposals.push({ from, to, t: world.clock });
  log(world, 'diplomacy', `${A.name} proposed an alliance to ${B.name}.`, { players: [from, to], diplomacy: { kind: 'propose', from, to } });
  return { ok: true, allied: false };
}

/** Player `pid` accepts `from`'s proposal. */
export function acceptAlliance(world, pid, from) {
  if (!hasProposed(world, from, pid)) return { ok: false, error: 'There is no proposal to accept.' };
  setAllied(world, pid, from, true);
  log(world, 'diplomacy', `${world.players[pid].name} and ${world.players[from].name} are now allies.`, { players: [pid, from], diplomacy: { kind: 'ally', a: pid, b: from } });
  checkPlayers(world);
  return { ok: true, allied: true };
}

/** Turn down (or withdraw) a proposal between two players. */
export function declineAlliance(world, pid, other) {
  const had = world.proposals.length;
  world.proposals = world.proposals.filter((p) => !((p.from === other && p.to === pid) || (p.from === pid && p.to === other)));
  if (world.proposals.length === had) return { ok: false, error: 'There is no proposal.' };
  log(world, 'diplomacy', `${world.players[pid].name} and ${world.players[other].name} won't be allies for now.`, { players: [pid, other], diplomacy: { kind: 'decline', a: pid, b: other } });
  return { ok: true };
}

// ---------------------------------------------------------------- choosing a name (online)

/** Has this seat's player chosen their name yet? (Older saves have no flag: they have.) */
export const isOpenSeat = (world, pid) => world.players[pid]?.claimed === false;

/** Colours a player could pick now: the choosable ones nobody else is using. */
export const freeColors = (world, pid) => CHOOSABLE_COLORS.filter((c) => !world.players.some((p) => p.id !== pid && p.color.toLowerCase() === c));

/**
 * A player taking an open seat picks their name and colour, once. Names: 1–24 characters,
 * different from everyone else's. Returns { ok, error? }.
 */
export function claimPlayer(world, pid, name, color) {
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (pl.claimed !== false) return { ok: false, error: 'You already have a name.' };
  name = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Pick a name.' };
  if (name.length > 24) return { ok: false, error: 'Names can be at most 24 characters.' };
  if (world.players.some((p) => p.id !== pid && p.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `Someone is already called ${name}.` };
  if (/^(militia|player \d+|bot \d+)$/i.test(name)) return { ok: false, error: 'Pick a name of your own.' };
  color = String(color ?? '').toLowerCase();
  if (!freeColors(world, pid).includes(color)) return { ok: false, error: 'Pick one of the colours shown.' };
  const old = pl.name;
  pl.name = name; pl.color = color; pl.claimed = true;
  log(world, 'join', `${old} is now ${name}.`, { players: [pid] });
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
  pl.bot = true;
  world.botNext = Math.min(world.botNext ?? world.clock, world.clock);
  log(world, 'join', old === pl.name ? `${pl.name} is now played by a bot.` : `${old} is now ${pl.name}, played by a bot.`, { players: [pid] });
  return { ok: true };
}

// ---------------------------------------------------------------- joining late (admin)

/** Most players a galaxy can have: one each of the colours players can pick (late joiners need a free one). */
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
  const color = CHOOSABLE_COLORS.find((col) => !world.players.some((p) => p.color.toLowerCase() === col));
  if (!color) return { ok: false, error: 'Every player colour is taken.' };
  const pid = world.players.length, planetId = world.planets.length;
  let n = pid + 1;
  while (world.players.some((p) => p.name.toLowerCase() === `player ${n}`)) n++;
  const name = nameGen(mulberry32(world.seed * 31 + 7 + planetId * 977), world.planets.map((p) => p.name))();
  world.planets.push({ id: planetId, name, x, y, size: 1, income: HOME_INCOME, home: pid, owner: pid, yards: [], garrison: [], late: true });
  world.players.push({ id: pid, name: `Player ${n}`, color, team: '', credits: c, home: planetId, eliminated: false, claimed: false });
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
  if (n > Math.floor(A.credits)) return { ok: false, error: `You only have ${Math.floor(A.credits).toLocaleString()} credits.` };
  A.credits -= n; B.credits += n;
  log(world, 'gift', `${A.name} sent ${n.toLocaleString()} cr to ${B.name}.`, { players: [from, to], gift: { from, to, amount: n } });
  return { ok: true, amount: n };
}

/** End an alliance: the two players are enemies from now on. */
export function breakAlliance(world, pid, other) {
  if (!allied(world, pid, other) || pid === other) return { ok: false, error: 'You aren\'t allied with them.' };
  setAllied(world, pid, other, false);
  const sentHome = [];
  // Guests on the other side's worlds go home (to the nearest world still friendly to them).
  for (const P of world.planets) {
    for (const [guest, host] of [[pid, other], [other, pid]]) {
      if (P.owner !== host || allied(world, P.owner, guest)) continue;
      const msg = sendHome(world, P, guest);
      if (msg) sentHome.push(msg);
    }
  }
  // Fleets waiting in a siege stay: who fights whom is worked out when the battle starts.
  const tail = sentHome.length ? ` ${sentHome.join('; ')}.` : '';
  log(world, 'diplomacy', `${world.players[pid].name} broke the alliance with ${world.players[other].name}. They are enemies now.${tail}`, { players: [pid, other], diplomacy: { kind: 'break', a: pid, b: other } });
  checkPlayers(world);
  return { ok: true };
}
