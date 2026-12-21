// Do horrors get stuck in an Aegis fortress? (owner, 21 Dec 2026: "One of my players reported a horror getting stuck inside an aegis
// if it happened to one it could probably happen to every horror".) Titans each carrying one horror unit (Aurora / Inferno / Umbra,
// as tools/horror-battle.mjs) fight beside or against one of the four Aegis fortresses; every creature's track is checked.
//
//   node tools/horror-aegis.mjs [--measure] [fortress 0-3 | all] [side own|foe|both] [seeds=2] [seconds=300]
//   node tools/horror-aegis.mjs --demo out.bin fortress side seed seconds        one battle as a packed replay
//
// own: the horrors are on the Aegis's side, starting behind it, the enemy fleet in front (they must get round it).
// foe: the horrors attack the Aegis (with an escort of ordinary ships).
// push: they attack it with a fleet of Front line ships worth over twice the fortress behind them.
// Stuck = a creature that in 30 s got less than 40 blocks from where it was, while no enemy hull was within 150 blocks of it (it isn't
// fighting), or one whose middle sat on the fortress's own blocks. Prints, per creature kind, how many were born and how many got stuck,
// and the seconds they spent stuck.
import { writeFileSync } from 'node:fs';
import { Battle } from '../src/sim/battle.js';
import { makeDesign } from '../src/shared/designs.js';
import { makeVersusScenario } from '../src/designer/testBattle.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { analyzeDesign, designCost } from '../src/shared/shipStats.js';
import { BT } from '../src/shared/blocks.js';
import { loadFortress, FORTRESSES } from '../src/shared/fortresses.js';

const NAMES = { 2: 'Aurora', 3: 'Inferno', 4: 'Umbra', 1: 'pod horror' };

/** A generated titan with a 20×20 unit in its armour, two blocks of heavy armour round it (as horror-battle.mjs). */
export function unitTitan(UNIT, seed0) {
  for (let sd = seed0; sd < seed0 + 60; sd++) {
    const d = makeDesign('titan', sd), hx = d.hub % d.w, hy = (d.hub / d.w) | 0;
    for (let y0 = 3; y0 + 23 <= d.h; y0++) for (let x0 = 3; x0 + 23 <= d.w; x0++) {
      if (hx >= x0 - 3 && hx <= x0 + 22 && hy >= y0 - 3 && hy <= y0 + 22) continue;
      const cells = d.cells.slice();
      let fine = true;
      for (let j = -2; j < 22 && fine; j++) for (let i = -2; i < 22; i++) {
        const c = (y0 + j) * d.w + x0 + i, t = cells[c];
        if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME)) { fine = false; break; }
        cells[c] = i >= 0 && i < 20 && j >= 0 && j < 20 ? UNIT : BT.HEAVY;
      }
      if (fine && analyzeDesign({ ...d, cells }).ok) return { ...d, name: `unit titan ${UNIT}`, cells };
    }
  }
  throw new Error('no titan takes the unit');
}

/** Pod carriers: a cruiser with horror pods in its armour (each pod lets a horror out when the ship dies). */
function podCruiser(seed0) {
  for (let sd = seed0; sd < seed0 + 80; sd++) {
    const d = makeDesign('battleship', sd), cells = d.cells.slice();
    let pods = 0;
    for (let y0 = 1; y0 + 12 <= d.h && pods < 2; y0 += 12) for (let x0 = 1; x0 + 12 <= d.w && pods < 2; x0 += 12) {
      let fine = true;
      for (let j = 0; j < 10 && fine; j++) for (let i = 0; i < 10; i++) { const t = cells[(y0 + j) * d.w + x0 + i]; if (!(t === BT.ARMOR || t === BT.HEAVY || t === BT.FRAME) || (y0 + j) * d.w + x0 + i === d.hub) { fine = false; break; } }
      if (!fine) continue;
      for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) cells[(y0 + j) * d.w + x0 + i] = BT.HORROR;
      pods++;
    }
    if (pods && analyzeDesign({ ...d, cells }).ok) return { ...d, name: 'pod ship', cells };
  }
  throw new Error('no pod ship');
}

export async function scenario(k, side, seed) {
  const fort = { ...(await loadFortress(k)), fixed: true };
  const horrors = [BT.ANGEL, BT.DRAGON, BT.WITCH].map((u, j) => ({ design: unitTitan(u, 1 + seed * 7 + j * 3), count: 1 }));
  horrors.push({ design: podCruiser(40 + seed), count: 6 });
  const budget = designCost(fort) * 1.2;
  const fleet = [['destroyer', 0.4], ['cruiser', 0.35], ['battleship', 0.25]].map(([cls, share], j) => {
    const d = makeDesign(cls, 100 + seed * 13 + j);
    return { design: d, count: Math.max(1, Math.round(budget * share / designCost(d))) };
  });
  // makeVersusScenario: side 2's defences stand in front, its ships behind them.
  // push (owner, 21 Dec 2026: "what if there was a large force of ships behind the horrors pushing them into the fortress"): the horrors
  // attack with a fleet worth twice the fortress, all Front line, coming in behind them.
  if (side === 'push') return makeVersusScenario([[...horrors, ...fleet.map((f) => ({ design: { ...f.design, stance: 'line' }, count: f.count * 2 }))], [{ design: fort, count: 1, fixed: true }]], seed);
  const sides = side === 'own' ? [fleet, [{ ...{ design: fort }, count: 1, fixed: true }, ...horrors]] : [[...horrors, ...fleet.map((f) => ({ ...f, count: Math.ceil(f.count / 3) }))], [{ design: fort, count: 1, fixed: true }]];
  return makeVersusScenario(sides, seed);
}

/** Is (x, y) on a live block of ship e? */
Battle.prototype.blockOf = function (e, x, y) {
  const dx = x - e.x, dy = y - e.y, gx = Math.floor(dx * e.c + dy * e.s + e.w / 2), gy = Math.floor(-dx * e.s + dy * e.c + e.h / 2);
  if (gx < 0 || gy < 0 || gx >= e.w || gy >= e.h) return false;
  const i = gy * e.w + gx;
  return !!(e.types[i] && e.hp[i] > 0);
};

// Creatures that tore back out of a big hull they were shut in (Battle.creatureFree, 21 Dec 2026), counted for the report.
let tears = 0;
if (Battle.prototype.creatureFree) { const cf = Battle.prototype.creatureFree; Battle.prototype.creatureFree = function (i) { const r = cf.call(this, i); if (r) tears++; return r; }; }

export async function fight(k, side, seed, seconds, keep = false) {
  const scen = await scenario(k, side, seed);
  const b = new Battle({ ...scen, seed, maxTime: seconds });
  const fe = b.ents.find((e) => e.fixed && e.w > 400), hTeam = side === 'own' ? fe.team : 1 - fe.team;
  const track = new Map(); // creature uid -> { kind, pts: [[t, x, y]], stuck: s, inBlocks: s }
  while (!b.done) {
    b.step();
    if (b.tick % 10) continue;
    const Fi = b.Fi; // (read every time: the list is reallocated as it grows)
    const t = b.tick / 10;
    for (let i = 0; i < Fi.n; i++) {
      if (!Fi.hor[i] || Fi.hp[i] <= 0 || (Fi.hor[i] !== 1 && Fi.team[i] !== hTeam)) continue; // pod horrors (their own side) too
      let r = track.get(Fi.uid[i]);
      if (!r) track.set(Fi.uid[i], r = { kind: Fi.hor[i], pts: [], stuck: 0, inBlocks: 0, where: null });
      const x = Fi.x[i], y = Fi.y[i];
      r.pts.push([t, x, y]);
      // Its body over the fortress's live blocks: the middle, or 8 points round it at 0.7 of its radius (the tile map is coarse).
      const R = 0.7 * (r.kind === 3 ? 10 : 7);
      let over = b.hullGap(fe, x, y) < 0;
      for (let k = 0; k < 8 && !over; k++) over = b.blockOf(fe, x + R * Math.cos(k * Math.PI / 4), y + R * Math.sin(k * Math.PI / 4));
      if (over) { r.inBlocks++; r.where ||= [t, x, y]; }
      const old = r.pts.length > 30 ? r.pts[r.pts.length - 31] : null;
      if (old && Math.hypot(x - old[1], y - old[2]) < 40) {
        let near = false;
        b.grid.queryBox(x - 150, y - 150, x + 150, y + 150, (o) => { if (!near && o.kind === 0 && !o.dead && (Fi.hor[i] === 1 || o.team !== hTeam) && b.hullGap(o, x, y) < 150) near = true; });
        if (!near) { r.stuck++; r.where ||= [t, x, y]; }
      }
    }
  }
  return { b, track, fe };
}

const tally = (all) => {
  const by = {};
  for (const r of all) {
    const k = NAMES[r.kind], s = (by[k] ||= { born: 0, stuck: 0, secs: 0, inBlocks: 0 });
    s.born++; if (r.stuck || r.inBlocks) s.stuck++; s.secs += r.stuck; s.inBlocks += r.inBlocks;
  }
  return Object.entries(by).map(([k, s]) => `${k} ${s.stuck}/${s.born} stuck (${s.secs} s idle, ${s.inBlocks} s in blocks)`).join('; ');
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args[0] === '--demo') {
    const [, out, k = '0', side = 'own', seed = '1', seconds = '300'] = args;
    const { b, track } = await fight(+k, side, +seed, +seconds);
    const rep = b.toReplay();
    writeFileSync(out, packReplay(rep.meta, rep.cols));
    console.log(`${out}: ${(b.tick / 10).toFixed(0)} s (${b.endReason}); ${tally([...track.values()])}`);
  } else {
    const a = args[0] === '--measure' ? args.slice(1) : args;
    const forts = !a[0] || a[0] === 'all' ? [0, 1, 2, 3] : [+a[0]], sides = !a[1] || a[1] === 'both' ? ['own', 'foe', 'push'] : [a[1]];
    const seeds = +(a[2] || 2), seconds = +(a[3] || 300);
    for (const k of forts) for (const side of sides) {
      const all = [], notes = []; tears = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        const t0 = performance.now(), { b, track } = await fight(k, side, seed, seconds);
        for (const r of track.values()) { all.push(r); if (r.where && notes.length < 3) notes.push(`seed ${seed} ${NAMES[r.kind]} at ${r.where.map((v) => Math.round(v)).join(',')}`); }
        if (seeds === 1) console.log(`  (${(b.tick / 10).toFixed(0)} s, ${b.endReason}, ${Math.round(performance.now() - t0)} ms)`);
      }
      console.log(`${FORTRESSES[k].name.replace('Aegis Star Citadel', 'Aegis').padEnd(9)} ${side}: ${tally(all)}; tore out ${tears}${notes.length ? `\n    first: ${notes.join(' | ')}` : ''}`);
    }
  }
}
