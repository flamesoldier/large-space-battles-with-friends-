// --real 5: also plays the middle map with the game's own rules for that many days (one player, buying every 90 min).
// Which pays more over time: cargo trade or citizens? (owner, 25 Dec 2026: "my player says citizens eventually are more
// profitable than trade even though i designed trade to be more profitable")
// Usage: node tools/trade-vs-citizens.mjs [--seeds 5] [--clones 5] [--stops 5,8,12] [--base 100] [--scale 1] [--house 1]
// Real maps, resources, routes, trip times and prices; one player holds the 15 worlds nearest home. No pirates, no tolls.
//   cargo    merchant shipyards of one-hold haulers      vatship  merchant shipyards of one-unit cloning vat ships
//   dome     biosphere domes at home                     vatbld   cloning vats at home with a dome for every 100 they make
// Always reinvesting (owner, 25 Dec 2026: "all tests should be reinvesting tests"): 100,000 cr at the start, then every
// credit earned goes into more of the same thing at once. Shown: cr/h. --clones: citizens a unit makes a world a trip;
// --scale: × every cargo payment (0.5 = pirates take half); --births 2: Liberation Front; --royalty 2: Purist Regime;
// --house 1: merchants' clones need housing (domes bought for them, so the ship plus its domes is the price).
import { createWorld, worldLanes, runWorld, buyBuildings } from '../src/world/world.js';
import * as T from '../src/world/trade.js';
import * as E from '../src/shared/economy.js';
import { BT } from '../src/shared/blocks.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const SEEDS = +arg('seeds', 9), CL = +arg('clones', E.CLONES_PER_VAT), LENS = arg('stops', '5,8,12').split(',').map(Number), SCALE = +arg('scale', 1), HOUSE = +arg('house', 0), BIRTHS = +arg('births', 1), ROY = +arg('royalty', 1);
const W = 13, H = 12, mk = (u) => { const c = new Uint8Array(W * H); for (let y = 0; y < 10; y++) { for (let x = 1; x < 11; x++) c[y * W + x] = u; c[y * W] = BT.THRUSTER; c[y * W + 11] = c[y * W + 12] = BT.FRAME; } for (let x = 0; x < W; x++) c[10 * W + x] = c[11 * W + x] = BT.FRAME; c[10 * W + 12] = BT.HUB; return { name: 'x', cls: 'cruiser', w: W, h: H, cells: c, hub: 10 * W + 12, stance: 'line' }; };
const cargo = mk(BT.CARGO), vat = mk(BT.CLONE), PC = E.merchantYardPrice(cargo), PV = E.merchantYardPrice(vat), a = analyzeDesign(cargo);
const speed = a.maxSpeed;
console.log(`hauler ${designCost(cargo)} cr, yard ${PC}; vat ship ${designCost(vat)} cr, yard ${PV}; speed ${speed}; dome ${E.DOME_PRICE}, vat building ${E.VAT_PRICE}; clones ${CL}, cargo x${SCALE}, housing ${HOUSE ? 'needed' : 'ignored'}`);

function bestRoute(w, L) { // beam search from home for the best paying chain of L of the player's worlds
  const home = w.players[0].home, adj = worldLanes(w);
  let beam = [[home]];
  const val = (s) => T.quoteTrip(w, 0, home, s, { ships: 1, holds: 1, vats: 1, speed }).perHold ?? 0;
  for (let k = 1; k < L; k++) {
    const next = [];
    for (const s of beam) for (const v of adj.get(s[s.length - 1])) if (w.planets[v].owner === 0 && !s.includes(v)) next.push([...s, v]);
    if (!next.length) break;
    beam = next.map((s) => [val(s), s]).sort((x, y) => y[0] - x[0]).slice(0, 400).map((x) => x[1]);
  }
  const q = T.quoteTrip(w, 0, home, beam[0], { ships: 1, holds: 1, vats: 1, speed });
  return { path: beam[0], stops: beam[0].length, perHold: q.perHold, hours: q.hours };
}
const DT = E.MERCHANT_INTERVAL_MIN / 60, OWN = E.CITIZEN_TAX + E.CITIZEN_ROYALTY * ROY, fill = 1 - Math.pow(1 - E.POP_GROWTH, DT);
const DAYS = [1, 2, 3, 5, 7, 10, 15, 20];
function run(kind, R, start, grow) {
  let cr = start, n = 0, cit = 0, room = 0, earned = 0; const delay = Math.ceil(R.hours / DT), sent = [], inc = {}, tot = {};
  const per = CL * R.stops * BIRTHS; // citizens a vat ship makes a trip
  const price = kind === 'cargo' ? PC : kind === 'vatship' ? PV : kind === 'dome' ? E.DOME_PRICE : E.VAT_PRICE;
  for (let k = 0; k <= 20 * 24 / DT; k++) {
    const day = k * DT / 24;
    // money in over this step
    const back = sent[k - delay] ?? 0;
    let got = cit * OWN * DT;
    if (kind === 'cargo') got += back * R.perHold * SCALE;
    if (k) { cr += got; earned += got; }
    if (DAYS.includes(day)) { inc[day] = got / DT; tot[day] = earned; }
    let housing = 0;
    if (kind === 'vatship') { const m = back * per; cit += m; housing = HOUSE ? m / 100 * E.DOME_PRICE : 0; }
    if (kind === 'dome') { const g = Math.min(room, room * fill * BIRTHS); cit += g; room -= g; }
    if (kind === 'vatbld') { const m = n * E.VAT_RATE * DT * BIRTHS; cit += m; housing = m / 100 * E.DOME_PRICE; }
    if (housing) { cr -= housing; earned -= housing; }
    if ((k === 0 || grow) && cr > 0) { const b = cr / price; n += b; cr = 0; if (kind === 'dome') room += b * 100; }
    sent[k] = n;
  }
  return { inc, tot };
}
const f = (x) => (Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(1) + 'B' : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(0) + 'k' : x.toFixed(0)).padStart(8);
for (const L of LENS) {
  const rs = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const w = createWorld({ players: Array.from({ length: 8 }, (_, i) => ({ name: 'P' + i })), seed, planetsPerPlayer: 15 });
    if (!w.goods) T.setupTrade(w);
    const h = w.planets[w.players[0].home], adj = worldLanes(w), got = new Set([h.id]); // the 15 nearest worlds by lanes
    for (const id of got) { if (got.size >= 15) break; for (const v of adj.get(id)) if (got.size < 15 && !(w.planets[v].home > 0)) got.add(v); }
    for (const id of got) w.planets[id].owner = 0;
    rs.push(bestRoute(w, L));
  }
  rs.sort((x, y) => x.perHold - y.perHold);
  const R = rs[rs.length >> 1];
  console.log(`\n== best ${R.stops}-world route (middle of ${SEEDS} maps): ${R.perHold} cr a hold a trip, trip ${R.hours.toFixed(1)} h; range ${rs[0].perHold}-${rs[rs.length - 1].perHold}`);
  for (const [title, st, g, key] of [['reinvesting: cr/h', 1e5, true, 'inc']]) {
    console.log(`${title.padEnd(20)}${DAYS.map((d) => ('day ' + d).padStart(8)).join('')}`);
    for (const k of ['cargo', 'vatship', 'dome', 'vatbld']) { const r = run(k, R, st, g)[key]; console.log(`  ${k.padEnd(18)}${DAYS.map((d) => f(r[d])).join('')}`); }
  }
}
// The least a route must pay a hold for cargo to be ahead of each kind of citizens, everything reinvested.
console.log('\ncargo needs at least this much a hold a trip to be ahead (day 5 / 10 / 20)');
for (const [stops, hours] of [[3, 6], [5, 12], [8, 25], [12, 35]]) {
  const R = { stops, hours, perHold: 0 };
  const need = (k, day) => { const v = run(k, R, 1e5, true).inc[day]; for (let p = 100; p < 20000; p += 50) if (run('cargo', { ...R, perHold: p }, 1e5, true).inc[day] > v) return p; return '20000+'; };
  console.log(`  ${stops} worlds`.padEnd(12), ['vatship', 'dome', 'vatbld'].map((k) => `${k} ${[5, 10, 20].map((d) => need(k, d)).join(' / ')}`).join('   '));
}

if (+arg('real', 0)) {
  const days = +arg('real', 0), L = LENS[0], H1 = 3600e3; let realR;
  console.log(`\nthe real game rules, ${L}-world route, everything reinvested: credits earned an hour (over the 6 h before)`);
  for (const kind of ['cargo', 'vatship', 'dome']) {
    const w = createWorld({ players: [{ name: 'A' }, { name: 'B' }], seed: +arg('seed', 1), planetsPerPlayer: 15 }), me = w.players[0], home = me.home;
    const adj = worldLanes(w), got = new Set([home]);
    for (const id of got) { if (got.size >= 15) break; for (const v of adj.get(id)) if (got.size < 15 && !(w.planets[v].home > 0)) got.add(v); }
    for (const id of got) { w.planets[id].owner = 0; w.planets[id].garrison = []; }
    const R = bestRoute(w, L); realR = R;
    for (const id of got) if (!R.path.includes(id)) w.planets[id].owner = null;
    w.research = undefined; for (const id of R.path) w.citizens[id].p = id === home ? { p0: 1 } : {}; // nobody but the new citizens pays
    for (const id of R.path) w.citizens[id].d = 0;
    me.credits = 1e5;
    if (kind !== 'dome') { const r = T.setRoute(w, 0, home, R.path); if (!r.ok) throw new Error(r.error); }
    let spent = 0, last = 0; const out = [];
    for (let t = 0; t <= days * 24; t += 1.5) {
      runWorld(w, t * H1, () => { throw new Error('no battle expected'); });
      if (t && t % 6 === 0) { const e = me.credits + spent; if (t % 24 === 0) out.push(`day ${t / 24} ${f((e - last) / 6).trim()}`); last = e; }
      const price = kind === 'dome' ? E.DOME_PRICE : kind === 'cargo' ? PC : PV, n = Math.floor(me.credits / price);
      if (n < 1) continue;
      const r = kind === 'dome' ? buyBuildings(w, 0, home, 'dome', n) : T.buildMerchantYard(w, 0, home, kind === 'cargo' ? cargo : vat, n);
      if (!r.ok) throw new Error(r.error);
      spent += n * price;
    }
    console.log(`  ${kind.padEnd(9)} ${R.perHold} a hold, ${R.hours.toFixed(1)} h: ${out.join('  ')}\n${' '.repeat(12)}this tool's estimate: ${DAYS.filter((d) => d <= days).map((d) => `day ${d} ${f(run(kind, realR, 1e5, true).inc[d]).trim()}`).join('  ')}`);
  }
}
