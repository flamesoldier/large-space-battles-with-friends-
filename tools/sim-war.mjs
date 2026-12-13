// Usage: node tools/sim-war.mjs [--players 4] [--worlds 15] [--days 10] [--seeds 1-6] [--yards 2] [--login 24]
//                               [--spread 0.25] [--noise 0.12] [--micro 0] [--orders none] [--trace 0] [--json file]
//
// War games for the admirals (owner, 13 Dec 2026): whole galaxies played by stand-in players the way the owner's
// friends play (log in every --login hours, spend everything on shipyards at their --yards shipyard worlds, never buy
// defences in answer to an attack), with stand-in battles, so thousands of battles take seconds. Measures what the
// owner asked the admirals for: close battles, shipyard worlds kept, good trades, nobody sitting idle, wars that
// still move and end.
//
// Stand-in battles: each side's strength = credits × the player's hidden design quality (--spread: the spread of
// quality between players, as real designs differ; credits alone don't decide real battles) × its admirals' bonuses
// × luck (--noise). The stronger side wins and keeps √(1 − r²) of its ships (Lanchester's square law, r = weaker :
// stronger); the weaker side routs with a tenth of r of its ships.
//
// --micro P: player 0 is "always online" and plays policy P by hand (see MICRO below), everyone else leaves it to
// their admirals: does watching all day beat logging in once?

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as W from '../src/world/world.js';
import { makeDesign } from '../src/shared/designs.js';
import { mulberry32, hash32 } from '../src/shared/rng.js';
import { HOUR_MS } from '../src/world/rules.js';
import { Battle } from '../src/sim/battle.js';
import { readBattle, shipColors, battleOptions } from '../src/world/battleSetup.js';
import { packReplay } from '../src/shared/replayFormat.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const NP = +arg('players', 4), WORLDS = +arg('worlds', 15), DAYS = +arg('days', 10), YARDS = +arg('yards', 2), LOGIN = +arg('login', 24);
const REAL = +arg('real', 0); // --real 1: fight every battle in the real battle engine (slow: use --login 9999 --days 4 so fleets stay small)
const SPREAD = +arg('spread', 0.25), NOISE = +arg('noise', 0.12), MICRO = arg('micro', '0'), TRACE = +arg('trace', 0), ORDERS = arg('orders', 'none');
const seedArg = String(arg('seeds', '1-6')), SEEDS = seedArg.includes('-') ? (() => { const [a, b] = seedArg.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); })() : seedArg.split(',').map(Number);
const CLASSES = ['frigate', 'destroyer', 'cruiser'];
// --opt leash=0,power=0: switch parts of the war council off (world.js PLAN_OPTIONS), to measure what each is worth
for (const kv of String(arg('opt', '')).split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (W.PLAN_OPTIONS && k in W.PLAN_OPTIONS) W.PLAN_OPTIONS[k] = v !== '0' && v !== 'false'; else console.error(`unknown option ${k}`); }

const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function playGame(seed, opt = {}) {
  const o = { players: NP, worlds: WORLDS, days: DAYS, yards: YARDS, login: LOGIN, spread: SPREAD, noise: NOISE, micro: MICRO, orders: ORDERS, trace: TRACE, real: REAL, ...opt };
  const w = W.createWorld({ players: Array.from({ length: o.players }, (_, i) => ({ name: `P${i}` })), seed, planetsPerPlayer: o.worlds });
  delete w.research; // everything open: this is about fleets, not the tech tree
  for (const pl of w.players) { pl.homeSet = true; pl.claimed = true; }
  const rnd = mulberry32(hash32(seed * 7919 + 13));
  // Hidden design quality (what a credit of this player's ships is really worth in a fight) and one design each.
  const quality = w.players.map(() => Math.exp(gauss(rnd) * o.spread));
  const design = w.players.map((p, i) => ({ ...makeDesign(CLASSES[(i + seed) % CLASSES.length], seed * 100 + i), name: `${p.name} ship` }));
  if (o.q0) o.q0(quality);
  const loginAt = w.players.map(() => Math.floor(rnd() * o.login) * HOUR_MS);
  const yardWorlds = (pid) => { // home first, then the player's worlds nearest home
    const H = w.planets[w.players[pid].home], mine = w.planets.filter((P) => P.owner === pid);
    const have = mine.filter((P) => P.yards.length).sort((a, b) => b.yards.length - a.yards.length);
    const rest = mine.filter((P) => !P.yards.length).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y));
    return [...have, ...rest].slice(0, Math.max(1, o.yards));
  };
  const shop = (pid) => {
    const pl = w.players[pid];
    if (pl.eliminated) return;
    const ys = yardWorlds(pid);
    if (!ys.length) return;
    const q = W.quoteShipyard(w, ys[0].id, design[pid]);
    let n = Math.min(2000, Math.floor(pl.credits / Math.max(1, q.price)));
    if (!(n > 0)) return;
    // the first shipyard world keeps half of the shipyards, the others share the rest (a home world with most of the yards, like the owner's games)
    const tot = ys.reduce((s, P) => s + P.yards.length, 0) + n;
    ys.forEach((P, k) => {
      const want = Math.round(tot * (ys.length === 1 ? 1 : k === 0 ? 0.5 : 0.5 / (ys.length - 1))) - P.yards.length;
      let c = Math.max(0, Math.min(n, k === ys.length - 1 ? n : want));
      while (c > 0) { const m = Math.min(c, 100); if (!W.buildShipyard(w, pid, P.id, design[pid], m).ok) break; c -= m; n -= m; }
    });
  };
  const M = {
    seed, quality, battles: [], idle: {}, idleV: {}, samples: 0, yardAttacked: 0, yardLost: 0, yardLostAway: 0, homeLost: 0, emptyCaptures: 0, playerCaptures: 0, militiaCaptures: 0,
    out: [], waitingShare: [], worldsByDay: [], destroyed: new Array(o.players).fill(0), lost: new Array(o.players).fill(0), winnerAt: null, disbands: 0, flipBacks: 0,
  };
  const bump = (m, k, v = 1) => { m[k] = (m[k] || 0) + v; };
  const str = (B, team) => { // true strength of a team
    let s = 0;
    for (const g of B.groups) if (g.team === team) s += g.n * W.worthOf(w, g.design) * (g.owner === null || g.owner === undefined ? 1 : quality[g.owner] ?? 1) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1));
    return s;
  };
  const resolve = (B) => {
    const teams = [...new Set(B.groups.map((g) => g.team))];
    const sideOf = {}; for (const g of B.groups) sideOf[g.team] = g.side;
    const S = [0, 0], V = [0, 0];
    for (const t of teams) { S[sideOf[t]] += str(B, t); }
    for (const g of B.groups) V[g.side] += g.n * W.worthOf(w, g.design);
    const r0 = mulberry32(hash32(B.seed ^ 0x9e3779b9));
    const L = [S[0] * Math.exp(gauss(r0) * o.noise), S[1] * Math.exp(gauss(r0) * o.noise)];
    const top = L[0] > L[1] ? 0 : 1, r = L[top] > 0 ? Math.min(1, L[1 - top] / L[top]) : 0;
    const keepW = Math.sqrt(Math.max(0, 1 - r * r)), keepL = 0.1 * r;
    const routed = []; for (const t of teams) routed[t] = sideOf[t] !== top;
    const foes = (t) => teams.filter((u) => sideOf[u] !== sideOf[t]);
    const groups = B.groups.map((g) => {
      const keep = g.side === top ? keepW : keepL, x = g.n * keep;
      const survived = g.flag !== undefined ? (g.side === top ? 1 : 0) : Math.min(g.n, Math.floor(x) + (r0() < x - Math.floor(x) ? 1 : 0));
      const killedBy = []; const fs = foes(g.team), fS = fs.reduce((s, u) => s + str(B, u), 0) || 1;
      for (const u of fs) killedBy[u] = (g.n - survived) * (str(B, u) / fS);
      return { ...g, survived, killedBy, dealt: g.n * W.worthOf(w, g.design) };
    });
    return { result: { attackerWon: top === 0, routed, seconds: 120 + 300 * r, groups }, S, V, r };
  };

  // The real thing (--real): the battle engine decides, as on the server. True strength isn't known then, so closeness is
  // judged by the outcome: how much of its value the winning side had left.
  const resolveReal = (B) => {
    const b = new Battle({ designs: B.designs, ships: B.ships, seed: B.seed, maxTime: B.maxTime, ...battleOptions(B) });
    while (!b.done) b.step();
    const result = readBattle(b, B), V = [0, 0], left = [0, 0];
    for (const g of result.groups) { const c = W.worthOf(w, g.design); V[g.side] += g.n * c; left[g.side] += g.survived * c; }
    let bytes = null;
    if (o.keepReplays && B.groups.reduce((a, g) => a + g.n, 0) <= o.keepReplays) { const rep = b.toReplay(); rep.meta.colors = shipColors(B); bytes = packReplay(rep.meta, rep.cols); }
    return { result, S: V, V, left, bytes, seconds: result.seconds };
  };

  // ---- an always-online player 0 (--micro): the things a person watching all day would do with today's orders
  const micro = () => {
    if (o.micro === '0' || w.players[0].eliminated) return;
    for (const A of W.admiralsOf(w, 0)) {
      if (!A.active) continue;
      const V = W.fleetValue(w, W.admiralShips(w, A)), wait = W.fleetValue(w, W.waitingFor(w, A));
      if (o.micro.includes('h') && A.at !== A.planet && wait > V && !A.recall) W.setAdmiralOrder(w, 0, A.id, { kind: 'home' });
      if (o.micro.includes('a') && A.at !== null && V > 0) { // attack the weakest enemy shipyard world he can see
        let best = null;
        for (const P of w.planets) {
          if (P.owner === null || P.owner === 0 || !P.yards.length || !W.hostile(w, 0, P.owner)) continue;
          const def = P.garrison.reduce((s, g) => s + g.n * W.worthOf(w, g.design), 0);
          const d = Math.hypot(P.x - w.planets[A.at].x, P.y - w.planets[A.at].y);
          if (V >= 1.5 * def && (!best || d < best.d)) best = { P, d };
        }
        if (best && !(A.order?.kind === 'attack' && A.order.to === best.P.id)) W.setAdmiralOrder(w, 0, A.id, { kind: 'attack', to: best.P.id });
        else if (!best && A.order?.kind === 'attack') W.setAdmiralOrder(w, 0, A.id, { kind: 'none' });
      }
    }
  };
  // ---- standing orders for every player (--orders): what if people use the order buttons and then leave?
  const standing = (pid) => {
    if (o.orders === 'none') return;
    const r = mulberry32(hash32(seed * 31 + pid * 977 + Math.floor(w.clock / HOUR_MS)));
    for (const A of W.admiralsOf(w, pid)) {
      if (!A.active) continue;
      if (o.orders === 'defend') W.setAdmiralOrder(w, pid, A.id, { kind: 'defend', to: A.planet });
      else if (o.orders === 'attack') {
        const foes = w.planets.filter((P) => P.owner !== null && P.owner !== pid && W.hostile(w, pid, P.owner) && P.yards.length);
        if (foes.length) W.setAdmiralOrder(w, pid, A.id, { kind: 'attack', to: foes[Math.floor(r() * foes.length)].id });
      } else if (o.orders === 'mixed') {
        const x = r();
        if (x < 0.25) W.setAdmiralOrder(w, pid, A.id, { kind: 'defend', to: A.planet });
        else if (x < 0.5) { const foes = w.planets.filter((P) => P.owner !== null && P.owner !== pid && W.hostile(w, pid, P.owner)); if (foes.length) W.setAdmiralOrder(w, pid, A.id, { kind: 'attack', to: foes[Math.floor(r() * foes.length)].id }); }
        else W.setAdmiralOrder(w, pid, A.id, { kind: 'none' });
      }
    }
  };

  const sample = () => {
    M.samples++;
    for (const A of Object.values(w.admirals)) {
      if (!A.active || w.players[A.owner].eliminated) continue;
      const ships = W.admiralShips(w, A), v = W.fleetValue(w, ships);
      let st;
      if (A.at === null) { const f = w.fleets.find((x) => x.id === A.fleet); st = f?.wait != null ? 'siege' : f?.retreat ? 'retreat' : 'flying'; }
      else st = W.admiralWaits(w, A) ?? 'leaving';
      if (st === 'home' && !v) st = 'home-empty';
      bump(M.idle, st); bump(M.idleV, st, v);
    }
    let lead = 0, wait = 0;
    for (const A of Object.values(w.admirals)) if (A.active) { lead += W.fleetValue(w, W.admiralShips(w, A)); wait += W.fleetValue(w, W.waitingFor(w, A)); }
    if (lead + wait > 0) M.waitingShare.push(wait / (lead + wait));
  };

  const end = o.days * 24 * HOUR_MS;
  let nextHour = 0, nextDay = 0;
  const flips = new Map();
  for (const pl of w.players) shop(pl.id);
  for (const A of Object.values(w.admirals)) A.custom = true;
  W.dispatchAll(w);
  for (let guard = 0; guard < 5e6 && w.clock < end && w.winner === null; guard++) {
    const stop = Math.min(end, nextHour);
    const ev = W.dueEvent(w, stop);
    if (!ev) {
      W.advanceTo(w, stop);
      if (stop === nextHour) {
        const h = Math.round(w.clock / HOUR_MS);
        for (const pl of w.players) if ((w.clock - loginAt[pl.id]) % (o.login * HOUR_MS) === 0) { shop(pl.id); standing(pl.id); }
        micro();
        if (h % 2 === 0) sample();
        if (w.clock >= nextDay) { M.worldsByDay.push(w.players.map((p) => w.planets.filter((P) => P.owner === p.id).length)); nextDay += 24 * HOUR_MS; }
        if (w.auto) W.dispatchAll(w);
        nextHour += HOUR_MS;
      }
      continue;
    }
    W.advanceTo(w, ev.at);
    const plan = W.planEvent(w, ev, { lite: !o.real });
    let res = null, info = null;
    const P = ev.kind === 'siege' ? w.planets[ev.siege.planet] : null;
    const before = P ? { owner: P.owner, yards: P.yards.length, admHere: P.owner !== null && Object.values(w.admirals).some((A) => A.active && A.planet === P.id && A.owner === P.owner && A.at === P.id) } : null;
    if (o.pre) o.pre(w, ev, plan);
    const ratedAt = new Proxy({}, { get: (_, k) => Math.exp(w.power?.[k] || 0) }); // the ratings before this battle taught anything
    if (plan.kind === 'battle') { const x = o.real ? resolveReal(plan.battle) : resolve(plan.battle); res = x.result; info = x; }
    const dis0 = Object.values(w.admirals).filter((A) => !A.active).length;
    W.applyEvent(w, ev, plan, res);
    for (const A of Object.values(w.admirals)) A.custom = true; // keep the level-1 ship: ready-made ships of very high levels take minutes to generate
    if (o.hook) o.hook(w, ev, plan);
    M.disbands += Math.max(0, Object.values(w.admirals).filter((A) => !A.active).length - dis0);
    if (P) {
      const taken = P.owner !== before.owner;
      if (plan.kind === 'battle') {
        const B = plan.battle, owners = [...new Set(B.groups.map((g) => g.owner))];
        const atk = [...new Set(B.groups.filter((g) => g.side === 0).map((g) => g.owner))], def = [...new Set(B.groups.filter((g) => g.side === 1).map((g) => g.owner))];
        const pvp = atk.some((x) => x !== null) && def.some((x) => x !== null);
        const fleetDef = B.groups.some((g) => g.side === 1 && !g.fixed && g.owner !== null);
        M.battles.push({ t: w.clock / HOUR_MS, planet: P.id, name: P.name, pvp, V: info.V, S: info.S, taken, yards: before.yards, atk, def, owners: owners.length, fleetDef,
          ...(info.left ? { left: info.left, bytes: info.bytes, seconds: info.seconds, ships: B.groups.reduce((a, g) => a + g.n, 0), rated: [0, 1].map((sd) => B.groups.filter((g) => g.side === sd).reduce((a, g) => a + g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * ratedAt[g.owner ?? 'm'], 0)) } : {}) });
        for (const g of res.groups) if (g.owner !== null && g.owner !== undefined && g.flag === undefined) {
          const c = (g.n - g.survived) * W.worthOf(w, g.design);
          M.lost[g.owner] += c;
          g.killedBy.forEach((n, t) => { const ow = B.owners[t]; if (n > 0 && ow !== null && ow !== undefined && M.destroyed[ow] !== undefined) M.destroyed[ow] += n * W.worthOf(w, g.design); });
        }
        if (pvp && before.yards && before.owner !== null) { M.yardAttacked++; if (taken) { M.yardLost++; if (!before.admHere) M.yardLostAway++; } }
      } else if (taken && before.owner !== null && before.yards) { M.yardAttacked++; M.yardLost++; if (!before.admHere) M.yardLostAway++; }
      if (taken) {
        const h = flips.get(P.id); if (h && h.prev === P.owner && w.clock - h.t < 24 * HOUR_MS) M.flipBacks++;
        flips.set(P.id, { prev: before.owner, t: w.clock });
        if (before.owner === null) M.militiaCaptures++;
        else { M.playerCaptures++; if (plan.kind !== 'battle') M.emptyCaptures++; if (w.planets[w.players[before.owner].home] === P) M.homeLost++; }
      }
    }
    for (const pl of w.players) if (pl.eliminated && !M.out.some((x) => x.id === pl.id)) M.out.push({ id: pl.id, day: w.clock / HOUR_MS / 24 });
  }
  M.days = w.clock / HOUR_MS / 24; M.winner = w.winner; M.world = o.keepWorld ? w : undefined;
  M.final = w.players.map((p) => ({ worlds: w.planets.filter((P) => P.owner === p.id).length, yards: w.planets.reduce((s, P) => s + (P.owner === p.id ? P.yards.length : 0), 0), out: p.eliminated }));
  M.militiaLeft = w.planets.filter((P) => P.owner === null).length;
  return M;
}

// ---------------------------------------------------------------- report
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
export function summarize(runs) {
  const pvp = runs.flatMap((m) => m.battles.filter((b) => b.pvp));
  const q = (b, k) => Math.max(b[k][0], b[k][1]) / Math.max(1, Math.min(b[k][0], b[k][1]));
  const sR = pvp.map((b) => q(b, 'S')), vR = pvp.map((b) => q(b, 'V'));
  const idle = {}, idleV = {}; let samples = 0;
  for (const m of runs) { for (const [k, v] of Object.entries(m.idle)) idle[k] = (idle[k] || 0) + v; for (const [k, v] of Object.entries(m.idleV)) idleV[k] = (idleV[k] || 0) + v; samples++; }
  const tot = Object.values(idle).reduce((a, b) => a + b, 0), totV = Object.values(idleV).reduce((a, b) => a + b, 0);
  const defWin = pvp.filter((b) => !b.taken).length;
  const sum = (k) => runs.reduce((s, m) => s + m[k], 0);
  const kd = runs.flatMap((m) => m.destroyed.map((d, i) => (m.lost[i] > 0 ? d / m.lost[i] : NaN)).filter((x) => x === x));
  // does design quality still pay? worlds held at the end by the best and worst designer in each galaxy
  let bestW = 0, worstW = 0; for (const m of runs) { const hi = m.quality.indexOf(Math.max(...m.quality)), lo = m.quality.indexOf(Math.min(...m.quality)); bestW += m.final[hi].worlds; worstW += m.final[lo].worlds; }
  // good trades: what each galaxy's best and worst designer destroyed for every credit lost
  const kdOf = (pick) => med(runs.map((m) => { const i = m.quality.indexOf(pick(...m.quality)); return m.destroyed[i] / Math.max(1, m.lost[i]); }));
  const busy = ['flying', 'siege', 'leaving', 'retreat'];
  // real battles: how much of its value the winning side kept (a close battle leaves the winner little)
  const kept = pvp.filter((b) => b.left).map((b) => Math.max(b.left[0] / Math.max(1, b.V[0]), b.left[1] / Math.max(1, b.V[1])));
  const out = {
    ...(kept.length ? { realBattles: kept.length, winnerKeptMedian: pct(med(kept) * 100, 100), hardFought: pct(kept.filter((x) => x <= 0.5).length, kept.length), walkovers: pct(kept.filter((x) => x > 0.8).length, kept.length) } : {}),
    galaxies: runs.length, days: +(sum('days') / runs.length).toFixed(1),
    pvpBattles: pvp.length, pvpPerGalaxyDay: +(pvp.length / sum('days')).toFixed(1),
    close125: pct(sR.filter((x) => x <= 1.25).length, sR.length), close15: pct(sR.filter((x) => x <= 1.5).length, sR.length), over3: pct(sR.filter((x) => x > 3).length, sR.length), medianTrue: +med(sR).toFixed(2),
    close15credits: pct(vR.filter((x) => x <= 1.5).length, vR.length), medianCredits: +med(vR).toFixed(2),
    defenderKeeps: pct(defWin, pvp.length),
    yardAttacked: sum('yardAttacked'), yardLost: sum('yardLost'), yardLostAway: sum('yardLostAway'), homeLost: sum('homeLost'),
    playerWorldsTaken: sum('playerCaptures'), takenNoBattle: sum('emptyCaptures'), takenBackWithin24h: sum('flipBacks'), militiaTaken: sum('militiaCaptures'), militiaLeft: sum('militiaLeft'),
    knockedOut: runs.reduce((s, m) => s + m.out.length, 0), won: runs.filter((m) => m.winner !== null).length, disbands: sum('disbands'),
    busyTime: pct(busy.reduce((s, k) => s + (idle[k] || 0), 0), tot), busyValue: pct(busy.reduce((s, k) => s + (idleV[k] || 0), 0), totV),
    idle: Object.fromEntries(Object.entries(idle).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${pct(v, tot)} / ${pct(idleV[k] || 0, totV)}`])),
    waitingAtHome: pct(runs.reduce((s, m) => s + m.waitingShare.reduce((a, b) => a + b, 0), 0), runs.reduce((s, m) => s + m.waitingShare.length, 0)),
    killToLossMedian: +med(kd).toFixed(2), killToLossSpread: `${Math.min(...kd).toFixed(2)}–${Math.max(...kd).toFixed(2)}`,
    bestDesignerKD: +kdOf(Math.max).toFixed(2), worstDesignerKD: +kdOf(Math.min).toFixed(2),
    bestDesignerWorlds: +(bestW / runs.length).toFixed(1), worstDesignerWorlds: +(worstW / runs.length).toFixed(1),
  };
  return out;
}

if (process.argv[1]?.endsWith('sim-war.mjs')) {
  const t0 = performance.now(), runs = [];
  const REPLAYS = arg('replays'); // --replays dir (with --real): writes the typical (median winner-kept) player-vs-player battle's replay there
  for (const s of SEEDS) { runs.push(playGame(s, REPLAYS ? { keepReplays: 900 } : {})); if (TRACE) console.log(`seed ${s}: ${runs.at(-1).battles.length} battles, out ${JSON.stringify(runs.at(-1).out)}, worlds ${JSON.stringify(runs.at(-1).final.map((f) => f.worlds))} militia ${runs.at(-1).militiaLeft}`); }
  const out = summarize(runs);
  if (MICRO !== '0') { // player 0 by hand against the rest
    out.micro = { p0Worlds: +(runs.reduce((s, m) => s + m.final[0].worlds, 0) / runs.length).toFixed(1), othersWorlds: +(runs.reduce((s, m) => s + m.final.slice(1).reduce((a, f) => a + f.worlds, 0) / (m.final.length - 1), 0) / runs.length).toFixed(1),
      p0Out: runs.filter((m) => m.final[0].out).length, p0KD: +med(runs.map((m) => m.destroyed[0] / Math.max(1, m.lost[0]))).toFixed(2) };
  }
  console.log(JSON.stringify(out, null, 1));
  console.log(`(${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  if (REPLAYS) {
    const all = runs.flatMap((m) => m.battles.filter((b) => b.pvp && b.bytes && b.ships >= 120)).map((b) => ({ b, kept: Math.max(b.left[0] / b.V[0], b.left[1] / b.V[1]) })).sort((x, y) => x.kept - y.kept);
    mkdirSync(REPLAYS, { recursive: true });
    const put = (name, x) => { if (!x) return; writeFileSync(join(REPLAYS, `${name}.bin`), x.b.bytes); writeFileSync(join(REPLAYS, `${name}.json`), JSON.stringify({ name: x.b.name, ships: x.b.ships, credits: x.b.V, left: x.b.left, winnerKept: x.kept, rated: x.b.rated, hour: x.b.t, taken: x.b.taken })); };
    put('typical', all[all.length >> 1]); put('closest', all[0]); put('quarter', all[all.length >> 2]); put('threequarter', all[(3 * all.length) >> 2]);
    console.log(`replays of ${all.length} battles considered: ${REPLAYS}`);
  }
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(runs.map((m) => ({ ...m, world: undefined, battles: m.battles.map((b) => ({ ...b, bytes: undefined })) }))));
}
