// Usage: node tools/map-fairness.mjs [--players 14] [--worlds 15] [--seeds 20] [--from 1] [--shape ring] [--hops 5] [--gen old.js] [--svg out.svg --seed 3]
//
// How far apart the starting worlds are and how even the starts are (owner, 15 Dec 2026: "players are usually
// only 2 hyperlanes away from each other… as separated as possible… as even as possible so no player has a
// disadvantage"). For each seed, per player: hyperlanes to the nearest other starting world, worlds within 2
// hyperlanes of home, worlds nearer (by hyperlanes) to them than to anyone else and what those pay, how many
// players border them. Prints the spread of each across players (the smaller the fairer). --svg draws one map.

import { writeFileSync } from 'node:fs';
import { generateGalaxy } from '../src/world/galaxyGen.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const NP = +arg('players', 14), PER = +arg('worlds', 15), SEEDS = +arg('seeds', 20), FROM = +arg('from', 1), SHAPE = arg('shape'), HOPS = arg('hops');
const make = (seed) => (GEN || generateGalaxy)({ players: NP, seed, planetsPerPlayer: PER, ...(SHAPE ? { shape: SHAPE } : {}), ...(HOPS ? { homeHops: +HOPS } : {}) });
let GEN = null; // --gen file.js: another generator to compare with (e.g. an old galaxyGen.js)

export function measure(g) {
  const n = g.planets.length, adj = Array.from({ length: n }, () => []);
  for (const [a, b] of g.lanes) { adj[a].push(b); adj[b].push(a); }
  const bfs = (s) => { const d = new Array(n).fill(Infinity); d[s] = 0; const q = [s]; for (let i = 0; i < q.length; i++) for (const v of adj[q[i]]) if (d[v] === Infinity) { d[v] = d[q[i]] + 1; q.push(v); } return d; };
  const hops = g.spawns.map(bfs), P = g.spawns.length;
  // Each world belongs to the nearest starting world (ties shared).
  const own = new Array(P).fill(0), pay = new Array(P).fill(0), owner = new Array(n).fill(-1);
  for (let w = 0; w < n; w++) {
    if (g.planets[w].home >= 0) { owner[w] = g.planets[w].home; continue; }
    const m = Math.min(...hops.map((h) => h[w])), who = hops.map((h, k) => (h[w] === m ? k : -1)).filter((k) => k >= 0);
    for (const k of who) { own[k] += 1 / who.length; pay[k] += g.planets[w].income / who.length; }
    owner[w] = who.length === 1 ? who[0] : who.sort((a, b) => Math.hypot(g.planets[g.spawns[a]].x - g.planets[w].x, g.planets[g.spawns[a]].y - g.planets[w].y) - Math.hypot(g.planets[g.spawns[b]].x - g.planets[w].x, g.planets[g.spawns[b]].y - g.planets[w].y))[0]; // a tie: the nearer on the map
  }
  const border = Array.from({ length: P }, () => new Set());
  for (const [a, b] of g.lanes) if (owner[a] >= 0 && owner[b] >= 0 && owner[a] !== owner[b]) { border[owner[a]].add(owner[b]); border[owner[b]].add(owner[a]); }
  const R = g.regions, out = Array.from({ length: P }, () => ({})), coreShare = new Array(P).fill(0), regPay = new Array(P).fill(0);
  if (R) {
    for (let w = 0; w < n; w++) {
      if (R[w] < P) { if (g.planets[w].home < 0) regPay[R[w]] += g.planets[w].income; continue; }
      const m = Math.min(...hops.map((h) => h[w])), who = hops.map((h, k) => (h[w] === m ? k : -1)).filter((k) => k >= 0);
      for (const k of who) coreShare[k] += 1 / who.length;
    }
    for (const [a, b] of g.lanes) if (R[a] !== R[b]) for (const [x, y] of [[a, b], [b, a]]) if (R[x] < P) { const o = out[R[x]]; o[R[y]] = (o[R[y]] || 0) + 1; }
  }
  return g.spawns.map((s, k) => {
    const region = R ? { regPay: regPay[k], coreShare: coreShare[k], toCore: Math.min(...hops[k].filter((_, w) => R[w] === P)), coreLanes: out[k][P] || 0, sideLanes: [out[k][(k + 1) % P] || 0, out[k][(k + P - 1) % P] || 0] } : null;
    const others = hops[k].filter((_, w) => g.planets[w].home >= 0 && w !== s).sort((a, b) => a - b);
    return {
      nearest: others[0], second: others[1] ?? others[0], within3: others.filter((d) => d <= 3).length,
      near2: hops[k].filter((d) => d >= 1 && d <= 2).length, lanes: adj[s].length,
      own: own[k], pay: pay[k], borders: border[k].size, owner, region,
    };
  });
}

export function svg(g, title = '') {
  // As in the game only the home worlds are a player's (coloured); every other world is militia (grey). Lanes inside a
  // region are tinted its player's colour, lanes between two neighbours are white, lanes into the shared core yellow.
  const m = measure(g), P = g.spawns.length, reg = g.regions || m[0].owner, R = g.radius + 60;
  const hue = (k) => `hsl(${Math.round((k * 360) / P)},75%,60%)`;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-R} ${-R - 40} ${2 * R} ${2 * R + 40}" width="900" height="920" font-family="sans-serif"><rect x="${-R}" y="${-R - 40}" width="${2 * R}" height="${2 * R + 40}" fill="#070b14"/>`;
  s += `<text x="${-R + 20}" y="${-R}" fill="#cfd8e6" font-size="${Math.round(R / 26)}">${title}</text>`;
  const line = (a, b, c, w, o) => { const A = g.planets[a], B = g.planets[b]; s += `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${c}" stroke-opacity="${o}" stroke-width="${w}"/>`; };
  for (const [a, b] of g.lanes) if (reg[a] === reg[b]) line(a, b, reg[a] >= 0 && reg[a] < P ? hue(reg[a]) : '#77808f', 3, 0.5);
  for (const [a, b] of g.lanes) if (reg[a] !== reg[b]) line(a, b, g.regions && (reg[a] === P || reg[b] === P) ? '#ffd84a' : '#ffffff', 6, 0.95);
  for (const p of g.planets) {
    s += p.home >= 0 ? `<circle cx="${p.x}" cy="${p.y}" r="22" fill="${hue(p.home)}" stroke="#fff" stroke-width="4"/><text x="${p.x}" y="${p.y + 8}" font-size="22" text-anchor="middle" fill="#000">${m[p.home].nearest}</text>`
      : `<circle cx="${p.x}" cy="${p.y}" r="${7 + 5 * p.size}" fill="#9aa3b2"/>`;
  }
  return s + '</svg>';
}

if (process.argv[1].endsWith('map-fairness.mjs')) {
  if (arg('gen')) GEN = (await import(new URL(arg('gen'), `file://${process.cwd()}/`))).generateGalaxy;
  if (arg('svg')) { const seed = +arg('seed', 1), g = make(seed); writeFileSync(arg('svg'), svg(g, arg('title', `${NP} players, seed ${seed}`))); }
  const all = { nearest: [], second: [], within3: [], near2: [], lanes: [], own: [], pay: [], borders: [] }, spread = { near2: [], own: [], pay: [], borders: [] };
  let minNearest = Infinity;
  const regs = [], regSpread = { regPay: [] };
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const m = measure(make(seed));
    for (const k in all) for (const p of m) all[k].push(p[k]);
    for (const k in spread) { const v = m.map((p) => p[k]); spread[k].push(Math.min(...v) / Math.max(...v)); }
    minNearest = Math.min(minNearest, ...m.map((p) => p.nearest));
    if (m[0].region) { regs.push(...m.map((p) => p.region)); const v = m.map((p) => p.region.regPay); regSpread.regPay.push(Math.min(...v) / Math.max(...v)); }
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length, f = (x) => x.toFixed(2);
  const dist = (a) => { const c = {}; for (const x of a) c[x] = (c[x] || 0) + 1; return Object.keys(c).sort((x, y) => x - y).map((k) => `${k}: ${Math.round((100 * c[k]) / a.length)}%`).join(', '); };
  console.log(`${NP} players × ${PER} worlds, ${SEEDS} maps`);
  console.log(`hyperlanes to the nearest other start: ${dist(all.nearest)}  (average ${f(avg(all.nearest))}, worst ${minNearest})`);
  console.log(`hyperlanes to the second nearest:      ${dist(all.second)}  (average ${f(avg(all.second))})`);
  console.log(`other starts within 3 hyperlanes: average ${f(avg(all.within3))}, most ${Math.max(...all.within3)}`);
  console.log(`players bordering you: ${dist(all.borders)}`);
  console.log(`worst-off player ÷ best-off player on one map (1 = perfectly even), average over maps:`);
  console.log(`  worlds within 2 hyperlanes of home ${f(avg(spread.near2))} (range ${Math.min(...all.near2)}–${Math.max(...all.near2)}) · worlds nearest to you ${f(avg(spread.own))} (range ${f(Math.min(...all.own))}–${f(Math.max(...all.own))}) · their income ${f(avg(spread.pay))} · borders ${f(avg(spread.borders))}`);
  console.log(`home world lanes: ${dist(all.lanes)}`);
  if (regs.length) {
    const col = (k) => regs.map((x) => x[k]);
    console.log(`regions: lanes to each neighbour ${dist(regs.flatMap((x) => x.sideLanes))} · lanes into the core ${dist(col('coreLanes'))} · hyperlanes from home to the core ${dist(col('toCore'))}`);
    console.log(`  income of your own region ${Math.min(...col('regPay'))}–${Math.max(...col('regPay'))} cr/h (worst ÷ best on one map ${f(avg(regSpread.regPay))}) · core worlds nearest to you ${f(Math.min(...col('coreShare')))}–${f(Math.max(...col('coreShare')))} (average ${f(avg(col('coreShare')))})`);
  }
}
