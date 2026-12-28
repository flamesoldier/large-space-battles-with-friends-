// The battles a saved game is about to fight, fought here and timed (owner, 26 Dec 2026: "battles are taking a long time to
// compute were currently 58 min behind with more battles backed up"). Takes the balance download (its `world`) or a game.json,
// plays the world on from its clock exactly as the server would (dueEvent / planEvent / applyEvent) and fights each battle it
// reaches with the real resolver, so what is measured is the players' own ships on their own worlds.
//
//   node tools/next-battles.mjs <balance download .json | game.json> [--n 1] [--skip 0] [--hours 6] [--list] [--time 900]
//        [--out replay.bin] [--until 0]
//   --list     only say which battles are due (ships, blocks, the biggest hulls), fight nothing
//   --skip k   leave the first k battles unfought (they get the look-ahead's guessed result) and fight the ones after
//   Where the time goes: node --cpu-prof --cpu-prof-dir=/tmp/prof tools/next-battles.mjs … then node tools/prof-top.mjs /tmp/prof/*.cpuprofile
//   --until s  stop each battle after s battle seconds (a quick comparison of the same stretch, old code against new: the same
//              "mark" printed means every ship is in the same place with the same damage)
//   --prof a:b:file[,a:b:file]  profile only battle seconds a to b (the late, slow part of a long battle) into file (.cpuprofile, for prof-top)
//   --side t --horrors n   only side t's ships, against n horrors holding the field: how fast a fleet clears horrors (the battle's
//              length; what a change to fighters, horrors or guns must not make worse: a slower clear is a longer, dearer battle)
//   --seed n   add n to each battle's seed: the same fleets, another roll of the dice (a change that may alter battles: compare several)
//   --load n   fight battles over n million load smaller (rules.js BATTLE_LOAD_MAX; 0 = whole), to try the rule at other sizes
//   --replay-max n  stop recording the replay at n MB (battle.js REPLAY_MAX is 1,500), to try that on a small battle
//   --phases   with each progress line, the ms a tick spent in each part of the step (damage, fighters, firing, rifts, shots, the rest)
//   --every k  fight with every k-th ship of each design on each side only (a small copy of a huge battle with the same designs, to
//              compare old code and new in seconds; its result means nothing)
//   --audit    count, every tick, fighters on a big hull's blocks and creatures inside a hull or wreck (after a change to how they steer)
//   --out f    save the (last) battle's replay: then node tools/replay-page.mjs --file f page.html "Title"
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { upgradeWorld, advanceTo, dueEvent, planEvent, applyEvent } from '../src/world/world.js';
import { Battle, DT } from '../src/sim/battle.js';
import { readBattle, shipColors, stampReplay, battleOptions } from '../src/world/battleSetup.js';
import { battleFor } from '../src/sim/fight.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { guessBattle } from '../server/lookAhead.mjs';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const N = Number(flag('--n', 1)), SKIP = Number(flag('--skip', 0)), HOURS = Number(flag('--hours', 6));
if (args.includes('--load')) (await import('../src/world/rules.js')).setBattleLoadMax(Number(flag('--load', 0)) * 1e6);
const PHASES = args.includes('--phases'), PROF = flag('--prof', null), EVERY = Number(flag('--every', 1));
const AUDIT = args.includes('--audit'), aud = [0, 0, 0, 0];
const SIDE = Number(flag('--side', -1)), HORRORS = Number(flag('--horrors', 0));
const LIST = args.includes('--list'), UNTIL = Number(flag('--until', 0)), OUT = flag('--out', null);

const raw = JSON.parse(readFileSync(args[0], 'utf8'));
const world = raw.world || raw;
upgradeWorld(world);
const clock0 = world.clock, horizon = clock0 + HOURS * 3600e3;
const blocksOf = (d) => { let n = 0; for (const c of d.cells) if (c) n++; return n; };

let seen = 0, fought = 0;
for (let guard = 0; guard < 200000; guard++) {
  const ev = dueEvent(world, horizon);
  if (!ev) break;
  advanceTo(world, ev.at);
  const plan = planEvent(world, ev);
  let res = null;
  if (plan.kind === 'battle') {
    const B = plan.battle, k = seen++;
    if (B.whole) { // too big for battle.js: every ship, by sections (src/sim/fleet.js)
      const n = B.groups.reduce((x, g) => x + g.n, 0);
      console.log(`#${k} +${((ev.at - clock0) / 60000).toFixed(0)} min (event ${guard})  ${B.title || world.planets[B.planet]?.name || ''}: ${n} ships, fought whole by sections`);
      if (!LIST && k >= SKIP && fought < N) {
        fought++; const t0 = performance.now(), b = battleFor(B).run(); res = readBattle(b, B); const surv = {}; for (const g of res.groups) surv[g.team] = (surv[g.team] || 0) + g.survived;
        console.log(`   fought ${res.seconds} s (${b.endReason}) in ${((performance.now() - t0) / 1000).toFixed(1)} s, survivors ${JSON.stringify(surv)}, horrors ${b.hSpawned}/${b.hN}, ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB`);
        if (OUT) { const rep = b.toReplay(); stampReplay(rep, B); const bytes = packReplay(rep.meta, rep.cols); writeFileSync(OUT, bytes); console.log(`   replay ${(bytes.length / 1e6).toFixed(1)} MB → ${OUT}`); }
        if (fought >= N) break;
      } else res = guessBattle(world, B);
      applyEvent(world, ev, plan, res); continue;
    }
    if (EVERY > 1 && !LIST) { const c = new Map(); B.ships = B.ships.filter((s) => { const key = `${s.team}:${s.design}`, n = c.get(key) || 0; c.set(key, n + 1); return n % EVERY === 0; }); }
    if (SIDE >= 0 && !LIST) B.ships = B.ships.filter((s) => s.team === SIDE);
    const per = B.designs.map(blocksOf), count = new Array(B.designs.length).fill(0);
    for (const s of B.ships) count[s.design]++;
    const blocks = per.reduce((x, b, i) => x + b * count[i], 0);
    const big = per.map((b, i) => [b, count[i], B.designs[i].name]).filter((x) => x[1]).sort((p, q) => q[0] * q[1] - p[0] * p[1]).slice(0, 4);
    console.log(`#${k} +${((ev.at - clock0) / 60000).toFixed(0)} min (event ${guard})  ${B.title || world.planets[B.planet]?.name || ''}: ${B.ships.length} ships, ${(blocks / 1e6).toFixed(2)}M blocks${B.scale ? ` (fought at 1/${B.scale.toFixed(1)}: really ${B.groups.reduce((x, g) => x + g.n, 0)} ships)` : ''}; `
      + big.map(([b, n, name]) => `${n} × ${name} (${b})`).join(', '));
    if (!LIST && k >= SKIP && fought < N) {
      fought++;
      const t0 = performance.now();
      const b = new Battle({ designs: B.designs, ships: B.ships, seed: B.seed + Number(flag('--seed', 0)), maxTime: B.maxTime, ...battleOptions(B), ...(HORRORS > 0 ? { horrors: HORRORS } : {}), replayMax: Number(flag('--replay-max', 0)) * 1e6 });
      let last = t0, lastTick = 0, session = null, pi = 0;
      const ph = {}, PH = { resolveDamage: 'damage', updateFighters: 'fighters', fire: 'fire', stepRifts: 'rifts', updateProjectiles: 'shots', think: 'think', move: 'move', teamStats: 'stats', recordShoves: 'shoves', buildTeamGrids: 'side grids', buildClear: 'clear map', recordTracks: 'tracks', resolveCookoffs: 'cook-offs' };
      if (PHASES) { const gb = b.grid.build; ph.grid = 0; b.grid.build = function (x, y) { const t = performance.now(), r = gb.call(this, x, y); ph.grid += performance.now() - t; return r; }; }
      if (PHASES) for (const f in PH) { const orig = b[f]; ph[PH[f]] = 0; b[f] = function (x) { const t = performance.now(), r = orig.call(this, x); ph[PH[f]] += performance.now() - t; return r; }; }
      const wins = PROF ? PROF.split(',').map((x) => x.split(':')) : []; // a:b:file, several with commas
      const stopProf = () => { const f = wins[pi++][2]; session.post('Profiler.stop', (err, r) => { if (!err) writeFileSync(f, JSON.stringify(r.profile)); }); session.disconnect(); session = null; };
      while (!b.done) {
        if (session && b.tick * DT >= Number(wins[pi][1])) stopProf();
        if (!session && pi < wins.length && b.tick * DT >= Number(wins[pi][0])) {
          session = new (await import('node:inspector')).Session(); session.connect();
          session.post('Profiler.enable'); session.post('Profiler.start');
        }
        b.step();
        if (AUDIT) { // fighters on a big hull's blocks, creatures with a hull or wreck within 3 of their middle: counted every tick
          const Fi = b.Fi;
          for (let i = 0; i < Fi.n; i++) {
            if (Fi.rt[i] >= 0 || Fi.hp[i] <= 0) continue;
            if (Fi.hor[i]) { aud[2]++; if (b.solidAt(Fi.x[i], Fi.y[i], 3)) aud[3]++; } else { aud[0]++; if (b.bigBlockNear(Fi.x[i], Fi.y[i])) aud[1]++; }
          }
        }
        if (b.tick % 300 === 0) {
          const now = performance.now();
          console.log(`   ${(b.tick * DT).toFixed(0)} s: ${((now - last) / (b.tick - lastTick)).toFixed(0)} ms a tick, alive ${Array.from(b.teamAlive).join(' : ')}, horrors ${b.hN | 0}, rifts ${b.rifts.length}, ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB`);
          if (PHASES) { const n = b.tick - lastTick; console.log('      ' + Object.keys(ph).map((k) => `${k} ${(ph[k] / n).toFixed(1)}`).join(', ') + `; ships and wrecks ${b.ents.length}, fighters and horrors ${b.Fi.n}, shots ${b.P.n}`); for (const k in ph) ph[k] = 0; }
          last = now; lastTick = b.tick;
        }
        if (UNTIL && b.tick * DT >= UNTIL) break;
      }
      if (session) stopProf();
      const ms = performance.now() - t0;
      res = EVERY > 1 ? guessBattle(world, B) : readBattle(b, B); // (a small copy's groups no longer match its ships: its result means nothing)
      const surv = {};
      if (EVERY > 1) b.teamAlive.forEach((n, t) => { surv[t] = n; }); else
      for (const g of res.groups) surv[g.team ?? g.side] = (surv[g.team ?? g.side] || 0) + g.survived;
      if (B.scale && EVERY <= 1) console.log('   by group (ships, fought, survived): ' + res.groups.map((g) => `${g.team}: ${(world.designs[g.design]?.name || g.design).slice(0, 22)} ${g.n}/${g.m}→${g.survived}`).join('; '));
      let dead = 0;
      dead = b.R.bdT.n; // (every block destroyed or gone with a wreck is recorded; unless the replay was cut short)
      // Every ship's place and every block's health, as one short mark: the same mark from old code and new means the same battle shot for shot.
      const h = createHash('sha1');
      for (const e of b.byId) if (e) { h.update(Float64Array.of(e.x, e.y, e.a, e.dead ? 1 : 0)); if (!e.dead) h.update(new Uint8Array(e.hp.buffer, e.hp.byteOffset, e.hp.byteLength)); } // (a destroyed hull's blocks are let go: battle.js release)
      console.log(`   mark ${h.digest('hex').slice(0, 16)}`);
      if (AUDIT) { console.log(`   audit: fighters on big hulls' blocks ${aud[1]} of ${aud[0]} fighter-ticks (${(100 * aud[1] / (aud[0] || 1)).toFixed(3)}%); creatures with a hull within 3 of their middle ${aud[3]} of ${aud[2]} (${(100 * aud[3] / (aud[2] || 1)).toFixed(3)}%)`); aud.fill(0); }
      console.log(`   fought ${(b.tick * DT).toFixed(0)} s in ${(ms / 1000).toFixed(1)} s (${(ms / b.tick).toFixed(0)} ms a tick), survivors ${JSON.stringify(surv)}, blocks destroyed ${dead}, ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB`);
      if (OUT) {
        const rep = b.toReplay();
        stampReplay(rep, B);
        const bytes = packReplay(rep.meta, rep.cols);
        writeFileSync(OUT, bytes);
        console.log(`   replay ${(bytes.length / 1e6).toFixed(1)} MB → ${OUT}`);
      }
      if (UNTIL) res = guessBattle(world, B);
      if (fought >= N) break;
    } else res = guessBattle(world, B);
  }
  applyEvent(world, ev, plan, res);
}
if (!seen) console.log(`no battle due in the next ${HOURS} h`);
