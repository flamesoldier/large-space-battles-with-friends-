// Galaxy generator: one home world (spawn point) per player spread evenly round a ring, each in its own
// equal region, a shared core in the middle, and a hyperlane network joining them (see generateGalaxy).
//
// Hyperlanes: in every region a minimum spanning tree (so every world is reachable by lane), plus a
// share of the remaining short links between near neighbours; none cross an existing lane or pass
// too close to another world. Then a fixed number of lanes between regions. Seeded, so the same seed and
// player count always give the same map.

import { mulberry32 } from '../shared/rng.js';
import { HOME_INCOME, planetIncome } from '../shared/economy.js';
import { PLANET_SPACING, HOME_CLEARANCE, DEFAULT_PLANETS_PER_PLAYER } from './rules.js';

const SYL_A = ['Ar', 'Bel', 'Cor', 'Dra', 'El', 'Fen', 'Gal', 'Hes', 'Ix', 'Jor', 'Kal', 'Lyr', 'Mor', 'Nex', 'Or', 'Pyr', 'Quin', 'Rho', 'Sel', 'Tar', 'Ul', 'Vey', 'Wyr', 'Xan', 'Yor', 'Zeph'];
const SYL_B = ['a', 'e', 'i', 'o', 'u', 'ae', 'io', 'ar', 'en', 'or', 'is', 'ux'];
const SYL_C = ['dis', 'nar', 'thos', 'vex', 'lon', 'mir', 'ra', 'tis', 'gon', 'ris', 'phe', 'ka', 'don', 'sca'];
const SUFFIX = ['', '', '', '', ' Prime', ' II', ' III', ' IV', ' Minor', ' Major'];

/** World names; `taken` (names already in the galaxy) are never given out. */
export function nameGen(r, taken = []) {
  const used = new Set(taken);
  return () => {
    for (let k = 0; k < 50; k++) {
      const n = SYL_A[(r() * SYL_A.length) | 0] + SYL_B[(r() * SYL_B.length) | 0] + SYL_C[(r() * SYL_C.length) | 0] + SUFFIX[(r() * SUFFIX.length) | 0];
      if (!used.has(n)) { used.add(n); return n; }
    }
    return `World ${used.size + 1}`;
  };
}

/** Do segments ab and cd cross (sharing an endpoint doesn't count)? */
export function segmentsCross(a, b, c, d) {
  if (a === c || a === d || b === c || b === d) return false;
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Distance from point p to segment ab. */
export function pointSegDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Owner, Nov 2026: a home world whose only lanes run along the rim (about 1 in 3 did) has to go
 * the long way round to reach the middle. Give every home world at least one lane inward: to the
 * nearest world clearly closer to the centre that the lane can reach without crossing another
 * lane or passing too close to a world. Changes `lanes` in place; returns how many were added.
 * Safe to run again (a home world that has an inward lane is left alone).
 */
export function linkHomesInward(planets, lanes) {
  const R = (p) => Math.hypot(p.x, p.y), added = [];
  const has = new Set(lanes.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`)));
  for (const H of planets) {
    // A late player's home (addLatePlayer) gets only the lanes the admin gives it: this also runs on
    // every load, and would otherwise link an isolated home world by itself.
    if (!(H.home >= 0) || H.late) continue;
    const inner = (p) => R(p) < R(H) * 0.85;
    const nb = lanes.filter(([a, b]) => a === H.id || b === H.id).map(([a, b]) => planets[a === H.id ? b : a]);
    if (nb.some(inner)) continue;
    const cands = planets.filter((p) => p !== H && inner(p)).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y));
    for (const B of cands.slice(0, 8)) {
      if (has.has(H.id < B.id ? `${H.id}-${B.id}` : `${B.id}-${H.id}`)) continue;
      if (lanes.some(([c, d]) => segmentsCross(H, B, planets[c], planets[d]))) continue;
      if (planets.some((p) => p !== H && p !== B && pointSegDist(p, H, B) < PLANET_SPACING * 0.35)) continue;
      lanes.push(H.id < B.id ? [H.id, B.id] : [B.id, H.id]); has.add(H.id < B.id ? `${H.id}-${B.id}` : `${B.id}-${H.id}`); added.push([H.id, B.id]);
      break;
    }
  }
  return added;
}

/**
 * Make a galaxy for `players` players (2–18).
 * Returns { radius, core, planets: [{ id, name, x, y, size, income, home }], lanes: [[a, b], ...], spawns: [planetId per player], regions }.
 * `home` is the index of the player whose spawn point it is, or -1. `regions`: whose region each world is in (the
 * player's index; `players` = the shared core), for tools and tests; not saved.
 *
 * 15 Dec 2026 (owner: "players are usually only 2 hyperlanes away from each other can you make the players as
 * separated as possible… still look like a natural galaxy but… as even as possible so no player has a
 * disadvantage"; then, shown home worlds packed over the whole disc and a ring with an empty middle: "the old
 * design was good in the way that all players had even starts (no player surrounded in the middle) and when every
 * player moved into the middle all players could meet easily"; apart: "at least 5, more is good").
 * So: home worlds evenly round a ring as before, each in the middle of its own slice of the galaxy (a region),
 * and a shared core in the middle that belongs to nobody (CORE_SHARE of the worlds). Every region has the same
 * number of worlds, of home lanes (HOME_LANES), of lanes inside it, of worlds within two lanes of home (NEAR_HOME),
 * of lanes to each neighbour (BORDER_OUTER outside the ring of home worlds, BORDER_INNER inside it) and into the core (CORE_LANES, each leaving CORE_DEPTH lanes from home).
 * Lanes out of a region only leave from worlds far from its home world, so two home worlds are never nearer than
 * HOME_HOPS hyperlanes, by any way round. A region that doesn't come out like that is thrown again (REGION_TRIES),
 * and a map with a region still short of a lane out is thrown again whole (MAP_TRIES).
 */
export const HOME_LANES = 3, HOME_HOPS = 6, CORE_SHARE = 0.2, NEAR_HOME = 7, FAR_HOME = 4, REGION_EXTRA_LANES = 0.5;
export const BORDER_OUTER = 1, BORDER_INNER = 1, CORE_LANES = 2, CORE_DEPTH = 3, CORE_SHARED = 2, REGION_TRIES = 80, MAP_TRIES = 8;
export function generateGalaxy({ players, seed = 1, planetsPerPlayer = DEFAULT_PLANETS_PER_PLAYER, laneDensity = 0.45, homeHops = HOME_HOPS }) {
  const r = mulberry32(seed * 7919 + players * 101);
  // A map where some region is still short of a lane out (about 1 in 8) is thrown again whole.
  let best = null;
  for (let t = 0; t < MAP_TRIES && !(best && !best.short); t++) {
    const g = buildGalaxy(r, { players, seed, planetsPerPlayer, laneDensity, homeHops });
    if (!best || g.short < best.short) best = g;
  }
  delete best.short;
  return best;
}

function buildGalaxy(r, { players, seed, planetsPerPlayer, laneDensity, homeHops }) {
  let short = 0;
  const P = players, per = Math.max(1, planetsPerPlayer), total = P * per;
  const radius = Math.sqrt((total * PLANET_SPACING * PLANET_SPACING * 2.1) / Math.PI); // the same density of worlds as ever
  const coreEach = per >= 5 ? Math.max(1, Math.round(per * CORE_SHARE)) : 0, size = per - coreEach; // worlds in a region, home included
  const core = radius * Math.sqrt((coreEach * P) / total); // the shared middle: a disc with its share of the worlds
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), round = (v) => Math.round(v * 10) / 10;

  // Home worlds: evenly round the ring that halves a region's area, so each sits in the middle of its region.
  const spin = r() * Math.PI * 2, slice = (Math.PI * 2) / P, ring = Math.sqrt((core * core + radius * radius) / 2);
  const planets = [], reg = [], depth = []; // depth: hyperlanes to its own region's home world, inside the region
  for (let k = 0; k < P; k++) {
    const a = spin + (k + 0.5 + (r() - 0.5) * 0.12) * slice, d = ring * (1 + (r() - 0.5) * 0.04);
    planets.push({ id: k, name: '', x: round(Math.cos(a) * d), y: round(Math.sin(a) * d), size: 1, income: HOME_INCOME, home: k });
    reg.push(k); depth.push(0);
  }
  const lanes = [], has = new Set();
  const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const add = (a, b) => { lanes.push(a < b ? [a, b] : [b, a]); has.add(key(a, b)); };
  const dist = (a, b) => D(planets[a], planets[b]);
  const crosses = (a, b) => lanes.some(([c, d]) => segmentsCross(planets[a], planets[b], planets[c], planets[d]));
  const crowds = (a, b) => planets.some((p, i) => i !== a && i !== b && pointSegDist(p, planets[a], planets[b]) < PLANET_SPACING * 0.35);
  const free = (a, b, strict = true) => !has.has(key(a, b)) && !crosses(a, b) && !(strict && crowds(a, b));
  const nearest = (a, list, k) => list.filter((b) => b !== a).sort((x, y) => dist(a, x) - dist(a, y)).slice(0, k);
  // Lanes between regions join worlds far from both home worlds: each end at least `ends` lanes from its own home
  // and both together `sum` (a core world counts as `sum`), so no two home worlds are nearer than `homeHops`:
  // one lane across costs at least sum + 1, two or more at least ends + 2 + ends.
  // Small regions (few worlds per player) can't keep homes that far apart: 5 lanes under 10 other worlds, 4 under 6.
  const others = size - 1, hops = Math.min(homeHops, others >= 10 ? 99 : others >= 6 ? 5 : 4);
  const ends = Math.floor((hops - 1) / 2), sum = hops - 1, coreDepth = Math.max(ends, Math.min(CORE_DEPTH, hops - 3));
  const nearHome = Math.min(others, NEAR_HOME + Math.max(0, Math.floor((others - 11) / 2)));

  // ---- the core, then every player's region in turn: worlds scattered at random (dart throwing), then lanes
  for (const k of [P, ...Array(P).keys()]) {
    const isCore = k === P, quota = isCore ? total - P * size : size - 1;
    if (!quota) continue;
    const n0 = planets.length, l0 = lanes.length;
    const undo = () => { planets.length = n0; reg.length = n0; depth.length = n0; for (const [a, b] of lanes.splice(l0)) has.delete(key(a, b)); };
    // Which regions this one gets its lanes out to now: the core, and the neighbours already made.
    // To a neighbour: BORDER_OUTER lanes outside the ring of home worlds and BORDER_INNER inside it, so everyone is
    // joined to both neighbours on both sides of their home world (owner, 15 Dec 2026: some regions had 1 or 0
    // links to their neighbours round the outside).
    const out = new Map(), side = (a, b) => (reg[b] === P ? `${P}` : `${reg[b]}${Math.hypot(planets[a].x + planets[b].x, planets[a].y + planets[b].y) / 2 > ring ? 'o' : 'i'}`);
    if (!isCore && total > P * size) out.set(`${P}`, CORE_LANES);
    for (const nb of isCore ? [] : [k > 0 ? k - 1 : -1, k === P - 1 && P > 2 ? 0 : -1]) if (nb >= 0) { out.set(`${nb}o`, BORDER_OUTER); out.set(`${nb}i`, BORDER_INNER); }
    const neighbour = (b) => reg[b] === P ? out.has(`${P}`) : out.has(`${reg[b]}o`);
    let keep = null;
    for (let attempt = 0; attempt < REGION_TRIES * (out.size > 3 ? 4 : 1); attempt++) { // the last region has to fit both neighbours: more tries
      undo();
      for (let tries = 0; planets.length < n0 + quota && tries < quota * 400; tries++) {
        const a = isCore ? r() * Math.PI * 2 : spin + (k + r()) * slice;
        const d = isCore ? Math.sqrt(r()) * core : Math.sqrt(core * core + r() * (radius * radius - core * core));
        const p = { x: round(Math.cos(a) * d), y: round(Math.sin(a) * d) };
        if (!planets.every((q) => D(q, p) >= (q.home >= 0 ? HOME_CLEARANCE : PLANET_SPACING))) continue;
        if (lanes.some(([c, e]) => pointSegDist(p, planets[c], planets[e]) < PLANET_SPACING * 0.35)) continue;
        planets.push({ id: planets.length, name: '', x: p.x, y: p.y, size: 1, income: HOME_INCOME, home: -1 }); reg.push(k); depth.push(isCore ? sum : 0);
      }
      const mine = []; for (let i = n0; i < planets.length; i++) mine.push(i);
      // The home world's lanes: its nearest worlds, pointing well apart.
      const picked = [];
      if (!isCore) {
        const ang = (b) => Math.atan2(planets[b].y - planets[k].y, planets[b].x - planets[k].x), turn = (x, y) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
        for (const gap of [1.4, 0.8, 0]) for (const b of nearest(k, mine, 8)) {
          if (picked.length >= HOME_LANES) break;
          if (!picked.includes(b) && picked.every((c) => turn(ang(b), ang(c)) >= gap) && free(k, b, gap > 0)) { picked.push(b); add(k, b); }
        }
      }
      // Join the region up (shortest links first, a spanning tree), then the same number of extra links in every region.
      const all = isCore ? mine : [k, ...mine], root = new Map(all.map((i) => [i, i]));
      const find = (i) => { while (root.get(i) !== i) i = root.get(i); return i; };
      for (const b of picked) root.set(find(b), find(k));
      const pairs = [];
      for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) pairs.push([mine[i], mine[j]]);
      pairs.sort((x, y) => dist(...x) - dist(...y));
      for (const strict of [true, false]) for (const [a, b] of pairs) if (find(a) !== find(b) && free(a, b, strict)) { add(a, b); root.set(find(a), find(b)); }
      for (const b of mine) if (find(b) !== find(all[0]) && !has.has(key(all[0], b))) { add(all[0], b); root.set(find(b), find(all[0])); } // tiny maps; a world must not be cut off
      const close = new Set();
      for (const a of mine) for (const b of nearest(a, mine, 4)) close.add(key(a, b));
      const want = l0 + all.length - 1 + Math.round(mine.length * REGION_EXTRA_LANES);
      for (const pass of [0, 1, 2]) for (const [a, b] of pairs) {
        if (lanes.length >= want) break;
        if (!close.has(key(a, b)) || (pass < 2 && r() > laneDensity)) continue;
        if (free(a, b)) add(a, b);
      }
      let bad = (quota - mine.length) * 50 + (want - lanes.length);
      let lack = 0;
      if (!isCore) {
        const adj = new Map(all.map((i) => [i, []]));
        for (const [a, b] of lanes.slice(l0)) { adj.get(a).push(b); adj.get(b).push(a); }
        const q = [k];
        for (let i = 0; i < q.length; i++) for (const v of adj.get(q[i])) if (v !== k && !depth[v]) { depth[v] = depth[q[i]] + 1; q.push(v); }
        const within2 = mine.filter((i) => depth[i] <= 2).length, far = Math.max(0, ...mine.map((i) => depth[i]));
        bad += Math.abs(within2 - nearHome) * 2 + (Math.min(HOME_LANES, quota) - picked.length) * 20 + Math.max(0, far - FAR_HOME) * 2;
        // Its lanes out: the shortest links that keep the home worlds apart; into the core, the same depth for everyone.
        const links = [], made = new Map(), used = new Map(); // used: lanes into each core world (no more than CORE_SHARED, one from a region)
        for (const [a, b] of lanes) if (reg[a] !== reg[b] && (reg[a] === P || reg[b] === P)) { const c = reg[a] === P ? a : b; used.set(c, (used.get(c) || 0) + 1); }
        for (const a of mine) for (let b = P; b < n0; b++) if (neighbour(b) && dist(a, b) <= PLANET_SPACING * 2.6) links.push([a, b]);
        links.sort((x, y) => dist(...x) - dist(...y));
        const mineIn = new Set();
        for (const [a, b] of links) {
          const to = side(a, b), n = made.get(to) || 0;
          if (n >= out.get(to) || depth[a] < ends || depth[b] < ends || depth[a] + depth[b] < sum || (reg[b] === P && (depth[a] !== coreDepth || (used.get(b) || 0) >= CORE_SHARED || mineIn.has(b))) || !free(a, b)) continue;
          add(a, b); made.set(to, n + 1);
          if (reg[b] === P) { used.set(b, (used.get(b) || 0) + 1); mineIn.add(b); }
        }
        for (const [to, n] of out) { bad += (n - (made.get(to) || 0)) * 10; lack += n - (made.get(to) || 0); } // a missing lane out is the worst fault
      }
      if (!keep || bad < keep.bad) keep = { bad, lack, planets: planets.slice(n0), lanes: lanes.slice(l0), depth: depth.slice(n0) };
      if (!bad) break;
    }
    undo();
    for (const p of keep.planets) { p.id = planets.length; planets.push(p); reg.push(k); }
    for (const d of keep.depth) depth.push(d);
    for (const [a, b] of keep.lanes) add(a, b);
    short += keep.lack;
  }
  // Worlds are numbered home worlds first, then region by region, the core last (the core was made first).
  const n = planets.length, order = [...Array(n).keys()].sort((a, b) => (a < P || b < P ? a - b : reg[a] - reg[b] || a - b)), at = new Array(n);
  order.forEach((old, id) => { at[old] = id; });
  const sorted = order.map((old, id) => ({ ...planets[old], id })), regions = order.map((old) => reg[old]);
  let links = lanes.map(([a, b]) => (at[a] < at[b] ? [at[a], at[b]] : [at[b], at[a]]));
  // Every world must be reachable (only tiny maps get here): join what's cut off by the shortest link there is.
  const root = sorted.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i]; return i; };
  for (const [a, b] of links) root[find(a)] = find(b);
  for (let i = 1; i < n; i++) if (find(i) !== find(0)) {
    let pick = null;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (find(a) === find(i) && find(b) !== find(i) && (!pick || D(sorted[a], sorted[b]) < pick.d)) pick = { a, b, d: D(sorted[a], sorted[b]) };
    links.push(pick.a < pick.b ? [pick.a, pick.b] : [pick.b, pick.a]); root[find(pick.a)] = find(pick.b);
  }
  links.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // Every world but a home pays a base plus a share per hyperlane; bigger on the map the more it pays.
  const deg = new Array(n).fill(0);
  for (const [a, b] of links) { deg[a]++; deg[b]++; }
  const name = nameGen(mulberry32(seed * 31 + 7));
  for (const p of sorted) {
    p.name = name();
    if (p.home < 0) { p.income = planetIncome(deg[p.id]); p.size = Math.min(1, 0.5 + 0.1 * (deg[p.id] - 1)); }
  }
  return { short, radius: round(radius), core: round(core), planets: sorted, lanes: links, spawns: sorted.slice(0, P).map((p) => p.id), regions };
}
