// Version 3.0 research (owner, 7 Dec 2026: "my players want research and early game lasers were way stronger than other
// weapons and doing anything else other than build shipyards would be a bad idea… research that automatically researches a
// tech tree but if players want they can choose what to research next. so when players first start they have access to
// lasers, thrusters, defence blocks and rockets then they have to research point defence… from there they can choose to
// research into economy which will be being able to build housing dome then after that cloning vats then merchant shipyards
// then pirates. on the other side of the research tree it would their choice of auto guns, guided missile, fighter bay then
// their choice of plasma, flak, shield then finally doomsday. when the research automatically chooses it will always choose the
// weapon side of the tree first… randomly… the whole tree should take about 5 days to research with the later items
// researching slower. if something is not researched it should be greyed out and not clickable, you can't build a design that
// already has a weapon that's not researched").
//
// Owner's answers (AskUserQuestion): cannons go in the first weapon tier; militia and the admiral's ready-made ship ignore
// research (bots and defences don't); a late player catches up with what automatic research would have done in the time the
// game has run; times as below (5.3 days in all).
//
// Government (owner, 7 Dec 2026: "my players wanted government types this would be a research after pirates. reduce other
// research times to compensate"): 16 h after Pirates; every other item about 12% shorter (owner chose "cut evenly"), so the
// tree is still 5.3 days (128 h, was 127 h). The governments themselves are in government.js.
//
// Data: world.research = { since, p: { [pid]: { done: { key: game time }, cur: key | null, start, spent: { key: ms }, next } } }.
// `cur` is being researched since `start`, with `spent[cur]` ms done before that (switching keeps progress). It finishes at
// researchEnds(); a 'research' event (dueEvent) then starts `next` if it's open, else the automatic pick. Saves from before
// research have no world.research: everything is open there.

import { BT, BLOCKS } from '../shared/blocks.js';
import { hash32 } from '../shared/rng.js';
import { HOUR_MS } from './rules.js';

/**
 * The tree. tier: weapons 1..4 in order (every item of a tier opens the next one), economy is a chain. blocks: what it unlocks
 * in the designers. Times in hours of game time.
 */
export const TECHS = [
  { key: 'pd', name: 'Point defence', side: 'core', tier: 0, hours: 2.25, needs: [], blocks: [BT.PD], what: 'Anti-missile point defence: the answer to rocket fleets.' },
  { key: 'cannon', name: 'Cannons', side: 'weapons', tier: 1, hours: 5, needs: ['pd'], blocks: [BT.CANNON], what: 'Cannons: explosive shells, the main damage dealer.' },
  { key: 'auto', name: 'Auto guns', side: 'weapons', tier: 1, hours: 5, needs: ['pd'], blocks: [BT.AUTO], what: 'Auto guns: short range, very fast fire.' },
  { key: 'guided', name: 'Guided missiles', side: 'weapons', tier: 1, hours: 5, needs: ['pd'], blocks: [BT.GUIDED], what: 'Guided missile launchers: missiles that steer.' },
  { key: 'bay', name: 'Fighter bays', side: 'weapons', tier: 1, hours: 5, needs: ['pd'], blocks: [BT.BAY], what: 'Fighter bays: carriers launching fighters.' },
  { key: 'plasma', name: 'Plasma cannons', side: 'weapons', tier: 2, hours: 9.5, needs: ['cannon', 'auto', 'guided', 'bay'], blocks: [BT.LANCE], what: 'Plasma cannons: bolts that carve through ships.' },
  { key: 'flak', name: 'Flak cannons', side: 'weapons', tier: 2, hours: 9.5, needs: ['cannon', 'auto', 'guided', 'bay'], blocks: [BT.FLAK], what: 'Flak cannons: bursts that shred fighters and light ships.' },
  { key: 'shield', name: 'Shield generators', side: 'weapons', tier: 2, hours: 9.5, needs: ['cannon', 'auto', 'guided', 'bay'], blocks: [BT.SHIELD], what: 'Shield generators: a regenerating shield for big ships.' },
  { key: 'horror', name: 'Horror pods', side: 'weapons', tier: 2, hours: 9.5, needs: ['cannon', 'auto', 'guided', 'bay'], blocks: [BT.HORROR], what: 'Interdimensional horror pods: when destroyed they burst and let loose a horror that attacks every fleet.' }, // owner, 8 Dec 2026: tier 2
  { key: 'doomsday', name: 'Doomsday Rift Engine', side: 'weapons', tier: 3, hours: 19.25, needs: ['plasma', 'flak', 'shield', 'horror'], blocks: [BT.RIFT], what: 'The Doomsday Interdimensional Rift Engine superweapon.' },
  { key: 'dome', name: 'Biosphere domes', side: 'economy', tier: 1, hours: 3.25, needs: ['pd'], blocks: [], what: 'Buy biosphere domes on your worlds (each makes the air, water and food for more citizens).' },
  { key: 'vats', name: 'Cloning vats', side: 'economy', tier: 2, hours: 6.5, needs: ['dome'], blocks: [BT.CLONE], what: 'Buy cloning vats on your worlds, and the cloning vats block for merchant ships.' },
  { key: 'merchant', name: 'Merchant shipyards', side: 'economy', tier: 3, hours: 9.75, needs: ['vats'], blocks: [BT.CARGO], what: 'Merchant shipyards, trade routes and the cargo hold block.' },
  { key: 'pirates', name: 'Pirates', side: 'economy', tier: 4, hours: 13, needs: ['merchant'], blocks: [], what: 'Hire pirate fleets.' },
  { key: 'gov', name: 'Government', side: 'economy', tier: 5, hours: 16, needs: ['pirates'], blocks: [], what: 'Choose how your empire is run: Commonwealth, Purist Regime or Liberation Front.' },
];
export const TECH = Object.fromEntries(TECHS.map((t) => [t.key, t]));
/** Every research in the tree, in hours: 128 = 5.3 days (owner, 8 Dec 2026: horror pods added 10.5 h, Government kept at 16 h, every other time cut ~8.6% to keep 5.3 days). */
export const RESEARCH_HOURS = TECHS.reduce((s, t) => s + t.hours, 0);
/** Block type → the research that unlocks it (blocks not listed are open from the start). */
export const BLOCK_TECH = {};
for (const t of TECHS) for (const b of t.blocks) BLOCK_TECH[b] = t.key;

// Government units (owner, 11 Dec 2026: "I want a government choice to be permanent and I'll give each of them an extra
// unit"): a block only players with that government can build. Read straight from world.gov here (government.js imports this
// file). Like research, only in galaxies with research; militia and saves without research can use anything.
export const GOV_BLOCKS = { [BT.ANGEL]: 'commonwealth', [BT.DRAGON]: 'liberation', [BT.WITCH]: 'purist' };
const GOV_NAMES = { commonwealth: 'Commonwealth', purist: 'Purist Regime', liberation: 'Liberation Front' };
const govNow = (world, pid) => { const g = world.gov?.[pid]; return !g ? null : g.next && world.clock >= g.at ? g.next : g.cur; };
/** May `pid` build block type b as far as governments go? */
export function govBlockOk(world, pid, b) {
  const k = GOV_BLOCKS[b];
  if (!k || !world?.research || pid === null || pid === undefined || pid < 0) return true;
  return govNow(world, pid) === k;
}
/** What the designer shows for a locked block: a research's name, or "gov:<government>" for a government's unit. */
export function lockName(b) { return GOV_BLOCKS[b] ? `gov:${GOV_NAMES[GOV_BLOCKS[b]]}` : TECH[BLOCK_TECH[b]]?.name ?? '?'; }

export const researchOn = (world) => !!world?.research;
const R = (world, pid) => world.research?.p?.[pid] ?? null;

/** Has `pid` researched `key`? Always true with no research (old saves) and for militia (pid null). */
export function hasTech(world, pid, key) {
  if (!world?.research || pid === null || pid === undefined || pid < 0) return true;
  const r = R(world, pid);
  return !r || r.done[key] != null;
}

/** Can `pid` start researching `key` now (not done, everything it needs is)? */
export function techOpen(world, pid, key) {
  const r = R(world, pid), t = TECH[key];
  return !!(r && t && r.done[key] == null && t.needs.every((n) => r.done[n] != null));
}

/** Block types `pid` can't use yet (a Set; empty with no research). */
export function lockedBlocks(world, pid) {
  const s = new Set();
  if (!world?.research) return s;
  for (const [b, key] of Object.entries(BLOCK_TECH)) if (!hasTech(world, pid, key)) s.add(Number(b));
  for (const b of Object.keys(GOV_BLOCKS)) if (!govBlockOk(world, pid, Number(b))) s.add(Number(b));
  return s;
}

/** The research a design still needs before `pid` may build it (list of tech keys, in tree order). */
export function missingTechs(world, pid, design) {
  if (!world?.research || !design?.cells) return [];
  const need = new Set();
  for (const c of design.cells) { const k = BLOCK_TECH[c]; if (k && !hasTech(world, pid, k)) need.add(k); }
  return TECHS.filter((t) => need.has(t.key)).map((t) => t.key);
}

/** Why `pid` can't build this design yet, or null. */
export function researchProblem(world, pid, design) {
  const g = govProblem(world, pid, design);
  if (g) return g;
  const m = missingTechs(world, pid, design);
  if (!m.length) return null;
  return `Not researched yet: ${m.map((k) => TECH[k].name).join(', ')}. Research ${m.length > 1 ? 'them' : 'it'} first (Research button).`;
}

/** Why `pid` can't build this design for its government's units, or null (short: "Commonwealth only: …"). */
export function govProblem(world, pid, design) {
  if (!world?.research || !design?.cells) return null;
  const bad = new Set();
  for (const c of design.cells) if (GOV_BLOCKS[c] && !govBlockOk(world, pid, c)) bad.add(c);
  if (!bad.size) return null;
  return [...bad].map((b) => `${BLOCKS[b].name}: ${GOV_NAMES[GOV_BLOCKS[b]]} only (your government decides it, Research window).`).join(' ');
}

/** Why `pid` can't do something that needs research `key`, or null. */
export function needTech(world, pid, key) {
  return hasTech(world, pid, key) ? null : `Research ${TECH[key].name} first (Research button).`;
}

// ---------------------------------------------------------------- timing

const total = (key) => TECH[key].hours * HOUR_MS;
const strHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; };

/** Game time the current research of `pid` finishes (Infinity if none). */
export function researchEnds(world, pid) {
  const r = R(world, pid);
  if (!r || !r.cur) return Infinity;
  return r.start + total(r.cur) - (r.spent[r.cur] || 0);
}

/** How far `pid` is with research `key` at game time t: ms done (0..total). */
export function techProgress(world, pid, key, t = world.clock) {
  const r = R(world, pid);
  if (!r) return 0;
  if (r.done[key] != null) return total(key);
  let ms = r.spent[key] || 0;
  if (r.cur === key) ms += Math.max(0, t - r.start);
  return Math.min(total(key), ms);
}

/**
 * The automatic pick (owner: "it will always choose the weapon side of the tree first… randomly"): weapons (point defence,
 * then each tier) before economy, in an order fixed per game and player, so the page and the server agree.
 */
export function autoPick(world, pid, done) {
  const open = TECHS.filter((t) => done[t.key] == null && t.needs.every((n) => done[n] != null));
  if (!open.length) return null;
  const rank = (t) => (t.side === 'economy' ? 1 : 0) * 1e3 + t.tier * 10 + hash32((world.seed * 7919 + pid * 104729 + strHash(t.key)) | 0) / 4294967296;
  return open.reduce((a, b) => (rank(b) < rank(a) ? b : a)).key;
}

/**
 * Everything still to research on the way to `key` (owner, 10 Dec 2026: "can select any research to research… if i want trade
 * and the game just started i can just select that research it will research previous researches until it researches trade"):
 * `key` and every item it needs, directly or further back, not done yet. A Set of keys.
 */
export function researchPath(world, pid, key, done = R(world, pid)?.done ?? {}) {
  const out = new Set(), todo = [key];
  while (todo.length) {
    const k = todo.pop();
    if (!TECH[k] || done[k] != null || out.has(k)) continue;
    out.add(k); todo.push(...TECH[k].needs);
  }
  return out;
}

/** The item to research now on the way to `key`: one that's open, in the automatic order (so weapons tiers fill the same way). */
export function stepToward(world, pid, key, done = R(world, pid)?.done ?? {}) {
  const path = researchPath(world, pid, key, done);
  if (!path.size) return null;
  const rank = (t) => t.tier * 10 + hash32((world.seed * 7919 + pid * 104729 + strHash(t.key)) | 0) / 4294967296;
  const open = TECHS.filter((t) => path.has(t.key) && t.needs.every((n) => done[n] != null));
  return open.length ? open.reduce((a, b) => (rank(b) < rank(a) ? b : a)).key : null;
}

// `next` is the player's pick (a goal). If it isn't open yet, research works its way there: each item it still needs, then it.
function startNext(world, pid) {
  const r = R(world, pid);
  let key = null;
  if (r.next && r.done[r.next] == null) key = stepToward(world, pid, r.next);
  if (!key || key === r.next) r.next = null;
  key ??= autoPick(world, pid, r.done);
  r.cur = key; r.start = world.clock;
}

/** A blank research record for a player at game time t, researching the first item. */
function blank(world, pid) {
  return { done: {}, cur: null, start: world.clock, spent: {}, next: null };
}

/** New games (createWorld): everyone starts researching. */
export function setupResearch(world) {
  world.research = { since: world.clock, p: {} };
  for (const pl of world.players) { world.research.p[pl.id] = blank(world, pl.id); startNext(world, pl.id); }
}

/**
 * A late player (owner: "catch up to the game's age"): they get what automatic research would have finished in the time the
 * game has run, and are part way through the next item.
 */
export function addLateResearch(world, pid) {
  if (!world.research) return;
  const r = (world.research.p[pid] = blank(world, pid));
  let left = Math.max(0, world.clock - (world.research.since ?? world.clock)), t = world.research.since ?? world.clock;
  for (let guard = 0; guard < TECHS.length + 1; guard++) {
    const key = autoPick(world, pid, r.done);
    if (!key) break;
    if (total(key) > left) { r.spent[key] = left; break; }
    left -= total(key); t += total(key); r.done[key] = t;
  }
  startNext(world, pid);
}

/** The next research to finish at or before t: { kind: 'research', player, at }, or null. */
export function researchDue(world, t) {
  if (!world.research) return null;
  let ev = null;
  for (const pl of world.players) {
    if (pl.eliminated) continue;
    const at = researchEnds(world, pl.id);
    if (at <= t && (!ev || at < ev.at)) ev = { kind: 'research', player: pl.id, at };
  }
  return ev;
}

/** The research event: `pid`'s current item is done; the next one starts. Returns the key finished. */
export function finishResearch(world, pid) {
  const r = R(world, pid);
  if (!r || !r.cur) return null;
  const key = r.cur;
  r.done[key] = world.clock;
  delete r.spent[key];
  startNext(world, pid);
  return key;
}

/**
 * The player picks what to research (owner: "if players want they can choose what to research next"; 10 Dec 2026: any item,
 * whatever it needs first). now = true: switch at once (progress on the one left is kept) to it, or, if it needs research first,
 * to the first item on the way (staying on the current one if that is on the way); now = false: start on it when the current
 * one is done. Either way an item that needs research first stays the pick (`next`) and the items it needs come first, by
 * themselves. Returns { ok, error? }.
 */
export function chooseResearch(world, pid, key, now = true) {
  if (!world.research) return { ok: false, error: 'This galaxy has no research (it was started before version 3 research).' };
  const r = R(world, pid);
  if (!r) return { ok: false, error: 'No such player.' };
  if (world.players[pid]?.eliminated) return { ok: false, error: 'You are out of the game.' };
  if (key === null) { r.next = null; return { ok: true }; }
  const t = TECH[key];
  if (!t) return { ok: false, error: 'Unknown research.' };
  if (r.done[key] != null) return { ok: false, error: `${t.name} is already researched.` };
  if (r.cur === key) { if (r.next === key) r.next = null; return { ok: true }; }
  if (!now) { r.next = key; return { ok: true }; }
  const path = researchPath(world, pid, key);
  const step = r.cur && path.has(r.cur) ? r.cur : stepToward(world, pid, key);
  r.next = step === key ? null : key;
  if (step !== r.cur) {
    if (r.cur) r.spent[r.cur] = (r.spent[r.cur] || 0) + Math.max(0, world.clock - r.start);
    r.cur = step; r.start = world.clock;
  }
  return { ok: true };
}

/** How long research toward `key` still takes for `pid` from game time t (ms), the current item's progress included. */
export function pathLeft(world, pid, key, t = world.clock) {
  let ms = 0;
  for (const k of researchPath(world, pid, key)) ms += total(k) - techProgress(world, pid, k, t);
  return ms;
}

/** Everything about `pid`'s research for the page: per tech { key, state: 'done'|'cur'|'next'|'open'|'locked', ms, total }. */
export function researchView(world, pid, t = world.clock) {
  const r = R(world, pid);
  if (!r) return null;
  const path = r.next ? researchPath(world, pid, r.next) : new Set(); // on the way to the player's pick
  return {
    cur: r.cur, next: r.next, ends: researchEnds(world, pid), nextLeft: r.next ? pathLeft(world, pid, r.next, t) : 0,
    techs: TECHS.map((x) => ({
      ...x, total: total(x.key), ms: techProgress(world, pid, x.key, t), doneAt: r.done[x.key] ?? null, path: path.has(x.key),
      left: r.done[x.key] != null ? 0 : pathLeft(world, pid, x.key, t),
      state: r.done[x.key] != null ? 'done' : r.cur === x.key ? 'cur' : r.next === x.key ? 'next' : techOpen(world, pid, x.key) ? 'open' : 'locked',
    })),
  };
}
