// How fast ships really turn in a battle, design by design, next to the turn rate the designer shows (owner, 17 Dec 2026: Leigh's
// cubes "have a much poorer turn rate than other ships but they seem very agile still"). Fights designs from a balance-data export
// and watches every ship's heading and course each tick.
//   node tools/turn-watch.mjs <balance-data.json> "d46x3,d418x1" "d2x7,d1x6,d3x4" [--seed 1] [--out battle.bin] [--stance d46=line] [--swing 0]
//   --swing: MOVE.swing for this run (0 = the old instant turning). "swings" = times a hull went from turning one way to the other, per minute.
//   then: node tools/replay-page.mjs --file battle.bin page.html "Title"
import { readFileSync, writeFileSync } from 'node:fs';
import { Battle, DT } from '../src/sim/battle.js';
import { decodeDesign } from '../src/shared/shipStats.js';
import { thrustInfo, moveStats, MOVE } from '../src/shared/blocks.js';
import { packReplay } from '../src/shared/replayFormat.js';
import { BATTLE_MAX_TIME } from '../src/world/rules.js';

const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const data = JSON.parse(readFileSync(args[0], 'utf8'));
if (flag('--swing', null) !== null) MOVE.swing = Number(flag('--swing'));
const stanceOf = Object.fromEntries((flag('--stance', '') || '').split(',').filter(Boolean).map((s) => s.split('=')));
const designs = [], ships = [], ids = [];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
[args[1], args[2]].forEach((list, team) => {
  let row = 0;
  for (const part of list.split(',')) {
    const [id, n] = part.split('x'), v = data.designs[id];
    if (!v) throw new Error(`no design ${id}`);
    const d = decodeDesign(v.data);
    if (stanceOf[id]) d.stance = stanceOf[id];
    designs.push(d); ids.push(`${id} ${v.name} (${v.ownerName}, ${d.stance})`);
    const dir = team === 0 ? 1 : -1, gap = Math.max(d.w, d.h) * 1.6 + 20;
    for (let k = 0; k < Number(n); k++) ships.push({ design: designs.length - 1, team, x: -dir * (320 + row * 70), y: (k - (Number(n) - 1) / 2) * gap, a: team === 0 ? 0 : Math.PI });
    row++;
  }
});
const b = new Battle({ designs, ships, seed: Number(flag('--seed', 1)), maxTime: BATTLE_MAX_TIME });
// Per ship: last heading and course; per design: sums.
const S = designs.map((d) => { const m = moveStats(thrustInfo(d.cells, d.w, d.h), d.w); return { stat: m.turn, n: 0, turning: 0, sum: 0, max: 0, atMax: 0, over: 0, crs: 0, crsN: 0, crsMax: 0, slide: 0, slideN: 0, flips: 0, sp: 0, live: 0, alive: 0 }; });
const last = new Map(), di = new Map();
b.ents.forEach((e, i) => di.set(e, ships[i].design));
const tickS = DT;
const look = () => {
  for (const e of b.ents) {
    if (e.dead || e.fixed || !di.has(e)) continue;
    const s = S[di.get(e)], p = last.get(e), v = Math.hypot(e.vx, e.vy), crs = v > 3 ? Math.atan2(e.vy, e.vx) : null;
    if (p) {
      const w = Math.abs(wrap(e.a - p.a)) / tickS; // rad/s
      s.n++; s.sum += w; if (w > 1e-4) s.turning++;
      const sg = w < 0.02 ? 0 : Math.sign(wrap(e.a - p.a)); if (sg && p.sg && sg !== p.sg) s.flips++;
      p.sgNext = sg || p.sg;
      if (w > s.max) s.max = w;
      const top = Math.max(e.mv[3], e.mv[4]); // its turn rate right now (it rises as blocks are shot off)
      if (w > top * 0.98) s.atMax++;
      if (w > top * 1.02) s.over++;
      s.live += top;
      if (crs !== null && p.crs !== null) { const c = Math.abs(wrap(crs - p.crs)) / tickS; s.crs += c; s.crsN++; if (c > s.crsMax) s.crsMax = c; }
      if (crs !== null) { s.slide += Math.abs(wrap(crs - e.a)); s.slideN++; s.sp += v; }
    }
    last.set(e, { a: e.a, crs, sg: p ? p.sgNext : 0 });
  }
};
look();
while (b.step()) look();
const deg = (r) => (r * 57.2958).toFixed(0).padStart(5);
const left = [0, 0]; for (const e of b.ents) if (!e.dead && !e.fixed && di.has(e) && e.kind === 0) left[e.team]++;
console.log(`battle ${(b.tick * DT).toFixed(0)} s, swing ${MOVE.swing}, ships left ${left.join(' : ')}`);
console.log('design                                              shown°/s  in battle | hull: fastest  average  time turning  time at its top  swings/min | course: average°/s  fastest | nose off course  speed');
S.forEach((s, i) => { if (!s.n) return; console.log(`${ids[i].slice(0, 50).padEnd(50)} ${deg(s.stat)}      ${deg(s.live / s.n)}  |      ${deg(s.max)}    ${deg(s.sum / s.n)}       ${(100 * s.turning / s.n).toFixed(0).padStart(3)}%            ${(100 * s.atMax / s.n).toFixed(0).padStart(3)}%       ${(s.flips / (s.n * DT / 60)).toFixed(0).padStart(4)}  |          ${deg(s.crsN ? s.crs / s.crsN : 0)}     ${deg(s.crsMax)} |          ${deg(s.slideN ? s.slide / s.slideN : 0)}°  ${(s.slideN ? s.sp / s.slideN : 0).toFixed(0).padStart(4)}${s.over ? `   FASTER than its turn rate on ${s.over} ticks` : ''}`); });
const out = flag('--out', null);
if (out) { const rep = b.toReplay(); writeFileSync(out, packReplay(rep.meta, rep.cols)); console.log('replay ->', out); }
