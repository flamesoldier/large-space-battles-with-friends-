// Turns a fleet arriving at a defended world into a Battle scenario for src/sim/battle.js, and
// reads the finished Battle back into ship counts.
//
// The attacking fleet is team 0 and comes in from the left; every defending stack (the world's
// owner, its allies, or militia on an unclaimed world) is team 1, holding around the world.
// Ships are spawned in group order, so ship k of the scenario is Battle entity k, and each
// group's survivors are counted over its index range.
//
// A ship survives if it still has its hub, guns or not (26 Dec 2026, FIGHT_ON in battle.js; the same rule the
// designer's test battle uses for "lost"). Survivors come back at full strength: there is no
// damage carried between battles yet.

import { mulberry32 } from '../shared/rng.js';
import { assignSpots } from './defenceLayout.js';
import { BLOCKS, BT } from '../shared/blocks.js';
import { stillArmed as armedShip } from '../sim/battle.js';

/**
 * groups: [{ side: 0 | 1, team?, owner, design (world design id), n }]
 * designOf(id) → decoded design.
 * opts (free-for-all, optional): { teams, campOf: camp index per team, camps, guestCamps, layout,
 * campHostile: [[campA, campB], …] at war } where camp 0 holds the world, guestCamps are its owner's
 * allies and the rest attackers. Without
 * opts, team = side and side 0 attacks side 1, as before.
 * Returns { designs, ships, groups (with start), seed, teams }.
 */
const CAMP_GAP = 200; // blocks between neighbouring camps' nearest ships at the start (3+ camps)

// A battle too big to work out is fought smaller (owner, 27 Dec 2026: "The actual solution will be to reduce numbers of both sizes so
// the ratio is the same but the fight can resolve"). Its size is its load: every ship's blocks + SHIP_LOAD a ship (a thousand small
// ships cost the server about what 0.9M blocks of giants do, by his own battles' times). Past opts.maxLoad every side's ships are
// divided by the same number (scale = load / maxLoad) and readBattle multiplies what happened back up.
export const SHIP_LOAD = 900;
const BLOCKS_OF = new WeakMap();
function designLoad(d) {
  let n = BLOCKS_OF.get(d);
  if (n === undefined) { n = 0; for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) n++; BLOCKS_OF.set(d, n); }
  return n + SHIP_LOAD;
}
/** The load of a battle between these groups (see SHIP_LOAD). */
export function battleLoad(groups, designOf) {
  let load = 0;
  for (const g of groups) if (g.n > 0) load += g.n * designLoad(designOf(g.design));
  return load;
}
/** A design's credit value (every block at full price, as Battle's worth). */
const VALUE_OF = new WeakMap();
function designValue(d) {
  let v = VALUE_OF.get(d);
  if (v === undefined) { v = 0; for (let i = 0; i < d.cells.length; i++) if (d.cells[i]) v += BLOCKS[d.cells[i]]?.cost || 0; VALUE_OF.set(d, (v = Math.max(1, v))); }
  return v;
}
const ROUND_UP_KEEP = 0.5; // paying for designs rounded up to one ship never costs a side's others more than this share of theirs
/**
 * How many of each group fight when the battle is scaled down: null if it is small enough, else { scale, m: [per group] }.
 * Every design on a side gets n / scale ships, rounded (all its stacks together, then shared out over them). An admiral's own ship
 * always fights. Every side has at least one ship.
 * Rounded up to one and paid for (28 Dec 2026, owner: "It would be good to round up a bit more and remove other ships to pay for it"):
 * a design that rounds to none sends one after all, defences first, then the cheapest, while the side can pay for it; the side's other
 * designs then all send fewer in the same proportion (never none, never under ROUND_UP_KEEP of their share), so the side is worth its
 * real value / scale, as near as whole ships allow. A design still left out shares its side's fate (readBattle).
 */
export function scaleGroups(groups, designOf, maxLoad) {
  if (!(maxLoad > 0)) return null;
  const load = battleLoad(groups, designOf);
  if (load <= maxLoad) return null;
  const scale = load / maxLoad, m = groups.map((g) => (g.flag && g.n > 0 ? g.n : 0)), sides = new Map();
  groups.forEach((g, i) => {
    if (!(g.n > 0)) return;
    const t = g.team ?? g.side, v = designValue(designOf(g.design));
    let S = sides.get(t);
    if (!S) sides.set(t, (S = { value: 0, flags: 0, kinds: new Map() }));
    S.value += (g.n * v) / scale;
    if (g.flag) { S.flags += g.n * v; return; }
    const key = `${g.design}|${g.fixed ? 1 : 0}`;
    let K = S.kinds.get(key);
    if (!K) S.kinds.set(key, (K = { n: 0, v, fixed: !!g.fixed, at: [], k: 0 }));
    K.n += g.n; K.at.push(i);
  });
  for (const S of sides.values()) {
    const kinds = [...S.kinds.values()], many = kinds.filter((K) => Math.round(K.n / scale) > 0), few = kinds.filter((K) => Math.round(K.n / scale) === 0);
    few.sort((a, b) => b.fixed - a.fixed || a.v - b.v);
    // The others at f of their numbers: the f that brings the side nearest its value.
    let spent = S.flags;
    const at = (K, f) => Math.max(1, Math.min(K.n, Math.round((K.n / scale) * f)));
    const worth = (f) => many.reduce((a, K) => a + at(K, f) * K.v, spent);
    for (const K of few) if (worth(ROUND_UP_KEEP) + K.v <= S.value) { spent += K.v; K.k = 1; }
    let lo = ROUND_UP_KEEP, hi = 1.1;
    for (let q = 0; q < 40; q++) { const f = (lo + hi) / 2; if (worth(f) <= S.value) lo = f; else hi = f; }
    const f = Math.abs(worth(hi) - S.value) < Math.abs(worth(lo) - S.value) ? hi : lo;
    for (const K of many) K.k = at(K, f);
    if (!S.flags && kinds.length && !kinds.some((K) => K.k > 0)) kinds.reduce((a, K) => (K.n * K.v > a.n * a.v ? K : a)).k = 1;
    for (const K of kinds) { // shared out over its stacks
      let n = 0, done = 0;
      for (const i of K.at) { n += groups[i].n; const upTo = Math.round((n * K.k) / K.n); m[i] = upTo - done; done = upTo; }
    }
  }
  return { scale, m };
}

export function makeBattleScenario(groups, designOf, seed, opts = null) {
  const r = mulberry32(seed * 7703 + 11);
  const designs = [], index = new Map();
  const out = [], ships = [], fixedInfo = new Map(); // fixed ship → { wid, owner }, for arranged defences
  // A battle too big to work out: fewer ships of every group (g.m of its g.n), laid out below as the smaller fleets they are: as
  // close together as ships always start, so each still has as many friends and enemies round it as in the whole battle (27 Dec
  // 2026). (Tried: every ship given its place in the whole battle and the ones not fighting taken out, so the fleets were as wide
  // as really, only thinner. "please?" at 1/2.5 then took the full 15 minutes to clear its own horrors and kept 107 of 241 ships;
  // laid out close it took 549 s and kept 175; the whole battle on the live server 508 s and 162.)
  // 28 Dec 2026: no longer, unless opts.shrink: a battle past maxLoad is fought whole, every ship there, by the second resolver
  // (src/sim/fleet.js). Its scenario only lists the groups (no `ships`: hundreds of thousands of them, planned again for every order);
  // placeWhole() gives every ship its place where the battle is fought.
  if (opts?.maxLoad > 0 && !opts.shrink && battleLoad(groups, designOf) > opts.maxLoad) return wholeScenario(groups, designOf, seed, opts);
  const scaled = scaleGroups(groups, designOf, opts?.maxLoad);
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    if (g.n <= 0) continue;
    // An admiral's own stance / start position (18 Dec 2026): the same design again with those, so ships sharing it keep theirs.
    const key = g.stance || g.place ? `${g.design}|${g.stance || ''}|${g.place || ''}` : g.design;
    if (!index.has(key)) {
      index.set(key, designs.length);
      const d = designOf(g.design);
      designs.push(key === g.design ? d : { ...d, ...(g.stance ? { stance: g.stance } : {}), ...(g.place ? { place: g.place } : {}) });
    }
    const team = g.team ?? g.side;
    const m = scaled ? scaled.m[gi] : g.n;
    out.push(scaled ? { ...g, team, start: ships.length, m } : { ...g, team, start: ships.length });
    for (let k = 0; k < m; k++) {
      if (!g.fixed) {
        const sh = g.flag ? { design: index.get(key), team, flag: true } : g.merchant ? { design: index.get(key), team, cargo: true } : { design: index.get(key), team };
        if (g.dmgK) { sh.dmgK = g.dmgK; sh.hpK = g.hpK; } // 3.0: an admiral's bonus for his own fleet (world.js admiralBonus)
        ships.push(sh);
        continue;
      }
      const sh = { design: index.get(key), team, fixed: true };
      fixedInfo.set(sh, { wid: g.design, owner: g.owner });
      ships.push(sh);
    }
  }
  // Camps: where each team starts. Two sides: attackers (camp 1) on the left, defenders (camp 0)
  // on the right. More: still two sides, the world's and the attackers', each camp in a spot of its own
  // (campSides / lineUp below).
  const nCamps = opts ? Math.max(1, opts.camps) : 2;
  const campOf = (team) => (opts ? opts.campOf[team] : team === 0 ? 1 : 0);
  // Defences (fixed) stand in rows at the world (owner, Nov 2026: rows, not a circle), facing
  // the attackers: one block of rows per attacking camp, the defences shared out between them.
  // Biggest in the back row by the world, smaller ones in front, with gaps to shoot through. They can never turn in battle.
  // Every fleet then starts clear of the rows. No random draws, so battles without defences start
  // exactly as before.
  // Camps of the owner's own allies (opts.guestCamps: allied with the owner but at war with another
  // defender, so they start apart) get no rows of defences facing them.
  const guests = new Set(opts?.guestCamps || []);
  let rowCamps = [];
  for (let c = 1; c < nCamps; c++) if (!guests.has(c)) rowCamps.push(c);
  if (!rowCamps.length) for (let c = 1; c < nCamps; c++) rowCamps.push(c);
  const fixedShips = ships.filter((s) => s.fixed);
  // Defences the world's owner has arranged (opts.layout = layoutAt(world, P), owner, 20 Nov 2026) stand where
  // they were put; the rest go in the usual rows, outside the arranged ones.
  const { placed, loose } = assignSpots(fixedShips, (sh) => fixedInfo.get(sh), opts?.layout);
  const done = (scen) => { if (scaled) scen.scale = scaled.scale; return scen; };
  // Each camp's fleet layout first, in the same order and with the same random draws as always:
  // attackers first, the world's camp last.
  const order = [];
  for (let c = 1; c < nCamps; c++) order.push(c);
  order.push(0);
  const evenAngle = (camp) => (nCamps <= 1 ? 0 : (2 * Math.PI * camp) / nCamps);
  // Three or more camps: which side of the world each camp starts on (+1 the world's side, −1 the attackers'),
  // worked out before the fleets are laid out (a camp's top wing depends on which way it faces).
  const lists = new Map();
  for (const camp of order) {
    const list = ships.filter((s) => campOf(s.team) === camp && !s.fixed);
    if (list.length) lists.set(camp, list);
  }
  const sides = nCamps > 2 ? campSides(nCamps, lists, designs, guests, opts?.campHostile, fixedShips.length > 0) : null;
  const camps = new Map();
  for (const camp of order) {
    const list = lists.get(camp);
    if (!list) continue;
    // k: which way the fleet's random spread goes sideways (kept from the even layout, so two-sided
    // battles start exactly as before). Top / Bottom flank positions come out the same either way.
    const k = sides ? sides.side.get(camp) : Math.cos(evenAngle(camp)) < 0 ? -1 : 1;
    const spots = fleetSpots(list.map((s) => designs[s.design]), r, k);
    camps.set(camp, { list, spots, k });
  }
  if (sides) {
    lineUp(sides, camps, designs, fixedShips, placed, loose);
    return done({ designs, ships, groups: out, seed, teams: opts ? opts.teams : 2 });
  }
  // Two camps: head on, 220 out (as always).
  const angle = new Map();
  for (let c = 0; c < nCamps; c++) angle.set(c, evenAngle(c));
  // Defences (fixed) stand in rows at the world, one block of rows facing each attacking camp.
  const attackAngles = rowCamps.length ? rowCamps.map((c) => angle.get(c)) : [Math.PI];
  layoutDefences(loose, designs, attackAngles, nCamps, placed, null);
  for (const camp of order) {
    const C = camps.get(camp);
    if (!C) continue;
    const { list, spots, k } = C;
    const phi = angle.get(camp);
    const c = Math.cos(phi), sn = Math.sin(phi);
    const clear = Math.max(220, defenceReach(fixedShips, designs, phi) + 60);
    list.forEach((s, i) => {
      const { depth, across } = spots[i];
      const along = clear + depth;
      s.x = c * along - k * sn * across; s.y = sn * along + k * c * across;
      s.a = (phi + Math.PI) % (2 * Math.PI); // facing the world
    });
  }
  return done({ designs, ships, groups: out, seed, teams: opts ? opts.teams : 2 });
}

/** Ships in a scenario that fight, and how many of them a team has. */
export const shipsIn = (B) => (B.whole ? B.groups.reduce((a, g) => a + g.n, 0) : B.ships.length);
export const teamShips = (B, t) => (B.whole ? B.groups.reduce((a, g) => a + (g.team === t ? g.n : 0), 0) : B.ships.filter((s) => s.team === t).length);

/** A battle fought whole (see makeBattleScenario): { whole, designs, di (each group's design), groups (with start), lay, seed, teams }. */
function wholeScenario(groups, designOf, seed, opts) {
  const designs = [], index = new Map(), out = [], di = [];
  let start = 0;
  for (const g of groups) {
    if (!(g.n > 0)) continue;
    const key = g.stance || g.place ? `${g.design}|${g.stance || ''}|${g.place || ''}` : g.design;
    if (!index.has(key)) { index.set(key, designs.length); const d = designOf(g.design); designs.push(key === g.design ? d : { ...d, ...(g.stance ? { stance: g.stance } : {}), ...(g.place ? { place: g.place } : {}) }); }
    out.push({ ...g, team: g.team ?? g.side, start }); di.push(index.get(key)); start += g.n;
  }
  const { campOf, camps, guestCamps, layout } = opts;
  return { whole: 1, designs, di, ships: [], groups: out, seed, teams: opts.teams || 2, lay: { campOf, camps, guestCamps, layout } };
}

/**
 * Every ship's place in a battle fought whole: { n, x, y, a, design, team, fixed, flag, cargo, dmgK, hpK } (typed arrays by ship number).
 * The same picture as a normal battle, worked out in a moment for any number of ships: the world's side on the right behind its
 * defences, the attackers on the left, camps on one side above each other. Each fleet is a wide block of columns, Front ones first,
 * Back ones last, flanks on their wings, every ship with room of its own.
 */
export function placeWhole(scen) {
  const G = scen.groups, n = shipsIn(scen), D = scen.designs, L = scen.lay, rnd = mulberry32(scen.seed * 7703 + 11);
  const o = { n, x: new Float32Array(n), y: new Float32Array(n), a: new Float32Array(n), design: new Uint16Array(n), team: new Uint8Array(n), fixed: new Uint8Array(n), flag: new Uint8Array(n), cargo: new Uint8Array(n), dmgK: new Float32Array(n), hpK: new Float32Array(n) };
  const campOf = (t) => L.campOf?.[t] ?? (t === 0 ? 1 : 0), camps = new Map(), fixed = [], info = new Map(), val = new Map();
  G.forEach((g, gi) => {
    const d = scen.di[gi], c = campOf(g.team);
    if (!camps.has(c)) { camps.set(c, []); val.set(c, 0); }
    val.set(c, val.get(c) + g.n * designValue(D[d]));
    for (let k = g.start; k < g.start + g.n; k++) {
      o.design[k] = d; o.team[k] = g.team; if (g.flag) o.flag[k] = 1; if (g.merchant) o.cargo[k] = 1; o.dmgK[k] = g.dmgK || 1; o.hpK[k] = g.hpK || 1;
      if (g.fixed) { o.fixed[k] = 1; const sh = { design: d, k }; info.set(sh, { wid: g.design, owner: g.owner }); fixed.push(sh); } else camps.get(c).push(k);
    }
  });
  const guests = new Set(L.guestCamps || []), { placed, loose } = assignSpots(fixed, (sh) => info.get(sh), L.layout);
  layoutDefences(loose, D, [Math.PI], 2, placed, null);
  for (const sh of fixed) { o.x[sh.k] = sh.x; o.y[sh.k] = sh.y; o.a[sh.k] = sh.a; }
  for (const sd of [1, -1]) {
    let mine = [...camps.keys()].filter((c) => (c === 0 || guests.has(c) ? 1 : -1) === sd && camps.get(c).length).sort((a, b) => (b === 0) - (a === 0) || val.get(b) - val.get(a) || a - b);
    const near = scen.ambush0 ? scen.ambush0 / 2 : Math.max(sd > 0 && placed.length ? 60 : 220, defenceReach(fixed, D, sd > 0 ? 0 : Math.PI) + 60);
    let up = 0, down = 0;
    mine.forEach((c, q) => {
      const list = camps.get(c), B = blockOf(list.map((k) => D[o.design[k]]), rnd), half = B.half + 60;
      const mid = q === 0 ? 0 : up <= down ? up + half + CAMP_GAP : -(down + half + CAMP_GAP);
      if (q === 0) up = down = half; else if (mid > 0) up = mid + half; else down = -mid + half;
      list.forEach((k, j) => { o.x[k] = sd * (near + B.depth[j]); o.y[k] = mid + sd * B.across[j]; o.a[k] = sd > 0 ? Math.PI : 0; });
    });
  }
  return o;
}
/** One fleet's block of columns for placeWhole: { depth, across } a ship, half = half its width. */
function blockOf(ds, rnd) {
  const n = ds.length, GAP = n > 20000 ? 22 : 40, depth = new Float32Array(n), across = new Float32Array(n);
  let area = 0; for (const d of ds) area += (d.w + GAP) * (d.h + GAP);
  const wide = Math.max(300, Math.sqrt(area * (n > 20000 ? 7 : n > 5000 ? 4 : 2.5))), rank = { front: 0, middle: 2, back: 3 }, parts = { body: [], top: [], bottom: [] };
  for (let i = 0; i < n; i++) (parts[ds[i].place] || parts.body).push(i);
  let half = 0;
  const lay = (list, from, width) => { // columns of ships of about one size, the columns of a rank in any order
    list.sort((a, b) => (rank[ds[a].place] ?? 1) - (rank[ds[b].place] ?? 1) || ds[b].w * ds[b].h - ds[a].w * ds[a].h || a - b);
    const cols = [];
    for (let q = 0; q < list.length;) { const rk = rank[ds[list[q]].place] ?? 1, w0 = ds[list[q]].w, col = { rk, w: 0, h: 0, at: [], key: 0 }; while (q < list.length && col.h < width && (rank[ds[list[q]].place] ?? 1) === rk && ds[list[q]].w > w0 * 0.5) { const d = ds[list[q]]; col.w = Math.max(col.w, d.w); col.h += d.h + GAP; col.at.push(list[q++]); } col.key = rk + rnd() * 0.9; cols.push(col); }
    cols.sort((a, b) => a.key - b.key);
    let x = 0;
    for (const C of cols) {
      const slack = Math.max(0, width - C.h) / C.at.length; let y = from + (width - C.h - slack * C.at.length) / 2;
      for (let q = C.at.length - 1; q > 0; q--) { const j = (rnd() * (q + 1)) | 0, t = C.at[q]; C.at[q] = C.at[j]; C.at[j] = t; }
      for (const i of C.at) { const h = ds[i].h + GAP + slack; depth[i] = x + C.w / 2 + (rnd() - 0.5) * GAP * 0.8; across[i] = y + h / 2 + (rnd() - 0.5) * (GAP * 0.8 + slack * 0.6); y += h; half = Math.max(half, Math.abs(across[i])); }
      x += C.w + GAP;
    }
  };
  const room = (L) => { let v = 0, h = 0; for (const i of L) { v += (ds[i].w + GAP) * (ds[i].h + GAP); h = Math.max(h, ds[i].h); } return [v, h]; }; // (by the room its ships need, so a wing of small ships isn't a long thin line)
  const fit = (L, k, few) => { if (!L.length) return 0; const [v, h] = room(L); return Math.max(few, h + GAP, Math.min(wide * k, Math.sqrt(v * (k < 1 ? 2.5 : 5)))); };
  const share = (L) => fit(L, 0.6, 200), w = fit(parts.body, 1, 200), wt = share(parts.top), wb = share(parts.bottom);
  lay(parts.body, -w / 2, w); lay(parts.top, w / 2 + 120, wt); lay(parts.bottom, -w / 2 - 120 - wb, wb);
  return { depth, across, half };
}

// Three or more camps (owner, 2 Dec 2026: "the largest attacker (by cost) and world defender should always
// face each other as they would in a 1v1 and allies and enemies put around them… if all enemies could be
// placed as much as they can from the same angle"; his Lyradis battle b17006: flamesoldier's fleet, there
// to help the defender, took a slot round the circle, so BigDogSpaceBoiz came in at an angle and missed the
// way Ophelia's defences were built to be attacked). Before this every camp had its own slice of a circle
// round the world (26 and 29 Nov 2026). Now the battle is laid out like a two-sided one: the world's side on
// the right (the holder's fleet behind its defences, the holder's allies beside it), every attacker on the
// left facing it, the biggest attacker by value in the middle, its allies beside it and players at war with
// both further out round the world, turned to face it (each within FLANK_MAX of head on). Two camps at war on the same side start on opposite sides of their middle
// camp if they can, and always CAMP_GAP apart; allies ALLY_GAP apart.
const ALLY_GAP = 80, FLANK_MAX = (80 * Math.PI) / 180, FLANK_STEP = Math.PI / 360; // how far off head on an attacker may start, tried in 0.5° steps

/** Which side each camp starts on: { side: Map camp → +1 (world's side) | −1, mid: { 1: camp, −1: camp }, hostile(a, b) }. */
function campSides(nCamps, lists, designs, guests, campHostile, anyDefences) {
  const pairs = new Set((campHostile || []).map(([a, b]) => (Math.min(a, b) << 8) | Math.max(a, b)));
  // Without a list (tools, tests): everyone at war except the world's camp and its guests.
  const hostile = campHostile ? (a, b) => a !== b && pairs.has((Math.min(a, b) << 8) | Math.max(a, b))
    : (a, b) => a !== b && !((a === 0 || guests.has(a)) && (b === 0 || guests.has(b)));
  const cost = new Map();
  const valueOf = (camp) => {
    let v = 0;
    for (const s of lists.get(camp) || []) {
      let c = cost.get(s.design);
      if (c === undefined) { c = 0; const cells = designs[s.design].cells; for (let i = 0; i < cells.length; i++) if (cells[i]) c += BLOCKS[cells[i]].cost; cost.set(s.design, c); }
      v += c;
    }
    return v;
  };
  const val = new Map([...lists.keys()].map((c) => [c, valueOf(c)]));
  const byValue = (a, b) => val.get(b) - val.get(a) || a - b;
  const side = new Map();
  const home = [...lists.keys()].filter((c) => c === 0 || guests.has(c));
  const away = [...lists.keys()].filter((c) => !(c === 0 || guests.has(c))).sort(byValue);
  for (const c of home) side.set(c, 1);
  for (const c of away) side.set(c, -1);
  const mid = { 1: lists.has(0) ? 0 : home.sort(byValue)[0] ?? null, '-1': away[0] ?? null };
  // Nobody defends the world at all (two attackers meeting at an empty world): the biggest player at war
  // with the biggest attacker takes the world's side, with its allies.
  if (mid[1] === null && !anyDefences && mid[-1] !== null) {
    const foe = away.find((c) => hostile(c, mid[-1]));
    if (foe !== undefined) {
      mid[1] = foe;
      for (const c of away) if (c === foe || (!hostile(c, foe) && hostile(c, mid[-1]))) side.set(c, 1);
    }
  }
  return { side, mid, hostile, val };
}

/** Puts every camp's fleet in its spot (sets x, y, a) and lays out the defences, for campSides()'s layout. */
function lineUp(S, camps, designs, fixedShips, placed, loose) {
  const placedShips = new SpatialHash();
  for (const sh of fixedShips) placedShips.add(sh, designs, -1);
  let homeMid = null, homeRest = [];
  // Every defence faces the attackers' side (as in a two-sided battle, and as the arranger shows it).
  layoutDefences(loose, designs, [Math.PI], 2, placed, null);
  // The world's fleet starts right behind its defences (owner, 1 Dec 2026), else 220 out as in a 1v1.
  const clear = {
    1: Math.max(placed.length ? 60 : 220, defenceReach(fixedShips, designs, 0) + 60),
    '-1': Math.max(220, defenceReach(fixedShips, designs, Math.PI) + 60),
  };
  for (const sd of [1, -1]) {
    const members = [...camps.keys()].filter((c) => S.side.get(c) === sd);
    if (!members.length) continue;
    const midC = members.includes(S.mid[sd]) ? S.mid[sd] : members.sort((a, b) => S.val.get(b) - S.val.get(a) || a - b)[0];
    // Sideways extent of each camp as laid out (ships face ±x, so a hull reaches h/2 across).
    const span = new Map();
    for (const c of members) {
      const { list, spots } = camps.get(c);
      let lo = Infinity, hi = -Infinity;
      spots.forEach((sp, i) => { const h = designs[list[i].design].h / 2; lo = Math.min(lo, sp.across - h); hi = Math.max(hi, sp.across + h); });
      span.set(c, [lo, hi]);
    }
    // The middle camp first, then its allies, then the rest, biggest first.
    const rest = members.filter((c) => c !== midC).sort((a, b) => S.hostile(a, midC) - S.hostile(b, midC) || S.val.get(b) - S.val.get(a) || a - b);
    const shift = new Map([[midC, 0]]), wing = new Map([[midC, 0]]);
    for (const c of rest) {
      const [lo, hi] = span.get(c);
      const gap = (j) => (S.hostile(c, j) ? CAMP_GAP : ALLY_GAP);
      let up = -Infinity, down = Infinity, fUp = 0, fDown = 0;
      for (const [j, dj] of shift) {
        const [l, h] = span.get(j);
        up = Math.max(up, h + dj + gap(j) - lo);
        down = Math.min(down, l + dj - gap(j) - hi);
        if (S.hostile(c, j) && wing.get(j) === 1) fUp++;
        if (S.hostile(c, j) && wing.get(j) === -1) fDown++;
      }
      // The wing with fewer of its enemies, else the one that keeps it nearer the middle.
      const goUp = fUp !== fDown ? fUp < fDown : Math.abs(up + (lo + hi) / 2) <= Math.abs(down + (lo + hi) / 2);
      shift.set(c, goUp ? up : down); wing.set(c, goUp ? 1 : -1);
    }
    if (sd === 1) {
      // The world's side: one straight line, everyone facing the attackers. The holder's allies are only placed
      // for now: once the attackers stand (below) they step back if they're in the way (owner, 2 Dec 2026: the
      // attackers on the wings should start where they'd want to, the same way round on both wings).
      homeMid = midC; homeRest = rest;
      for (const c of members) {
        const { list, spots } = camps.get(c), dy = shift.get(c);
        list.forEach((s, i) => {
          const { depth, across } = spots[i];
          s.x = clear[1] + depth; s.y = across + dy;
          s.a = Math.PI;
        });
      }
      continue;
    }
    // The attackers' side (owner, 2 Dec 2026: "side 4 and side 5 to be moved forward and facing at an angle"):
    // the biggest attacker head on, every other one round the world on its wing (the wing and order picked
    // above), as close in as the biggest, turned to face the world, CAMP_GAP from camps it's at war with and
    // ALLY_GAP from allies (ship by ship), as near head on as there's room for, at most FLANK_MAX off it
    // (further out if there isn't room). Defences and the world's side's fleets are kept clear too.
    if (homeMid !== null && camps.has(homeMid)) for (const sh of camps.get(homeMid).list) placedShips.add(sh, designs, homeMid);
    const put = (c, R, a) => {
      const { list, spots, k } = camps.get(c), phi = Math.PI - a, cs = Math.cos(phi), sn = Math.sin(phi);
      list.forEach((s, i) => {
        const { depth, across } = spots[i];
        const along = R + depth;
        s.x = cs * along - k * sn * across; s.y = sn * along + k * cs * across;
        s.a = (phi + Math.PI) % (2 * Math.PI); // facing the world
      });
    };
    const gapTo = (c) => (j) => (j < 0 ? 60 : S.hostile(c, j) ? CAMP_GAP : ALLY_GAP);
    // A camp's middle must stand out to the side of the camps already on its wing (and of the biggest
    // attacker), never behind them; then the nearest spot (smallest distance out, then nearest head on) wins.
    const outY = { 1: 0, '-1': 0 };
    const midY = (c) => { const L = camps.get(c).list; return L.reduce((t, sh) => t + sh.y, 0) / L.length; };
    const edgeY = (c, w) => { let m = 0; for (const sh of camps.get(c).list) { const d = designs[sh.design]; m = Math.max(m, w * sh.y + Math.hypot(d.w, d.h) / 2); } return m; };
    for (const c of [midC, ...rest]) {
      const w = c === midC ? 0 : wing.get(c), list = camps.get(c).list, gap = gapTo(c);
      if (w === 0) put(c, clear[-1], 0);
      else {
        let done = false;
        for (let R = clear[-1], tries = 0; !done && tries < 40; R *= 1.1, tries++) {
          for (let a = FLANK_STEP; a <= FLANK_MAX + 1e-9; a += FLANK_STEP) {
            put(c, R, w * a);
            if (w * midY(c) >= outY[w] - 0.5 * (edgeY(c, w) - w * midY(c)) && list.every((sh) => placedShips.clear(sh, designs, gap))) { done = true; break; }
          }
        }
      }
      if (w === 0) { outY[1] = edgeY(c, 1); outY[-1] = edgeY(c, -1); } else outY[w] = Math.max(outY[w], edgeY(c, w));
      for (const sh of list) placedShips.add(sh, designs, c);
    }
  }
  // The holder's allies step straight back (away from the attackers) until every ship keeps its distance.
  for (const c of homeRest) {
    const list = camps.get(c).list, gap = (j) => (j < 0 ? 60 : S.hostile(c, j) ? CAMP_GAP : ALLY_GAP);
    for (let k = 0; k < 400 && !list.every((sh) => placedShips.clear(sh, designs, gap)); k++) for (const sh of list) sh.x += 20;
    for (const sh of list) placedShips.add(sh, designs, c);
  }
}

/** Ships already placed, by grid square, to check a new camp keeps its distance (lineUp). */
class SpatialHash {
  constructor() { this.cell = 512; this.map = new Map(); this.big = []; }
  add(sh, designs, camp) {
    const d = designs[sh.design], r = Math.hypot(d.w, d.h) / 2, e = { x: sh.x, y: sh.y, r, camp };
    if (r > this.cell / 4) { this.big.push(e); return; }
    const key = Math.floor(sh.x / this.cell) * 65536 + Math.floor(sh.y / this.cell);
    let a = this.map.get(key); if (!a) this.map.set(key, (a = [])); a.push(e);
  }
  clear(sh, designs, gap) {
    const d = designs[sh.design], r = Math.hypot(d.w, d.h) / 2;
    const far = (e) => Math.hypot(e.x - sh.x, e.y - sh.y) - e.r - r >= gap(e.camp);
    for (const e of this.big) if (!far(e)) return false;
    const cx = Math.floor(sh.x / this.cell), cy = Math.floor(sh.y / this.cell);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      const a = this.map.get(i * 65536 + j);
      if (a) for (const e of a) if (!far(e)) return false;
    }
    return true;
  }
}

/**
 * Where a ship starts within its fleet, from its design's start position (`place`, picked in the
 * designer; owner, Nov 2026). Returns { depth, across }: depth is how far back from the front of
 * the fleet (bigger = further from the enemy), across is sideways from the fleet's middle line.
 * r1, r2 are the two random draws every ship always takes, so a battle where every design is on
 * Auto starts exactly as before. `top` is +1 or −1: which sign of `across` is the fleet's top wing
 * (the top of the ship as drawn in the designer, nose toward the enemy).
 */
export function startSpot(d, n, spanY, r1, r2, top, spread = 30 + Math.sqrt(n) * 10) {
  const size = Math.hypot(d.w, d.h) * 0.6;
  switch (d.place) {
    case 'front': return { depth: size - 40 + r1 * spread * 0.25, across: (r2 - 0.5) * spanY };
    case 'middle': return { depth: size + spread * (0.375 + r1 * 0.25), across: (r2 - 0.5) * spanY };
    case 'back': return { depth: size + 60 + spread * (0.8 + r1 * 0.3), across: (r2 - 0.5) * spanY };
    // Flanks: out beyond the edge of the main body, on that wing, anywhere front to back.
    case 'top': return { depth: size + r1 * spread, across: top * (spanY / 2 + 60 + r2 * spanY * 0.4) };
    case 'bottom': return { depth: size + r1 * spread, across: -top * (spanY / 2 + 60 + r2 * spanY * 0.4) };
    default: return { depth: size + r1 * spread, across: (r2 - 0.5) * spanY }; // Auto: as always
  }
}

// Fleets start spread out (owner, Nov 2026: ships used to start in a blob and spread out once the
// battle began). Every ship keeps at least START_GAP blocks of open space to its neighbours,
// a little more than Battle.spacing() keeps between hulls (it pushes apart inside 40; was 20 until 22 Nov 2026,
// owner: "the congestion is the real enemy"), and the fleet's
// area is sized from its ships' real footprints, so a fleet of battleships gets more room than
// the same number of corvettes. Ships in one camp all face the same way, so footprints are
// boxes: w along the depth, h across.
const START_GAP = 50, START_ROOM = 1.25; // ROOM: area to spare, so random spots can be found

/**
 * Start spots for one camp's fleet: [{ depth, across }] per ship, in the order given (ds: its
 * decoded designs). Each ship first takes its spot from startSpot() (its start position and two
 * random draws, in order, as before), then, biggest ships first, any ship overlapping one already
 * placed moves to the nearest free spot, never more than its own length forward (toward the
 * enemy), so Front ships stay at the front and Back ships at the back.
 */
// Directions tried on each ring of the free-spot search (cos, sin pairs), worked out once.
const RING_DIRS = [];
function ringDirs(ring) {
  let R = RING_DIRS[ring];
  if (!R) {
    const m = Math.max(8, Math.ceil(2 * Math.PI * ring));
    R = RING_DIRS[ring] = new Float64Array(2 * m);
    for (let j = 0; j < m; j++) { const ang = (2 * Math.PI * j) / m; R[2 * j] = Math.cos(ang); R[2 * j + 1] = Math.sin(ang); }
  }
  return R;
}

export function fleetSpots(ds, r, top) {
  const n = ds.length;
  let area = 0;
  for (const d of ds) area += (d.w + START_GAP) * (d.h + START_GAP);
  area *= START_ROOM;
  // About three times as wide as deep, like a battle line; never smaller than before.
  const spanY = Math.max(160, Math.sqrt(n) * 45, Math.sqrt(area * 3));
  const spread = Math.max(30 + Math.sqrt(n) * 10, area / spanY);
  const spots = ds.map((d) => startSpot(d, n, spanY, r(), r(), top, spread));
  // 26 Dec 2026: the same fleet asked for again gets the spots worked out last time. Where every ship ends up depends only
  // on each ship's size and first spot, and the server plans the same battle over and over (once to fight it, again for
  // every order a player gives while it is fought, and every 15 s while it looks ahead): a real 28,509-ship fleet cost
  // 66 s each time, on the thread that answers the players.
  const memo = n >= SPOT_MEMO_MIN ? spotMemo(ds, spots) : null;
  if (memo && memo.out) { for (let i = 0; i < n; i++) { spots[i].depth = memo.out[2 * i]; spots[i].across = memo.out[2 * i + 1]; } return spots; }
  const order = ds.map((_, i) => i).sort((a, b) => ds[b].w * ds[b].h - ds[a].w * ds[a].h || a - b);
  // Placed boxes in a grid hash (each box listed in every cell it covers).
  const CELL = 64, cells = new Map(), placed = [];
  const keys = (x0, y0, x1, y1, f) => {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) f(cx * 73856093 ^ cy * 19349663);
  };
  // Quick "certainly taken" map (21 Nov 2026: placing 50,000 ships took 158 s, since most ships'
  // first spot is taken and each then tries thousands of candidates). A cell is marked when it
  // lies wholly inside a placed box grown by the half size of the ships now being placed and the gap, so any
  // such ship centred there would overlap it. It only skips candidates the full test would reject,
  // so every ship ends up exactly where it did before.
  // 26 Dec 2026 (a real fleet of 28,509 big merchant ships took 66 s: 525 million candidates, 18,000 a ship): the map
  // is now drawn for the ships being placed (ships go biggest first, so for each run of one size: `runHw`, `runHh`),
  // not for the smallest ship in the fleet, and `near` holds how many cells it is from each cell to the nearest one not
  // certainly taken, so the rings of candidates that lie wholly in taken cells are not tried at all. `near` is worked
  // out again only when the candidates tried since would pay for it; an old one still holds (cells only fill up).
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const sp of spots) { x0 = Math.min(x0, sp.depth); x1 = Math.max(x1, sp.depth); y0 = Math.min(y0, sp.across); y1 = Math.max(y1, sp.across); }
  const pad = spread + 200;
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  let G = 2;
  while (((x1 - x0) / G) * ((y1 - y0) / G) > 3e7) G *= 2;
  const GW = Math.ceil((x1 - x0) / G) || 1, GH = Math.ceil((y1 - y0) / G) || 1;
  const taken = n > 200 ? new Uint8Array(GW * GH) : null; // small fleets: not worth it
  // Each run of ships of one area (they are placed one after another): the smallest half size among them.
  const runHw = new Float64Array(n), runHh = new Float64Array(n);
  for (let a = 0; a < n;) {
    const ar = ds[order[a]].w * ds[order[a]].h;
    let b = a, hw = Infinity, hh = Infinity;
    for (; b < n && ds[order[b]].w * ds[order[b]].h === ar; b++) { hw = Math.min(hw, ds[order[b]].w / 2); hh = Math.min(hh, ds[order[b]].h / 2); }
    for (let k = a; k < b; k++) { runHw[k] = hw; runHh[k] = hh; }
    a = b;
  }
  let curHw = -1, curHh = -1; // the half size `taken` is drawn for
  let near = null, nearOk = false, tried = 0; // see above; `tried`: candidates since `near` was last worked out
  const markTaken = (x, y, hw, hh) => {
    const ex = hw + curHw + START_GAP, ey = hh + curHh + START_GAP;
    const i0 = Math.max(0, Math.floor((x - ex - x0) / G) + 1), i1 = Math.min(GW - 1, Math.ceil((x + ex - x0) / G) - 2);
    const j0 = Math.max(0, Math.floor((y - ey - y0) / G) + 1), j1 = Math.min(GH - 1, Math.ceil((y + ey - y0) / G) - 2);
    for (let j = j0; j <= j1; j++) taken.fill(1, j * GW + i0, j * GW + i1 + 1);
  };
  // Cells (in every direction, diagonals too) to the nearest cell not marked, the map's edge counting as one.
  const findNear = () => {
    if (!near) near = new Uint16Array(GW * GH);
    for (let j = 0; j < GH; j++) for (let i = 0, k = j * GW; i < GW; i++, k++) {
      if (!taken[k] || i === 0 || j === 0 || i === GW - 1 || j === GH - 1) { near[k] = taken[k] ? 1 : 0; continue; }
      const m = Math.min(near[k - 1], near[k - GW - 1], near[k - GW], near[k - GW + 1]);
      near[k] = m < 65534 ? m + 1 : 65535;
    }
    for (let j = GH - 2; j > 0; j--) for (let i = GW - 2, k = j * GW + i; i > 0; i--, k--) {
      const v = near[k];
      if (v < 2) continue;
      const m = Math.min(near[k + 1], near[k + GW + 1], near[k + GW], near[k + GW - 1]) + 1;
      if (m < v) near[k] = m;
    }
    nearOk = true; tried = 0;
  };
  const free = (x, y, hw, hh) => {
    tried++;
    if (taken) {
      const i = Math.floor((x - x0) / G), j = Math.floor((y - y0) / G);
      if (i >= 0 && i < GW && j >= 0 && j < GH && taken[j * GW + i]) return false;
    }
    let ok = true;
    keys(x - hw - START_GAP, y - hh - START_GAP, x + hw + START_GAP, y + hh + START_GAP, (key) => {
      if (!ok) return;
      for (const q of cells.get(key) || []) {
        const b = placed[q];
        if (Math.abs(b.x - x) < b.hw + hw + START_GAP && Math.abs(b.y - y) < b.hh + hh + START_GAP) { ok = false; return; }
      }
    });
    return ok;
  };
  for (let at = 0; at < n; at++) {
    const i = order[at];
    const d = ds[i], hw = d.w / 2, hh = d.h / 2, sp = spots[i];
    if (taken && (runHw[at] !== curHw || runHh[at] !== curHh)) { // a new run: the map again, for ships this size
      curHw = runHw[at]; curHh = runHh[at]; nearOk = false; tried = 0;
      if (placed.length) { taken.fill(0); for (const b of placed) markTaken(b.x, b.y, b.hw, b.hh); }
    }
    let x = sp.depth, y = sp.across;
    if (!free(x, y, hw, hh)) {
      // Rings of candidates round the wanted spot, nearest first; none further forward than the
      // ship's own length. There's room to spare, so this ends quickly.
      const step = Math.max(4, (Math.min(d.w, d.h) + START_GAP) / 2);
      // Every point within (near − 1) cells of the wanted spot is in a cell certainly taken: those rings can't hold a free spot.
      let first = 1;
      if (taken) {
        if (!nearOk && tried > 2 * GW * GH) findNear();
        const ci = Math.floor((x - x0) / G), cj = Math.floor((y - y0) / G);
        if (nearOk && ci >= 0 && ci < GW && cj >= 0 && cj < GH) {
          const clear = (near[cj * GW + ci] - 1) * G;
          if (clear > step) first = Math.max(1, Math.floor((clear - 1e-6) / step));
          if (tried > 2 * GW * GH && first < 400) nearOk = false; // worth working out again before the next search
        }
      }
      search: for (let ring = first; ring < 400; ring++) {
        const R = ringDirs(ring), m = R.length >> 1;
        for (let j = 0; j < m; j++) {
          const cx = sp.depth + R[2 * j] * ring * step, cy = sp.across + R[2 * j + 1] * ring * step;
          if (cx < sp.depth - d.w) continue;
          if (free(cx, cy, hw, hh)) { x = cx; y = cy; break search; }
        }
      }
    }
    sp.depth = x; sp.across = y;
    const q = placed.length;
    placed.push({ x, y, hw, hh });
    if (taken) markTaken(x, y, hw, hh);
    keys(x - hw, y - hh, x + hw, y + hh, (key) => { let a = cells.get(key); if (!a) cells.set(key, (a = [])); a.push(q); });
  }
  if (memo) { memo.out = new Float64Array(2 * n); for (let i = 0; i < n; i++) { memo.out[2 * i] = spots[i].depth; memo.out[2 * i + 1] = spots[i].across; } }
  return spots;
}

// fleetSpots' last few big fleets: each ship's size and first spot (`key`) and where they all ended up (`out`).
const SPOT_MEMO_MIN = 400, SPOT_MEMOS = 6, spotMemos = [];
function spotMemo(ds, spots) {
  const n = ds.length, key = new Float64Array(4 * n);
  for (let i = 0; i < n; i++) { key[4 * i] = ds[i].w; key[4 * i + 1] = ds[i].h; key[4 * i + 2] = spots[i].depth; key[4 * i + 3] = spots[i].across; }
  find: for (let m = 0; m < spotMemos.length; m++) {
    const M = spotMemos[m], k = M.key;
    if (k.length !== key.length) continue;
    for (let i = 0; i < k.length; i++) if (k[i] !== key[i]) continue find;
    spotMemos.splice(m, 1); spotMemos.push(M); // most recently used last
    return M;
  }
  const M = { key, out: null };
  spotMemos.push(M);
  if (spotMemos.length > SPOT_MEMOS) spotMemos.shift();
  return M;
}

/** Defence order front to back: Back first (it fills the rows by the world), Front last. */
const PLACE_RANK = { back: 0, front: 2 };

/**
 * Stand defences (fixed ships) in staggered rows, one block of rows per direction in
 * attackAngles, facing out that way (sets x, y, a on each ship). nCamps sets how far out each
 * block stands when there are several. Returns how far out the rows reach from (0, 0), so fleets
 * can start clear of them. Used by world battles and the designer's defence test battle.
 */
/**
 * How far laid-out defences reach out from the world in direction phi (owner, Nov 2026: behind a
 * colossus-sized defence the owner's fleet started far too far back, because every camp used to
 * start beyond the defences' furthest corner in any direction). Each camp only clears the defences
 * on its own side of the world. 0 with no defences.
 */
export function defenceReach(fixed, designs, phi) {
  const ux = Math.cos(phi), uy = Math.sin(phi);
  let out = 0;
  for (const s of fixed) {
    const d = designs[s.design], da = s.a - phi;
    out = Math.max(out, s.x * ux + s.y * uy + (d.w / 2) * Math.abs(Math.cos(da)) + (d.h / 2) * Math.abs(Math.sin(da)));
  }
  return out;
}

// A defence's front (its nose, the right-hand side in the designer) always faces the enemy (owner:
// players design for that, e.g. armour in front and guns on the sides), so in the row it is `deep`
// (its length) toward the enemy and `wide` (its height) across. Spread out (owner: guns in the back rows
// had no gaps to fire through): each defence gets its own width plus a gap about as wide again across
// the row, rows stand well apart, and every other row is shifted half a slot so back-row guns look
// through the gaps in front.
const ROW_GAP = 26, WING_GAP = 40;

/**
 * Share defences out into nBlocks blocks of rows (one per attacking camp) and size each block. Sorts
 * `fixed` in place (Back first, then biggest first). Returns per block { main, top, bottom, wM, wT, wB,
 * cT, cB, reach }, reach = how far the block spreads sideways from its middle line.
 */
function defenceBlocks(fixed, designs, nBlocks) {
  const D = (s) => designs[s.design];
  const deep = (s) => D(s).w, wide = (s) => D(s).h;
  const slot = (s) => wide(s) + Math.max(16, wide(s) * 0.9);
  // Start positions (owner, Nov 2026): Back defences fill the rows by the world first, Front ones
  // last; within that, biggest first, as before (so with every design on Auto nothing changes).
  const rank = (s) => PLACE_RANK[D(s).place] ?? 1;
  fixed.sort((a, b) => rank(a) - rank(b) || D(b).w * D(b).h - D(a).w * D(a).h);
  const lists = Array.from({ length: Math.max(1, nBlocks) }, () => []);
  fixed.forEach((s, k) => lists[k % lists.length].push(s));
  // Row width for a group: about three times the depth of the whole group.
  const widthOf = (list) => {
    if (!list.length) return 0;
    const span = list.reduce((t, s) => t + slot(s), 0), depth = list.reduce((t, s) => t + deep(s) + ROW_GAP, 0) / list.length;
    return Math.max(140, Math.sqrt(3 * span * depth));
  };
  const half = (w) => (w ? w / 2 : 0);
  return lists.map((list) => {
    // Top / Bottom flank defences stand in their own block of rows beside the main one.
    const top = list.filter((s) => D(s).place === 'top'), bottom = list.filter((s) => D(s).place === 'bottom');
    const main = list.filter((s) => D(s).place !== 'top' && D(s).place !== 'bottom');
    const wM = widthOf(main), wT = widthOf(top), wB = widthOf(bottom);
    const cT = -(half(wM) + (wT ? WING_GAP + wT / 2 : 0)), cB = half(wM) + (wB ? WING_GAP + wB / 2 : 0);
    const reach = list.length ? Math.max(half(wM), wT ? -cT + wT / 2 : 0, wB ? cB + wB / 2 : 0) : 0;
    return { list, main, top, bottom, wM, wT, wB, cT, cB, reach, slot, deep };
  });
}

/** How far each block of defence rows spreads sideways (for sizing camps' slices round the world). */
export function defenceBlockHalves(fixed, designs, nBlocks) {
  if (!fixed.length || nBlocks < 1) return [];
  return defenceBlocks(fixed, designs, nBlocks).map((b) => b.reach);
}

export function layoutDefences(fixed, designs, attackAngles, nCamps = attackAngles.length + 1, around = [], halfAngles = null) {
  let ringOut = 0;
  if (fixed.length) {
    const D = (s) => designs[s.design];
    const blocks = defenceBlocks(fixed, designs, attackAngles.length);
    blocks.forEach((B, bi) => {
      if (!B.list.length) return;
      const { main, top, bottom, wM, wT, wB, cT, cB, reach, slot, deep } = B;
      const ph = attackAngles[bi], ux = Math.cos(ph), uy = Math.sin(ph), vx = -uy, vy = ux;
      // The defences face along ph, so their top (designer top) is the −v side.
      // With several blocks, each sits out from the world far enough to clear its neighbours, inside its
      // camp's slice of the circle: halfAngles[bi] when camps have slices of their own sizes (3+ camps,
      // 29 Nov 2026), else equal slices.
      // Arranged defences (around) already stand at the world: these rows start beyond them in this direction.
      const along0 = (blocks.length > 1 ? reach / Math.tan(halfAngles ? halfAngles[bi] : Math.PI / nCamps) + 15 : 0) + (around.length ? Math.max(0, defenceReach(around, designs, ph)) + 40 : 0);
      const lay = (group, width, centre) => {
        let along = along0;
        for (let k = 0, r = 0; k < group.length; r++) {
          const row = [];
          let used = 0;
          while (k < group.length && (!row.length || used + slot(group[k]) <= width)) { used += slot(group[k]); row.push(group[k++]); }
          const rowDepth = row.reduce((m, sh) => Math.max(m, deep(sh)), -Infinity);
          const shift = r % 2 ? (used / row.length) / 2 : 0; // stagger alternate rows
          let across = centre - used / 2 + shift;
          for (const s of row) {
            const h = slot(s), a = along + rowDepth / 2, c = across + h / 2;
            s.x = ux * a + vx * c; s.y = uy * a + vy * c; s.a = ph;
            across += h;
            ringOut = Math.max(ringOut, Math.hypot(s.x, s.y) + Math.hypot(D(s).w, D(s).h) / 2);
          }
          along += rowDepth + ROW_GAP;
        }
      };
      lay(main, wM, 0); lay(top, wT, cT); lay(bottom, wB, cB);
    });
  }
  return ringOut;
}

/** Battle options for a scenario: how many sides and which pairs fight (scen.hostile: [[a, b], ...]). */
export function battleOptions(scen) {
  const horrors = scen.horrors > 0 ? { horrors: scen.scale > 1 ? Math.max(1, Math.round(scen.horrors / scen.scale)) : scen.horrors } : {}; // 8 Dec 2026: horrors holding the world fight from the start (27 Dec: fewer in a battle fought smaller)
  if (!scen.hostile) return { teams: scen.teams || 2, ...horrors };
  const set = new Set(scen.hostile.map(([a, b]) => `${a}|${b}`));
  return { teams: scen.teams, hostile: (a, b) => set.has(a < b ? `${a}|${b}` : `${b}|${a}`), ...horrors };
}

/** For the replay: [start, n, colour] per group, so the viewer draws each ship in its owner's colour. */
export function shipColors(scen) {
  return scen.groups.filter((g) => g.color && (g.m ?? g.n) > 0).map((g) => [g.start, g.m ?? g.n, g.color]);
}
/** The units of group gi in a finished battle: [first, how many]. A unit is a ship, or a wing of them in the very biggest battles (src/sim/wings.js). */
export const unitsOf = (b, g, gi) => (b.wings ? [b.wings.at[gi], b.wings.cnt[gi]] : [g.start, g.m ?? g.n]);

/** What a replay is told about its battle: each group's colour, and that it was fought smaller (meta.scale; the viewer says so). */
export function stampReplay(rep, scen) {
  const W = rep.meta.wings;
  rep.meta.colors = W ? scen.groups.map((g, i) => [W.at[i], W.cnt[i], g.color]).filter((c) => c[2]) : shipColors(scen);
  if (scen.scale > 1) rep.meta.scale = Math.round(scen.scale * 100) / 100;
  return rep;
}

/**
 * Read a finished Battle. Returns { attackerWon, routed, groups: [{ ...group, survived }], seconds }.
 * routed[team] is 1 for each side that broke and ran (its survivors flee: it doesn't hold the
 * field). attackerWon is the two-sided answer (side 0 still holds, side 1 doesn't); the world
 * rules work out free-for-all winners from groups and routed.
 */
export function readBattle(battle, scen) {
  const nT = battle.nT || 2, alive = new Array(nT).fill(0);
  const H = battle.hitBy, M = H ? H.length / Math.max(1, battle.shipCount) : 0;
  // A battle fought smaller (scen.scale, group.m of its n ships fought; 27 Dec 2026): what happened to the m is multiplied back up to
  // the n. A group none of whose ships fought shares the fate of its player's ships on that side (or of the whole side).
  const fate = new Map(); // 'team' and 'team|owner' → { m, survived, killedBy, unclaimed } of the ships that fought
  const tell = (key, m, survived, killedBy, unclaimed) => {
    let f = fate.get(key);
    if (!f) fate.set(key, (f = { m: 0, survived: 0, killedBy: new Array(nT).fill(0), unclaimed: 0 }));
    f.m += m; f.survived += survived; f.unclaimed += unclaimed;
    for (let t = 0; t < nT; t++) f.killedBy[t] += killedBy[t];
  };
  const groups = scen.groups.map((g, gi) => {
    const m = g.m ?? g.n, [u0, uN] = unitsOf(battle, g, gi);
    let survived = 0;
    // killedBy[t]: how many of this group's lost ships side t destroyed, each lost ship shared out by the
    // damage each enemy side did to it (owner, 29 Nov 2026: bounty by ships destroyed). unclaimed: lost
    // ships no enemy damaged (e.g. blown up by their own cook-offs).
    const killedBy = new Array(nT).fill(0);
    let unclaimed = 0, dealt = 0, cargoLeft = 0, vatsLeft = 0, escaped = 0; // merchant ships: cargo hold / vat blocks still there
    for (let k = u0; k < u0 + uN; k++) {
      const e = battle.byId[k];
      if (battle.dealt) dealt += battle.dealt[k] || 0; // damage it did to enemy ships (3.0: admirals' share of the kills)
      const wing = battle.wings && battle.num0[k] > 1; // a wing: its ships left live on, the rest are shared out like any lost ship
      if (wing) { survived += battle.num[k]; if (battle.num[k] === battle.num0[k]) continue; }
      else if (g.merchant && e.escaped) { survived++; escaped++; cargoLeft += e.cargoLeft; vatsLeft += e.vatsLeft; continue; } // got away from the pirates
      if (!wing && !e.dead && (armedShip(e) || g.merchant)) { // 3.0 piracy: a merchant ship survives while its hull does
        survived++;
        if (g.merchant && !armedShip(e)) escaped++; // 18 Dec 2026 (owner): an unarmed merchant still running when the battle ends (the pirates couldn't catch it before it stalled) got away too: it doesn't keep the merchants in the fight, so pirates holding the field win
        if (g.merchant && !e.types) { cargoLeft += e.cargoLeft; vatsLeft += e.vatsLeft; } // (fleet.js counts them itself)
        else if (g.merchant) for (let i = 0; i < e.types.length; i++) if (e.hp[i] > 0) { if (e.types[i] === BT.CARGO) cargoLeft++; else if (e.types[i] === BT.CLONE) vatsLeft++; }
        continue;
      }
      let tot = 0; const gone = wing ? battle.num0[k] - battle.num[k] : 1;
      if (H) for (let t = 0; t < nT; t++) tot += H[k * M + t];
      if (tot > 0) for (let t = 0; t < nT; t++) killedBy[t] += (H[k * M + t] / tot) * gone;
      else unclaimed += gone;
    }
    const team = g.team ?? g.side;
    if (g.m !== undefined) { // fought smaller: back up to its real numbers
      tell(String(team), m, survived, killedBy, unclaimed); tell(`${team}|${g.owner}`, m, survived, killedBy, unclaimed);
      if (m > 0) {
        const f = g.n / m, lostM = m - survived;
        survived = Math.min(g.n, Math.round(survived * f));
        const lf = lostM > 0 ? (g.n - survived) / lostM : 0; // (so that the lost ships still add up)
        for (let t = 0; t < nT; t++) killedBy[t] *= lf;
        unclaimed *= lf; dealt *= f; cargoLeft *= f; vatsLeft *= f; escaped = Math.min(g.n, Math.round(escaped * f));
      }
    }
    return { g, team, m, survived, killedBy, unclaimed, dealt, cargoLeft, vatsLeft, escaped };
  }).map((r) => {
    let { g, survived, killedBy, unclaimed } = r;
    if (g.m === 0) { // none of it fought: as its player's ships on that side fared, else as the side did
      const own = fate.get(`${r.team}|${g.owner}`), f = own && own.m > 0 ? own : fate.get(String(r.team));
      if (f && f.m > 0) {
        survived = Math.min(g.n, Math.round((g.n * f.survived) / f.m));
        const lostM = f.m - f.survived, lf = lostM > 0 ? (g.n - survived) / lostM : 0;
        killedBy = f.killedBy.map((x) => x * lf); unclaimed = f.unclaimed * lf;
        if (lostM <= 0 && survived < g.n) survived = g.n;
      } else survived = g.n;
    }
    if (H) { g = { ...g, killedBy: killedBy.map((x) => Math.round(x * 1000) / 1000), unclaimed: g.m !== undefined ? Math.round(unclaimed * 1000) / 1000 : unclaimed }; }
    if (battle.dealt) g = { ...g, dealt: Math.round(r.dealt) };
    if (g.merchant) g = { ...g, holdsLeft: r.cargoLeft / 100, vatsLeft: r.vatsLeft / 100, escaped: r.escaped }; // in whole 10x10 units' worth
    alive[r.team] += survived;
    return { ...g, survived };
  });
  const routed = Array.from(battle.routedTeams || [], Number);
  const holds = (side) => groups.some((g) => g.side === side && g.survived > 0 && !routed[g.team ?? g.side]);
  const attackerWon = holds(0) && !holds(1);
  // 8 Dec 2026: interdimensional horrors (their own side): how many came through and how many are still alive at the end.
  const K = scen.scale > 1 ? scen.scale : 1;
  const horrors = battle.hT >= 0 ? { spawned: Math.round(battle.hSpawned * K), left: Math.round(battle.hN * K) } : null;
  return { attackerWon, routed, groups, seconds: Math.round(battle.tick * 0.1), ...(K > 1 ? { scale: Math.round(K * 100) / 100 } : {}), ...(scen.whole ? { whole: 1 } : {}), ...(horrors ? { horrors } : {}) };
}
