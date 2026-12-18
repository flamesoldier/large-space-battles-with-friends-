// Weapon roles (owner, 13 Dec 2026: "each weapon should have a distinct purpose what they are good at and should also have a
// counterplay to beat it… just test each weapon to make sure its good at what its good at in a cost effective way and bad at
// what its bad at"). Every weapon gets the same 60×30 hull ("gunship": armour skin, frame inside, thrusters along the back)
// with about `--budget` credits of that one weapon on its edges, and fights equal credits of each kind of target.
// Score = share of the enemy's value destroyed − share of its own lost (+1 flawless win, −1 wiped out for nothing).
//
//   node tools/weapon-roles.mjs [seeds=2] [--only laser,cannon] [--targets swarm,capitals] [--set pd.cost=180,lance.cooldown=6]
//   node tools/weapon-roles.mjs --special [seeds=2]        shields vs missiles, horror pods, support units, fighters overrunning, rift
//   node tools/weapon-roles.mjs --replay laser swarm 1 out.bin   one fight as a packed replay
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Battle } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario, summarise } from '../src/designer/testBattle.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
import { BT, BLOCKS, WEAPON, MULTIBLOCK } from '../src/shared/blocks.js';
import { packReplay } from '../src/shared/replayFormat.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--special', '--replay', '--replay-pods', '--replay-rift'].includes(args[i - 1])));
const KEYS = { laser: BT.LASER, cannon: BT.CANNON, auto: BT.AUTO, missile: BT.MISSILE, guided: BT.GUIDED, pd: BT.PD, lance: BT.LANCE, plasma: BT.LANCE, flak: BT.FLAK, bay: BT.BAY, shield: BT.SHIELD, rift: BT.RIFT, horror: BT.HORROR };
// --set laser.cost=70,pd.cost=180 : try numbers without editing blocks.js (cost/hp/mass go to BLOCKS, the rest to WEAPON).
for (const kv of (flag('--set', '') || '').split(',').filter(Boolean)) {
  const [path, v] = kv.split('='), [name, field] = path.split('.');
  const blk = ['cost', 'hp', 'mass', 'thrust'].includes(field);
  if (field.startsWith('vs')) WEAPON[KEYS[name]].vs[Number(field.slice(2))] = Number(v); // flak.vs4=0.3: flak's share against heavy armour
  else (blk ? BLOCKS : WEAPON)[KEYS[name]][field] = Number(v) * (field === 'hp' ? 3 : 1);
}
const BUDGET = Number(flag('--budget', 2400)), SIDE = Number(flag('--side', 60000)), TIME = Number(flag('--time', 600));

/** The test hull: W×H, `layers` of `skin` round frame, hub in the middle, two columns of thrusters at the back, weapons on the
 *  top, bottom and nose edges, `inside` units (shield generators, horror pods, summoning units) buried in the frame. */
export function gunship(guns, { stance = 'line', skin = BT.ARMOR, layers = 2, W = 60, H = 30, inside = [], name } = {}) {
  const cells = new Uint8Array(W * H).fill(BT.FRAME), at = (x, y) => y * W + x;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (x < layers + 2 || y < layers || x >= W - layers || y >= H - layers) cells[at(x, y)] = skin;
  for (let y = 1; y < H - 1; y++) { cells[at(0, y)] = BT.THRUSTER; cells[at(1, y)] = BT.THRUSTER; }
  const hub = at(W >> 1, H >> 1); cells[hub] = BT.HUB;
  const put = (t, x0, y0) => { const s = MULTIBLOCK[t]?.size || 1; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) cells[at(x0 + i, y0 + j)] = t; };
  for (const [t, x0, y0] of inside) put(t, x0, y0);
  const taken = new Uint8Array(W * H);
  for (const [t, x0, y0] of inside) { const s = MULTIBLOCK[t]?.size || 1; for (let j = -1; j <= s; j++) for (let i = -1; i <= s; i++) taken[at(x0 + i, y0 + j)] = 1; }
  const free = (x0, y0, s) => { for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const x = x0 + i, y = y0 + j; if (x < 3 || x >= W || y < 0 || y >= H || taken[at(x, y)] || at(x, y) === hub) return false; } return true; };
  const take = (x0, y0, s) => { for (let j = -1; j <= s; j++) for (let i = -1; i <= s; i++) { const x = x0 + i, y = y0 + j; if (x >= 0 && y >= 0 && x < W && y < H) taken[at(x, y)] = 1; } };
  let spent = 0;
  for (const [t, budget] of guns) {
    const s = MULTIBLOCK[t]?.size || 1, unit = BLOCKS[t].cost * s * s;
    let n = Math.max(1, Math.round(budget / unit));
    const slots = [];
    const gap = s === 1 ? 0 : 1;
    for (let x = W - s - 1; x >= 3; x -= s + gap) { slots.push([x, 0]); slots.push([x, H - s]); }
    for (let y = s + 1; y + s <= H - s - 1; y += s + gap) slots.push([W - s, y]);
    slots.sort((a, b) => (b[0] === W - s) - (a[0] === W - s) || b[0] - a[0]);
    for (const [x, y] of slots) { if (!n) break; if (!free(x, y, s)) continue; put(t, x, y); take(x, y, s); n--; spent += unit; }
    if (n) throw new Error(`no room for ${n} more of ${BLOCKS[t].name}`);
  }
  const d = { name: name || guns.map(([t]) => BLOCKS[t].name).join('+'), cls: 'battleship', w: W, h: H, cells, hub, stance };
  const a = analyzeDesign(d);
  if (!a.ok) throw new Error(`${d.name}: ${a.issues?.map?.((x) => x.text || x).join('; ') || 'invalid'}`);
  return d;
}

const heavySkin = (d) => ({ ...d, cells: d.cells.map((t) => (t === BT.ARMOR ? BT.HEAVY : t)) });
const gen = (cls, seed, f = (d) => d) => f(makeDesign(cls, seed));

// What each weapon's gunship is, and how it stands.
export const WEAPONS = {
  laser: () => gunship([[BT.LASER, BUDGET]], { stance: 'line' }),
  cannon: () => gunship([[BT.CANNON, BUDGET]], { stance: 'line' }),
  auto: () => gunship([[BT.AUTO, BUDGET]], { stance: 'charge' }),
  missile: () => gunship([[BT.MISSILE, BUDGET]], { stance: 'standoff' }),
  guided: () => gunship([[BT.GUIDED, BUDGET]], { stance: 'standoff' }),
  pd: () => gunship([[BT.PD, BUDGET]], { stance: 'charge' }),
  plasma: () => gunship([[BT.LANCE, BUDGET]], { stance: 'standoff' }),
  flak: () => gunship([[BT.FLAK, BUDGET]], { stance: 'standoff' }),
  bay: () => gunship([[BT.BAY, BUDGET]], { stance: 'standoff' }),
};

// The kinds of enemy, each worth the same credits as the weapon's side. Mixed lists are shared out by value.
export const TARGETS = {
  swarm: (s) => [[gen('corvette', 10 + s), 0.5], [gen('frigate', 20 + s), 0.5]],             // small, fast
  capitals: (s) => [[gen('battleship', 30 + s, heavySkin), 0.5], [gen('titan', 40 + s, heavySkin), 0.5]], // big, slow, heavy skins
  artillery: (s) => [[{ ...gen('battleship', 50 + s), stance: 'standoff' }, 1]],             // long range, hanging back
  mixed: (s) => [[gen('destroyer', 60 + s), 0.35], [gen('cruiser', 70 + s), 0.35], [gen('battleship', 80 + s), 0.3]],
  pdwall: () => [[gunship([[BT.PD, 1200], [BT.CANNON, 1200]], { stance: 'line', name: 'PD screen' }), 1]],
  carriers: () => [[gunship([[BT.BAY, 2400]], { stance: 'standoff', name: 'Carrier' }), 1]],
  missiles: () => [[gunship([[BT.MISSILE, 2400]], { stance: 'standoff', name: 'Missile boat' }), 1]],
  shielded: () => [[gunship([[BT.CANNON, 1800]], { stance: 'line', skin: BT.HEAVY, inside: [[BT.SHIELD, 10, 10], [BT.SHIELD, 40, 10]], name: 'Shielded' }), 1]],
};

// Generated targets are much stronger or weaker per credit than the test hull, so each gets odds (our value : theirs) that keep
// its fights from being one-sided whatever the weapon: the scores are then compared down each column.
export const ODDS = { swarm: 0.6, capitals: 1.4, artillery: 1.6, mixed: 1.3 };

/** One fight: `mine` = [{ design, count }] vs a target list; equal credits unless `ratio` (mine : theirs) says otherwise. */
export function fight(mine, theirs, seed, { ratio = 1, time = TIME } = {}) {
  const val = (l) => l.reduce((s, x) => s + x.count * designCost(x.design), 0);
  const myV = val(mine);
  const foes = theirs.map(([d, share]) => ({ design: d, count: Math.max(1, Math.round((myV / ratio) * share / designCost(d))) }));
  const scen = makeVersusScenario([mine, foes], seed);
  const b = new Battle({ ...scen, seed, maxTime: time });
  b.run();
  const s = summarise(b, scen);
  const own = s.lost[0] / s.start[0], foe = s.lost[1] / s.start[1];
  return { b, s, score: foe - own, own, foe, ratio: s.start[0] / s.start[1] };
}

const MAIN = import.meta.url === pathToFileURL(process.argv[1] || '').href;
const fleetOf = (d) => [{ design: d, count: Math.max(1, Math.round(SIDE / designCost(d))) }];

if (!MAIN) { /* imported for its pieces */ } else if (args.includes('--small') || args.includes('--replay-small') || args.includes('--replay-pods') || args.includes('--replay-rift')) { /* below */ } else if (args.includes('--replay')) {
  const [w, t, sd, out] = args.slice(args.indexOf('--replay') + 1);
  const r = fight(fleetOf(WEAPONS[w]()), TARGETS[t](Number(sd)), Number(sd), { ratio: ODDS[t] || 1 });
  const rep = r.b.toReplay();
  writeFileSync(out, packReplay(rep.meta, rep.cols));
  console.log(`${out}: ${w} vs ${t} seed ${sd}: score ${r.score.toFixed(2)}, ${Math.round(r.s.seconds)} s`);
} else if (!args.includes('--special')) {
  const seeds = Number(pos[0] || 2);
  const ws = (flag('--only', '') || Object.keys(WEAPONS).join(',')).split(',');
  const ts = (flag('--targets', '') || Object.keys(TARGETS).join(',')).split(',');
  const table = {};
  for (const w of ws) {
    const d = WEAPONS[w](), a = analyzeDesign(d);
    process.stderr.write(`${w}: ${designCost(d)} cr, ${a.weapons?.length ?? '?'} guns, speed ${a.move?.maxSpeed?.toFixed?.(1) ?? '?'}\n`);
    for (const t of ts) {
      let sum = 0;
      for (let s = 1; s <= seeds; s++) sum += fight(fleetOf(d), TARGETS[t](s), s, { ratio: ODDS[t] || 1 }).score;
      (table[w] ||= {})[t] = sum / seeds;
      process.stderr.write(`  ${t} ${(sum / seeds).toFixed(2)}\n`);
    }
  }
  console.log(['weapon'.padEnd(8), ...ts.map((t) => t.padStart(9))].join(' '));
  for (const w of ws) console.log([w.padEnd(8), ...ts.map((t) => table[w][t].toFixed(2).padStart(9))].join(' '));
  const mean = Object.fromEntries(ts.map((t) => [t, ws.reduce((a, w) => a + table[w][t], 0) / ws.length]));
  console.log('\nagainst the average weapon (+ = better than most at it)');
  for (const w of ws) console.log([w.padEnd(8), ...ts.map((t) => (table[w][t] - mean[t]).toFixed(2).padStart(9))].join(' '));
}

if (MAIN && args.includes('--special')) {
  const seeds = Number(pos[0] || 2);
  const avg = (f) => { let s = 0; for (let k = 1; k <= seeds; k++) s += f(k); return (s / seeds).toFixed(2); };
  const cannonShip = gunship([[BT.CANNON, 2400]], { stance: 'line', skin: BT.HEAVY, name: 'Cannon (no shield)' });
  const shielded = TARGETS.shielded()[0][0];
  // Shields: the same heavy cannon ship with and without two generators, against missile boats and against flak and cannons.
  for (const [name, t] of [['missiles', TARGETS.missiles()], ['flak', [[WEAPONS.flak(), 1]]], ['cannons', [[WEAPONS.cannon(), 1]]]]) {
    console.log(`shields vs ${name}: without ${avg((s) => fight(fleetOf(cannonShip), t, s).score)}, with ${avg((s) => fight(fleetOf(shielded), t, s).score)}`);
  }
  // Fighters overrunning: carriers at 2 : 1 and 1 : 1 value against the mixed fleet; the cannon ship at the same odds.
  const carrier = WEAPONS.bay(), plain = WEAPONS.cannon();
  for (const ratio of [1, 2]) console.log(`at ${ratio}:1 vs mixed: carriers ${avg((s) => fight(fleetOf(carrier), TARGETS.mixed(s), s, { ratio }).score)}, cannon ships ${avg((s) => fight(fleetOf(plain), TARGETS.mixed(s), s, { ratio }).score)}`);
  // Horror pods: the cannon ship with a pod instead of frame, outvalued (1 : 2.5) and outvaluing (2.5 : 1).
  const podShip = gunship([[BT.CANNON, 2400]], { stance: 'line', inside: [[BT.HORROR, 15, 10]], name: 'Pod ship' });
  for (const ratio of [0.4, 2.5]) console.log(`pods at ${ratio}:1 vs mixed: with pods ${avg((s) => fight(fleetOf(podShip), TARGETS.mixed(s), s, { ratio }).score)}, without ${avg((s) => fight(fleetOf(plain), TARGETS.mixed(s), s, { ratio }).score)}`);
}

// Lasers' first strike (owner, 13 Dec 2026: "in a 20 vs 20 small ship battle the laser ships should obliterate half the ships
// before they even fire back but their dps will still suck"): 20 small laser ships against equal credits of small ships with
// other guns. Prints the share of the enemy out of the fight when the laser side first takes damage, and the final score.
if (MAIN && args.includes('--small')) {
  const seeds = Number(pos[0] || 3), B = Number(flag('--smallBudget', 720));
  const small = (t, stance) => gunship([[t, B]], { stance, W: 18, H: 9, layers: 1, name: BLOCKS[t].name + ' boat' });
  const laser = small(BT.LASER, 'line');
  const foes = { cannon: small(BT.CANNON, 'line'), auto: small(BT.AUTO, 'charge'), frigates: gen('frigate', 5), missile: small(BT.MISSILE, 'standoff') };
  for (const [name, fd] of Object.entries(foes)) {
    let first = 0, score = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const mine = [{ design: laser, count: 20 }];
      const scen = makeVersusScenario([mine, [{ design: fd, count: Math.max(1, Math.round(20 * designCost(laser) / designCost(fd))) }]], seed);
      const b = new Battle({ ...scen, seed, maxTime: TIME });
      const n = scen.ships.length, out = (k) => { const e = b.byId[k]; return e.dead || e.hubDead || !e.weapons.length; };
      let at = -1;
      while (b.step()) {
        if (at < 0) {
          let hit = false;
          for (let k = 0; k < n; k++) if (scen.ships[k].team === 1 && b.dealt[k] > 0) { hit = true; break; }
          if (hit) { let o = 0, all = 0; for (let k = 0; k < n; k++) if (scen.ships[k].team === 1) { all++; if (out(k)) o++; } at = o / all; }
        }
      }
      const s = summarise(b, scen);
      first += Math.max(0, at); score += s.lost[1] / s.start[1] - s.lost[0] / s.start[0];
    }
    console.log(`20 laser boats (${designCost(laser)} cr) vs ${name}: ${Math.round(100 * first / seeds)}% of them out before they hit back, score ${(score / seeds).toFixed(2)}`);
  }
}

// node tools/weapon-roles.mjs --replay-small cannon 1 out.bin : the 20-laser-boat fight above as a packed replay.
if (MAIN && args.includes('--replay-small')) {
  const [foe, sd, out] = args.slice(args.indexOf('--replay-small') + 1);
  const small = (t, stance) => gunship([[t, 720]], { stance, W: 18, H: 9, layers: 1, name: BLOCKS[t].name + ' boat' });
  const laser = small(BT.LASER, 'line'), fd = { cannon: small(BT.CANNON, 'line'), auto: small(BT.AUTO, 'charge') }[foe];
  const seed = Number(sd), scen = makeVersusScenario([[{ design: laser, count: 20 }], [{ design: fd, count: Math.round(20 * designCost(laser) / designCost(fd)) }]], seed);
  const b = new Battle({ ...scen, seed, maxTime: TIME }); b.run();
  const rep = b.toReplay(), s = summarise(b, scen);
  writeFileSync(out, packReplay(rep.meta, rep.cols));
  console.log(`${out}: lasers kept ${(1 - s.lost[0] / s.start[0]).toFixed(2)}, ${foe} kept ${(1 - s.lost[1] / s.start[1]).toFixed(2)}, ${Math.round(s.seconds)} s`);
}

// node tools/weapon-roles.mjs --replay-pods 0.4 1 out.bin [target=mixed] : the horror-pod ships (cannon ship with a pod) against a
// target fleet (TARGETS: mixed, carriers, swarm…) at that value ratio, as a packed replay; prints horrors let out and the score.
// node tools/weapon-roles.mjs --replay-rift 2 1 out.bin [target=carriers] : one rift engine ship (130×230 hull) against a target fleet
// worth 1/ratio of it, as a packed replay (19 Dec 2026: rift and pod bursts tearing through fighters).
if (MAIN && args.includes('--replay-rift')) {
  const [ratio, sd, out, tgt = 'carriers'] = args.slice(args.indexOf('--replay-rift') + 1);
  const riftShip = gunship([[BT.CANNON, 2400]], { stance: 'line', W: 130, H: 230, inside: [[BT.RIFT, 15, 5]], name: 'Rift ship' });
  const r = fight([{ design: riftShip, count: 1 }], TARGETS[tgt](Number(sd)), Number(sd), { ratio: Number(ratio), time: 300 });
  const rep = r.b.toReplay();
  writeFileSync(out, packReplay(rep.meta, rep.cols));
  console.log(`${out}: rift at ${ratio}:1 seed ${sd}: score ${r.score.toFixed(2)}, ${Math.round(r.s.seconds)} s`);
}
if (MAIN && args.includes('--replay-pods')) {
  const [ratio, sd, out, tgt = 'mixed'] = args.slice(args.indexOf('--replay-pods') + 1);
  const podShip = gunship([[BT.CANNON, 2400]], { stance: 'line', inside: [[BT.HORROR, 15, 10]], name: 'Pod ship' });
  const r = fight(fleetOf(podShip), TARGETS[tgt](Number(sd)), Number(sd), { ratio: Number(ratio) });
  const rep = r.b.toReplay();
  writeFileSync(out, packReplay(rep.meta, rep.cols));
  console.log(`${out}: pods at ${ratio}:1 seed ${sd}: ${r.b.hSpawned} horrors, score ${r.score.toFixed(2)}, ${Math.round(r.s.seconds)} s`);
}
