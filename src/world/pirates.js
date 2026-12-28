// Version 3.0: piracy (owner, 7 Dec 2026: "Pirate ships can be hired from any ship design (not defence or merchant or
// admiral) in the game and cost exactly the ship cost… You can have as many pirate fleets as you want and they are not
// tied to any planet… Pirate fleets are anonymous… they don't travel they simply appear in the battle and disappear
// after").
//
// A pirate fleet is a bag of hired ships with an order:
//   - intercept the merchants of a world (another player's): every time that world's merchants set off with pirates
//     waiting, the departure is a battle (merchants against every pirate fleet waiting there, each its own side, all at
//     war: a free-for-all). Pirates who destroy or rout the merchants take the whole trip's pay (nobody is paid its
//     tolls) and a free cloning vat for every vat unit aboard; the route's citizens are never made. Merchants who
//     hold out sail on with what's left of their cargo holds and vats. A pirate fleet keeps intercepting until recalled
//     or beaten (beaten: its survivors go back to its owner's pirate screen, with no orders).
//   - join an upcoming battle (a siege still in its hold) on a chosen player's side (players only: the militia's side was
//     allowed for an hour on 20 Dec 2026 and taken out again; orders left from then are dropped by tidyPirates): they start with that player's
//     fleet, fight with that player's diplomacy as their own side, earn nothing for what they destroy, and survivors
//     go back to the pirate screen afterwards.
// Whoever destroys pirate ships always gets the top bounty (BOUNTY_MAX) for them.
//
// Anonymous on screen only (owner chose this, 7 Dec 2026): battle records, the log and replays say "Pirates" (owner id
// PIRATE = -1) and never who hired them; `world.pirates` (sent to every browser like the rest of the world) does know.
//
// Data (only in trade galaxies; made on the first hire):
//   world.pirates = { fleets: [{ id, owner, name, ships: { designId: n }, target, since, stats: { battles, loot, vats, lost }, last }] }
//   target: null | { kind: 'merchant', planet } | { kind: 'battle', siege, side }
//   last: { t, text } (the last thing that happened to it, for its owner's screen)
//   beaten: { planet, owner } the merchants that beat it last, until its next order (23 Dec 2026: with "go back" ticked on
//         its Auto replenish it is sent after them again once it's at full strength: sendPiratesBack; missing = none)
//   rest: game time it may fight again (20 Dec 2026: PIRATE_REST_MS after every battle it fights; missing = ready)
//   player.freeVats: cloning vats its next vat purchases get free
//   player.vatLoot: vat units robbed that haven't made a free vat yet (one free vat per VATS_PER_FREE_VAT, 9 Dec 2026)

import { BOUNTY_MAX, MERCHANT_SHIPS, VATS_PER_FREE_VAT, PIRATE_REST_MIN } from '../shared/economy.js';
import { tradeOn, quoteTrip, fleetOf, merchantsLeave } from './trade.js';
import { log, hostile, allied, playerName, worthOf, siegeParties, countShips, designOf, newBattleId } from './world.js';
import { makeBattleScenario } from './battleSetup.js';
import { BATTLE_MAX_TIME, BATTLE_LOAD_MAX } from './rules.js';
import { needTech } from './research.js';
import { noteEarn, noteSpend, noteCount, noteBounty } from './stats.js';
import { yardN } from './yards.js';
import { lordOf } from './vassals.js';
import { autoPirateGrew, autoPirateGone, autoPirateRule } from './autoBuild.js';

export const PIRATE = -1; // the owner battle records show for pirate ships
// Pirate sides' colours in replays (bone white and greys: none of them is a player colour).
export const PIRATE_COLORS = ['#ece4cf', '#b8b0a0', '#8f897d', '#d9c9a3', '#a8a8a8', '#7d776c'];
export const PIRATE_COLOR = PIRATE_COLORS[0];
export const MAX_PIRATE_HIRE = 1000000; // (25 Dec 2026; was 1,000)

export const PIRATE_REST_MS = PIRATE_REST_MIN * 60 * 1000;
/** Is this pirate fleet resting at time t (it fought a battle less than PIRATE_REST_MS before)? F.rest: when it's ready again. */
export const restingAt = (F, t) => F.rest > t;

export const piratesOn = (world) => tradeOn(world);
export const pirateFleets = (world) => world.pirates?.fleets || [];
export const pirateFleetsOf = (world, pid) => pirateFleets(world).filter((F) => F.owner === pid);
const ensure = (world) => (world.pirates ||= { fleets: [] });
const findOwn = (world, pid, id) => pirateFleets(world).find((F) => F.id === id && F.owner === pid) || null;

/** Why a world design can't be hired as pirates, or null. Any player's ship design in play: not defences, merchants or admirals' ships. */
export function hireProblem(world, designId) {
  const D = world.designs[designId];
  if (!D) return 'No such design.';
  if (D.fixed) return 'Defences can\'t be hired as pirates.';
  if (D.merchant) return 'Merchant ships can\'t be hired as pirates.';
  if (D.flagship) return 'Admirals\' ships can\'t be hired as pirates.';
  return null;
}

/** The designs anyone can hire (every ship design in play), cheapest first. */
export function hireableDesigns(world) {
  return Object.keys(world.designs).filter((id) => !hireProblem(world, id)).sort((a, b) => worthOf(world, a) - worthOf(world, b));
}

/** What one pirate ship of a design costs: exactly the ship's price. */
export const pirateCost = (world, designId) => worthOf(world, designId);

/**
 * Hire `count` pirate ships of `designId` into one of your pirate fleets (or, with fleetId null, a new one). They're
 * yours at once. Returns { ok, error?, fleet?, price? }.
 */
export function hirePirates(world, pid, designId, count = 1, fleetId = null) {
  if (!piratesOn(world)) return { ok: false, error: 'This galaxy has no piracy (it was started before trade went in).' };
  const pl = world.players[pid];
  if (!pl) return { ok: false, error: 'No such player.' };
  if (pl.eliminated) return { ok: false, error: `${pl.name} is out of the game.` };
  // 3.0 research: hiring needs Pirates researched; the ship's own weapons don't matter (owner, 7 Dec 2026)
  const why = hireProblem(world, designId) || needTech(world, pid, 'pirates');
  if (why) return { ok: false, error: why };
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 1 || n > MAX_PIRATE_HIRE) return { ok: false, error: `Hire 1 to ${MAX_PIRATE_HIRE.toLocaleString()} at a time.` };
  let F = null;
  if (fleetId !== null && fleetId !== undefined) { F = findOwn(world, pid, fleetId); if (!F) return { ok: false, error: 'That isn\'t one of your pirate fleets.' }; }
  const price = Math.round(n * pirateCost(world, designId));
  if (pl.credits + 1e-6 < price) return { ok: false, error: `That costs ${price.toLocaleString()} cr; you have ${Math.floor(pl.credits).toLocaleString()} cr.` };
  pl.credits -= price;
  noteSpend(world, pid, 'pirates', price);
  if (!F) {
    const P = ensure(world);
    const k = P.fleets.filter((x) => x.owner === pid).reduce((m, x) => Math.max(m, x.num || 0), 0) + 1;
    F = { id: `x${world.nextId++}`, owner: pid, num: k, name: `Pirate fleet ${k}`, ships: {}, target: null, since: world.clock, stats: { battles: 0, loot: 0, vats: 0, lost: 0 }, last: null };
    P.fleets.push(F);
  }
  F.ships[designId] = (F.ships[designId] || 0) + n;
  autoPirateGrew(world, F); // auto build's replenishing (22 Dec 2026): more ships hired by hand is the fleet's new full strength
  if (pl.homeSet === false) pl.homeSet = true;
  return { ok: true, fleet: F, price };
}

/**
 * Vassals (owner, 25 Dec 2026: "vassals can no longer use pirate fleets against their lord or any of their lords allies"): is
 * player `o` off limits to `pid`'s pirates? The lord, and everyone allied with the lord (their other vassals too).
 */
export function piratesBarred(world, pid, o) {
  const lord = lordOf(world, pid);
  return lord !== null && o !== null && o !== undefined && o !== pid && allied(world, lord, o);
}
/** Would fighting for `side` in siege `s` set `pid`'s pirates against their lord's side? */
export function battleBarred(world, pid, s, side) {
  return lordOf(world, pid) !== null && siegeParties(world, s).some((q) => q.owner !== side && hostile(world, side, q.owner) && piratesBarred(world, pid, q.owner));
}
const barredText = (world, pid) => `You're ${playerName(world, lordOf(world, pid))}'s vassal: your pirates can't attack them or their allies.`;

/** Worlds whose merchants `pid` may lie in wait for: any other player's world with merchant shipyards. */
export function merchantTargets(world, pid) {
  return world.planets.filter((P) => P.myards?.length && P.owner !== null && P.owner !== pid && !piratesBarred(world, pid, P.owner)).map((P) => P.id);
}

/** Upcoming battles (sieges still in their hold) and the players in each a pirate fleet could join. Players only: pirates
 * fought for the militia for an hour on 20 Dec 2026 and the owner took it out again ("pirates can no longer fight for militia"). */
export function battleTargets(world, pid = null) { // pid: only the sides this player's pirates may fight for (vassals)
  return world.sieges.filter((s) => s.startsAt > world.clock).map((s) => ({
    siege: s.id, planet: s.planet, startsAt: s.startsAt,
    sides: siegeParties(world, s).map((q) => q.owner).filter((o) => o !== null && world.players[o] && (pid === null || !battleBarred(world, pid, s, o))),
  }));
}

/** Give one of your pirate fleets an order. target: { kind: 'merchant', planet } | { kind: 'battle', siege, side } | null (recall). */
export function setPirateTarget(world, pid, fleetId, target) {
  const F = findOwn(world, pid, fleetId);
  if (!F) return { ok: false, error: 'That isn\'t one of your pirate fleets.' };
  if (target === null) { F.target = null; delete F.beaten; return { ok: true }; } // (recalled: it doesn't go back by itself either)
  if (!countShips(F.ships)) return { ok: false, error: 'That fleet has no ships. Hire some first.' };
  if (target?.kind === 'merchant') {
    const P = world.planets[Number(target.planet)];
    if (!P) return { ok: false, error: 'No such world.' };
    if (P.owner === pid) return { ok: false, error: 'Those are your own merchants.' };
    if (!P.myards?.length || P.owner === null) return { ok: false, error: `${P.name} has no merchant shipyards.` };
    if (piratesBarred(world, pid, P.owner)) return { ok: false, error: barredText(world, pid) };
    F.target = { kind: 'merchant', planet: P.id }; delete F.beaten;
    return { ok: true };
  }
  if (target?.kind === 'battle') {
    const s = world.sieges.find((x) => x.id === Number(target.siege));
    if (!s || !(s.startsAt > world.clock)) return { ok: false, error: 'That battle has already been fought.' };
    if (restingAt(F, s.startsAt)) return { ok: false, error: `That fleet is resting after its last battle until after that one starts. A pirate fleet rests ${Math.floor(PIRATE_REST_MIN / 60)} h ${PIRATE_REST_MIN % 60} min after every battle.` };
    if (target.side === null || target.side === undefined) return { ok: false, error: 'Pirates only fight for players, not the militia.' };
    const side = Number(target.side);
    if (!siegeParties(world, s).some((q) => q.owner === side && q.owner !== null)) return { ok: false, error: 'That player isn\'t in that battle.' };
    if (battleBarred(world, pid, s, side)) return { ok: false, error: barredText(world, pid) };
    F.target = { kind: 'battle', siege: s.id, side }; delete F.beaten;
    return { ok: true };
  }
  return { ok: false, error: 'Unknown order.' };
}

/** Move every ship of one of your pirate fleets into another (the first one goes). */
export function mergePirates(world, pid, fromId, intoId) {
  const A = findOwn(world, pid, fromId), B = findOwn(world, pid, intoId);
  if (!A || !B || A === B) return { ok: false, error: 'Pick two of your pirate fleets.' };
  for (const [d, n] of Object.entries(A.ships)) if (n > 0) B.ships[d] = (B.ships[d] || 0) + n;
  if (A.rest > (B.rest || 0)) B.rest = A.rest; // resting ships keep resting in their new fleet
  world.pirates.fleets.splice(world.pirates.fleets.indexOf(A), 1);
  autoPirateGone(world, pid, A.id); autoPirateGrew(world, B); // auto build's replenishing follows the ships
  return { ok: true };
}

/** Disband one of your pirate fleets that has no ships left. */
export function disbandPirates(world, pid, fleetId) {
  const F = findOwn(world, pid, fleetId);
  if (!F) return { ok: false, error: 'That isn\'t one of your pirate fleets.' };
  if (countShips(F.ships)) return { ok: false, error: 'It still has ships: merge them into another fleet first.' };
  world.pirates.fleets.splice(world.pirates.fleets.indexOf(F), 1);
  autoPirateGone(world, pid, F.id);
  return { ok: true };
}

/** Rename one of your pirate fleets (1–30 characters). */
export function renamePirates(world, pid, fleetId, name) {
  const F = findOwn(world, pid, fleetId);
  if (!F) return { ok: false, error: 'That isn\'t one of your pirate fleets.' };
  const nm = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!nm) return { ok: false, error: 'Give it a name.' };
  F.name = nm;
  return { ok: true };
}

/** Will this fleet go back to the merchants that beat it once it's at full strength (its owner ticked it on Auto replenish)? */
export const goingBack = (world, F) => !F.target && !!F.beaten && !!autoPirateRule(world, F)?.again;

/**
 * Auto build's check, after its hiring (owner, 23 Dec 2026): a beaten fleet whose owner ticked "go back" and that is at
 * full strength again (ships that can't be hired any more aren't waited for) is sent after the same merchants. It still rests first.
 */
export function sendPiratesBack(world, pid) {
  for (const F of pirateFleetsOf(world, pid)) {
    if (!goingBack(world, F)) continue;
    const full = autoPirateRule(world, F).ships, { planet, owner } = F.beaten;
    if (world.planets[planet]?.owner !== owner) continue; // (tidyPirates drops it)
    if (Object.entries(full).some(([d, n]) => (F.ships[d] || 0) < n && !hireProblem(world, d))) continue;
    if (setPirateTarget(world, pid, F.id, { kind: 'merchant', planet }).ok) F.last = { t: world.clock, text: `Back at full strength: sent after ${playerName(world, owner)}'s merchants at ${world.planets[planet].name} again.` };
  }
}

/** Orders that can't be carried out any more are dropped (merchant shipyards gone, the battle fought or gone). After every event. */
export function tidyPirates(world) {
  for (const F of pirateFleets(world)) {
    const T = F.target;
    if (F.beaten) { // nothing to go back to: the merchant shipyards are gone, or the world has another holder now
      const P = world.planets[F.beaten.planet];
      if (piratesBarred(world, F.owner, F.beaten.owner)) delete F.beaten; // a vassal's pirates don't go back to their lord's side
      else if (!P?.myards?.length || P.owner !== F.beaten.owner) {
        if (goingBack(world, F)) F.last = { t: world.clock, text: `${playerName(world, F.beaten.owner)} has no merchants at ${P?.name ?? 'that world'} any more: not going back. No orders now.` };
        delete F.beaten;
      }
    }
    if (!T) continue;
    if (world.players[F.owner]?.eliminated) { F.target = null; continue; }
    if (T.kind === 'merchant') {
      const P = world.planets[T.planet];
      if (!P?.myards?.length || P.owner === null || P.owner === F.owner) { F.target = null; F.last = { t: world.clock, text: `${P?.name ?? 'That world'} has no merchants to intercept any more: back with no orders.` }; }
      else if (piratesBarred(world, F.owner, P.owner)) { F.target = null; F.last = { t: world.clock, text: `Called off at ${P.name}. ${barredText(world, F.owner)} No orders now.` }; }
    } else if (T.kind === 'battle' && !world.sieges.some((s) => s.id === T.siege)) F.target = null;
    else if (T.kind === 'battle' && T.side === null) { F.target = null; F.last = { t: world.clock, text: 'Pirates can no longer fight for the militia: back with no orders.' }; } // 20 Dec 2026
    else if (T.kind === 'battle' && battleBarred(world, F.owner, world.sieges.find((s) => s.id === T.siege), T.side)) { F.target = null; F.last = { t: world.clock, text: `Called out of a battle. ${barredText(world, F.owner)} No orders now.` }; }
  }
}

// ---------------------------------------------------------------- merchant ambushes

/** Pirate fleets lying in wait for this world's merchants (with ships, not its holder's own). */
export const ambushersAt = (world, P) => pirateFleets(world).filter((F) => F.target?.kind === 'merchant' && F.target.planet === P.id
  && F.owner !== P.owner && !world.players[F.owner]?.eliminated && countShips(F.ships) > 0 && !restingAt(F, world.clock)); // resting: this departure goes by

/**
 * Why no merchants sail from this world at the moment, for the Pirates window (24 Dec 2026), or null when they do. The same
 * test as planAmbush: pirates waiting here meet nobody until it changes.
 */
export function notSailing(world, planetId) {
  const P = world.planets[planetId];
  if (!P || P.owner === null || !P.myards?.length) return 'it has no merchant shipyards';
  if (!world.routes?.[P.id]) return 'its owner has no trade route set there';
  const q = quoteTrip(world, P.owner, P.id);
  if (!q.ok) return 'its trade route is blocked';
  return q.ships > 0 && Number.isFinite(q.hours) ? null : 'its merchant ships can\'t move';
}

/**
 * A world's merchants are about to set off: if pirates are waiting and the merchants would really sail, the departure
 * is a battle. Returns { kind: 'battle', battle } or null.
 */
export function planAmbush(world, planetId) {
  const P = world.planets[planetId];
  if (!piratesOn(world) || P.owner === null || !P.myards?.length) return null;
  const waiting = ambushersAt(world, P);
  if (!waiting.length) return null;
  const q = quoteTrip(world, P.owner, P.id);
  if (!q.ok || !Number.isFinite(q.hours) || q.ships <= 0) return null; // nothing sails, nothing to rob: they wait for the next one
  const groups = [], owner = P.owner, color = world.players[owner]?.color || null;
  const merch = new Map();
  for (const y of P.myards) if (world.designs[y.design]) merch.set(y.design, (merch.get(y.design) || 0) + MERCHANT_SHIPS * yardN(y));
  for (const [design, n] of merch) groups.push({ team: 0, side: 1, owner, design, n, merchant: true, color });
  const pir = {};
  waiting.forEach((F, k) => {
    const team = k + 1;
    pir[team] = { fleet: F.id, owner: F.owner };
    for (const [design, n] of Object.entries(F.ships)) if (n > 0 && world.designs[design]) groups.push({ team, side: 0, owner: PIRATE, design, n, pirate: F.id, color: PIRATE_COLORS[k % PIRATE_COLORS.length] });
  });
  const teams = waiting.length + 1, campOf = Array.from({ length: teams }, (_, t) => t);
  const pairs = [];
  for (let a = 0; a < teams; a++) for (let b = a + 1; b < teams; b++) pairs.push([a, b]); // a free-for-all: pirates fight each other too (owner)
  // The seed comes from the departure time, not world.nextId (10 Dec 2026): orders that go through while a battle is
  // fought (server/game.mjs actDuringBattle) may use up ids, and the ambush must stay the same battle.
  const battle = makeBattleScenario(groups, (id) => designOf(world, id), (world.seed * 1000003 + Math.floor((P.mnext ?? world.clock) / 60000) * 131 + P.id * 7) >>> 0,
    { teams, campOf, camps: teams, guestCamps: [], layout: null, campHostile: pairs, maxLoad: BATTLE_LOAD_MAX });
  if (battle.whole) battle.ambush0 = AMBUSH_GAP; else closeIn(battle, AMBUSH_GAP); // (fought whole: placeWhole starts them that close)
  const owners = [owner, ...waiting.map(() => PIRATE)];
  Object.assign(battle, {
    maxTime: BATTLE_MAX_TIME, planet: P.id, attacker: PIRATE, defender: owner, attackers: [PIRATE], owners, camps: teams, hostile: pairs, passing: false,
    title: `Pirates attack ${playerName(world, owner)}'s merchants at ${P.name}`,
    teamNames: [playerName(world, owner), ...waiting.map((_, k) => (waiting.length > 1 ? `Pirates ${String.fromCharCode(65 + k)}` : 'Pirates'))],
    ambush: { planet: P.id, quote: { profit: q.profit, net: q.net, holds: q.holds, vats: q.vats, ships: q.ships, clones: q.clones } },
    pirates: pir,
  });
  return { kind: 'battle', battle };
}

/**
 * An ambush: each pirate side starts close to the merchants, not at the usual battle distance (owner: "they simply appear
 * in the battle"). Every pirate team is moved straight toward the merchants' middle until its nearest ship is `gap`
 * blocks (hull to hull, roughly) from the nearest merchant ship.
 */
const AMBUSH_GAP = 140;
function closeIn(battle, gap) {
  const rad = (sh) => { const d = battle.designs[sh.design]; return Math.hypot(d.w, d.h) / 2; };
  const M = battle.ships.filter((sh) => sh.team === 0);
  if (!M.length) return;
  const mx = M.reduce((a, sh) => a + sh.x, 0) / M.length, my = M.reduce((a, sh) => a + sh.y, 0) / M.length;
  const teams = [...new Set(battle.ships.filter((sh) => sh.team > 0).map((sh) => sh.team))];
  for (const t of teams) {
    const S = battle.ships.filter((sh) => sh.team === t);
    const cx = S.reduce((a, sh) => a + sh.x, 0) / S.length, cy = S.reduce((a, sh) => a + sh.y, 0) / S.length;
    const L = Math.hypot(mx - cx, my - cy) || 1, ux = (mx - cx) / L, uy = (my - cy) / L;
    let near = Infinity;
    for (const a of S) for (const b of M) near = Math.min(near, Math.hypot(a.x - b.x, a.y - b.y) - rad(a) - rad(b));
    const move = near - gap;
    if (!(move > 0)) continue;
    for (const sh of S) { sh.x += ux * move; sh.y += uy * move; }
  }
}

/** What a battle did to a pirate fleet: survivors back into it; losses noted. */
function pirateLosses(world, B, result) {
  const out = new Map(); // fleet id → { F, n, survived, lost (cr), held }
  for (const g of result.groups) {
    if (g.pirate === undefined) continue;
    const F = pirateFleets(world).find((x) => x.id === g.pirate);
    if (!F) continue;
    const o = out.get(F.id) || { F, team: g.team, n: 0, survived: 0, lost: 0, ships: {} };
    o.n += g.n; o.survived += g.survived; o.lost += (g.n - g.survived) * worthOf(world, g.design);
    if (g.survived) o.ships[g.design] = (o.ships[g.design] || 0) + g.survived;
    out.set(F.id, o);
  }
  for (const o of out.values()) { o.F.ships = o.ships; o.F.stats.battles++; o.F.stats.lost += Math.round(o.lost); o.F.rest = world.clock + PIRATE_REST_MS; } // 20 Dec 2026: rests after every battle
  return out;
}

/** Bounty for destroying pirate ships: always BOUNTY_MAX of their value, to whoever destroyed them (owner). Adds to `paid`. */
function piratesBounty(world, result, ownerOfTeam, paid) {
  for (const g of result.groups) {
    if (g.pirate === undefined || !g.killedBy) continue;
    const cost = worthOf(world, g.design);
    g.killedBy.forEach((n, t) => {
      const o = ownerOfTeam(t);
      if (!(n > 0) || o === null || o === undefined || o === PIRATE || !world.players[o]) return;
      paid.set(o, (paid.get(o) || 0) + n * cost * BOUNTY_MAX);
      noteCount(world, o, 'pirates', n * cost); // the Pirate hunter honour
    });
  }
}

const fmtCr = (n) => `${Math.round(n).toLocaleString()} cr`;
const fmtNum = (n) => (Math.round(n * 1000) / 1000).toLocaleString();

/**
 * Robbed vat units go into a player's tally; every VATS_PER_FREE_VAT of them make one free cloning vat (owner, 9 Dec
 * 2026: "9 vats one raid and 3 the other gets 1 free vat with some excess"). Returns the free vats this raid made.
 */
export function lootVats(pl, units) {
  if (!(units > 0)) return 0;
  const tally = Math.round(((pl.vatLoot || 0) + units) * 1000) / 1000;
  const got = Math.floor(tally / VATS_PER_FREE_VAT + 1e-9);
  pl.vatLoot = Math.round((tally - got * VATS_PER_FREE_VAT) * 1000) / 1000;
  if (got) pl.freeVats = (pl.freeVats || 0) + got;
  return got;
}

/**
 * The merchants' battle is over. Pirates who destroyed or routed them take everything; otherwise the merchants sail
 * with what's left. Writes the log entry and returns it.
 */
export function ambushEnds(world, planetId, plan, result) {
  const P = world.planets[planetId], B = plan.battle, owner = B.defender, Q = B.ambush.quote;
  const holds = (team) => result.groups.some((g) => g.team === team && g.survived > 0) && !result.routed?.[team];
  const losses = pirateLosses(world, B, result);
  // The merchants: what's left of them.
  let mShips = 0, mLeft = 0, mEscaped = 0, holdsLeft = 0, vatsLeft = 0, mValue = 0, mLost = 0;
  for (const g of result.groups) if (g.merchant) {
    mShips += g.n; mLeft += g.survived; mEscaped += g.escaped || 0; holdsLeft += g.holdsLeft || 0; vatsLeft += g.vatsLeft || 0;
    const c = worthOf(world, g.design); mValue += g.n * c; mLost += (g.n - g.survived) * c;
  }
  // Owner's rule (7 Dec 2026): pirates win when a pirate side still holds the field and no merchant ship is left in the
  // fight (destroyed or escaped; 18 Dec 2026: unarmed ones still running at the end count as escaped): they take all the loot and the trip doesn't sail, even if ships got away. Otherwise
  // every surviving merchant ship (escaped ones too) sets off on the route with the cargo it still has.
  const mPresent = mLeft - mEscaped;
  // What each pirate side destroyed of the merchants (the loot goes to the pirate side holding the field that did most).
  const took = new Map();
  for (const g of result.groups) if (g.merchant && g.killedBy) g.killedBy.forEach((n, t) => { if (t > 0 && n > 0) took.set(t, (took.get(t) || 0) + n * worthOf(world, g.design)); });
  let winner = null;
  if (mPresent === 0) {
    const cands = [...losses.values()].filter((o) => holds(o.team));
    cands.sort((a, b) => (took.get(b.team) || 0) - (took.get(a.team) || 0) || b.survived - a.survived);
    winner = cands[0] || null;
  }
  const merchantsHold = !winner && mLeft > 0;
  // Bounty: only for destroying pirate ships (pirates earn nothing for what they destroy).
  const paid = new Map();
  piratesBounty(world, result, (t) => (t === 0 ? owner : PIRATE), paid);
  const bounty = {};
  for (const [o, cr] of paid) { const c = Math.floor(cr); bounty[o] = c; if (c > 0) { world.players[o].credits += c; noteEarn(world, o, 'bounty', c); noteBounty(world, o, c); } }
  // The trip.
  let story;
  if (winner) {
    const W = winner.F, pl = world.players[W.owner];
    merchantsLeave(world, P.id, { taken: true });
    let gotVats = 0;
    if (pl) {
      pl.credits += Q.profit;
      noteEarn(world, W.owner, 'loot', Q.profit);
      const got = lootVats(pl, Q.vats);
      gotVats = got;
    }
    W.stats.loot += Q.profit; W.stats.vats += Q.vats;
    const vatText = Q.vats ? `, ${Q.vats} cloning vat unit${Q.vats > 1 ? 's' : ''} (${gotVats ? `${gotVats} free cloning vat${gotVats > 1 ? 's' : ''}; ` : ''}${VATS_PER_FREE_VAT > 1 || pl?.vatLoot ? `${fmtNum(pl?.vatLoot || 0)} of ${VATS_PER_FREE_VAT} toward the next` : 'one for each unit'})` : '';
    W.last = { t: world.clock, text: `Robbed ${playerName(world, owner)}'s merchants at ${P.name}: +${fmtCr(Q.profit)}${vatText}.` };
    story = `Pirates ${mEscaped ? 'beat' : 'destroyed'} ${playerName(world, owner)}'s merchant fleet as it left ${P.name} and took its cargo: ${[Q.profit > 0 ? `${fmtCr(Q.profit)} of trade lost` : '', Q.vats ? `${Q.vats} cloning vat unit${Q.vats > 1 ? 's' : ''} taken, no citizens made` : ''].filter(Boolean).join(', ') || 'nothing of value'}.${mEscaped ? ` ${mEscaped} ship${mEscaped > 1 ? 's' : ''} got away empty-handed; the trip is off.` : ''}`;
  } else {
    const left = { ships: mLeft, holds: Math.min(Q.holds, holdsLeft), vats: Math.min(Q.vats, vatsLeft) };
    const T = merchantsHold ? merchantsLeave(world, P.id, { left }) : merchantsLeave(world, P.id, { taken: true });
    if (merchantsHold) {
      const pirStill = [...losses.values()].some((o) => holds(o.team));
      const parts = [];
      if (T && Q.net > 0) parts.push(`pays ${fmtCr(T.net)} (was ${fmtCr(Q.net)})`);
      if (T && Q.clones > 0) parts.push(`makes ${Math.round(T.clones * T.stops.length).toLocaleString()} citizens (was ${Math.round(Q.clones * T.stops.length).toLocaleString()})`);
      const pay = !(Q.holds + Q.vats > 0) ? ' They carried no cargo.' : !T ? ' Too little cargo was left to sail.' : T.net < Q.net || T.clones < Q.clones ? ` This trip now ${parts.join(' and ')}.` : ' Their cargo is intact.';
      story = `${playerName(world, owner)}'s merchants ${pirStill ? 'got away from' : 'fought off'} pirates as they left ${P.name}: ${mLeft} of ${mShips} ship${mShips === 1 ? '' : 's'} made it.${pay}`;
    } else story = `Pirates and ${playerName(world, owner)}'s merchants destroyed each other as the merchants left ${P.name}; nobody took the cargo.`;
  }
  // Pirate fleets: beaten ones (nothing left, or broke and ran) go back to their owner's screen with no orders; the rest keep waiting.
  for (const o of losses.values()) {
    if (o === winner) continue;
    if (!holds(o.team) || !countShips(o.F.ships)) {
      o.F.target = null; o.F.beaten = { planet: P.id, owner };
      o.F.last = { t: world.clock, text: `Beaten at ${P.name}${o.survived ? `: ${o.survived} ship${o.survived > 1 ? 's' : ''} came back` : ': every ship was lost'}.${goingBack(world, o.F) ? '' : ' No orders now.'}` };
    } else if (!winner) o.F.last = { t: world.clock, text: `Attacked ${playerName(world, owner)}'s merchants at ${P.name}, but didn't take the cargo. Still waiting for the next ones.` };
  }
  // The battle record (pirates as PIRATE: anonymous).
  const per = [{ id: owner, side: 1, ships: mShips, survived: mLeft, lost: mLost, value: mValue, routed: !!result.routed?.[0], destroyed: 0, kills: 0 }];
  for (const o of losses.values()) per.push({ id: PIRATE, side: 0, ships: o.n, survived: o.survived, lost: o.lost, value: o.lost + Object.entries(o.ships).reduce((s, [d, n]) => s + n * worthOf(world, d), 0), routed: !!result.routed?.[o.team], destroyed: took.get(o.team) || 0 });
  per[0].destroyed = Math.round([...paid.values()].reduce((a, v) => a + v, 0) / BOUNTY_MAX);
  const sum = (side, k) => per.filter((q) => q.side === side).reduce((s, q) => s + q[k], 0);
  const battle = {
    id: newBattleId(world), attacker: PIRATE, leader: PIRATE, attackers: [PIRATE], defender: owner, defenders: [owner], won: !!winner, winner: winner ? PIRATE : owner,
    passing: false, captured: false, seconds: result.seconds, ...(result.scale > 1 ? { scale: result.scale } : {}), ...(result.whole ? { whole: 1 } : {}), ships: [sum(0, 'ships'), sum(1, 'ships')], survived: [sum(0, 'survived'), sum(1, 'survived')],
    value: [sum(0, 'value'), sum(1, 'value')], lost: [sum(0, 'lost'), sum(1, 'lost')], target: P.id, players: per, camps: B.camps, bounty, pirates: true,
    title: B.title,
  };
  const paidTxt = Object.entries(bounty).filter(([, c]) => c > 0);
  const text = story + (paidTxt.length ? ` Bounty (${Math.round(BOUNTY_MAX * 100)}% of the pirate ships destroyed): ${paidTxt.map(([id, c]) => `${playerName(world, +id)} +${c.toLocaleString()} cr`).join(', ')}.` : '');
  log(world, 'battle', text, { planet: P.id, players: [owner], battle });
  return world.log[world.log.length - 1];
}

// ---------------------------------------------------------------- pirates in sieges

/** Pirate fleets ordered to join this siege's battle. */
export const joinersOf = (world, s) => pirateFleets(world).filter((F) => F.target?.kind === 'battle' && F.target.siege === s.id && F.target.side !== null && countShips(F.ships) > 0 && !restingAt(F, s.startsAt) && !world.players[F.owner]?.eliminated && !battleBarred(world, F.owner, s, F.target.side));

/**
 * Add pirate sides to a siege battle being planned: each fleet whose chosen player fights there gets its own team in
 * that player's camp and side, at war with exactly whom that player is at war with. Mutates the arrays planEvent builds.
 * Returns the pirate teams: { team: { fleet, owner, side } }.
 */
export function addSiegePirates(world, s, fighters, groups, campOf, eff) {
  const out = {};
  let k = 0;
  for (const F of joinersOf(world, s)) {
    const t0 = fighters.findIndex((q) => q.owner === F.target.side);
    if (t0 < 0) continue; // their player sits this one out: so do they
    const team = eff.length, side = groups.find((g) => g.team === t0)?.side ?? 0;
    eff.push(F.target.side); campOf.push(campOf[t0]);
    out[team] = { fleet: F.id, owner: F.owner, side: F.target.side };
    const color = PIRATE_COLORS[k++ % PIRATE_COLORS.length];
    for (const [design, n] of Object.entries(F.ships)) if (n > 0 && world.designs[design]) groups.push({ team, side, owner: PIRATE, design, n, pirate: F.id, color });
  }
  return out;
}

/**
 * A siege's battle is over (or happened without one): every pirate fleet that was to join it goes back to its owner's
 * screen with its survivors. Returns { [playerId]: bounty } for pirate ships destroyed (paid here).
 */
export function siegePiratesEnd(world, s, plan, result, ownerOfTeam) {
  const P = world.planets[s.planet], bounty = {};
  const losses = result && plan?.battle?.pirates ? pirateLosses(world, plan.battle, result) : new Map();
  for (const F of pirateFleets(world)) {
    if (F.target?.kind !== 'battle' || F.target.siege !== s.id) continue;
    const o = losses.get(F.id);
    const forWho = playerName(world, F.target.side);
    F.last = { t: world.clock, text: o ? `Fought for ${forWho} at ${P.name}: ${o.survived} of ${o.n} ship${o.n > 1 ? 's' : ''} came back.` : `The battle at ${P.name} went ahead without them (${forWho} had no enemy there).` };
    F.target = null;
  }
  if (result && plan?.battle?.pirates) {
    const paid = new Map();
    piratesBounty(world, result, ownerOfTeam, paid);
    for (const [o, cr] of paid) { const c = Math.floor(cr); bounty[o] = c; if (c > 0) { world.players[o].credits += c; noteEarn(world, o, 'bounty', c); } }
  }
  return bounty;
}

/** Ships in all a player's pirate fleets, and their value (for their own screen). */
export function pirateSummary(world, pid) {
  let ships = 0, value = 0;
  for (const F of pirateFleetsOf(world, pid)) for (const [d, n] of Object.entries(F.ships)) { ships += n; value += n * (world.designs[d] ? worthOf(world, d) : 0); }
  return { ships, value };
}

