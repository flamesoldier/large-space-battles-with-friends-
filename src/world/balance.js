// Balance data (owner, 3 Dec 2026: "there is a lot of data in what ship designs are being used, what
// weapons are being used, how effective each weapon is… record all of that and when the game is over I
// could download all that recorded information in the admin page and give it to you").
//
// Nothing here is part of the world or sent to players (egress): the server appends one JSON line per
// battle and one economy snapshot per game hour to `balance-<world seed>.jsonl` in its data folder
// (server/game.mjs), and /admin downloads that file plus a catalogue of every design (exportBalance).
//
// What a battle line holds (`kind: 'battle'`):
//   id, t (game clock), planet { id, name, lanes, owner }, seconds, computeMs, replayBytes, camps,
//   won / winner / passing,
//   players[team]  { id, name, side, routed, ships, survived, value, lost, destroyed, kills, bounty }
//   groups[]       one per player and design: { team, owner, design, n, survived, fixed, garrison,
//                  killedBy[team] (lost ships each side destroyed, shared by damage), unclaimed,
//                  dealt (damage its ships did to enemy ships, hull + shield), taken (damage it took
//                  from enemies), takenBy { weapon: damage }, lostTo { weapon: ships } (its lost ships
//                  shared out by the damage each weapon type did to them) }
//   weapons[]      per side and weapon type: { team, weapon, ship (damage to enemy ships), fighter
//                  (damage to enemy fighters), missiles (shot down), units (guns of that type in the
//                  battle), cost (what those guns cost) }
// A snapshot line (`kind: 'snapshot'`): t, players[] { id, name, credits, income, worlds, designs:
// { design: { ships, yards, built } } } (built = ships made by the shipyards it has now), and (18 Dec 2026)
// admirals[]: every admiral parked with ships: { a, o (owner), at (world), why (why he isn't moving: home /
// defend / meet / guard / muster / intercept / prepare / pinned / siege / held / nothing, or 'leaving'),
// n (ships), v (credits he leads), home (credits waiting for him at home), order, to, recall }.
//
// An admiral line (`kind: 'admiral'`, 18 Dec 2026: every move of every admiral, to find ones going the wrong
// way, back and forth or waiting; world.js noteAdmiral): t, a (admiral id), o (owner), what:
//   go      set off: from, hop (next world), target (where he's heading), why (engage / join / take / support /
//           press / defend / repel / gather / cover / intercept, null = his order's own route), n (ships), val
//           (credits with his own ship), order + to (his player's order), odds [his side with him, the enemy,
//           hours to the battle] (true strength as his council counted it), expect (admirals he expects to meet)
//   home    sent home from `from` with n ships (recall: his player called him; else beaten, alone or cut off)
//   won     won a battle at `from` but the world went to another player: flies to `to`, the nearest friendly world, with n ships
//   stop    flying home, he stopped at world `at` because it was under siege
//   order   his player's order (order, to), given while he was parked at `at` (absent: in flight)
//   turned  turned back in flight (he would have reached `from` after its battle started), to `back`
//   gone    his fleet is gone (why)
// The download also carries `world`: the whole saved game at that moment, so the exact situation can be
// replayed with the game's own code (which admiral would go where, and why).

import { BT, BLOCKS, MULTIBLOCK } from '../shared/blocks.js';
import { W_TYPES, stillArmed as armedShip } from '../sim/battle.js';
import { analyzeDesign, decodeDesign } from '../shared/shipStats.js';
import { citizenRates } from './citizens.js';
import { unitsOf } from './battleSetup.js';

export const BALANCE_VERSION = 1;

const WEAPON_TYPES = [BT.LASER, BT.CANNON, BT.MISSILE, BT.PD, BT.LANCE, BT.GUIDED, BT.BAY, BT.FLAK, BT.AUTO, BT.RIFT, BT.HORROR, BT.ANGEL, BT.DRAGON, BT.WITCH]; // BT.WITCH: a witch's claws and hex missiles (11 Dec 2026); // BT.DRAGON: a dragon's fireballs; BT.ANGEL: an angel's sword (11 Dec 2026); BT.HORROR: a horror pod's burst and the horrors' bolts (8 Dec 2026)
const round = (x) => Math.round(x);
const nameOf = (type) => BLOCKS[type]?.name ?? `type ${type}`;

/**
 * What the battle worker adds to readBattle's result (run on the finished Battle): per group the damage
 * its ships did and took and what killed them, per side and weapon type the damage done. Small: a few
 * numbers per group and per weapon in use.
 */
export function battleBalance(b, scen) {
  if (!b.wStat) return null;
  const nT = b.nT || 2, H = b.hitBy, M = H.length / Math.max(1, b.shipCount), HW = b.hitW;
  const groups = scen.groups.map((g, gi) => {
    const [u0, uN] = unitsOf(b, g, gi);
    let dealt = 0, taken = 0;
    const takenBy = {}, lostTo = {};
    for (let k = u0; k < u0 + uN; k++) { // (g.m: the ships of it that fought, in a battle fought smaller)
      dealt += b.dealt[k];
      for (let t = 0; t < nT; t++) taken += H[k * M + t];
      let tot = 0;
      for (let w = 0; w < W_TYPES; w++) if (HW[k * W_TYPES + w] > 0) { tot += HW[k * W_TYPES + w]; takenBy[w] = (takenBy[w] || 0) + HW[k * W_TYPES + w]; }
      const e = b.byId[k], wing = b.wings && b.num0[k] > 1, gone = wing ? b.num0[k] - b.num[k] : 1; // (a wing: its lost ships)
      if (tot > 0 && (wing ? gone > 0 : e.dead || !armedShip(e))) for (let w = 0; w < W_TYPES; w++) if (HW[k * W_TYPES + w] > 0) lostTo[w] = (lostTo[w] || 0) + (HW[k * W_TYPES + w] / tot) * gone;
    }
    for (const w in takenBy) takenBy[w] = round(takenBy[w]);
    for (const w in lostTo) lostTo[w] = Math.round(lostTo[w] * 1000) / 1000;
    return { dealt: round(dealt), taken: round(taken), takenBy, lostTo };
  });
  const weapons = [];
  for (let t = 0; t < nT; t++) for (let w = 0; w < W_TYPES; w++) {
    const i = (t * W_TYPES + w) * 3, ship = b.wStat[i], fighter = b.wStat[i + 1], missiles = b.wStat[i + 2];
    if (ship || fighter || missiles) weapons.push({ team: t, weapon: w, ship: round(ship), fighter: round(fighter), missiles });
  }
  return { groups, weapons };
}

/** Guns of each type on a design (multi-block weapons count once a unit) and what they cost. */
export function weaponsOn(design) {
  const out = {}, cells = design.cells;
  for (const c of cells) if (WEAPON_TYPES.includes(c)) {
    const o = (out[c] ||= { blocks: 0, units: 0, cost: 0 });
    o.blocks++; o.cost += BLOCKS[c].cost;
  }
  for (const k in out) { const m = MULTIBLOCK[k]; out[k].units = m ? out[k].blocks / (m.size * m.size) : out[k].blocks; }
  return out;
}

const designCache = new WeakMap();
function designInfo(world, id) {
  let m = designCache.get(world);
  if (!m) designCache.set(world, (m = new Map()));
  if (m.has(id)) return m.get(id);
  let info = null;
  try {
    const e = world.designs[id], d = decodeDesign(e.data);
    info = { d, weapons: weaponsOn(d) };
  } catch { info = null; }
  m.set(id, info);
  return info;
}

/** The line written for one battle. B: the scenario planEvent made, result: readBattle's, bal: battleBalance's, entry: the log entry. */
export function battleRecord(world, B, result, bal, entry, extra = {}) {
  const battle = entry?.battle;
  if (!battle) return null;
  const P = world.planets[B.planet];
  const lanes = world.lanes ? world.lanes.reduce((n, l) => n + ((l[0] ?? l.a) === P.id || (l[1] ?? l.b) === P.id ? 1 : 0), 0) : null;
  const groups = result.groups.map((g, i) => ({
    team: g.team, side: g.side, owner: g.owner, design: g.design, n: g.n, survived: g.survived,
    ...(g.fixed ? { fixed: true } : {}), ...(g.garrison ? { garrison: true } : {}),
    ...(g.killedBy ? { killedBy: g.killedBy, unclaimed: g.unclaimed } : {}),
    ...(bal?.groups?.[i] || {}),
  }));
  // Guns in the battle, per side and type: who brought what, to compare with the damage each did.
  const present = new Map();
  for (const g of result.groups) {
    const info = designInfo(world, g.design);
    if (!info) continue;
    for (const [w, o] of Object.entries(info.weapons)) {
      const k = `${g.team}:${w}`, p = present.get(k) || { units: 0, cost: 0 };
      p.units += o.units * g.n; p.cost += o.cost * g.n; present.set(k, p);
    }
  }
  const weapons = (bal?.weapons || []).map((x) => ({ ...x, ...(present.get(`${x.team}:${x.weapon}`) || { units: 0, cost: 0 }) }));
  for (const [k, p] of present) {
    const [team, weapon] = k.split(':').map(Number);
    if (!weapons.some((x) => x.team === team && x.weapon === weapon)) weapons.push({ team, weapon, ship: 0, fighter: 0, missiles: 0, ...p });
  }
  for (const x of weapons) x.cost = round(x.cost);
  return {
    kind: 'battle', v: BALANCE_VERSION, id: battle.id, t: world.clock,
    planet: { id: P.id, name: P.name, lanes, owner: battle.defender ?? null },
    seconds: result.seconds, camps: battle.camps, won: battle.won, winner: battle.winner ?? null, passing: !!battle.passing,
    players: battle.players.map((q) => ({
      id: q.id, name: q.id === null ? 'Militia' : world.players[q.id]?.name ?? '?', side: q.side, routed: q.routed,
      ships: q.ships, survived: q.survived, value: round(q.value), lost: round(q.lost),
      destroyed: q.destroyed ?? null, kills: q.kills ?? null, bounty: q.id !== null ? battle.bounty?.[q.id] ?? 0 : 0,
    })),
    groups, weapons, ...extra,
  };
}

/** One line of the economy over time: what each player has and which designs they're building. */
export function snapshotRecord(world) {
  const players = world.players.map((pl, id) => {
    const designs = {};
    const d = (k) => (designs[k] ||= { ships: 0, yards: 0, built: 0 });
    let worlds = 0, income = world.citizens ? citizenRates(world).get(id) || 0 : 0; // 3.0: tax + royalties
    for (const P of world.planets) {
      if (P.owner === id) {
        worlds++; if (!world.citizens) income += P.income;
        for (const y of P.yards) { const o = d(y.design); o.yards += y.n || 1; o.built += y.built || 0; }
      }
      for (const s of P.garrison) if (s.owner === id && s.n > 0) d(s.design).ships += s.n;
    }
    for (const f of world.fleets) if (f.owner === id) for (const [k, n] of Object.entries(f.ships)) if (n > 0) d(k).ships += n;
    return { id, name: pl.name, bot: !!pl.bot, credits: round(pl.credits), income: round(income), worlds, designs };
  });
  return { kind: 'snapshot', v: BALANCE_VERSION, t: world.clock, players };
}

/** Every design in the game with its blocks, guns, cost and speed (for the download). */
export function designCatalogue(world) {
  const out = {};
  for (const [id, e] of Object.entries(world.designs)) {
    const info = designInfo(world, id);
    const blocks = {};
    let stats = null;
    if (info) {
      for (const c of info.d.cells) if (c) blocks[nameOf(c)] = (blocks[nameOf(c)] || 0) + 1;
      try {
        const a = analyzeDesign(info.d);
        stats = { hp: round(a.hp), mass: round(a.mass), thrust: round(a.thrust), maxSpeed: Math.round(a.maxSpeed * 100) / 100, dps: Math.round(a.dps), alpha: Math.round(a.alpha), shield: a.shield, shieldRegen: a.shieldRegen, minRange: a.minRange, maxRange: a.maxRange };
      } catch {}
    }
    out[id] = {
      id, owner: e.owner, ownerName: e.owner === null ? 'Militia' : world.players[e.owner]?.name ?? '?', name: e.name, cls: e.cls,
      fixed: !!e.fixed, cost: e.cost, worth: e.worth ?? e.cost, blocks: e.blocks, w: info?.d.w, h: info?.d.h,
      stance: e.data?.stance, place: e.data?.place ?? 'auto',
      weapons: info ? Object.fromEntries(Object.entries(info.weapons).map(([k, o]) => [nameOf(+k), o])) : {},
      blockCounts: blocks, stats, data: e.data,
    };
  }
  return out;
}

/** Summary tables worked out from the battle lines, so the file is useful to read as it is. */
export function summarise(world, lines) {
  const battles = lines.filter((l) => l.kind === 'battle');
  const worth = (id) => world.designs[id]?.worth ?? world.designs[id]?.cost ?? 0;
  // Per weapon type, all battles: damage done, value of the ships it destroyed, what was spent on it.
  const W = {};
  const wOf = (w) => (W[w] ||= { weapon: nameOf(+w), battles: 0, unitsFielded: 0, costFielded: 0, shipDamage: 0, fighterDamage: 0, missilesShotDown: 0, shipsDestroyed: 0, valueDestroyed: 0 });
  for (const b of battles) {
    const seen = new Set();
    for (const x of b.weapons) {
      const o = wOf(x.weapon);
      if (!seen.has(x.weapon)) { seen.add(x.weapon); o.battles++; }
      o.unitsFielded += x.units || 0; o.costFielded += x.cost || 0;
      o.shipDamage += x.ship; o.fighterDamage += x.fighter; o.missilesShotDown += x.missiles;
    }
    for (const g of b.groups) for (const [w, n] of Object.entries(g.lostTo || {})) { const o = wOf(w); o.shipsDestroyed += n; o.valueDestroyed += n * worth(g.design); }
  }
  for (const o of Object.values(W)) {
    o.shipDamage = round(o.shipDamage); o.fighterDamage = round(o.fighterDamage); o.shipsDestroyed = Math.round(o.shipsDestroyed * 10) / 10; o.valueDestroyed = round(o.valueDestroyed);
    o.damagePerCreditFielded = o.costFielded ? Math.round((o.shipDamage / o.costFielded) * 1000) / 1000 : null;
    o.valueDestroyedPerCreditFielded = o.costFielded ? Math.round((o.valueDestroyed / o.costFielded) * 1000) / 1000 : null;
  }
  // Per design, all battles: how many fought and died, what they did and what they took.
  const D = {};
  for (const b of battles) for (const g of b.groups) {
    const e = world.designs[g.design];
    const o = (D[g.design] ||= { design: g.design, name: e?.name ?? '?', owner: e?.owner ?? null, cls: e?.cls, fixed: !!e?.fixed, cost: worth(g.design), battles: 0, fielded: 0, lost: 0, kills: 0, valueDestroyed: 0, damageDealt: 0, damageTaken: 0 });
    if (o._last !== b.id) { o._last = b.id; o.battles++; } // a design can be in several groups (fleets) of one battle
    o.fielded += g.n; o.lost += g.n - g.survived;
    o.damageDealt += g.dealt || 0; o.damageTaken += g.taken || 0;
    // What this group destroyed: its side's kills, shared by its share of the side's damage.
    const side = b.groups.filter((x) => x.team === g.team), sideDealt = side.reduce((s, x) => s + (x.dealt || 0), 0);
    if (sideDealt > 0 && g.dealt) {
      const share = g.dealt / sideDealt;
      for (const v of b.groups) if (v.killedBy?.[g.team]) { o.kills += share * v.killedBy[g.team]; o.valueDestroyed += share * v.killedBy[g.team] * worth(v.design); }
    }
  }
  for (const o of Object.values(D)) {
    delete o._last;
    o.kills = Math.round(o.kills * 10) / 10; o.valueDestroyed = round(o.valueDestroyed);
    const spent = o.fielded * o.cost, lostCr = o.lost * o.cost;
    o.valueDestroyedPerCreditLost = lostCr ? Math.round((o.valueDestroyed / lostCr) * 100) / 100 : null;
    o.damageDealtPerCreditFielded = spent ? Math.round((o.damageDealt / spent) * 1000) / 1000 : null;
    o.survivalRate = o.fielded ? Math.round((1 - o.lost / o.fielded) * 1000) / 1000 : null;
  }
  return {
    battles: battles.length,
    weapons: Object.values(W).sort((a, b) => b.costFielded - a.costFielded),
    designs: Object.values(D).sort((a, b) => b.fielded * b.cost - a.fielded * a.cost),
  };
}

/** The whole download: what the world knows now plus every recorded line. */
export function exportBalance(world, lines, extra = {}) {
  const S = world.stats;
  return {
    about: 'Large Space Battles with Friends: balance data. Battles and hourly snapshots from when recording started (recordedSince). See src/world/balance.js for what each field means.',
    version: BALANCE_VERSION, exported: new Date().toISOString(), clock: world.clock, seed: world.seed, ...extra,
    recordedSince: lines[0]?.t ?? null,
    weaponNames: Object.fromEntries(WEAPON_TYPES.map((t) => [t, nameOf(t)])), // records use block type numbers
    players: world.players.map((p, id) => ({ id, name: p.name, bot: !!p.bot, stats: S?.p?.[id] ?? null })),
    galaxyStats: S ? { battles: S.battles, destroyed: S.destroyed, biggest: S.biggest, longest: S.longest } : null,
    summary: summarise(world, lines),
    designs: designCatalogue(world),
    battleLog: (world.log || []).filter((e) => e.battle).map((e) => ({ t: e.t, text: e.text, battle: e.battle })),
    records: lines,
    world, // 18 Dec 2026: the saved game as it stood (for replaying what the admirals would do, and why)
  };
}
