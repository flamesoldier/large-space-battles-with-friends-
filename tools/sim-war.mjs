// Usage: node tools/sim-war.mjs [--players 4] [--worlds 15] [--days 10] [--seeds 1-6] [--yards 2] [--login 24]
//                               [--spread 0.25] [--noise 0.12] [--micro 0] [--orders none] [--trace 0] [--json file]
//                               [--designs 1] [--rps 0] [--counter 0]   (several designs a player, match-ups, counter-designs: see playGame)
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
const DESIGNS = +arg('designs', 1), RPS = +arg('rps', 0), COUNTER = +arg('counter', 0);
const SPREAD = +arg('spread', 0.25), NOISE = +arg('noise', 0.12), MICRO = arg('micro', '0'), TRACE = +arg('trace', 0), ORDERS = arg('orders', 'none');
const seedArg = String(arg('seeds', '1-6')), SEEDS = seedArg.includes('-') ? (() => { const [a, b] = seedArg.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); })() : seedArg.split(',').map(Number);
const CLASSES = ['frigate', 'destroyer', 'cruiser'];
// --opt leash=0,power=0: switch parts of the war council off (world.js PLAN_OPTIONS), to measure what each is worth
for (const kv of String(arg('opt', '')).split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (W.PLAN_OPTIONS && k in W.PLAN_OPTIONS) W.PLAN_OPTIONS[k] = v !== '0' && v !== 'false'; else console.error(`unknown option ${k}`); }

const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function playGame(seed, opt = {}) {
  const o = { players: NP, worlds: WORLDS, days: DAYS, yards: YARDS, login: LOGIN, spread: SPREAD, noise: NOISE, micro: MICRO, orders: ORDERS, trace: TRACE, real: REAL, designs: DESIGNS, rps: RPS, counter: COUNTER, ...opt };
  const w = W.createWorld({ players: Array.from({ length: o.players }, (_, i) => ({ name: `P${i}` })), seed, planetsPerPlayer: o.worlds });
  delete w.research; // everything open: this is about fleets, not the tech tree
  for (const pl of w.players) { pl.homeSet = true; pl.claimed = true; }
  const rnd = mulberry32(hash32(seed * 7919 + 13));
  // Hidden design quality (what a credit of this player's ships is really worth in a fight) and one design each.
  const quality = w.players.map(() => Math.exp(gauss(rnd) * o.spread));
  if (o.q0) o.q0(quality);
  // --designs N: each player builds N designs, each with its own hidden quality (round the player's) and a type 0/1/2;
  // --rps m: a type beats the next one round (a design is worth e^m of its credits against a fleet of the type it beats,
  // e^-m against the one that beats it); --counter d: from day d each player brings in a new design at a login, of the type
  // that beats what the enemy that hurt them most fields, and goes on building only that.
  const truth = new Map(); // design name → { q (log quality), type }
  let made = 0;
  const newDesign = (pid, type, tag = '') => {
    const d = { ...makeDesign(CLASSES[(pid + seed + made) % CLASSES.length], seed * 100 + pid + 17 * made), name: `${w.players[pid].name} ship ${++made}${tag}` };
    truth.set(d.name, { q: Math.log(quality[pid]) + (o.designs > 1 || tag ? gauss(rnd) * o.spread * 0.7 : 0), type: type ?? Math.floor(rnd() * 3) });
    return d;
  };
  const designs = w.players.map((p, i) => Array.from({ length: Math.max(1, o.designs) }, () => newDesign(i)));
  const design = designs.map((L) => L[0]);
  const truthOf = (id) => truth.get(w.designs[id]?.name) || null;
  const hurtBy = w.players.map(() => ({})), countered = w.players.map(() => false);
  const beats = (a, b) => (a === b ? 0 : (a + 1) % 3 === b ? 1 : -1);
  const loginAt = w.players.map(() => Math.floor(rnd() * o.login) * HOUR_MS);
  const yardWorlds = (pid) => { // home first, then the player's worlds nearest home
    const H = w.planets[w.players[pid].home], mine = w.planets.filter((P) => P.owner === pid);
    const have = mine.filter((P) => P.yards.length).sort((a, b) => W.countYards(b.yards) - W.countYards(a.yards));
    const rest = mine.filter((P) => !P.yards.length).sort((a, b) => Math.hypot(a.x - H.x, a.y - H.y) - Math.hypot(b.x - H.x, b.y - H.y));
    return [...have, ...rest].slice(0, Math.max(1, o.yards));
  };
  // A counter-design (--counter): once, from that day on, against whoever has hurt them most: a new design of the type that
  // beats what that enemy fields; every shipyard is changed to it with Edit (what players do) and new ones build it.
  const counter = (pid) => {
    if (!o.counter || countered[pid] || w.players[pid].eliminated || w.clock < o.counter * 24 * HOUR_MS) return;
    const worst = Object.entries(hurtBy[pid]).sort((a, b) => b[1] - a[1])[0];
    if (!worst) return;
    const types = [0, 0, 0];
    for (const P of w.planets) for (const g of P.garrison) if (g.owner === +worst[0]) { const t = truthOf(g.design); if (t) types[t.type] += g.n * W.worthOf(w, g.design); }
    const theirs = types.indexOf(Math.max(...types));
    designs[pid] = [newDesign(pid, (theirs + 2) % 3, ' counter')]; design[pid] = designs[pid][0]; countered[pid] = true;
    for (const P of w.planets) if (P.owner === pid) for (const d of new Set(P.yards.map((y) => y.design))) W.editShipyards(w, pid, P.id, d, design[pid]);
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
    const tot = ys.reduce((s, P) => s + W.countYards(P.yards), 0) + n;
    ys.forEach((P, k) => {
      const want = Math.round(tot * (ys.length === 1 ? 1 : k === 0 ? 0.5 : 0.5 / (ys.length - 1))) - W.countYards(P.yards);
      let c = Math.max(0, Math.min(n, k === ys.length - 1 ? n : want));
      const L = designs[pid];
      for (let j = 0; j < L.length && c > 0; j++) {
        let part = j === L.length - 1 ? c : Math.round(c / (L.length - j));
        while (part > 0) { const m = Math.min(part, 100); if (!W.buildShipyard(w, pid, P.id, L[j], m).ok) { part = 0; c = 0; break; } part -= m; c -= m; n -= m; }
      }
    });
  };
  const M = {
    seed, quality, battles: [], idle: {}, idleV: {}, samples: 0, yardAttacked: 0, yardLost: 0, yardLostAway: 0, homeLost: 0, emptyCaptures: 0, playerCaptures: 0, militiaCaptures: 0,
    out: [], waitingShare: [], worldsByDay: [], destroyed: new Array(o.players).fill(0), lost: new Array(o.players).fill(0), winnerAt: null, disbands: 0, flipBacks: 0,
  };
  const bump = (m, k, v = 1) => { m[k] = (m[k] || 0) + v; };
  // What a credit of this group is really worth against the other side: its design's hidden quality, and its type against theirs.
  const eff = (B, g) => {
    const t = g.flag !== undefined ? null : truthOf(g.design);
    let k = t ? Math.exp(t.q) : g.owner === null || g.owner === undefined || g.flag !== undefined ? 1 : quality[g.owner] ?? 1;
    if (t && o.rps) {
      let adv = 0, tot = 0;
      for (const h of B.groups) if (h.side !== g.side) { const u = truthOf(h.design), v = h.n * W.worthOf(w, h.design); tot += v; if (u) adv += v * beats(t.type, u.type); }
      if (tot > 0) k *= Math.exp(o.rps * adv / tot);
    }
    return k;
  };
  const str = (B, team) => { // true strength of a team
    let s = 0;
    for (const g of B.groups) if (g.team === team) s += g.n * W.worthOf(w, g.design) * eff(B, g) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1));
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
    const mean = [0, 1].map((sd) => S[sd] / Math.max(1, B.groups.reduce((a, g) => a + (g.side === sd ? g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) : 0), 0)));
    const groups = B.groups.map((g) => {
      const e = eff(B, g), rel = e / (mean[g.side] || 1); // the better designs of a fleet lose fewer and deal more
      const keep = 1 - Math.min(1, (1 - (g.side === top ? keepW : keepL)) / Math.max(0.2, rel)), x = g.n * keep;
      const survived = g.flag !== undefined ? (g.side === top ? 1 : 0) : Math.min(g.n, Math.floor(x) + (r0() < x - Math.floor(x) ? 1 : 0));
      const killedBy = []; const fs = foes(g.team), fS = fs.reduce((s, u) => s + str(B, u), 0) || 1;
      for (const u of fs) killedBy[u] = (g.n - survived) * (str(B, u) / fS);
      return { ...g, survived, killedBy, dealt: g.n * W.worthOf(w, g.design) * e };
    });
    return { result: { attackerWon: top === 0, routed, seconds: 120 + 300 * r, groups }, S, V, r };
  };

  // The real thing (--real): the battle engine decides, as on the server. True strength isn't known then, so closeness is
  // judged by the outcome: how much of its value the winning side had left.
  const resolveReal = (B) => {
    // --real with --spread: each design's hidden quality is real here too: its ships deal and take that much more or less
    // (the engine's own damage and health multipliers, the ones admirals' bonuses use), unknown to the council.
    if (o.spread > 0 && o.designs > 0) for (const sh of B.ships) { const t = truth.get(B.designs[sh.design]?.name); if (t) { const m = Math.exp(t.q); sh.dmgK = (sh.dmgK || 1) * m; sh.hpK = (sh.hpK || 1) * m; } }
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
      } else if (o.orders === 'all') { // every button a player has, Fight a player and Come home too (tools/admiral-audit.mjs)
        const x = r(), foes = w.planets.filter((P) => P.owner !== null && P.owner !== pid && W.hostile(w, pid, P.owner));
        if (x < 0.15) W.setAdmiralOrder(w, pid, A.id, { kind: 'defend', to: A.planet });
        else if (x < 0.35) { if (foes.length) W.setAdmiralOrder(w, pid, A.id, { kind: 'attack', to: foes[Math.floor(r() * foes.length)].id }); }
        else if (x < 0.6) { if (foes.length) W.setAdmiralOrder(w, pid, A.id, { kind: 'player', to: foes[Math.floor(r() * foes.length)].owner }); }
        else if (x < 0.7) W.setAdmiralOrder(w, pid, A.id, { kind: 'home' });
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
  const flips = new Map(), old = {};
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
        for (const pl of w.players) { if (o.login > 1000 || (w.clock - loginAt[pl.id]) % (o.login * HOUR_MS) === 0) counter(pl.id); if ((w.clock - loginAt[pl.id]) % (o.login * HOUR_MS) === 0) { shop(pl.id); standing(pl.id); } }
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
    const before = P ? { owner: P.owner, yards: W.countYards(P.yards), admHere: P.owner !== null && Object.values(w.admirals).some((A) => A.active && A.planet === P.id && A.owner === P.owner && A.at === P.id) } : null;
    if (o.pre) o.pre(w, ev, plan);
    // What the council's ratings say about this battle before it teaches anything: each side's rated strength.
    const ratedNow = (B) => {
      const R = [0, 0], own = [new Set(), new Set()];
      for (const g of B.groups) { R[g.side] += g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * (g.flag !== undefined ? 1 : W.designRate(w, g.design, g.owner)); own[g.side].add(g.owner); }
      if (own[0].size === 1 && own[1].size === 1) R[0] *= Math.exp(W.versusOwners(w, [...own[0]][0], [...own[1]][0])); // (as the council counts it)
      return R;
    };
    const rated = plan.kind === 'battle' ? ratedNow(plan.battle) : null;
    const exact = plan.kind === 'battle' ? (() => { const B = plan.battle, own = [new Set(), new Set()]; for (const g of B.groups) own[g.side].add(g.owner); const foe = [own[1].size === 1 ? [...own[1]][0] : null, own[0].size === 1 ? [...own[0]][0] : null];
      return [0, 1].map((sd) => B.groups.reduce((a, g) => a + (g.side === sd ? g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * (g.flag !== undefined ? 1 : W.designRate(w, g.design, g.owner) * Math.exp(W.versusPower(w, g.design, foe[sd]))) : 0), 0)); })() : null; // each design against this opponent, fleet by fleet
    const flat = plan.kind === 'battle' ? [0, 1].map((sd) => plan.battle.groups.reduce((a, g) => a + (g.side === sd ? g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) : 0), 0)) : null; // credits and known bonuses only
    const perPl = plan.kind === 'battle' ? [0, 1].map((sd) => plan.battle.groups.reduce((a, g) => a + (g.side === sd ? g.n * W.worthOf(w, g.design) * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * Math.exp(old[g.owner ?? 'm'] || 0) : 0), 0)) : null; // one rating a player (the first version)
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
        M.battles.push({ t: w.clock / HOUR_MS, planet: P.id, name: P.name, pvp, V: info.V, S: info.S, taken, yards: before.yards, atk, def, owners: owners.length, fleetDef, rated, exact, flat, perPl, shown: (() => { // what the battle itself showed (square law, from each side's losses), bonuses taken out
            const Vv = [0, 0], Ll = [0, 0];
            for (const g of res.groups) if (g.flag === undefined) { const c = W.worthOf(w, g.design); Vv[g.side] += g.n * c; Ll[g.side] += (g.n - g.survived) * c; }
            if (!(Vv[0] > 0 && Vv[1] > 0) || Ll[0] + Ll[1] <= 0) return null;
            const h = [0, 1].map((i) => Ll[i] * (2 * Vv[i] - Ll[i]) / (Vv[i] * Vv[i]));
            return { lr: 0.5 * Math.log((h[1] + 0.02) / (h[0] + 0.02)), small: Math.min(Vv[0], Vv[1]) }; // (strength ratio side 0 : side 1)
          })(), won: res.attackerWon ? 0 : 1, mixed: new Set(B.groups.filter((g) => g.flag === undefined && g.owner !== null).map((g) => g.design)).size,
          ...(info.left ? { left: info.left, bytes: info.bytes, seconds: info.seconds, ships: B.groups.reduce((a, g) => a + g.n, 0) } : {}) });
        // the first version's learning (one rating a player), kept here only to compare what it would have predicted
        if ((B.camps || 2) <= 2) {
          const Vv = [0, 0], Ll = [0, 0], Kk = [0, 0];
          for (const g of res.groups) if (g.flag === undefined) { const c = g.n * W.worthOf(w, g.design); Vv[g.side] += c; Ll[g.side] += (g.n - g.survived) * W.worthOf(w, g.design); Kk[g.side] += c * Math.sqrt((g.dmgK || 1) * (g.hpK || 1)) * Math.exp(old[g.owner ?? 'm'] || 0); }
          if (Vv[0] > 0 && Vv[1] > 0 && Ll[0] + Ll[1] > 0) {
            const h = [0, 1].map((i) => Ll[i] * (2 * Vv[i] - Ll[i]) / (Vv[i] * Vv[i]));
            const err = Math.max(-0.7, Math.min(0.7, 0.5 * Math.log((h[1] + 0.02) / (h[0] + 0.02)) + Math.log(Vv[1] / Vv[0]) - Math.log((Kk[0] / Vv[0]) / (Kk[1] / Vv[1]))));
            const wt = 0.5 * Math.min(1, Math.min(Vv[0], Vv[1]) / 30000) * Math.sqrt(Math.min(Vv[0], Vv[1]) / Math.max(Vv[0], Vv[1]));
            for (const sd of [0, 1]) for (const ow of new Set(B.groups.filter((g) => g.side === sd).map((g) => g.owner ?? 'm'))) old[ow] = Math.max(-1.1, Math.min(1.1, (old[ow] || 0) + (sd ? -0.5 : 0.5) * wt * err));
          }
        }
        if (pvp) for (const g of res.groups) if (g.owner !== null && g.flag === undefined) { const foe = (g.side ? atk : def).find((x) => x !== null); if (foe !== undefined) hurtBy[g.owner][foe] = (hurtBy[g.owner][foe] || 0) + (g.n - g.survived) * W.worthOf(w, g.design); };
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
  M.final = w.players.map((p) => ({ worlds: w.planets.filter((P) => P.owner === p.id).length, yards: w.planets.reduce((s, P) => s + (P.owner === p.id ? W.countYards(P.yards) : 0), 0), out: p.eliminated }));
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
  // How well was each battle foreseen? |log(predicted ratio) − log(true ratio)| by credits alone, one rating a player, and the
  // council's ratings (a design each + pairs of players); and how often the side rated stronger really was (true ratio over 1.15).
  const lr = (x) => Math.log(Math.max(1, x[0]) / Math.max(1, x[1]));
  const fore = (list, k) => { const e = list.filter((b) => b[k]).map((b) => Math.abs(lr(b[k]) - lr(b.S))); const clear = list.filter((b) => b[k] && Math.abs(lr(b.S)) > Math.log(1.15)); return { err: e.length ? +(e.reduce((a, b) => a + b, 0) / e.length).toFixed(3) : null, med: +med(e).toFixed(3), right: pct(clear.filter((b) => Math.sign(lr(b[k])) === Math.sign(lr(b.S))).length, clear.length) }; };
  const outcome = (list, k) => { const L = list.filter((b) => b[k] && Math.abs(lr(b[k])) > Math.log(1.15)); return pct(L.filter((b) => (lr(b[k]) > 0 ? 0 : 1) === b.won).length, L.length); }; // the side rated clearly stronger won
  // Against what each battle itself showed: the strength ratio its losses point to (clipped to 2:1 either way, as a rout says
  // no more than that), battles of 30,000 cr a side and up.
  const clip = (x) => Math.max(-0.7, Math.min(0.7, x));
  const shownErr = (k) => { const L = pvp.filter((b) => b[k] && b.shown && b.shown.small >= 30000); const e = L.map((b) => Math.abs(clip(lr(b[k])) - clip(b.shown.lr))); return { err: e.length ? +(e.reduce((a, b) => a + b, 0) / e.length).toFixed(3) : null, n: L.length }; };
  const late = pvp.filter((b) => b.t >= 48), mixed = pvp.filter((b) => b.mixed > 2);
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
    foreseen: runs[0]?.battles[0]?.left ? undefined : { credits: fore(pvp, 'flat'), perPlayer: fore(pvp, 'perPl'), council: fore(pvp, 'rated'), exact: fore(pvp, 'exact'), councilAfterDay2: fore(late, 'rated'), councilMixedFleets: fore(mixed, 'rated') },
    againstOutcome: { credits: shownErr('flat'), perPlayer: shownErr('perPl'), council: shownErr('rated') },
    favouriteWon: { credits: outcome(pvp, 'flat'), perPlayer: outcome(pvp, 'perPl'), council: outcome(pvp, 'rated'), n: pvp.length },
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
  const dump = () => { if (arg('json')) writeFileSync(arg('json'), JSON.stringify(runs.map((m) => ({ ...m, world: undefined, battles: m.battles.map((b) => ({ ...b, bytes: undefined })) })))); }; // (after every galaxy: a long run that is cut short keeps what it has)
  for (const s of SEEDS) { runs.push(playGame(s, REPLAYS ? { keepReplays: 900 } : {})); dump(); if (TRACE) console.log(`seed ${s}: ${runs.at(-1).battles.length} battles, out ${JSON.stringify(runs.at(-1).out)}, worlds ${JSON.stringify(runs.at(-1).final.map((f) => f.worlds))} militia ${runs.at(-1).militiaLeft}`); }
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
